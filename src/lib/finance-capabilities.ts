export const financeCapabilities = [
  "finance.read",
  "finance.account.read",
  "finance.account.manage",
  "finance.transaction.write",
  "finance.transaction.edit_draft",
  "finance.transaction.post",
  "finance.transaction.void",
  "finance.report.read",
  "finance.report.export",
] as const;

export type FinanceCapability = (typeof financeCapabilities)[number];

export const financeCapabilityDetails: ReadonlyArray<{
  capability: FinanceCapability;
  label: string;
  description: string;
  icon: "overview" | "account" | "transaction" | "report";
}> = [
  { capability: "finance.read", label: "Baca ringkasan, arus kas, dan transaksi", description: "Melihat ringkasan keuangan, arus kas, dan transaksi.", icon: "overview" },
  { capability: "finance.account.read", label: "Lihat akun dan kategori", description: "Melihat daftar akun keuangan dan kategori.", icon: "account" },
  { capability: "finance.account.manage", label: "Kelola akun dan kategori", description: "Membuat dan mengubah akun keuangan serta kategori.", icon: "account" },
  { capability: "finance.transaction.write", label: "Buat draft transaksi", description: "Membuat transaksi baru dalam status draft.", icon: "transaction" },
  { capability: "finance.transaction.edit_draft", label: "Edit draft transaksi", description: "Mengubah transaksi yang masih berstatus draft.", icon: "transaction" },
  { capability: "finance.transaction.post", label: "Posting transaksi", description: "Mem-posting transaksi sesuai alur keuangan.", icon: "transaction" },
  { capability: "finance.transaction.void", label: "Batalkan transaksi (dengan audit)", description: "Membatalkan transaksi; perubahan dicatat dalam audit.", icon: "transaction" },
  { capability: "finance.report.read", label: "Lihat laporan", description: "Melihat laporan keuangan.", icon: "report" },
  { capability: "finance.report.export", label: "Ekspor laporan", description: "Mengekspor laporan keuangan.", icon: "report" },
];

export function isFinanceCapability(value: string): value is FinanceCapability {
  return financeCapabilities.some((capability) => capability === value);
}
