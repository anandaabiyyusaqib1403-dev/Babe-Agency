import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import {
  closeStagingBrowserResources,
  registerStagingNetworkPolicy,
} from "./staging-auth-fixture.mjs";

const config = Object.freeze({
  appOrigin: "https://staging.babe-agency.id",
  supabaseOrigin: "https://akccoktxlrgqixtmqamd.supabase.co",
});
const browserCandidates = [
  process.env.STAGING_LOCAL_CHROMIUM_PATH,
  chromium.executablePath(),
  process.env.PROGRAMFILES && join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
  process.env["PROGRAMFILES(X86)"] && join(process.env["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"),
];
const browserExecutable = browserCandidates.find(candidate => candidate && existsSync(candidate));
const browserSkipReason = browserExecutable ? false : "No existing local Chromium/Chrome executable; no download attempted.";
const args = [
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-sync",
  "--no-first-run",
  "--no-default-browser-check",
  "--host-resolver-rules=MAP * ~NOTFOUND",
];

let browser;
const localBrowserTest = browserExecutable ? describe : describe.skip;

localBrowserTest("Staging browser network isolation (local only)", { skip: browserSkipReason }, () => {
  before(async () => {
    browser = await chromium.launch({ executablePath: browserExecutable, headless: true, args });
  });

  after(async () => {
    if (browser?.isConnected()) await browser.close();
  });

  async function createMockedContext() {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const blockedHttp = [];
    const mockedHttp = [];
    const blockedWebSockets = [];
    const mockedWebSockets = [];

    await registerStagingNetworkPolicy(context, config, {
      handleAllowedRequest: async route => {
        const url = new URL(route.request().url());
        mockedHttp.push(url.href);
        const isWorkerScript = url.pathname === "/sw.js";
        const isDocument = url.pathname === "/fixture" || url.pathname === "/sw-page" || url.pathname === "/isolation";
        return route.fulfill({
          status: 200,
          body: isWorkerScript
            ? "self.addEventListener('install', () => self.skipWaiting());"
            : isDocument
              ? "<!doctype html><title>offline fixture</title>"
              : "mocked",
          headers: {
            "access-control-allow-origin": "*",
            "content-type": isWorkerScript ? "application/javascript" : isDocument ? "text/html" : "text/plain",
          },
        });
      },
      handleBlockedRequest: async route => {
        blockedHttp.push(route.request().url());
        return route.abort("blockedbyclient");
      },
      handleAllowedWebSocket: async route => {
        mockedWebSockets.push(route.url());
        return route.close({ code: 1000, reason: "offline mock" });
      },
      handleBlockedWebSocket: async route => {
        blockedWebSockets.push(route.url());
        return route.close({ code: 1008, reason: "blocked" });
      },
    });

    return { context, blockedHttp, mockedHttp, blockedWebSockets, mockedWebSockets };
  }

  test("launches only a local browser with external DNS disabled", t => {
    t.diagnostic(`Browser: ${browser.version()} (${browserExecutable})`);
    t.diagnostic("All browser host resolution is disabled; approved requests are fulfilled from route mocks.");
    assert.equal(browser.isConnected(), true);
  });

  test("registers policy and mocks approved app and Supabase HTTP requests", async () => {
    const { context, mockedHttp } = await createMockedContext();
    try {
      const page = await context.newPage();
      await page.goto(`${config.appOrigin}/fixture`);
      const responses = await page.evaluate(async urls => Promise.all(urls.map(async url => {
        const response = await fetch(url);
        return { url, status: response.status, body: await response.text() };
      })), [
        `${config.appOrigin}/fixture-app-request`,
        `${config.supabaseOrigin}/auth/v1/health`,
      ]);

      assert.deepEqual(responses.map(response => response.status), [200, 200]);
      assert.deepEqual(responses.map(response => response.body), ["mocked", "mocked"]);
      assert.ok(mockedHttp.includes(`${config.appOrigin}/fixture`));
      assert.ok(mockedHttp.includes(`${config.appOrigin}/fixture-app-request`));
      assert.ok(mockedHttp.includes(`${config.supabaseOrigin}/auth/v1/health`));
    } finally {
      await context.close();
    }
  });

  test("blocks Production Supabase and unapproved external HTTPS before network access", async () => {
    const { context, blockedHttp, mockedHttp } = await createMockedContext();
    try {
      const page = await context.newPage();
      await page.goto(`${config.appOrigin}/fixture`);
      const results = await page.evaluate(async urls => Promise.all(urls.map(async url => {
        try {
          const response = await fetch(url);
          return { url, status: response.status };
        } catch {
          return { url, blocked: true };
        }
      })), [
        "https://mmtymicfcqirppfpljnp.supabase.co/auth/v1/health",
        "https://external.invalid/should-be-blocked",
      ]);

      assert.deepEqual(results.map(result => result.blocked), [true, true]);
      assert.ok(blockedHttp.includes("https://mmtymicfcqirppfpljnp.supabase.co/auth/v1/health"));
      assert.ok(blockedHttp.includes("https://external.invalid/should-be-blocked"));
      assert.deepEqual(mockedHttp, [`${config.appOrigin}/fixture`]);
    } finally {
      await context.close();
    }
  });

  test("routes approved and unapproved WebSockets without connecting to a server", async () => {
    const { context, blockedWebSockets, mockedWebSockets } = await createMockedContext();
    try {
      const page = await context.newPage();
      await page.goto(`${config.appOrigin}/fixture`);
      const urls = [
        "wss://akccoktxlrgqixtmqamd.supabase.co/realtime/v1/websocket",
        "wss://external.invalid/socket",
      ];
      const outcomes = await page.evaluate(async targets => Promise.all(targets.map(url => new Promise(resolve => {
        const socket = new WebSocket(url);
        const finish = result => resolve({ url, result });
        socket.addEventListener("open", () => finish("unexpectedly-open"));
        socket.addEventListener("error", () => finish("mocked-or-blocked"));
        socket.addEventListener("close", () => finish("mocked-or-blocked"));
        setTimeout(() => finish("timeout"), 3000);
      }))), urls);

      assert.ok(outcomes.every(outcome => outcome.result === "mocked-or-blocked"));
      assert.deepEqual(mockedWebSockets, [urls[0]]);
      assert.deepEqual(blockedWebSockets, [urls[1]]);
    } finally {
      await context.close();
    }
  });

  test("prevents a service worker from installing or controlling the HTTPS page", async t => {
    const { context, mockedHttp } = await createMockedContext();
    try {
      const page = await context.newPage();
      await page.goto(`${config.appOrigin}/sw-page`);
      const state = await page.evaluate(async () => {
        let registration;
        let registrationResolved = false;
        try {
          registration = await navigator.serviceWorker.register("/sw.js");
          registrationResolved = true;
        } catch {}
        const registrations = await navigator.serviceWorker.getRegistrations().catch(() => []);
        await new Promise(resolve => setTimeout(resolve, 300));
        return {
          registrationResolved,
          registrationCount: registrations.length,
          activeWorker: Boolean(registration?.active),
          controlledPage: Boolean(navigator.serviceWorker.controller),
        };
      });
      const workers = context.serviceWorkers();

      t.diagnostic(`Registration resolved: ${state.registrationResolved}; registrations: ${state.registrationCount}; worker contexts: ${workers.length}`);
      assert.equal(state.activeWorker, false, JSON.stringify(state));
      assert.equal(state.controlledPage, false, JSON.stringify(state));
      assert.equal(workers.length, 0);
      assert.equal(mockedHttp.some(url => url.endsWith("/sw.js")), false);
    } finally {
      await context.close();
    }
  });

  test("new context inherits no cookies or local storage", async () => {
    const seed = await createMockedContext();
    const isolated = await createMockedContext();
    try {
      const seedPage = await seed.context.newPage();
      await seedPage.goto(`${config.appOrigin}/isolation`);
      await seed.context.addCookies([{
        name: "unrelated-session",
        value: "synthetic-only",
        domain: "staging.babe-agency.id",
        path: "/",
        secure: true,
      }]);
      await seedPage.evaluate(() => localStorage.setItem("unrelated-session", "synthetic-only"));

      const isolatedPage = await isolated.context.newPage();
      await isolatedPage.goto(`${config.appOrigin}/isolation`);
      const state = await isolatedPage.evaluate(() => ({
        cookie: document.cookie,
        localStorage: localStorage.getItem("unrelated-session"),
      }));

      assert.equal(state.cookie.includes("unrelated-session"), false);
      assert.equal(state.localStorage, null);
    } finally {
      await seed.context.close();
      await isolated.context.close();
    }
  });

  test("closes real browser and context after successful cleanup", async () => {
    const isolatedBrowser = await chromium.launch({ executablePath: browserExecutable, headless: true, args });
    const context = await isolatedBrowser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();

    await closeStagingBrowserResources(isolatedBrowser, context, async () => {});

    assert.equal(page.isClosed(), true);
    assert.equal(isolatedBrowser.isConnected(), false);
  });

  test("closes real browser and context even when cleanup fails", async () => {
    const isolatedBrowser = await chromium.launch({ executablePath: browserExecutable, headless: true, args });
    const context = await isolatedBrowser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();

    await assert.rejects(
      closeStagingBrowserResources(isolatedBrowser, context, async () => {
        throw new Error("synthetic_cleanup_failure");
      }),
      /synthetic_cleanup_failure/,
    );

    assert.equal(page.isClosed(), true);
    assert.equal(isolatedBrowser.isConnected(), false);
  });
});
