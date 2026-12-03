import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import "./leader.css";

export default async function LeaderForbidden() {
  const context = await getActiveWorkspaceContext();
  if (!context) return <SetupNotice />;

  return <WorkspaceShell
    title="Akses tidak diizinkan"
    section="Leader Hub"
    description="Leader Hub hanya tersedia bagi anggota dengan peran Leader atau Super Admin yang telah ditetapkan."
    memberName={context.member.full_name}
    memberEmail={context.user.email}
  >
    <section className="leader-hub-access-denied" role="alert">
      <strong>Akses tidak diizinkan</strong>
      <p>Hubungi administrator workspace jika Anda memerlukan akses Leader Hub.</p>
    </section>
  </WorkspaceShell>;
}
