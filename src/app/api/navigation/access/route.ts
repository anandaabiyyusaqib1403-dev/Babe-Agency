import { getUserFinancePermissions } from "@/lib/finance";
import { getLeaderHubAccess } from "@/lib/leader-hub";

const responseHeaders = { "Cache-Control": "private, no-store" };

export async function GET() {
  const leaderAccess = await getLeaderHubAccess();
  if (!leaderAccess.context) {
    const status = leaderAccess.status === "unauthenticated"
      ? 401
      : leaderAccess.status === "member_not_found" || leaderAccess.status === "member_inactive"
        ? 403
        : 503;
    return Response.json({ message: "Workspace access could not be verified." }, {
      status,
      headers: responseHeaders,
    });
  }

  const { context } = leaderAccess;
  const financeAccess = await getUserFinancePermissions(context.supabase, context.user.id);
  const role = financeAccess.role;
  if (role !== "owner" && role !== "admin" && role !== "member") {
    console.error("[navigation] membership role could not be verified");
    return Response.json({ message: "Workspace access could not be verified." }, {
      status: 503,
      headers: responseHeaders,
    });
  }
  return Response.json({
    userId: context.user.id,
    role,
    financeAvailable: financeAccess.status === "success",
    permissions: financeAccess.status === "success" ? financeAccess.permissions : [],
    leaderHub: leaderAccess.status === "authorized",
    features: {},
  }, { headers: responseHeaders });
}
