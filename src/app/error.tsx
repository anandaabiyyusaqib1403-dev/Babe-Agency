"use client";

import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="access-page"><div className="access-mark">b.</div><h1>Halaman tidak dapat dimuat</h1><p>Workspace gagal memuat halaman ini. Coba lagi atau kembali ke Dashboard.</p><button className="button button-primary" onClick={reset}>Coba lagi</button><Link className="button" href="/dashboard">Kembali ke Dashboard</Link></main>;
}
