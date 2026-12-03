import { LeaderOverviewSkeleton } from "@/components/leader-hub-workspace";
import "./leader.css";
import "./leader-overview.css";

export default function LeaderLoading() {
  return <div className="leader-hub-page" data-page="/leader"><LeaderOverviewSkeleton /></div>;
}
