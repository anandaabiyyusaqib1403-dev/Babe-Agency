import { z } from "zod";

export type ServiceQuota = {
  id: string;
  name: string;
  total: number;
  used: number | null;
  unit: string;
};

export type CatalogPackage = {
  id: string;
  name: string;
  description: string;
  price: number;
  quotas: ServiceQuota[];
  active: boolean;
};

export const clientPackageStatusSchema = z.enum([
  "active",
  "paused",
  "completed",
  "cancelled",
]);

export type ClientPackageStatus = z.infer<typeof clientPackageStatusSchema>;

export type ClientPackage = {
  id: string;
  packageId: string;
  packageName: string;
  description: string;
  price: number;
  startDate: string;
  endDate: string;
  status: ClientPackageStatus;
  quotas: ServiceQuota[];
  createdAt: string;
};

export const serviceAssignmentInputSchema = z.object({
  packageId: z.string().uuid(),
  startDate: z.iso.date(),
  endDate: z.union([z.iso.date(), z.literal("")]),
}).refine(
  ({ startDate, endDate }) => !endDate || endDate >= startDate,
  { path: ["endDate"], message: "Tanggal berakhir harus sama atau setelah tanggal mulai." },
);

export type ServiceAssignmentInput = z.infer<typeof serviceAssignmentInputSchema>;

export const clientPackageStatusUpdateSchema = z.enum(["completed", "cancelled"]);
export type ClientPackageStatusUpdate = z.infer<typeof clientPackageStatusUpdateSchema>;

export type ServiceActionResult =
  | { ok: true }
  | { ok: false; message: string };

type CatalogPackageRow = {
  id: string;
  package_name: string;
  description: string | null;
  base_price: number | string;
};

type CatalogQuotaRow = {
  package_id: string;
  content_type: string;
  quota: number | string;
};

type ClientPackageRow = {
  id: string;
  package_id: string | null;
  package_name_snapshot: string;
  package_description_snapshot: string | null;
  package_price_snapshot: number | string;
  start_date: string;
  end_date: string | null;
  status: string;
  created_at: string;
};

type ClientQuotaRow = {
  id: string;
  client_package_id: string;
  content_type: string;
  quota: number | string;
};

type ClientQuotaUsageRow = {
  client_package_id: string;
  content_type: string;
  used: number | string;
};

function quotaNumber(value: number | string, label: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Nilai ${label} kuota layanan tidak valid.`);
  }
  return parsed;
}

export function mapClientServiceCatalog(
  packageRows: CatalogPackageRow[],
  quotaRows: CatalogQuotaRow[],
): CatalogPackage[] {
  return packageRows.map((item) => ({
    id: item.id,
    name: item.package_name,
    description: item.description ?? "",
    price: quotaNumber(item.base_price, "harga"),
    quotas: quotaRows
      .filter((quota) => quota.package_id === item.id)
      .map((quota) => ({
        id: `${item.id}:${quota.content_type}`,
        name: quota.content_type,
        total: quotaNumber(quota.quota, "total"),
        used: 0,
        unit: "konten",
      })),
    active: true,
  }));
}

export function mapClientServiceAssignments(
  assignmentRows: ClientPackageRow[],
  quotaRows: ClientQuotaRow[],
  usageRows: ClientQuotaUsageRow[],
  usageAvailable = true,
): ClientPackage[] {
  const usageByQuota = new Map(
    usageRows.map((row) => [`${row.client_package_id}\u0000${row.content_type}`, row.used]),
  );

  return assignmentRows.map((item) => ({
    id: item.id,
    packageId: item.package_id ?? "",
    packageName: item.package_name_snapshot,
    description: item.package_description_snapshot ?? "",
    price: quotaNumber(item.package_price_snapshot, "harga"),
    startDate: item.start_date,
    endDate: item.end_date ?? "",
    status: clientPackageStatusSchema.parse(item.status),
    createdAt: item.created_at,
    quotas: quotaRows
      .filter((quota) => quota.client_package_id === item.id)
      .map((quota) => ({
        id: quota.id,
        name: quota.content_type,
        total: quotaNumber(quota.quota, "total"),
        used: usageAvailable
          ? quotaNumber(usageByQuota.get(`${item.id}\u0000${quota.content_type}`) ?? 0, "pemakaian")
          : null,
        unit: "konten",
      })),
  }));
}
