import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { createLeaderEvaluation } from "@/lib/leader-hub-service";
import { parseEvaluationInput } from "@/lib/leader-hub-validation";

function validDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function positiveInteger(value: string | null, fallback: number, max: number) {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= max ? parsed : null;
}

export async function GET(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const page = positiveInteger(request.nextUrl.searchParams.get("page"), 1, 1_000_000);
  const pageSize = positiveInteger(request.nextUrl.searchParams.get("pageSize"), 25, 100);
  const teamId = request.nextUrl.searchParams.get("teamId");
  const memberId = request.nextUrl.searchParams.get("memberId");
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  const status = request.nextUrl.searchParams.get("status");
  const search = (request.nextUrl.searchParams.get("search") ?? "").trim();
  if (page === null || pageSize === null) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  if ((teamId !== null && !isUuid(teamId)) || (memberId !== null && !isUuid(memberId))
    || (from !== null && !validDate(from)) || (to !== null && !validDate(to))
    || (from && to && from > to) || (status !== null && !["draft", "finalized"].includes(status))
    || search.length > 120) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  let query = result.access.context.supabase
    .from("leader_evaluations")
    .select("id,team_id,member_id,evaluator_id,period_start,period_end,ratings,observations,strengths,improvement_areas,recommendations,status,created_at,updated_at", { count: "exact" })
    .order("period_end", { ascending: false })
    .order("id", { ascending: false });
  if (teamId) query = query.eq("team_id", teamId);
  if (memberId) query = query.eq("member_id", memberId);
  if (from) query = query.gte("period_end", from);
  if (to) query = query.lte("period_start", to);
  if (status) query = query.eq("status", status);
  if (search) {
    const matches = await result.access.context.supabase.from("agency_members").select("id").ilike("full_name", `%${search.replace(/[%,()]/g, " ")}%`).limit(100);
    if (matches.error) return leaderHubRpcError("leader evaluation member search", matches.error);
    if (!matches.data?.length) return NextResponse.json({ data: [], pagination: { page, pageSize, total: 0 } });
    query = query.in("member_id", matches.data.map(row => row.id));
  }
  const { data, count, error } = await query.range(offset, offset + pageSize - 1).abortSignal(AbortSignal.timeout(10_000));
  if (error) return leaderHubRpcError("leader evaluations", error);
  return NextResponse.json({ data: data ?? [], pagination: { page, pageSize, total: count ?? 0 } });
}

export async function POST(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const body: unknown = await request.json().catch(() => null);
  const input = parseEvaluationInput(body);
  if (!input) return NextResponse.json({ error: "invalid_leader_evaluation" }, { status: 400 });
  const created = await createLeaderEvaluation(result.access.context.supabase, input);
  if (created.error) return leaderHubRpcError("leader evaluation create", created.error);
  return NextResponse.json({ data: { id: created.data } }, { status: 201 });
}
