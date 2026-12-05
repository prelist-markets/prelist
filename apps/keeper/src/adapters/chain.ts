import {
  ChainError,
  createChainContext,
  createRungInstructions,
  DEVNET,
  marginalYesPrice,
  readMarkets,
  resolveRungInstructions,
  rungMarketId,
  sendInstructions,
} from "@prelist/chain";
import { type Connection, type Keypair, PublicKey } from "@solana/web3.js";
import { type ChainPort, MarketNotExpiredError } from "../ports";

/** `history` answers signature lookups, for RPCs whose devnet nodes keep no transaction history. */
export function createChainAdapter(
  connection: Connection,
  keypair: Keypair,
  history: Connection = connection,
): ChainPort {
  const context = createChainContext(connection, DEVNET);
  const authority = keypair.publicKey;

  const readOne = async (market: PublicKey) =>
    (await readMarkets(context, [market], authority))[0] ?? null;

  /** The first transaction touching the market is the one that created it. */
  const creationSignature = async (market: PublicKey): Promise<string> => {
    const signatures = await history.getSignaturesForAddress(market, { limit: 1000 }, "confirmed");
    const first = signatures.at(-1);
    if (!first) throw new Error(`no transactions found for ${market.toBase58()}`);
    return first.signature;
  };

  const latestSignature = async (market: PublicKey): Promise<string> => {
    const [latest] = await history.getSignaturesForAddress(market, { limit: 1 }, "confirmed");
    if (!latest) throw new Error(`no transactions found for ${market.toBase58()}`);
    return latest.signature;
  };

  return {
    authority: authority.toBase58(),

    async createRung(input) {
      const marketId = rungMarketId(input.ladderId, input.index);
      const market = context.pmAmm.marketPda(marketId);
      const found = { marketAddress: market.toBase58(), marketId };

      if (await readOne(market)) return { ...found, signature: await creationSignature(market) };
      const { instructions } = await createRungInstructions(context, {
        authority,
        endTs: input.endTs,
        name: input.name,
        initialPriceBps: input.initialPriceBps,
        liquidity: input.liquidity,
        marketId,
      });
      try {
        return { ...found, signature: await sendInstructions(connection, instructions, keypair) };
      } catch (err) {
        // The transaction may have landed even though confirmation failed.
        if (await readOne(market)) return { ...found, signature: await creationSignature(market) };
        throw err;
      }
    },

    async resolveRung({ marketAddress, outcome }) {
      const market = new PublicKey(marketAddress);
      const alreadyResolved = async () => {
        const state = await readOne(market);
        if (!state?.resolved) return null;
        if (state.winner !== outcome) {
          throw new Error(
            `${marketAddress} is already resolved ${state.winner}, expected ${outcome}`,
          );
        }
        return { signature: await latestSignature(market) };
      };

      const earlier = await alreadyResolved();
      if (earlier) return earlier;
      try {
        const instructions = await resolveRungInstructions(context, { authority, market, outcome });
        return { signature: await sendInstructions(connection, instructions, keypair) };
      } catch (err) {
        if (err instanceof ChainError && err.is("MarketNotExpired")) {
          throw new MarketNotExpiredError(`${marketAddress} has not expired on chain yet`);
        }
        const landed = await alreadyResolved();
        if (landed) return landed;
        throw err;
      }
    },

    async yesPrices(addresses) {
      if (addresses.length === 0) return [];
      const states = await readMarkets(
        context,
        addresses.map((a) => new PublicKey(a)),
        authority,
      );
      return states.map((state) => {
        if (!state) return null;
        try {
          return marginalYesPrice(state);
        } catch {
          return null; // expired and unresolved: no live price
        }
      });
    },
  };
}
