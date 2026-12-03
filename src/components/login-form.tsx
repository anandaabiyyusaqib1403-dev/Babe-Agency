"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/env";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const configured = isSupabaseConfigured();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const supabase = createClient();
      const { data: session, error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;
      let destination = "/workspace";
      if (session.user) {
        const { data: preferences, error: preferenceError } = await supabase
          .from("user_preferences")
          .select("default_landing_page")
          .eq("member_id", session.user.id)
          .maybeSingle();
        if (preferenceError) console.error("[settings] could not load landing page preference", preferenceError);
        const allowedDestinations = ["/dashboard", "/tasks"];
        if (preferences && allowedDestinations.includes(preferences.default_landing_page)) {
          destination = preferences.default_landing_page;
        }
      }
      router.push(destination);
    } catch {
      setError("Email atau password belum cocok. Coba periksa lagi, lalu masuk kembali.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="login-form" onSubmit={submit}>
    <div className="login-field">
      <label htmlFor="email">Email kerja</label>
      <div className="login-input-wrap">
        <Mail size={17} aria-hidden="true" />
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          required
          value={email}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "login-error" : undefined}
          onChange={event => { setEmail(event.target.value); if (error) setError(null); }}
          placeholder="nama@babeagency.com"
        />
      </div>
    </div>
    <div className="login-field">
      <label htmlFor="password">Password</label>
      <div className="login-input-wrap login-password-field">
        <LockKeyhole size={17} aria-hidden="true" />
        <input
          id="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          required
          value={password}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "login-error" : undefined}
          onChange={event => { setPassword(event.target.value); if (error) setError(null); }}
          placeholder="Masukkan password"
        />
        <button
          className="login-password-toggle"
          type="button"
          aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
          aria-pressed={showPassword}
          aria-controls="password"
          onClick={() => setShowPassword(visible => !visible)}
        >
          {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
        </button>
      </div>
    </div>
    <div className="login-forgot"><Link href="/auth/forgot-password">Lupa password?</Link></div>
    {!configured && <div className="setup-notice login-environment-notice" role="status">
      <strong>Koneksi belum tersedia</strong>
      <span>Konfigurasi Supabase untuk environment ini belum lengkap. Hubungi administrator.</span>
    </div>}
    {error && <div id="login-error" className="login-feedback login-error" role="alert" aria-live="assertive">{error}</div>}
    <button className="login-submit" type="submit" disabled={busy || !configured} aria-busy={busy}>
      <span>
        {busy ? "Memverifikasi..." : "Masuk ke Studio"}
      </span>
      {busy && <span className="login-submit-spinner" aria-hidden="true" />}
      {!busy && <ArrowRight size={18} aria-hidden="true" />}
    </button>
  </form>;
}
