import { LoadingState } from "@/components/ui";

export default function FinanceLoading() {
  return <main className="page-content finance-stack" aria-busy="true" aria-label="Memuat keuangan">
    <LoadingState label="Memuat keuangan…" />
    <div className="ui-skeleton" style={{ height: "2.5rem", width: "18rem" }} />
    <div className="finance-kpis">{Array.from({ length: 5 }, (_, index) =>
      <div className="finance-kpi" key={index}><div className="ui-skeleton" style={{ height: "1rem", width: "55%" }} /><div className="ui-skeleton" style={{ height: "1.8rem", width: "80%", marginTop: ".8rem" }} /></div>)}</div>
    <div className="finance-panel"><div className="ui-skeleton" style={{ height: "15rem", width: "100%" }} /></div>
    <span className="visually-hidden">Memuat data keuangan…</span>
  </main>;
}
