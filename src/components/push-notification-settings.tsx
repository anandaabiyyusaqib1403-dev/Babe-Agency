"use client";

import { useEffect, useState } from "react";
import {
  awaitActivePushServiceWorker,
  decodeVapidPublicKey,
  getOrCreatePushSubscription,
  getPushApiFailureCode,
  getPushSubscriptionFailureCode,
  PushRegistrationFailure,
  requestPushPermission,
  type PushRegistrationFailureCode,
} from "@/lib/push-registration";

type PermissionState = NotificationPermission | "unsupported" | "checking";

function failureMessage(code: PushRegistrationFailureCode) {
  switch (code) {
    case "invalid_vapid_public_key":
      return "Kunci VAPID publik tidak valid. Hubungi administrator BABE AGENCY.";
    case "notification_permission_failed":
      return "Browser gagal memproses permintaan izin notifikasi. Periksa pengaturan browser lalu coba lagi.";
    case "service_worker_registration_failed":
      return "Service Worker gagal didaftarkan. Periksa koneksi lalu muat ulang halaman.";
    case "service_worker_activation_failed":
      return "Service Worker belum aktif pada cakupan situs ini. Muat ulang halaman lalu coba lagi.";
    case "push_service_unavailable":
      return "Push Service browser tidak tersedia atau menolak pendaftaran. Periksa koneksi browser dan coba lagi.";
    case "authentication_required":
      return "Sesi login berakhir. Masuk kembali sebelum mendaftarkan perangkat.";
    case "subscription_status_unavailable":
      return "Status pendaftaran perangkat tidak dapat dimuat dari server. Muat ulang halaman untuk memeriksa kembali.";
    case "subscription_persistence_failed":
      return "Subscription browser berhasil dibuat, tetapi server gagal menyelesaikan pendaftaran perangkat. Muat ulang untuk memeriksa statusnya.";
    case "push_subscription_failed":
      return "Browser gagal membuat subscription push. Periksa izin notifikasi lalu coba lagi.";
  }
}

async function responseErrorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : null;
  } catch {
    return null;
  }
}

export function PushNotificationSettings({ publicKey }: { publicKey: string }) {
  const [permission, setPermission] = useState<PermissionState>("checking");
  const [subscriptionCount, setSubscriptionCount] = useState(0);
  const [thisDeviceEnabled, setThisDeviceEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const configured = Boolean(publicKey.trim());

  const permissionLabel = permission === "checking"
    ? "Memeriksa izin..."
    : permission === "unsupported"
      ? "Browser tidak didukung"
      : permission === "granted"
        ? "Izin diberikan"
        : permission === "denied"
          ? "Izin diblokir"
          : "Belum diizinkan";

  async function refresh(): Promise<boolean> {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setPermission("unsupported"); return false; }
    try {
      setPermission(Notification.permission);
      const registration = await navigator.serviceWorker.getRegistration("/");
      setThisDeviceEnabled(Boolean(await registration?.pushManager.getSubscription()));
      const response = await fetch("/api/push/subscriptions", { cache: "no-store" });
      if (!response.ok) {
        setMessage(failureMessage(getPushApiFailureCode(response.status, await responseErrorCode(response), "status")));
        return false;
      }
      const result: unknown = await response.json();
      if (typeof result !== "object" || result === null || !("count" in result) || typeof result.count !== "number") {
        throw new Error("invalid_subscription_status");
      }
      setSubscriptionCount(result.count);
      return true;
    } catch {
      setMessage("Status pendaftaran notifikasi tidak dapat dimuat. Coba muat ulang halaman.");
      return false;
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function enable() {
    setBusy(true); setMessage("");
    try {
      if (!publicKey.trim()) throw new PushRegistrationFailure("invalid_vapid_public_key");
      const applicationServerKey = await decodeVapidPublicKey(publicKey.trim());
      const result = await requestPushPermission(() => Notification.requestPermission()); setPermission(result);
      if (result !== "granted") { setMessage(result === "denied" ? "Izin diblokir browser. Ubah izin notifikasi untuk situs ini melalui pengaturan browser." : "Izin notifikasi belum diberikan."); return; }
      let registration: ServiceWorkerRegistration;
      try {
        registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      } catch {
        throw new PushRegistrationFailure("service_worker_registration_failed");
      }
      const expectedScope = new URL("/", window.location.origin).href;
      if (registration.scope !== expectedScope) {
        throw new PushRegistrationFailure("service_worker_registration_failed");
      }
      const activeRegistration = await awaitActivePushServiceWorker(navigator.serviceWorker.ready, expectedScope);
      let subscription: PushSubscription;
      try {
        subscription = await getOrCreatePushSubscription(activeRegistration.pushManager, applicationServerKey);
      } catch (error) {
        throw new PushRegistrationFailure(getPushSubscriptionFailureCode(error));
      }
      const serializedSubscription = subscription.toJSON();
      if (!serializedSubscription.endpoint || !serializedSubscription.keys?.p256dh || !serializedSubscription.keys.auth) {
        throw new PushRegistrationFailure("push_subscription_failed");
      }
      let response: Response;
      try {
        response = await fetch("/api/push/subscriptions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(serializedSubscription),
        });
      } catch {
        throw new PushRegistrationFailure("subscription_persistence_failed");
      }
      if (!response.ok) {
        throw new PushRegistrationFailure(
          getPushApiFailureCode(response.status, await responseErrorCode(response)),
        );
      }
      const statusLoaded = await refresh();
      if (statusLoaded) setMessage("Notifikasi push aktif di perangkat ini.");
    } catch (error) {
      const code = error instanceof PushRegistrationFailure ? error.code : "push_subscription_failed";
      setMessage(failureMessage(code));
    }
    finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMessage("");
    try {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const response = await fetch("/api/push/subscriptions", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
        if (!response.ok) throw new Error("Pendaftaran perangkat ini belum dapat dihapus.");
        await subscription.unsubscribe();
      }
      await refresh(); setMessage("Notifikasi push dinonaktifkan di perangkat ini.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Notifikasi push tidak dapat dinonaktifkan."); }
    finally { setBusy(false); }
  }

  async function test() {
    if (!("Notification" in window) || Notification.permission !== "granted") { setMessage("Izinkan notifikasi browser terlebih dahulu."); return; }
    if (!subscriptionCount) { setMessage("Aktifkan push di perangkat ini terlebih dahulu."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/push/test", { method: "POST" });
      const result = await response.json();
      if (!response.ok || result.status === "failed") throw new Error(result.detail || result.error || "Push uji gagal.");
      if (result.status === "not_queued") { setMessage("Push uji tidak masuk antrean. Periksa kategori/prioritas dan migrasi database."); return; }
      setMessage(result.status === "delivered" ? "Layanan push menerima notifikasi untuk perangkat terdaftar; server tidak dapat memastikan apakah browser menampilkannya." : `Status push uji: ${result.status}. ${result.detail ?? "Worker belum melaporkan penerimaan dari layanan push."}`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Push uji gagal."); }
    finally { setBusy(false); }
  }

  return <section className="settings-push-controls" aria-labelledby="settings-push-heading">
    <div className="settings-push-heading">
      <div>
        <h3 id="settings-push-heading">Notifikasi browser</h3>
        <p>Aktifkan notifikasi untuk browser dan perangkat yang sedang digunakan.</p>
      </div>
      <div className="settings-push-status" aria-label="Status notifikasi">
        <span className={`settings-status ${permission === "granted" && thisDeviceEnabled ? "" : "settings-status-muted"}`}>{permissionLabel}</span>
        <span className="settings-status settings-status-muted">{subscriptionCount} perangkat terdaftar</span>
      </div>
    </div>
    <div className="settings-push-actions">
      {!thisDeviceEnabled && <button className="ui-button ui-button-primary" type="button" onClick={enable} disabled={busy || !configured || permission === "checking" || permission === "unsupported" || permission === "denied"} aria-busy={busy || undefined}>{busy ? "Memproses..." : "Aktifkan di perangkat ini"}</button>}
      {thisDeviceEnabled && <button className="ui-button" type="button" onClick={disable} disabled={busy} aria-busy={busy || undefined}>{busy ? "Menonaktifkan..." : "Nonaktifkan perangkat ini"}</button>}
      <button className="ui-button" type="button" onClick={test} disabled={busy || permission !== "granted" || !thisDeviceEnabled} aria-busy={busy || undefined}>{busy ? "Mengirim uji..." : "Kirim notifikasi uji"}</button>
    </div>
    {!configured && <p className="settings-note" role="status">Push belum dikonfigurasi oleh administrator. Pengaturan notifikasi browser belum dapat diaktifkan.</p>}
    {permission === "denied" && <p className="settings-note">Izin ditolak; buka izin situs di pengaturan browser untuk mengaktifkannya. Kami tidak akan meminta izin berulang kali.</p>}
    {permission === "unsupported" && <p className="settings-note">Browser ini tidak mendukung Web Push. Gunakan browser desktop yang mendukung Service Worker dan Push API.</p>}
    {!thisDeviceEnabled && permission === "granted" && configured && <p className="settings-note">Setelah diaktifkan, browser dapat menampilkan notifikasi meskipun halaman tidak sedang dibuka.</p>}
    {!thisDeviceEnabled && permission === "default" && configured && <p className="settings-note">Pilih Aktifkan di perangkat ini, lalu izinkan notifikasi saat diminta browser.</p>}
    {message && <p className="settings-note" role="status">{message}</p>}
  </section>;
}
