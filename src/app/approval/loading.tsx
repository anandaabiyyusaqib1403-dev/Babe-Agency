import { LoadingState } from "@/components/ui";
export default function Loading() {
  return <main className="workspace-page" aria-busy="true">
    <LoadingState label="Loading reviews…" />
  </main>;
}
