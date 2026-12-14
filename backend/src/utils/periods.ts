import { Temporal } from "@js-temporal/polyfill";

export type PeriodType = "MONTHLY" | "WEEKLY" | "ONE_TIME";
export type Period = { start: Date; end: Date | null };
export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

export function isIanaTimezone(value: string): boolean {
  // Temporal also accepts numeric offsets, but business periods require IANA.
  if (/^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function civilDay(now: Date, timezone: string) {
  if (!isIanaTimezone(timezone)) throw new RangeError("Invalid IANA timezone");
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timezone)
    .toPlainDate();
}

function bounds(start: Temporal.PlainDate, end: Temporal.PlainDate, timezone: string): Period {
  return {
    start: new Date(start.toZonedDateTime(timezone).epochMilliseconds),
    end: new Date(end.toZonedDateTime(timezone).epochMilliseconds),
  };
}

export function dailyPeriod(timezone: string, clock: Clock = systemClock): Period {
  const day = civilDay(clock(), timezone);
  return bounds(day, day.add({ days: 1 }), timezone);
}

export function policyPeriod(
  type: PeriodType,
  timezone: string,
  clock: Clock = systemClock,
  oneTimeAnchor?: Date,
): Period {
  const now = clock();
  const day = civilDay(now, timezone);
  if (type === "ONE_TIME") {
    if (!oneTimeAnchor || !Number.isFinite(oneTimeAnchor.getTime()) || oneTimeAnchor > now)
      throw new RangeError("ONE_TIME requires an existing historical anchor");
    return { start: new Date(oneTimeAnchor), end: null };
  }
  if (type === "MONTHLY") {
    const start = day.with({ day: 1 });
    return bounds(start, start.add({ months: 1 }), timezone);
  }
  const start = day.subtract({ days: day.dayOfWeek - 1 });
  return bounds(start, start.add({ weeks: 1 }), timezone);
}

export function contains(period: Period, instant: Date): boolean {
  return instant >= period.start && (period.end === null || instant < period.end);
}

export function periodJson(period: Period): { start: string; end: string | null } {
  return { start: period.start.toISOString(), end: period.end?.toISOString() ?? null };
}
