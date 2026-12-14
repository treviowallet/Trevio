import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_ATOMIC,
  parseUsdc,
  formatUsdc,
  parseBrl,
  formatBrl,
  quoteUsdc,
  decimalRate,
} from "../../src/utils/money.js";
import { jsonObject, financial } from "../../src/utils/json.js";
import { payloadHash } from "../../src/utils/idempotency.js";

test("USDC and BRL roundtrip exact atomic amounts including signed BIGINT maximum", () => {
  assert.equal(parseUsdc("0.000001"), 1n);
  assert.equal(parseBrl("0.01"), 1n);
  assert.equal(formatUsdc(1n), "0.000001");
  for (const value of [0n, 1n, 999999n, 1000000n, MAX_ATOMIC]) {
    assert.equal(parseUsdc(formatUsdc(value), true), value);
    assert.equal(parseBrl(formatBrl(value), true), value);
  }
  for (const invalid of [
    "-1",
    "+1",
    "1e2",
    "NaN",
    "Infinity",
    "1,00",
    "01",
    " 1",
    "1 ",
    ".1",
    "1.",
    "0",
    "0.0000001",
    "9223372036854.775808",
    1,
    0.1,
    null,
  ])
    assert.throws(() => parseUsdc(invalid));
  assert.throws(() => parseBrl("1.001"));
});

test("sandbox exchange subtracts cents then floors exact rational arithmetic", () => {
  assert.equal(quoteUsdc(parseBrl("5000"), parseBrl("9.90"), parseBrl("20"), "5.08"), 978366141n);
  assert.equal(quoteUsdc(1n, 0n, 0n, "3"), 3333n);
  assert.deepEqual(decimalRate("5.08000000"), { numerator: 508000000n, denominator: 100000000n });
  for (const rate of ["0", "-5", "5e0", "5.000000001"]) assert.throws(() => decimalRate(rate));
  assert.throws(() => quoteUsdc(100n, 50n, 50n, "5"));
  assert.throws(() => quoteUsdc(MAX_ATOMIC, 0n, 0n, "0.00000001"));
});

test("DTO and snapshots use explicit money strings; hashing is stable and rejects raw bigint", () => {
  const value = jsonObject({
    amount: financial.usdc(MAX_ATOMIC),
    fee: financial.brl(2990n),
    at: new Date("2026-10-07Z"),
    slot: 9n.toString(),
  });
  assert.equal(value.amount, "9223372036854.775807");
  assert.equal(value.fee, "29.90");
  assert.doesNotThrow(() => JSON.stringify(value));
  assert.equal(
    payloadHash({ b: 2, a: { amount: "1.000000" } }),
    payloadHash({ a: { amount: "1.000000" }, b: 2 }),
  );
  assert.notEqual(payloadHash({ amount: "1.000000" }), payloadHash({ amount: "2.000000" }));
  assert.throws(() => jsonObject({ amount: 1n }));
  assert.throws(() => payloadHash({ amount: Infinity }));
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  assert.throws(() => payloadHash(circular));
});
