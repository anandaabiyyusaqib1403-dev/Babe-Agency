import assert from "node:assert/strict";
import test from "node:test";
import { formatIdr, formatMinorUnits, toMinorUnits } from "../src/lib/finance-format.ts";

test("formats IDR with Indonesian grouping and no fractional display", () => {
  assert.equal(formatIdr("1500000"), "Rp 1.500.000");
  assert.equal(formatIdr("1499999.50"), "Rp 1.500.000");
  assert.equal(formatIdr("-1250000"), "Rp -1.250.000");
});

test("money conversion retains exact minor units for large values", () => {
  const total = toMinorUnits("99999999999999999.99") + toMinorUnits("0.01");
  assert.equal(total, toMinorUnits("100000000000000000.00"));
  assert.equal(formatMinorUnits(total), "Rp 100.000.000.000.000.000");
});

test("rejects malformed or over-precision monetary input", () => {
  assert.throws(() => toMinorUnits("1,000"), /Invalid monetary value/);
  assert.throws(() => toMinorUnits("1.001"), /Invalid monetary value/);
});
