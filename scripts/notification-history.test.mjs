import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  filterNotificationHistory,
  formatNotificationHistoryEntry,
  mergeNotificationHistory,
} from "../src/lib/notification-history.ts";

test("merges notification sources in newest-first order", () => {
  const history = mergeNotificationHistory(
    [{ id: "general-1", source: "general", notificationType: "task_created", title: "Task", message: "Assigned", isRead: false, createdAt: "2026-11-12T10:00:00Z" }],
    [{ id: "work-1", source: "work_task", notificationType: "deadline_changed", title: "Deadline", message: "Updated", isRead: true, createdAt: "2026-11-12T11:00:00Z" }],
  );

  assert.deepEqual(history.map(entry => entry.id), ["work-1", "general-1"]);
});

test("limits the combined history after sorting without mutating source lists", () => {
  const general = [
    { id: "general-older", source: "general", notificationType: "task_created", title: "Older", message: "", isRead: false, createdAt: "2026-11-10T10:00:00Z" },
    { id: "general-newer", source: "general", notificationType: "task_created", title: "Newer", message: "", isRead: false, createdAt: "2026-11-12T10:00:00Z" },
  ];
  const workTasks = [
    { id: "work-middle", source: "work_task", notificationType: "deadline_changed", title: "Middle", message: "", isRead: true, createdAt: "2026-11-11T10:00:00Z" },
  ];
  const originalGeneral = [...general];

  const history = mergeNotificationHistory(general, workTasks, 2);

  assert.deepEqual(history.map(entry => entry.id), ["general-newer", "work-middle"]);
  assert.deepEqual(general, originalGeneral);
});

test("opens the inbox from the global bell and scopes both sources to the active user", async () => {
  const [page, shell] = await Promise.all([
    readFile(new URL("../src/app/notifications/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/workspace-shell.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(shell, /href="\/notifications" aria-label=\{t\("Buka riwayat notifikasi"\)\}/);
  assert.match(page, /getActiveWorkspaceContext/);
  assert.match(page, /\.eq\("recipient_user_id", context\.user\.id\)/);
  assert.match(page, /\.eq\("recipient_id", context\.member\.id\)/);
});

test("filters history by read state, category, and case-insensitive search", () => {
  const history = [
    { id: "approval", source: "general", notificationType: "approval_requested", title: "Campaign review", message: "Needs approval", isRead: false, createdAt: "2026-11-12T10:00:00Z" },
    { id: "invoice", source: "general", notificationType: "invoice_status", title: "Invoice paid", message: "Payment received", isRead: true, createdAt: "2026-11-12T11:00:00Z" },
    { id: "planner", source: "work_task", notificationType: "deadline_changed", title: "Task deadline", message: "Due date changed", isRead: false, createdAt: "2026-11-12T12:00:00Z" },
  ];

  const results = filterNotificationHistory(history, {
    status: "unread",
    category: "planner",
    query: "  DEADLINE ",
  });

  assert.deepEqual(results.map(entry => entry.id), ["planner"]);
});

test("returns no rows when the active filters have no matches", () => {
  const history = [
    { id: "task", source: "general", notificationType: "task_created", title: "New task", message: "Assigned", isRead: true, createdAt: "2026-11-12T10:00:00Z" },
  ];

  assert.deepEqual(
    filterNotificationHistory(history, { status: "unread", category: "invoices", query: "task" }),
    [],
  );
});

test("cleans legacy notification copy and repairs mojibake punctuation", () => {
  const approval = formatNotificationHistoryEntry({
    id: "approval",
    source: "general",
    notificationType: "approval_requested",
    title: "Content review requested",
    message: "TESTING \u00e2\u20ac\u201d pending",
    isRead: false,
    createdAt: "2026-11-12T10:00:00Z",
  });
  const collaborator = formatNotificationHistoryEntry({
    id: "collaborator",
    source: "work_task",
    notificationType: "collaborator_added",
    title: "You were added to a task",
    message: "Linktree",
    isRead: false,
    createdAt: "2026-11-12T10:00:00Z",
  });

  assert.equal(approval.title, "Permintaan review konten");
  assert.equal(approval.message, "TESTING \u00b7 Menunggu review");
  assert.equal(collaborator.title, "Kamu ditambahkan ke tugas");
  assert.equal(collaborator.message, "Linktree");
});

test("searches both original and cleaned notification copy", () => {
  const history = [{
    id: "approval",
    source: "general",
    notificationType: "approval_requested",
    title: "Content review requested",
    message: "TESTING \u00e2\u20ac\u201d pending",
    isRead: false,
    createdAt: "2026-11-12T10:00:00Z",
  }];

  assert.deepEqual(
    filterNotificationHistory(history, { status: "all", category: "all", query: "permintaan review konten" }).map(entry => entry.id),
    ["approval"],
  );
  assert.deepEqual(
    filterNotificationHistory(history, { status: "all", category: "all", query: "menunggu review" }).map(entry => entry.id),
    ["approval"],
  );
});
