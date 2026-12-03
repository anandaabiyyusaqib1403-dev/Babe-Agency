import assert from "node:assert/strict";
import test from "node:test";
import { calculateCashFlowBreakdown, calculateRunningBalances, paginateCashFlowRows } from "../src/lib/cash-flow.ts";
import { toMinorUnits } from "../src/lib/finance-format.ts";

function record(id, cashIn = "0", cashOut = "0", openingBalanceAdded = "0") {
  return {
    id,
    transaction_date: "2026-11-01",
    description: id,
    transaction_type: "income",
    amount: cashIn === "0" ? cashOut : cashIn,
    account_name: null,
    destination_account_name: null,
    category_name: null,
    client_name: null,
    cash_in: cashIn,
    cash_out: cashOut,
    opening_balance_added: openingBalanceAdded,
  };
}

test("running balance includes posted income and expense movement", () => {
  const income = calculateRunningBalances("10000000", [record("income", "5000000")], toMinorUnits);
  const expense = calculateRunningBalances("10000000", [record("expense", "0", "3000000")], toMinorUnits);
  assert.equal(income.at(-1)?.balance, 1500000000n);
  assert.equal(expense.at(-1)?.balance, 700000000n);
});

test("account transfer in and out affect the account but net to zero agency cash", () => {
  const accountA = calculateRunningBalances("10000000", [record("transfer-out", "0", "2000000")], toMinorUnits);
  const accountB = calculateRunningBalances("5000000", [record("transfer-in", "2000000")], toMinorUnits);
  assert.equal(accountA.at(-1)?.balance, 800000000n);
  assert.equal(accountB.at(-1)?.balance, 700000000n);
  assert.equal((accountA.at(-1)?.balance ?? 0n) + (accountB.at(-1)?.balance ?? 0n), 1500000000n);
});

test("draft and voided records do not change balances", () => {
  const rows = calculateRunningBalances("10000000", [
    { ...record("draft", "5000000"), status: "draft" },
    { ...record("voided", "0", "3000000"), status: "voided" },
    { ...record("posted", "1000000"), status: "posted" },
  ], toMinorUnits);
  assert.deepEqual(rows.map(({ balance }) => balance), [1000000000n, 1000000000n, 1100000000n]);
});

test("breakdowns group only actual cash movement and keep transfers distinct", () => {
  const rows = [
    { ...record("income-a", "1000000"), category_name: "Jasa", client_name: "Klien A" },
    { ...record("income-b", "2000000"), category_name: "Jasa", client_name: "Klien B" },
    { ...record("draft", "9000000"), category_name: "Draft", status: "draft" },
    { ...record("transfer", "0"), transaction_type: "transfer", cash_in: "0", destination_account_name: "Bank B" },
  ];
  assert.deepEqual(
    calculateCashFlowBreakdown(rows, "inflow", "category", toMinorUnits).map(({ label, amount }) => [label, amount]),
    [["Jasa", 300000000n]],
  );
  assert.deepEqual(
    calculateCashFlowBreakdown(rows, "inflow", "client", toMinorUnits).map(({ label, amount }) => [label, amount]),
    [["Klien B", 200000000n], ["Klien A", 100000000n]],
  );
});

test("opening balance added during the period and pre-period opening remain distinct", () => {
  const rows = calculateRunningBalances("10000000", [
    record("new-account-opening", "0", "0", "3000000"),
    record("period-income", "5000000"),
  ], toMinorUnits);
  assert.deepEqual(rows.map(({ balance }) => balance), [1300000000n, 1800000000n]);
});

test("pagination preserves the full-ledger running balance before slicing", () => {
  const ledger = calculateRunningBalances("0", [
    ...Array.from({ length: 26 }, (_, index) => record(String(index + 1), "100")),
  ], toMinorUnits);
  const secondPage = paginateCashFlowRows(ledger, 2);
  assert.equal(secondPage.totalRows, 26);
  assert.equal(secondPage.rows.length, 1);
  assert.equal(secondPage.rows[0].balance, 260000n);
});

test("an empty ledger remains an empty successful result", () => {
  assert.deepEqual(calculateRunningBalances("0", [], toMinorUnits), []);
  assert.equal(paginateCashFlowRows([], 1).totalRows, 0);
});
