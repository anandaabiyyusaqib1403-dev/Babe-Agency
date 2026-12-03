export type NavigationIcon = "studio" | "planner" | "creative" | "growth" | "leader" | "finance" | "resources" | "settings";
export type SavedPage = { href: string; label: string; lastVisited?: number };
export type ResolvedPage = { href: string; label: string; icon: NavigationIcon };

const pageRoutes: Record<string, Omit<ResolvedPage, "href">> = {
  "/": { label: "Ringkasan studio", icon: "studio" },
  "/dashboard": { label: "Ringkasan studio", icon: "studio" },
  "/clients": { label: "Portfolio client", icon: "studio" },
  "/weekly-planner": { label: "Weekly Work Planner", icon: "planner" },
  "/tasks": { label: "Tugas", icon: "planner" },
  "/content": { label: "Kalender konten", icon: "creative" },
  "/approval": { label: "Review konten", icon: "creative" },
  "/publishing": { label: "Jadwal tayang", icon: "creative" },
  "/performance": { label: "Performa konten", icon: "growth" },
  "/reports": { label: "Laporan", icon: "growth" },
  "/leader": { label: "Overview Leader Hub", icon: "leader" },
  "/leader/team": { label: "Manajemen Tim", icon: "leader" },
  "/leader/performance": { label: "Performa Tim", icon: "leader" },
  "/leader/announcements": { label: "Pengumuman", icon: "leader" },
  "/leader/announcements/history": { label: "Riwayat Pengumuman", icon: "leader" },
  "/finance": { label: "Ringkasan keuangan", icon: "finance" },
  "/finance/overview": { label: "Ringkasan keuangan", icon: "finance" },
  "/finance/cash-flow": { label: "Arus kas", icon: "finance" },
  "/finance/transactions": { label: "Transaksi", icon: "finance" },
  "/finance/accounts": { label: "Akun & kategori", icon: "finance" },
  "/finance/access": { label: "Akses keuangan", icon: "finance" },
  "/finance/reports": { label: "Laporan keuangan", icon: "finance" },
  "/invoice-management": { label: "Invoice", icon: "finance" },
  "/invoice-management/incoming": { label: "Invoice Masuk", icon: "finance" },
  "/invoice-management/incoming/new": { label: "Tambah Invoice Masuk", icon: "finance" },
  "/invoice-management/vendors": { label: "Vendor", icon: "finance" },
  "/invoice-management/vendors/new": { label: "Tambah Vendor", icon: "finance" },
  "/invoice-management/settings": { label: "Pengaturan Invoice", icon: "settings" },
  "/documents": { label: "Arsip dokumen", icon: "resources" },
  "/documents/invoices": { label: "Invoice Keluar", icon: "finance" },
  "/documents/invoices/new": { label: "Buat draft Invoice Keluar", icon: "finance" },
  "/settings": { label: "Pengaturan studio", icon: "settings" },
  "/settings/workspace/financial-access": { label: "Akses Keuangan", icon: "settings" },
  "/assets": { label: "Aset", icon: "resources" },
  "/workspace": { label: "Workspace", icon: "settings" },
};

const dynamicPageRoutes: Array<{ pattern: RegExp; label: (match: RegExpMatchArray, pageTitle: string) => string; icon: NavigationIcon }> = [
  { pattern: /^\/clients\/([^/]+)\/portfolio\/([^/]+)$/, label: (match, pageTitle) => `Detail Portfolio ${pageTitle || decodeSegment(match[2])}`, icon: "studio" },
  { pattern: /^\/clients\/([^/]+)\/portfolio$/, label: () => "Portfolio client", icon: "studio" },
  { pattern: /^\/clients\/([^/]+)\/edit$/, label: () => "Edit data client", icon: "studio" },
  { pattern: /^\/clients\/([^/]+)$/, label: (_match, pageTitle) => pageTitle && pageTitle !== "Detail client" ? `Detail client ${pageTitle}` : "Detail client", icon: "studio" },
  { pattern: /^\/tasks\/([^/]+)\/edit$/, label: match => `Edit task ${decodeSegment(match[1])}`, icon: "planner" },
  { pattern: /^\/tasks\/([^/]+)$/, label: match => `Detail task ${decodeSegment(match[1])}`, icon: "planner" },
  { pattern: /^\/content\/([^/]+)$/, label: (match, pageTitle) => pageTitle && pageTitle !== "Detail konten" ? `Detail konten ${pageTitle}` : `Detail konten ${decodeSegment(match[1])}`, icon: "creative" },
  { pattern: /^\/approval\/([^/]+)$/, label: match => `Detail review ${decodeSegment(match[1])}`, icon: "creative" },
  { pattern: /^\/performance\/([^/]+)$/, label: match => `Detail performa ${decodeSegment(match[1])}`, icon: "growth" },
  { pattern: /^\/leader\/announcements\/([^/]+)$/, label: () => "Detail pengumuman", icon: "leader" },
  { pattern: /^\/finance\/transactions\/([^/]+)$/, label: match => `Detail transaksi ${decodeSegment(match[1])}`, icon: "finance" },
  { pattern: /^\/finance\/reports\/([^/]+)\/([^/]+)$/, label: (match, pageTitle) => `Snapshot ${pageTitle || `laporan ${decodeSegment(match[2])}`}`, icon: "finance" },
  { pattern: /^\/documents\/invoices\/([^/]+)\/edit$/, label: (match, pageTitle) => pageTitle || `Edit Invoice ${decodeSegment(match[1])}`, icon: "finance" },
  { pattern: /^\/documents\/invoices\/([^/]+)$/, label: (match, pageTitle) => `Detail Invoice ${pageTitle || decodeSegment(match[1])}`, icon: "finance" },
  { pattern: /^\/documents\/([^/]+)$/, label: (match, pageTitle) => `Detail dokumen ${pageTitle || decodeSegment(match[1])}`, icon: "resources" },
];

function decodeSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizePathname(pathname: string) {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname.includes("\\") || pathname.includes("?") || pathname.includes("#")) return null;
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

export function resolveHistoryPage(pathname: string, pageTitle = ""): ResolvedPage | null {
  const href = normalizePathname(pathname);
  if (!href) return null;
  const staticPage = pageRoutes[href];
  if (staticPage) return { href, ...staticPage };
  for (const route of dynamicPageRoutes) {
    const match = href.match(route.pattern);
    if (match) return { href, label: route.label(match, pageTitle), icon: route.icon };
  }
  return null;
}

export function normalizeSavedPages(value: unknown): SavedPage[] {
  if (!Array.isArray(value)) return [];
  const pagesByHref = new Map<string, SavedPage>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || !("href" in entry) || typeof entry.href !== "string") continue;
    const page = resolveHistoryPage(entry.href);
    if (!page) continue;
    const storedLabel = "label" in entry && typeof entry.label === "string" && entry.label.trim() ? entry.label : null;
    const lastVisited = "lastVisited" in entry && typeof entry.lastVisited === "number"
      && Number.isFinite(entry.lastVisited) && entry.lastVisited >= 0
      ? entry.lastVisited
      : undefined;
    const savedPage: SavedPage = {
      href: page.href,
      label: pageRoutes[page.href]?.label ?? (lastVisited !== undefined && storedLabel ? storedLabel : page.label),
      ...(lastVisited !== undefined ? { lastVisited } : {}),
    };
    const existing = pagesByHref.get(page.href);
    if (!existing || (savedPage.lastVisited ?? -1) > (existing.lastVisited ?? -1)) pagesByHref.set(page.href, savedPage);
  }
  return [...pagesByHref.values()];
}

export function recordRecentPage(value: unknown, pathname: string, visitedAt = Date.now(), limit = 15, pageTitle = ""): SavedPage[] {
  const pages = normalizeSavedPages(value).map((page, index) => ({
    ...page,
    lastVisited: page.lastVisited ?? visitedAt - index - 1,
  }));
  const currentPage = resolveHistoryPage(pathname, pageTitle);
  if (currentPage) {
    const previousVisit = pages.find(page => page.href === currentPage.href);
    const currentVisit = {
      href: currentPage.href,
      label: currentPage.label,
      lastVisited: Math.max(visitedAt, (previousVisit?.lastVisited ?? 0) + 1),
    };
    const withoutCurrent = pages.filter(page => page.href !== currentPage.href);
    withoutCurrent.sort((a, b) => (b.lastVisited ?? 0) - (a.lastVisited ?? 0));
    return [currentVisit, ...withoutCurrent].slice(0, limit);
  }
  return pages.sort((a, b) => (b.lastVisited ?? 0) - (a.lastVisited ?? 0)).slice(0, limit);
}
