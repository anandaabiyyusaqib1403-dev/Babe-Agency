import { NextResponse } from "next/server";
import { getUserFinancePermissions, hasFinanceCapability } from "@/lib/finance";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

export const runtime = "nodejs";

export async function GET() {
  const context = await getActiveWorkspaceContext();
  if (!context) {
    return NextResponse.json({ error: "session_unavailable" }, { status: 401 });
  }

  const permissionResult = await getUserFinancePermissions(context.supabase, context.user.id);
  if (permissionResult.status === "error") {
    return NextResponse.json({ error: "finance_export_permission_check_failed" }, { status: 503 });
  }
  const canViewReports = hasFinanceCapability(permissionResult.permissions, ["finance.report.read", "finance.read"]);
  const canExportReports = hasFinanceCapability(permissionResult.permissions, "finance.report.export");
  if (!canExportReports || !canViewReports) {
    return NextResponse.json({ error: "finance_report_export_permission_required" }, { status: 403 });
  }

  return NextResponse.json(
    { error: "live_report_exports_retired", message: "Finalize a report snapshot and export from its version page." },
    { status: 410, headers: { "Cache-Control": "private, no-store" } },
  );
}
