import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  const admin = createAdminClient();
  const { data: prefs, error: preferenceError } = await admin.from("notification_preferences").select("push_enabled").eq("member_id", user.id).maybeSingle();
  if (preferenceError) return Response.json({ status: "unknown", error: "preference_lookup_failed", detail: preferenceError.message }, { status: 500 });
  if (!prefs?.push_enabled) return Response.json({ error: "push_disabled" }, { status: 409 });
  const key = `test:${user.id}:${crypto.randomUUID()}`;
  const { error } = await admin.rpc("enqueue_web_push", { p_source_key: key, p_member_id: user.id, p_category: "system", p_priority: "normal", p_title: "Notifikasi uji BABE AGENCY", p_message: "Ini adalah notifikasi uji dari BABE STUDIO.", p_destination_url: "/settings?section=notifications" });
  if (error) return Response.json({ status: "failed", error: "test_enqueue_failed", detail: error.message }, { status: 500 });
  const { data: queued, error: lookupError } = await admin.from("push_notification_queue").select("id,status,last_error,scheduled_at").eq("source_key", key).maybeSingle();
  if (lookupError) return Response.json({ status: "failed", error: "test_status_lookup_failed", detail: lookupError.message }, { status: 500 });
  if (!queued) return Response.json({ status: "not_queued", detail: "Push is disabled for this category/priority or no active member is available." }, { status: 200 });
  let current = queued;
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline && (current.status === "pending" || current.status === "sending")) {
    await new Promise(resolve => setTimeout(resolve, 1_500));
    const result = await admin.from("push_notification_queue").select("id,status,last_error,scheduled_at").eq("id", queued.id).maybeSingle();
    if (result.error) return Response.json({ status: "unknown", queueId: queued.id, detail: result.error.message }, { status: 500 });
    if (!result.data) return Response.json({ status: "unknown", queueId: queued.id, detail: "Queue record disappeared before delivery status could be read." }, { status: 500 });
    current = result.data;
  }
  const { data: attempts, error: attemptsError } = await admin.from("push_delivery_attempts").select("result,provider_status,error_code,created_at").eq("queue_id", queued.id).order("created_at", { ascending: false }).limit(10);
  if (attemptsError) return Response.json({ status: "unknown", queueId: queued.id, detail: attemptsError.message }, { status: 500 });
  const responseStatus = current.status === "pending" || current.status === "sending" ? 202 : 200;
  return Response.json({
    status: current.status,
    queueId: current.id,
    scheduledAt: current.scheduled_at,
    detail: current.last_error,
    providerAccepted: (attempts ?? []).some(attempt => attempt.result === "accepted"),
    attempts: attempts ?? [],
    deliveryNote: "Provider acceptance is recorded; browser display is not observable from the server.",
  }, { status: responseStatus });
}
