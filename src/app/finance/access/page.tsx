import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AccessFilterToolbar,
  AccessHistoryTable,
  AccessOverviewCards,
  FinanceAccessHeader,
  GrantAccessForm,
  RefreshFinancePermissionsOnSave,
  type FinanceAccessGrant,
  type FinanceAccessMember,
} from "@/components/finance/finance-access-workspace";
import { FinanceError, FinanceWorkspace } from "@/components/finance/finance-workspace";
import {
  getFinancePageContext,
  logFinanceDatabaseError,
  pageRange,
} from "@/lib/finance";
import { financeCapabilityDetails } from "@/lib/finance-capabilities";

type Params = Record<string, string | string[] | undefined>;

function param(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

function parseDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function dateStart(value: string): string {
  return new Date(`${value}T00:00:00+07:00`).toISOString();
}

function dateEndExclusive(value: string): string {
  const nextDay = new Date(`${value}T00:00:00+07:00`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  return nextDay.toISOString();
}

function historyHref(params: Params, page: number, status?: "active" | "revoked") {
  const search = new URLSearchParams();
  for (const key of ["q", "capability", "status", "from", "to"]) {
    const value = key === "status" && status ? status : param(params[key]);
    if (value) search.set(key, value);
  }
  search.set("page", String(page));
  return `/settings/workspace/financial-access?${search.toString()}`;
}

export default async function FinanceAccessPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([
    getFinancePageContext("finance.access.manage"),
    searchParams,
  ]);
  if (context?.status !== "authorized") {
    return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Pengelolaan akses keuangan eksplisit." />;
  }

  const rawSearch = param(params.q).trim().slice(0, 100);
  const requestedCapability = param(params.capability);
  const filterCapability = financeCapabilityDetails.some((item) => item.capability === requestedCapability)
    ? requestedCapability
    : "";
  const filterStatus = ["active", "revoked"].includes(param(params.status)) ? param(params.status) : "";
  const rawDateFrom = param(params.from);
  const rawDateTo = param(params.to);
  const dateFrom = rawDateFrom ? parseDate(rawDateFrom) : "";
  const dateTo = rawDateTo ? parseDate(rawDateTo) : "";
  const requestedPage = Number(param(params.page));
  const pageSize = 25;
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100_000) : 1;
  const { from: start, to: end } = pageRange(page, pageSize);

  const dateError = (rawDateFrom && !dateFrom) || (rawDateTo && !dateTo) || (dateFrom && dateTo && dateFrom > dateTo);
  if (dateError) {
    return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Pengelolaan akses keuangan eksplisit.">
      <FinanceError message="Rentang tanggal pemberian akses tidak valid. Periksa tanggal yang dipilih." href="/settings/workspace/financial-access" />
    </FinanceWorkspace>;
  }

  const membersResult = await context.supabase
    .from("agency_members")
    .select("id,full_name,email")
    .eq("is_active", true)
    .order("full_name")
    .limit(1000);
  if (membersResult.error) {
    logFinanceDatabaseError("finance_access_members", membersResult.error);
    return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Pengelolaan akses keuangan eksplisit.">
      <FinanceError message="Daftar anggota aktif gagal dimuat. Riwayat dan formulir tidak ditampilkan sebagai kosong." href="/settings/workspace/financial-access" />
    </FinanceWorkspace>;
  }

  const activeMembers = membersResult.data ?? [];
  const escapedSearch = rawSearch.replace(/[%_\\]/g, "\\$&");
  const memberSearchResults = rawSearch
    ? await Promise.all([
      context.supabase.from("agency_members").select("id").ilike("full_name", `%${escapedSearch}%`).limit(1000),
      context.supabase.from("agency_members").select("id").ilike("email", `%${escapedSearch}%`).limit(1000),
    ])
    : [];
  const memberSearchError = memberSearchResults.find((result) => result.error)?.error;
  if (memberSearchError) {
    logFinanceDatabaseError("finance_access_member_search", memberSearchError);
    return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Pengelolaan akses keuangan eksplisit.">
      <FinanceError message="Pencarian anggota gagal. Coba lagi untuk memuat hasil riwayat." href="/settings/workspace/financial-access" />
    </FinanceWorkspace>;
  }
  const matchingMemberIds = [...new Set(memberSearchResults.flatMap((result) => (result.data ?? []).map((member) => member.id)))];
  const matchingCapabilities = rawSearch
    ? financeCapabilityDetails.filter((item) => `${item.label} ${item.capability}`.toLocaleLowerCase("id-ID").includes(rawSearch.toLocaleLowerCase("id-ID")))
    : [];

  let listQuery = context.supabase
    .from("finance_permission_grants")
    .select("id,member_id,capability,granted_by,granted_at,revoked_at,revoked_by", { count: "exact" })
    .order("granted_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, end);

  if (filterCapability) listQuery = listQuery.eq("capability", filterCapability);
  if (filterStatus === "active") listQuery = listQuery.is("revoked_at", null);
  if (filterStatus === "revoked") listQuery = listQuery.not("revoked_at", "is", null);
  if (dateFrom) listQuery = listQuery.gte("granted_at", dateStart(dateFrom));
  if (dateTo) listQuery = listQuery.lt("granted_at", dateEndExclusive(dateTo));
  if (rawSearch) {
    const matchedCapabilityIds = matchingCapabilities.map((item) => item.capability);
    if (!matchingMemberIds.length && !matchedCapabilityIds.length) {
      listQuery = listQuery.eq("id", "00000000-0000-0000-0000-000000000000");
    } else {
      const searchGroups = [
        ...(matchingMemberIds.length ? [`member_id.in.(${matchingMemberIds.join(",")})`] : []),
        ...(matchedCapabilityIds.length ? [`capability.in.(${matchedCapabilityIds.join(",")})`] : []),
      ];
      if (searchGroups.length > 1) listQuery = listQuery.or(searchGroups.join(","));
      else if (matchingMemberIds.length) listQuery = listQuery.in("member_id", matchingMemberIds);
      else listQuery = listQuery.in("capability", matchedCapabilityIds);
    }
  }

  const [listResult, activeCountResult, revokedCountResult, activeCapabilityCounts, memberAccessResult] = await Promise.all([
    listQuery,
    context.supabase.from("finance_permission_grants").select("id", { count: "exact", head: true }).is("revoked_at", null),
    context.supabase.from("finance_permission_grants").select("id", { count: "exact", head: true }).not("revoked_at", "is", null),
    Promise.all(financeCapabilityDetails.map((item) =>
      context.supabase.from("finance_permission_grants")
        .select("id", { count: "exact", head: true })
        .eq("capability", item.capability)
        .is("revoked_at", null))),
    activeMembers.length
      ? context.supabase.from("finance_permission_grants")
        .select("member_id,capability", { count: "exact" })
        .in("member_id", activeMembers.map((member) => member.id))
        .is("revoked_at", null)
        .limit(1000)
      : Promise.resolve({ data: [], count: 0, error: null }),
  ]);

  const queryError = listResult.error
    ?? activeCountResult.error
    ?? revokedCountResult.error
    ?? activeCapabilityCounts.find((result) => result.error)?.error
    ?? memberAccessResult.error;
  if (queryError) {
    logFinanceDatabaseError("finance_access_history", queryError);
    return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Pengelolaan akses keuangan eksplisit.">
      <FinanceError message="Riwayat atau ringkasan akses gagal dimuat. Coba lagi untuk memuat data terbaru." href="/settings/workspace/financial-access" />
    </FinanceWorkspace>;
  }

  const grants = (listResult.data ?? []) as FinanceAccessGrant[];
  const actorIds = [...new Set(grants.flatMap((grant) => [grant.member_id, grant.granted_by, grant.revoked_by].filter((id): id is string => Boolean(id))))];
  const actorResult = actorIds.length
    ? await context.supabase.from("agency_members").select("id,full_name,email").in("id", actorIds)
    : { data: [], error: null };
  if (actorResult.error) {
    logFinanceDatabaseError("finance_access_history_members", actorResult.error);
    return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Pengelolaan akses keuangan eksplisit.">
      <FinanceError message="Identitas pada riwayat akses gagal dimuat. Data tidak ditampilkan sebagai lengkap." href="/settings/workspace/financial-access" />
    </FinanceWorkspace>;
  }

  const actorMap = new Map((actorResult.data ?? []).map((member) => [member.id, member]));
  const activeGrantData = memberAccessResult.count === (memberAccessResult.data ?? []).length
    ? memberAccessResult.data ?? []
    : [];
  const grantsByMember = new Map<string, string[]>();
  for (const grant of activeGrantData) {
    const capabilities = grantsByMember.get(grant.member_id) ?? [];
    capabilities.push(grant.capability);
    grantsByMember.set(grant.member_id, capabilities);
  }
  const accessMembers: FinanceAccessMember[] = activeMembers.filter((member) => member.id !== context.user.id).map((member) => ({
    id: member.id,
    full_name: member.full_name,
    email: member.email,
    status: "Aktif",
    capabilities: grantsByMember.get(member.id) ?? [],
  }));
  const history = grants.map((grant) => ({
    ...grant,
    member_name: actorMap.get(grant.member_id)?.full_name ?? "Identitas tidak tersedia",
    member_email: actorMap.get(grant.member_id)?.email ?? null,
    granted_by_name: actorMap.get(grant.granted_by)?.full_name ?? "Identitas tidak tersedia",
    revoked_by_name: grant.revoked_by ? actorMap.get(grant.revoked_by)?.full_name ?? "Identitas tidak tersedia" : null,
  }));
  const total = listResult.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total > 0 && page > totalPages) redirect(historyHref(params, totalPages));
  const activeCapabilities = activeCapabilityCounts.filter((result) => (result.count ?? 0) > 0).length;
  const activeGrantCount = activeCountResult.count ?? 0;
  const revokedGrantCount = revokedCountResult.count ?? 0;
  const hasFilters = Boolean(rawSearch || filterCapability || filterStatus || dateFrom || dateTo);

  return <FinanceWorkspace context={context} title="Finance Access" section="Studio Finance / Finance Access" description="Izin keuangan diberikan secara eksplisit, tidak diwariskan dari peran anggota." hidePageHeading>
    <div className="finance-access">
      <RefreshFinancePermissionsOnSave
        saved={params.saved === "1"}
        memberId={param(params.member_id)}
        capability={param(params.capability)}
      />
      <FinanceAccessHeader />
      {typeof params.error === "string" && <div className="finance-access-feedback finance-access-feedback-error" role="alert">{param(params.error)}</div>}
      {params.saved === "1" && <div className="finance-access-feedback finance-access-feedback-success" role="status">Perubahan akses telah dikonfirmasi dan disimpan.</div>}

      <AccessOverviewCards
        activeGrants={activeGrantCount}
        activeCapabilities={activeCapabilities}
        revokedGrants={revokedGrantCount}
      />

      <GrantAccessForm
        members={accessMembers}
        hasCompleteSummaries={memberAccessResult.count === (memberAccessResult.data ?? []).length}
      />

      <section className="finance-access-history" aria-labelledby="access-history-title">
        <div className="finance-access-section-heading">
          <div>
            <span className="finance-access-kicker">CATATAN KEAMANAN</span>
            <h2 id="access-history-title">Riwayat akses</h2>
            <p>Setiap pemberian dan pencabutan tersimpan sebagai rekam audit.</p>
          </div>
          <span className="finance-access-record-count">{total.toLocaleString("id-ID")} rekam</span>
        </div>
        <AccessFilterToolbar
          search={rawSearch}
          capability={filterCapability}
          status={filterStatus}
          dateFrom={dateFrom}
          dateTo={dateTo}
          hasFilters={hasFilters}
        />
        <AccessHistoryTable grants={history} hasFilters={hasFilters} />
        {total > 0 && <nav className="finance-access-pagination" aria-label="Halaman riwayat akses">
          <span>Halaman {Math.min(page, totalPages)} dari {totalPages}</span>
          <div>
            {page > 1 && <Link href={historyHref(params, page - 1)}>Sebelumnya</Link>}
            {page < totalPages && <Link href={historyHref(params, page + 1)}>Berikutnya</Link>}
          </div>
        </nav>}
      </section>
      <p className="finance-access-footnote">Riwayat pemberian akses ditampilkan berdasarkan tanggal diberikan, terbaru lebih dahulu.</p>
    </div>
  </FinanceWorkspace>;
}
