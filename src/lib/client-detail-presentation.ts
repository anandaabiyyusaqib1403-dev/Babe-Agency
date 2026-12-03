const fixtureMarkerPattern = /^(\[SIMULASI BABE AGENCY\] seed:[^\s]+)(?:\s+|$)/;

const localizedStatuses: Record<string, string> = {
  active: "Aktif",
  archived: "Diarsipkan",
  approved: "Disetujui",
  brief: "Brief",
  cancelled: "Dibatalkan",
  completed: "Selesai",
  done: "Selesai",
  failed: "Gagal",
  inactive: "Nonaktif",
  in_production: "Dalam produksi",
  in_progress: "Sedang dikerjakan",
  internal_review: "Review internal",
  idea: "Ide",
  new_idea: "Ide baru",
  lead: "Prospek",
  planned: "Direncanakan",
  paused: "Dijeda",
  post_production: "Pascaproduksi",
  pre_production: "Pra-produksi",
  pending: "Menunggu",
  production: "Produksi",
  rejected: "Ditolak",
  ready_to_publish: "Siap dipublikasikan",
  rescheduled: "Dijadwalkan ulang",
  revision: "Perlu revisi",
  revision_requested: "Perlu revisi",
  review: "Menunggu review",
  scheduled: "Terjadwal",
  published: "Sudah dipublikasikan",
  client_review: "Menunggu persetujuan client",
  todo: "Belum dimulai",
};

export function stripFixtureMetadata(value: string | null | undefined): string {
  if (!value) return "";
  const marker = value.match(fixtureMarkerPattern);
  return marker ? value.slice(marker[0].length).trimStart() : value;
}

export function isFixtureMetadata(value: string | null | undefined): boolean {
  return Boolean(value && fixtureMarkerPattern.test(value));
}

export function preserveFixtureMetadata(original: string, updated: string): string {
  const marker = original.match(fixtureMarkerPattern);
  if (!marker) return updated;
  const content = stripFixtureMetadata(updated).trimStart();
  return content ? `${marker[1]} ${content}` : marker[1];
}

export function statusLabel(status: string): string {
  return localizedStatuses[status] ?? status.replaceAll("_", " ");
}

export function formatIdr(value: number): string {
  return `Rp${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Number(value))}`;
}
