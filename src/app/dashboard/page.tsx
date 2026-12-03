import { connection } from "next/server";
import Link from "next/link";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";

const contentStages = [
  ["idea", "Ide konten"], ["in_production", "Dalam produksi"],
  ["internal_review", "Review tim"], ["client_review", "Review client"],
  ["approved", "Siap tayang"], ["published", "Sudah tayang"],
] as const;
const taskStatus = { todo: "Belum mulai", in_progress: "Sedang dikerjakan", review: "Ditinjau", done: "Selesai" };
const number = (value: number | null | undefined) => value == null ? "-" : new Intl.NumberFormat("id-ID").format(value);
const dateOptions: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeZone: "Asia/Jakarta" };
const dateKey = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
const formatDate = (value: string) => new Intl.DateTimeFormat("id-ID", dateOptions).format(new Date(`${value}T00:00:00+07:00`));

async function measureDashboardQueries<T>(operation: string, run: () => Promise<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    if (process.env.NODE_ENV === "development") {
      console.info(`[perf] ${JSON.stringify({
        route: "dashboard",
        operation,
        durationMs: Number((performance.now() - startedAt).toFixed(1)),
      })}`);
    }
  }
}

export default async function DashboardPage() {
  await connection();
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;

  const now = new Date();
  const today = dateKey(now);
  const ahead = new Date(`${today}T00:00:00+07:00`);
  ahead.setDate(ahead.getDate() + 14);
  const upcomingEnd = dateKey(ahead);
  const hour = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Jakarta", hour: "numeric", hour12: false }).format(now));
  const greeting = hour < 12 ? "Selamat pagi" : hour < 18 ? "Selamat siang" : "Selamat malam";
  const todayLabel = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: "Asia/Jakarta" }).format(now);

  const [clientsCount, approvalsCount,
    overdueResult, todayResult, upcomingResult, priorityResult, clientsResult, contentsResult,
    stageResults,
    taskActivityResult, approvalsActivityResult, newClientsResult, performanceResult,
    totalClientsResult, activeContentResult, upcomingSchedulesResult] = await measureDashboardQueries("independent-query-wave", () => Promise.all([
    ctx.supabase.from("clients").select("id", { count: "exact", head: true }).eq("status", "active"),
    ctx.supabase.from("content_approvals").select("id", { count: "exact", head: true }).eq("approval_status", "pending"),
    ctx.supabase.from("tasks").select("id,title,client_id,assigned_to,due_date,status,priority", { count: "exact" }).is("archived_at", null).neq("status", "done").neq("status", "cancelled").lt("due_date", today).order("due_date").limit(5),
    ctx.supabase.from("tasks").select("id,title,client_id,assigned_to,due_date,status,priority").is("archived_at", null).neq("status", "done").neq("status", "cancelled").eq("due_date", today).order("priority", { ascending: false }).limit(5),
    ctx.supabase.from("tasks").select("id,title,client_id,assigned_to,due_date,status,priority").is("archived_at", null).neq("status", "done").neq("status", "cancelled").gt("due_date", today).lte("due_date", upcomingEnd).order("due_date").limit(5),
    ctx.supabase.from("tasks").select("id,title,client_id,assigned_to,due_date,status,priority").is("archived_at", null).neq("status", "done").neq("status", "cancelled").in("priority", ["high", "urgent"]).order("due_date", { ascending: true, nullsFirst: false }).limit(5),
    ctx.supabase.from("clients").select("id,brand_name,status,created_at").eq("status", "active").order("created_at", { ascending: false }).limit(5),
    ctx.supabase.from("contents").select("id,title,client_id,workflow_status,updated_at").is("deleted_at", null).order("updated_at", { ascending: false }).limit(20),
    Promise.all(contentStages.map(([status]) => ctx.supabase.from("contents").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("workflow_status", status))),
    ctx.supabase.from("task_activity_logs").select("id,task_id,action,created_at,new_value").order("created_at", { ascending: false }).limit(8),
    ctx.supabase.from("content_approval_history").select("id,approval_id,new_status,created_at").order("created_at", { ascending: false }).limit(5),
    ctx.supabase.from("clients").select("id,brand_name,created_at").order("created_at", { ascending: false }).limit(5),
    ctx.supabase.rpc("get_performance_summary", { p_client_id: null, p_platform: null, p_period_start: null, p_period_end: null, p_content_type: null }),
    ctx.supabase.from("clients").select("id", { count: "exact", head: true }).is("deleted_at", null),
    ctx.supabase.from("contents").select("id", { count: "exact", head: true }).is("deleted_at", null).in("workflow_status", ["planned", "idea", "brief", "in_production", "production", "review", "internal_review", "client_review", "revision", "approved"]),
    ctx.supabase.from("content_schedules").select("id,content_id,client_id,platform,scheduled_at", { count: "exact" }).eq("publication_status", "scheduled").not("scheduled_at", "is", null).gte("scheduled_at", now.toISOString()).order("scheduled_at").limit(6),
  ]));
  const scheduledContentIds = [...new Set((upcomingSchedulesResult.data ?? []).map(row => row.content_id))];
  const scheduledClientIds = [...new Set((upcomingSchedulesResult.data ?? []).map(row => row.client_id))];
  const contentRows = contentsResult.data ?? [];
  const recentContentRows = contentRows.slice(0, 5);
  const stageCounts = new Map(contentStages.map(([status], index) => [status, stageResults[index].count ?? 0]));
  const taskIds = [...new Set([...(overdueResult.data ?? []), ...(todayResult.data ?? []), ...(upcomingResult.data ?? []), ...(priorityResult.data ?? [])].map(task => task.id))];
  const clientIds = [...new Set([...(overdueResult.data ?? []), ...(todayResult.data ?? []), ...(upcomingResult.data ?? []), ...(priorityResult.data ?? []), ...(clientsResult.data ?? []), ...contentRows].flatMap(row => "client_id" in row && row.client_id ? [row.client_id] : []))];
  const contentIds = [...new Set([...(taskActivityResult.data ?? []).map(row => row.task_id), ...(approvalsActivityResult.data ?? []).map(row => row.approval_id)])];
  const [
    { data: scheduledContents },
    { data: scheduledClients },
    { data: members, error: membersError },
    { data: clientPackages, error: packagesError },
    { data: activityTasks, error: activityTasksError },
    { data: approvals, error: approvalsError },
    { data: clients, error: clientsError },
  ] = await measureDashboardQueries("dependent-query-wave", () => Promise.all([
    scheduledContentIds.length ? ctx.supabase.from("contents").select("id,title").in("id", scheduledContentIds).is("deleted_at", null) : Promise.resolve({ data: [], error: null }),
    scheduledClientIds.length ? ctx.supabase.from("clients").select("id,brand_name").in("id", scheduledClientIds).is("deleted_at", null) : Promise.resolve({ data: [], error: null }),
    ctx.supabase.from("agency_members").select("id,full_name").eq("is_active", true).limit(200),
    clientIds.length ? ctx.supabase.from("client_packages").select("id,client_id,package_name_snapshot,start_date,end_date,status").in("client_id", clientIds).eq("status", "active").order("start_date", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
    taskIds.length ? ctx.supabase.from("tasks").select("id,title").in("id", taskIds).limit(50) : Promise.resolve({ data: [], error: null }),
    contentIds.length ? ctx.supabase.from("content_approvals").select("id,content_id").in("id", contentIds).limit(50) : Promise.resolve({ data: [], error: null }),
    clientIds.length ? ctx.supabase.from("clients").select("id,brand_name").in("id", clientIds).limit(100) : Promise.resolve({ data: [], error: null }),
  ]));
  const scheduledTitleById = new Map((scheduledContents ?? []).map(row => [row.id, row.title]));
  const scheduledClientById = new Map((scheduledClients ?? []).map(row => [row.id, row.brand_name]));
  const clientsById = new Map((clients ?? []).map(row => [row.id, row.brand_name]));
  const packagesByClient = new Map<string, NonNullable<typeof clientPackages>[number]>();
  for (const item of clientPackages ?? []) if (!packagesByClient.has(item.client_id)) packagesByClient.set(item.client_id, item);
  const membersById = new Map((members ?? []).map(row => [row.id, row.full_name]));
  const tasksById = new Map((activityTasks ?? []).map(row => [row.id, row.title]));
  const approvalContent = new Map((approvals ?? []).map(row => [row.id, row.content_id]));
  const contentById = new Map(contentRows.map(row => [row.id, row]));
  const taskError = [overdueResult.error, todayResult.error, upcomingResult.error, priorityResult.error, taskActivityResult.error, activityTasksError].some(Boolean);
  const clientError = [clientsResult.error, packagesError, clientsError, newClientsResult.error].some(Boolean);
  const contentError = Boolean(contentsResult.error || approvalsError || membersError);
  const dateTime = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(value));
  const activities = [
    ...(newClientsResult.data ?? []).map(row => ({ id: `client-${row.id}`, at: row.created_at, label: `Client baru · ${row.brand_name}`, href: "/clients" })),
    ...recentContentRows.map(row => ({ id: `content-${row.id}`, at: row.updated_at, label: `Konten diperbarui · ${row.title}`, href: "/content" })),
    ...(taskActivityResult.data ?? []).map(row => ({ id: `task-${row.id}`, at: row.created_at, label: `${row.action === "task_created" ? "Task dibuat" : row.action === "status_changed" ? "Status task berubah" : "Task diperbarui"} · ${tasksById.get(row.task_id) ?? "Task"}`, href: tasksById.has(row.task_id) ? `/tasks?${new URLSearchParams({ q: tasksById.get(row.task_id)! })}` : "/tasks" })),
    ...(approvalsActivityResult.data ?? []).map(row => { const contentId = approvalContent.get(row.approval_id); return { id: `approval-${row.id}`, at: row.created_at, label: `Approval diperbarui · ${contentById.get(contentId ?? "")?.title ?? "Konten"}`, href: "/content" }; }),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  const performanceRow = performanceResult.data as Record<string, unknown> | null;

  return <WorkspaceShell title="Ringkasan studio" section="Studio / Ringkasan" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="dashboard-page dashboard-v2">
      <header className="dashboard-intro dashboard-v2-intro">
        <div><p className="page-kicker">{greeting}, {ctx.member.full_name.split(/\s+/)[0]}</p></div>
        <time dateTime={today}>{todayLabel}</time>
      </header>
      {(clientsCount.error || approvalsCount.error || totalClientsResult.error || activeContentResult.error || upcomingSchedulesResult.error || stageResults.some(result => result.error) || contentError || taskError || clientError || performanceResult.error || taskActivityResult.error || approvalsActivityResult.error) && <p className="dashboard-data-note" role="status">Beberapa ringkasan gagal dimuat. Muat ulang halaman.</p>}

      <section className="dashboard-kpis dashboard-v2-kpis" aria-label="Ringkasan workspace">
        <Kpi label="Semua client" value={totalClientsResult.error ? null : totalClientsResult.count} href="/clients" />
        <Kpi label="Client aktif" value={clientsCount.error ? null : clientsCount.count} href="/clients?status=active" />
        <Kpi label="Konten aktif" value={activeContentResult.error ? null : activeContentResult.count} href="/content" />
        <Kpi label="Menunggu approval" value={approvalsCount.error ? null : approvalsCount.count} href="/approval" />
        <Kpi label="Jadwal tayang" value={upcomingSchedulesResult.error ? null : upcomingSchedulesResult.count} href="/publishing" />
        <Kpi label="Task terlambat" value={overdueResult.error ? null : overdueResult.count} href="/tasks?deadline=overdue" />
      </section>

      <div className="dashboard-primary-grid dashboard-v2-grid">
        <section className="dashboard-panel" aria-labelledby="attention-title"><Heading id="attention-title" title="Task yang perlu ditangani" detail="" href="/tasks" link="Lihat semua" />
          {taskError ? <Empty>Task gagal dimuat. Muat ulang halaman.</Empty> : <div className="dashboard-task-groups">{[["Terlambat", overdueResult.data], ["Deadline hari ini", todayResult.data], ["Dua minggu ke depan", upcomingResult.data], ["Prioritas tinggi", priorityResult.data]].map(([title, rows]) => <div className="dashboard-task-group" key={title as string}><h3>{title as string}</h3>{(rows as NonNullable<typeof overdueResult.data>)?.length ? <ul className="dashboard-deadline-list">{(rows as NonNullable<typeof overdueResult.data>).map(task => <li key={task.id}><div><Link href={`/tasks/${task.id}/edit`}>{task.title}</Link><small>{task.client_id ? clientsById.get(task.client_id) ?? "Client" : "Tim internal"} · {task.assigned_to ? membersById.get(task.assigned_to) ?? "PIC" : "Belum ada PIC"} · {taskStatus[task.status as keyof typeof taskStatus] ?? task.status} · {task.priority}</small></div><time>{task.due_date ? formatDate(task.due_date) : "Tanpa deadline"}</time></li>)}</ul> : <p className="dashboard-inline-empty">Tidak ada task.</p>}</div>)}</div>}
        </section>
        <section className="dashboard-panel" aria-labelledby="content-title"><Heading id="content-title" title="Status konten" detail="" href="/content" link="Semua konten" />
          {contentsResult.error || stageResults.some(result => result.error) ? <Empty>Ringkasan konten belum bisa dimuat.</Empty> : <ul className="dashboard-stage-list">{contentStages.map(([key, label]) => <li key={key}><span>{label}</span><strong>{number(stageCounts.get(key) ?? 0)}</strong></li>)}</ul>}
        </section>
      </div>

      <div className="dashboard-primary-grid dashboard-v2-grid dashboard-v2-lower">
        <section className="dashboard-panel" aria-labelledby="activity-title"><Heading id="activity-title" title="Aktivitas terakhir" detail="" href="/tasks" link="Lihat aktivitas" />
          {activities.length ? <ul className="dashboard-activity-list">{activities.map(item => <li key={item.id}><Link href={item.href}>{item.label}</Link><time dateTime={item.at}>{dateTime(item.at)}</time></li>)}</ul> : <Empty>{taskActivityResult.error || approvalsActivityResult.error || contentError || clientError ? "Aktivitas gagal dimuat. Muat ulang halaman." : "Belum ada aktivitas tercatat."}</Empty>}
        </section>
        <section className="dashboard-panel" aria-labelledby="clients-title"><Heading id="clients-title" title="Client aktif" detail="" href="/clients" link="Semua client" />
          {clientError ? <Empty>Data client belum bisa dimuat. Coba lagi sebentar.</Empty> : clientsResult.data?.length ? <ul className="dashboard-client-list">{clientsResult.data.map(client => { const service = packagesByClient.get(client.id); return <li key={client.id}><Link href="/clients"><strong>{client.brand_name}</strong><span>{client.status === "active" ? "Aktif" : client.status} · {service?.package_name_snapshot ?? "Paket belum diatur"}</span><small>{service ? `${formatDate(service.start_date)} – ${service.end_date ? formatDate(service.end_date) : "Masih berjalan"}` : "Periode layanan belum diatur"}</small></Link></li>; })}</ul> : <Empty>Belum ada client aktif.</Empty>}
        </section>
      </div>

      <div className="dashboard-primary-grid dashboard-v2-grid dashboard-v2-lower">
        <section className="dashboard-panel" aria-labelledby="content-activity-title"><Heading id="content-activity-title" title="Konten terbaru" detail="" href="/content" link="Semua konten" />
          {contentsResult.error || clientsError ? <Empty>Konten gagal dimuat. Muat ulang halaman.</Empty> : recentContentRows.length ? <ul className="dashboard-activity-list">{recentContentRows.map(item => <li key={item.id}><div><Link href={`/content/${item.id}`}>{item.title}</Link><small>{clientsById.get(item.client_id) ?? "Client"} · {item.workflow_status.replaceAll("_", " ")}</small></div><time dateTime={item.updated_at}>{dateTime(item.updated_at)}</time></li>)}</ul> : <Empty>Belum ada konten.</Empty>}
        </section>
        <section className="dashboard-panel" aria-labelledby="schedule-title"><Heading id="schedule-title" title="Jadwal tayang" detail="" href="/publishing" link="Buka kalender" />
          {upcomingSchedulesResult.error ? <Empty>Jadwal gagal dimuat. Muat ulang halaman.</Empty> : upcomingSchedulesResult.data?.length ? <ul className="dashboard-activity-list">{upcomingSchedulesResult.data.map(item => <li key={item.id}><div><Link href={`/content/${item.content_id}`}>{scheduledTitleById.get(item.content_id) ?? "Konten"}</Link><small>{scheduledClientById.get(item.client_id) ?? "Client"} · {item.platform}</small></div><time dateTime={item.scheduled_at!}>{dateTime(item.scheduled_at!)}</time></li>)}</ul> : <Empty>Belum ada jadwal tayang.</Empty>}
        </section>
      </div>

      <section className="dashboard-panel" aria-labelledby="performance-title"><Heading id="performance-title" title="Performa" detail="" href="/performance" link="Lihat performa" />
        {performanceResult.error ? <Empty>Data performa gagal dimuat. Muat ulang halaman.</Empty> : performanceRow && Number(performanceRow.snapshot_count) > 0 ? <><div className="dashboard-performance-metrics">{([["Jangkauan", performanceRow.reach], ["Impresi", performanceRow.impressions], ["Interaksi", performanceRow.interactions]] as const).map(([label, value]) => <div key={label}><span>{label}</span><strong>{number(typeof value === "number" ? value : value == null ? null : Number(value))}</strong></div>)}</div><p className="dashboard-best-content">Belum ada data konten teratas.</p></> : <Empty>Belum ada data performa.</Empty>}
      </section>
    </div>
  </WorkspaceShell>;
}

function Kpi({ label, value, href }: { label: string; value: number | null; href: string }) { return <Link className="dashboard-kpi" href={href}><span>{label}</span><strong>{number(value)}</strong></Link>; }
function Heading({ id, title, detail, href, link }: { id: string; title: string; detail: string; href: string; link: string }) { return <div className="dashboard-panel-heading"><div><h2 id={id}>{title}</h2>{detail && <p>{detail}</p>}</div><Link href={href}>{link}</Link></div>; }
function Empty({ children }: { children: React.ReactNode }) { return <p className="dashboard-inline-empty">{children}</p>; }
