import { LoadingState } from "@/components/ui";

export default function DashboardLoading() {
  return <div className="dashboard-page dashboard-v2 dashboard-loading" aria-label="Memuat dashboard" aria-busy="true">
    <LoadingState label="Memuat ringkasan workspace…" />
    <div className="dashboard-kpis dashboard-v2-kpis" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <div className="dashboard-kpi dashboard-loading-block" key={index} />)}</div>
    <div className="dashboard-primary-grid dashboard-v2-grid" aria-hidden="true"><div className="dashboard-panel dashboard-loading-block" /><div className="dashboard-panel dashboard-loading-block" /></div>
  </div>;
}
