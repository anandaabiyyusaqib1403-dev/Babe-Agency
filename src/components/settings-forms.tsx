"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { activateInvitedMemberAction, type SettingsActionResult } from "@/app/actions/settings-actions";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";
import { useLocale } from "@/components/locale-provider";

type SettingsAction = (
  previous: SettingsActionResult,
  form: FormData,
) => Promise<SettingsActionResult>;

const initialState: SettingsActionResult = { status: "idle", message: "" };

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  const { t } = useLocale();
  return <button className="ui-button ui-button-primary" type="submit" disabled={pending} aria-busy={pending}>
    {pending ? t("Menyimpan...") : t(label)}
  </button>;
}

export function SettingsForm({
  action,
  children,
  submitLabel = "Simpan perubahan",
  themeStorageKey,
  confirmSubmit,
}: {
  action: SettingsAction;
  children: React.ReactNode;
  submitLabel?: string;
  themeStorageKey?: string;
  confirmSubmit?: string;
}) {
  const [state, formAction] = useActionState(action, initialState);
  const { t } = useLocale();
  const formRef = useRef<HTMLFormElement>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (state.status !== "success") return;
    setDirty(false);
    if (!themeStorageKey) return;
    try {
      const language = formRef.current?.elements.namedItem("language");
      if (language instanceof HTMLSelectElement && (language.value === "id" || language.value === "en")) {
        window.localStorage.setItem(`babe-language:${themeStorageKey.slice("babe-theme:".length)}`, language.value);
        window.dispatchEvent(new Event("babe-language-change"));
      }
    } catch (error) {
      console.error("[settings] could not save display preferences to this browser", error);
    }
  }, [state, themeStorageKey]);

  useEffect(() => {
    if (!dirty) return;
    function guardNavigation(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") return;
      const destination = new URL(link.href, window.location.href);
      const current = new URL(window.location.href);
      if (destination.origin === current.origin && destination.pathname === current.pathname &&
        destination.search === current.search && destination.hash === current.hash) return;
      if (!window.confirm(t("Perubahan belum disimpan. Tinggalkan halaman ini?"))) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    function warnBeforeLeave(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    function guardOtherFormSubmit(event: SubmitEvent) {
      if (!(event.target instanceof HTMLFormElement) || formRef.current?.contains(event.target)) return;
      if (!window.confirm(t("Perubahan belum disimpan. Kirim formulir ini dan tinggalkan perubahan?"))) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }
    document.addEventListener("click", guardNavigation, true);
    document.addEventListener("submit", guardOtherFormSubmit, true);
    window.addEventListener("beforeunload", warnBeforeLeave);
    return () => {
      document.removeEventListener("click", guardNavigation, true);
      document.removeEventListener("submit", guardOtherFormSubmit, true);
      window.removeEventListener("beforeunload", warnBeforeLeave);
    };
  }, [dirty, t]);

  return <form
    ref={formRef}
    action={formAction}
    className="settings-panel settings-form"
    onSubmit={event => { if (confirmSubmit && !window.confirm(confirmSubmit)) event.preventDefault(); }}
    onChange={() => setDirty(true)}
    onReset={() => setDirty(false)}
  >
    {dirty && <p className="settings-unsaved" role="status">{t("Ada perubahan yang belum disimpan.")}</p>}
    {children}
    {state.message && !(dirty && state.status === "success") && <p className={`settings-notice ${state.status === "success" ? "settings-success" : "settings-error"}`} role={state.status === "success" ? "status" : "alert"}>{t(state.message)}</p>}
    <div className="settings-actions">
      {dirty && <button className="ui-button" type="reset">{t("Batalkan")}</button>}
      <SubmitButton label={submitLabel} />
    </div>
  </form>;
}

export function EmailChangeForm({ email }: { email: string }) {
  const { t } = useLocale();
  const [nextEmail, setNextEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const configured = isSupabaseConfigured();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setError("");
    setBusy(true);
    try {
      const { error: updateError } = await createClient().auth.updateUser({ email: nextEmail.trim() });
      if (updateError) throw updateError;
      setNextEmail("");
      setMessage(t("Tautan verifikasi dikirim ke alamat email baru. Perubahan berlaku setelah verifikasi."));
    } catch {
      setError(t("Permintaan perubahan email gagal. Periksa alamat email dan coba lagi."));
    } finally {
      setBusy(false);
    }
  }

  return <form className="settings-form settings-email-form" onSubmit={submit}>
    <label className="settings-field" htmlFor="settings-new-email">{t("Email baru")}</label>
    <div className="settings-email-row">
      <input id="settings-new-email" className="ui-input" type="email" autoComplete="email" required value={nextEmail} onChange={event => setNextEmail(event.target.value)} />
      <button className="ui-button" type="submit" disabled={busy || !configured || nextEmail.trim().toLowerCase() === email.toLowerCase()} aria-busy={busy || undefined}>{busy ? t("Mengirim...") : t("Kirim verifikasi")}</button>
    </div>
    {error && <p className="settings-notice settings-error" role="alert">{error}</p>}
    {message && <p className="settings-notice settings-success" role="status">{message}</p>}
    {!configured && <p className="settings-note">{t("Verifikasi email memerlukan koneksi Supabase yang aktif.")}</p>}
  </form>;
}

export function ThemePreference({ storageKey, initialTheme }: { storageKey: string; initialTheme: string }) {
  const { t } = useLocale();
  return <section className="settings-appearance" aria-labelledby="settings-appearance-heading">
    <div><h3 id="settings-appearance-heading">{t("Tampilan")}</h3><p>{t("BABE AGENCY menggunakan tema terang.")}</p></div>
    <div className="settings-theme-options" aria-label={t("Tema aplikasi")}>
      <div className="settings-theme-choice is-selected" aria-current="true">
        <span className="settings-theme-preview preview-light" aria-hidden="true"><i /><i /><i /></span>
        <span className="settings-theme-copy"><strong>{t("Light")}</strong><small>{t("Tampilan terang editorial.")}</small></span>
        <span className="settings-theme-indicator" aria-hidden="true">✓</span>
      </div>
    </div>
    <p className="settings-note" role="status">{t("Tema terang diterapkan untuk seluruh workspace.")}</p>
  </section>;
}

export function SignOutOtherSessionsButton() {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function signOutOthers() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: signOutError } = await createClient().auth.signOut({ scope: "others" });
      if (signOutError) throw signOutError;
      setMessage(t("Sesi lain telah dikeluarkan."));
    } catch {
      setError(t("Sesi lain tidak dapat dikeluarkan. Coba lagi."));
    } finally {
      setBusy(false);
    }
  }

  return <div className="settings-session-action">
    <button className="ui-button" type="button" onClick={signOutOthers} disabled={busy} aria-busy={busy || undefined}>{busy ? t("Mengeluarkan sesi...") : t("Keluar dari sesi lain")}</button>
    {message && <p className="settings-notice settings-success" role="status">{message}</p>}
    {error && <p className="settings-notice settings-error" role="alert">{error}</p>}
  </div>;
}

export function InvitationActivation({ onComplete }: { onComplete: () => void }) {
  const [state, setState] = useState<SettingsActionResult>(initialState);
  const [busy, setBusy] = useState(false);

  async function activate() {
    setBusy(true);
    const result = await activateInvitedMemberAction();
    setState(result);
    setBusy(false);
    if (result.status === "success") onComplete();
  }

  return <div>
    {state.message && <p className={`settings-notice ${state.status === "success" ? "settings-success" : "settings-error"}`} role={state.status === "success" ? "status" : "alert"}>{state.message}</p>}
    <button type="button" className="ui-button ui-button-primary" onClick={activate} disabled={busy} aria-busy={busy || undefined}>
      {busy ? "Mengaktifkan workspace..." : "Aktifkan workspace"}
    </button>
  </div>;
}
