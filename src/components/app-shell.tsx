import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";

export function AppShell() {
  return <WorkspaceShell title="Ruang kerja" section="Studio / Ringkasan" memberName="Tim agency">
        <EmptyState title="Ruang kerja siap dibuka">
          Masuk dengan akun BABE AGENCY yang aktif untuk melihat pekerjaan dan data tim.
        </EmptyState>
        <Link className="ui-button ui-button-primary" href="/login" prefetch={false}>Masuk</Link>
  </WorkspaceShell>;
}
