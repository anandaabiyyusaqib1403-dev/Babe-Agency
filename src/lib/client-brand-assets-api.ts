import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export function brandAssetError(code: string, message: string, status: number) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    {
      status,
      headers: {
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    },
  );
}

export function hasSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

export async function getClientBrandAssetContext() {
  if (!isSupabaseConfigured()) {
    return {
      ok: false as const,
      response: brandAssetError("SERVICE_UNAVAILABLE", "Workspace database is not configured.", 503),
    };
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) {
    console.error("Could not verify the current user for a brand asset request.", authError);
    return {
      ok: false as const,
      response: brandAssetError("AUTH_UNAVAILABLE", "Sign-in could not be verified. Try again.", 503),
    };
  }
  if (!user) {
    return {
      ok: false as const,
      response: brandAssetError("UNAUTHENTICATED", "Sign in to manage brand assets.", 401),
    };
  }

  const { data: member, error: memberError } = await supabase
    .from("agency_members")
    .select("id,is_active")
    .eq("id", user.id)
    .maybeSingle();
  if (memberError) {
    console.error("Could not verify agency membership for a brand asset request.", memberError);
    return {
      ok: false as const,
      response: brandAssetError("AUTH_UNAVAILABLE", "Agency access could not be verified. Try again.", 503),
    };
  }
  if (!member?.is_active) {
    return {
      ok: false as const,
      response: brandAssetError("FORBIDDEN", "An active agency membership is required.", 403),
    };
  }

  return { ok: true as const, supabase, user };
}
