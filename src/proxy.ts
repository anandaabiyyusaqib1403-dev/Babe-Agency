import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv, isSupabaseConfigured } from "@/lib/env";
import { isExpiredAuthSession } from "@/lib/workspace-access-check";

function isLocalDevelopment(hostname: string) {
  const normalizedHostname = hostname.replace(/^\[|\]$/g, "");
  return process.env.NODE_ENV === "development"
    && ["localhost", "127.0.0.1", "::1"].includes(normalizedHostname);
}

// Temporary localhost-only diagnostics: remove this helper and its call site after sampling.
async function measure<T>(operation: string, enabled: boolean, run: () => T | PromiseLike<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    if (enabled) {
      console.info(`[perf] ${JSON.stringify({
        route: "proxy",
        operation,
        durationMs: Number((performance.now() - startedAt).toFixed(1)),
      })}`);
    }
  }
}

export async function proxy(request: NextRequest) {
  if (!isSupabaseConfigured()) return NextResponse.next({ request });
  const env = getPublicEnv();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(values) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data, error } = await measure(
    "auth.getClaims",
    isLocalDevelopment(request.nextUrl.hostname),
    () => supabase.auth.getClaims(),
  );
  const isLeaderRoute = request.nextUrl.pathname === "/leader"
    || request.nextUrl.pathname.startsWith("/leader/");
  if (isLeaderRoute && error && !isExpiredAuthSession(error)) return response;
  if (error || typeof data?.claims?.sub !== "string") {
    const loginUrl = new URL("/login", request.url);
    if (isLeaderRoute) loginUrl.searchParams.set("reason", "session-expired");
    return NextResponse.redirect(loginUrl);
  }
  return response;
}

export const config = { matcher: ["/workspace/:path*", "/dashboard/:path*", "/tasks/:path*", "/clients/:path*", "/content/:path*", "/performance/:path*", "/leader/:path*"] };
