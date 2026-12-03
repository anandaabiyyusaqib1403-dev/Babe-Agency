import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync } from "fflate";
import {
  createFinanceReportCsv,
  createFinanceReportWorkbook,
  reportExportRows,
} from "../src/lib/finance-report-exports.mjs";

const transactions = [
  {
    transaction_date: "2026-11-01",
    transaction_number: "FIN-001",
    description: '=HYPERLINK("https://example.test"), Client "A"\nSecond line',
    reference_number: null,
    transaction_type: "income",
    amount: "125000.00",
    account_name: "Bank",
    destination_account_name: null,
    category_name: "Services",
    client_name: "Client A",
  },
  {
    transaction_date: "2026-11-02",
    transaction_number: "FIN-002",
    description: "Production",
    reference_number: "REF-1",
    transaction_type: "expense",
    amount: "25000.00",
    account_name: "Bank",
    destination_account_name: null,
    category_name: "Production",
    client_name: null,
  },
  {
    transaction_date: "2026-11-03",
    transaction_number: "FIN-003",
    description: "Move funds",
    reference_number: null,
    transaction_type: "transfer",
    amount: "50000.00",
    account_name: "Bank",
    destination_account_name: "Cash",
    category_name: null,
    client_name: null,
  },
];

const snapshot = {
  report_number: "BABE-FIN-2026-000001",
  report_type: "cash_flow",
  period_start: "2026-11-01",
  period_end: "2026-11-30",
  currency: "IDR",
  prepared_by: "Finance",
  cash_flow: {
    opening_balance: "100000.00",
    opening_balance_added: "0.00",
    inflow: "125000.00",
    outflow: "25000.00",
    net: "100000.00",
    closing_balance: "200000.00",
  },
  summary: {
    income: "125000.00",
    expenses: "25000.00",
    net_result: "100000.00",
    income_by_category: [{ label: "Services", amount: "125000.00" }],
    expense_by_category: [{ label: "Production", amount: "25000.00" }],
    account_report: [{
      name: "Bank",
      opening_balance: "100000.00",
      opening_balance_added: "0.00",
      income: "125000.00",
      expenses: "25000.00",
      transfer_in: "0.00",
      transfer_out: "50000.00",
      closing_balance: "150000.00",
    }],
  },
  transactions,
};

test("cash flow export rows use cash totals and retain transfers as account movement", () => {
  const rows = reportExportRows(snapshot);
  assert.equal(rows.transactions.length, 3);
  assert.deepEqual(rows.metrics.slice(0, 6), [
    ["Saldo awal", "100000.00"],
    ["Saldo awal akun yang dibuka pada periode", "0.00"],
    ["Kas masuk", "125000.00"],
    ["Kas keluar", "25000.00"],
    ["Arus kas bersih", "100000.00"],
    ["Saldo akhir", "200000.00"],
  ]);
  assert.equal(rows.accountRows[0][6], "50000.00");
});

test("income and expense exports exclude unrelated transaction types", () => {
  assert.deepEqual(reportExportRows({ ...snapshot, report_type: "income" }).transactions.map(row => row.transaction_type), ["income"]);
  assert.deepEqual(reportExportRows({ ...snapshot, report_type: "expense" }).transactions.map(row => row.transaction_type), ["expense"]);
});

test("CSV has a BOM, presentation metadata, escaped cells, and formula-safe text", () => {
  const csv = createFinanceReportCsv(snapshot, 2).toString("utf8");
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes('"BABE AGENCY"'));
  assert.ok(csv.includes('"report_number","version","report_type"'));
  assert.ok(csv.includes('"BABE-FIN-2026-000001","2","cash_flow"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""https://example.test""), Client ""A""\nSecond line"'));
  assert.ok(csv.includes('"125000.00"'));
  assert.ok(csv.includes('"Bank","Cash"'));
});

test("XLSX is a readable workbook with summary, transaction, account, and numeric cells", () => {
  const archive = unzipSync(createFinanceReportWorkbook(snapshot, { version_number: 2 }));
  const workbook = new TextDecoder().decode(archive["xl/workbook.xml"]);
  const transactionsSheet = new TextDecoder().decode(archive["xl/worksheets/sheet2.xml"]);
  const accountsSheet = new TextDecoder().decode(archive["xl/worksheets/sheet4.xml"]);

  assert.match(workbook, /name="Ringkasan"/);
  assert.match(workbook, /name="Transaksi"/);
  assert.match(workbook, /name="Akun"/);
  assert.match(transactionsSheet, /<c r="F2"[^>]*><v>125000\.00<\/v><\/c>/);
  assert.match(transactionsSheet, /Akun tujuan/);
  assert.match(transactionsSheet, /Cash/);
  assert.match(accountsSheet, /Saldo awal akun baru/);
  assert.match(accountsSheet, /<c r="G2"(?: s="\d+")?><v>50000\.00<\/v><\/c>/);
});
