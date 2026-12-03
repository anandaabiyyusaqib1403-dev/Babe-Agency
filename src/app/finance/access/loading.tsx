import { LoadingState } from "@/components/ui";

export default function FinanceAccessLoading() {
  return <main className="page-content finance-access finance-stack" aria-busy="true" aria-label="Memuat pengelolaan akses keuangan">
    <LoadingState label="Memuat pengelolaan akses keuangan…" />
    <div className="ui-skeleton" style={{ height: "1rem", width: "12rem" }} />
    <div className="ui-skeleton" style={{ height: "2.5rem", width: "18rem" }} />
    <div className="finance-access-overview">
      {Array.from({ length: 3 }, (_, index) => <div className="finance-access-metric" key={index}>
        <div className="ui-skeleton" style={{ height: "1rem", width: "45%" }} />
        <div className="ui-skeleton" style={{ height: "1.7rem", width: "30%", marginTop: ".8rem" }} />
      </div>)}
    </div>
    <div className="finance-access-grant">
      <div className="ui-skeleton" style={{ height: "1.5rem", width: "14rem" }} />
      <div className="ui-skeleton" style={{ height: "12rem", width: "100%", marginTop: "1rem" }} />
    </div>
    <div className="finance-access-history">
      {Array.from({ length: 5 }, (_, index) => <div className="ui-skeleton" key={index} style={{ height: "2.7rem", width: "100%", marginTop: ".55rem" }} />)}
    </div>
    <span className="visually-hidden">Memuat riwayat akses keuangan…</span>
  </main>;
}
