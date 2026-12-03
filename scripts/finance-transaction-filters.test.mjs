import assert from "node:assert/strict";
import test from "node:test";
import { combineTransactionFilterGroups, transactionSearchFilter } from "../src/lib/finance-transactions.ts";

test("search covers transaction number, description, and reference number", () => {
  assert.equal(
    transactionSearchFilter("FIN-123"),
    'transaction_number.ilike."%FIN-123%",description.ilike."%FIN-123%",reference_number.ilike."%FIN-123%"',
  );
});

test("combines account and text search groups as ANDed clauses", () => {
  assert.equal(
    combineTransactionFilterGroups(["account_id.eq.account,destination_account_id.eq.account", "description.ilike.%term%"]),
    "and(or(account_id.eq.account,destination_account_id.eq.account),or(description.ilike.%term%))",
  );
  assert.equal(combineTransactionFilterGroups([]), "");
});

test("search escapes PostgREST delimiters and treats SQL wildcards literally", () => {
  assert.equal(
    transactionSearchFilter('x,y")or(status.eq.posted),%_\\'),
    'transaction_number.ilike."%x,y\\")or(status.eq.posted),\\%\\_\\\\%",description.ilike."%x,y\\")or(status.eq.posted),\\%\\_\\\\%",reference_number.ilike."%x,y\\")or(status.eq.posted),\\%\\_\\\\%"',
  );
});
