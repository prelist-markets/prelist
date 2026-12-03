import { type Connection, PublicKey } from "@solana/web3.js";

/** Pyth push-oracle program that owns the sponsored price accounts (PDAs) on Solana mainnet. */
export const PYTH_PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
/** The Pyth receiver program; every price account it writes is owned by it. */
export const PYTH_RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

export interface PythPrice {
  feedId: string;
  account: string;
  priceUsd: number;
  confUsd: number;
  /** Unix seconds when Pyth publishers produced this price. */
  publishTime: number;
  /** Slot in which the price was written on chain. */
  postedSlot: number;
  /** Full means the update was verified against every guardian signature. */
  verification: "full" | "partial";
}

function normalizeFeedId(feedId: string): string {
  const hex = feedId.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new RangeError(`invalid Pyth feed id ${feedId}`);
  return hex;
}

/** The price account for a feed on shard 0, the shard Pyth's sponsored updates use. */
export function pythPriceAccount(feedId: string): PublicKey {
  const shard = Buffer.alloc(2);
  const [address] = PublicKey.findProgramAddressSync(
    [shard, Buffer.from(normalizeFeedId(feedId), "hex")],
    PYTH_PUSH_ORACLE,
  );
  return address;
}

/**
 * Decodes a PriceUpdateV2 account: discriminator, write authority,
 * verification level, price message, posted slot.
 */
export function decodePythPriceUpdate(account: string, data: Buffer): PythPrice {
  let o = 8 + 32;
  const level = data.readUInt8(o);
  // VerificationLevel is an enum: Partial { num_signatures: u8 } = 0, Full = 1.
  o += level === 0 ? 2 : 1;
  const feedId = data.subarray(o, o + 32).toString("hex");
  o += 32;
  const price = data.readBigInt64LE(o);
  o += 8;
  const conf = data.readBigUInt64LE(o);
  o += 8;
  const exponent = data.readInt32LE(o);
  o += 4;
  const publishTime = Number(data.readBigInt64LE(o));
  o += 8 + 8 + 8 + 8; // publish_time, prev_publish_time, ema_price, ema_conf
  const postedSlot = Number(data.readBigUInt64LE(o));
  const scale = 10 ** exponent;
  return {
    feedId,
    account,
    priceUsd: Number(price) * scale,
    confUsd: Number(conf) * scale,
    publishTime,
    postedSlot,
    verification: level === 1 ? "full" : "partial",
  };
}

/**
 * Latest on-chain Pyth price for a feed, read from Solana mainnet. Free and
 * keyless, but the account holds only the newest price, so callers that need
 * a price at a given time must read it then. Null when the account doesn't exist.
 */
export async function readPythPrice(
  mainnet: Connection,
  feedId: string,
): Promise<PythPrice | null> {
  const address = pythPriceAccount(feedId);
  const info = await mainnet.getAccountInfo(address, "confirmed");
  if (!info) return null;
  if (!info.owner.equals(PYTH_RECEIVER)) {
    throw new Error(`${address.toBase58()} is not owned by the Pyth receiver`);
  }
  const decoded = decodePythPriceUpdate(address.toBase58(), info.data);
  if (decoded.feedId !== normalizeFeedId(feedId)) {
    throw new Error(`${address.toBase58()} holds feed ${decoded.feedId}, not ${feedId}`);
  }
  return decoded;
}
