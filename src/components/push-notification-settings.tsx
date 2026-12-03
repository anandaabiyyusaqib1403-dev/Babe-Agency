"use client";

import { useEffect, useState } from "react";

type PermissionState = NotificationPermission | "unsupported" | "checking";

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

  async function refresh() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setPermission("unsupported"); return; }
    try {
      setPermission(Notification.permission);
      const registration = await navigator.serviceWorker.getRegistration("/");
      setThisDeviceEnabled(Boolean(await registration?.pushManager.getSubscription()));
      const response = await fetch("/api/push/subscriptions", { cache: "no-store" });
      if (!response.ok) throw new Error("subscription_status_unavailable");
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

  function decodeKey(value: string) {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), char => char.charCodeAt(0));
  }

  async function enable() {
    setBusy(true); setMessage("");
    try {
      if (!publicKey) throw new Error("Push belum dikonfigurasi oleh administrator.");
      const result = await Notification.requestPermission(); setPermission(result);
      if (result !== "granted") { setMessage(result === "denied" ? "Izin diblokir browser. Ubah izin notifikasi untuk situs ini melalui pengaturan browser." : "Izin notifikasi belum diberikan."); return; }
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
      const response = await fetch("/api/push/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(subscription.toJSON()) });
      if (!response.ok) throw new Error("Perangkat ini belum dapat didaftarkan untuk notifikasi push.");
      const statusLoaded = await refresh();
      setMessage(statusLoaded
        ? "Notifikasi push aktif di perangkat ini."
        : "Perangkat tersimpan, tetapi status pendaftaran belum dapat dimuat.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Notifikasi push tidak dapat diaktifkan."); }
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
