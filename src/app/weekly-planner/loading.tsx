import { LoadingState, Skeleton } from "@/components/ui";

export default function LoadingWeeklyPlanner() {
  return <main className="weekly-planner" aria-label="Memuat weekly planner" aria-busy="true">
    <LoadingState label="Memuat rencana mingguan…" />
    <div className="weekly-planner-loading-skeleton" aria-hidden="true">
      <Skeleton style={{ height: 128 }} />
      <div>
        <Skeleton style={{ height: 112 }} />
        <Skeleton style={{ height: 112 }} />
        <Skeleton style={{ height: 112 }} />
      </div>
      <Skeleton style={{ height: 300 }} />
    </div>
  </main>;
}
