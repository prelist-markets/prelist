import "server-only";
import { fetchConfirmedTransaction, readMarkets, rungMints, tokenChanges } from "@prelist/chain";
import { type NewFill, recordFills, rungsByMarket } from "@prelist/db";
import { PublicKey } from "@solana/web3.js";
import { splitCost } from "@/lib/portfolio";
import { getChain, getDb, keeperAuthority } from "./clients";
import { getSponsor } from "./sponsor";

/**
 * Records what a confirmed Prelist transaction paid and received, from its own token balance
 * records: a buy on one rung, or claims on several. Anything else it touches is ignored.
 */
export async function recordFillsFor(signature: string): Promise<void> {
  const context = getChain();
  const tx = await fetchConfirmedTransaction(context.connection, signature);
  if (!tx) throw new Error("transaction not found in RPC history");
  if (!tx.meta || tx.meta.err || !tx.blockTime) return;

  const message = tx.transaction.message;
  const keys = message.staticAccountKeys;
  const sponsor = getSponsor()?.publicKey;
  const trader = keys
    .slice(0, message.header.numRequiredSignatures)
    .find((key) => !sponsor || !key.equals(sponsor));
  if (!trader) return;

  const rungs = await rungsByMarket(
    getDb(),
    keys.map((key) => key.toBase58()),
  );
  if (rungs.length === 0) return;

  const wallet = trader.toBase58();
  const changes = tokenChanges(tx.meta, wallet);
  const collateral = context.network.collateralMint.toBase58();
  const usdc = changes.get(collateral) ?? 0n;
  const blockTime = new Date(tx.blockTime * 1_000);
  const base = { signature, wallet, blockTime };

  const moves = rungs.map((rung) => {
    const mints = rungMints(context, new PublicKey(rung.marketAddress));
    return {
      rung,
      yes: changes.get(mints.yes.toBase58()) ?? 0n,
      no: changes.get(mints.no.toBase58()) ?? 0n,
    };
  });

  const rows: NewFill[] = [];
  const bought = moves.filter((move) => move.yes > 0n || move.no > 0n);
  // A Prelist buy touches one rung, a range bet two. Each rung's pool vault shows what its leg
  // received, which splits the one USDC payment between the legs.
  const oneSided = bought.every((move) => move.yes > 0n !== move.no > 0n);
  if (bought.length > 0 && bought.length <= 2 && oneSided && usdc < 0n) {
    const inflows = bought.map(
      (move) =>
        tokenChanges(tx.meta as NonNullable<typeof tx.meta>, move.rung.marketAddress).get(
          collateral,
        ) ?? 0n,
    );
    const costs = splitCost(-usdc, inflows);
    bought.forEach(({ rung, yes, no }, i) => {
      rows.push({
        ...base,
        ladderId: rung.ladderId,
        rungIndex: rung.index,
        kind: "buy",
        side: yes > 0n ? "YES" : "NO",
        usdc: costs[i] ?? 0n,
        shares: yes > 0n ? yes : no,
      });
    });
  }

  const burned = moves.filter((move) => move.yes < 0n || move.no < 0n);
  if (bought.length === 0 && burned.length > 0 && usdc > 0n) {
    // The rung outcome may not be in the database yet: read the winners from the markets.
    const markets = await readMarkets(
      context,
      burned.map((move) => new PublicKey(move.rung.marketAddress)),
      keeperAuthority(),
    );
    const [only] = burned;
    if (burned.length === 1 && only && !markets[0]?.winner) {
      // Shares given up on an open rung for USDC: a sale back to the pool, one side only.
      const { rung, yes, no } = only;
      if (yes < 0n !== no < 0n) {
        rows.push({
          ...base,
          ladderId: rung.ladderId,
          rungIndex: rung.index,
          kind: "sell",
          side: yes < 0n ? "YES" : "NO",
          usdc,
          shares: -(yes < 0n ? yes : no),
        });
      }
    }
    burned.forEach(({ rung, yes, no }, i) => {
      const winner = markets[i]?.winner;
      if (!winner) return;
      const shares = -(winner === "YES" ? yes : no);
      if (shares <= 0n) return;
      // Each winning share pays exactly 1 test USDC.
      rows.push({
        ...base,
        ladderId: rung.ladderId,
        rungIndex: rung.index,
        kind: "claim",
        side: winner,
        usdc: shares,
        shares,
      });
    });
  }

  await recordFills(getDb(), rows);
}
