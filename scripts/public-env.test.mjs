import assert from "node:assert/strict";
import test from "node:test";
import { getAppEnvironment, getPublicEnv, isSupabaseConfigured } from "../src/lib/env.ts";

const urlKey = "NEXT_PUBLIC_SUPABASE_URL";
const anonKey = "NEXT_PUBLIC_SUPABASE_ANON_KEY";
const appEnvKey = "NEXT_PUBLIC_APP_ENV";
const localProductionKey = "NEXT_PUBLIC_LOCAL_PRODUCTION";
const originalUrl = process.env[urlKey];
const originalAnonKey = process.env[anonKey];
const originalAppEnv = process.env[appEnvKey];
const originalLocalProduction = process.env[localProductionKey];
const originalNodeEnv = process.env.NODE_ENV;

function setPublicEnv(url, anonKeyValue, appEnv, allowLocalProduction = false) {
  if (url === undefined) delete process.env[urlKey];
  else process.env[urlKey] = url;
  if (anonKeyValue === undefined) delete process.env[anonKey];
  else process.env[anonKey] = anonKeyValue;
  if (appEnv === undefined) delete process.env[appEnvKey];
  else process.env[appEnvKey] = appEnv;
  if (allowLocalProduction) process.env[localProductionKey] = "true";
  else delete process.env[localProductionKey];
}

test("validates HTTP localhost and HTTPS Supabase public configuration", () => {
  for (const url of ["http://127.0.0.1:54321", "https://demo-project.supabase.co"]) {
    setPublicEnv(url, "public-test-key");
    assert.equal(isSupabaseConfigured(), true);
    assert.deepEqual(getPublicEnv(), {
      NEXT_PUBLIC_SUPABASE_URL: url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-test-key",
    });
  }
});

test("keeps URL normalization behavior for whitespace and URL schemes", () => {
  setPublicEnv(" https://demo-project.supabase.co ", "public-test-key");
  assert.equal(isSupabaseConfigured(), true);
  assert.equal(getPublicEnv().NEXT_PUBLIC_SUPABASE_URL, "https://demo-project.supabase.co");

  setPublicEnv("mailto:test@example.test", "public-test-key");
  assert.equal(isSupabaseConfigured(), true);
});

test("rejects malformed or incomplete public configuration", () => {
  for (const [url, key] of [
    ["not a url", "public-test-key"],
    ["", "public-test-key"],
    ["http://127.0.0.1:54321", ""],
    [undefined, "public-test-key"],
    ["http://127.0.0.1:54321", undefined],
  ]) {
    setPublicEnv(url, key);
    assert.equal(isSupabaseConfigured(), false);
    assert.throws(() => getPublicEnv(), /Invalid or missing public Supabase configuration/);
  }
});

test("identifies Development, Staging, and Production application modes", () => {
  setPublicEnv("https://demo-project.supabase.co", "public-test-key", "development");
  assert.equal(getAppEnvironment(), "development");
  setPublicEnv("https://akccoktxlrgqixtmqamd.supabase.co", "public-test-key", "staging");
  assert.equal(getAppEnvironment(), "staging");
  setPublicEnv("https://mmtymicfcqirppfpljnp.supabase.co", "public-test-key", "production");
  assert.equal(getAppEnvironment(), "production");
  assert.equal(isSupabaseConfigured(), true);
});

test("allows the Production project in local development only with explicit local opt-in", () => {
  process.env.NODE_ENV = "development";
  setPublicEnv("https://mmtymicfcqirppfpljnp.supabase.co", "public-test-key", "production");
  assert.equal(isSupabaseConfigured(), false);

  setPublicEnv("https://mmtymicfcqirppfpljnp.supabase.co", "public-test-key", "production", true);
  assert.equal(getAppEnvironment(), "production");
  assert.equal(isSupabaseConfigured(), true);
});

test("enforces the exact Supabase project for each live environment", () => {
  for (const url of [
    "https://mmtymicfcqirppfpljnp.supabase.co",
    "http://127.0.0.1:54321",
    "https://another-project.supabase.co",
  ]) {
    setPublicEnv(url, "public-test-key", "staging");
    assert.equal(isSupabaseConfigured(), false);
  }
  setPublicEnv("https://mmtymicfcqirppfpljnp.supabase.co", "public-test-key", "development");
  assert.equal(isSupabaseConfigured(), false);
  setPublicEnv("https://akccoktxlrgqixtmqamd.supabase.co", "public-test-key", "development");
  assert.equal(isSupabaseConfigured(), false);
  setPublicEnv("https://akccoktxlrgqixtmqamd.supabase.co", "public-test-key", "production");
  assert.equal(isSupabaseConfigured(), false);
  setPublicEnv("https://another-project.supabase.co", "public-test-key", "production");
  assert.equal(isSupabaseConfigured(), false);
  setPublicEnv("http://127.0.0.1:54321", "public-test-key", "production");
  assert.equal(isSupabaseConfigured(), false);
  assert.throws(() => getPublicEnv(), /Invalid or missing public Supabase configuration/);
});

test("rejects invalid app mode labels", () => {
  setPublicEnv("https://demo-project.supabase.co", "public-test-key", "preview");
  assert.equal(isSupabaseConfigured(), false);
  assert.throws(() => getAppEnvironment(), /Invalid or incompatible application environment configuration/);
});

test.after(() => {
  setPublicEnv(originalUrl, originalAnonKey, originalAppEnv);
  if (originalLocalProduction === undefined) delete process.env[localProductionKey];
  else process.env[localProductionKey] = originalLocalProduction;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});
