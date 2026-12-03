"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";
import { activateInvitedMemberAction } from "@/app/actions/settings-actions";
import { InvitationActivation } from "@/components/settings-forms";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const configured = isSupabaseConfigured();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: requestError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?flow=recovery`,
      });
      if (requestError) throw requestError;
      setMessage("Kalau email ini terdaftar, tautan reset akan segera dikirim.");
    } catch {
      setError("Tautan reset belum bisa dikirim. Coba lagi, atau hubungi admin workspace.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="login-form" onSubmit={submit}>
    <label htmlFor="recovery-email">Email kerja</label>
    <input id="recovery-email" type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="nama@babeagency.com" />
    {!configured && <div className="setup-notice" role="status">Pemulihan password belum aktif. Tambahkan Supabase URL dan anon key ke <code>.env.local</code>.</div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    {message && <div className="setup-notice" role="status">{message}</div>}
    <button className="button button-primary login-submit" type="submit" disabled={busy || !configured} aria-busy={busy || undefined}>
      {busy ? "Mengirim tautan…" : "Kirim tautan reset"}
    </button>
    <div className="login-recovery-link"><Link href="/login">Kembali ke halaman masuk</Link></div>
  </form>;
}

export function UpdatePasswordForm({ flow = "recovery" }: { flow?: "invite" | "recovery" }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activationPending, setActivationPending] = useState(false);
  const configured = isSupabaseConfigured();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setError(null);
    if (password.length < 8) {
      setError("Password harus terdiri dari minimal 8 karakter.");
      return;
    }
    if (password !== confirmation) {
      setError("Kedua password belum sama.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirmation("");
      if (flow === "invite") {
        const activation = await activateInvitedMemberAction();
        if (activation.status !== "success") {
          setActivationPending(true);
          setError(activation.message);
        } else {
          setMessage(activation.message);
        }
      } else {
        setMessage("Password berhasil diperbarui. Silakan masuk kembali.");
      }
    } catch {
      setError("Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru untuk melanjutkan.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="login-form" onSubmit={submit}>
    <label htmlFor="new-password">{flow === "invite" ? "Buat password" : "Password baru"}</label>
    <input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={event => setPassword(event.target.value)} />
    <label htmlFor="confirm-password">Ulangi password</label>
    <input id="confirm-password" type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
    {error && <div className="form-error" role="alert">{error}</div>}
    {message && <div className="setup-notice" role="status">{message} {flow !== "invite" && <Link href="/login">Masuk</Link>}</div>}
    {activationPending && <InvitationActivation onComplete={() => { setActivationPending(false); setError(""); setMessage("Akun aktif. Kamu dapat mulai menggunakan workspace."); }} />}
    {!message && !activationPending && <button className="button button-primary login-submit" type="submit" disabled={busy || !configured} aria-busy={busy || undefined}>{busy ? "Menyimpan password…" : flow === "invite" ? "Aktifkan akun" : "Simpan password baru"}</button>}
  </form>;
}
