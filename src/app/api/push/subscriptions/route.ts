import { createClient } from "@/lib/supabase/server";
import { createPushSubscriptionPayload } from "@/lib/push-subscription-payload";
import { z } from "zod";

const schema = z.object({ endpoint: z.string().url().max(2048).refine(value => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(10).max(100) }) });

function logSubscriptionFailure(event: string, code: string | null) {
  console.error(JSON.stringify({ event, code }));
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { count, error } = await supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("member_id", user.id);
  if (error) return Response.json({ error: "subscription_status_unavailable" }, { status: 500 });
  return Response.json({ count: count ?? 0 });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_subscription" }, { status: 400 });
  const { error } = await supabase.from("push_subscriptions").upsert(
    createPushSubscriptionPayload(user.id, parsed.data.endpoint, parsed.data.keys),
    { onConflict: "endpoint" },
  );
  if (error) {
    logSubscriptionFailure("push_subscription_save_failed", error.code);
    return Response.json({ error: "subscription_save_failed" }, { status: 500 });
  }
  const prefs = await supabase.from("notification_preferences").upsert({ member_id: user.id, push_enabled: true }, { onConflict: "member_id" });
  if (prefs.error) {
    logSubscriptionFailure("push_subscription_preference_save_failed", prefs.error.code);
    return Response.json({ error: "preference_save_failed" }, { status: 500 });
  }
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = z.object({ endpoint: z.string().url().max(2048) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_endpoint" }, { status: 400 });
  const { error } = await supabase.from("push_subscriptions").delete().eq("member_id", user.id).eq("endpoint", parsed.data.endpoint);
  if (error) {
    logSubscriptionFailure("push_subscription_remove_failed", error.code);
    return Response.json({ error: "subscription_remove_failed" }, { status: 500 });
  }
  const { count, error: countError } = await supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("member_id", user.id);
  if (countError) {
    logSubscriptionFailure("push_subscription_count_failed", countError.code);
    return Response.json({ error: "subscription_status_unavailable" }, { status: 500 });
  }
  if (count === 0) {
    const { error: preferenceError } = await supabase.from("notification_preferences").upsert({ member_id: user.id, push_enabled: false }, { onConflict: "member_id" });
    if (preferenceError) {
      logSubscriptionFailure("push_subscription_disable_preference_failed", preferenceError.code);
      return Response.json({ error: "preference_save_failed" }, { status: 500 });
    }
  }
  return Response.json({ ok: true });
}
