export type InvoicePackageQuotaDetail = { content_type: string; quota: number };

export function invoicePackageQuotaDetails(value: unknown): InvoicePackageQuotaDetail[] {
  if (!Array.isArray(value)) throw new TypeError("invoice_package_quota_invalid");

  return value.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TypeError("invoice_package_quota_invalid");
    }

    const record = entry as Record<string, unknown>;
    if (
      typeof record.content_type !== "string"
      || !record.content_type.trim()
      || typeof record.quota !== "number"
      || !Number.isInteger(record.quota)
      || record.quota < 0
    ) {
      throw new TypeError("invoice_package_quota_invalid");
    }

    return { content_type: record.content_type.trim(), quota: record.quota };
  }).sort((left, right) => left.content_type.localeCompare(right.content_type));
}
