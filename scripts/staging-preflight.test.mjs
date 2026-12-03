import assert from "node:assert/strict";
import test from "node:test";
import { buildStagingPreflight, projectRefFromUrl } from "./staging-preflight.mjs";

const stagingConfig = {
  NEXT_PUBLIC_SUPABASE_URL: "https://akccoktxlrgqixtmqamd.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-public-key-not-a-credential",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
};

function checks(result) {
  return Object.fromEntries(result.checks.map(item => [item.name, item.status]));
}

test("accepts only the exact canonical Staging Supabase URL", () => {
  assert.equal(projectRefFromUrl("https://akccoktxlrgqixtmqamd.supabase.co"), "akccoktxlrgqixtmqamd");
  assert.equal(projectRefFromUrl("https://akccoktxlrgqixtmqamd.supabase.co/"), "akccoktxlrgqixtmqamd");
});

test("rejects unsafe and non-Staging Supabase URL variants", () => {
  const invalidUrls = [
    "https://mmtymicfcqirppfpljnp.supabase.co",
    "https://anotherproject.supabase.co",
    "https://akccoktxlrgqixtmqamd.supabase.co.evil.test",
    "https://evilakccoktxlrgqixtmqamd.supabase.co",
    "https://akccoktxlrgqixtmqamd-extra.supabase.co",
    "https://akccoktxlrgqixtmqamd.supabase.co.evil",
    "https://akccoktxlrgqixtmqamd.supabase.co@evil.test",
    "https://user@akccoktxlrgqixtmqamd.supabase.co",
    "https://user:password@akccoktxlrgqixtmqamd.supabase.co",
    "https://akccoktxlrgqixtmqamd.supabase.co:444",
    "https://akccoktxlrgqixtmqamd.supabase.co:443",
    "https://akccoktxlrgqixtmqamd.supabase.co/rest/v1",
    "https://akccoktxlrgqixtmqamd.supabase.co?query=value",
    "https://akccoktxlrgqixtmqamd.supabase.co#fragment",
    "http://akccoktxlrgqixtmqamd.supabase.co",
    " https://akccoktxlrgqixtmqamd.supabase.co",
    "not-a-url",
    "",
    undefined,
  ];

  for (const url of invalidUrls) {
    assert.equal(projectRefFromUrl(url), null, `must reject ${String(url)}`);
  }
});

test("local preflight passes only with Staging config on a clean staging branch", () => {
  const result = buildStagingPreflight({
    mode: "local",
    env: stagingConfig,
    source: { branch: "staging", clean: true },
  });

  assert.equal(result.configurationStatus, "PASS");
  assert.equal(result.readinessStatus, "BLOCKED");
});

test("local preflight blocks the wrong branch and dirty worktree", () => {
  const result = buildStagingPreflight({
    mode: "local",
    env: stagingConfig,
    source: { branch: "main", clean: false },
  });

  assert.equal(result.configurationStatus, "BLOCKED");
  assert.equal(checks(result)["source branch is exactly staging"], "BLOCKED");
  assert.equal(checks(result)["source worktree is clean"], "BLOCKED");
});

test("blocks every non-Staging application mode label", () => {
  for (const name of ["BABE_APP_ENV", "NEXT_PUBLIC_APP_ENV"]) {
    for (const value of ["development", "production", "preview"]) {
      const result = buildStagingPreflight({
        mode: "local",
        env: { ...stagingConfig, [name]: value },
        source: { branch: "staging", clean: true },
      });
      assert.equal(checks(result)["optional application mode label is absent or Staging"], "BLOCKED");
    }
  }
});

test("blocks placeholder public key and application origin", () => {
  const result = buildStagingPreflight({
    mode: "local",
    env: {
      ...stagingConfig,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "replace-with-staging-key",
      NEXT_PUBLIC_APP_URL: "https://replace-with-staging-origin.invalid",
    },
    source: { branch: "staging", clean: true },
  });

  assert.equal(checks(result)["required public values are not placeholders"], "BLOCKED");
  assert.equal(checks(result)["application origin is valid for this mode"], "BLOCKED");
});

test("blocks mismatched optional worker endpoint", () => {
  const result = buildStagingPreflight({
    mode: "local",
    env: { ...stagingConfig, SUPABASE_URL: "https://mmtymicfcqirppfpljnp.supabase.co" },
    source: { branch: "staging", clean: true },
  });

  assert.equal(checks(result)["optional worker URL is absent or matches Staging, never Production"], "BLOCKED");
});

test("deployment mode requires Preview, exact staging branch, and a commit SHA", () => {
  const env = {
    ...stagingConfig,
    NEXT_PUBLIC_APP_URL: "https://staging.babe-agency.test",
    NEXT_PUBLIC_APP_ENV: "staging",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "staging",
    VERCEL_GIT_COMMIT_SHA: "a".repeat(40),
  };
  const result = buildStagingPreflight({ mode: "deployment", env });

  assert.equal(result.configurationStatus, "PASS");
  assert.equal(result.readinessStatus, "BLOCKED");
  assert.equal(checks(result)["Vercel Git branch is exactly staging"], "PASS");
});

test("deployment mode rejects other Preview branches", () => {
  const result = buildStagingPreflight({
    mode: "deployment",
    env: {
      ...stagingConfig,
      NEXT_PUBLIC_APP_URL: "https://staging.babe-agency.test",
      NEXT_PUBLIC_APP_ENV: "staging",
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "feat/something",
      VERCEL_GIT_COMMIT_SHA: "b".repeat(40),
    },
  });

  assert.equal(result.configurationStatus, "BLOCKED");
});

test("deployment mode blocks non-Preview Vercel environments", () => {
  for (const vercelEnvironment of ["production", "development", ""]) {
    const result = buildStagingPreflight({
      mode: "deployment",
      env: {
        ...stagingConfig,
        NEXT_PUBLIC_APP_URL: "https://staging.babe-agency.test",
        NEXT_PUBLIC_APP_ENV: "staging",
        VERCEL_ENV: vercelEnvironment,
        VERCEL_GIT_COMMIT_REF: "staging",
        VERCEL_GIT_COMMIT_SHA: "d".repeat(40),
      },
    });

    assert.equal(checks(result)["Vercel environment is Preview"], "BLOCKED");
  }
});

test("deployment mode blocks invalid commit SHAs", () => {
  for (const sha of ["", "not-a-sha", "g".repeat(40), "a".repeat(39), "a".repeat(65)]) {
    const result = buildStagingPreflight({
      mode: "deployment",
      env: {
        ...stagingConfig,
        NEXT_PUBLIC_APP_URL: "https://staging.babe-agency.test",
        NEXT_PUBLIC_APP_ENV: "staging",
        VERCEL_ENV: "preview",
        VERCEL_GIT_COMMIT_REF: "staging",
        VERCEL_GIT_COMMIT_SHA: sha,
      },
    });

    assert.equal(checks(result)["Vercel commit SHA is present"], "BLOCKED");
  }
});

test("output formatting never includes configured public keys or environment values", async () => {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, ["scripts/staging-preflight.mjs", "--mode=deployment"], {
    encoding: "utf8",
    env: {
      ...stagingConfig,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-secret-sentinel",
      NEXT_PUBLIC_APP_URL: "https://staging.babe-agency.test",
      NEXT_PUBLIC_APP_ENV: "staging",
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "staging",
      VERCEL_GIT_COMMIT_SHA: "c".repeat(40),
      PATH: process.env.PATH,
    },
  });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /PASS Staging configuration/);
  assert.match(result.stdout, /BLOCKED Overall Staging readiness/);
  assert.doesNotMatch(result.stdout, /synthetic-secret-sentinel/);
  assert.equal(result.stderr, "");
  assert.ok(result.stdout.trim().split(/\r?\n/).every(line => /^(PASS|BLOCKED) .+$/.test(line)));
});

test("invalid CLI arguments produce only a generic blocked status", async () => {
  const { spawnSync } = await import("node:child_process");
  const result = spawnSync(process.execPath, ["scripts/staging-preflight.mjs", "--mode=unknown"], {
    encoding: "utf8",
    env: { SYNTHETIC_SECRET_SENTINEL: "must-not-appear", PATH: process.env.PATH },
  });

  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr.trim(), "BLOCKED Preflight execution");
  assert.doesNotMatch(`${result.stdout}${result.stderr}`, /must-not-appear/);
});
