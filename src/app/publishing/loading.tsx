import { LoadingState, Skeleton } from "@/components/ui";

export default function Loading() {
  return <main className="publishing-loading" aria-label="Loading publishing calendar" aria-busy="true">
    <LoadingState label="Loading publishing calendar…" />
    <div className="publishing-loading-heading"><Skeleton /><Skeleton /></div>
    <div className="publishing-loading-kpis">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} />)}</div>
    <div className="publishing-loading-toolbar"><Skeleton /><Skeleton /></div>
    <div className="publishing-loading-calendar"><Skeleton /><Skeleton /><Skeleton /><Skeleton /><Skeleton /><Skeleton /><Skeleton /></div>
    <p className="visually-hidden">Loading publishing schedule…</p>
  </main>;
}
