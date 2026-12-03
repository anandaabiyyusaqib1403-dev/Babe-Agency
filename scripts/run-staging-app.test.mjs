import assert from "node:assert/strict";
import test from "node:test";
import {
  buildStagingProcessEnv,
  parseStagingConfig,
  parseDotenvVariableNames,
  STAGING_SUPABASE_URL,
  validateStagingConfig,
} from "./run-staging-app.mjs";

const validConfigText = [
  `NEXT_PUBLIC_SUPABASE_URL=${STAGING_SUPABASE_URL}`,
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-public-key-for-tests",
  "NEXT_PUBLIC_APP_URL=http://localhost:3002",
  "NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY=synthetic-browser-vapid-public-key",
].join("\n");

test("parses the allowed local Staging variables", () => {
  assert.deepEqual(parseStagingConfig(validConfigText), {
    NEXT_PUBLIC_SUPABASE_URL: STAGING_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-key-for-tests",
    NEXT_PUBLIC_APP_URL: "http://localhost:3002",
    NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY: "synthetic-browser-vapid-public-key",
  });
});

test("parses quoted values with comments without retaining quote characters", () => {
  const config = parseStagingConfig([
    `NEXT_PUBLIC_SUPABASE_URL="${STAGING_SUPABASE_URL}" # verified public endpoint`,
    "NEXT_PUBLIC_SUPABASE_ANON_KEY='synthetic-key-for-tests'",
  ].join("\n"));
  assert.equal(config.NEXT_PUBLIC_SUPABASE_URL, STAGING_SUPABASE_URL);
  assert.equal(config.NEXT_PUBLIC_SUPABASE_ANON_KEY, "synthetic-key-for-tests");
});

test("rejects Production, localhost Supabase, non-canonical URLs, and unknown variables", () => {
  const base = parseStagingConfig(validConfigText);
  for (const url of [
    "https://mmtymicfcqirppfpljnp.supabase.co",
    "http://127.0.0.1:54321",
    "https://other-project.supabase.co",
    `${STAGING_SUPABASE_URL}:443`,
    `${STAGING_SUPABASE_URL}/rest/v1`,
    `${STAGING_SUPABASE_URL}?query=1`,
  ]) {
    assert.throws(() => validateStagingConfig({ ...base, NEXT_PUBLIC_SUPABASE_URL: url }));
  }
  assert.throws(() => parseStagingConfig(`${validConfigText}\nUNKNOWN_STAGING_VARIABLE=not-allowed`));
});

test("requires a configured Staging anon key and local application origin", () => {
  const base = parseStagingConfig(validConfigText);
  assert.throws(() => validateStagingConfig({ ...base, NEXT_PUBLIC_SUPABASE_ANON_KEY: "" }));
  assert.throws(() => validateStagingConfig({ ...base, NEXT_PUBLIC_APP_URL: "https://live.example.com" }));
});

test("isolates Staging launch from inherited Production and integration configuration", () => {
  const config = parseStagingConfig(validConfigText);
  const env = buildStagingProcessEnv({
    command: "dev",
    config,
    dotenvVariableNames: ["SUPABASE_SERVICE_ROLE_KEY", "GOOGLE_DRIVE_CLIENT_SECRET", "CUSTOM_PRIVATE_TOKEN"],
    parentEnv: {
      PATH: "path",
      NEXT_PUBLIC_SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "production-public-key",
      SUPABASE_SERVICE_ROLE_KEY: "production-service-key",
      SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co",
      GOOGLE_DRIVE_CLIENT_SECRET: "production-drive-secret",
      WEB_PUSH_VAPID_PRIVATE_KEY: "production-push-private-key",
      WORKER_POLL_INTERVAL_MS: "1000",
    },
  });

  assert.equal(env.NODE_ENV, "development");
  assert.equal(env.NEXT_PUBLIC_APP_ENV, "staging");
  assert.equal(env.BABE_APP_ENV, "staging");
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, STAGING_SUPABASE_URL);
  assert.equal(env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "synthetic-public-key-for-tests");
  assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, "");
  assert.equal(env.GOOGLE_DRIVE_CLIENT_SECRET, "");
  assert.equal(env.WEB_PUSH_VAPID_PRIVATE_KEY, "");
  assert.equal(env.SUPABASE_URL, "");
  assert.equal(env.WORKER_POLL_INTERVAL_MS, "");
  assert.equal(env.CUSTOM_PRIVATE_TOKEN, "");
  assert.equal(env.PATH, "path");
});

test("extracts dotenv variable names without reading or retaining their values", () => {
  assert.deepEqual(parseDotenvVariableNames([
    "# ignored",
    "export SUPABASE_SERVICE_ROLE_KEY=private-value",
    "GOOGLE_DRIVE_CLIENT_SECRET: another-private-value",
    "NEXT_PUBLIC_SUPABASE_URL=https://staging.supabase.co",
  ].join("\n")), [
    "SUPABASE_SERVICE_ROLE_KEY",
    "GOOGLE_DRIVE_CLIENT_SECRET",
    "NEXT_PUBLIC_SUPABASE_URL",
  ]);
});
