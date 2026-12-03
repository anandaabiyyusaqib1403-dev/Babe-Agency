import { readFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const STAGING_PROJECT_REF = "akccoktxlrgqixtmqamd";
export const STAGING_SUPABASE_URL = `https://${STAGING_PROJECT_REF}.supabase.co`;

const stagingVariables = new Set([
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY",
]);
const stagingWorkerVariables = new Set([
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "WEB_PUSH_VAPID_PUBLIC_KEY",
  "WEB_PUSH_VAPID_PRIVATE_KEY",
  "WEB_PUSH_SUBJECT",
]);
const allowedStagingVariables = new Set([...stagingVariables, ...stagingWorkerVariables]);
const isolatedVariableNames = new Set([
  "CHROMIUM_EXECUTABLE_PATH",
  "GOOGLE_DRIVE_CLIENT_ID",
  "GOOGLE_DRIVE_CLIENT_SECRET",
  "GOOGLE_DRIVE_REDIRECT_URI",
  "GOOGLE_DRIVE_REFRESH_TOKEN",
  "GOOGLE_DRIVE_REFRESH_TOKEN_NEXT",
  "GOOGLE_DRIVE_ROOT_FOLDER_ID",
  "GOOGLE_SHEETS_SPREADSHEET_ID",
  "GOOGLE_SHEETS_WORKSHEET",
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY",
  "PUSH_WORKER_SECRET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_URL",
  "WEB_PUSH_SUBJECT",
  "WEB_PUSH_VAPID_PRIVATE_KEY",
  "WEB_PUSH_VAPID_PUBLIC_KEY",
  "WORKER_POLL_INTERVAL_MS",
]);
const sensitiveOrExternalVariable = /^(?:NEXT_PUBLIC_|SUPABASE_|GOOGLE_|GOOGLEAPIS_|WEB_PUSH_|PUSH_|WORKER_|SMTP_|EMAIL_|STRIPE_|PAYMENT_|DATABASE_|.*(?:SECRET|TOKEN|PASSWORD|PRIVATE_KEY|API_KEY|SERVICE_ROLE).*)/i;

function stripQuotes(value) {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if (quote === '"' || quote === "'" || quote === "`") {
    const closingQuote = trimmed.lastIndexOf(quote);
    if (closingQuote <= 0 || !/^\s*(?:#.*)?$/.test(trimmed.slice(closingQuote + 1))) {
      throw new Error("staging_env_value_invalid");
    }
    return trimmed.slice(1, closingQuote);
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}

export function parseStagingConfig(text) {
  const config = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) throw new Error("staging_env_line_invalid");
    const [, name, rawValue] = match;
    if (!allowedStagingVariables.has(name)) throw new Error("staging_env_variable_not_allowed");
    if (Object.hasOwn(config, name)) throw new Error("staging_env_duplicate_variable");
    config[name] = stripQuotes(rawValue);
  }
  return config;
}

function canonicalStagingUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    const rawUrl = value.trim();
    if (
      url.protocol !== "https:" ||
      url.hostname !== `${STAGING_PROJECT_REF}.supabase.co` ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      (url.pathname !== "" && url.pathname !== "/") ||
      (rawUrl !== STAGING_SUPABASE_URL && rawUrl !== `${STAGING_SUPABASE_URL}/`)
    ) return null;
    return STAGING_SUPABASE_URL;
  } catch {
    return null;
  }
}

function validLocalAppUrl(value) {
  if (typeof value !== "string" || !value.trim()) return true;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.pathname === "" || url.pathname === "/");
  } catch {
    return false;
  }
}

export function parseDotenvVariableNames(text) {
  const names = new Set();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)/);
    if (match) names.add(match[1]);
  }
  return [...names];
}

export function validateStagingConfig(config) {
  if (Object.keys(config).some(name => !allowedStagingVariables.has(name))) {
    throw new Error("staging_env_variable_not_allowed");
  }
  const url = canonicalStagingUrl(config.NEXT_PUBLIC_SUPABASE_URL);
  if (!url) throw new Error("staging_supabase_url_must_match_exact_project");
  if (typeof config.NEXT_PUBLIC_SUPABASE_ANON_KEY !== "string" || !config.NEXT_PUBLIC_SUPABASE_ANON_KEY.trim()) {
    throw new Error("staging_anon_key_required");
  }
  if (!validLocalAppUrl(config.NEXT_PUBLIC_APP_URL)) throw new Error("staging_app_url_must_be_local");
  return Object.fromEntries(
    Object.entries(config).filter(([name]) => stagingVariables.has(name))
  );
}

export function buildStagingProcessEnv({ parentEnv, config, command, dotenvVariableNames = [] }) {
  const validatedConfig = validateStagingConfig(config);
  const env = { ...parentEnv };

  for (const name of new Set([...Object.keys(env), ...dotenvVariableNames])) {
    if (
      dotenvVariableNames.includes(name) ||
      isolatedVariableNames.has(name) ||
      name.startsWith("NEXT_PUBLIC_") ||
      sensitiveOrExternalVariable.test(name)
    ) env[name] = "";
  }

  Object.assign(env, validatedConfig, {
    BABE_APP_ENV: "staging",
    NEXT_PUBLIC_APP_ENV: "staging",
    NODE_ENV: command === "dev" ? "development" : "production",
  });
  return env;
}

function readDotenvVariableNames(projectDirectory, command) {
  const mode = command === "dev" ? "development" : "production";
  const files = [`.env.${mode}.local`, ".env.local", `.env.${mode}`, ".env"];
  return [...new Set(files.flatMap((file) => {
    const path = join(projectDirectory, file);
    return existsSync(path) ? parseDotenvVariableNames(readFileSync(path, "utf8")) : [];
  }))];
}

function readStagingConfig(projectDirectory) {
  const path = join(projectDirectory, ".env.staging.local");
  if (!existsSync(path)) throw new Error("staging_env_file_missing_copy_example_to_local");
  return validateStagingConfig(parseStagingConfig(readFileSync(path, "utf8")));
}

function launch(command, args) {
  if (!["dev", "build", "start"].includes(command)) throw new Error("staging_command_must_be_dev_build_or_start");
  const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const config = readStagingConfig(projectDirectory);
  const env = buildStagingProcessEnv({
    parentEnv: process.env,
    config,
    command,
    dotenvVariableNames: readDotenvVariableNames(projectDirectory, command),
  });
  const nextCli = join(projectDirectory, "node_modules", "next", "dist", "bin", "next");
  if (!existsSync(nextCli)) throw new Error("next_cli_not_found_install_project_dependencies");

  const child = spawn(process.execPath, [nextCli, command, ...args], {
    cwd: projectDirectory,
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  child.on("error", () => {
    console.error("Staging application process could not be started.");
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    process.exitCode = code ?? 1;
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const [, , command, ...args] = process.argv;
    launch(command, args);
  } catch (error) {
    console.error(`Staging application blocked: ${error instanceof Error ? error.message : "configuration_invalid"}`);
    process.exitCode = 1;
  }
}
