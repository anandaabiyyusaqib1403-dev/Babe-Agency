import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STAGING_PROJECT_REF = "akccoktxlrgqixtmqamd";
export const PRODUCTION_PROJECT_REF = "mmtymicfcqirppfpljnp";

export function projectRefFromUrl(value) {
  if (typeof value !== "string" || !value) return null;

  try {
    const url = new URL(value);
    const expectedUrl = `https://${STAGING_PROJECT_REF}.supabase.co`;
    if (
      url.protocol !== "https:" ||
      url.hostname !== `${STAGING_PROJECT_REF}.supabase.co` ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      (value !== expectedUrl && value !== `${expectedUrl}/`)
    ) return null;

    return STAGING_PROJECT_REF;
  } catch {
    return null;
  }
}

function hasValue(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isPlaceholder(value) {
  return typeof value === "string" && /^(your[-_]|replace[-_]|placeholder(?:[-_]|$)|inject-from-|base64url-)/i.test(value.trim());
}

function validAppOrigin(value, deployment) {
  if (!hasValue(value)) return false;
  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      (deployment && url.port) ||
      url.search ||
      url.hash ||
      (url.pathname !== "" && url.pathname !== "/")
    ) return false;
    if (
      url.hostname.endsWith(".invalid") ||
      url.hostname.endsWith(".example") ||
      /^(your[-_]|replace[-_]|placeholder(?:[-_]|$))/i.test(url.hostname)
    ) return false;
    if (deployment) return url.protocol === "https:" && !["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    return url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname));
  } catch {
    return false;
  }
}

function check(name, passed) {
  return { name, status: passed ? "PASS" : "BLOCKED" };
}

export function buildStagingPreflight({ mode, env, source }) {
  if (!["local", "deployment"].includes(mode)) throw new TypeError("preflight_mode_must_be_local_or_deployment");

  const projectRef = projectRefFromUrl(env.NEXT_PUBLIC_SUPABASE_URL);
  const workerProjectRef = hasValue(env.SUPABASE_URL) ? projectRefFromUrl(env.SUPABASE_URL) : null;
  const requiredNamesPresent = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "NEXT_PUBLIC_APP_URL",
  ].every(name => hasValue(env[name]));

  const checks = [
    check("required variable names have values", requiredNamesPresent),
    check("required public values are not placeholders", !isPlaceholder(env.NEXT_PUBLIC_SUPABASE_ANON_KEY) && !isPlaceholder(env.NEXT_PUBLIC_APP_URL)),
    check("optional application mode label is absent or Staging", ["BABE_APP_ENV", "NEXT_PUBLIC_APP_ENV"].every(name => !hasValue(env[name]) || env[name] === "staging")),
    check("public Supabase URL matches the exact Staging project ref and is not Production", projectRef === STAGING_PROJECT_REF && projectRef !== PRODUCTION_PROJECT_REF),
    check("optional worker URL is absent or matches Staging, never Production", !hasValue(env.SUPABASE_URL) || (workerProjectRef === STAGING_PROJECT_REF && workerProjectRef !== PRODUCTION_PROJECT_REF)),
    check("application origin is valid for this mode", validAppOrigin(env.NEXT_PUBLIC_APP_URL, mode === "deployment")),
  ];

  if (mode === "local") {
    checks.push(check("source branch is exactly staging", source?.branch === "staging"));
    checks.push(check("source worktree is clean", source?.clean === true));
  } else {
    checks.push(check("Vercel environment is Preview", env.VERCEL_ENV === "preview"));
    checks.push(check("Vercel Git branch is exactly staging", env.VERCEL_GIT_COMMIT_REF === "staging"));
    checks.push(check("Vercel commit SHA is present", /^[0-9a-f]{40,64}$/i.test(env.VERCEL_GIT_COMMIT_SHA ?? "")));
    checks.push(check("public app mode is explicitly Staging", env.NEXT_PUBLIC_APP_ENV === "staging"));
  }

  return {
    checks,
    configurationStatus: checks.every(item => item.status === "PASS") ? "PASS" : "BLOCKED",
    readinessStatus: "BLOCKED",
    note: "This local preflight does not independently verify Supabase/Vercel identity, database permissions, schema, or the application's runtime guard.",
  };
}

function readLocalSource(cwd) {
  const branch = spawnSync("git", ["branch", "--show-current"], { cwd, encoding: "utf8", windowsHide: true });
  const status = spawnSync("git", ["status", "--porcelain=v1", "-uall"], { cwd, encoding: "utf8", windowsHide: true });
  if (branch.status !== 0 || status.status !== 0) return { branch: null, clean: false };
  return { branch: branch.stdout.trim(), clean: status.stdout.length === 0 };
}

function parseMode(argv) {
  const args = argv.filter(argument => argument !== "--");
  if (args.length !== 1 || !["--mode=local", "--mode=deployment"].includes(args[0])) {
    throw new TypeError("usage: node staging-preflight.mjs --mode=local|--mode=deployment");
  }
  return args[0].slice("--mode=".length);
}

function printResult(result) {
  for (const item of result.checks) console.log(`${item.status} ${item.name}`);
  console.log(`${result.configurationStatus} Staging configuration`);
  console.log(`${result.readinessStatus} Overall Staging readiness`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const mode = parseMode(process.argv.slice(2));
    const result = buildStagingPreflight({
      mode,
      env: process.env,
      source: mode === "local" ? readLocalSource(process.cwd()) : undefined,
    });
    printResult(result);
    if (result.configurationStatus !== "PASS") process.exitCode = 1;
  } catch {
    console.error("BLOCKED Preflight execution");
    process.exitCode = 1;
  }
}
