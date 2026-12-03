import { LoadingState, Skeleton } from "@/components/ui";
import "./workspace.css";
export default function LoadingClientWorkspace() {
  return <div className="client-workspace" role="region" aria-busy="true" aria-label="Loading client workspace" style={{ padding: 24 }}><LoadingState label="Loading client workspace…" /><Skeleton style={{ height: 130 }} /><div className="client-workspace-metrics">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} style={{ height: 115 }} />)}</div><div className="client-workspace-overview"><Skeleton style={{ height: 280 }} /><Skeleton style={{ height: 280 }} /></div></div>;
}
