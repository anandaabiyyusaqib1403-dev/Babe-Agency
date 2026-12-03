export function SetupNotice() {
  return <main className="access-page">
    <div className="access-mark">b.</div>
    <p className="login-eyebrow">WORKSPACE SETUP</p>
    <h1>Workspace belum tersambung</h1>
    <p role="status">BABE AGENCY belum dapat memuat workspace karena koneksi Supabase belum dikonfigurasi.</p>
    <div className="setup-notice">
      <p>Untuk development lokal, konfigurasi URL project dan anon key Supabase dari environment yang disetujui di <code>.env.local</code>. Jangan gunakan kredensial Production atau Staging untuk pemeriksaan ini.</p>
      <p>Pemilik project perlu memastikan schema yang diperlukan dan membership aktif sudah tersedia. Setelah konfigurasi lokal disiapkan, mulai ulang server lalu masuk dengan akun anggota aktif.</p>
    </div>
  </main>;
}
