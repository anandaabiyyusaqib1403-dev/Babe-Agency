export type FinanceTransactionType = "income" | "expense" | "transfer";

export function getFinanceTypeChangeDefaults(
  currentType: FinanceTransactionType,
  nextType: FinanceTransactionType,
) {
  if (currentType === nextType) return null;

  return {
    type: nextType,
    accountId: "",
    destinationAccountId: "",
    categoryId: "",
  };
}

export function getFinanceDestinationAccounts<T extends { id: string }>(
  accounts: readonly T[],
  sourceAccountId: string,
): T[] {
  return accounts.filter((account) => account.id !== sourceAccountId);
}
