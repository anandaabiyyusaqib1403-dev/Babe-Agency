import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { UpdatePasswordForm } from "@/components/password-reset-forms";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Buat password" };

export default async function UpdatePasswordPage({ searchParams }: { searchParams: Promise<{ flow?: string; link?: string }> }) {
  const params = await searchParams;
  const flow = params.flow === "invite" ? "invite" : "recovery";
  let hasVerifiedSession = false;
  if (!params.link && isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    hasVerifiedSession = Boolean(user);
  }
  const invalidLink = params.link === "invalid" || !hasVerifiedSession;
  return <main className="login-page">
    <section className="login-card" aria-labelledby="update-password-title">
      <Link className="login-brand" href="/">
        <Image className="login-brand-logo" src="/images/babe-agency-primary.png" alt="BABE AGENCY" width={1280} height={720} sizes="220px" priority />
      </Link>
      <h1 id="update-password-title">{flow === "invite" ? "Buat password" : "Pilih password baru"}</h1>
      <p>{flow === "invite" ? "Buat password untuk mengaktifkan akun BABE AGENCY-mu." : "Gunakan minimal 8 karakter. Buka tautan reset yang masih berlaku untuk melanjutkan."}</p>
      {invalidLink ? <div className="form-error" role="alert">{flow === "invite" ? "Tautan undangan tidak valid atau sudah kedaluwarsa. Minta admin workspace mengirim ulang." : "Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru untuk melanjutkan."}</div> : <UpdatePasswordForm flow={flow} />}
      {invalidLink && flow === "recovery" && <Link className="ui-button ui-button-primary" href="/auth/forgot-password">Minta tautan reset baru</Link>}
      {invalidLink && flow === "invite" && <Link className="login-back-link" href="/login">Kembali ke halaman masuk</Link>}
    </section>
  </main>;
}
