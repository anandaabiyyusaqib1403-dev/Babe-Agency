export const publishingStatuses = ["scheduled", "ready_to_publish", "published", "rescheduled", "failed", "cancelled"] as const;
export type SearchParams = Record<string, string | string[] | undefined>;
export const param = (p: SearchParams, key: string) => typeof p[key] === "string" ? String(p[key]).slice(0, 300) : "";
export const pageNumber = (p: SearchParams) => Math.max(1, Math.min(10000, Math.floor(Number(param(p, "page")) || 1)));
const labels: Record<string, string> = {
  scheduled: "Terjadwal",
  ready_to_publish: "Siap tayang",
  published: "Sudah tayang",
  rescheduled: "Dijadwalkan ulang",
  cancelled: "Dibatalkan",
  pending: "Menunggu",
  approved: "Disetujui",
  internal_review: "Menunggu review internal",
  client_review: "Menunggu approval client",
  review: "Belum direview",
  revision: "Perlu revisi",
  revision_requested: "Perlu revisi",
  rejected: "Ditolak",
  internal: "Tim",
  client: "Client",
  month: "Bulan",
  week: "Minggu",
  day: "Hari",
  list: "Agenda",
};
export const label = (value: string) => labels[value] ?? value.replaceAll("_", " ");
export const contentLabel = (id: string) => `CNT-${id.slice(0, 8).toUpperCase()}`;
export const priorityLabel = (value: number) => value === 3 ? "Tinggi" : value === 1 ? "Rendah" : "Normal";
export function dateKey(value = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}
export function plusDays(value: string, count: number) {
  const d = new Date(`${value}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + count); return d.toISOString().slice(0, 10);
}
export function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
export function localDateTime(value: string) {
  const [day, time] = value.split("T");
  return validDate(day ?? "") && /^\d{2}:\d{2}$/.test(time ?? "") && Number(time.slice(0, 2)) < 24 && Number(time.slice(3)) < 60 ? new Date(`${value}:00+07:00`).toISOString() : null;
}
export const displayDate = (value: string | null) => value ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(value)) : "Belum ditentukan";
export const displayTime = (value: string) => new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(value));
export function hrefWith(path: string, params: SearchParams, changes: Record<string, string>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (typeof value === "string" && !["saved", "error"].includes(key)) query.set(key, value);
  for (const [key, value] of Object.entries(changes)) { if (value) query.set(key, value); else query.delete(key); }
  return `${path}?${query}`;
}
