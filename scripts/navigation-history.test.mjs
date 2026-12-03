import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSavedPages, recordRecentPage, resolveHistoryPage } from "../src/lib/navigation-history.ts";
import { navigationGroupIsExpanded, navigationItemIsActive } from "../src/lib/navigation-matching.ts";

const leaderNavigation = [
  { label: "Overview", href: "/leader", exact: true },
  { label: "Manajemen Tim", href: "/leader/team", exact: true },
  { label: "Performa Tim", href: "/leader/performance", exact: true },
  { label: "Pengumuman", href: "/leader/announcements", exact: true },
  { label: "Riwayat Pengumuman", href: "/leader/announcements/history", exact: true },
];
const primaryNavigation = [
  ["Dashboard", "/dashboard"],
  ["Clients", "/clients"],
  ["Content Planner", "/content"],
  ["Approval Center", "/approval"],
  ["Performance", "/performance"],
  ["Reports", "/reports"],
  ["Files & Documents", "/documents"],
  ["Settings", "/settings"],
];

test("resolves nested invoice pages independently and excludes authentication routes", () => {
  assert.equal(resolveHistoryPage("/invoice-management/incoming")?.label, "Invoice Masuk");
  assert.equal(resolveHistoryPage("/documents/invoices")?.label, "Invoice Keluar");
  assert.equal(resolveHistoryPage("/login"), null);
  assert.equal(resolveHistoryPage("/auth/forgot-password"), null);
});

test("does not expose the removed local demo preview in navigation history", async () => {
  assert.equal(resolveHistoryPage("/demo"), null);
  const source = await import("node:fs/promises").then(({ readFile }) => readFile(new URL("../src/components/sidebar-navigation.tsx", import.meta.url), "utf8"));
  assert.doesNotMatch(source, /Demo lokal|href: "\/demo"/);
});

test("uses page metadata for dynamic invoice details", () => {
  assert.equal(resolveHistoryPage("/documents/invoices/invoice-id", "INV-001")?.label, "Detail Invoice INV-001");
});

test("resolves Leader Hub routes for navigation history and favorites", () => {
  const routes = [
    ["/leader", "Overview Leader Hub"],
    ["/leader/team", "Manajemen Tim"],
    ["/leader/performance", "Performa Tim"],
    ["/leader/announcements", "Pengumuman"],
    ["/leader/announcements/history", "Riwayat Pengumuman"],
    ["/leader/announcements/announcement-id", "Detail pengumuman"],
  ];

  for (const [href, label] of routes) assert.equal(resolveHistoryPage(href)?.label, label);
  assert.deepEqual(
    normalizeSavedPages(routes.map(([href, label]) => ({ href, label }))).map(page => page.href),
    routes.map(([href]) => href),
  );
});

test("marks exactly one Leader Hub link active on each route and keeps its parent matched", () => {
  for (const item of leaderNavigation) {
    const activeItems = leaderNavigation.filter(candidate => navigationItemIsActive(item.href, candidate));
    assert.deepEqual(activeItems.map(candidate => candidate.label), [item.label], item.href);
    assert.equal(navigationGroupIsExpanded("leader", "leader"), true, item.href);
  }
  assert.deepEqual(
    leaderNavigation.filter(item => navigationItemIsActive("/leader/announcements/history", item)).map(item => item.href),
    ["/leader/announcements/history"],
  );
});

test("renders the requested global destinations and keeps invoice routes under Finance", async () => {
  const { readFile } = await import("node:fs/promises");
  const [source, configuration] = await Promise.all([
    readFile(new URL("../src/components/sidebar-navigation.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/workspace-navigation.ts", import.meta.url), "utf8"),
  ]);
  for (const [label, href] of primaryNavigation) {
    assert.match(configuration, new RegExp(`label: "${label}", href: "${href.replaceAll("/", "\\/")}"`));
    assert.equal(navigationItemIsActive(href, { href, exact: label === "Dashboard" }), true);
  }
  const primaryPositions = primaryNavigation.map(([label, href]) => configuration.indexOf(`label: "${label}", href: "${href}"`));
  assert.deepEqual(primaryPositions, [...primaryPositions].sort((left, right) => left - right));
  assert.equal(navigationItemIsActive("/dashboard/settings", { href: "/dashboard", exact: true }), false);
  assert.equal(navigationItemIsActive("/documents/client-file", { href: "/documents", excludePaths: ["/documents/invoices"] }), true);
  assert.match(configuration, /href: "\/documents", excludePaths: \["\/documents\/invoices"\]/);
  assert.match(configuration, /href: "\/invoice-management", matchPaths: \["\/documents\/invoices"\]/);
  assert.match(source, /prefetch=\{intentPrefetchHref === item\.href\}/);
  assert.match(source, /setOpenGroup\(expanded \? null : group\.id\)/);
});

test("allows the active accordion group to collapse", () => {
  assert.equal(navigationGroupIsExpanded("finance", "finance"), true);
  assert.equal(navigationGroupIsExpanded("finance", null), false);
  assert.equal(navigationGroupIsExpanded("finance", "leader"), false);
});

test("sidebar configuration uses exact matching for the five Leader Hub pages", async () => {
  const { readFile } = await import("node:fs/promises");
  const [source, configuration] = await Promise.all([
    readFile(new URL("../src/components/sidebar-navigation.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/workspace-navigation.ts", import.meta.url), "utf8"),
  ]);
  for (const item of leaderNavigation) {
    assert.match(configuration, new RegExp(`label: "${item.label}", href: "${item.href.replaceAll("/", "\\/")}", exact: true`));
  }
  assert.match(source, /navigationGroupIsExpanded\(group\.id, openGroup\)/);
  assert.match(source, /title=\{!showLabels \? t\(item\.label\) : undefined\}/);
  assert.match(source, /if \(!showLabels\) \{\s*setCollapsed\(false\);\s*setOpenGroup\(group\.id\);/);
});

test("moves a revisited route to the top without adding duplicates", () => {
  const first = recordRecentPage([], "/invoice-management/incoming", 100);
  const second = recordRecentPage(first, "/documents/invoices", 200);
  const revisited = recordRecentPage(second, "/invoice-management/incoming", 300);

  assert.deepEqual(revisited.map(page => page.href), ["/invoice-management/incoming", "/documents/invoices"]);
  assert.deepEqual(revisited.map(page => page.lastVisited), [300, 200]);
});

test("persists titles and visit timestamps through a storage round trip", () => {
  const history = recordRecentPage([], "/documents/invoices/invoice-id", 500, 15, "INV-001");
  const restored = normalizeSavedPages(JSON.parse(JSON.stringify(history)));

  assert.deepEqual(restored, history);
});

test("keeps history ordered and limited to the latest 15 unique routes", () => {
  const routes = [
    "/dashboard", "/clients", "/weekly-planner", "/tasks", "/content", "/approval", "/publishing",
    "/performance", "/reports", "/finance/overview", "/finance/cash-flow", "/finance/transactions",
    "/finance/accounts", "/finance/reports", "/finance/access", "/invoice-management", "/documents",
  ];
  const history = routes.reduce((pages, route, index) => recordRecentPage(pages, route, index + 1), []);

  assert.equal(history.length, 15);
  assert.equal(history[0].href, "/documents");
  assert.equal(history.at(-1)?.href, "/weekly-planner");
});
