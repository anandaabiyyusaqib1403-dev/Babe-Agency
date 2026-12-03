export type CashFlowLedgerRecord = {
  id: string;
  transaction_date: string;
  sort_time?: string;
  description: string;
  transaction_type: "income" | "expense" | "transfer" | "opening_balance";
  amount: string;
  transaction_number?: string | null;
  reference_number?: string | null;
  status?: "draft" | "posted" | "voided" | null;
  account_name: string | null;
  destination_account_name: string | null;
  category_name: string | null;
  client_name: string | null;
  cash_in: string;
  cash_out: string;
  opening_balance_added: string;
};

export type CashFlowBreakdownRow = { label: string; amount: bigint; percentageTenths: bigint };

export function calculateRunningBalances<T extends CashFlowLedgerRecord>(
  openingBalance: string,
  records: readonly T[],
  toMinorUnits: (value: string) => bigint,
): { record: T; balance: bigint }[] {
  let balance = toMinorUnits(openingBalance);
  return records.map((record) => {
    if (record.transaction_type === "opening_balance"
      || record.status === "posted"
      || record.status === undefined) {
      balance += toMinorUnits(record.opening_balance_added)
        + toMinorUnits(record.cash_in)
        - toMinorUnits(record.cash_out);
    }
    return { record, balance };
  });
}

export function calculateCashFlowBreakdown(
  records: readonly CashFlowLedgerRecord[],
  direction: "inflow" | "outflow",
  groupBy: "category" | "client" | "account",
  toMinorUnits: (value: string) => bigint,
): CashFlowBreakdownRow[] {
  const amounts = new Map<string, bigint>();
  for (const record of records) {
    if (record.status === "draft" || record.status === "voided") continue;
    const amount = toMinorUnits(direction === "inflow" ? record.cash_in : record.cash_out);
    if (amount <= BigInt(0)) continue;

    const label = groupBy === "category"
      ? record.category_name ?? (record.transaction_type === "transfer"
        ? direction === "inflow" ? "Transfer masuk" : "Transfer keluar"
        : "Tanpa kategori")
      : groupBy === "client"
        ? record.client_name ?? "Tanpa client"
        : direction === "inflow" && record.transaction_type === "transfer"
          ? record.destination_account_name ?? "Akun tujuan"
          : record.account_name ?? "Akun tidak diketahui";
    amounts.set(label, (amounts.get(label) ?? BigInt(0)) + amount);
  }

  const total = [...amounts.values()].reduce((sum, amount) => sum + amount, BigInt(0));
  return [...amounts.entries()]
    .map(([label, amount]) => ({
      label,
      amount,
      percentageTenths: total === BigInt(0)
        ? BigInt(0)
        : (amount * BigInt(1000) + total / BigInt(2)) / total,
    }))
    .sort((left, right) => left.amount === right.amount ? left.label.localeCompare(right.label) : left.amount > right.amount ? -1 : 1);
}

export function paginateCashFlowRows<T>(rows: readonly T[], page: number, pageSize = 25) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new Error("Cash-flow page size must be a positive safe integer.");
  }
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const requestedPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  const safePage = Math.min(requestedPage, totalPages);
  const from = (safePage - 1) * pageSize;
  return {
    rows: rows.slice(from, from + pageSize),
    page: safePage,
    pageSize,
    totalRows: rows.length,
    totalPages,
  };
}
