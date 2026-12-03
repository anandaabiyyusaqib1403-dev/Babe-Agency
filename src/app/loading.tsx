import { LoadingState, Skeleton } from "@/components/ui";

export default function AppLoading() {
  return <main className="app-route-loading" aria-label="Memuat halaman" aria-busy="true">
    <div className="app-route-loading-content">
      <LoadingState label="Memuat halaman…" />
      <div className="app-route-loading-skeleton" aria-hidden="true">
        <Skeleton style={{ width: "38%", height: 14 }} />
        <Skeleton style={{ width: "62%", height: 34 }} />
        <div>
          <Skeleton style={{ height: 112 }} />
          <Skeleton style={{ height: 112 }} />
          <Skeleton style={{ height: 112 }} />
        </div>
        <Skeleton style={{ height: 280 }} />
      </div>
    </div>
  </main>;
}
