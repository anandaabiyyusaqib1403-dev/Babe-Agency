import { LoadingState, Skeleton } from "@/components/ui";
import "./performance.css";

export default function LoadingPerformanceWorkspace() {
  return <main className="workspace-section performance-workspace" aria-label="Loading content performance" aria-busy="true">
    <LoadingState label="Loading content performance…" />
    <span className="visually-hidden">Loading performance metrics, trends and records…</span>
    <div className="performance-kpis" aria-hidden="true">{Array.from({ length: 7 }, (_, index) => <Skeleton key={index} style={{ height: 132 }} />)}</div>
    <section className="performance-trends-grid" aria-hidden="true">{Array.from({ length: 3 }, (_, index) => <Skeleton key={index} style={{ height: 245 }} />)}</section>
    <Skeleton style={{ height: 360 }} />
  </main>;
}
