import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { Button, Input, Select } from "@/components/ui";
import { Feedback } from "@/components/workspace/client-form";
import { ScheduleForm } from "@/components/workspace/schedule-form";
import { PublishingSearch } from "@/components/workspace/publishing-search";
import { WorkflowClose, WorkflowOpen, WorkflowSubmit } from "@/components/workspace/workflow-controls";
import { PublishingCalendar, type CalendarSchedule } from "@/components/workspace/publishing-calendar";
import { markPublishingSchedule } from "@/app/actions/creative-workflow-actions";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { contentLabel, dateKey, displayDate, hrefWith, label, pageNumber, param, plusDays, publishingStatuses, validDate, type SearchParams } from "@/lib/creative-workflow";

const platforms = ["Instagram", "TikTok", "Facebook", "YouTube", "LinkedIn", "Other"];
const formatMonth = (day: string) => new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

function isMissingSchemaColumnError(error: { message?: string } | null | undefined) {
  if (!error) return false;
  const message = String(error.message ?? error).toLowerCase();
  return /column .* does not exist|field .* does not exist|missing column|undefined column|attribute .* not found|does not exist in the schema/i.test(message);
}

export default async function PublishingSchedulePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;

  const p = await searchParams;
  const page = pageNumber(p);
  const requestedView = param(p, "view");
  const view = ["table", "month", "week", "day", "list", "upcoming", "published", "failed"].includes(requestedView) ? requestedView : "table";
  const sort = param(p, "sort") === "latest" ? "latest" : "earliest";
  const date = validDate(param(p, "date")) ? param(p, "date") : dateKey();
  const monthStart = `${date.slice(0, 7)}-01`;
  const weekOffset = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const calendarStart = plusDays(monthStart, -((new Date(`${monthStart}T00:00:00Z`).getUTCDay() + 6) % 7));
  const start = view === "month" ? monthStart : view === "week" ? plusDays(date, -weekOffset) : date;
  const agendaStart = validDate(param(p, "from")) ? param(p, "from") : start;
  const agendaEnd = validDate(param(p, "to")) ? param(p, "to") : plusDays(agendaStart, 29);
  const rawFrom = param(p, "from"), rawTo = param(p, "to");
  const invalidDateRange = Boolean((rawFrom && !validDate(rawFrom)) || (rawTo && !validDate(rawTo)) ||
    (validDate(rawFrom) && validDate(rawTo) && rawFrom > rawTo));
  const nextMonth = new Date(`${monthStart}T00:00:00Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const end = view === "month" ? nextMonth.toISOString().slice(0, 10) : view === "week" ? plusDays(start, 7) : view === "day" ? plusDays(start, 1) : view === "list" ? plusDays(agendaEnd, 1) : "9999-12-31";
  const queryStart = view === "month" ? calendarStart : view === "list" ? agendaStart : ["table", "published", "failed"].includes(view) ? "2000-01-01" : start;
  const queryEnd = view === "month" ? plusDays(calendarStart, 42) : end;
  const searchTerm = param(p, "q").trim().slice(0, 100);
  const safeSearch = searchTerm.replace(/[%,()_\\"]/g, " ").trim();
  let searchContentIds: string[] | null = searchTerm ? [] : null;
  let searchFailed = false;
  if (safeSearch) {
    const pattern = `%${safeSearch}%`;
    const contentSearch = ctx.supabase.from("contents").select("id")
      .is("deleted_at", null)
      .or(`title.ilike.${pattern},content_code.ilike.${pattern}`)
      .limit(500);
    const clientSearch = ctx.supabase.from("clients").select("id")
      .is("deleted_at", null)
      .ilike("brand_name", pattern)
      .limit(100);
    const exactId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(searchTerm)
      ? ctx.supabase.from("contents").select("id").eq("id", searchTerm).is("deleted_at", null)
      : Promise.resolve({ data: [], error: null });
    const shortId = /^CNT-([0-9a-f]{8})$/i.exec(searchTerm);
    const shortIdSearch = shortId
      ? ctx.supabase.from("contents").select("id")
        .gte("id", `${shortId[1]}-0000-0000-0000-000000000000`)
        .lte("id", `${shortId[1]}-ffff-ffff-ffff-ffffffffffff`)
        .is("deleted_at", null)
      : Promise.resolve({ data: [], error: null });
    const [contentMatches, clientMatches, exactIdMatches, shortIdMatches] = await Promise.all([contentSearch, clientSearch, exactId, shortIdSearch]);
    const clientIds = (clientMatches.data ?? []).map(client => client.id);
    const clientContentMatches = clientIds.length
      ? await ctx.supabase.from("contents").select("id").is("deleted_at", null).in("client_id", clientIds).limit(500)
      : { data: [], error: null };
    searchFailed = Boolean(contentMatches.error || clientMatches.error || exactIdMatches.error || shortIdMatches.error || clientContentMatches.error);
    searchContentIds = [...new Set([
      ...(contentMatches.data ?? []).map(content => content.id),
      ...(clientContentMatches.data ?? []).map(content => content.id),
      ...(exactIdMatches.data ?? []).map(content => content.id),
      ...(shortIdMatches.data ?? []).map(content => content.id),
    ])];
  }

  let query = ctx.supabase.from("content_schedules")
    .select("id,content_id,client_id,platform,scheduled_at,publication_status,post_url,responsible_user_id,notes,contents!inner(title,workflow_status,content_type)", { count: "exact" })
    .is("contents.deleted_at", null);
  query = query.gte("scheduled_at", `${queryStart}T00:00:00+07:00`).lt("scheduled_at", `${queryEnd}T00:00:00+07:00`);
  if (!["list", "published", "failed"].includes(view) && validDate(param(p, "from"))) query = query.gte("scheduled_at", `${param(p, "from")}T00:00:00+07:00`);
  if (!["list", "published", "failed"].includes(view) && validDate(param(p, "to"))) query = query.lt("scheduled_at", `${plusDays(param(p, "to"), 1)}T00:00:00+07:00`);
  if (validDate(param(p, "on"))) query = query.gte("scheduled_at", `${param(p, "on")}T00:00:00+07:00`).lt("scheduled_at", `${plusDays(param(p, "on"), 1)}T00:00:00+07:00`);
  for (const key of ["client_id", "platform", "responsible_user_id"]) if (param(p, key)) query = query.eq(key, param(p, key));
  if (param(p, "publication_status") === "scheduled") query = query.in("publication_status", ["scheduled", "rescheduled"]);
  else if (param(p, "publication_status")) query = query.eq("publication_status", param(p, "publication_status"));
  if (view === "upcoming") query = query.in("publication_status", ["scheduled", "rescheduled", "ready_to_publish"]).gte("scheduled_at", `${date}T00:00:00+07:00`);
  if (view === "published") query = query.eq("publication_status", "published");
  if (view === "failed") query = query.eq("publication_status", "failed");
  if (param(p, "content_type")) query = query.eq("contents.content_type", param(p, "content_type"));
  if (searchContentIds) query = query.in("content_id", searchContentIds.length ? searchContentIds : ["00000000-0000-0000-0000-000000000000"]);

  const countQuery = (status?: string | string[]) => {
    let count = ctx.supabase.from("content_schedules").select("id,contents!inner(id)", { count: "exact", head: true }).is("contents.deleted_at", null);
    if (Array.isArray(status)) count = count.in("publication_status", status);
    else if (status) count = count.eq("publication_status", status);
    return count;
  };
  let result: any = await query.order("scheduled_at", { ascending: sort !== "latest" }).order("id").range((page - 1) * 100, page * 100 - 1);
  if (result.error && isMissingSchemaColumnError(result.error)) {
    let legacyQuery: any = ctx.supabase.from("content_schedules")
      .select("id,content_id,client_id,platform,scheduled_at,publication_status,contents!inner(title,workflow_status,content_type)", { count: "exact" })
      .is("contents.deleted_at", null);
    legacyQuery = legacyQuery.gte("scheduled_at", `${queryStart}T00:00:00+07:00`).lt("scheduled_at", `${queryEnd}T00:00:00+07:00`);
    if (!['list', 'published', 'failed'].includes(view) && validDate(param(p, 'from'))) legacyQuery = legacyQuery.gte('scheduled_at', `${param(p, 'from')}T00:00:00+07:00`);
    if (!['list', 'published', 'failed'].includes(view) && validDate(param(p, 'to'))) legacyQuery = legacyQuery.lt('scheduled_at', `${plusDays(param(p, 'to'), 1)}T00:00:00+07:00`);
    if (validDate(param(p, 'on'))) legacyQuery = legacyQuery.gte('scheduled_at', `${param(p, 'on')}T00:00:00+07:00`).lt('scheduled_at', `${plusDays(param(p, 'on'), 1)}T00:00:00+07:00`);
    for (const key of ['client_id', 'platform', 'responsible_user_id']) if (param(p, key)) legacyQuery = legacyQuery.eq(key, param(p, key));
    if (param(p, 'publication_status') === 'scheduled') legacyQuery = legacyQuery.in('publication_status', ['scheduled', 'rescheduled']);
    else if (param(p, 'publication_status')) legacyQuery = legacyQuery.eq('publication_status', param(p, 'publication_status'));
    if (view === 'upcoming') legacyQuery = legacyQuery.in('publication_status', ['scheduled', 'rescheduled', 'ready_to_publish']).gte('scheduled_at', `${date}T00:00:00+07:00`);
    if (view === 'published') legacyQuery = legacyQuery.eq('publication_status', 'published');
    if (view === 'failed') legacyQuery = legacyQuery.eq('publication_status', 'failed');
    if (param(p, 'content_type')) legacyQuery = legacyQuery.eq('contents.content_type', param(p, 'content_type'));
    if (searchContentIds) legacyQuery = legacyQuery.in('content_id', searchContentIds.length ? searchContentIds : ['00000000-0000-0000-0000-000000000000']);
    result = await legacyQuery.order('scheduled_at', { ascending: sort !== 'latest' }).order('id').range((page - 1) * 100, page * 100 - 1);
  }

  const clientResult = await ctx.supabase.from("clients").select("id,brand_name").is("deleted_at", null).order("brand_name").limit(500);
  const contentResult = param(p, "new") || param(p, "edit")
    ? await ctx.supabase.from("contents").select("id,title,content_type,client_id").is("deleted_at", null).in("workflow_status", ["approved", "published"]).order("title").limit(1000)
    : { data: [], error: null };
  const memberResult = param(p, "new") || param(p, "edit")
    ? await ctx.supabase.from("agency_members").select("id,full_name").eq("is_active", true).order("full_name").limit(500)
    : { data: [], error: null };
  let edit: any = { data: null, error: null };
  if (param(p, "edit")) {
    const editResponse = await ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at,publication_status,post_url,published_at,responsible_user_id,notes,contents!inner(title,workflow_status,content_type)").eq("id", param(p, "edit")).single();
    edit = editResponse.error && isMissingSchemaColumnError(editResponse.error)
      ? await ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at,publication_status,contents!inner(title,workflow_status,content_type)").eq("id", param(p, "edit")).single()
      : editResponse;
  }
  const history = param(p, "edit")
    ? await ctx.supabase.from("content_schedule_history").select("id,changed_at,changed_by,previous_values,current_values").eq("content_schedule_id", param(p, "edit")).order("changed_at", { ascending: false }).limit(20)
    : { data: [], error: null };
  const totalCount = await countQuery();
  const scheduledCount = await countQuery(["scheduled", "rescheduled"]);
  const readyCount = await countQuery("ready_to_publish");
  const publishedCount = await countQuery("published");
  const failedCount = await countQuery("failed");
  const rows = (result.data ?? []) as CalendarSchedule[];
  const clients = new Map((clientResult.data ?? []).map(client => [client.id, client.brand_name]));
  const contents = (contentResult.data ?? []).map(content => ({
    id: content.id,
    title: content.title,
    content_type: content.content_type,
    client_name: clients.get(content.client_id) ?? "Client",
  }));
  const members = new Map((memberResult.data ?? []).map(member => [member.id, member.full_name]));
  const editSchedule = edit.data;
  const editContent = editSchedule && Array.isArray(editSchedule.contents) ? editSchedule.contents[0] : editSchedule?.contents;
  const historyItems = (history.data ?? []).map(item => {
    const previous = item.previous_values as Record<string, string | null>;
    const current = item.current_values as Record<string, string | null>;
    const changes = [
      previous.scheduled_at !== current.scheduled_at ? `Waktu: ${displayDate(previous.scheduled_at)} → ${displayDate(current.scheduled_at)}` : "",
      previous.platform !== current.platform ? `Platform: ${previous.platform ?? "-"} → ${current.platform ?? "-"}` : "",
      previous.publication_status !== current.publication_status ? `Status: ${label(previous.publication_status ?? "")} → ${label(current.publication_status ?? "")}` : "",
      previous.responsible_user_id !== current.responsible_user_id
        ? `PIC: ${members.get(previous.responsible_user_id ?? "") ?? "Belum ditentukan"} → ${members.get(current.responsible_user_id ?? "") ?? "Belum ditentukan"}`
        : "",
      previous.post_url !== current.post_url ? "URL postingan diperbarui" : "",
      previous.notes !== current.notes ? "Catatan diperbarui" : "",
    ].filter(Boolean);
    return { ...item, changes };
  });
  const pages = Math.max(1, Math.ceil((result.count ?? 0) / 100));
  const countResults = [totalCount, scheduledCount, readyCount, publishedCount, failedCount];
  const calendarLoadFailed = Boolean(result.error || clientResult.error || memberResult.error || searchFailed);
  const summaryLoadFailed = countResults.some(count => count.error);

  function move(offset: number) {
    const target = new Date(`${start}T00:00:00Z`);
    if (view === "month") target.setUTCMonth(target.getUTCMonth() + offset);
    else target.setUTCDate(target.getUTCDate() + offset * (view === "week" ? 7 : view === "list" ? 30 : 1));
    return hrefWith("/publishing", p, { date: target.toISOString().slice(0, 10), page: "1", edit: "", from: view === "list" ? "" : param(p, "from"), to: view === "list" ? "" : param(p, "to") });
  }
  const period = view === "month" ? formatMonth(start)
    : view === "week" ? `${displayDate(start)} – ${displayDate(plusDays(start, 6))}`
      : view === "day" ? displayDate(start) : `${displayDate(agendaStart)} – ${displayDate(agendaEnd)}`;
  const periodsDays = view === "month" ? 42 : view === "week" ? 7 : 1;
  const platformOptions = [...new Set([...platforms, ...rows.map(schedule => schedule.platform), param(p, "platform")].filter(Boolean))];
  const formatOptions = [...new Set([...contents.map(content => content.content_type), ...rows.flatMap(schedule => {
    const content = Array.isArray(schedule.contents) ? schedule.contents[0] : schedule.contents;
    return content?.content_type ?? [];
  }), param(p, "content_type")].filter(Boolean))];
  const retryHref = hrefWith("/publishing", p, {});
  const selectedStatus = param(p, "publication_status");
  const activeFilters = Boolean(searchTerm || param(p, "client_id") || param(p, "platform") || selectedStatus || param(p, "content_type") || param(p, "responsible_user_id") || param(p, "from") || param(p, "to"));
  const agendaGroups = new Map<string, CalendarSchedule[]>();
  for (const schedule of rows) {
    if (!schedule.scheduled_at) continue;
    const day = dateKey(new Date(schedule.scheduled_at));
    agendaGroups.set(day, [...(agendaGroups.get(day) ?? []), schedule]);
  }
  const summaryCards = [
    { title: "Semua jadwal", count: totalCount.count, status: "", icon: "≡" },
    { title: "Terjadwal", count: scheduledCount.count, status: "scheduled", icon: "◷" },
    { title: "Siap tayang", count: readyCount.count, status: "ready_to_publish", icon: "◉" },
    { title: "Sudah tayang", count: publishedCount.count, status: "published", icon: "✓" },
    { title: "Gagal", count: failedCount.count, status: "failed", icon: "!" },
  ];

  return <WorkspaceShell
    title="Publishing Schedule"
    section="Creative Workflow / Publishing"
    eyebrow="KONTEN & PUBLIKASI"
    description="Kelola jadwal publikasi konten seluruh client BABE AGENCY."
    memberName={ctx.member.full_name}
    memberEmail={ctx.member.email}
    actions={contentResult.error
      ? <Button variant="primary" disabled>Buat jadwal</Button>
      : <Link className="ui-button ui-button-primary" href={hrefWith("/publishing", p, { new: "1" })}>+ Buat jadwal</Link>}
  >
    <div className="workspace-page workflow-page publishing-page">
      <Feedback saved={param(p, "saved")} error={param(p, "error")} />
      {param(p, "warning") === "duplicate" && <p className="publishing-duplicate-warning" role="status">Jadwal serupa berhasil dibuat. Jadwal tetap tersimpan; pastikan duplikasi ini memang disengaja.</p>}

      <section className="publishing-overview" aria-label="Ringkasan jadwal tayang">
        {summaryCards.map(card => <Link
          key={card.title}
          className="publishing-kpi"
          href={hrefWith("/publishing", p, { publication_status: card.status, page: "1" })}
          aria-label={`${card.title}: ${card.count ?? "tidak tersedia"} jadwal`}
          aria-current={card.status === selectedStatus && card.status ? "page" : undefined}
        >
          <span className="publishing-kpi-label"><span aria-hidden="true">{card.icon}</span>{card.title}</span><strong>{card.count ?? "-"}</strong>
        </Link>)}
      </section>
      {summaryLoadFailed && <p className="publishing-summary-error" role="status">Sebagian ringkasan belum tersedia. Coba muat ulang untuk memperbarui angka.</p>}
      {contentResult.error && <p className="publishing-summary-error" role="status">Konten untuk pilihan jadwal gagal dimuat. Kalender dan jadwal yang sudah tersimpan tetap tersedia.</p>}

      <section className="publishing-toolbar" aria-label="Pencarian dan filter">
        <nav className="publishing-database-views" aria-label="Database views">
          {[ ["table", "Semua publikasi"], ["upcoming", "Mendatang"], ["published", "Sudah tayang"], ["failed", "Gagal"], ["month", "Kalender"], ["list", "Agenda"] ].map(([mode, title]) => <Link key={mode} href={hrefWith("/publishing", p, { view: mode, page: "1", date })} aria-current={view === mode ? "page" : undefined}>{title}</Link>)}
        </nav>
        <form action="/publishing" className="publishing-search-form">
          <label htmlFor="publishing-search">Cari publikasi</label>
          <PublishingSearch value={searchTerm} />
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="date" value={date} />
          <input type="hidden" name="client_id" value={param(p, "client_id")} />
          <input type="hidden" name="platform" value={param(p, "platform")} />
          <input type="hidden" name="publication_status" value={selectedStatus} />
          <input type="hidden" name="content_type" value={param(p, "content_type")} />
          <input type="hidden" name="responsible_user_id" value={param(p, "responsible_user_id")} />
          <input type="hidden" name="on" value={param(p, "on")} />
          <input type="hidden" name="from" value={param(p, "from")} />
          <input type="hidden" name="to" value={param(p, "to")} />
          <input type="hidden" name="sort" value={sort} />
          <Button type="submit" variant="primary">Cari</Button>
        </form>
        <details id="publishing-filters" className="publishing-filter-drawer">
          <summary><span aria-hidden="true">☷</span> Filter</summary>
          <WorkflowClose target="publishing-filters" className="publishing-filter-backdrop" aria-label="Tutup filter" tabIndex={-1}>Tutup</WorkflowClose>
          <form action="/publishing" className="publishing-filter-panel">
            <header><div><h2>Filter jadwal</h2></div><WorkflowClose target="publishing-filters" className="publishing-filter-close" aria-label="Tutup filter">×</WorkflowClose></header>
            <div className="publishing-filter-grid">
              <label>Client<Select name="client_id" defaultValue={param(p, "client_id")}><option value="">Semua client</option>{clientResult.data?.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</Select></label>
              <label>Platform<Select name="platform" defaultValue={param(p, "platform")}><option value="">Semua platform</option>{platformOptions.map(platform => <option key={platform} value={platform}>{platform}</option>)}</Select></label>
              <label>Status tayang<Select name="publication_status" defaultValue={selectedStatus}><option value="">Semua status</option>{publishingStatuses.map(status => <option key={status} value={status}>{label(status)}</option>)}</Select></label>
              <label>Format konten<Select name="content_type" defaultValue={param(p, "content_type")}><option value="">Semua format</option>{formatOptions.map(format => <option key={format} value={format}>{format}</option>)}</Select></label>
              <label>PIC<Select name="responsible_user_id" defaultValue={param(p, "responsible_user_id")}><option value="">Semua PIC</option>{memberResult.data?.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}</Select></label>
              <label>Dari tanggal<Input type="date" name="from" defaultValue={param(p, "from")} /></label>
              <label>Sampai tanggal<Input type="date" name="to" defaultValue={param(p, "to")} /></label>
              {view === "list" && <label>Urutkan<Select name="sort" defaultValue={sort}><option value="earliest">Tanggal terdekat</option><option value="latest">Tanggal terbaru</option></Select></label>}
            </div>
            <input type="hidden" name="q" value={param(p, "q")} />
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="on" value={param(p, "on")} />
            {view !== "list" && <input type="hidden" name="sort" value={sort} />}
            <footer><Link className="publishing-reset-link" href="/publishing">Reset</Link><Button type="submit" variant="primary">Terapkan</Button></footer>
          </form>
        </details>
      </section>

      <section className={`publishing-calendar-panel${view === "table" || view === "upcoming" || view === "published" || view === "failed" ? " publishing-table-panel" : ""}`} aria-label={view === "table" ? "Database publikasi" : "Kalender tayang"}>
        <header className="publishing-calendar-header">
          <div className="publishing-calendar-navigation">
            <Link className="publishing-nav-arrow" href={move(-1)} aria-label="Periode sebelumnya">←</Link>
            <h2>{period}</h2>
            <Link className="publishing-nav-arrow" href={move(1)} aria-label="Periode berikutnya">→</Link>
            <Link className="publishing-today" href={hrefWith("/publishing", p, { date: dateKey(), page: "1", edit: "", on: "", from: "", to: "" })}>Hari ini</Link>
          </div>
          {!["table", "upcoming", "published", "failed"].includes(view) && <nav className="publishing-view-switcher" aria-label="Tampilan kalender">
            {["month", "week", "day", "list"].map(mode => <Link key={mode} href={hrefWith("/publishing", p, { view: mode, page: "1" })} aria-current={view === mode ? "page" : undefined}>{label(mode)}</Link>)}
          </nav>}
        </header>

          {edit.error && <div className="publishing-calendar-error" role="alert"><strong>Jadwal tidak tersedia.</strong><p>Jadwal ini gagal dibuka.</p><Link className="ui-button" href={hrefWith("/publishing", p, { edit: "" })}>Tutup</Link></div>}
          {invalidDateRange ? <div className="publishing-calendar-error" role="alert"><strong>Rentang tanggal tidak valid.</strong><p>Pastikan tanggal mulai tidak melewati tanggal akhir.</p><Link className="ui-button" href="/publishing">Reset filter</Link></div>
            : result.error || calendarLoadFailed ? <div className="publishing-calendar-error" role="alert">
            <strong>Jadwal tayang gagal dimuat.</strong>
            <p>Terjadi kendala saat mengambil data publikasi. Silakan coba lagi.</p>
          <Link className="ui-button" href={retryHref}>Coba lagi</Link>
        </div>
          : !rows.length && !activeFilters ? <div className="publishing-empty-state">
            <h2>{view === "day" ? "Belum ada publikasi pada tanggal ini." : view === "list" ? "Belum ada jadwal publikasi dalam periode ini." : view === "month" ? "Belum ada jadwal tayang." : "Belum ada publikasi dalam minggu ini."}</h2>
            <p>{view === "month" ? "Buat jadwal publikasi dari konten yang sudah disetujui." : "Tidak ada publikasi terjadwal pada rentang tanggal ini."}</p>
            {!contentResult.error && <WorkflowOpen target="new-schedule">Buat jadwal</WorkflowOpen>}
          </div>
            : !rows.length ? <div className="publishing-empty-state publishing-empty-filtered">
              <h2>{searchTerm ? "Tidak ada hasil pencarian" : "Tidak ada jadwal yang cocok"}</h2>
              <p>{searchTerm ? "Coba kata kunci lain atau sesuaikan filter." : "Coba ubah client, platform, status, format, PIC, atau rentang tanggal."}</p>
              <Link className="ui-button" href="/publishing">Reset filter</Link>
            </div>
              : ["table", "upcoming", "published", "failed"].includes(view) ? <div className="publishing-list-table-wrap"><table className="publishing-list-table publishing-database-table"><thead><tr><th scope="col">Konten</th><th scope="col">Client</th><th scope="col">Tanggal tayang</th><th scope="col">Platform</th><th scope="col">Status</th><th scope="col">PIC</th><th scope="col">Approval</th><th scope="col"><span className="visually-hidden">Detail</span></th></tr></thead><tbody>{rows.map(schedule => { const content = Array.isArray(schedule.contents) ? schedule.contents[0] : schedule.contents; return <tr key={schedule.id}><td><Link href={`/content/${schedule.content_id}`}>{content?.title ?? "Konten"}</Link><small>{contentLabel(schedule.content_id)}</small></td><td>{clients.get(schedule.client_id) ?? "Client"}</td><td>{schedule.scheduled_at ? displayDate(schedule.scheduled_at) : "Belum diatur"}</td><td>{schedule.platform}</td><td><span className={`publishing-status publishing-status-${schedule.publication_status}`}>{label(schedule.publication_status)}</span></td><td>{members.get(schedule.responsible_user_id) ?? "Belum ditentukan"}</td><td>{label(content?.workflow_status ?? "review")}</td><td><Link href={hrefWith("/publishing", p, { edit: schedule.id })}>Buka</Link></td></tr>; })}</tbody></table></div>
              : view === "list" ? <div className="publishing-agenda">
                {[...agendaGroups].map(([day, items]) => <section key={day} className="publishing-agenda-group" aria-labelledby={`agenda-${day}`}>
                  <h3 id={`agenda-${day}`}><time dateTime={day}>{new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}</time></h3>
                  <ol>{items.map(schedule => {
                    const content = Array.isArray(schedule.contents) ? schedule.contents[0] : schedule.contents;
                    return <li key={schedule.id} className="publishing-agenda-item">
                      <time dateTime={schedule.scheduled_at ?? undefined}><strong>{schedule.scheduled_at ? `${new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(schedule.scheduled_at))} WIB` : "-"}</strong><span>{schedule.platform}</span></time>
                      <div>
                        <Link className="publishing-agenda-title" href={`/content/${schedule.content_id}`}>{content?.title ?? "Konten"}</Link>
                        <p>{clients.get(schedule.client_id) ?? "Client"} · {content?.content_type ?? "Format tidak tersedia"} · {contentLabel(schedule.content_id)}</p>
                        <p>PIC: {members.get(schedule.responsible_user_id) ?? "Belum ditentukan"} · Approval: {label(content?.workflow_status ?? "review")}</p>
                      </div>
                      <span className={`publishing-status publishing-status-${schedule.publication_status}`}>{label(schedule.publication_status)}</span>
                      <Link className="publishing-agenda-edit" href={hrefWith("/publishing", p, { edit: schedule.id })}>Lihat detail</Link>
                    </li>;
                  })}</ol>
                </section>)}
              </div> : <PublishingCalendar schedules={rows} start={view === "month" ? calendarStart : start} days={periodsDays} mode={view} clients={clients} members={members} today={dateKey()} monthStart={monthStart} />}

        {result.count !== null && result.count > 0 && !result.error && <nav className="workspace-pagination publishing-pagination" aria-label="Halaman jadwal">
          <span>{result.count} jadwal <span aria-hidden="true">·</span> Halaman {page} dari {pages}</span>
          {page > 1 && <Link href={hrefWith("/publishing", p, { page: String(page - 1) })}>Sebelumnya</Link>}
          {page < pages && <Link href={hrefWith("/publishing", p, { page: String(page + 1) })}>Berikutnya</Link>}
        </nav>}
      </section>

      {!contentResult.error && param(p, "new") === "1" && <details id="new-schedule" className="publishing-drawer" open>
        <summary>Buat jadwal tayang</summary>
        <WorkflowClose target="new-schedule" className="publishing-drawer-backdrop" aria-label="Tutup form jadwal" tabIndex={-1}>Tutup</WorkflowClose>
        <section className="publishing-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="new-schedule-title">
          <header><div><p className="publishing-drawer-eyebrow">SATU KONTEN · BEBERAPA JADWAL</p><h2 id="new-schedule-title">Jadwal baru</h2><p>Pilih konten yang sudah disetujui dan tentukan tanggal tayangnya.</p></div><WorkflowClose target="new-schedule" className="publishing-drawer-close" aria-label="Tutup form jadwal">×</WorkflowClose></header>
          {contents.length ? <ScheduleForm contents={contents} members={memberResult.data ?? []} drawerId="new-schedule" /> : <p className="publishing-empty-error">Belum ada konten yang disetujui. Selesaikan proses review sebelum membuat jadwal.</p>}
        </section>
      </details>}

      {editSchedule && <details id="edit-schedule" className="publishing-drawer" open>
        <summary>Edit jadwal tayang</summary>
        <WorkflowClose target="edit-schedule" className="publishing-drawer-backdrop" aria-label="Tutup detail jadwal" tabIndex={-1}>Tutup</WorkflowClose>
        <section className="publishing-drawer-panel" role="dialog" aria-modal="true" aria-labelledby="edit-schedule-title">
          <header><div><p className="publishing-drawer-eyebrow">DETAIL JADWAL</p><h2 id="edit-schedule-title">Edit jadwal</h2><p>Perubahan hanya berlaku untuk jadwal ini.</p></div><WorkflowClose target="edit-schedule" className="publishing-drawer-close" aria-label="Tutup detail jadwal">×</WorkflowClose></header>
          <dl className="publishing-detail-grid">
            <div><dt>Konten</dt><dd><Link href={`/content/${editSchedule.content_id}`}>{editContent?.title ?? contentLabel(editSchedule.content_id)}</Link></dd></div>
            <div><dt>ID konten</dt><dd>{contentLabel(editSchedule.content_id)}</dd></div>
            <div><dt>Client</dt><dd>{clients.get(editSchedule.client_id) ?? "Client"}</dd></div>
            <div><dt>Jenis konten</dt><dd>{editContent?.content_type ?? "-"}</dd></div>
            <div><dt>Status approval</dt><dd>{label(editContent?.workflow_status ?? "review")}</dd></div>
            <div><dt>Platform</dt><dd>{editSchedule.platform}</dd></div>
            <div><dt>Tanggal tayang</dt><dd>{displayDate(editSchedule.scheduled_at)}</dd></div>
            <div><dt>Waktu tayang</dt><dd>{editSchedule.scheduled_at ? `${new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }).format(new Date(editSchedule.scheduled_at))} WIB` : "Belum ditentukan"}</dd></div>
            <div><dt>Status</dt><dd><span className={`publishing-status publishing-status-${editSchedule.publication_status}`}>{label(editSchedule.publication_status)}</span></dd></div>
            <div><dt>PIC utama</dt><dd>{members.get(editSchedule.responsible_user_id) ?? "Belum ditentukan"}</dd></div>
            {editSchedule.published_at && <div><dt>Terkonfirmasi tayang</dt><dd>{displayDate(editSchedule.published_at)}</dd></div>}
            <div className="publishing-detail-wide"><dt>Catatan</dt><dd>{editSchedule.notes || "Tidak ada catatan."}</dd></div>
            <div><dt>URL postingan</dt><dd>{editSchedule.post_url ? <a href={editSchedule.post_url} target="_blank" rel="noreferrer">Buka postingan</a> : "Belum tayang"}</dd></div>
          </dl>
          <p className="publishing-detail-note">Status approval terpisah dari status publikasi. Catat “Sudah tayang” hanya setelah publikasi dikonfirmasi secara manual atau melalui integrasi.</p>
          {!["published", "cancelled"].includes(editSchedule.publication_status) && <div className="publishing-detail-actions" aria-label="Tindakan status publikasi">
            <form action={markPublishingSchedule.bind(null, editSchedule.id, "published")}><input type="hidden" name="return_to" value="/publishing" /><WorkflowSubmit confirm="Konfirmasi bahwa konten ini benar-benar sudah tayang?">Tandai sudah tayang</WorkflowSubmit></form>
            {editSchedule.publication_status !== "failed" && <form action={markPublishingSchedule.bind(null, editSchedule.id, "failed")}><input type="hidden" name="return_to" value="/publishing" /><WorkflowSubmit confirm="Tandai publikasi ini gagal?">Tandai gagal</WorkflowSubmit></form>}
          </div>}
          <ScheduleForm contents={contents} members={memberResult.data ?? []} schedule={editSchedule} drawerId="edit-schedule" />
          <section className="publishing-history" aria-labelledby="publishing-history-title">
            <h3 id="publishing-history-title">Riwayat perubahan</h3>
            {history.error ? <p role="alert">Riwayat jadwal gagal dimuat. Coba muat ulang halaman.</p>
              : historyItems.length ? <ol>{historyItems.map(item => <li key={item.id}>
                <time dateTime={item.changed_at}>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(item.changed_at))} WIB</time>
                <span>{members.get(item.changed_by ?? "") ?? "Anggota workspace"}</span>
                <p>{item.changes.join(" · ")}</p>
              </li>)}</ol> : <p>Belum ada perubahan pada jadwal ini.</p>}
          </section>
        </section>
      </details>}
    </div>
  </WorkspaceShell>;
}
