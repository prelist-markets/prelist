import Coingecko from "@coingecko/coingecko-typescript";

/** The API answered, but with data we can't trust. */
export class DataError extends Error {
  override name = "DataError";
}

/**
 * Errors that mean "try again later" rather than "our request is wrong".
 * Settlement treats these as unavailable data and lets the rules retry.
 */
export function isTransient(err: unknown): boolean {
  return (
    err instanceof DataError ||
    err instanceof Coingecko.APIConnectionError ||
    err instanceof Coingecko.RateLimitError ||
    err instanceof Coingecko.InternalServerError
  );
}
