import { createAdminClient } from "@/lib/supabase/admin";
import { sendWebPush } from "@/lib/web-push";
import { nextQuietEnd, quietNow, shouldDeferForQuietHours } from "@/lib/web-push-schedule.mjs";
import { isPushDeliveryEnabled } from "@/lib/web-push-policy.mjs";

export const maxDuration = 60;

function logPush(event: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...fields }));
}

async function updateQueue(admin: ReturnType<typeof createAdminClient>, queueId: string, stage: string, values: Record<string, unknown>) {
  const { error } = await admin.from("push_notification_queue").update(values).eq("id", queueId);
  if (error) {
    logPush("push_queue_update_failed", { queueId, stage, code: error.code, reason: error.message });
    return false;
  }
  return true;
}

async function processPushQueue() {
  if (!process.env.WEB_PUSH_VAPID_PUBLIC_KEY || !process.env.WEB_PUSH_VAPID_PRIVATE_KEY || !process.env.WEB_PUSH_SUBJECT) return Response.json({ error: "push_not_configured" }, { status: 503 });

  const admin = createAdminClient();
  const { data: batch, error: claimError } = await admin.rpc("claim_due_web_push", { p_batch_size: 30 });
  if (claimError) {
    logPush("push_queue_claim_failed", { code: claimError.code, reason: claimError.message });
    return Response.json({ error: "queue_unavailable" }, { status: 500 });
  }
  let delivered = 0, deferred = 0, dropped = 0, failed = 0;
  for (const item of batch ?? []) {
    const { data: pref, error: prefError } = await admin.from("notification_preferences").select("push_enabled,approval_updates,task_assignment,task_status_updates,collaborator_updates,deadline_reminders,quiet_hours_enabled,quiet_hours_start,quiet_hours_end,quiet_hours_days,allow_critical_during_quiet_hours,push_high_priority,push_normal_priority,push_low_priority,category_invoice,category_purchase_order,category_sales,category_inventory,category_system,category_announcements").eq("member_id", item.member_id).maybeSingle();
    if (prefError) {
      logPush("push_preferences_lookup_failed", { queueId: item.id, code: prefError.code, reason: prefError.message });
      await updateQueue(admin, item.id, "preferences_lookup", { status: "pending", scheduled_at: new Date(Date.now() + 60_000).toISOString(), locked_until: null, last_error: "Notification preferences could not be loaded." });
      failed++;
      continue;
    }
    if (!isPushDeliveryEnabled(pref, item.category, item.priority)) {
      await updateQueue(admin, item.id, "preferences_disabled", { status: "cancelled", locked_until: null, last_error: "Recipient preferences disabled delivery." });
      logPush("push_delivery_cancelled", { queueId: item.id, reason: "recipient_preferences_disabled" });
      dropped++;
      continue;
    }
    const { data: userPrefs, error: userPrefsError } = await admin.from("user_preferences").select("timezone").eq("member_id", item.member_id).maybeSingle();
    if (userPrefsError) {
      logPush("push_timezone_lookup_failed", { queueId: item.id, code: userPrefsError.code, reason: userPrefsError.message });
      await updateQueue(admin, item.id, "timezone_lookup", { status: "pending", scheduled_at: new Date(Date.now() + 60_000).toISOString(), locked_until: null, last_error: "Recipient timezone could not be loaded." });
      failed++;
      continue;
    }
    const timezone = userPrefs?.timezone ?? "Asia/Jakarta";
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date()); } catch {
      await updateQueue(admin, item.id, "invalid_timezone", { status: "failed", locked_until: null, last_error: "Invalid recipient timezone." });
      logPush("push_delivery_failed", { queueId: item.id, reason: "invalid_recipient_timezone" });
      failed++;
      continue;
    }
    if (pref.quiet_hours_enabled && shouldDeferForQuietHours(item.priority, pref.allow_critical_during_quiet_hours, quietNow(new Date(), timezone, pref.quiet_hours_start, pref.quiet_hours_end, pref.quiet_hours_days ?? [0,1,2,3,4,5,6]))) {
      await updateQueue(admin, item.id, "quiet_hours_deferred", { status: "pending", scheduled_at: nextQuietEnd(new Date(), timezone, pref.quiet_hours_end), locked_until: null });
      deferred++;
      continue;
    }
    const { data: subscriptions, error: subError } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("member_id", item.member_id);
    if (subError) {
      logPush("push_subscriptions_lookup_failed", { queueId: item.id, code: subError.code, reason: subError.message });
      await updateQueue(admin, item.id, "subscriptions_lookup", { status: "pending", scheduled_at: new Date(Date.now()+60_000).toISOString(), locked_until: null, last_error: "Subscription lookup failed." });
      failed++;
      continue;
    }
    if (!subscriptions?.length) {
      await updateQueue(admin, item.id, "no_subscriptions", { status: "cancelled", locked_until: null, last_error: "No active device subscriptions." });
      logPush("push_delivery_cancelled", { queueId: item.id, reason: "no_active_subscriptions" });
      dropped++;
      continue;
    }
    const acceptedIds = new Set<string>(item.delivered_subscription_ids ?? []);
    let notificationImage: string | undefined;
    if (item.image_path) {
      try {
        const signedImage = await admin.storage.from("announcement-media").createSignedUrl(item.image_path, 30 * 24 * 60 * 60);
        if (signedImage.error) logPush("push_notification_image_unavailable", { queueId: item.id });
        else notificationImage = signedImage.data?.signedUrl;
      } catch { logPush("push_notification_image_unavailable", { queueId: item.id }); }
    }
    let deliveredAny = acceptedIds.size > 0, temporaryFailure = false, pendingDevices = 0, permanentFailures = 0;
    for (const subscription of subscriptions) {
      if (acceptedIds.has(subscription.id)) continue;
      try {
        const response = await sendWebPush(subscription, { id: item.id, title: item.title, body: item.message, url: item.destination_url, timestamp: Date.now(), ...(notificationImage ? { image: notificationImage } : {}) }, item.priority);
        let outcome = "permanent_failure";
        if (response.status === 404 || response.status === 410) {
          outcome = "expired";
          const { error: deleteError } = await admin.from("push_subscriptions").delete().eq("id", subscription.id);
          if (deleteError) logPush("push_subscription_cleanup_failed", { queueId: item.id, subscriptionId: subscription.id, code: deleteError.code, reason: deleteError.message });
          else logPush("push_subscription_expired", { queueId: item.id, subscriptionId: subscription.id, status: response.status });
          permanentFailures++;
        }
        else if (response.ok || response.status === 201) { outcome = "accepted"; deliveredAny = true; acceptedIds.add(subscription.id); }
        else if (response.status >= 500 || response.status === 429) { outcome = "retryable_failure"; temporaryFailure = true; pendingDevices++; }
        else permanentFailures++;
        const { error: attemptError } = await admin.from("push_delivery_attempts").insert({ queue_id: item.id, subscription_id: subscription.id, attempt_number: item.attempt_count, result: outcome, provider_status: response.status, error_code: response.ok ? null : `provider_http_${response.status}` });
        if (attemptError) logPush("push_attempt_log_failed", { queueId: item.id, subscriptionId: subscription.id, code: attemptError.code, reason: attemptError.message });
        logPush("push_provider_response", { queueId: item.id, subscriptionId: subscription.id, status: response.status, outcome });
      } catch (error) {
        const reason = error instanceof Error ? error.message : "unknown";
        const permanent = /^(invalid_push_endpoint|unsupported_push_service_host|invalid_push_subscription_keys|invalid_vapid_key_length|invalid_vapid_private_key|vapid_key_pair_mismatch|vapid_public_key_mismatch|invalid_vapid_subject|web_push_vapid_configuration_required)$/.test(reason);
        if (permanent) permanentFailures++;
        else { temporaryFailure = true; pendingDevices++; }
        const { error: attemptError } = await admin.from("push_delivery_attempts").insert({ queue_id: item.id, subscription_id: subscription.id, attempt_number: item.attempt_count, result: permanent ? "permanent_failure" : "retryable_failure", error_code: reason.slice(0,120) });
        if (attemptError) logPush("push_attempt_log_failed", { queueId: item.id, subscriptionId: subscription.id, code: attemptError.code, reason: attemptError.message });
        logPush("push_provider_error", { queueId: item.id, subscriptionId: subscription.id, outcome: permanent ? "permanent_failure" : "retryable_failure", reason });
      }
    }
    if (deliveredAny) {
      if (temporaryFailure && item.attempt_count < 5) {
        await updateQueue(admin, item.id, "retry_remaining_subscriptions", { status: "pending", delivered_subscription_ids: [...acceptedIds], scheduled_at: new Date(Date.now()+Math.min(60, 2 ** item.attempt_count)*60_000).toISOString(), locked_until: null, last_error: "Some devices accepted the push; retrying remaining devices." });
        failed++;
      } else {
        await updateQueue(admin, item.id, "delivery_accepted", { status: "delivered", delivered_subscription_ids: [...acceptedIds], delivered_at: new Date().toISOString(), locked_until: null, last_error: pendingDevices || permanentFailures ? "Some devices did not accept the push." : null });
        delivered++;
      }
    } else if (temporaryFailure && item.attempt_count < 5) {
      await updateQueue(admin, item.id, "retry_temporary_failure", { status: "pending", scheduled_at: new Date(Date.now()+Math.min(60, 2 ** item.attempt_count)*60_000).toISOString(), locked_until: null, last_error: "Temporary push delivery failure." });
      failed++;
    } else {
      await updateQueue(admin, item.id, "permanent_or_exhausted_failure", { status: "failed", locked_until: null, last_error: "No subscription accepted the push." });
      logPush("push_delivery_failed", { queueId: item.id, reason: "no_subscription_accepted" });
      dropped++;
    }
  }
  logPush("push_batch_completed", { processed: batch?.length ?? 0, delivered, deferred, dropped, failed });
  return Response.json({ processed: batch?.length ?? 0, delivered, deferred, dropped, failed });
}

function isAuthorized(request: Request, secret: string | undefined) {
  return Boolean(
    secret && request.headers.get("authorization") === `Bearer ${secret}`
  );
}

export async function POST(request: Request) {
  if (!isAuthorized(request, process.env.PUSH_WORKER_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  return processPushQueue();
}

export async function GET(request: Request) {
  if (!isAuthorized(request, process.env.CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  return processPushQueue();
}
