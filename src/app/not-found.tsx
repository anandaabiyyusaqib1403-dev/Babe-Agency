import Image from "next/image";
import Link from "next/link";

export default function NotFound() {
  return <main className="feedback-page">
    <section aria-labelledby="not-found-title">
      <Image src="/images/babe-agency-monogram.png" alt="BABE AGENCY" width={48} height={48} />
      <p className="feedback-code">404</p>
      <h1 id="not-found-title">Halaman tidak ditemukan</h1>
      <p>Alamat ini tidak tersedia. Kembali ke ruang kerja untuk melanjutkan pekerjaan Anda.</p>
      <div className="feedback-actions">
        <Link className="ui-button ui-button-primary" href="/dashboard">Kembali ke Dashboard</Link>
        <Link className="ui-button ui-button-quiet" href="/login">Halaman masuk</Link>
      </div>
    </section>
  </main>;
}
