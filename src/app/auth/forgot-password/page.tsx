import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ForgotPasswordForm } from "@/components/password-reset-forms";

export const metadata: Metadata = { title: "Lupa password" };

export default function ForgotPasswordPage() {
  return <main className="login-page">
    <section className="login-card" aria-labelledby="recovery-title">
      <Link className="login-brand" href="/">
        <Image className="login-brand-logo" src="/images/babe-agency-primary.png" alt="BABE AGENCY" width={1280} height={720} sizes="220px" priority />
      </Link>
      <h1 id="recovery-title">Atur ulang password</h1>
      <p>Masukkan email akun kerjamu. Kalau terdaftar, kami akan mengirim tautan untuk membuat password baru.</p>
      <ForgotPasswordForm />
    </section>
  </main>;
}
