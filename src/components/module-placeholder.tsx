import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

export async function ModulePlaceholder({
  title,
  section,
  description,
  finance = false,
}: {
  title: string;
  section: string;
  description: string;
  finance?: boolean;
}) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;

  return <WorkspaceShell title={title} section={section} description={description} memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <section className="module-placeholder" aria-labelledby="module-placeholder-title">
      <div className="module-placeholder-topline"><span className="module-placeholder-mark" aria-hidden="true">{finance ? "F" : "B"}</span><span>{finance ? "AKSES KEUANGAN" : "RUANG KERJA BABE"}</span></div>
      <h2 id="module-placeholder-title">{finance ? "Akses keuangan belum tersedia" : "Bagian ini belum siap dibuka"}</h2>
      <p>{finance
        ? "Akses keuangan belum diaktifkan untuk workspace ini. Data keuangan tidak dimuat atau ditampilkan di halaman ini."
        : description}</p>
      <p className="module-placeholder-note">Data contoh tidak ditampilkan.</p>
      <Link className="module-placeholder-link" href={finance ? "/dashboard" : "/content"}>{finance ? "Kembali ke ringkasan" : "Buka kalender konten"}</Link>
    </section>
  </WorkspaceShell>;
}
