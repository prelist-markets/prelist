import { RULES } from "../rules";

const DAY = 86_400;

/** Times are unix seconds (UTC) throughout. */
function utcMidnight(time: number): number {
  return Math.floor(time / DAY) * DAY;
}

function closeOn(midnight: number): number {
  return midnight + RULES.settlement.hourUtc * 3_600;
}

/** Next daily close (16:00 UTC) that leaves at least the pm-AMM minimum market duration. */
export function nextDailySettlement(now: number): number {
  let close = closeOn(utcMidnight(now));
  while (close - now < RULES.minMarketSeconds) close += DAY;
  return close;
}

/** Next Friday close (16:00 UTC) that leaves at least the pm-AMM minimum market duration. */
export function nextWeeklySettlement(now: number): number {
  let close = closeOn(utcMidnight(now));
  while (
    close - now < RULES.minMarketSeconds ||
    weekdayUtc(close) !== RULES.settlement.weeklyDayUtc
  ) {
    close += DAY;
  }
  return close;
}

/** Launch ladders settle at 16:00 UTC on the calendar day (UTC) after launch. */
export function launchSettlement(launchTime: number): number {
  return closeOn(utcMidnight(launchTime) + DAY);
}

/** 0 = Sunday … 6 = Saturday. The unix epoch was a Thursday. */
function weekdayUtc(time: number): number {
  return (Math.floor(time / DAY) + 4) % 7;
}
