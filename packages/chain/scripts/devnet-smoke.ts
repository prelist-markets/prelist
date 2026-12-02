/**
 * End-to-end devnet check: create a rung, quote and buy YES from a separate
 * trader, resolve after the close, and claim. Run with:
 *   PRELIST_KEEPER_KEYPAIR=path/to/keypair.json pnpm --filter @prelist/chain smoke
 */
import { readFileSync } from "node:fs";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import {
  ChainError,
  claimInstructions,
  createChainContext,
  createRungInstructions,
  DEVNET,
  marginalYesPrice,
  minimumOutput,
  quoteSwap,
  readMarkets,
  resolveRungInstructions,
  sendInstructions,
  swapInstructions,
} from "../src";

const RPC_URL = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
const KEYPAIR_PATH = process.env.PRELIST_KEEPER_KEYPAIR;
const USDC = 1_000_000n;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const explorer = (signature: string) => `https://solscan.io/tx/${signature}?cluster=devnet`;

async function main() {
  if (!KEYPAIR_PATH) throw new Error("set PRELIST_KEEPER_KEYPAIR to the keeper keypair file");
  const keeper = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(KEYPAIR_PATH, "utf8"))),
  );
  const connection = new Connection(RPC_URL, "confirmed");
  const context = createChainContext(connection, DEVNET);
  const mint = DEVNET.collateralMint;

  const sol = (await connection.getBalance(keeper.publicKey)) / LAMPORTS_PER_SOL;
  console.log(`keeper ${keeper.publicKey.toBase58()}: ${sol} SOL`);
  if (sol < 0.1) throw new Error("keeper needs at least 0.1 devnet SOL");

  // 1. Create a rung that closes in six minutes.
  const endTs = Math.floor(Date.now() / 1_000) + 360;
  const rung = await createRungInstructions(context, {
    authority: keeper.publicKey,
    endTs,
    name: "SMOKE > $1 · devnet test",
    initialPriceBps: 4_000,
    liquidity: 10n * USDC,
  });
  console.log(
    "created",
    rung.market.toBase58(),
    explorer(await sendInstructions(connection, rung.instructions, keeper)),
  );

  const [created] = await readMarkets(context, [rung.market], keeper.publicKey);
  if (!created) throw new Error("market not found after creation");
  if (created.endTs !== endTs) throw new Error(`end time ${created.endTs} != ${endTs}`);
  console.log(`price at open: ${marginalYesPrice(created).toFixed(6)} (seeded 0.400000)`);

  // 2. Fund a separate trader with SOL for fees and 5 USDC.
  const trader = Keypair.generate();
  const keeperUsdc = getAssociatedTokenAddressSync(mint, keeper.publicKey);
  const traderUsdc = getAssociatedTokenAddressSync(mint, trader.publicKey);
  await sendInstructions(
    connection,
    [
      SystemProgram.transfer({
        fromPubkey: keeper.publicKey,
        toPubkey: trader.publicKey,
        lamports: 0.05 * LAMPORTS_PER_SOL,
      }),
      createAssociatedTokenAccountIdempotentInstruction(
        keeper.publicKey,
        traderUsdc,
        trader.publicKey,
        mint,
      ),
      createTransferCheckedInstruction(
        keeperUsdc,
        mint,
        traderUsdc,
        keeper.publicKey,
        5n * USDC,
        DEVNET.collateralDecimals,
      ),
    ],
    keeper,
  );

  // 3. Quote by simulation, then buy YES with 1% slippage.
  const swap = {
    trader: trader.publicKey,
    market: rung.market,
    marketAuthority: keeper.publicKey,
    yesMint: created.yesMint,
    noMint: created.noMint,
    direction: "usdcToYes" as const,
    amountIn: 2n * USDC,
  };
  const quote = await quoteSwap(context, swap);
  const minOutput = minimumOutput(quote, 100);
  const swapSig = await sendInstructions(
    connection,
    await swapInstructions(context, { ...swap, minOutput }),
    trader,
  );
  const yesAccount = getAssociatedTokenAddressSync(created.yesMint, trader.publicKey);
  const yesHeld = (await getAccount(connection, yesAccount)).amount;
  const drift = Number(quote.output - yesHeld) / Number(quote.output);
  console.log(
    `bought ${yesHeld} YES (quoted ${quote.output}, drift ${(drift * 100).toFixed(4)}%)`,
    explorer(swapSig),
  );
  // Liquidity decays every second, so fills drift slightly from the quote; minOutput bounds it.
  if (yesHeld < minOutput) throw new Error(`filled ${yesHeld}, below minimum ${minOutput}`);
  if (Math.abs(drift) > 0.005) throw new Error(`fill drifted ${drift} from the quote`);

  const [afterBuy] = await readMarkets(context, [rung.market], keeper.publicKey);
  console.log(`price after buy: ${afterBuy ? marginalYesPrice(afterBuy).toFixed(6) : "n/a"}`);

  // 4. Resolve YES once the on-chain clock passes the close.
  console.log(`waiting for close at ${new Date(endTs * 1_000).toISOString()}`);
  await sleep(Math.max(0, endTs * 1_000 - Date.now()));
  for (;;) {
    try {
      const sig = await sendInstructions(
        connection,
        await resolveRungInstructions(context, {
          authority: keeper.publicKey,
          market: rung.market,
          outcome: "YES",
        }),
        keeper,
      );
      console.log("resolved YES", explorer(sig));
      break;
    } catch (error) {
      if (error instanceof ChainError && error.is("MarketNotExpired")) {
        await sleep(5_000);
        continue;
      }
      throw error;
    }
  }

  // 5. Claim: each YES token pays 1 USDC base unit.
  const before = (await getAccount(connection, traderUsdc)).amount;
  const claimSig = await sendInstructions(
    connection,
    await claimInstructions(context, {
      trader: trader.publicKey,
      market: rung.market,
      yesMint: created.yesMint,
      noMint: created.noMint,
    }),
    trader,
  );
  const received = (await getAccount(connection, traderUsdc)).amount - before;
  console.log(`claimed ${received} base units`, explorer(claimSig));
  if (received !== yesHeld) throw new Error(`claimed ${received}, expected ${yesHeld}`);
  console.log("smoke test passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
