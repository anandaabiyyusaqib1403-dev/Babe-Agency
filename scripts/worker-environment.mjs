import { createECDH, createPrivateKey } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const STAGING_PROJECT_REF = "akccoktxlrgqixtmqamd";
export const PRODUCTION_PROJECT_REF = "mmtymicfcqirppfpljnp";

export class WorkerEnvironmentError extends Error {
  constructor(code) {
    super(code);
    this.name = "WorkerEnvironmentError";
    this.code = code;
  }
}

function fail(code) {
  throw new WorkerEnvironmentError(code);
}

export function parseEnvironmentFile(contents) {
  const values = {};
  for (const [index, originalLine] of String(contents).split(/\r?\n/).entries()) {
    let line = originalLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trimStart();
    const separator = line.indexOf("=");
    if (separator < 1) fail(`invalid_staging_env_line_${index + 1}`);
    const name = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) fail(`invalid_staging_env_name_${index + 1}`);
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "").trimEnd();
    }
    values[name] = value;
  }
  return values;
}

function requiredValue(config, name) {
  const value = config[name];
  if (!value || /^(your-|replace-with|replace-me|placeholder|base64url-)/i.test(value)) fail(`missing_or_placeholder_${name.toLowerCase()}`);
  return value;
}

function projectRefFromUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail("invalid_supabase_url");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || (url.pathname !== "/" && url.pathname !== "")) {
    fail("invalid_supabase_url");
  }
  const match = /^([a-z0-9]+)\.supabase\.co$/i.exec(url.hostname);
  if (!match) fail("invalid_supabase_project_host");
  return { projectRef: match[1], normalizedUrl: url.origin };
}

function validateVapid(config) {
  const publicKey = requiredValue(config, "WEB_PUSH_VAPID_PUBLIC_KEY");
  const privateKey = requiredValue(config, "WEB_PUSH_VAPID_PRIVATE_KEY");
  const subject = requiredValue(config, "WEB_PUSH_SUBJECT");
  const publicBytes = Buffer.from(publicKey, "base64url");
  const privateBytes = Buffer.from(privateKey, "base64url");
  if (!/^[A-Za-z0-9_-]+$/.test(publicKey) || !/^[A-Za-z0-9_-]+$/.test(privateKey) || publicBytes.length !== 65 || publicBytes[0] !== 4 || privateBytes.length !== 32) {
    fail("invalid_vapid_key_format");
  }
  const agreement = createECDH("prime256v1");
  try {
    agreement.setPrivateKey(privateBytes);
    if (!agreement.getPublicKey().equals(publicBytes)) fail("vapid_key_pair_mismatch");
    createPrivateKey({
      key: Buffer.concat([Buffer.from("30310201010420", "hex"), privateBytes, Buffer.from("a00a06082a8648ce3d030107", "hex")]),
      format: "der",
      type: "sec1",
    });
  } catch (error) {
    if (error instanceof WorkerEnvironmentError) throw error;
    fail("invalid_vapid_private_key");
  }
  const validSubject = subject.startsWith("mailto:")
    ? /^mailto:\S+@\S+\.\S+$/.test(subject)
    : (() => { try { return new URL(subject).protocol === "https:"; } catch { return false; } })();
  if (!validSubject) fail("invalid_vapid_subject");

  const appPublicKey = config.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY;
  if (appPublicKey && appPublicKey !== publicKey) fail("vapid_public_key_mismatch");
}

export function validateWorkerEnvironment(selection, config) {
  if (!selection) fail("worker_environment_required_set_babe_worker_env_to_staging");
  if (selection !== "staging") fail("worker_environment_rejected_only_staging_is_allowed");

  const supabaseUrl = requiredValue(config, "SUPABASE_URL");
  const { projectRef, normalizedUrl } = projectRefFromUrl(supabaseUrl);
  if (projectRef === PRODUCTION_PROJECT_REF) fail("production_supabase_project_rejected");
  if (projectRef !== STAGING_PROJECT_REF) fail("unapproved_supabase_project_rejected");

  const serviceRoleKey = requiredValue(config, "SUPABASE_SERVICE_ROLE_KEY");
  const appUrl = requiredValue(config, "NEXT_PUBLIC_APP_URL");
  let parsedAppUrl;
  try { parsedAppUrl = new URL(appUrl); } catch { fail("invalid_staging_app_url"); }
  const isLocalAppUrl =
    parsedAppUrl.protocol === "http:" &&
    (parsedAppUrl.hostname === "localhost" || parsedAppUrl.hostname === "127.0.0.1" || parsedAppUrl.hostname === "[::1]");
  if (
    (!isLocalAppUrl && parsedAppUrl.protocol !== "https:")
    || parsedAppUrl.username
    || parsedAppUrl.password
    || parsedAppUrl.hostname.endsWith(".invalid")
    || parsedAppUrl.hostname.endsWith(".example")
  ) fail("invalid_staging_app_url");

  if (config.NEXT_PUBLIC_SUPABASE_URL) {
    const publicSupabase = projectRefFromUrl(config.NEXT_PUBLIC_SUPABASE_URL);
    if (publicSupabase.projectRef !== projectRef || publicSupabase.normalizedUrl !== normalizedUrl) fail("supabase_url_mismatch");
  }
  requiredValue(config, "NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY");
  validateVapid(config);

  return {
    environment: "staging",
    projectRef,
    config: { ...config, SUPABASE_URL: normalizedUrl, SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey },
    checks: {
      projectReference: true,
      serviceRoleKeyPresent: true,
      vapidKeyPairValid: true,
      vapidSubjectValid: true,
      browserAndWorkerPublicKeysMatch: config.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY === config.WEB_PUSH_VAPID_PUBLIC_KEY,
    },
  };
}

export function loadStagingWorkerEnvironment({ selection = process.env.BABE_WORKER_ENV, cwd = process.cwd(), contents } = {}) {
  if (!selection) fail("worker_environment_required_set_babe_worker_env_to_staging");
  if (selection !== "staging") fail("worker_environment_rejected_only_staging_is_allowed");
  let envText = contents;
  if (envText === undefined) {
    const configPath = resolve(cwd, ".env.staging.local");
    let configStat;
    try {
      configStat = lstatSync(configPath);
    } catch {
      fail("staging_configuration_unavailable_create_env_staging_local");
    }
    if (!configStat.isFile() || configStat.isSymbolicLink()) fail("staging_configuration_must_be_a_regular_file");
    try {
      envText = readFileSync(configPath, "utf8");
    } catch {
      fail("staging_configuration_unavailable_create_env_staging_local");
    }
  }
  return validateWorkerEnvironment(selection, parseEnvironmentFile(envText));
}

export function createValidatedWorkerClient({ selection, cwd, contents, createClient }) {
  if (typeof createClient !== "function") fail("supabase_client_factory_required");
  const environment = loadStagingWorkerEnvironment({ selection, cwd, contents });
  const client = createClient(environment.config.SUPABASE_URL, environment.config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  return { ...environment, client };
}
