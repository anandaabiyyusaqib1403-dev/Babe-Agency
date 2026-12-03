"use client";
export default function PortfolioError({reset}:{reset:()=>void}){return <section className="workspace-panel"><h2>Portfolio gagal dimuat</h2><p role="alert">Periksa koneksi dan coba kembali. Perubahan yang tersimpan tetap tersedia.</p><button className="ui-button" onClick={reset}>Coba lagi</button></section>;}
