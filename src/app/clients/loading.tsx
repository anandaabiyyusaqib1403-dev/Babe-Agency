import { LoadingState } from "@/components/ui";
import './directory.css';
export default function ClientsLoading() {
  return <div className="client-directory-loading" role="region" aria-label="Loading client directory" aria-busy="true"><LoadingState label="Loading clients…" /><div className="client-loading-header"/><div className="client-loading-metrics" aria-hidden="true"><span/><span/><span/><span/></div><div className="client-loading-content" aria-hidden="true"/></div>;
}
