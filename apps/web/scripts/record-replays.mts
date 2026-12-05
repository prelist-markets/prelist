/**
 * Records CoinGecko inputs for the launch replays into src/data/replays.json. The page runs the
 * settlement engine on this record, so replays don't depend on the API at view time and every
 * input can be audited. Run from the repo root:
 *   pnpm --filter @prelist/web record-replays
 */
import { writeFile } from "node:fs/promises";
import { DataClient, recordReplayInputs } from "@prelist/data";

/** Well-known Solana launches; the replay finds each one's launch and settlement time itself. */
const LAUNCHES: Record<string, string> = {
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  W: "85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ",
  TNSR: "TNSRxcUxoT9xBG3de7PiJyTDYu7kskLqcpddxnEJAS6",
  KMNO: "KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS",
  DRIFT: "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7",
  CLOUD: "CLoUDKc4Ane7HeQcPpE3YHnznRxhMimJ4MyaUqyHFzAu",
  ME: "MEFNBXixkEbait3xn9bkm8WsJzXtVsaJEn4c8Sam21u",
  TRUMP: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
  LAYER: "LAYER4xPpTCb3QL8S9u41EAhAX7mhBn8Q6xMTwY2Yzc",
  PUMP: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
  "2Z": "J6pQQ3FAcJQeWPPGppWRb4nM8jU3wLyYbRrLh7feMfvd",
  MET: "METvsvVRapdj9cFLzq4Tr43xK4tAjQfwX76z3n6mWQL",
};

const client = new DataClient();
const records = [];
for (const [symbol, mint] of Object.entries(LAUNCHES)) {
  const inputs = await recordReplayInputs(client, mint);
  if (inputs.symbol.toUpperCase() !== symbol) {
    throw new Error(`${mint} is ${inputs.symbol} on CoinGecko, expected ${symbol}`);
  }
  console.log(
    symbol,
    new Date(inputs.settleTime * 1000).toISOString(),
    `${inputs.sources.length} requests`,
  );
  records.push(inputs);
}
const out = new URL("../src/data/replays.json", import.meta.url);
await writeFile(out, `${JSON.stringify(records)}\n`);
console.log(`wrote ${records.length} launches`);
