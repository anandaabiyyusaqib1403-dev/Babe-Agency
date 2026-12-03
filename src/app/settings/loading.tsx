import { LoadingState, Skeleton } from "@/components/ui";

export default function SettingsLoading() {
  return <div className="workspace-page" aria-busy="true" aria-label="Memuat pengaturan">
    <LoadingState label="Memuat pengaturan workspace…" />
    <div className="workspace-panel" aria-hidden="true">
      <Skeleton style={{ width: "28%", height: 24 }} />
      <div style={{ display: "grid", gap: "1rem", marginTop: "1.25rem" }}>
        {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} style={{ height: 44 }} />)}
      </div>
    </div>
  </div>;
}
