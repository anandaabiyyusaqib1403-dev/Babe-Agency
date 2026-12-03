import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ChartNoAxesColumnIncreasing,
  FolderKanban,
  Headphones,
  LockKeyhole,
  Sparkles,
  Users,
} from "lucide-react";
import { LoginForm } from "@/components/login-form";
import "@/styles/login.css";

export const metadata: Metadata = { title: "Masuk" };

const features = [
  {
    icon: FolderKanban,
    title: "Kelola proyek",
    description: "Atur seluruh pekerjaan agency.",
  },
  {
    icon: Users,
    title: "Kolaborasi tim",
    description: "Satukan proses kerja tim.",
  },
  {
    icon: ChartNoAxesColumnIncreasing,
    title: "Pantau kinerja",
    description: "Monitor hasil dan performa.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  return <main className="babe-login">
    <section className="babe-login-visual" aria-labelledby="login-story-title">
      <div className="login-visual-background" aria-hidden="true" />
      <header className="login-brand">
        <Link href="/" aria-label="BABE Agency">
          <Image
            src="/images/babe-agency-primary.png"
            alt="BABE AGENCY"
            width={1280}
            height={720}
            sizes="132px"
            priority
          />
        </Link>
      </header>

      <div className="login-visual-content">
        <p className="login-eyebrow"><Sparkles size={14} aria-hidden="true" />CREATIVE AGENCY WORKSPACE</p>
        <h2 id="login-story-title">Ide besar.<br />Karya luar biasa.<br /><span>Satu ruang kerja.</span></h2>
        <p className="login-visual-description">
          Kelola proyek kreatif, client, kolaborasi tim, dan performa agency dalam satu ekosistem kerja BABE STUDIO.
        </p>

        <div className="login-feature-list">
          {features.map(({ icon: Icon, title, description }, index) => (
            <div className="login-feature-card" key={title} style={{ animationDelay: `${index * 100}ms` }}>
              <span className="login-feature-icon"><Icon size={18} aria-hidden="true" /></span>
              <span className="login-feature-copy">
                <strong>{title}</strong>
                <span>{description}</span>
              </span>
            </div>
          ))}
        </div>

        <div className="login-workspace-illustration" aria-hidden="true">
          <div className="login-illustration-window">
            <div className="login-illustration-toolbar">
              <span className="login-illustration-mark">B</span>
              <span>STUDIO WORKSPACE</span>
              <span className="login-illustration-avatar">BA</span>
            </div>
            <div className="login-illustration-body">
              <div className="login-illustration-sidebar">
                <span className="is-active" />
                <span />
                <span />
                <span />
              </div>
              <div className="login-illustration-content">
                <div className="login-illustration-heading">
                  <div><span>YOUR WORKSPACE</span><strong>Creative flow</strong></div>
                  <span className="login-illustration-date">THIS WEEK</span>
                </div>
                <div className="login-illustration-cards">
                  <div className="login-illustration-card login-project-card">
                    <span className="login-illustration-card-label">ACTIVE PROJECT</span>
                    <strong>Brand campaign</strong>
                    <span className="login-illustration-progress"><i /></span>
                    <span className="login-illustration-card-meta">Production <b>72%</b></span>
                  </div>
                  <div className="login-illustration-card login-review-card">
                    <span className="login-illustration-card-label">TEAM REVIEW</span>
                    <div className="login-illustration-review"><i /><i /><i /></div>
                    <strong>Ready for approval</strong>
                    <span className="login-illustration-review-status"><i /> 3 items in review</span>
                  </div>
                </div>
                <div className="login-illustration-timeline">
                  <span /><i /><span /><i /><span />
                </div>
              </div>
            </div>
          </div>
          <span className="login-floating-tag login-tag-one"><i />Creative workspace</span>
          <span className="login-floating-tag login-tag-two"><Sparkles size={13} />Work smarter</span>
        </div>
      </div>

      <footer className="login-visual-footer">
        <span>© {new Date().getFullYear()} BABE AGENCY</span>
        <span>Creative work, connected.</span>
      </footer>
    </section>

    <section className="babe-login-form-panel" aria-labelledby="login-title">
      <div className="login-card">
        <div className="login-card-heading">
          <span className="login-welcome">WELCOME BACK</span>
          <h1 id="login-title">Masuk ke ruang kerja.</h1>
          <p>Lanjutkan pekerjaan kreatif tim BABE AGENCY.</p>
        </div>
        {reason === "session-expired" && <p className="setup-notice" role="status">Sesi Anda berakhir atau tidak dapat diverifikasi. Masuk kembali untuk melanjutkan.</p>}
        <LoginForm />

        <div className="login-divider"><span /><p>SECURE WORKSPACE ACCESS</p><span /></div>
        <p className="login-security-note"><LockKeyhole size={15} aria-hidden="true" />Akses terlindungi untuk anggota BABE AGENCY.</p>
        <div className="login-admin-contact">
          <span className="login-support-mark"><Headphones size={18} aria-hidden="true" /></span>
          <span><strong>Belum memiliki akses?</strong><small>Hubungi administrator BABE untuk mendapatkan akun ruang kerja.</small></span>
        </div>
      </div>

      <footer className="login-form-footer">BABE STUDIO <span>·</span> INTERNAL WORKSPACE</footer>
    </section>
  </main>;
}
