import { LoadingState, Skeleton } from "@/components/ui";

export default function TasksLoading() {
  return <div className="workspace-page" aria-busy="true" aria-label="Memuat tugas">
    <LoadingState label="Memuat daftar tugas…" />
    <div className="workspace-panel" aria-hidden="true">
      <Skeleton style={{ width: "35%", height: 28 }} />
      <div style={{ display: "grid", gap: "0.75rem", marginTop: "1rem" }}>
        {Array.from({ length: 7 }, (_, index) => <Skeleton key={index} style={{ height: 56 }} />)}
      </div>
    </div>
  </div>;
}
