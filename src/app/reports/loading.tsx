import { LoadingState, Skeleton } from "@/components/ui";

export default function ReportsLoading() {
  return <div className="workspace-page" aria-busy="true" aria-label="Memuat laporan">
    <LoadingState label="Memuat laporan…" />
    <div className="workspace-panel" aria-hidden="true">
      <Skeleton style={{ width: "32%", height: 28 }} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0.75rem", marginTop: "1rem" }}>
        {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} style={{ height: 100 }} />)}
      </div>
    </div>
  </div>;
}
