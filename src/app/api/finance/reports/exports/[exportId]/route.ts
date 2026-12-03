import { NextResponse, type NextRequest } from "next/server";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { getUserFinancePermissions, hasFinanceCapability, logFinanceDatabaseError } from "@/lib/finance";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const extensions = { pdf: "pdf", xlsx: "xlsx", csv: "csv" } as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ exportId: string }> }) {
  const context = await getActiveWorkspaceContext();
  if (!context) return NextResponse.json({ error: "session_unavailable" }, { status: 401 });
  const permissions = await getUserFinancePermissions(context.supabase, context.user.id);
  if (permissions.status === "error") {
    return NextResponse.json({ error: "finance_export_permission_check_failed" }, { status: 503 });
  }
  if (!hasFinanceCapability(permissions.permissions, "finance.report.export")) {
    return NextResponse.json({ error: "finance_report_export_permission_required" }, { status: 403 });
  }
  const { exportId } = await params;
  if (!uuid.test(exportId)) return NextResponse.json({ error: "invalid_export_id" }, { status: 400 });

  const { data: job, error } = await context.supabase
    .from("finance_report_exports")
    .select("id,status,file_path,file_format")
    .eq("id", exportId)
    .maybeSingle();
  if (error) {
    logFinanceDatabaseError("finance_report_export_download", error);
    return NextResponse.json({ error: "finance_report_export_lookup_failed" }, { status: 503 });
  }
  if (!job) return NextResponse.json({ error: "finance_report_export_not_found" }, { status: 404 });
  if (job.status !== "completed" || !job.file_path) {
    return NextResponse.json({ error: "finance_report_export_not_ready", status: job.status }, { status: 409 });
  }

  const filename = `babe-finance-${exportId}.${extensions[job.file_format as keyof typeof extensions]}`;
  const { data, error: storageError } = await context.supabase.storage
    .from("finance-report-exports")
    .createSignedUrl(job.file_path, 60, { download: filename });
  if (storageError || !data?.signedUrl) {
    if (storageError) logFinanceDatabaseError("finance_report_export_signed_url", storageError);
    return NextResponse.json({ error: "finance_report_export_file_unavailable" }, { status: 502 });
  }
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "private, no-store" } });
}
