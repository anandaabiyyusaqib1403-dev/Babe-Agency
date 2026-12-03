import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLocalProductionProcessEnv,
  localProductionNextArgs,
  parseLocalProductionConfig,
  PRODUCTION_SUPABASE_URL,
} from "./run-local-production-app.mjs";

const configText = [
  `NEXT_PUBLIC_SUPABASE_URL=${PRODUCTION_SUPABASE_URL}`,
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-production-public-key",
  "SUPABASE_SERVICE_ROLE_KEY=must-not-be-read",
  "WEB_PUSH_VAPID_PRIVATE_KEY=must-not-be-read",
].join("\n");

test("reads only the canonical Production Supabase public configuration", () => {
  assert.deepEqual(parseLocalProductionConfig(configText), {
    NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-production-public-key",
  });
});

test("rejects Staging, alternate projects, and incomplete Production configuration", () => {
  for (const url of [
    "https://akccoktxlrgqixtmqamd.supabase.co",
    "https://other-project.supabase.co",
    `${PRODUCTION_SUPABASE_URL}/rest/v1`,
    `${PRODUCTION_SUPABASE_URL}?query=1`,
  ]) {
    assert.throws(() => parseLocalProductionConfig(
      configText.replace(PRODUCTION_SUPABASE_URL, url),
    ));
  }
  assert.throws(() => parseLocalProductionConfig(
    configText.replace("NEXT_PUBLIC_SUPABASE_ANON_KEY=synthetic-production-public-key", ""),
  ));
});

test("isolates Production local development to public Supabase config and loopback", () => {
  const config = parseLocalProductionConfig(configText);
  const env = buildLocalProductionProcessEnv({
    config,
    dotenvVariableNames: [
      "SUPABASE_SERVICE_ROLE_KEY",
      "WEB_PUSH_VAPID_PRIVATE_KEY",
      "GOOGLE_DRIVE_CLIENT_SECRET",
    ],
    parentEnv: {
      PATH: "path",
      NEXT_PUBLIC_SUPABASE_URL: "https://staging.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "staging-public-key",
      SUPABASE_SERVICE_ROLE_KEY: "production-secret",
      WEB_PUSH_VAPID_PRIVATE_KEY: "production-private-key",
      GOOGLE_DRIVE_CLIENT_SECRET: "integration-secret",
    },
  });

  assert.equal(env.NODE_ENV, "development");
  assert.equal(env.NEXT_PUBLIC_APP_ENV, "production");
  assert.equal(env.NEXT_PUBLIC_LOCAL_PRODUCTION, "true");
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, PRODUCTION_SUPABASE_URL);
  assert.equal(env.NEXT_PUBLIC_SUPABASE_ANON_KEY, "synthetic-production-public-key");
  assert.equal(env.SUPABASE_SERVICE_ROLE_KEY, "");
  assert.equal(env.WEB_PUSH_VAPID_PRIVATE_KEY, "");
  assert.equal(env.GOOGLE_DRIVE_CLIENT_SECRET, "");
  assert.equal(env.PATH, "path");
  assert.deepEqual(localProductionNextArgs(), ["dev", "--hostname", "127.0.0.1", "--port", "3000"]);
});
