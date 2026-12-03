import { NextResponse } from "next/server";
import { getUserFinancePermissions, logFinanceDatabaseError } from "@/lib/finance";
import { combineTransactionFilterGroups, transactionSearchFilter } from "@/lib/finance-transactions";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[=+@\-\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function validDate(value: string | null) {
  if (!value) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "invalid";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "invalid";
}

export async function GET(request: Request) {
  const context = await getActiveWorkspaceContext();
  if (!context) return NextResponse.json({ error: "session_unavailable" }, { status: 401 });

  const permissionResult = await getUserFinancePermissions(context.supabase, context.user.id);
  if (permissionResult.status !== "success") return NextResponse.json({ error: "finance_permission_check_failed" }, { status: 503 });
  if (!permissionResult.permissions.includes("finance.read") || !permissionResult.permissions.includes("finance.report.export")) {
    return NextResponse.json({ error: "finance_transaction_export_permission_required" }, { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const type = params.get("type") ?? "";
  const account = params.get("account") ?? "";
  const category = params.get("category") ?? "";
  const client = params.get("client") ?? "";
  const status = params.get("status") ?? "";
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  const from = validDate(params.get("from"));
  const to = validDate(params.get("to"));
  const sort = params.get("sort") ?? "transaction_date";
  const ascending = params.get("direction") === "asc";
  if ((type && !["income", "expense", "transfer"].includes(type))
    || [account, category, client].some((value) => value && !uuid.test(value))
    || (status && !["draft", "posted", "voided"].includes(status))
    || from === "invalid" || to === "invalid"
    || (from && to && from > to)
    || !["transaction_date", "amount", "description", "transaction_number"].includes(sort)) {
    return NextResponse.json({ error: "invalid_transaction_export_filter" }, { status: 400 });
  }

  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += 1000) {
    let pageQuery = context.supabase.from("finance_transactions")
      .select("id,transaction_number,transaction_type,transaction_date,description,amount,account_id,destination_account_id,category_id,client_id,reference_number,status", { count: offset === 0 ? "exact" : undefined })
      .order(sort, { ascending, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(offset, offset + 999);
    if (type) pageQuery = pageQuery.eq("transaction_type", type);
    if (category) pageQuery = pageQuery.eq("category_id", category);
    if (client) pageQuery = pageQuery.eq("client_id", client);
    if (status) pageQuery = pageQuery.eq("status", status);
    if (from) pageQuery = pageQuery.gte("transaction_date", from);
    if (to) pageQuery = pageQuery.lte("transaction_date", to);
    const orGroups = [
      ...(account ? [`account_id.eq.${account},destination_account_id.eq.${account}`] : []),
      ...(query ? [[transactionSearchFilter(query), ...(uuid.test(query) ? [`id.eq.${query}`] : [])].join(",")] : []),
    ];
    if (orGroups.length) pageQuery = pageQuery.or(combineTransactionFilterGroups(orGroups));
    const { data, error, count } = await pageQuery;
    if (error) {
      logFinanceDatabaseError("transaction_export", error);
      return NextResponse.json({ error: "transaction_export_failed" }, { status: 500 });
    }
    rows.push(...(data ?? []));
    if (rows.length > 100_000) return NextResponse.json({ error: "transaction_export_limit_exceeded" }, { status: 413 });
    if (!data?.length || data.length < 1000 || (count !== null && count !== undefined && rows.length >= count)) break;
  }

  const ids = {
    accounts: [...new Set(rows.flatMap((row) => [row.account_id, row.destination_account_id].filter((id): id is string => typeof id === "string")))],
    categories: [...new Set(rows.map((row) => row.category_id).filter((id): id is string => typeof id === "string"))],
    clients: [...new Set(rows.map((row) => row.client_id).filter((id): id is string => typeof id === "string"))],
  };
  const [accountsResult, categoriesResult, clientsResult] = await Promise.all([
    ids.accounts.length ? context.supabase.from("finance_accounts").select("id,name").in("id", ids.accounts) : Promise.resolve({ data: [], error: null }),
    ids.categories.length ? context.supabase.from("finance_categories").select("id,name").in("id", ids.categories) : Promise.resolve({ data: [], error: null }),
    ids.clients.length ? context.supabase.from("clients").select("id,brand_name").in("id", ids.clients) : Promise.resolve({ data: [], error: null }),
  ]);
  if (accountsResult.error || categoriesResult.error || clientsResult.error) {
    logFinanceDatabaseError("transaction_export_relations", accountsResult.error ?? categoriesResult.error ?? clientsResult.error!);
    return NextResponse.json({ error: "transaction_export_failed" }, { status: 500 });
  }
  const accounts = new Map((accountsResult.data ?? []).map((row) => [row.id, row.name]));
  const categories = new Map((categoriesResult.data ?? []).map((row) => [row.id, row.name]));
  const clients = new Map((clientsResult.data ?? []).map((row) => [row.id, row.brand_name]));
  const headers = ["ID Transaksi", "Nomor", "Tanggal", "Deskripsi", "Jenis", "Client", "Akun Sumber", "Akun Tujuan", "Kategori", "Jumlah IDR", "Status", "Referensi"];
  const lines = [headers, ...rows.map((row) => [
    row.id,
    row.transaction_number,
    row.transaction_date,
    row.description,
    row.transaction_type,
    clients.get(String(row.client_id ?? "")) ?? "",
    accounts.get(String(row.account_id ?? "")) ?? "",
    accounts.get(String(row.destination_account_id ?? "")) ?? "",
    categories.get(String(row.category_id ?? "")) ?? "",
    row.amount,
    row.status,
    row.reference_number,
  ])].map((line) => line.map(csvCell).join(",")).join("\r\n");

  return new NextResponse(`\uFEFF${lines}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="babe-transaksi-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
