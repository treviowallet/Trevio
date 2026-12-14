import assert from "node:assert/strict";
import { test } from "node:test";
import {
  policyPeriod,
  dailyPeriod,
  contains,
  periodJson,
  isIanaTimezone,
} from "../../src/utils/periods.js";

test("calendar month and Monday week use company IANA boundaries across year/month", () => {
  const clock = () => new Date("2026-01-01T01:00:00Z"); // Still December in São Paulo.
  assert.deepEqual(periodJson(policyPeriod("MONTHLY", "America/Sao_Paulo", clock)), {
    start: "2025-12-01T03:00:00.000Z",
    end: "2026-01-01T03:00:00.000Z",
  });
  assert.deepEqual(periodJson(policyPeriod("WEEKLY", "America/Sao_Paulo", clock)), {
    start: "2025-12-29T03:00:00.000Z",
    end: "2026-01-05T03:00:00.000Z",
  });
  const monday = policyPeriod("WEEKLY", "UTC", () => new Date("2026-01-05Z"));
  assert.equal(monday.start.toISOString(), "2026-01-05T00:00:00.000Z");
  assert.equal(contains(monday, monday.start), true);
  assert.equal(contains(monday, monday.end!), false);
});

test("civil days and weeks retain DST boundaries instead of adding fixed UTC hours", () => {
  const spring = dailyPeriod("America/New_York", () => new Date("2026-03-08T12:00:00Z"));
  const autumn = dailyPeriod("America/New_York", () => new Date("2026-11-01T12:00:00Z"));
  assert.equal(spring.end!.getTime() - spring.start.getTime(), 23 * 3600000);
  assert.equal(autumn.end!.getTime() - autumn.start.getTime(), 25 * 3600000);
  const historicalMidnight = dailyPeriod(
    "America/Sao_Paulo",
    () => new Date("2018-11-04T12:00:00Z"),
  );
  assert.equal(historicalMidnight.start.toISOString(), "2018-11-04T03:00:00.000Z");
});

test("ONE_TIME requires a historical anchor and never acquires a monthly end", () => {
  const anchor = new Date("2020-01-01Z");
  assert.deepEqual(
    policyPeriod("ONE_TIME", "UTC", () => new Date("2026-10-07Z"), anchor),
    { start: anchor, end: null },
  );
  assert.throws(() => policyPeriod("ONE_TIME", "UTC"));
  assert.equal(isIanaTimezone("+03:00"), false);
  assert.equal(isIanaTimezone("Wrong/Zone"), false);
});
