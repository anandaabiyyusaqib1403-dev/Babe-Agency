type PublicEnv = {
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY: string;
};

export type AppEnvironment = "development" | "staging" | "production";

const stagingSupabaseUrl = "https://akccoktxlrgqixtmqamd.supabase.co";
const stagingSupabaseHostname = "akccoktxlrgqixtmqamd.supabase.co";
const productionSupabaseHostname = "mmtymicfcqirppfpljnp.supabase.co";
const productionSupabaseUrl = `https://${productionSupabaseHostname}`;

function isAppEnvironment(value: string): value is AppEnvironment {
  return value === "development" || value === "staging" || value === "production";
}

function readAppEnvironment(): AppEnvironment | null {
  const configured = process.env.NEXT_PUBLIC_APP_ENV;
  if (!configured) return process.env.NODE_ENV === "production" ? "production" : "development";
  if (!isAppEnvironment(configured)) return null;
  if (configured === "development" && process.env.NODE_ENV === "production") return null;
  if (
    configured === "production"
    && process.env.NODE_ENV === "development"
    && process.env.NEXT_PUBLIC_LOCAL_PRODUCTION !== "true"
  ) return null;
  return configured;
}

export function getAppEnvironment(): AppEnvironment {
  const environment = readAppEnvironment();
  if (!environment) throw new Error("Invalid or incompatible application environment configuration.");
  return environment;
}

function isValidUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  try {
    if (typeof URL.canParse === "function") return URL.canParse(trimmed);
    new URL(trimmed);
    return true;
  } catch {
    return false;
  }
}

function readPublicEnv(): PublicEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!isValidUrl(url) || typeof key !== "string" || key.length === 0) return null;
  const environment = readAppEnvironment();
  if (!environment) return null;
  try {
    const trimmedUrl = url.trim();
    const parsedUrl = new URL(trimmedUrl);
    if (environment === "staging" && (
      parsedUrl.protocol !== "https:" ||
      parsedUrl.hostname !== "akccoktxlrgqixtmqamd.supabase.co" ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.port ||
      parsedUrl.search ||
      parsedUrl.hash ||
      (parsedUrl.pathname !== "" && parsedUrl.pathname !== "/") ||
      (trimmedUrl !== stagingSupabaseUrl && trimmedUrl !== `${stagingSupabaseUrl}/`)
    )) return null;
    if (environment === "development" && parsedUrl.hostname.toLowerCase() === productionSupabaseHostname) return null;
    if (environment === "development" && parsedUrl.hostname.toLowerCase() === stagingSupabaseHostname) return null;
    if (environment === "production" && (
      parsedUrl.protocol !== "https:" ||
      parsedUrl.hostname !== productionSupabaseHostname ||
      parsedUrl.username ||
      parsedUrl.password ||
      parsedUrl.port ||
      parsedUrl.search ||
      parsedUrl.hash ||
      (parsedUrl.pathname !== "" && parsedUrl.pathname !== "/") ||
      (trimmedUrl !== productionSupabaseUrl && trimmedUrl !== `${productionSupabaseUrl}/`)
    )) return null;
  } catch {
    return null;
  }
  return {
    NEXT_PUBLIC_SUPABASE_URL: url.trim().replace(/[\t\n\r]/g, ""),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
  };
}

export function getPublicEnv() {
  const env = readPublicEnv();
  if (!env) throw new Error("Invalid or missing public Supabase configuration.");
  return env;
}

export function isSupabaseConfigured() {
  return readPublicEnv() !== null;
}
