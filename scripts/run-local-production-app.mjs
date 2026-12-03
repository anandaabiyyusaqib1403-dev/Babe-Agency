import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseDotenvVariableNames } from "./run-staging-app.mjs";

export const PRODUCTION_SUPABASE_URL = "https://mmtymicfcqirppfpljnp.supabase.co";
const publicVariables = new Set(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]);
const sensitiveOrExternalVariable = /^(?:NEXT_PUBLIC_|SUPABASE_|GOOGLE_|GOOGLEAPIS_|WEB_PUSH_|PUSH_|WORKER_|SMTP_|EMAIL_|STRIPE_|PAYMENT_|DATABASE_|.*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY|SERVICE_ROLE).*)/i;

function stripQuotes(value) {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if (quote === '"' || quote === "'") {
    const closingQuote = trimmed.lastIndexOf(quote);
    if (closingQuote <= 0 || !/^\s*(?:#.*)?$/.test(trimmed.slice(closingQuote + 1))) {
      throw new Error("local_production_env_value_invalid");
    }
    return trimmed.slice(1, closingQuote);
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}

export function parseLocalProductionConfig(contents) {
  const config = {};
  for (const originalLine of String(contents).split(/\r?\n/)) {
    const line = originalLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, name, rawValue] = match;
    if (!publicVariables.has(name)) continue;
    if (Object.hasOwn(config, name)) throw new Error("local_production_env_duplicate_variable");
    config[name] = stripQuotes(rawValue);
  }

  const value = config.NEXT_PUBLIC_SUPABASE_URL;
  let url;
  try { url = new URL(value); } catch { throw new Error("local_production_supabase_url_required"); }
  if (
    url.protocol !== "https:"
    || url.hostname !== new URL(PRODUCTION_SUPABASE_URL).hostname
    || url.username
    || url.password
    || url.port
    || url.pathname !== "/"
    || url.search
    || url.hash
  ) throw new Error("local_production_project_mismatch");
  if (typeof config.NEXT_PUBLIC_SUPABASE_ANON_KEY !== "string" || !config.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim()) {
    throw new Error("local_production_anon_key_required");
  }
  return { ...config, NEXT_PUBLIC_SUPABASE_URL: PRODUCTION_SUPABASE_URL };
}

export function buildLocalProductionProcessEnv({ parentEnv, config, dotenvVariableNames = [] }) {
  const env = { ...parentEnv };
  for (const name of new Set([...Object.keys(env), ...dotenvVariableNames])) {
    if (
      dotenvVariableNames.includes(name)
      || name.startsWith("NEXT_PUBLIC_")
      || sensitiveOrExternalVariable.test(name)
    ) env[name] = "";
  }

  return Object.assign(env, config, {
    NEXT_PUBLIC_APP_ENV: "production",
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    NEXT_PUBLIC_LOCAL_PRODUCTION: "true",
    NODE_ENV: "development",
  });
}

export function localProductionNextArgs() {
  return ["dev", "--hostname", "127.0.0.1", "--port", "3000"];
}

function launch() {
  const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const envPath = join(projectDirectory, ".env.production.local");
  if (!existsSync(envPath)) throw new Error("local_production_env_file_missing");
  const contents = readFileSync(envPath, "utf8");
  const config = parseLocalProductionConfig(contents);
  const dotenvFiles = [
    ".env.development.local",
    ".env.local",
    ".env.development",
    ".env",
    ".env.production.local",
  ];
  const dotenvVariableNames = dotenvFiles.flatMap((file) => {
    const path = join(projectDirectory, file);
    return existsSync(path) ? parseDotenvVariableNames(readFileSync(path, "utf8")) : [];
  });
  const env = buildLocalProductionProcessEnv({
    parentEnv: process.env,
    config,
    dotenvVariableNames,
  });
  const nextCli = join(projectDirectory, "node_modules", "next", "dist", "bin", "next");
  if (!existsSync(nextCli)) throw new Error("next_cli_not_found_install_project_dependencies");

  const child = spawn(process.execPath, [nextCli, ...localProductionNextArgs()], {
    cwd: projectDirectory,
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  let stopping = false;
  function forwardSignal(signal) {
    if (stopping) return;
    stopping = true;
    child.kill(signal);
  }
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));
  child.on("error", () => {
    console.error("Local Production application could not be started.");
    process.exitCode = 1;
  });
  child.on("exit", (code, signal) => {
    if (signal) process.exitCode = signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 1;
    else process.exitCode = code ?? 1;
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    launch();
  } catch (error) {
    console.error(`Local Production launch blocked: ${error instanceof Error ? error.message : "configuration_invalid"}`);
    process.exitCode = 1;
  }
}
