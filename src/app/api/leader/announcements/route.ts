import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { createLeaderAnnouncementDraft } from "@/lib/leader-hub-service";
import { parseAnnouncementInput } from "@/lib/leader-hub-validation";

const categories = new Set(["general", "important", "meeting", "deadline", "project_update", "policy", "emergency"]);
const priorities = new Set(["normal", "high", "urgent"]);
const statuses = new Set(["draft", "scheduled", "published", "cancelled", "expired", "archived"]);

function validDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_*(),.]/g, " ").trim();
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
  const status = request.nextUrl.searchParams.get("status");
  const category = request.nextUrl.searchParams.get("category");
  const priority = request.nextUrl.searchParams.get("priority");
  const authorId = request.nextUrl.searchParams.get("authorId");
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  const search = (request.nextUrl.searchParams.get("search") ?? "").trim();
  const sort = request.nextUrl.searchParams.get("sort") ?? "newest";
  if (page === null || pageSize === null || (status !== null && !statuses.has(status))
    || (category !== null && !categories.has(category))
    || (priority !== null && !priorities.has(priority))
    || (authorId !== null && !isUuid(authorId))
    || (from !== null && !validDate(from)) || (to !== null && !validDate(to))
    || (from && to && from > to) || search.length > 120
    || !["newest", "oldest", "title", "priority"].includes(sort)) {
    return NextResponse.json({ error: "invalid_query" }, { status: 400 });
  }
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) return NextResponse.json({ error: "invalid_query" }, { status: 400 });

  const database = result.access.context.supabase;
  const columns = "id,title,content,category,priority,author_id,publication_status,target,scheduled_at,published_at,expires_at,created_at,updated_at,image_path,destination_url,cta_label";
  const buildQuery = (selectColumns = columns, head = false) => {
    let query = database.from("announcements").select(selectColumns, { count: "exact", head });
    if (status) query = query.eq("publication_status", status);
    if (category) query = query.eq("category", category);
    if (priority) query = query.eq("priority", priority);
    if (authorId) query = query.eq("author_id", authorId);
    if (from) query = query.gte("created_at", new Date(`${from}T00:00:00+07:00`).toISOString());
    if (to) query = query.lt("created_at", new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000).toISOString());
    if (search) {
      const safe = escapeLike(search);
      query = query.or(`title.ilike.%${safe}%,content.ilike.%${safe}%`);
    }
    return query;
  };

  const countQuery = (targetStatus?: string, futureOnly = false) => {
    let query = database.from("announcements").select("id", { count: "exact", head: true });
    if (targetStatus) query = query.eq("publication_status", targetStatus);
    if (futureOnly) query = query.gt("scheduled_at", new Date().toISOString());
    return query.abortSignal(AbortSignal.timeout(10_000));
  };
  const [totalRecords, publishedCount, scheduledCount, draftCount, listCount] = await Promise.all([
    countQuery(), countQuery("published"), countQuery("scheduled", true), countQuery("draft"),
    buildQuery("id", true).abortSignal(AbortSignal.timeout(10_000)),
  ]);
  const countErrors = [totalRecords, publishedCount, scheduledCount, draftCount, listCount].find(item => item.error);
  if (countErrors?.error) return leaderHubRpcError("leader announcement counts", countErrors.error);

  let rows: Record<string, unknown>[] = [];
  if (sort === "priority") {
    const order = ["urgent", "high", "normal"];
    const priorityCounts = await Promise.all(order.map(value => buildQuery("id", true).eq("priority", value).abortSignal(AbortSignal.timeout(10_000))));
    const priorityError = priorityCounts.find(item => item.error);
    if (priorityError?.error) return leaderHubRpcError("leader announcement priority counts", priorityError.error);
    let cursor = 0;
    for (let index = 0; index < order.length; index++) {
      const countForPriority = priorityCounts[index].count ?? 0;
      const start = Math.max(0, offset - cursor);
      const end = Math.min(countForPriority - 1, offset + pageSize - 1 - cursor);
      if (end >= start) {
        const resultRows = await buildQuery().eq("priority", order[index])
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .range(start, end).abortSignal(AbortSignal.timeout(10_000));
        if (resultRows.error) return leaderHubRpcError("leader announcement list", resultRows.error);
        rows.push(...(resultRows.data ?? []) as unknown as Record<string, unknown>[]);
      }
      cursor += countForPriority;
    }
  } else {
    const query = buildQuery();
    if (sort === "title") query.order("title", { ascending: true }).order("id", { ascending: true });
    else query.order("created_at", { ascending: sort === "oldest" }).order("id", { ascending: sort === "oldest" });
    const resultRows = await query.range(offset, offset + pageSize - 1).abortSignal(AbortSignal.timeout(10_000));
    if (resultRows.error) return leaderHubRpcError("leader announcement list", resultRows.error);
    rows = (resultRows.data ?? []) as unknown as Record<string, unknown>[];
  }

  const authorIds = [...new Set(rows.map(row => row.author_id).filter((id): id is string => typeof id === "string"))];
  const authors = authorIds.length ? await database.from("agency_members").select("id,full_name").in("id", authorIds) : { data: [], error: null };
  if (authors.error) return leaderHubRpcError("leader announcement authors", authors.error);
  const authorNames = new Map((authors.data ?? []).map(author => [author.id, author.full_name]));
  return NextResponse.json({
    data: rows.map(row => ({ ...row, author_name: authorNames.get(row.author_id as string) ?? null })),
    pagination: { page, pageSize, total: listCount.count ?? 0 },
    summary: {
      total: totalRecords.count ?? 0,
      published: publishedCount.count ?? 0,
      scheduled: scheduledCount.count ?? 0,
      drafts: draftCount.count ?? 0,
    },
  });
}

export async function POST(request: NextRequest) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const body: unknown = await request.json().catch(() => null);
  const input = parseAnnouncementInput(body);
  if (!input) return NextResponse.json({ error: "invalid_announcement" }, { status: 400 });
  const created = await createLeaderAnnouncementDraft(result.access.context.supabase, input);
  if (created.error) return leaderHubRpcError("leader announcement create", created.error);
  return NextResponse.json({ data: { id: created.data, publicationStatus: "draft" } }, { status: 201 });
}
