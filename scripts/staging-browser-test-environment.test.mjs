import assert from "node:assert/strict";
import { test } from "node:test";
import { createStagingAuthenticatedFixture } from "./staging-auth-fixture.mjs";
import {
  isAllowedStagingNetworkUrl,
  StagingBrowserEnvironmentError,
  validateStagingBrowserEnvironment,
} from "./staging-browser-test-environment.mjs";

function environment(overrides = {}) {
  return {
    NEXT_PUBLIC_SUPABASE_URL: "https://akccoktxlrgqixtmqamd.supabase.co",
    STAGING_APP_BASE_URL: "https://staging.babe-agency.id",
    STAGING_EXPECTED_APP_ORIGIN: "https://staging.babe-agency.id",
    STAGING_RUNTIME_IDENTITY_VERIFIED: "YES",
    STAGING_AUTH_TEST_APPROVED: "YES",
    STAGING_TEST_EMAIL: "offline-fixture@babe-agency.id",
    STAGING_TEST_PASSWORD: "Synthetic-Offline-Only-Password-93!",
    ...overrides,
  };
}

function assertCode(code, action) {
  assert.throws(action, error => error instanceof StagingBrowserEnvironmentError && error.code === code);
}

function fakeBrowser({ failAt, failSignout = false } = {}) {
  const state = {
    browserCloseCalls: 0,
    contextCloseCalls: 0,
    newContextOptions: undefined,
    route: undefined,
    routeWebSocket: undefined,
    signoutCalls: [],
    websocketConnectCalls: 0,
    websocketCloseCalls: 0,
  };
  const page = {
    setDefaultTimeout() {},
    async goto() {
      if (failAt === "navigation") throw new Error("navigation_failed");
    },
    getByLabel() {
      return { async fill() {} };
    },
    getByRole() {
      return {
        async click() {
          if (failAt === "login") throw new Error("login_failed");
        },
      };
    },
    async waitForURL(predicate) {
      if (failAt === "wait_for_url") throw new Error("navigation_failed");
      assert.equal(predicate(new URL("https://staging.babe-agency.id/dashboard")), true);
    },
  };
  const context = {
    request: {
      async post(url, options) {
        state.signoutCalls.push({ url, options });
        if (failSignout) throw new Error("signout_request_failed");
        return { status: () => 303 };
      },
    },
    async route(_pattern, handler) {
      state.route = handler;
    },
    async routeWebSocket(_pattern, handler) {
      state.routeWebSocket = handler;
    },
    async newPage() {
      return page;
    },
    async close() {
      state.contextCloseCalls++;
    },
  };
  const browser = {
    async newContext(options) {
      state.newContextOptions = options;
      return context;
    },
    async close() {
      state.browserCloseCalls++;
    },
  };
  return { browser, state };
}

test("accepts only the exact Staging project and matching app origin", () => {
  const config = validateStagingBrowserEnvironment(environment());
  assert.equal(config.supabaseOrigin, "https://akccoktxlrgqixtmqamd.supabase.co");
  assert.equal(config.appOrigin, "https://staging.babe-agency.id");
});

test("rejects Production and lookalike Supabase projects before browser launch", async () => {
  let launches = 0;
  for (const url of [
    "https://mmtymicfcqirppfpljnp.supabase.co",
    "https://production.supabase.co",
    "https://akccoktxlrgqixtmqamd.supabase.co.attacker.com",
    "https://akccoktxlrgqixtmqamd.supabase.co.evil.com",
  ]) {
    await assert.rejects(
      createStagingAuthenticatedFixture({
        env: environment({ NEXT_PUBLIC_SUPABASE_URL: url }),
        launchBrowser: async () => { launches++; throw new Error("must_not_launch"); },
      }),
      error => error instanceof StagingBrowserEnvironmentError
        && error.code === "unapproved_supabase_project_rejected",
    );
  }
  assert.equal(launches, 0);
});

test("rejects an unverified app origin and origins that do not exactly match", () => {
  assertCode("staging_app_origin_mismatch", () => validateStagingBrowserEnvironment(
    environment({ STAGING_EXPECTED_APP_ORIGIN: "https://other.babe-agency.id" }),
  ));
  assertCode("staging_app_origin_mismatch", () => validateStagingBrowserEnvironment(
    environment({ STAGING_APP_BASE_URL: "https://other.babe-agency.id" }),
  ));
  assertCode("invalid_staging_app_origin", () => validateStagingBrowserEnvironment(
    environment({ STAGING_APP_BASE_URL: "https://staging.babe-agency.id/dashboard" }),
  ));
});

test("requires explicit runtime identity verification and auth approval", () => {
  assertCode("staging_runtime_identity_not_verified", () => validateStagingBrowserEnvironment(
    environment({ STAGING_RUNTIME_IDENTITY_VERIFIED: "NO" }),
  ));
  assertCode("staging_auth_test_not_approved", () => validateStagingBrowserEnvironment(
    environment({ STAGING_AUTH_TEST_APPROVED: "NO" }),
  ));
});

test("rejects privileged credentials and database access variables", () => {
  for (const name of [
    "SUPABASE_SERVICE_ROLE_KEY",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_ACCESS_TOKEN",
    "SUPABASE_JWT_SECRET",
    "POSTGRES_PASSWORD",
    "DATABASE_URL",
    "GOOGLE_DRIVE_REFRESH_TOKEN_NEXT",
    "WEB_PUSH_VAPID_PRIVATE_KEY",
    "AWS_SECRET_ACCESS_KEY",
    "PRODUCTION_SESSION",
    "GITHUB_TOKEN",
  ]) {
    assertCode("privileged_credential_not_allowed", () => validateStagingBrowserEnvironment(
      environment({ [name]: "must-not-be-used" }),
    ));
  }
});

test("rejects empty, placeholder, malformed, and reserved-domain test emails", () => {
  for (const email of ["", "inject-from-secret-manager", "your-email@babe-agency.id"]) {
    assertCode("missing_or_placeholder_staging_test_email", () => validateStagingBrowserEnvironment(
      environment({ STAGING_TEST_EMAIL: email }),
    ));
  }
  for (const email of [
    "not-an-email",
    "a@@babe-agency.id",
    "a..b@babe-agency.id",
    "test@example.invalid",
    "user@example.net",
    "example@babe-agency.id",
  ]) {
    assertCode("invalid_staging_test_email", () => validateStagingBrowserEnvironment(
      environment({ STAGING_TEST_EMAIL: email }),
    ));
  }
});

test("rejects empty, placeholder, and malformed test passwords", () => {
  for (const password of ["", "   ", "inject-from-secret-manager", "test-password-not-a-credential", "password123", "bad\npassword"]) {
    assertCode("missing_or_placeholder_staging_test_password", () => validateStagingBrowserEnvironment(
      environment({ STAGING_TEST_PASSWORD: password }),
    ));
  }
});

test("rejects non-HTTPS origins and placeholder app hosts", () => {
  assertCode("invalid_staging_app_origin", () => validateStagingBrowserEnvironment(
    environment({ STAGING_APP_BASE_URL: "http://staging.babe-agency.id" }),
  ));
  assertCode("invalid_staging_app_origin", () => validateStagingBrowserEnvironment(
    environment({
      STAGING_APP_BASE_URL: "https://staging.invalid",
      STAGING_EXPECTED_APP_ORIGIN: "https://staging.invalid",
    }),
  ));
  assertCode("invalid_staging_app_origin", () => validateStagingBrowserEnvironment(
    environment({
      STAGING_APP_BASE_URL: "https://your-staging.babe-agency.id",
      STAGING_EXPECTED_APP_ORIGIN: "https://your-staging.babe-agency.id",
    }),
  ));
  assertCode("invalid_staging_app_origin", () => validateStagingBrowserEnvironment(
    environment({
      STAGING_APP_BASE_URL: "https://replace-me.babe-agency.id",
      STAGING_EXPECTED_APP_ORIGIN: "https://replace-me.babe-agency.id",
    }),
  ));
  assertCode("invalid_expected_staging_app_origin", () => validateStagingBrowserEnvironment(
    environment({ STAGING_EXPECTED_APP_ORIGIN: "http://staging.babe-agency.id" }),
  ));
});

test("network allowlist permits only the verified HTTPS origins and their WSS endpoints", () => {
  const config = validateStagingBrowserEnvironment(environment());
  for (const url of [
    "https://staging.babe-agency.id/dashboard",
    "https://akccoktxlrgqixtmqamd.supabase.co/auth/v1/token",
    "wss://akccoktxlrgqixtmqamd.supabase.co/realtime/v1/websocket",
    "wss://staging.babe-agency.id/live",
  ]) {
    assert.equal(isAllowedStagingNetworkUrl(url, config), true, url);
  }
  for (const url of [
    "https://mmtymicfcqirppfpljnp.supabase.co/auth/v1/token",
    "https://attacker.invalid",
    "http://staging.babe-agency.id",
    "ws://akccoktxlrgqixtmqamd.supabase.co/realtime",
    "wss://akccoktxlrgqixtmqamd.supabase.co.attacker.invalid/realtime",
    "https://user:pass@staging.babe-agency.id",
    "not a URL",
  ]) {
    assert.equal(isAllowedStagingNetworkUrl(url, config), false, url);
  }
});

test("creates a fresh context with service workers blocked and routes HTTP and WebSocket traffic", async () => {
  const { browser, state } = fakeBrowser();
  const fixture = await createStagingAuthenticatedFixture({
    env: environment(),
    launchBrowser: async () => browser,
  });

  assert.deepEqual(state.newContextOptions, { serviceWorkers: "block" });
  assert.equal(typeof state.route, "function");
  assert.equal(typeof state.routeWebSocket, "function");

  const continued = [];
  const aborted = [];
  await state.route({
    request: () => ({ url: () => "https://mmtymicfcqirppfpljnp.supabase.co/auth/v1/token" }),
    continue: async () => continued.push(true),
    abort: async () => aborted.push(true),
  });
  await state.route({
    request: () => ({ url: () => "https://staging.babe-agency.id/dashboard" }),
    continue: async () => continued.push(true),
    abort: async () => aborted.push(true),
  });
  assert.equal(continued.length, 1);
  assert.equal(aborted.length, 1);

  await state.routeWebSocket({
    url: () => "wss://mmtymicfcqirppfpljnp.supabase.co/realtime",
    connectToServer: () => { state.websocketConnectCalls++; },
    close: async () => { state.websocketCloseCalls++; },
  });
  await state.routeWebSocket({
    url: () => "wss://akccoktxlrgqixtmqamd.supabase.co/realtime",
    connectToServer: () => { state.websocketConnectCalls++; },
    close: async () => { state.websocketCloseCalls++; },
  });
  assert.equal(state.websocketConnectCalls, 1);
  assert.equal(state.websocketCloseCalls, 1);

  await fixture.cleanup();
  assert.equal(state.signoutCalls.length, 1);
  assert.deepEqual(state.signoutCalls[0], {
    url: "https://staging.babe-agency.id/auth/signout",
    options: { maxRedirects: 0 },
  });
  assert.equal(state.contextCloseCalls, 1);
  assert.equal(state.browserCloseCalls, 1);
});

test("closes browser and context when login or navigation fails", async () => {
  for (const failAt of ["navigation", "login", "wait_for_url"]) {
    const { browser, state } = fakeBrowser({ failAt });
    await assert.rejects(createStagingAuthenticatedFixture({
      env: environment(),
      launchBrowser: async () => browser,
    }), new RegExp(`${failAt === "wait_for_url" ? "navigation" : failAt}_failed`));
    assert.equal(state.signoutCalls.length, 1);
    assert.equal(state.contextCloseCalls, 1);
    assert.equal(state.browserCloseCalls, 1);
  }
});

test("closes browser and context even when sign-out request fails", async () => {
  const { browser, state } = fakeBrowser({ failSignout: true });
  const fixture = await createStagingAuthenticatedFixture({
    env: environment(),
    launchBrowser: async () => browser,
  });

  await assert.rejects(fixture.cleanup(), /signout_request_failed/);
  assert.equal(state.contextCloseCalls, 1);
  assert.equal(state.browserCloseCalls, 1);
});

test("cleans up after the authenticated callback fails", async () => {
  const { browser, state } = fakeBrowser();
  await assert.rejects(
    (async () => {
      const fixture = await createStagingAuthenticatedFixture({
        env: environment(),
        launchBrowser: async () => browser,
      });
      try {
        throw new Error("callback_failed");
      } finally {
        await fixture.cleanup();
      }
    })(),
    /callback_failed/,
  );
  assert.equal(state.contextCloseCalls, 1);
  assert.equal(state.browserCloseCalls, 1);
});
