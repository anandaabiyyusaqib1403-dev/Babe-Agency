export type WorkspaceRole = "owner" | "admin" | "member";
export type NavigationAccessRequirement = "leaderHub";

export type NavigationItem = {
  id: string;
  label: string;
  href: string;
  exact?: boolean;
  matchPaths?: readonly string[];
  excludePaths?: readonly string[];
  requiredPermissions?: readonly string[];
  requiredRoles?: readonly WorkspaceRole[];
  requiredFeature?: string;
  requiredAccess?: NavigationAccessRequirement;
  children?: NavigationItem[];
  labelOnly?: boolean;
};

export type NavigationGroup = {
  id: string;
  label: string;
  icon: string;
  section?: string;
  direct?: boolean;
  requiredPermissions?: readonly string[];
  requiredRoles?: readonly WorkspaceRole[];
  requiredFeature?: string;
  requiredAccess?: NavigationAccessRequirement;
  items: NavigationItem[];
};

export type EffectiveNavigationAccess = {
  permissions: readonly string[];
  role?: WorkspaceRole;
  leaderHub: boolean;
  features: Readonly<Record<string, boolean>>;
};

export const workspaceNavigation: NavigationGroup[] = [
  { id: "dashboard", label: "Dashboard", icon: "dashboard", direct: true, items: [
    { id: "dashboard-home", label: "Dashboard", href: "/dashboard", exact: true },
  ] },
  { id: "clients", label: "Clients", icon: "clients", direct: true, items: [
    { id: "clients-home", label: "Clients", href: "/clients" },
  ] },
  { id: "contentPlanner", label: "Content Planner", icon: "contentPlanner", direct: true, items: [
    { id: "content-planner-home", label: "Content Planner", href: "/content" },
  ] },
  { id: "approvalCenter", label: "Approval Center", icon: "approvalCenter", direct: true, items: [
    { id: "approval-center-home", label: "Approval Center", href: "/approval" },
  ] },
  { id: "performance", label: "Performance", icon: "performance", direct: true, items: [
    { id: "performance-home", label: "Performance", href: "/performance" },
  ] },
  { id: "reports", label: "Reports", icon: "reports", direct: true, items: [
    { id: "reports-home", label: "Reports", href: "/reports" },
  ] },
  { id: "documents", label: "Files & Documents", icon: "documents", direct: true, items: [
    { id: "documents-home", label: "Files & Documents", href: "/documents", excludePaths: ["/documents/invoices"] },
  ] },
  { id: "settings", label: "Settings", icon: "settings", direct: true, items: [
    { id: "settings-home", label: "Settings", href: "/settings" },
  ] },
  { id: "operations", label: "Weekly Work Planner", icon: "operations", direct: true, items: [
    { id: "weekly-planner", label: "Weekly Work Planner", href: "/weekly-planner" },
  ] },

  { id: "assets", label: "Aset", icon: "resources", direct: true, requiredFeature: "assets", items: [
    { id: "assets-home", label: "Aset", href: "/assets" },
  ] },

  { id: "leader", label: "Leader Hub", icon: "leader", requiredAccess: "leaderHub", items: [
    { id: "leader-overview", label: "Overview", href: "/leader", exact: true },
    { id: "leader-team", label: "Manajemen Tim", href: "/leader/team", exact: true },
    { id: "leader-performance", label: "Performa Tim", href: "/leader/performance", exact: true },
    { id: "leader-announcements", label: "Pengumuman", href: "/leader/announcements", exact: true },
    { id: "leader-announcement-history", label: "Riwayat Pengumuman", href: "/leader/announcements/history", exact: true },
  ] },

  { id: "finance", label: "Keuangan", icon: "finance", section: "management", items: [

  ] },
  { id: "finance", label: "Keuangan", icon: "finance", section: "management", items: [
    { id: "finance-overview", label: "Ringkasan", href: "/finance/overview", requiredPermissions: ["finance.read"] },
    { id: "finance-transactions", label: "Transaksi", href: "/finance/transactions", requiredPermissions: ["finance.read", "finance.transaction.write"] },
    { id: "finance-accounts", label: "Akun & kategori", href: "/finance/accounts", requiredPermissions: ["finance.account.read", "finance.account.manage"] },
    { id: "finance-cash-flow", label: "Arus kas", href: "/finance/cash-flow", requiredPermissions: ["finance.read"] },
    { id: "finance-reports", label: "Laporan keuangan", href: "/finance/reports", requiredPermissions: ["finance.report.read"] },
    { id: "finance-access", label: "Akses keuangan", href: "/finance/access", matchPaths: ["/settings/workspace/financial-access"], requiredPermissions: ["finance.access.manage"] },
    { id: "invoice-management", label: "Invoice Management", href: "/invoice-management", matchPaths: ["/documents/invoices"], labelOnly: true, requiredPermissions: ["finance.read"], children: [
      { id: "invoice-overview", label: "Overview", href: "/invoice-management" },
      { id: "outgoing-invoices", label: "Invoice Keluar", href: "/documents/invoices" },
      { id: "invoice-settings", label: "Pengaturan", href: "/invoice-management/settings" },
    ] },
  ] },
];

function isAllowed(
  item: Pick<NavigationItem, "requiredPermissions" | "requiredRoles" | "requiredFeature" | "requiredAccess">
    | Pick<NavigationGroup, "requiredPermissions" | "requiredRoles" | "requiredFeature" | "requiredAccess">,
  access: EffectiveNavigationAccess,
) {
  if (item.requiredPermissions?.length && !item.requiredPermissions.some((permission) => access.permissions.includes(permission))) {
    return false;
  }
  if (item.requiredRoles?.length && (!access.role || !item.requiredRoles.includes(access.role))) return false;
  if (item.requiredFeature && access.features[item.requiredFeature] !== true) return false;
  if (item.requiredAccess === "leaderHub" && !access.leaderHub) return false;
  return true;
}

function filterItem(item: NavigationItem, access: EffectiveNavigationAccess): NavigationItem | null {
  if (!isAllowed(item, access)) return null;
  if (!item.children) return item;
  const children = item.children
    .map((child) => filterItem(child, access))
    .filter((child): child is NavigationItem => child !== null);
  return children.length ? { ...item, children } : null;
}

export function filterNavigationGroups(
  groups: readonly NavigationGroup[],
  access: EffectiveNavigationAccess,
): NavigationGroup[] {
  return groups
    .filter((group) => isAllowed(group, access))
    .map((group) => ({
      ...group,
      items: group.items
        .map((item) => filterItem(item, access))
        .filter((item): item is NavigationItem => item !== null),
    }))
    .filter((group) => group.items.length > 0);
}

export function isNavigationHrefAccessible(
  pathname: string,
  access: EffectiveNavigationAccess,
): boolean {
  const href = pathname.split(/[?#]/, 1)[0];
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return false;
  if (href === "/documents/invoices/new") return access.permissions.includes("finance.transaction.write");
  if (/^\/documents\/invoices\/[^/]+\/edit$/.test(href)) {
    return access.permissions.includes("finance.transaction.edit_draft");
  }

  const visibleGroups = filterNavigationGroups(workspaceNavigation, access);
  const pathMatches = (path: string) => href === path || href.startsWith(`${path}/`);
  const itemMatches = (item: NavigationItem): boolean => {
    if (item.excludePaths?.some(pathMatches)) return false;
    if (item.children?.some(itemMatches)) return true;
    return [item.href, ...(item.matchPaths ?? [])].some(pathMatches);
  };
  return visibleGroups.some((group) => group.items.some(itemMatches));
}
