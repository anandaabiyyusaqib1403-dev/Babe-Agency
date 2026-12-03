import { headers } from "next/headers";
import Link from "next/link";
import { Button, EmptyState, Input, Select } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";
import { TaskForm } from "@/components/task-form";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { archiveTaskAction, createTaskAction, updateReminderPreferencesAction, updateTaskStatusAction } from "@/app/actions/operational-actions";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";
import { buildWeeklyPlannerHref } from "@/lib/weekly-planner-navigation";

const statuses: Record<string, string> = { todo: "Belum mulai", in_progress: "Sedang dikerjakan", review: "Ditinjau", done: "Selesai", cancelled: "Dibatalkan" };
const priorityNames: Record<string, string> = { low: "Rendah", medium: "Normal", high: "Tinggi", urgent: "Mendesak" };

type TaskSummaryStatus = "todo" | "in_progress" | "review" | "done";
type TaskManagementSummary = {
  total: number;
  todo: number;
  in_progress: number;
  review: number;
  done: number;
  overdue: number;
  workload: {
    member_id: string;
    full_name: string;
    active_count: number;
    in_progress_count: number;
    completed_count: number;
    overdue_count: number;
  }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isTaskManagementSummary(value: unknown): value is TaskManagementSummary {
  return isRecord(value)
    && isCount(value.total)
    && isCount(value.todo)
    && isCount(value.in_progress)
    && isCount(value.review)
    && isCount(value.done)
    && isCount(value.overdue)
    && Array.isArray(value.workload)
    && value.workload.every(member => isRecord(member)
      && typeof member.member_id === "string"
      && typeof member.full_name === "string"
      && isCount(member.active_count)
      && isCount(member.in_progress_count)
      && isCount(member.completed_count)
      && isCount(member.overdue_count));
}

function isLocalDevelopment(host: string | null) {
  if (process.env.NODE_ENV !== "development" || !host) return false;
  const hostname = host.startsWith("[") ? host.slice(1, host.indexOf("]")) : host.split(":")[0];
  return ["localhost", "127.0.0.1", "::1"].includes(hostname);
}

async function measure<T>(operation: string, enabled: boolean, run: () => T | PromiseLike<T>): Promise<T> {
  const startedAt = performance.now();
  try {
    return await run();
  } finally {
    if (enabled) {
      console.info(`[perf] ${JSON.stringify({
        route: "/tasks",
        operation,
        durationMs: Number((performance.now() - startedAt).toFixed(1)),
      })}`);
    }
  }
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Temporary local diagnostics: remove the timing helpers and call sites after collecting samples.
  const routeStartedAt = performance.now();
  const perfEnabled = isLocalDevelopment((await headers()).get("host"));
  const ctx = await measure("workspace.context", perfEnabled, () => getActiveWorkspaceContext());
  if (!ctx) return <SetupNotice />;
  const params = await searchParams;
  const one = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const filterStatus = one("status");
  const filterPriority = one("priority");
  const filterAssigned = one("assigned_to");
  const filterClient = one("client_id");
  const weeklyPlannerHref = buildWeeklyPlannerHref(filterClient);
  const filterDeadline = one("deadline");
  const requestedView = one("view");
  const createTaskOpen = one("newTask") === "1";
  const query = one("q").slice(0, 100);
  const page = Math.max(1, Math.min(200, Number(one("page")) || 1));
  const todayParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = `${todayParts.find(part=>part.type==="year")?.value}-${todayParts.find(part=>part.type==="month")?.value}-${todayParts.find(part=>part.type==="day")?.value}`;
  const upcomingEnd = new Date(new Date(`${today}T00:00:00.000Z`).getTime() + 14 * 86400000).toISOString().slice(0, 10);
  let taskQuery = ctx.supabase.from("tasks").select("id,title,category,client_id,content_id,assigned_to,priority,status,due_date,reminder_enabled,created_at", { count: "exact" }).is("archived_at", null).order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
  if (filterStatus && filterStatus in statuses) taskQuery = taskQuery.eq("status", filterStatus);
  if (["low", "medium", "high", "urgent"].includes(filterPriority)) taskQuery = taskQuery.eq("priority", filterPriority);
  if (filterAssigned === "me") taskQuery = taskQuery.eq("assigned_to", ctx.user.id);
  else if (filterAssigned) taskQuery = taskQuery.eq("assigned_to", filterAssigned);
  if (filterClient) taskQuery = taskQuery.eq("client_id", filterClient);
  if (filterDeadline === "overdue") taskQuery = taskQuery.lt("due_date", today).neq("status", "done");
  if (filterDeadline === "upcoming") taskQuery = taskQuery.gte("due_date", today).lte("due_date", upcomingEnd).neq("status", "done");
  if (query) taskQuery = taskQuery.ilike("title", `%${query}%`);
  taskQuery = taskQuery.range((page - 1) * 50, page * 50 - 1);
  const [{ data: tasks, count, error }, { data: clients }, { data: members }, { data: contents }, { data: preferences }, { data: userPreferences }, { data: taskSummaryData, error: taskSummaryError }] = await Promise.all([
    measure("query.tasks.main", perfEnabled, () => taskQuery),
    measure("query.clients.options", perfEnabled, () => ctx.supabase.from("clients").select("id,brand_name").order("brand_name").limit(100)),
    measure("query.members.options", perfEnabled, () => ctx.supabase.from("agency_members").select("id,full_name,email").eq("is_active", true).order("full_name").limit(100)),
    measure("query.contents.options", perfEnabled, () => ctx.supabase.from("contents").select("id,title,client_id").order("created_at", { ascending: false }).limit(100)),
    measure("query.task_notification_preferences", perfEnabled, () => ctx.supabase.from("task_notification_preferences").select("email_enabled,reminder_offsets_days").eq("member_id",ctx.user.id).maybeSingle()),
    measure("query.user_preferences", perfEnabled, () => ctx.supabase.from("user_preferences").select("default_task_view").eq("member_id", ctx.user.id).maybeSingle()),
    measure("query.tasks.summary", perfEnabled, () => ctx.supabase.rpc("get_task_management_summary", { p_today: today })),
  ]);
  const view = requestedView === "board" || (!requestedView && userPreferences?.default_task_view === "board") ? "board" : "table";
  const taskSummary = isTaskManagementSummary(taskSummaryData) ? taskSummaryData : null;
  const taskSummaryUnavailable = Boolean(taskSummaryError || !taskSummary);
  const taskIds=(tasks??[]).map(task=>task.id);
  const { data: reminderEvents }=taskIds.length
    ? await measure("query.task_reminder_events", perfEnabled, () => ctx.supabase.from("task_reminder_events").select("task_id,status").in("task_id",taskIds))
    : { data: [] };
  const clientNames = new Map((clients ?? []).map(client => [client.id, client.brand_name]));
  const selectedClientName = filterClient ? clientNames.get(filterClient) : undefined;
  const memberNames = new Map((members ?? []).map(member => [member.id, member.full_name]));
  const contentTitles = new Map((contents ?? []).map(content => [content.id, content.title]));
  const filters = new URLSearchParams();
  for (const key of ["status", "priority", "assigned_to", "client_id", "deadline", "q", "view"]) if (one(key)) filters.set(key, one(key));
  const returnTo = filters.toString() ? `/tasks?${filters.toString()}` : "/tasks";
  const createTaskParams = new URLSearchParams(filters);
  createTaskParams.set("newTask", "1");
  const createTaskHref = `/tasks?${createTaskParams.toString()}#create-task`;
  const tableHrefParams = new URLSearchParams(filters);
  tableHrefParams.set("view", "table");
  tableHrefParams.delete("page");
  const boardHrefParams = new URLSearchParams(filters);
  boardHrefParams.set("view", "board");
  boardHrefParams.delete("page");
  const taskDetailHref = (taskId: string) => `/tasks/${taskId}?return_to=${encodeURIComponent(returnTo)}`;
  const taskEditHref = (taskId: string) => `/tasks/${taskId}/edit?return_to=${encodeURIComponent(returnTo)}`;
  const nextHref = `/tasks?${new URLSearchParams([...filters, ["page", String(page + 1)]]).toString()}`;
  const priorHref = `/tasks?${new URLSearchParams([...filters, ["page", String(page - 1)]]).toString()}`;
  const membersList = (members ?? []).map(member => ({ id: member.id, label: member.email ? `${member.full_name} (${member.email})` : member.full_name }));

  const summaryCount = (status?: TaskSummaryStatus) => status ? taskSummary?.[status] ?? null : taskSummary?.total ?? null;
  const summaryMetrics = [
    ["all", "Semua tugas", summaryCount()],
    ["todo", "Belum mulai", summaryCount("todo")],
    ["progress", "Sedang dikerjakan", summaryCount("in_progress")],
    ["review", "Ditinjau", summaryCount("review")],
    ["done", "Selesai", summaryCount("done")],
    ["overdue", "Terlambat", taskSummary?.overdue ?? null],
  ] as const;
  const hasTaskFilters = Boolean(query || filterStatus || filterPriority || filterAssigned || filterDeadline);
  const workloadByMember = new Map((taskSummary?.workload ?? []).map(member => [member.member_id, member]));

  const pageElement = <WorkspaceShell title="Tugas" section="Ruang kerja / Tugas" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page management-page task-management-page">
      <header className="workspace-page-intro management-intro task-page-intro"><div className="task-page-intro-copy">{selectedClientName && <span className="task-client-context">Klien: <strong>{selectedClientName}</strong></span>}<p>Atur pekerjaan, penanggung jawab, dan tenggat waktu.</p></div><div className="task-page-actions"><Link className="button" href={weeklyPlannerHref}>Weekly Work Planner</Link><Link className="ui-button ui-button-primary" href={createTaskHref}>+ Tambah tugas</Link></div></header>
      {taskSummaryUnavailable && <p role="alert">Ringkasan tugas dan beban kerja tim belum bisa dimuat. Coba muat ulang halaman.</p>}
      <section className="management-summary" aria-label="Ringkasan tugas">{summaryMetrics.map(([key, label, value]) => <div className={`management-metric task-summary-metric task-summary-${key}`} key={key}><span>{label}</span><strong>{value ?? "-"}</strong></div>)}</section>
    <div className="workspace-section">
      <details id="create-task" className="workspace-panel" open={createTaskOpen}>
        <summary className="workspace-summary">Formulir tugas</summary>
        <div className="workspace-form-wrap"><TaskForm action={createTaskAction} clients={(clients ?? []).map(client => ({ id: client.id, label: client.brand_name }))} contents={(contents ?? []).map(content => ({ id: content.id, label: content.title, clientId: content.client_id }))} members={membersList} values={selectedClientName ? { category: "client_task", client_id: filterClient } : undefined} returnTo={returnTo} submitLabel="Simpan tugas" /></div>
      </details>
      <details className="workspace-panel"><summary className="workspace-summary">Pengingat melalui email</summary><div className="workspace-form-wrap"><form action={updateReminderPreferencesAction} className="workspace-section">
        <label className="checkbox-line"><input type="checkbox" name="email_enabled" defaultChecked={preferences?.email_enabled ?? true}/> Kirim pengingat ke email kerja saya{ctx.member.email ? ` (${ctx.member.email})` : " (email belum diatur)"}</label>
        <p className="workspace-note">Pengingat dijadwalkan 3 hari dan 1 hari sebelum tenggat, serta pada hari tenggat pukul 09.00 WIB.</p>
        <Button type="submit">Simpan pengaturan</Button>
        <p className="workspace-note">Pengingat masuk ke antrean pengiriman. Statusnya dapat dilihat di riwayat otomatisasi atau folder Email Terkirim di Gmail.</p>
      </form></div></details>
      <div className="workspace-panel task-filter-panel">
        <div className="task-filter-heading"><div><h2>Temukan tugas</h2><p>Cari dan saring berdasarkan status, prioritas, PIC, klien, atau tenggat.</p></div><span className="task-result-count">{count ?? "-"} hasil</span></div>
        <div className="task-view-switch"><Link className={view === "table" ? "task-view-active" : ""} href={`/tasks?${tableHrefParams.toString()}`}>Tabel</Link><Link className={view === "board" ? "task-view-active" : ""} href={`/tasks?${boardHrefParams.toString()}`}>Papan</Link></div>
        <form className="workspace-toolbar workspace-filter task-filter-form" action="/tasks" method="get" role="search">
        <input type="hidden" name="view" value={view} />
        <label>Cari<Input type="search" name="q" defaultValue={query} placeholder="Nama tugas" /></label>
        <label>Status<Select name="status" defaultValue={filterStatus}><option value="">Semua status</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
        <label>Prioritas<Select name="priority" defaultValue={filterPriority}><option value="">Semua prioritas</option>{["low", "medium", "high", "urgent"].map(item => <option key={item} value={item}>{priorityNames[item]}</option>)}</Select></label>
        <label>Penanggung jawab<Select name="assigned_to" defaultValue={filterAssigned}><option value="">Semua penanggung jawab</option><option value="me">Tugas saya</option>{membersList.map(member => <option key={member.id} value={member.id}>{member.label}</option>)}</Select></label>
        <label>Klien<Select name="client_id" defaultValue={filterClient}><option value="">Semua klien</option>{(clients ?? []).map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</Select></label>
        <label>Tenggat waktu<Select name="deadline" defaultValue={filterDeadline}><option value="">Semua tenggat</option><option value="upcoming">14 hari ke depan</option><option value="overdue">Terlambat</option></Select></label>
        <Button type="submit">Terapkan</Button><Link href="/tasks" className="button button-quiet">Hapus filter</Link>
      </form></div>
      {error ? <p role="alert">Daftar tugas belum bisa dimuat. Coba muat ulang halaman.</p> : tasks?.length ? view === "board" ? <section className="task-board" aria-label="Tugas berdasarkan status" tabIndex={0}>{[["todo", "Belum mulai"], ["in_progress", "Sedang dikerjakan"], ["review", "Ditinjau"], ["done", "Selesai"]].map(([status, label]) => <div className="task-board-column" key={status}><h2>{label}<span>{tasks.filter(task => task.status === status).length}</span></h2>{tasks.filter(task => task.status === status).map(task => <article className="task-board-card" key={task.id}><Link href={taskDetailHref(task.id)}><strong>{task.title}</strong></Link><small>{clientNames.get(task.client_id) ?? "Tim internal"} · {memberNames.get(task.assigned_to) ?? "Belum ada penanggung jawab"}</small><div><span className={`task-priority task-priority-${task.priority}`}>{priorityNames[task.priority]}</span><span className={task.due_date && task.due_date < today && task.status !== "done" ? "task-overdue" : ""}>{task.due_date ?? "Tanpa tenggat"}</span></div><form action={updateTaskStatusAction.bind(null, task.id)}><Select name="status" defaultValue={task.status} aria-label={`Status tugas ${task.title}`}>{Object.entries(statuses).map(([value, name]) => <option value={value} key={value}>{name}</option>)}</Select><Button type="submit">Simpan perubahan</Button></form></article>)}</div>)}</section> : <div className="workspace-panel management-table-panel"><div className="workspace-panel-header"><div><h2>Daftar tugas</h2><p>{count ?? 0} tugas · Halaman {page} dari {Math.max(1, Math.ceil((count ?? 0) / 50))}</p></div></div><div className="workspace-table-wrap" role="region" aria-label="Daftar tugas. Geser ke samping untuk melihat semua kolom." tabIndex={0}><table className="workspace-table task-table">
        <thead><tr><th scope="col">Tugas</th><th scope="col">Klien</th><th scope="col">Kategori</th><th scope="col">Penanggung jawab</th><th scope="col">Prioritas</th><th scope="col">Tenggat waktu</th><th scope="col">Status</th><th scope="col">Pengingat</th><th scope="col">Aksi</th></tr></thead>
        <tbody>{tasks.map(task => {
          const isOverdue = task.due_date && task.due_date < today && task.status !== "done";
          return <tr key={task.id}>
            <td><Link className="workspace-primary-link" href={taskDetailHref(task.id)}><strong>{task.title}</strong></Link>{task.content_id && <small className="task-secondary">Konten: {contentTitles.get(task.content_id) ?? "Konten terkait"}</small>}</td>
            <td>{clientNames.get(task.client_id) ?? "Tim internal"}</td><td>{task.category === "agency_task" ? "Agency" : "Klien"}</td><td>{memberNames.get(task.assigned_to) ?? "Belum ada penanggung jawab"}</td><td>{priorityNames[task.priority]}</td>
            <td className={isOverdue ? "task-overdue" : ""}>{task.due_date ? <>{isOverdue && <span className="sr-only">Terlambat: </span>}{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(`${task.due_date}T00:00:00+07:00`))}{isOverdue && <small className="task-secondary">Terlambat</small>}</> : "Tanpa tenggat"}</td>
            <td><form action={updateTaskStatusAction.bind(null, task.id)} className="workspace-status-form"><Select name="status" defaultValue={task.status} aria-label={`Status tugas ${task.title}`}>{Object.entries(statuses).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select><Button type="submit">Simpan perubahan</Button></form></td>
            <td>{(()=>{if(!task.reminder_enabled||!task.due_date)return "Nonaktif";if(!task.assigned_to)return "Belum ada PIC";const assigned=members?.find(m=>m.id===task.assigned_to);if(!assigned?.email)return "Email PIC belum ada";const events=(reminderEvents??[]).filter(event=>event.task_id===task.id);const pending=events.filter(event=>event.status==="pending").length;const queued=events.filter(event=>event.status==="confirmation_required"||event.status==="queued").length;const sent=events.filter(event=>event.status==="sent").length;const failed=events.some(event=>event.status==="failed");return failed?"Antrean gagal":queued?`Perlu konfirmasi (${queued})`:sent?`Terkirim ${sent}/3`:pending?`Terjadwal ${pending}/3`:"Tidak ada pengingat berikutnya";})()}</td>
            <td><div className="workspace-actions"><Link className="button button-quiet" href={taskEditHref(task.id)}>Ubah</Link><form action={archiveTaskAction}><input type="hidden" name="task_id" value={task.id} /><ConfirmSubmitButton prompt="Arsipkan tugas ini? Pengingat dan riwayatnya tetap tersimpan." className="button button-quiet">Arsipkan</ConfirmSubmitButton></form></div></td>
          </tr>;
        })}</tbody>
        </table></div></div> : <EmptyState className="task-empty-state" title={hasTaskFilters ? "Belum ada tugas yang cocok" : "Belum ada tugas"} action={<Link className="ui-button ui-button-primary" href={createTaskHref}>{selectedClientName ? `Tambah tugas untuk ${selectedClientName}` : "Tambah tugas pertama"}</Link>}>{hasTaskFilters ? "Coba ubah pencarian atau beberapa filter." : selectedClientName ? `Tambahkan tugas pertama untuk ${selectedClientName} agar pekerjaan dan tenggatnya mudah dipantau.` : "Buat tugas pertama untuk mulai membagi pekerjaan tim dan mencatat tenggat."}</EmptyState>}
        {count != null && count > 50 && <nav className="workspace-pagination" aria-label="Navigasi tugas"><span>Halaman {page} dari {Math.ceil(count / 50)}</span>{page > 1 && <Link className="button" href={priorHref}>Sebelumnya</Link>}{page * 50 < count && <Link className="button" href={nextHref}>Berikutnya</Link>}</nav>}
      <details className="workspace-panel workload-panel"><summary className="workspace-summary">Beban kerja tim</summary><div className="workspace-table-wrap" role="region" aria-label="Beban kerja tim. Geser ke samping untuk melihat semua kolom." tabIndex={0}><table className="workspace-table"><thead><tr><th>Anggota</th><th>Tugas aktif</th><th>Sedang dikerjakan</th><th>Selesai</th><th>Terlambat</th></tr></thead><tbody>{(members ?? []).map(member => { const workload = workloadByMember.get(member.id); return <tr key={member.id}><td>{member.full_name}</td><td>{taskSummaryUnavailable ? "-" : workload?.active_count ?? 0}</td><td>{taskSummaryUnavailable ? "-" : workload?.in_progress_count ?? 0}</td><td>{taskSummaryUnavailable ? "-" : workload?.completed_count ?? 0}</td><td>{taskSummaryUnavailable ? "-" : workload?.overdue_count ?? 0}</td></tr>; })}</tbody></table></div></details>
    </div></div>
  </WorkspaceShell>;

  // This times route work and JSX construction, but not React rendering or RSC serialization.
  if (perfEnabled) {
    console.info(`[perf] ${JSON.stringify({
      route: "/tasks",
      operation: "execution.total_before_rsc_render",
      durationMs: Number((performance.now() - routeStartedAt).toFixed(1)),
    })}`);
  }

  return pageElement;
}