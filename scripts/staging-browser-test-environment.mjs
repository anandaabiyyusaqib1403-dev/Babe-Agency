import { isIP } from "node:net";
import { STAGING_PROJECT_REF } from "./worker-environment.mjs";

const PRIVILEGED_CREDENTIAL_NAME = /(?:^|_)(?:ADMIN|SERVICE_ROLE|SECRET|TOKEN|PRIVATE|PASSWORD|CREDENTIALS?|COOKIE|SESSION|ACCESS_KEY|API_KEY|AUTHORIZATION)(?:_|$)|^POSTGRES_|^DATABASE_URL$|^PGPASSWORD$/i;
const PLACEHOLDER_CREDENTIAL = /^(?:inject(?:-|$)|replace-(?:with|me)(?:-|$)|placeholder(?:-|$)|your[-_]|change[-_]?me$|(?:password|test)\d*(?:[-_ ].*)?|(?:example|sample|dummy|changeme|not-set|none|null)(?:[-_ ].*)?|not-a-credential$)/i;
const EMAIL_LOCAL_PART = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const EMAIL_DOMAIN_LABEL = /^[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?$/i;
const PLACEHOLDER_EMAIL_LOCAL_PART = /^(?:your[-_]?email|email|user|test|example|sample|dummy|placeholder|inject|replace)(?:[-_.].*)?$/i;
const PLACEHOLDER_HOSTNAME = /^(?:your|replace|inject|placeholder)(?:[-_.].*)?$/i;

export class StagingBrowserEnvironmentError extends Error {
  constructor(code) {
    super(code);
    this.name = "StagingBrowserEnvironmentError";
    this.code = code;
  }
}

function fail(code) {
  throw new StagingBrowserEnvironmentError(code);
}

function requiredValue(env, name) {
  const value = env[name];
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (
    typeof value !== "string"
    || !trimmed
    || /^(?:inject|replace(?:[-_](?:with|me))?|placeholder|your)(?:[-_.]|$)/i.test(trimmed)
  ) {
    fail(`missing_or_placeholder_${name.toLowerCase()}`);
  }
  return trimmed;
}

function requiredPassword(env) {
  const value = env.STAGING_TEST_PASSWORD;
  if (
    typeof value !== "string"
    || !value.trim()
    || PLACEHOLDER_CREDENTIAL.test(value.trim())
    || /[\u0000-\u001f\u007f]/.test(value)
  ) {
    fail("missing_or_placeholder_staging_test_password");
  }
  return value;
}

function isValidTestEmail(value) {
  if (value.length > 254 || /[\s\u0000-\u001f\u007f]/.test(value)) return false;
  const separator = value.indexOf("@");
  if (separator <= 0 || separator !== value.lastIndexOf("@")) return false;

  const localPart = value.slice(0, separator);
  const domain = value.slice(separator + 1).toLowerCase();
  if (
    localPart.length > 64
    || !EMAIL_LOCAL_PART.test(localPart)
    || localPart.startsWith(".")
    || localPart.endsWith(".")
    || localPart.includes("..")
    || PLACEHOLDER_EMAIL_LOCAL_PART.test(localPart)
  ) return false;

  const labels = domain.split(".");
  if (
    labels.length < 2
    || labels.some(label => !EMAIL_DOMAIN_LABEL.test(label))
    || labels[labels.length - 1].length < 2
    || ["invalid", "test", "localhost", "local", "example"].includes(labels[labels.length - 1])
    || ["example.com", "example.net", "example.org"].some(
      reserved => domain === reserved || domain.endsWith(`.${reserved}`),
    )
  ) return false;

  return true;
}

function parseOrigin(value, code) {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(code);
  }
  const hostname = url.hostname.toLowerCase();
  const hostnameLabels = hostname.split(".");
  if (
    url.protocol !== "https:"
    || url.username
    || url.password
    || url.port
    || url.pathname !== "/"
    || url.search
    || url.hash
    || hostname === "localhost"
    || hostname.endsWith(".localhost")
    || isIP(hostname)
    || hostname === "invalid"
    || hostname.endsWith(".invalid")
    || hostname === "example"
    || hostname.endsWith(".example")
    || hostname === "test"
    || hostname.endsWith(".test")
    || hostname === "example.com"
    || hostname.endsWith(".example.com")
    || hostname === "example.net"
    || hostname.endsWith(".example.net")
    || hostname === "example.org"
    || hostname.endsWith(".example.org")
    || hostnameLabels.some(label => PLACEHOLDER_HOSTNAME.test(label))
  ) {
    fail(code);
  }
  return url.origin;
}

function parseStagingSupabaseUrl(value) {
  const origin = parseOrigin(value, "invalid_supabase_url");
  const expectedHost = `${STAGING_PROJECT_REF}.supabase.co`;
  if (new URL(origin).hostname !== expectedHost) {
    fail("unapproved_supabase_project_rejected");
  }
  return origin;
}

function rejectPrivilegedCredentials(env) {
  if (Object.keys(env).some(name => name !== "STAGING_TEST_PASSWORD" && PRIVILEGED_CREDENTIAL_NAME.test(name))) {
    fail("privileged_credential_not_allowed");
  }
}

export function validateStagingBrowserEnvironment(env) {
  if (!env || typeof env !== "object" || Array.isArray(env)) fail("staging_environment_required");
  if (env.STAGING_RUNTIME_IDENTITY_VERIFIED !== "YES") fail("staging_runtime_identity_not_verified");
  if (env.STAGING_AUTH_TEST_APPROVED !== "YES") fail("staging_auth_test_not_approved");
  rejectPrivilegedCredentials(env);

  const supabaseOrigin = parseStagingSupabaseUrl(requiredValue(env, "NEXT_PUBLIC_SUPABASE_URL"));
  const appOrigin = parseOrigin(requiredValue(env, "STAGING_APP_BASE_URL"), "invalid_staging_app_origin");
  const expectedAppOrigin = parseOrigin(
    requiredValue(env, "STAGING_EXPECTED_APP_ORIGIN"),
    "invalid_expected_staging_app_origin",
  );
  if (appOrigin !== expectedAppOrigin) fail("staging_app_origin_mismatch");

  const email = requiredValue(env, "STAGING_TEST_EMAIL");
  if (!isValidTestEmail(email)) fail("invalid_staging_test_email");
  const password = requiredPassword(env);

  return Object.freeze({ appOrigin, supabaseOrigin, email, password });
}

export function isAllowedStagingNetworkUrl(value, { appOrigin, supabaseOrigin }) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.protocol === "https:") return url.origin === appOrigin || url.origin === supabaseOrigin;
  if (url.protocol === "wss:") {
    const httpsOrigin = `https://${url.host}`;
    return httpsOrigin === appOrigin || httpsOrigin === supabaseOrigin;
  }
  return false;
}
