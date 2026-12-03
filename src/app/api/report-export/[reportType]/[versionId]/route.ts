import { NextResponse, type NextRequest } from "next/server";
import { createReportExport } from "@/lib/report-exports.mjs";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const labels = {
  daily: "Harian",
  weekly: "Mingguan",
  monthly: "Bulanan",
} as const;
const text = (value: unknown) => value == null ? "" : String(value);

type ExportType = "monthly" | "social";
type Snapshot = {
  reportType?: string;
  period_type?: string;
  client?: { brand_name?: string };
  period?: { start?: string; end?: string };
  platform?: string;
  account_label?: string;
  narrative?: Record<string, unknown>;
  metrics?: Record<string, unknown>;
  report_details?: Record<string, unknown>;
  contents?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  work_tasks?: Array<Record<string, unknown>>;
  schedules?: Array<Record<string, unknown>>;
  projects?: Array<Record<string, unknown>>;
  items?: Array<Record<string, unknown>>;
};

const reportTables = {
  monthly: { versions: "monthly_report_versions", foreignKey: "monthly_report_id" },
  social: { versions: "social_report_versions", foreignKey: "social_report_id" },
} as const;

function isPeriodType(value: string): value is keyof typeof labels {
  return Object.prototype.hasOwnProperty.call(labels, value);
}

function isExportType(value: string): value is ExportType {
  return value === "monthly" || value === "social";
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ reportType: string; versionId: string }> }) {
  const context = await getActiveWorkspaceContext({ unauthenticated: "return" });
  if (!context) return NextResponse.json({ error: "session_unavailable" }, { status: 401 });
  const { reportType, versionId } = await params;
  if (!isExportType(reportType)) return NextResponse.json({ error: "invalid_report_type" }, { status: 400 });
  if (!uuid.test(versionId)) return NextResponse.json({ error: "invalid_version_id" }, { status: 400 });
  const format = request.nextUrl.searchParams.get("format");
  if (format !== "csv" && format !== "xlsx") return NextResponse.json({ error: "invalid_export_format" }, { status: 400 });

  const { versions, foreignKey } = reportTables[reportType];
  const { data: version, error: versionError } = await context.supabase.from(versions)
    .select(`id,${foreignKey},version_number,snapshot_data,finalized_by,finalized_at`)
    .eq("id", versionId)
    .maybeSingle();
  if (versionError) return NextResponse.json({ error: "report_version_lookup_failed" }, { status: 503 });
  if (!version) return NextResponse.json({ error: "report_version_not_found" }, { status: 404 });

  const { data: preparer, error: preparerError } = await context.supabase.from("agency_members")
    .select("full_name")
    .eq("id", version.finalized_by)
    .maybeSingle();
  if (preparerError || !preparer?.full_name?.trim()) return NextResponse.json({ error: "report_preparer_lookup_failed" }, { status: 503 });

  const snapshot = version.snapshot_data as Snapshot;
  if (snapshot.reportType !== reportType) return NextResponse.json({ error: "report_snapshot_type_mismatch" }, { status: 409 });
  if (snapshot.period_type !== undefined && snapshot.period_type !== null
    && (typeof snapshot.period_type !== "string" || !isPeriodType(snapshot.period_type))) {
    return NextResponse.json({ error: "invalid_report_period_type" }, { status: 422 });
  }
  const periodType = snapshot.period_type && isPeriodType(snapshot.period_type) ? snapshot.period_type : "monthly";
  const periodStart = text(snapshot.period?.start);
  const periodEnd = text(snapshot.period?.end);
  const client = text(snapshot.client?.brand_name);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd) || periodStart > periodEnd || !client) {
    return NextResponse.json({ error: "invalid_report_snapshot_metadata" }, { status: 422 });
  }
  const generatedAt = new Date(version.finalized_at);
  if (Number.isNaN(generatedAt.getTime())) return NextResponse.json({ error: "invalid_report_generated_at" }, { status: 422 });
  const exported = createReportExport({
    format,
    reportType,
    periodType,
    periodStart,
    periodEnd,
    client,
    generatedAt: version.finalized_at,
    preparedBy: preparer.full_name,
    snapshot,
  });
  const filename = `babe-report-${reportType}-${periodStart}-${periodEnd}.${exported.extension}`;
  return new NextResponse(format === "csv" ? exported.body : Buffer.from(exported.body), {
    headers: {
      "Content-Type": exported.mimeType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
