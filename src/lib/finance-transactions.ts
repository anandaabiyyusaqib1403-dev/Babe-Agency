export function transactionSearchFilter(search: string): string {
  const escaped = search
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/[%_]/g, "\\$&");
  const pattern = `"%${escaped}%"`;
  return [
    `transaction_number.ilike.${pattern}`,
    `description.ilike.${pattern}`,
    `reference_number.ilike.${pattern}`,
  ].join(",");
}

export function combineTransactionFilterGroups(groups: readonly string[]): string {
  if (!groups.length) return "";
  if (groups.length === 1) return groups[0];
  return `and(${groups.map((group) => `or(${group})`).join(",")})`;
}
