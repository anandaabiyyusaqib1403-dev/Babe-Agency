import Link from "next/link";
import "./finance-empty-state.css";

export function FinanceEmptyState() {
  return (
    <section className="finance-empty" aria-labelledby="finance-empty-title">
      <div className="finance-empty-content">
        <div className="finance-empty-visual" aria-hidden="true">
          <div className="finance-empty-icon">
            <svg viewBox="0 0 32 32" fill="none">
              <rect x="3.5" y="7" width="25" height="19" rx="3" stroke="currentColor" strokeWidth="1.5"/>
              <path d="M3.5 12h25M9 19h5M22 17v5M19.5 19.5h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </div>
          <span className="finance-empty-chart">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M4 19V12M10 19V5M16 19v-4M22 19H2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
            </svg>
          </span>
        </div>
        <div className="finance-empty-copy">
          <span className="finance-empty-label">STUDIO FINANCE</span>
          <h2 id="finance-empty-title">Belum ada akun keuangan</h2>
          <p>Mulai kelola arus kas BABE AGENCY dengan menambahkan akun keuangan pertama. Catat saldo awal agar pergerakan dana studio dapat dipantau dengan lebih terstruktur.</p>
          <Link href="/finance/accounts" className="finance-empty-action">
            <span aria-hidden="true">+</span>
            Tambah akun keuangan
            <span className="finance-empty-arrow" aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
      <div className="finance-empty-footer">
        <span><i aria-hidden="true" /> FINANCIAL WORKSPACE</span>
        <span>Mulai dari satu akun</span>
      </div>
    </section>
  );
}