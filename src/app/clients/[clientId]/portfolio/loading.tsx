import { LoadingState } from "@/components/ui";
export default function LoadingPortfolio() {
  return <div className="workspace-panel" aria-busy="true">
    <LoadingState label="Memuat portfolio…" />
    <p>Menyiapkan profil client dan karya kreatif.</p>
  </div>;
}
