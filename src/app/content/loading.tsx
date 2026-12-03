import { LoadingState, Skeleton } from "@/components/ui";

export default function ContentPlannerLoading() {
  return <div className="workspace-page workflow-page planner-page calendar-loading" aria-label="Memuat kalender konten" aria-busy="true">
    <LoadingState label="Memuat kalender konten…" />
    <header><div><Skeleton /><Skeleton /><Skeleton /></div><Skeleton /></header>
    <div className="calendar-loading-filters"><Skeleton /><Skeleton /><Skeleton /><Skeleton /></div>
    <section className="calendar-loading-grid" aria-hidden="true">
      <div className="calendar-loading-header"><Skeleton />{Array.from({ length: 7 }, (_, index) => <Skeleton key={index} />)}</div>
      {Array.from({ length: 10 }, (_, index) => <div className="calendar-loading-row" key={index}>
        <Skeleton />{Array.from({ length: 7 }, (_, day) => <Skeleton key={day} />)}
      </div>)}
    </section>
    <section className="calendar-loading-mobile" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} />)}
    </section>
  </div>;
}
