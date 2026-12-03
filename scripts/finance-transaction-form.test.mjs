import assert from "node:assert/strict";
import test from "node:test";
import { getFinanceTypeChangeDefaults, getFinanceDestinationAccounts } from "../src/lib/finance-transaction-form.ts";

test("changing transaction type clears account and category selections", () => {
  assert.deepEqual(getFinanceTypeChangeDefaults("income", "transfer"), {
      type: "transfer",
      accountId: "",
      destinationAccountId: "",
      categoryId: "",
  });
});

test("reselecting the active transaction type preserves current selections", () => {
  assert.equal(getFinanceTypeChangeDefaults("income", "income"), null);
});

test("transfer destination options exclude the selected source account", () => {
  const accounts = [
    { id: "cash", name: "Kas" },
    { id: "bank", name: "Bank" },
  ];

  assert.deepEqual(getFinanceDestinationAccounts(accounts, "cash"), [
    { id: "bank", name: "Bank" },
  ]);
  assert.deepEqual(getFinanceDestinationAccounts(accounts, ""), accounts);
});
