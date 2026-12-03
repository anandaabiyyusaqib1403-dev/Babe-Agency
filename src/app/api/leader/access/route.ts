import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { setLeaderHubAccess } from "@/lib/leader-hub-service";

export async function GET() {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  if (result.access.role !== "super_admin") return NextResponse.json({ error: "super_admin_required" }, { status: 403 });
  const accessList = await result.access.context.supabase.rpc("get_leader_hub_access_list");
  if (accessList.error) return leaderHubRpcError("leader access list", accessList.error);
  return NextResponse.json({ data: accessList.data });
}

export async function POST(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  if (result.access.role !== "super_admin") return NextResponse.json({ error: "super_admin_required" }, { status: 403 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body) || !isUuid(body.memberId)
    || (body.accessRole !== "leader" && body.accessRole !== "super_admin")
    || (body.accessScope !== "team" && body.accessScope !== "agency")
    || (body.accessRole === "super_admin" && body.accessScope !== "team")) {
    return NextResponse.json({ error: "invalid_leader_hub_access" }, { status: 400 });
  }
  const changed = await setLeaderHubAccess(result.access.context.supabase, {
    memberId: body.memberId,
    accessRole: body.accessRole,
    accessScope: body.accessScope,
  });
  if (changed.error) return leaderHubRpcError("leader access update", changed.error);
  return NextResponse.json({ data: { memberId: body.memberId, accessRole: body.accessRole, accessScope: body.accessScope } });
}
