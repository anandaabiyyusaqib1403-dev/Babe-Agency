import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";
import {
  announcementImageType,
  canDeleteAnnouncementImagePath,
  safeAnnouncementDestination,
  safeAnnouncementImagePath,
} from "../src/lib/announcement-media-validation.mjs";

test("announcement uploads accept only matching supported image signatures", () => {
  assert.deepEqual(announcementImageType(Uint8Array.from([0xff, 0xd8, 0xff, 0x00])), { extension: "jpg", mime: "image/jpeg" });
  assert.deepEqual(announcementImageType(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), { extension: "png", mime: "image/png" });
  assert.deepEqual(announcementImageType(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), { extension: "webp", mime: "image/webp" });
  assert.equal(announcementImageType(new TextEncoder().encode("not an image")), null);
});

test("announcement media paths and destinations reject unsafe values", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(safeAnnouncementImagePath(`${id}/${id}.webp`), `${id}/${id}.webp`);
  assert.equal(safeAnnouncementImagePath("../private.png"), null);
  assert.equal(canDeleteAnnouncementImagePath(`${id}/${id}.jpg`, id, false), true);
  assert.equal(canDeleteAnnouncementImagePath(`${id}/${id}.jpg`, "00000000-0000-4000-8000-000000000002", false), false);
  assert.equal(canDeleteAnnouncementImagePath(`${id}/${id}.jpg`, "00000000-0000-4000-8000-000000000002", true), true);
  assert.equal(safeAnnouncementDestination("/announcements/123"), "/announcements/123");
  assert.equal(safeAnnouncementDestination("https://example.com/path"), "https://example.com/path");
  assert.equal(safeAnnouncementDestination("//evil.example/path"), null);
  assert.equal(safeAnnouncementDestination("/\\\\evil.example/path"), null);
  assert.equal(safeAnnouncementDestination("javascript:alert(1)"), null);
  assert.equal(safeAnnouncementDestination("https://user:pass@example.com"), null);
});

test("publishing requires a verified active audience while saving a draft remains available", async () => {
  const source = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const composer = source.slice(source.indexOf("function AnnouncementComposer"));
  const draftAction = composer.match(/<Button[^>]*onClick=\{\(\) => void runSave\("draft"\)\}[^>]*>/)?.[0] ?? "";
  const distributionAction = composer.match(/<Button variant="primary" onClick=\{\(\) => submitIntent\("(?:publish|schedule)"\)\}[^>]*>/)?.[0] ?? "";

  assert.match(composer, /const canDistribute = targetComplete && !audience\.loading && !audience\.error && recipientCount > 0/);
  assert.match(draftAction, /disabled=\{pending \|\| imageLoading\}/);
  assert.match(distributionAction, /disabled=\{pending \|\| imageLoading \|\| !canDistribute\}/);
  assert.match(source, /const openPublishConfirmation = async \(item: Announcement\)/);
});

test("announcement composer ignores repeated submits while one save is in flight", async () => {
  const source = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const composer = source.slice(source.indexOf("function AnnouncementComposer"));
  const runSaveStart = composer.indexOf("const runSave = async");
  const runSaveEnd = composer.indexOf("const submitIntent", runSaveStart);
  const runSave = composer.slice(runSaveStart, runSaveEnd);

  assert.match(composer, /const submissionInProgress = useRef\(false\)/);
  assert.match(runSave, /if \(submissionInProgress\.current\) return/);
  assert.match(runSave, /submissionInProgress\.current = true/);
  assert.match(runSave, /finally \{ submissionInProgress\.current = false; setPending\(false\); \}/);
  assert.match(composer, /<ConfirmationDialog open=\{Boolean\(confirmIntent\)\} pending=\{pending\}/);
});

test("announcement publish errors are actionable and unknown failures are correlatable", async () => {
  const component = await readFile(new URL("../src/components/leader-hub-workspace.tsx", import.meta.url), "utf8");
  const api = await readFile(new URL("../src/lib/leader-hub-api.ts", import.meta.url), "utf8");
  const logger = await readFile(new URL("../src/lib/leader-hub.ts", import.meta.url), "utf8");
  const apiHelper = component.slice(component.indexOf("async function api<T>"), component.indexOf("\nfunction useApiData"));
  const rpcError = api.slice(api.indexOf("export function leaderHubRpcError"), api.indexOf("\nexport function isRecord"));
  const response = rpcError.slice(rpcError.indexOf("return NextResponse.json("));

  assert.match(component, /announcement_author_required:\s*"[^"]+"/);
  assert.match(component, /announcement_not_publishable:\s*"[^"]+"/);
  assert.match(apiHelper, /typeof body\?\.referenceId === "string"/);
  assert.match(apiHelper, /ID referensi \$\{referenceId\}/);
  assert.match(api, /databaseMessage/);
  assert.match(api, /referenceId/);
  assert.match(response, /error: code/);
  assert.match(response, /referenceId/);
  assert.doesNotMatch(response, /databaseMessage|message:/);
  assert.match(logger, /databaseMessage/);
});

test("service worker displays push and routes clicks to same-origin detail URLs", async () => {
  const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  const handlers = new Map();
  const notifications = [];
  const opened = [];
  const focused = [];
  const registration = {
    showNotification: async (title, options) => notifications.push({ title, options }),
  };
  const clients = {
    matchAll: async () => [],
    openWindow: async url => opened.push(url),
  };
  const context = {
    URL,
    Date,
    Number,
    self: {
      location: { origin: "https://staging.example" },
      registration,
      clients,
      addEventListener: (name, callback) => handlers.set(name, callback),
    },
  };
  vm.runInNewContext(source, context);
  let pushPromise;
  handlers.get("push")({
    data: { json: () => ({ title: "New announcement", body: "Details", url: "/announcements/123", id: "queue-1" }) },
    waitUntil: promise => { pushPromise = promise; },
  });
  await pushPromise;
  assert.equal(notifications[0].title, "New announcement");
  assert.equal(notifications[0].options.data.url, "/announcements/123");

  let clickPromise;
  handlers.get("notificationclick")({
    notification: { data: { url: "/announcements/123" }, close() {} },
    waitUntil: promise => { clickPromise = promise; },
  });
  await clickPromise;
  assert.deepEqual(opened, ["https://staging.example/announcements/123"]);
  assert.deepEqual(focused, []);
});

test("service worker falls back for protocol-relative notification destinations", async () => {
  const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  const handlers = new Map();
  const opened = [];
  const context = {
    URL,
    Date,
    Number,
    self: {
      location: { origin: "https://staging.example" },
      registration: { showNotification: async () => {} },
      clients: { matchAll: async () => [], openWindow: async url => opened.push(url) },
      addEventListener: (name, callback) => handlers.set(name, callback),
    },
  };
  vm.runInNewContext(source, context);
  let clickPromise;
  handlers.get("notificationclick")({
    notification: { data: { url: "//evil.example" }, close() {} },
    waitUntil: promise => { clickPromise = promise; },
  });
  await clickPromise;
  assert.deepEqual(opened, ["https://staging.example/dashboard"]);
});
