import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  filterNavigationGroups,
  isNavigationHrefAccessible,
  workspaceNavigation,
} from "../src/lib/workspace-navigation.ts";
import { financeCapabilities } from "../src/lib/finance-capabilities.ts";

const memberAccess = {
  permissions: [],
  leaderHub: false,
  features: {},
};

test("hides the unavailable asset library from navigation and saved-page access", () => {
  const groups = filterNavigationGroups(workspaceNavigation, memberAccess);
  assert.ok(!groups.some(group => group.id === "assets"));
  assert.equal(isNavigationHrefAccessible("/assets", memberAccess), false);
});

test("exposes package catalog management to active workspace members", () => {
  const packages = workspaceNavigation.find(group => group.id === "packages");

  assert.equal(packages?.section, "management");
  assert.equal(packages?.direct, true);
  assert.deepEqual(packages?.items.map(item => item.href), ["/packages"]);
  assert.equal(isNavigationHrefAccessible("/packages", memberAccess), true);
});

test("keeps task and publishing routes out of workspace navigation", () => {
  const groups = filterNavigationGroups(workspaceNavigation, memberAccess);
  const operations = groups.find((group) => group.id === "operations");

  assert.ok(operations);
  assert.equal(operations.label, "Weekly Work Planner");
  assert.equal(operations.direct, true);
  assert.deepEqual(operations.items.map(item => item.href), ["/weekly-planner"]);
  assert.ok(!operations.items.some((item) => item.href === "/tasks"));
  assert.ok(!operations.items.some((item) => item.href === "/publishing"));
  assert.equal(isNavigationHrefAccessible("/tasks", memberAccess), false);
  assert.equal(isNavigationHrefAccessible("/publishing", memberAccess), false);
});

test("keeps Weekly Work Planner as a single direct navigation item", async () => {
  const operations = workspaceNavigation.find(group => group.id === "operations");
  const source = await readFile(new URL("../src/lib/workspace-navigation.ts", import.meta.url), "utf8");

  assert.equal(operations?.direct, true);
  assert.deepEqual(operations?.items.map(item => item.label), ["Weekly Work Planner"]);
  assert.doesNotMatch(source, /label: "Work Planner"/);
});

test("hides finance and leader navigation when their access is absent", () => {
  const groups = filterNavigationGroups(workspaceNavigation, memberAccess);

  assert.ok(groups.some((group) => group.id === "dashboard"));
  assert.ok(!groups.some((group) => group.id === "finance"));
  assert.ok(!groups.some((group) => group.id === "leader"));
});

test("filters finance children independently and removes inaccessible children", () => {
  const groups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    permissions: ["finance.read"],
  });
  const finance = groups.find((group) => group.id === "finance");

  assert.ok(finance);
  assert.deepEqual(finance.items.map((item) => item.href), [
    "/finance/overview",
    "/finance/transactions",
    "/finance/cash-flow",
    "/invoice-management",
  ]);
  assert.ok(!finance.items.some((item) => item.href === "/finance/accounts"));
  assert.ok(!finance.items.some((item) => item.href === "/finance/access"));
});

test("does not imply report access from general finance read permission", () => {
  const groups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    permissions: ["finance.read"],
  });
  const finance = groups.find((group) => group.id === "finance");

  assert.ok(!finance?.items.some((item) => item.href === "/finance/reports"));
});

test("maps invoice shortcuts to their existing transaction capabilities", () => {
  assert.equal(isNavigationHrefAccessible("/documents/invoices/new", {
    ...memberAccess,
    permissions: ["finance.read"],
  }), false);
  assert.equal(isNavigationHrefAccessible("/documents/invoices/new", {
    ...memberAccess,
    permissions: ["finance.transaction.write"],
  }), true);
  assert.equal(isNavigationHrefAccessible("/documents/invoices/invoice-id/edit", {
    ...memberAccess,
    role: "owner",
    permissions: [...financeCapabilities, "finance.access.manage"],
  }), true);
  assert.equal(isNavigationHrefAccessible("/documents/invoices/invoice-id/edit", {
    ...memberAccess,
    permissions: ["finance.read"],
  }), false);
  assert.equal(isNavigationHrefAccessible("/documents/invoices/invoice-id/edit", {
    ...memberAccess,
    permissions: ["finance.transaction.write"],
  }), false);
  assert.equal(isNavigationHrefAccessible("/documents/invoices/invoice-id/edit", {
    ...memberAccess,
    permissions: ["finance.transaction.edit_draft"],
  }), true);
});

test("keeps a parent when at least one child is accessible and drops it otherwise", () => {
  const groups = filterNavigationGroups([
    {
      id: "parent",
      label: "Parent",
      items: [{
        label: "Group",
        href: "/group",
        children: [
          { label: "Allowed", href: "/group/allowed", requiredPermissions: ["finance.read"] },
          { label: "Denied", href: "/group/denied", requiredPermissions: ["finance.account.manage"] },
        ],
      }],
    },
  ], {
    ...memberAccess,
    permissions: ["finance.read"],
  });

  assert.deepEqual(groups[0].items[0].children.map((item) => item.href), ["/group/allowed"]);
  assert.deepEqual(filterNavigationGroups([{
    id: "parent",
    label: "Parent",
    items: [{
      label: "Group",
      href: "/group",
      children: [{ label: "Denied", href: "/group/denied", requiredPermissions: ["finance.account.manage"] }],
    }],
  }], memberAccess), []);
});

test("requires every declared feature to be explicitly available", () => {
  const navigation = [{
    id: "module",
    label: "Module",
    requiredFeature: "not-configured",
    items: [{ label: "Module", href: "/module" }],
  }];

  assert.deepEqual(filterNavigationGroups(navigation, memberAccess), []);
  assert.equal(filterNavigationGroups(navigation, {
    ...memberAccess,
    features: { "not-configured": true },
  }).length, 1);
});

test("requires explicit Leader Hub access and preserves authorized groups", () => {
  const groups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    leaderHub: true,
  });
  const leader = groups.find((group) => group.id === "leader");

  assert.ok(leader);
  assert.deepEqual(leader.items.map((item) => item.href), [
    "/leader",
    "/leader/team",
    "/leader/performance",
    "/leader/announcements",
    "/leader/announcements/history",
  ]);
});

test("uses existing owner and finance grant semantics without granting access by role alone", () => {
  const ownerGroups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    role: "owner",
    permissions: [...financeCapabilities, "finance.access.manage"],
  });
  const limitedAdminGroups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    role: "admin",
    permissions: ["finance.read"],
  });
  const financeMemberGroups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    role: "member",
    permissions: ["finance.account.read"],
  });
  const roleOnlyAdminGroups = filterNavigationGroups(workspaceNavigation, {
    ...memberAccess,
    role: "admin",
  });

  assert.equal(ownerGroups.find((group) => group.id === "finance")?.items.length, 7);
  assert.deepEqual(limitedAdminGroups.find((group) => group.id === "finance")?.items.map((item) => item.href), [
    "/finance/overview",
    "/finance/transactions",
    "/finance/cash-flow",
    "/invoice-management",
  ]);
  assert.deepEqual(financeMemberGroups.find((group) => group.id === "finance")?.items.map((item) => item.href), [
    "/finance/accounts",
  ]);
  assert.ok(!roleOnlyAdminGroups.some((group) => group.id === "finance"));
});

test("filters role-restricted navigation without granting roles implicitly", () => {
  const navigation = [{
    id: "owner",
    label: "Owner",
    requiredRoles: ["owner"],
    items: [{ label: "Owner", href: "/owner" }],
  }];

  assert.deepEqual(filterNavigationGroups(navigation, memberAccess), []);
  assert.equal(filterNavigationGroups(navigation, {
    ...memberAccess,
    role: "owner",
  }).length, 1);
});

test("invoice pages require read, create, or edit capabilities at their route boundary", async () => {
  const routes = new Map([
    ["../src/app/invoice-management/page.tsx", "finance.read"],
    ["../src/app/invoice-management/incoming/page.tsx", "finance.read"],
    ["../src/app/invoice-management/incoming/new/page.tsx", "finance.read"],
    ["../src/app/invoice-management/vendors/page.tsx", "finance.read"],
    ["../src/app/invoice-management/vendors/new/page.tsx", "finance.read"],
    ["../src/app/invoice-management/settings/page.tsx", "finance.read"],
    ["../src/app/documents/invoices/page.tsx", "finance.read"],
    ["../src/app/documents/invoices/new/page.tsx", "finance.transaction.write"],
    ["../src/app/documents/invoices/[invoiceId]/page.tsx", "finance.read"],
    ["../src/app/documents/invoices/[invoiceId]/edit/page.tsx", "finance.transaction.edit_draft"],
  ]);

  for (const [route, permission] of routes) {
    const source = await readFile(new URL(route, import.meta.url), "utf8");
    assert.ok(source.includes(`getAuthorizedFinancePageContext("${permission}")`), `${route} requires ${permission}`);
  }
});

test("invoice mutations enforce their existing finance capabilities in server actions", async () => {
  const source = await readFile(new URL("../src/app/actions/document-actions.ts", import.meta.url), "utf8");
  const actionPermissions = new Map([
    ["saveInvoiceDraftAction", ["finance.transaction.write", "finance.transaction.edit_draft"]],
    ["cancelInvoiceDraftAction", ["finance.transaction.write"]],
    ["finalizeInvoiceAction", ["finance.transaction.post"]],
    ["queueInvoicePdfAction", ["finance.report.export"]],
    ["recordInvoicePaymentAction", ["finance.transaction.write"]],
    ["cancelInvoiceAction", ["finance.transaction.void"]],
    ["createInvoiceRevisionAction", ["finance.transaction.void"]],
  ]);

  for (const [action, permissions] of actionPermissions) {
    const start = source.indexOf(`export async function ${action}`);
    assert.notEqual(start, -1, `Missing ${action}`);
    const nextAction = source.indexOf("\nexport async function ", start + 1);
    const body = source.slice(start, nextAction === -1 ? source.length : nextAction);
    assert.ok(body.includes("requireInvoicePermission("), `${action} must check authorization`);
    for (const permission of permissions) assert.ok(body.includes(permission), `${action} requires ${permission}`);
  }
});

test("invoice controls and PDF endpoint require their action capabilities", async () => {
  const [detail, overview, list, pdfRoute] = await Promise.all([
    readFile(new URL("../src/app/documents/invoices/[invoiceId]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/app/invoice-management/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/app/documents/invoices/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/app/api/invoice-pdf/[invoiceId]/route.ts", import.meta.url), "utf8"),
  ]);

  assert.match(detail, /canExport&&\(!pdfJob\|\|pdfJob\.status==="failed"\)&&<form action=\{queueInvoicePdfAction\}/);
  assert.match(detail, /canPost&&<form action=\{finalizeInvoiceAction\}/);
  assert.match(detail, /canWrite&&invoice\.status[\s\S]*<form action=\{recordInvoicePaymentAction\}/);
  assert.match(detail, /canEditDraft&&<Link[^>]+href=\{`\/documents\/invoices\/\$\{invoice\.id\}\/edit`\}/);
  assert.match(detail, /canWrite&&<form action=\{cancelInvoiceDraftAction\}/);
  assert.match(detail, /canRevise&&<section[\s\S]*<form action=\{createInvoiceRevisionAction\}/);
  assert.match(detail, /canVoid&&invoice\.created_by===ctx\.user\.id/);
  assert.match(detail, /canExport&&pdfJob\?\.status==="completed"[\s\S]*Pratinjau PDF/);
  assert.match(overview, /ctx\.permissions\.includes\("finance\.transaction\.write"\)\s*&&\s*<Link[^>]+href="\/documents\/invoices\/new"/);
  assert.match(list, /ctx\.permissions\.includes\("finance\.transaction\.write"\)\s*&&\s*<Link[^>]+href="\/documents\/invoices\/new"/);
  assert.match(pdfRoute, /hasFinanceCapability\(permissions\.permissions,"finance\.report\.export"\)/);
});
