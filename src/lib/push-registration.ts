export type PushRegistrationFailureCode =
  | "invalid_vapid_public_key"
  | "notification_permission_failed"
  | "service_worker_registration_failed"
  | "service_worker_activation_failed"
  | "push_service_unavailable"
  | "push_subscription_failed"
  | "authentication_required"
  | "subscription_status_unavailable"
  | "subscription_persistence_failed";

export class PushRegistrationFailure extends Error {
  readonly code: PushRegistrationFailureCode;

  constructor(code: PushRegistrationFailureCode) {
    super(code);
    this.name = "PushRegistrationFailure";
    this.code = code;
  }
}

export async function requestPushPermission(
  requestPermission: () => Promise<NotificationPermission>,
): Promise<NotificationPermission> {
  try {
    return await requestPermission();
  } catch {
    throw new PushRegistrationFailure("notification_permission_failed");
  }
}

export async function decodeVapidPublicKey(value: string): Promise<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new PushRegistrationFailure("invalid_vapid_public_key");
  }

  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
    if (decoded.length !== 65 || decoded.charCodeAt(0) !== 4) {
      throw new PushRegistrationFailure("invalid_vapid_public_key");
    }
    const result = new ArrayBuffer(decoded.length);
    const bytes = new DataView(result);
    for (let index = 0; index < decoded.length; index += 1) {
      bytes.setUint8(index, decoded.charCodeAt(index));
    }
    await crypto.subtle.importKey("raw", result, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return result;
  } catch (error) {
    if (error instanceof PushRegistrationFailure) throw error;
    throw new PushRegistrationFailure("invalid_vapid_public_key");
  }
}

function waitForWorkerActivated(worker: ServiceWorker, timeoutMs: number): Promise<void> {
  if (worker.state === "activated") return Promise.resolve();
  if (worker.state === "redundant" || timeoutMs <= 0) {
    return Promise.reject(new PushRegistrationFailure("service_worker_activation_failed"));
  }

  return new Promise((resolve, reject) => {
    const finish = (error?: PushRegistrationFailure) => {
      clearTimeout(timeout);
      worker.removeEventListener("statechange", onStateChange);
      if (error) reject(error);
      else resolve();
    };
    const onStateChange = () => {
      if (worker.state === "activated") finish();
      else if (worker.state === "redundant") {
        finish(new PushRegistrationFailure("service_worker_activation_failed"));
      }
    };
    const timeout = setTimeout(
      () => finish(new PushRegistrationFailure("service_worker_activation_failed")),
      timeoutMs,
    );
    worker.addEventListener("statechange", onStateChange);
    onStateChange();
  });
}

export async function awaitActivePushServiceWorker(
  ready: Promise<ServiceWorkerRegistration>,
  expectedScope: string,
  timeoutMs = 10_000,
): Promise<ServiceWorkerRegistration> {
  const startedAt = Date.now();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const activationTimeout = new Promise<never>((_, reject) => {
    timeout = setTimeout(
      () => reject(new PushRegistrationFailure("service_worker_activation_failed")),
      timeoutMs,
    );
  });

  try {
    const registration = await Promise.race([ready, activationTimeout]);
    if (
      registration.scope !== expectedScope
      || !registration.active
    ) {
      throw new PushRegistrationFailure("service_worker_activation_failed");
    }
    await waitForWorkerActivated(
      registration.active,
      timeoutMs - (Date.now() - startedAt),
    );
    return registration;
  } catch (error) {
    if (error instanceof PushRegistrationFailure) throw error;
    throw new PushRegistrationFailure("service_worker_activation_failed");
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

export async function getOrCreatePushSubscription(
  pushManager: Pick<PushManager, "getSubscription" | "subscribe">,
  applicationServerKey: ArrayBuffer,
): Promise<PushSubscription> {
  const existing = await pushManager.getSubscription();
  if (existing) return existing;
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

export function getPushSubscriptionFailureCode(error: unknown): PushRegistrationFailureCode {
  if (typeof error === "object" && error !== null) {
    const details = error as { name?: unknown; message?: unknown };
    if (
      details.name === "AbortError"
      || (typeof details.message === "string" && /push service/i.test(details.message))
    ) {
      return "push_service_unavailable";
    }
  }
  return "push_subscription_failed";
}

export function getPushApiFailureCode(
  status: number,
  apiError: string | null,
  operation: "status" | "registration" = "registration",
): PushRegistrationFailureCode {
  if (status === 401 || apiError === "unauthorized") return "authentication_required";
  if (apiError === "invalid_subscription" || apiError === "invalid_endpoint") {
    return "push_subscription_failed";
  }
  if (operation === "status") return "subscription_status_unavailable";
  return "subscription_persistence_failed";
}
