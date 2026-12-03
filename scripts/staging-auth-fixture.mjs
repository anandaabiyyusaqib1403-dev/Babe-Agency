import { chromium } from "playwright-core";
import {
  isAllowedStagingNetworkUrl,
  validateStagingBrowserEnvironment,
} from "./staging-browser-test-environment.mjs";

export async function registerStagingNetworkPolicy(context, config, {
  handleAllowedRequest = route => route.continue(),
  handleBlockedRequest = route => route.abort("blockedbyclient"),
  handleAllowedWebSocket = websocketRoute => websocketRoute.connectToServer(),
  handleBlockedWebSocket = websocketRoute => websocketRoute.close({ code: 1008, reason: "blocked" }),
} = {}) {
  await context.route("**/*", route => {
    if (isAllowedStagingNetworkUrl(route.request().url(), config)) return handleAllowedRequest(route);
    return handleBlockedRequest(route);
  });
  await context.routeWebSocket("**/*", websocketRoute => {
    if (isAllowedStagingNetworkUrl(websocketRoute.url(), config)) return handleAllowedWebSocket(websocketRoute);
    return handleBlockedWebSocket(websocketRoute);
  });
}

export async function closeStagingBrowserResources(browser, context, cleanupSession) {
  try {
    if (context && cleanupSession) await cleanupSession(context);
  } finally {
    if (context) {
      try {
        await context.close();
      } finally {
        await browser.close();
      }
    } else {
      await browser.close();
    }
  }
}

async function closeFixture(browser, context, appOrigin) {
  await closeStagingBrowserResources(browser, context, async fixtureContext => {
    const response = await fixtureContext.request.post(
      new URL("/auth/signout", appOrigin).toString(),
      { maxRedirects: 0 },
    );
    if (response.status() !== 303) throw new Error("staging_session_cleanup_failed");
  });
}

export async function createStagingAuthenticatedFixture({
  env = process.env,
  launchBrowser = options => chromium.launch(options),
  timeout = 20_000,
} = {}) {
  const config = validateStagingBrowserEnvironment(env);
  const browser = await launchBrowser({ headless: true });
  let context;

  try {
    context = await browser.newContext({ serviceWorkers: "block" });
    await registerStagingNetworkPolicy(context, config);

    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    await page.goto(new URL("/login", config.appOrigin).toString(), { waitUntil: "domcontentloaded" });
    await page.getByLabel("Email kerja").fill(config.email);
    await page.getByLabel("Password", { exact: true }).fill(config.password);
    await page.getByRole("button", { name: "Masuk ke Studio" }).click();
    await page.waitForURL(
      url => url.origin === config.appOrigin
        && (url.pathname === "/dashboard" || url.pathname.startsWith("/dashboard/")
          || url.pathname === "/tasks" || url.pathname.startsWith("/tasks/")),
      { timeout },
    );

    let cleaned = false;
    return {
      browser,
      context,
      page,
      async cleanup() {
        if (cleaned) return;
        cleaned = true;
        await closeFixture(browser, context, config.appOrigin);
      },
    };
  } catch (error) {
    let cleanupError;
    try {
      await closeFixture(browser, context, config.appOrigin);
    } catch (caughtCleanupError) {
      cleanupError = caughtCleanupError;
    }
    if (cleanupError) throw new AggregateError([error, cleanupError], "staging_fixture_setup_and_cleanup_failed");
    throw error;
  }
}

export async function withStagingAuthenticatedFixture({ run, ...options } = {}) {
  if (typeof run !== "function") throw new TypeError("staging_fixture_callback_required");
  const fixture = await createStagingAuthenticatedFixture(options);
  try {
    return await run(fixture);
  } finally {
    await fixture.cleanup();
  }
}
