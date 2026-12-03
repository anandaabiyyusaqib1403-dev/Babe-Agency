"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MemberAvatar } from "@/components/member-avatar";
import { LoadingState } from "@/components/ui";
import { unscheduleWorkTask } from "@/app/actions/creative-workflow-actions";
import { WorkflowSubmit } from "@/components/workspace/workflow-controls";
import WeeklyWorkOverview from "@/components/weekly/WeeklyWorkOverview";
import TeamWorkload from "@/components/weekly/TeamWorkload";
import WeeklyTasks from "@/components/weekly/WeeklyTasks";
import { formatPlannerSchedule, getPlannerWeekNumber, getPlannerWeekStart, getPlannerWibDate } from "@/lib/work-task-period";
import { formatWeeklyPlannerMonth, parseWeeklyPlannerMonth } from "@/lib/weekly-planner-date";
import { buildWeeklyPlannerTasks, buildWeeklyWorkOverviewTasks } from "@/lib/weekly-work-overview";
import { buildTaskManagementHref, type WeeklyPlannerSection } from "@/lib/weekly-planner-navigation";
import {
  WEEKLY_PLANNER_BUCKETS,
  activeUndoActionsAt,
  bucketForTaskStatus,
  moveTaskInBucket,
  orderTasksByBucket,
  type WeeklyPlannerBucket,
} from "@/lib/weekly-planner-personal-sort";

type TaskStatus = "todo" | "in_progress" | "review" | "revision" | "done" | "cancelled";
type Priority = "Low" | "Medium" | "High";
type Member = { id: string; name: string; initials: string; color: string };
type Client = { id: string; name: string; short: string; color: string };
type Task = {
  id: string;
  createdAt: string;
  code: string;
  title: string;
  description?: string;
  client: string;
  clientId: string | null;
  clientColor: string;
  scope: "Client" | "Internal";
  createdBy: string;
  createdById: string;
  startDate: string | null;
  deadline: string;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  week: number;
  priority: Priority;
  status: TaskStatus;
  pic: string;
  picId: string;
  collaborators: string[];
  collaboratorIds: string[];
  checklist: { id: string; label: string; done: boolean }[];
  activity: { id: string; actorId: string; actor: string; description: string; createdAt: string; type: string }[];
  attachments: { id: string; name: string; externalUrl: string | null; driveFileId: string | null }[];
};

type PlannerApiPayload = {
  currentMemberId: string;
  members: { id: string; name: string }[];
  clients: { id: string; brand_name: string }[];
  sorting: Record<WeeklyPlannerBucket, { task_ids: string[]; version: number }>;
  undoActions: {
    id: string;
    bucket_key: string;
    action_type: string;
    expires_at: string;
    created_at: string;
  }[];
  tasks: {
    id: string; task_code: string; title: string; description: string | null; task_scope: "client" | "internal"; created_at: string;
    client_id: string | null; client_name: string | null; assigned_to: string; assigned_to_name: string | null; created_by: string;
    created_by_name: string | null; start_date: string | null; due_date: string; scheduled_start_at: string | null;
    scheduled_end_at: string | null; priority: Priority | Lowercase<Priority>;
    status: TaskStatus; collaborators: { id: string; user_id: string; name: string | null }[];
    checklist: { id: string; title: string; is_completed: boolean }[];
    activities: { id: string; actor_id: string; actor_name: string | null; activity_type: string; description: string | null; created_at: string }[];
    attachments: { id: string; file_name: string; external_url: string | null; drive_file_id: string | null }[];
  }[];
};

const avatarPalette = ["lavender", "rose", "blue", "sage", "peach"];
const clientPalette = ["coffee", "nami", "karsa"];
const internalClientName = "Internal team";
const PlannerTodayContext = createContext<string | null>(null);
const emptySortingState = Object.fromEntries(WEEKLY_PLANNER_BUCKETS.map((bucket) => [
  bucket,
  { task_ids: [], version: 0 },
])) as PlannerApiPayload["sorting"];

function usePlannerToday() {
  const today = useContext(PlannerTodayContext);
  if (!today) throw new Error("Tanggal Weekly Work Planner tidak tersedia.");
  return today;
}

function colorFor(value: string, palette: string[]) {
  const hash = [...value].reduce((total, character) => total + character.charCodeAt(0), 0);
  return palette[hash % palette.length];
}

function initialsFor(value: string) {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
}

function taskFromApi(task: PlannerApiPayload["tasks"][number]): Task {
  const client = task.task_scope === "internal" ? internalClientName : task.client_name ?? "Client tidak tersedia";
  return {
    id: task.id,
    createdAt: task.created_at,
    code: task.task_code,
    title: task.title,
    description: task.description ?? undefined,
    client,
    clientId: task.client_id,
    clientColor: task.task_scope === "internal" ? "internal" : colorFor(client, clientPalette),
    scope: task.task_scope === "internal" ? "Internal" : "Client",
    createdBy: task.created_by_name ?? "Anggota tidak tersedia",
    createdById: task.created_by,
    startDate: task.start_date,
    deadline: task.due_date,
    scheduledStartAt: task.scheduled_start_at,
    scheduledEndAt: task.scheduled_end_at,
    week: getPlannerWeekNumber(task.due_date),
    priority: (task.priority.charAt(0).toUpperCase() + task.priority.slice(1)) as Priority,
    status: task.status,
    pic: task.assigned_to_name ?? "Anggota tidak tersedia",
    picId: task.assigned_to,
    collaborators: task.collaborators.map((item) => item.name ?? "Anggota tidak tersedia"),
    collaboratorIds: task.collaborators.map((item) => item.user_id),
    checklist: task.checklist.map((item) => ({ id: item.id, label: item.title, done: item.is_completed })),
    activity: task.activities.map((item) => ({
      id: item.id,
      actorId: item.actor_id,
      actor: item.actor_name ?? "Anggota tidak tersedia",
      description: item.description ?? item.activity_type,
      createdAt: item.created_at,
      type: item.activity_type,
    })),
    attachments: task.attachments.map((item) => ({
      id: item.id,
      name: item.file_name,
      externalUrl: item.external_url,
      driveFileId: item.drive_file_id,
    })),
  };
}

function memberFromApi(member: PlannerApiPayload["members"][number]): Member {
  return { ...member, initials: initialsFor(member.name), color: colorFor(member.id, avatarPalette) };
}

function clientFromApi(client: PlannerApiPayload["clients"][number]): Client {
  return { id: client.id, name: client.brand_name, short: initialsFor(client.brand_name), color: colorFor(client.id, clientPalette) };
}

async function requestPlanner(method: "GET" | "POST" | "PATCH", body?: object, requestedTabId = ""): Promise<PlannerApiPayload> {
  const bodyTabId = typeof body === "object" && body !== null && "tab_id" in body && typeof body.tab_id === "string"
    ? body.tab_id
    : "";
  const tabId = requestedTabId || bodyTabId;
  const response = await fetch(`/api/weekly-planner${tabId ? `?tab_id=${encodeURIComponent(tabId)}` : ""}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const result = await response.json() as PlannerApiPayload | { error?: string };
  if (!response.ok) {
    throw new Error("error" in result && result.error ? result.error : "Weekly Work Planner tidak dapat dimuat.");
  }
  return result as PlannerApiPayload;
}

function getPlannerTabId() {
  const storageKey = "weekly-planner-tab-id";
  const existingId = window.sessionStorage.getItem(storageKey);
  if (existingId) return existingId;
  const tabId = window.crypto.randomUUID();
  window.sessionStorage.setItem(storageKey, tabId);
  return tabId;
}

function bucketLabel(bucketKey: string) {
  switch (bucketKey) {
    case "open": return "Aktif";
    case "in_progress": return "Sedang dikerjakan";
    case "in_review": return "Ditinjau";
    case "revision": return "Perlu revisi";
    case "completed": return "Selesai";
    case "all_filters": return "Semua kelompok";
    default: return "Pengurutan";
  }
}

const statusNames: Record<TaskStatus, string> = {
  todo: "Belum dimulai",
  in_progress: "Sedang dikerjakan",
  review: "Menunggu review",
  revision: "Perlu revisi",
  done: "Selesai",
  cancelled: "Dibatalkan",
};
const priorityNames: Record<Priority, string> = {
  Low: "Rendah",
  Medium: "Sedang",
  High: "Tinggi",
};
function Icon({ name, size = 18 }: { name: "plus" | "search" | "chevron" | "calendar" | "list" | "grid" | "table" | "users" | "close" | "arrow" | "check" | "clock" | "more" | "file"; size?: number }) {
  const paths: Record<string, ReactNode> = {
    plus: <path d="M12 5v14M5 12h14" />,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4 4" /></>,
    chevron: <path d="m8 10 4 4 4-4" />,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    list: <><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>,
    grid: <><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></>,
    table: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M9 10v10M15 10v10" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    file: <><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M13 2v7h7M8 13h8M8 17h8" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function BabeAgencyWordmark() {
  return <div className="babe-agency-logo" aria-label="BABE AGENCY">
    <span className="babe-logo-primary">BABE</span>
    <span className="babe-logo-secondary">AGENCY</span>
  </div>;
}

function Avatar({ name, memberId, size = "normal" }: { name: string; memberId?: string; size?: "normal" | "small" | "large" }) {
  return <MemberAvatar name={name} memberId={memberId} className={`planner-avatar planner-avatar-${colorFor(name, avatarPalette)} planner-avatar-${size}`} />;
}

function StatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`planner-status planner-status-${status}`}><i />{statusNames[status]}</span>;
}

function StatusDropdown({ status, disabled = false, onChange, className = "", taskTitle }: { status: TaskStatus; disabled?: boolean; onChange: (status: TaskStatus) => void; className?: string; taskTitle?: string }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(Object.keys(statusNames).indexOf(status));
  const rootRef = useRef<HTMLDivElement>(null);
  const statuses = Object.keys(statusNames) as TaskStatus[];
  useEffect(() => {
    if (!open) return;
    function closeOnOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutside);
    return () => document.removeEventListener("pointerdown", closeOnOutside);
  }, [open]);
  function choose(nextStatus: TaskStatus) {
    setOpen(false);
    if (nextStatus !== status) onChange(nextStatus);
  }
  return <div ref={rootRef} className={`planner-status-dropdown ${className}`}>
    <button type="button" className="planner-status-trigger" aria-label={`Ubah status task ${taskTitle ?? ""}; status saat ini ${statusNames[status]}`} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => { setActiveIndex(statuses.indexOf(status)); setOpen((value) => !value); }} onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); setActiveIndex((index) => (index + (event.key === "ArrowDown" ? 1 : statuses.length - 1)) % statuses.length); }
      if (event.key === "Escape") setOpen(false);
    }}><StatusBadge status={status} /><span className="planner-status-hint">Ubah status</span><span className="planner-status-chevron"><Icon name="chevron" size={15} /></span></button>
    {open && <div className="planner-status-menu" role="listbox" aria-label="Status task" onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((index) => (index + (event.key === "ArrowDown" ? 1 : statuses.length - 1)) % statuses.length); }
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(statuses[activeIndex]); }
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); rootRef.current?.querySelector("button")?.focus(); }
    }} tabIndex={0} ref={(element) => { if (element) element.focus(); }}>{statuses.map((item, index) => <button type="button" key={item} role="option" aria-selected={item === status} className={`planner-status-option${item === status ? " is-selected" : ""}${index === activeIndex ? " is-active" : ""}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(item)}><StatusBadge status={item} />{item === status && <Icon name="check" size={14} />}</button>)}</div>}
  </div>;
}

function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`planner-priority planner-priority-${priority.toLowerCase()}`}><i />{priorityNames[priority]}</span>;
}

function ClientMark({ name, color }: { name: string; color?: string }) {
  const markColor = name === internalClientName ? "internal" : color ?? colorFor(name, clientPalette);
  return <span className={`planner-client-mark planner-client-${markColor}`}>{initialsFor(name)}</span>;
}

function AvatarGroup({ names, memberIds, limit = 3 }: { names: string[]; memberIds?: string[]; limit?: number }) {
  const shown = names.slice(0, limit);
  return <span className="planner-avatar-group" aria-label={`Kolaborator: ${names.join(", ")}`}>
    {shown.map((name, index) => <Avatar key={memberIds?.[index] ?? name} name={name} memberId={memberIds?.[index]} size="small" />)}
    {names.length > limit && <span className="planner-avatar-more">+{names.length - limit}</span>}
  </span>;
}

function ProgressBar({ value, label }: { value: number; label?: string }) {
  return <div className="planner-progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? `${value}% selesai`}>
    <span style={{ width: `${value}%` }} />
  </div>;
}

export function WeeklyPlanner({
  today,
  initialClientId = "",
  initialSection = "overview",
}: {
  today: string;
  initialClientId?: string;
  initialSection?: WeeklyPlannerSection;
}) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sorting, setSorting] = useState<PlannerApiPayload["sorting"]>(emptySortingState);
  const [undoActions, setUndoActions] = useState<PlannerApiPayload["undoActions"]>([]);
  const [tabId, setTabId] = useState("");
  const [sortingBusy, setSortingBusy] = useState(false);
  const [sortingConflict, setSortingConflict] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [members, setMembers] = useState<Member[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [currentMemberId, setCurrentMemberId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeSection, setActiveSection] = useState<"overview" | "tasks" | "workload">(initialSection);
  const [scopeView, setScopeView] = useState<"agency" | "client">(initialClientId ? "client" : "agency");
  const [selectedClientId, setSelectedClientId] = useState(initialClientId);
  const [selectedMonth, setSelectedMonth] = useState(monthLabelFromDate(today));
  const [listView, setListView] = useState<"weekly" | "table" | "month">("weekly");
  const [filters, setFilters] = useState({ search: "", client: "", week: "", pic: "", status: "", priority: "" });
  const [collapsedWeeks, setCollapsedWeeks] = useState<number[]>([]);
  const [drawer, setDrawer] = useState<"create" | "detail" | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [toastError, setToastError] = useState(false);
  const [activityPage, setActivityPage] = useState(0);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [creatingTask, setCreatingTask] = useState(false);
  const [createTaskError, setCreateTaskError] = useState("");
  const [mutatingTaskId, setMutatingTaskId] = useState<string | null>(null);
  const mutatingTaskIds = useRef(new Set<string>());
  const selectedClient = clients.find((client) => client.id === selectedClientId)?.name ?? "";

  function applyPlannerData(data: PlannerApiPayload) {
    setTasks(data.tasks.map(taskFromApi));
    setSorting(data.sorting);
    setUndoActions(data.undoActions);
    setMembers(data.members.map(memberFromApi));
    setClients(data.clients.map(clientFromApi));
    setCurrentMemberId(data.currentMemberId);
    setLoadError("");
  }

  useEffect(() => {
    let active = true;
    const activeTabId = getPlannerTabId();
    setTabId(activeTabId);
    requestPlanner("GET", undefined, activeTabId)
      .then((data) => {
        if (active) applyPlannerData(data);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Weekly Work Planner tidak dapat dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!undoActions.length) return;
    const activeActions = activeUndoActionsAt(undoActions, Date.now());
    if (!activeActions.length) {
      setUndoActions([]);
      return;
    }
    const latestExpiry = Math.max(...activeActions.map((action) => Date.parse(action.expires_at)));
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= latestExpiry) {
        window.clearInterval(timer);
        setUndoActions((current) => activeUndoActionsAt(current, now));
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [undoActions]);

  async function loadTaskActivities(taskId: string, page: number) {
    setActivityLoading(true);
    setActivityError("");
    try {
      const response = await fetch(`/api/weekly-planner?task_id=${encodeURIComponent(taskId)}&page=${page}`, {
        cache: "no-store",
      });
      const result = await response.json() as {
        activities?: PlannerApiPayload["tasks"][number]["activities"];
        hasMore?: boolean;
        error?: string;
      };
      if (!response.ok || !result.activities) {
        throw new Error(result.error || "Aktivitas task tidak dapat dimuat.");
      }
      const activities = result.activities.map((item) => ({
        id: item.id,
        actorId: item.actor_id,
        actor: item.actor_name ?? "Anggota tidak tersedia",
        description: item.description ?? item.activity_type,
        createdAt: item.created_at,
        type: item.activity_type,
      }));
      setTasks((current) => current.map((task) => task.id === taskId
        ? { ...task, activity: page === 1 ? activities : [...task.activity, ...activities] }
        : task));
      setActivityPage(page);
      setActivityHasMore(Boolean(result.hasMore));
    } catch (error) {
      setActivityError(error instanceof Error ? error.message : "Aktivitas task tidak dapat dimuat.");
    } finally {
      setActivityLoading(false);
    }
  }

  useEffect(() => {
    if (!clients.length) {
      if (selectedClientId) setSelectedClientId("");
      return;
    }
    if (!clients.some((client) => client.id === selectedClientId)) setSelectedClientId(clients[0].id);
  }, [clients, selectedClientId]);

  useEffect(() => {
    if (!drawer) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusFrame = window.requestAnimationFrame(() => {
      const drawerElement = document.querySelector<HTMLElement>(".planner-drawer");
      (drawerElement?.querySelector<HTMLElement>(".planner-drawer-create input[name='title']")
        ?? drawerElement?.querySelector<HTMLElement>(".planner-icon-button"))?.focus();
    });
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setDrawer(null);
        return;
      }
      if (event.key !== "Tab") return;
      const drawerElement = document.querySelector<HTMLElement>(".planner-drawer");
      const focusable = drawerElement?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = previousBodyOverflow;
      previousFocus?.focus();
    };
  }, [drawer]);

  const orderedTasks = useMemo(() => orderTasksByBucket(tasks, Object.fromEntries(
    WEEKLY_PLANNER_BUCKETS.map((bucket) => [bucket, sorting[bucket].task_ids]),
  ) as Record<WeeklyPlannerBucket, string[]>), [sorting, tasks]);
  const monthTasks = useMemo(() => {
    const monthKey = monthKeyFromLabel(selectedMonth);
    return orderedTasks.filter((task) => task.deadline.slice(0, 7) === monthKey);
  }, [orderedTasks, selectedMonth]);
  const viewTasks = useMemo(() => {
    let result = monthTasks;
    if (scopeView === "client") result = result.filter((task) => task.clientId === selectedClientId);
    if (filters.client) result = result.filter((task) => task.client === filters.client);
    if (filters.week) result = result.filter((task) => task.week === Number(filters.week));
    if (filters.pic) result = result.filter((task) => task.pic === filters.pic || task.collaborators.includes(filters.pic));
    if (filters.status) result = result.filter((task) => task.status === filters.status);
    if (filters.priority) result = result.filter((task) => task.priority === filters.priority);
    if (filters.search.trim()) {
      const query = filters.search.toLowerCase();
      result = result.filter((task) => `${task.title} ${task.client} ${task.pic} ${task.code}`.toLowerCase().includes(query));
    }
    return result;
  }, [filters, monthTasks, scopeView, selectedClientId]);

  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? null;
  const activeBucket = bucketForTaskStatus(filters.status);
  const activeBucketTaskIds = useMemo(() => activeBucket
    ? orderedTasks
      .filter((task) => bucketForTaskStatus(task.status) === activeBucket)
      .map((task) => task.id)
    : [], [activeBucket, orderedTasks]);
  const clientTasks = useMemo(
    () => monthTasks.filter((task) => task.clientId === selectedClientId),
    [monthTasks, selectedClientId],
  );
  const overviewTasks = useMemo(
    () => buildWeeklyWorkOverviewTasks(scopeView === "client" ? clientTasks : monthTasks),
    [clientTasks, monthTasks, scopeView],
  );
  const workloadTasks = useMemo(
    () => buildWeeklyPlannerTasks(scopeView === "client" ? clientTasks : monthTasks),
    [clientTasks, monthTasks, scopeView],
  );

  function showToast(message: string, isError = false) {
    setToast(message);
    setToastError(isError);
    window.setTimeout(() => setToast(""), 3200);
  }

  async function reloadPlanner() {
    try {
      const data = await requestPlanner("GET", undefined, tabId);
      applyPlannerData(data);
      setSortingConflict(false);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Weekly Work Planner gagal dimuat ulang.", true);
    }
  }

  async function savePersonalOrder(bucket: WeeklyPlannerBucket, taskIds: string[], actionType: "drag" | "move_up" | "move_down") {
    if (!tabId || sortingBusy) return false;
    setSortingBusy(true);
    setSortingConflict(false);
    try {
      const data = await requestPlanner("PATCH", {
        action: "sort",
        bucket_key: bucket,
        action_type: actionType,
        tab_id: tabId,
        task_ids: taskIds,
        expected_version: sorting[bucket].version,
      }, tabId);
      applyPlannerData(data);
      return true;
    } catch (error) {
      if (error instanceof Error && error.message === "sorting_conflict") setSortingConflict(true);
      showToast(error instanceof Error ? error.message : "Urutan pribadi gagal disimpan.", true);
      return false;
    } finally {
      setSortingBusy(false);
    }
  }

  async function movePersonalTask(taskId: string, targetPosition: number, actionType: "drag" | "move_up" | "move_down") {
    if (!activeBucket) return;
    try {
      const nextOrder = moveTaskInBucket(activeBucketTaskIds, taskId, targetPosition);
      await savePersonalOrder(activeBucket, nextOrder, actionType);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Task gagal dipindahkan.", true);
    }
  }

  async function resetPersonalOrder(resetAll: boolean) {
    if (!tabId || sortingBusy) return;
    const description = resetAll ? "semua 5 kelompok urutan" : `urutan ${bucketLabel(activeBucket ?? "")}`;
    if (!window.confirm(`Atur ulang ${description}? Perubahan ini bisa dibatalkan dalam 10 detik.`)) return;
    const bucketKey = resetAll ? "all" : activeBucket;
    if (!bucketKey) return;
    const expectedVersions = resetAll
      ? Object.fromEntries(WEEKLY_PLANNER_BUCKETS.map((bucket) => [bucket, sorting[bucket].version]))
      : { [bucketKey]: sorting[bucketKey as WeeklyPlannerBucket].version };
    setSortingBusy(true);
    setSortingConflict(false);
    try {
      const data = await requestPlanner("PATCH", {
        action: "reset_sort",
        bucket_key: bucketKey,
        tab_id: tabId,
        expected_versions: expectedVersions,
      }, tabId);
      applyPlannerData(data);
    } catch (error) {
      if (error instanceof Error && error.message === "sorting_conflict") setSortingConflict(true);
      showToast(error instanceof Error ? error.message : "Urutan gagal diatur ulang.", true);
    } finally {
      setSortingBusy(false);
    }
  }

  async function undoPersonalOrder(undoId: string) {
    if (!tabId || sortingBusy) return;
    setSortingBusy(true);
    try {
      const data = await requestPlanner("PATCH", {
        action: "undo_sort",
        tab_id: tabId,
        undo_id: undoId,
      }, tabId);
      applyPlannerData(data);
      setSortingConflict(false);
    } catch (error) {
      if (error instanceof Error && error.message === "sorting_conflict") setSortingConflict(true);
      showToast(error instanceof Error ? error.message : "Perubahan urutan gagal dibatalkan.", true);
    } finally {
      setSortingBusy(false);
    }
  }

  async function mutateTask(payload: object, successMessage: string) {
    const taskId = "task_id" in payload && typeof payload.task_id === "string" ? payload.task_id : null;
    if (taskId && mutatingTaskIds.current.has(taskId)) return false;
    if (taskId) {
      mutatingTaskIds.current.add(taskId);
      setMutatingTaskId(taskId);
    }
    try {
      applyPlannerData(await requestPlanner("PATCH", payload, tabId));
      if (drawer === "detail" && selectedTaskId) {
        void loadTaskActivities(selectedTaskId, 1);
      }
      showToast(successMessage);
      return true;
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Task gagal diperbarui.", true);
      return false;
    } finally {
      if (taskId) {
        mutatingTaskIds.current.delete(taskId);
        setMutatingTaskId((current) => current === taskId ? null : current);
      }
    }
  }

  function openTask(task: Task) {
    setSelectedTaskId(task.id);
    setDrawer("detail");
    setActivityPage(0);
    setActivityHasMore(false);
    setActivityError("");
    void loadTaskActivities(task.id, 1);
  }

  async function changeStatus(id: string, status: TaskStatus) {
    if (mutatingTaskIds.current.has(id)) return;
    const cancellationReason = status === "cancelled" ? window.prompt("Apa alasan task ini dibatalkan?")?.trim() : undefined;
    if (status === "cancelled" && !cancellationReason) {
      showToast("Alasan pembatalan wajib diisi.", true);
      return;
    }
    await mutateTask({ action: "status", task_id: id, status, cancellation_reason: cancellationReason }, `Status task diubah menjadi ${statusNames[status]}.`);
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const scope = String(form.get("scope"));
    const dueDate = String(form.get("deadline") ?? "");
    setCreateTaskError("");
    setCreatingTask(true);
    try {
      const checklistLines = String(form.get("checklist") ?? "")
        .split("\n")
        .map((item) => item.trim())
        .filter(Boolean);
      const checklist = [...new Map(checklistLines.map((item) => [item.toLocaleLowerCase(), item])).values()];
      const data = await requestPlanner("POST", {
        client_id: scope === "client" ? String(form.get("client_id") ?? "") || null : null,
        title: String(form.get("title") ?? ""),
        description: String(form.get("description") ?? "").trim() || null,
        task_scope: scope,
        assigned_to: String(form.get("assigned_to") ?? ""),
        collaborators: form.getAll("collaborators").map(String),
        checklist,
        start_date: String(form.get("start_date") ?? "") || null,
        due_date: dueDate,
        priority: String(form.get("priority") ?? "medium"),
      }, tabId);
      applyPlannerData(data);
      setSelectedMonth(monthLabelFromDate(dueDate));
      setDrawer(null);
      formElement.reset();
      showToast("Task berhasil dibuat dan disimpan.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Task gagal dibuat.";
      setCreateTaskError(message);
      showToast(message, true);
    } finally {
      setCreatingTask(false);
    }
  }

  function toggleChecklist(taskId: string, itemId: string, isCompleted: boolean) {
    void mutateTask({ action: "checklist_toggle", task_id: taskId, checklist_id: itemId, is_completed: isCompleted }, "Checklist diperbarui.");
  }

  function updatePic(taskId: string, assignedTo: string) {
    return mutateTask({ action: "assignee", task_id: taskId, assigned_to: assignedTo }, "PIC utama diperbarui.");
  }

  function updateCollaborators(taskId: string, userIds: string[]) {
    return mutateTask({ action: "collaborators", task_id: taskId, user_ids: userIds }, "Kolaborator diperbarui.");
  }

  function updateDeadline(taskId: string, deadline: string) {
    return mutateTask({ action: "deadline", task_id: taskId, due_date: deadline }, "Deadline diperbarui.")
      .then((saved) => {
        if (saved) setSelectedMonth(monthLabelFromDate(deadline));
        return saved;
      });
  }

  function addChecklistItem(taskId: string, label: string) {
    return mutateTask({ action: "checklist_add", task_id: taskId, title: label }, "Item checklist ditambahkan.");
  }

  function editChecklistItem(taskId: string, itemId: string, title: string) {
    return mutateTask({ action: "checklist_edit", task_id: taskId, checklist_id: itemId, title }, "Item checklist diperbarui.");
  }

  function addTaskNote(taskId: string, note: string) {
    return mutateTask({ action: "note", task_id: taskId, note }, "Catatan disimpan.");
  }

  const monthOptions = Array.from(new Set([selectedMonth, ...tasks.map((task) => monthLabelFromDate(task.deadline))]));

  if (loading) {
    return <div className="weekly-planner" aria-busy="true"><LoadingState label="Memuat rencana mingguan..." /></div>;
  }
  if (loadError) {
    return <div className="weekly-planner"><EmptyState title="Data planner tidak dapat dimuat" body={loadError} action={<button className="planner-button planner-button-secondary" type="button" onClick={() => {
      setLoading(true);
      const activeTabId = tabId || getPlannerTabId();
      setTabId(activeTabId);
      requestPlanner("GET", undefined, activeTabId).then(applyPlannerData).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "Weekly Work Planner tidak dapat dimuat.")).finally(() => setLoading(false));
    }}>Coba lagi</button>} /></div>;
  }

  return <PlannerTodayContext.Provider value={today}><div className="weekly-planner">
    <header className="planner-page-header">
      <div className="planner-title-group">
        <div className="planner-title-line"><span className="planner-title-icon"><Icon name="calendar" size={20} /></span><span className="planner-eyebrow">OPERASIONAL STUDIO - RENCANA {selectedMonth.toUpperCase()}</span></div>
        <BabeAgencyWordmark />
        <p>Atur task prioritas agar progres setiap client tetap berjalan.</p>
      </div>
      <div className="planner-header-actions">
        <label className="planner-month-select"><Icon name="calendar" size={16} /><select aria-label="Pilih bulan" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)}>{monthOptions.map((month) => <option key={month}>{month}</option>)}</select><Icon name="chevron" size={15} /></label>
        <button className="planner-button planner-button-primary" type="button" onClick={() => { setSelectedTaskId(null); setCreateTaskError(""); setDrawer("create"); }}><Icon name="plus" size={17} /> Tambah task</button>
      </div>
    </header>

    <div className="planner-view-toolbar">
      <div className="planner-scope-switch" role="tablist" aria-label="Cakupan planner">
        <button type="button" role="tab" aria-selected={scopeView === "agency"} className={scopeView === "agency" ? "is-active" : ""} onClick={() => setScopeView("agency")}>Tampilan agency</button>
        <button type="button" role="tab" aria-selected={scopeView === "client"} className={scopeView === "client" ? "is-active" : ""} onClick={() => setScopeView("client")}>Tampilan client</button>
      </div>
      {scopeView === "client" && <label className="planner-client-picker"><ClientMark name={selectedClient} /><select aria-label="Pilih client" value={selectedClientId} onChange={(event) => setSelectedClientId(event.target.value)}>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select><Icon name="chevron" size={15} /></label>}
      <nav className="planner-sections" aria-label="Bagian planner">
        <button type="button" className={activeSection === "overview" ? "is-active" : ""} onClick={() => setActiveSection("overview")}>Ringkasan</button>
        <button type="button" className={activeSection === "tasks" ? "is-active" : ""} onClick={() => setActiveSection("tasks")}>Task mingguan <span>{viewTasks.length}</span></button>
        <button type="button" className={activeSection === "workload" ? "is-active" : ""} onClick={() => setActiveSection("workload")}>Workload team</button>
      </nav>
    </div>

    {activeSection === "overview" && <WeeklyWorkOverview
      tasks={overviewTasks}
      monthLabel={selectedMonth}
      today={today}
      onOpenTask={(taskId) => {
        const task = tasks.find((item) => item.id === taskId);
        if (task) openTask(task);
      }}
      onViewAllTasks={() => setActiveSection("tasks")}
    />}

    {activeSection === "tasks" && <TaskWorkspace
      tasks={viewTasks}
      allTasks={scopeView === "client" ? clientTasks : monthTasks}
      activeBucket={activeBucket}
      bucketTaskIds={activeBucketTaskIds}
      filters={filters}
      onFilterChange={(key, value) => setFilters((current) => ({ ...current, [key]: value }))}
      view={listView}
      onViewChange={setListView}
      onOpenTask={openTask}
      onStatusChange={changeStatus}
      onClearFilters={() => setFilters({ search: "", client: "", week: "", pic: "", status: "", priority: "" })}
      scopeView={scopeView}
      clients={clients}
      members={members}
      month={selectedMonth}
      onCreate={() => { setCreateTaskError(""); setDrawer("create"); }}
      sortingBusy={sortingBusy}
      sortingConflict={sortingConflict}
      taskManagementHref={buildTaskManagementHref(scopeView === "client" ? selectedClientId : "")}
      undoActions={undoActions}
      now={clock}
      onMoveTask={(taskId, position, actionType) => void movePersonalTask(taskId, position, actionType)}
      onResetCurrent={() => void resetPersonalOrder(false)}
      onResetAll={() => void resetPersonalOrder(true)}
      onUndo={(undoId) => void undoPersonalOrder(undoId)}
      onReload={() => void reloadPlanner()}
    />}

    {activeSection === "workload" && <TeamWorkload
      tasks={workloadTasks}
      memberNames={members.map((member) => member.name)}
      today={today}
      clientName={scopeView === "client" ? selectedClient : ""}
      onOpenTask={(taskId) => {
        const task = tasks.find((item) => item.id === taskId);
        if (task) openTask(task);
      }}
    />}

    {drawer && typeof document !== "undefined" && createPortal(
      <div className="planner-drawer-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !creatingTask) setDrawer(null); }}>
        <aside className={`planner-drawer${drawer === "detail" ? " planner-drawer-detail" : " planner-drawer-create"}`} role="dialog" aria-modal="true" aria-labelledby="planner-drawer-title">
          {drawer === "create"
            ? <CreateTaskDrawer clientDefault={scopeView === "client" ? selectedClientId : clients[0]?.id ?? ""} clients={clients} members={members} currentMemberId={currentMemberId} onClose={() => setDrawer(null)} onSubmit={createTask} submitting={creatingTask} error={createTaskError} />
            : selectedTask && <TaskDetailDrawer key={selectedTask.id} task={selectedTask} members={members} onClose={() => setDrawer(null)} onStatusChange={changeStatus} onToggleChecklist={toggleChecklist} onUpdatePic={updatePic} onUpdateCollaborators={updateCollaborators} onUpdateDeadline={updateDeadline} onAddChecklistItem={addChecklistItem} onEditChecklistItem={editChecklistItem} onAddNote={addTaskNote} onLoadMoreActivities={() => void loadTaskActivities(selectedTask.id, activityPage + 1)} onRetryActivities={() => void loadTaskActivities(selectedTask.id, 1)} activityHasMore={activityHasMore} activityLoading={activityLoading} activityError={activityError} isUpdating={mutatingTaskId === selectedTask.id} />}
        </aside>
      </div>,
      document.body
    )}
    {toast && <div className={`planner-toast${toastError ? " planner-toast-error" : ""}`} role={toastError ? "alert" : "status"}><span>{toastError ? "!" : <Icon name="check" size={16} />}</span>{toast}</div>}
  </div></PlannerTodayContext.Provider>;
}

function TaskWorkspace({
  tasks, allTasks, activeBucket, bucketTaskIds, filters, onFilterChange, view, onViewChange, onOpenTask, onStatusChange, onClearFilters, scopeView, clients, members, month, onCreate,
  sortingBusy, sortingConflict, taskManagementHref, undoActions, now, onMoveTask, onResetCurrent, onResetAll, onUndo, onReload,
}: {
  tasks: Task[]; allTasks: Task[]; filters: { search: string; client: string; week: string; pic: string; status: string; priority: string };
  activeBucket: WeeklyPlannerBucket | null; bucketTaskIds: string[];
  onFilterChange: (key: keyof typeof filters, value: string) => void; view: "weekly" | "table" | "month"; onViewChange: (view: "weekly" | "table" | "month") => void;
  onOpenTask: (task: Task) => void; onStatusChange: (id: string, status: TaskStatus) => void; onClearFilters: () => void; scopeView: "agency" | "client"; clients: Client[]; members: Member[]; month: string; onCreate: () => void;
  sortingBusy: boolean; sortingConflict: boolean; taskManagementHref: string; undoActions: PlannerApiPayload["undoActions"]; now: number;
  onMoveTask: (taskId: string, targetPosition: number, actionType: "drag" | "move_up" | "move_down") => void;
  onResetCurrent: () => void; onResetAll: () => void; onUndo: (undoId: string) => void; onReload: () => void;
}) {
  const draggedTaskId = useRef<string | null>(null);
  const today = usePlannerToday();
  const hasFilters = Object.values(filters).some(Boolean);
  const plannerTasks = useMemo(() => buildWeeklyPlannerTasks(tasks), [tasks]);
  const clientOptions = [...clients.map((client) => client.name), internalClientName];
  const weekOptions = [...new Set(allTasks.map((task) => String(task.week)))]
    .sort((left, right) => Number(left) - Number(right));
  return <section className="planner-tasks-workspace">
    <div className="planner-task-workspace-heading"><div><span className="planner-overline">{scopeView === "client" ? "PENGERJAAN CLIENT" : "PERENCANAAN AGENCY"}</span><h2>{scopeView === "client" ? "Rencana task client" : "Rencana task mingguan"}</h2><p>Pantau langkah berikutnya, deadline, dan PIC.</p></div><div className="planner-task-workspace-actions"><Link className="planner-button planner-button-secondary" href={taskManagementHref}>Daftar task</Link><button className="planner-button planner-button-secondary" type="button" onClick={onCreate}><Icon name="plus" size={16} /> Tambah task</button></div></div>
    <div className="planner-filter-bar">
      <label className="planner-search"><Icon name="search" size={16} /><input type="search" aria-label="Cari task" placeholder="Cari task atau client..." value={filters.search} onChange={(event) => onFilterChange("search", event.target.value)} /></label>
      <FilterSelect label="Client" value={filters.client} options={clientOptions} onChange={(value) => onFilterChange("client", value)} />
      <FilterSelect label="Minggu" value={filters.week} options={weekOptions} labels={weekOptions.map((week) => `Minggu ${week}`)} onChange={(value) => onFilterChange("week", value)} />
      <FilterSelect label="PIC utama" value={filters.pic} options={members.map((member) => member.name)} onChange={(value) => onFilterChange("pic", value)} />
      <FilterSelect label="Status" value={filters.status} options={Object.keys(statusNames)} labels={Object.values(statusNames)} onChange={(value) => onFilterChange("status", value)} />
      <FilterSelect label="Prioritas" value={filters.priority} options={["Low", "Medium", "High"]} labels={["Rendah", "Sedang", "Tinggi"]} onChange={(value) => onFilterChange("priority", value)} />
      {hasFilters && <button className="planner-clear-filters" type="button" onClick={onClearFilters}>Hapus filter</button>}
    </div>
    <div className="planner-list-toolbar"><div className="planner-results-label"><strong>{tasks.length}</strong> task untuk {scopeView === "client" ? "client ini" : "semua client"}</div><div className="planner-list-views" role="tablist" aria-label="Tampilan task">
      {([["weekly", "Mingguan", "list"], ["table", "Tabel", "table"], ["month", "Bulanan", "grid"]] as const).map(([key, label, icon]) => <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? "is-active" : ""} onClick={() => onViewChange(key)}><Icon name={icon} size={15} /><span>{label}</span></button>)}
    </div></div>
    <div className="planner-personal-sort-toolbar">
      <span>{activeBucket ? `Urutan saya - ${bucketLabel(activeBucket)}` : "Pilih status task untuk mengubah urutan."}</span>
      <button className="planner-button planner-button-secondary" type="button" disabled={!activeBucket || sortingBusy} onClick={onResetCurrent}>Atur ulang kelompok ini</button>
      <button className="planner-button planner-button-secondary" type="button" disabled={sortingBusy} onClick={onResetAll}>Atur ulang semua kelompok</button>
    </div>
    {sortingConflict && <div className="planner-sort-conflict" role="alert">
      <span>Urutan task berubah di tab lain. Muat ulang daftar terbaru sebelum melanjutkan.</span>
      <button className="planner-button planner-button-secondary" type="button" disabled={sortingBusy} onClick={onReload}>Muat ulang daftar</button>
    </div>}
    {!tasks.length ? <EmptyState title={hasFilters ? "Tidak ada task yang cocok" : "Mulai rencana bulan ini"} body={hasFilters ? "Coba kata pencarian lain atau hapus filter untuk melihat task lainnya." : "Buat task pertama untuk periode ini."} action={hasFilters ? <button className="planner-button planner-button-secondary" type="button" onClick={onClearFilters}>Hapus semua filter</button> : <button className="planner-button planner-button-primary" type="button" onClick={onCreate}><Icon name="plus" size={16} /> Buat task pertama</button>} /> :
      view === "weekly" && activeBucket ? <div className="planner-week-list"><section className="planner-week-group"><div className="planner-week-tasks">{tasks.map((task) => {
        const bucketPosition = bucketTaskIds.indexOf(task.id);
        const canMoveUp = bucketPosition > 0;
        const canMoveDown = bucketPosition >= 0 && bucketPosition < bucketTaskIds.length - 1;
        return <TaskLine
          key={task.id}
          task={task}
          onOpen={onOpenTask}
          onStatusChange={onStatusChange}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
          onMoveUp={() => onMoveTask(task.id, bucketPosition - 1, "move_up")}
          onMoveDown={() => onMoveTask(task.id, bucketPosition + 1, "move_down")}
          onDragStart={() => { draggedTaskId.current = task.id; }}
          onDrop={() => {
            const draggedId = draggedTaskId.current;
            draggedTaskId.current = null;
            if (!draggedId || draggedId === task.id || bucketPosition < 0) return;
            onMoveTask(draggedId, bucketPosition, "drag");
          }}
          sortingDisabled={sortingBusy}
        />;
      })}</div></section></div>
        : view === "weekly" ? <WeeklyTasks
          tasks={plannerTasks}
          totalTasks={allTasks.length}
          today={today}
          hasFilters={hasFilters}
          onClearFilters={onClearFilters}
          onOpenTask={(taskId) => {
            const task = tasks.find((item) => item.id === taskId);
            if (task) onOpenTask(task);
          }}
          onStatusChange={(taskId, status) =>
            onStatusChange(taskId, status === "completed" ? "done" : status)
          }
        />
        : view === "table" ? <TaskTable tasks={tasks} onOpenTask={onOpenTask} onStatusChange={onStatusChange} />
          : <MonthGrid tasks={tasks} month={month} onOpenTask={onOpenTask} />}
    {undoActions.length > 0 && <div className="planner-undo-stack" aria-label="Perubahan urutan terbaru">
      {undoActions.map((action, index) => {
        const remainingSeconds = Math.max(0, Math.ceil((Date.parse(action.expires_at) - now) / 1000));
        if (!remainingSeconds) return null;
        const actionLabel = action.action_type === "reset_all"
          ? "Atur ulang semua 5 kelompok"
          : action.action_type === "reset_current"
            ? `Atur ulang kelompok ${bucketLabel(action.bucket_key)}`
            : `Ubah urutan task ${bucketLabel(action.bucket_key)}`;
        return <div className="planner-undo-item" key={action.id}>
          <span>{actionLabel} - {remainingSeconds} dtk</span>
          <button
            type="button"
            aria-label={`Batalkan ${actionLabel}`}
            title={index !== 0 ? "Batalkan perubahan terbaru terlebih dahulu." : undefined}
            disabled={sortingBusy || index !== 0}
            onClick={() => onUndo(action.id)}
          >Batalkan</button>
        </div>;
      })}
    </div>}
  </section>;
}

function FilterSelect({ label, value, options, labels, onChange }: { label: string; value: string; options: string[]; labels?: string[]; onChange: (value: string) => void }) {
  return <label className="planner-filter-select"><span>{label}</span><select aria-label={`Filter ${label.toLowerCase()}`} value={value} onChange={(event) => onChange(event.target.value)}><option value="">Semua</option>{options.map((option, index) => <option key={option} value={option}>{labels?.[index] ?? option}</option>)}</select><Icon name="chevron" size={14} /></label>;
}

function TaskLine({
  task,
  onOpen,
  onStatusChange,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
  onDragStart,
  onDrop,
  sortingDisabled = false,
}: {
  task: Task;
  onOpen: (task: Task) => void;
  onStatusChange: (id: string, status: TaskStatus) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onDragStart?: () => void;
  onDrop?: () => void;
  sortingDisabled?: boolean;
}) {
  const today = usePlannerToday();
  const [isDragging, setIsDragging] = useState(false);
  const suppressClickUntil = useRef(0);
  const isOverdue = task.deadline < today && !["done", "cancelled"].includes(task.status);
  return <article
    className={`planner-task-line${isDragging ? " is-dragging" : ""}`}
    draggable={Boolean(onDrop) && !sortingDisabled}
    onDragStart={(event) => {
      setIsDragging(true);
      suppressClickUntil.current = Date.now() + 500;
      event.dataTransfer.effectAllowed = "move";
      onDragStart?.();
    }}
    onDragOver={(event) => { if (onDrop && !sortingDisabled) event.preventDefault(); }}
    onDrop={(event) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDragging(false);
      onDrop?.();
    }}
    onDragEnd={() => setIsDragging(false)}
  >
    <button type="button" className="planner-task-main" onClick={() => {
      if (Date.now() < suppressClickUntil.current) return;
      onOpen(task);
    }}>
      <span className="planner-task-title">{task.title}<span className="planner-task-id">{task.code}</span><span className="planner-task-id">Minggu {task.week}</span></span>
      <span className="planner-task-client"><ClientMark name={task.client} /><span>{task.client}</span></span>
      <span className="planner-task-owner"><Avatar name={task.pic} memberId={task.picId} size="small" /><span>{task.pic}</span></span>
      <span className="planner-task-collaborators"><AvatarGroup names={task.collaborators} memberIds={task.collaboratorIds} /></span>
      <span className={`planner-task-deadline${isOverdue ? " is-overdue" : ""}`}><Icon name="calendar" size={14} />{formatShortDate(task.deadline)}{isOverdue && <em>Terlambat</em>}</span>
      <span className="planner-task-priority"><PriorityBadge priority={task.priority} /></span>
    </button>
    <StatusDropdown status={task.status} taskTitle={task.title} className="planner-status-select" onChange={(status) => onStatusChange(task.id, status)} />
    {(onMoveUp || onMoveDown) && <div className="planner-sort-controls" aria-label={`Kontrol urutan untuk ${task.title}`}>
      <button type="button" aria-label={`Pindahkan ${task.title} ke atas`} disabled={!canMoveUp || sortingDisabled} onClick={(event) => { event.stopPropagation(); onMoveUp?.(); }}>↑</button>
      <button type="button" aria-label={`Pindahkan ${task.title} ke bawah`} disabled={!canMoveDown || sortingDisabled} onClick={(event) => { event.stopPropagation(); onMoveDown?.(); }}>↓</button>
    </div>}
    <button className="planner-task-more" type="button" aria-label={`Buka detail ${task.title}`} onClick={() => onOpen(task)}><Icon name="more" size={17} /></button>
  </article>;
}

function TaskTable({ tasks, onOpenTask, onStatusChange }: { tasks: Task[]; onOpenTask: (task: Task) => void; onStatusChange: (id: string, status: TaskStatus) => void }) {
  const today = usePlannerToday();
  return <div className="planner-table-wrap"><table className="planner-task-table"><thead><tr><th>Task</th><th>Client</th><th>PIC utama</th><th>Kolaborator</th><th>Deadline</th><th>Prioritas</th><th>Status</th></tr></thead><tbody>{tasks.map((task) => <tr key={task.id}><td><button className="planner-table-title" type="button" onClick={() => onOpenTask(task)}>{task.title}<small>{task.code} - Minggu {task.week}</small></button></td><td><span className="planner-table-client"><ClientMark name={task.client} />{task.client}</span></td><td><span className="planner-table-person"><Avatar name={task.pic} memberId={task.picId} size="small" />{task.pic}</span></td><td><AvatarGroup names={task.collaborators} memberIds={task.collaboratorIds} /></td><td className={task.deadline < today && !["done", "cancelled"].includes(task.status) ? "is-overdue" : ""}>{formatShortDate(task.deadline)}</td><td><PriorityBadge priority={task.priority} /></td><td><StatusDropdown status={task.status} taskTitle={task.title} onChange={(status) => onStatusChange(task.id, status)} className="planner-table-status" /></td></tr>)}</tbody></table></div>;
}

function MonthGrid({ tasks, month, onOpenTask }: { tasks: Task[]; month: string; onOpenTask: (task: Task) => void }) {
  const today = usePlannerToday();
  const monthKey = monthKeyFromLabel(month);
  const [year, monthNumber] = monthKey.split("-").map(Number);
  const days = Array.from({ length: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() }, (_, index) => index + 1);
  const offset = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  return <section className="planner-card planner-month-grid"><div className="planner-calendar-weekdays">{["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"].map((day) => <span key={day}>{day}</span>)}</div><div className="planner-calendar-days">{Array.from({ length: offset }).map((_, index) => <span key={`blank-${index}`} />)}{days.map((day) => {
    const dayTasks = tasks.filter((task) => Number(task.deadline.slice(8, 10)) === day);
    const date = `${monthKey}-${String(day).padStart(2, "0")}`;
    return <div className={`planner-calendar-day${date === today ? " is-today" : ""}`} key={day}><span className="planner-day-number">{day}</span>{dayTasks.slice(0, 2).map((task) => <button className={`planner-calendar-task planner-calendar-${task.clientColor}`} key={task.id} type="button" onClick={() => onOpenTask(task)}>{task.title}</button>)}{dayTasks.length > 2 && <small>+{dayTasks.length - 2} lagi</small>}</div>;
  })}</div></section>;
}

function CreateTaskDrawer({
  clientDefault, clients, members, currentMemberId, onClose, onSubmit, submitting, error,
}: {
  clientDefault: string; clients: Client[]; members: Member[]; currentMemberId: string;
  onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submitting: boolean; error: string;
}) {
  const today = usePlannerToday();
  const [assignedTo, setAssignedTo] = useState(currentMemberId);
  const [selectedCollaborators, setSelectedCollaborators] = useState<string[]>([]);
  const [deadline, setDeadline] = useState(today);
  const [selectedClient, setSelectedClient] = useState(clientDefault);
  const [memberSearch, setMemberSearch] = useState("");
  const [collaboratorSearch, setCollaboratorSearch] = useState("");
  const [checklistText, setChecklistText] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [scope, setScope] = useState<"client" | "internal">(clients.length ? "client" : "internal");
  const week = deadline ? getPlannerWeekNumber(deadline) : 0;
  const assignToMe = assignedTo === currentMemberId;
  const assignee = members.find((member) => member.id === assignedTo);
  const availablePics = members.filter((member) => member.name.toLowerCase().includes(memberSearch.toLowerCase()));
  const availableCollaborators = members.filter((member) => member.id !== assignedTo && member.name.toLowerCase().includes(collaboratorSearch.toLowerCase()));
  const selectedCollaboratorMembers = members.filter((member) => selectedCollaborators.includes(member.id));
  const checklistItems = [...new Map(checklistText.split("\n").map((item) => item.trim()).filter(Boolean).map((item) => [item.toLocaleLowerCase(), item])).values()];
  function submitForm(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const startDate = String(form.get("start_date") ?? "");
    const errors: Record<string, string> = {};
    if (!title) errors.title = "Masukkan judul task.";
    if (scope === "client" && !selectedClient) errors.client_id = "Pilih client.";
    if (!deadline) errors.deadline = "Pilih deadline.";
    if (startDate && deadline && startDate > deadline) errors.start_date = "Tanggal mulai harus sama atau sebelum deadline.";
    if (!assignedTo || !members.some((member) => member.id === assignedTo)) errors.assigned_to = "Pilih anggota tim aktif sebagai PIC utama.";
    if (Object.keys(errors).length) {
      event.preventDefault();
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    onSubmit(event);
  }
  return <>
    <div className="planner-drawer-header"><div><span className="planner-overline">TAMBAH KE RENCANA</span><h2 id="planner-drawer-title">Buat task</h2><p>Berikan tim langkah berikutnya yang jelas.</p></div><button className="planner-icon-button" type="button" aria-label="Tutup form task" onClick={onClose} disabled={submitting}><Icon name="close" /></button></div>
    <form className="planner-create-form" onSubmit={submitForm} noValidate>
      <div className="planner-create-scroll">
        <div className="planner-create-section"><span className="planner-section-index">01</span><div className="planner-create-section-body"><h3>Informasi dasar</h3><p>Tentukan konteks task dan deadline.</p>
          <label className="planner-field planner-field-wide"><span>Judul task <b>*</b></span><input name="title" required aria-required="true" aria-invalid={Boolean(fieldErrors.title)} aria-describedby={fieldErrors.title ? "create-task-title-error" : undefined} maxLength={200} placeholder="mis. Susun brief kampanye November" autoFocus />{fieldErrors.title && <small className="planner-field-error" id="create-task-title-error">{fieldErrors.title}</small>}</label>
          <label className="planner-field planner-field-wide"><span>Deskripsi <small>Opsional</small></span><textarea name="description" rows={3} maxLength={2000} placeholder="Tambahkan konteks, tautan, atau catatan handoff..." /></label>
          <fieldset className="planner-fieldset planner-field-wide"><legend>Jenis task</legend><div className="planner-scope-options">{clients.length > 0 && <label className={scope === "client" ? "is-selected" : ""}><input type="radio" name="scope" value="client" checked={scope === "client"} onChange={() => setScope("client")} /><span><ClientMark name={clients[0].name} /><strong>Task client</strong></span></label>}<label className={scope === "internal" ? "is-selected" : ""}><input type="radio" name="scope" value="internal" checked={scope === "internal"} onChange={() => setScope("internal")} /><span><ClientMark name={internalClientName} /><strong>Internal task agency</strong></span></label></div></fieldset>
          {scope === "client" && <label className="planner-field planner-field-wide"><span>Client <b>*</b></span><select name="client_id" required aria-required="true" aria-invalid={Boolean(fieldErrors.client_id)} aria-describedby={fieldErrors.client_id ? "create-task-client-error" : undefined} value={selectedClient} onChange={(event) => setSelectedClient(event.target.value)}><option value="" disabled>Pilih client</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select>{fieldErrors.client_id && <small className="planner-field-error" id="create-task-client-error">{fieldErrors.client_id}</small>}</label>}
          <div className="planner-form-grid"><label className="planner-field"><span>Tanggal mulai <small>Opsional</small></span><input type="date" name="start_date" aria-invalid={Boolean(fieldErrors.start_date)} aria-describedby={fieldErrors.start_date ? "create-task-start-error" : undefined} max={deadline || undefined} />{fieldErrors.start_date && <small className="planner-field-error" id="create-task-start-error">{fieldErrors.start_date}</small>}</label>
            <label className="planner-field"><span>Deadline <b>*</b></span><input type="date" name="deadline" required aria-required="true" aria-invalid={Boolean(fieldErrors.deadline)} aria-describedby={fieldErrors.deadline ? "create-task-deadline-error" : undefined} value={deadline} onChange={(event) => setDeadline(event.target.value)} />{fieldErrors.deadline && <small className="planner-field-error" id="create-task-deadline-error">{fieldErrors.deadline}</small>}</label>
            <label className="planner-field"><span>Prioritas</span><select name="priority" defaultValue="medium">{(["Low", "Medium", "High"] as const).map((priority) => <option key={priority} value={priority.toLowerCase()}>{priorityNames[priority]}</option>)}</select></label>
          </div>
          <div className="planner-period-preview"><span>PERIODE RENCANA</span><strong>{deadline ? monthLabelFromDate(deadline) : "Pilih deadline"}</strong><small>{deadline ? `Minggu ${week} - ${getWeekRange(deadline, week)}` : "Minggu rencana mengikuti deadline yang dipilih."}</small></div>
        </div></div>
        <div className="planner-create-section"><span className="planner-section-index">02</span><div className="planner-create-section-body"><h3>Penanggung jawab & kolaborator</h3><p>Tentukan PIC utama dan anggota yang akan membantu.</p>
          <fieldset className="planner-fieldset planner-field-wide"><legend>PIC utama <b>*</b></legend><label className="planner-assign-self"><input type="checkbox" checked={assignToMe} onChange={(event) => {
              if (event.target.checked) {
              setAssignedTo(currentMemberId);
              setSelectedCollaborators((current) => current.filter((id) => id !== currentMemberId));
              } else {
                const nextPic = members.find((member) => member.id !== currentMemberId);
                if (nextPic) setAssignedTo(nextPic.id);
            }
          }} /><span>Tetapkan saya sebagai PIC</span><small>{members.find((member) => member.id === currentMemberId)?.name ?? "Anggota saat ini"}</small></label>
            <label className="planner-member-search"><Icon name="search" size={15} /><input type="search" aria-label="Cari PIC utama" value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Cari anggota tim..." /></label>
            <div className="planner-pic-options" role="radiogroup" aria-label="PIC utama">{availablePics.map((member) => <label key={member.id} className={assignedTo === member.id ? "is-selected" : ""}><input type="radio" name="main_pic_selector" value={member.id} checked={assignedTo === member.id} onChange={() => { setAssignedTo(member.id); setSelectedCollaborators((current) => current.filter((id) => id !== member.id)); }} /><Avatar name={member.name} memberId={member.id} size="small" /><span><strong>{member.name}</strong></span></label>)}{availablePics.length === 0 && <p className="planner-member-empty">Tidak ada anggota tim yang cocok.</p>}</div>
            <input type="hidden" name="assigned_to" value={assignedTo} />{fieldErrors.assigned_to && <small className="planner-field-error">{fieldErrors.assigned_to}</small>}
          </fieldset>
          <fieldset className="planner-fieldset planner-field-wide"><legend>Kolaborator <small>Opsional, bisa pilih beberapa</small></legend>
            <label className="planner-member-search"><Icon name="search" size={15} /><input type="search" aria-label="Cari kolaborator" value={collaboratorSearch} onChange={(event) => setCollaboratorSearch(event.target.value)} placeholder="Cari anggota tim..." /></label>
            <div className="planner-collaborator-list">{availableCollaborators.map((member) => <label key={member.id} className={selectedCollaborators.includes(member.id) ? "is-selected" : ""}><input type="checkbox" name="collaborators" value={member.id} checked={selectedCollaborators.includes(member.id)} onChange={(event) => setSelectedCollaborators((current) => event.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id))} /><Avatar name={member.name} memberId={member.id} size="small" /><span>{member.name}</span><small>{selectedCollaborators.includes(member.id) ? "Dipilih" : ""}</small></label>)}{availableCollaborators.length === 0 && <p className="planner-member-empty">Tidak ada anggota tim yang cocok.</p>}</div>
          </fieldset>
        </div></div>
        <div className="planner-create-section"><span className="planner-section-index">03</span><div className="planner-create-section-body"><h3>Checklist</h3><p>Tulis satu item per baris. Baris kosong dan item duplikat akan diabaikan.</p>
          <label className="planner-field planner-field-wide"><span>Item checklist <small>Opsional</small></span><textarea name="checklist" rows={3} value={checklistText} onChange={(event) => setChecklistText(event.target.value)} placeholder={"Tambahkan item checklist\nSiapkan referensi"} /></label>
          {checklistItems.length > 0 && <ul className="planner-checklist-draft">{checklistItems.map((item) => <li key={item}><span>{item}</span><button type="button" aria-label={`Hapus item checklist ${item}`} onClick={() => setChecklistText((current) => current.split("\n").filter((line) => line.trim().toLocaleLowerCase() !== item.toLocaleLowerCase()).join("\n"))}><Icon name="close" size={15} /></button></li>)}</ul>}
        </div></div>
        <div className="planner-assignment-summary"><span>RINGKASAN ASSIGNMENT</span><div className="planner-summary-people"><Avatar name={assignee?.name ?? "Member tidak tersedia"} memberId={assignee?.id} size="small" /><strong>{assignee?.name ?? "Member tidak tersedia"}</strong><span>PIC utama</span>{selectedCollaborators.length > 0 && <><b>,</b><AvatarGroup names={selectedCollaboratorMembers.map((member) => member.name)} memberIds={selectedCollaboratorMembers.map((member) => member.id)} /><span>{selectedCollaborators.length} collaborator</span></>}</div><div className="planner-summary-period"><span>{deadline ? `${monthLabelFromDate(deadline)} - Minggu ${week} - ${getWeekRange(deadline, week)}` : "Pilih deadline"}</span><strong>{deadline ? `Deadline ${formatShortDate(deadline)}` : "Deadline wajib diisi"}</strong></div></div>
      </div>
      {error && <p className="planner-form-error" role="alert">{error}</p>}
      <footer className="planner-drawer-footer"><button className="planner-button planner-button-quiet" type="button" onClick={onClose} disabled={submitting}>Batal</button><button className="planner-button planner-button-primary" type="submit" disabled={submitting || !members.length || (scope === "client" && !clients.length) || !assignedTo}><Icon name={submitting ? "clock" : "plus"} size={16} />{submitting ? "Menyimpan task..." : "Buat task"}</button></footer>
    </form>
  </>;
}

function TaskDetailDrawer({
  task, members, onClose, onStatusChange, onToggleChecklist, onUpdatePic, onUpdateCollaborators, onUpdateDeadline,
  onAddChecklistItem, onEditChecklistItem, onAddNote, onLoadMoreActivities,
  onRetryActivities, activityHasMore, activityLoading, activityError, isUpdating,
}: {
  task: Task; members: Member[]; onClose: () => void; onStatusChange: (id: string, status: TaskStatus) => void; onToggleChecklist: (taskId: string, itemId: string, isCompleted: boolean) => void;
  onUpdatePic: (taskId: string, assignedTo: string) => Promise<boolean>; onUpdateCollaborators: (taskId: string, userIds: string[]) => Promise<boolean>;
  onUpdateDeadline: (taskId: string, deadline: string) => Promise<boolean>; onAddChecklistItem: (taskId: string, label: string) => Promise<boolean>;
  onEditChecklistItem: (taskId: string, itemId: string, title: string) => Promise<boolean>;
  onAddNote: (taskId: string, note: string) => Promise<boolean>;
  onLoadMoreActivities: () => void; onRetryActivities: () => void; activityHasMore: boolean; activityLoading: boolean; activityError: string;
  isUpdating: boolean;
}) {
  const today = usePlannerToday();
  const done = task.checklist.filter((item) => item.done).length;
  const overdueTask = task.deadline < today && !["done", "cancelled"].includes(task.status);
  const [editingPic, setEditingPic] = useState(false);
  const [editingCollaborators, setEditingCollaborators] = useState(false);
  const [picSearch, setPicSearch] = useState("");
  const [collaboratorSearch, setCollaboratorSearch] = useState("");
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [editedDeadline, setEditedDeadline] = useState(task.deadline);
  const [selectedPic, setSelectedPic] = useState(task.picId);
  const [addingChecklist, setAddingChecklist] = useState(false);
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null);
  const [addingNote, setAddingNote] = useState(false);
  const [newChecklistItem, setNewChecklistItem] = useState("");
  const [editedChecklistTitle, setEditedChecklistTitle] = useState("");
  const [newNote, setNewNote] = useState("");
  const [editedCollaborators, setEditedCollaborators] = useState(task.collaboratorIds);
  const notes = task.activity.filter((item) => item.type === "note_added").sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  const creator = members.find((member) => member.id === task.createdById);
  const visiblePicMembers = members.filter((member) => member.name.toLocaleLowerCase().includes(picSearch.trim().toLocaleLowerCase()));
  const selectedPicMember = members.find((member) => member.id === selectedPic);
  const visibleCollaborators = members.filter((member) => member.id !== task.picId
    && member.name.toLocaleLowerCase().includes(collaboratorSearch.trim().toLocaleLowerCase()));
  const scheduledRange = task.scheduledStartAt && task.scheduledEndAt
    ? formatPlannerSchedule(task.scheduledStartAt, task.scheduledEndAt)
    : null;
  const scheduleDate = task.scheduledStartAt ? getPlannerWibDate(task.scheduledStartAt) : today;
  return <>
    <div className="planner-drawer-header planner-detail-header"><div className="planner-detail-heading"><span className="planner-overline">{task.code} <i /> {task.scope === "Client" ? "CLIENT TASK" : "INTERNAL TASK"}</span><h2 id="planner-drawer-title">{task.title}</h2><div className="planner-detail-badges"><StatusBadge status={task.status} /><PriorityBadge priority={task.priority} /></div></div><button className="planner-icon-button" type="button" aria-label="Tutup detail task" onClick={onClose}><Icon name="close" /></button></div>
    <div className="planner-detail-scroll">
      <div className="planner-detail-actions">
        <div className="planner-detail-status"><span>Status saat ini</span><StatusDropdown status={task.status} taskTitle={task.title} disabled={isUpdating} onChange={(status) => onStatusChange(task.id, status)} /></div>
        <span className={`planner-update-state${isUpdating ? " is-active" : ""}`} aria-live="polite">{isUpdating ? "Menyimpan..." : ""}</span>
        <div className="planner-production-action">
          {scheduledRange && <span className="planner-schedule-state"><Icon name="calendar" size={14} />Terjadwal: {scheduledRange}</span>}
          <Link className="planner-schedule-link" href={`/content?view=calendar&mode=week&date=${scheduleDate}&edit_task=${encodeURIComponent(task.id)}`}><Icon name="calendar" size={15} />{scheduledRange ? "Ubah jadwal produksi" : "Jadwalkan produksi"}</Link>
          {scheduledRange && <form action={unscheduleWorkTask.bind(null, task.id)}><WorkflowSubmit confirm="Hapus jadwal produksi ini? Task dan deadline tetap tersimpan di Weekly Work Planner.">Hapus jadwal</WorkflowSubmit></form>}
        </div>
      </div>
      <section className="planner-detail-section">
        <h3>Informasi task</h3>
        <div className="planner-detail-info">
          <div><span>Client</span><strong><ClientMark name={task.client} />{task.client}</strong></div>
          <div><span>Periode rencana</span><strong>Minggu {task.week}<small>{getWeekRange(task.deadline, task.week)}</small></strong></div>
          <div><span>Tanggal mulai</span><strong>{task.startDate ? formatShortDate(task.startDate) : <em className="planner-placeholder">Belum diatur</em>}</strong></div>
          <div>
            <span>Deadline</span>
            <strong className={overdueTask ? "is-overdue" : ""}><Icon name="calendar" size={15} />{formatShortDate(task.deadline)}{overdueTask && <em>Terlambat</em>}</strong>
            {editingDeadline ? <form className="planner-inline-edit-form" onSubmit={async (event) => {
              event.preventDefault();
              if (!editedDeadline || isUpdating) return;
              if (await onUpdateDeadline(task.id, editedDeadline)) setEditingDeadline(false);
            }}>
              <input className="planner-inline-date" type="date" required min={task.startDate ?? undefined} value={editedDeadline} onChange={(event) => setEditedDeadline(event.target.value)} aria-label="Ubah deadline task" disabled={isUpdating} />
              <button className="planner-inline-save" type="submit" disabled={!editedDeadline || editedDeadline === task.deadline || isUpdating}>{isUpdating ? "Menyimpan..." : "Simpan"}</button>
              <button className="planner-inline-save is-quiet" type="button" disabled={isUpdating} onClick={() => { setEditedDeadline(task.deadline); setEditingDeadline(false); }}>Batal</button>
            </form> : <button className="planner-inline-edit" type="button" disabled={isUpdating} onClick={() => { setEditedDeadline(task.deadline); setEditingDeadline(true); }}>Ubah deadline</button>}
          </div>
        </div>
      </section>
      <section className="planner-detail-section">
        <h3>Penanggung jawab & kolaborator</h3>
        <div className="planner-detail-person">
          <Avatar name={task.pic} memberId={task.picId} size="normal" />
          <span><small>PIC utama</small>{editingPic ? <>
            <label className="sr-only" htmlFor={`planner-pic-search-${task.id}`}>Cari PIC utama</label>
            <input id={`planner-pic-search-${task.id}`} className="planner-inline-search" type="search" value={picSearch} onChange={(event) => setPicSearch(event.target.value)} placeholder="Cari anggota aktif" disabled={isUpdating} />
            <select className="planner-inline-select" aria-label="Pilih PIC utama" value={selectedPic} onChange={(event) => setSelectedPic(event.target.value)} disabled={isUpdating}>
              {!visiblePicMembers.some((member) => member.id === selectedPic)
                && (selectedPicMember
                  ? <option value={selectedPicMember.id}>{selectedPicMember.name}</option>
                  : selectedPic === task.picId && <option value={task.picId}>{task.pic}</option>)}
              {visiblePicMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
              {!visiblePicMembers.length && <option disabled>Tidak ada anggota aktif yang cocok</option>}
            </select>
          </> : <strong>{task.pic}</strong>}</span>
          {editingPic ? <>
            <button type="button" disabled={selectedPic === task.picId || isUpdating} onClick={async () => {
              if (await onUpdatePic(task.id, selectedPic)) {
                setEditingPic(false);
                setPicSearch("");
              }
            }}>{isUpdating ? "Menyimpan..." : "Simpan"}</button>
            <button type="button" className="planner-text-action" disabled={isUpdating} onClick={() => { setSelectedPic(task.picId); setPicSearch(""); setEditingPic(false); }}>Batal</button>
          </> : <button type="button" aria-label="Ubah PIC utama" disabled={isUpdating} onClick={() => { setSelectedPic(task.picId); setPicSearch(""); setEditingPic(true); }}>Ubah</button>}
        </div>
        <div className="planner-detail-person planner-detail-collaborators">
          <AvatarGroup names={task.collaborators} memberIds={task.collaboratorIds} />
          <span><small>Kolaborator</small><strong>{task.collaborators.length ? task.collaborators.join(", ") : "Belum ada kolaborator"}</strong></span>
          {!editingCollaborators
            ? <button type="button" aria-label="Ubah kolaborator" disabled={isUpdating} onClick={() => { setEditedCollaborators(task.collaboratorIds); setCollaboratorSearch(""); setEditingCollaborators(true); }}>Ubah</button>
            : <>
              <button type="button" aria-label="Simpan kolaborator" disabled={isUpdating} onClick={async () => {
                const uniqueIds = [...new Set(editedCollaborators)].filter((id) => id !== task.picId);
                if (await onUpdateCollaborators(task.id, uniqueIds)) {
                  setEditingCollaborators(false);
                  setCollaboratorSearch("");
                }
              }}>{isUpdating ? "Menyimpan..." : "Simpan"}</button>
              <button type="button" className="planner-text-action" disabled={isUpdating} onClick={() => { setEditedCollaborators(task.collaboratorIds); setCollaboratorSearch(""); setEditingCollaborators(false); }}>Batal</button>
            </>}
        </div>
        {editingCollaborators && <div className="planner-detail-collab-editor">
          <label className="sr-only" htmlFor={`planner-collaborator-search-${task.id}`}>Cari kolaborator</label>
          <input id={`planner-collaborator-search-${task.id}`} className="planner-inline-search" type="search" value={collaboratorSearch} onChange={(event) => setCollaboratorSearch(event.target.value)} placeholder="Cari anggota aktif" disabled={isUpdating} />
          {visibleCollaborators.map((member) => <label key={member.id}>
            <input type="checkbox" checked={editedCollaborators.includes(member.id)} disabled={isUpdating} onChange={(event) => setEditedCollaborators((current) => event.target.checked ? [...new Set([...current, member.id])] : current.filter((id) => id !== member.id))} />
            <Avatar name={member.name} memberId={member.id} size="small" /><span>{member.name}</span>
          </label>)}
          {!visibleCollaborators.length && <p className="planner-member-empty">Tidak ada anggota aktif yang cocok.</p>}
        </div>}
        <div className="planner-detail-person">
          <Avatar name={task.createdBy} memberId={creator?.id ?? task.createdById} size="normal" />
          <span><small>Dibuat oleh</small><strong>{task.createdBy}</strong></span>
        </div>
      </section>
      <section className="planner-detail-section">
        <div className="planner-detail-section-heading"><h3>Deskripsi & catatan</h3><button className="planner-inline-edit" type="button" disabled={isUpdating} onClick={() => setAddingNote(true)}>+ Tambah catatan</button></div>
        <p className="planner-detail-description">{task.description || "Belum ada deskripsi."}</p>
        {notes.length
          ? notes.map((item) => <article className="planner-detail-note" key={item.id}><div><Avatar name={item.actor} memberId={item.actorId} size="small" /><strong>{item.actor}</strong><time dateTime={item.createdAt}>{formatActivityDate(item.createdAt)}</time></div><p>{item.description}</p></article>)
          : <p className="planner-notes-empty">Belum ada catatan. Tambahkan catatan untuk berbagi update task dengan tim.</p>}
        {addingNote && <form className="planner-add-note" onSubmit={async (event) => {
          event.preventDefault();
          const note = newNote.trim();
          if (!note || isUpdating) return;
          if (await onAddNote(task.id, note)) {
            setNewNote("");
            setAddingNote(false);
          }
        }}>
          <label className="sr-only" htmlFor={`planner-note-${task.id}`}>Catatan task</label>
          <textarea id={`planner-note-${task.id}`} autoFocus rows={3} maxLength={2000} value={newNote} onChange={(event) => setNewNote(event.target.value)} placeholder="Tulis update untuk tim..." disabled={isUpdating} />
          <div>
            <button className="planner-button planner-button-quiet" type="button" disabled={isUpdating} onClick={() => { setAddingNote(false); setNewNote(""); }}>Batal</button>
            <button className="planner-button planner-button-secondary" type="submit" disabled={!newNote.trim() || isUpdating}>{isUpdating ? "Menyimpan..." : "Tambah catatan"}</button>
          </div>
        </form>}
      </section>
      <section className="planner-detail-section"><div className="planner-detail-section-heading"><h3>Checklist</h3><span>{done} dari {task.checklist.length} selesai</span></div><ProgressBar value={task.checklist.length ? Math.round(done / task.checklist.length * 100) : 0} label="Progres checklist" /><div className="planner-checklist">{task.checklist.length ? task.checklist.map((item) => <div key={item.id} className={`planner-checklist-row${item.done ? " is-done" : ""}`}>{editingChecklistId === item.id ? <form className="planner-checklist-edit-form" onSubmit={async (event) => { event.preventDefault(); const title = editedChecklistTitle.trim(); if (!title || isUpdating) return; if (title === item.label) { setEditingChecklistId(null); return; } if (task.checklist.some((other) => other.id !== item.id && other.label.toLocaleLowerCase() === title.toLocaleLowerCase())) return; if (await onEditChecklistItem(task.id, item.id, title)) setEditingChecklistId(null); }}><input autoFocus aria-label="Ubah item checklist" maxLength={200} value={editedChecklistTitle} onChange={(event) => setEditedChecklistTitle(event.target.value)} /><button type="submit" aria-label="Simpan item checklist" disabled={!editedChecklistTitle.trim() || isUpdating}>Simpan</button><button type="button" aria-label="Batalkan edit checklist" disabled={isUpdating} onClick={() => setEditingChecklistId(null)}>Batal</button></form> : <><label><input type="checkbox" checked={item.done} disabled={isUpdating} onChange={(event) => onToggleChecklist(task.id, item.id, event.target.checked)} /><span className="planner-check-custom"><Icon name="check" size={13} /></span><span>{item.label}</span></label><div className="planner-checklist-actions"><button type="button" aria-label={`Ubah ${item.label}`} disabled={isUpdating} onClick={() => { setEditingChecklistId(item.id); setEditedChecklistTitle(item.label); }}>Ubah</button></div></>}</div>) : <p className="planner-checklist-empty">Belum ada item checklist.</p>}</div>{addingChecklist ? <form className="planner-add-checklist" onSubmit={async (event) => { event.preventDefault(); const label = newChecklistItem.trim(); if (!label || isUpdating || task.checklist.some((item) => item.label.toLocaleLowerCase() === label.toLocaleLowerCase())) return; if (await onAddChecklistItem(task.id, label)) { setNewChecklistItem(""); setAddingChecklist(false); } }}><input autoFocus value={newChecklistItem} maxLength={200} onChange={(event) => setNewChecklistItem(event.target.value)} placeholder="Tulis item checklist" aria-label="Item checklist baru" /><button className="planner-button planner-button-secondary" type="submit" disabled={!newChecklistItem.trim() || isUpdating || task.checklist.some((item) => item.label.toLocaleLowerCase() === newChecklistItem.trim().toLocaleLowerCase())}>Simpan</button><button className="planner-button planner-button-quiet" type="button" disabled={isUpdating} onClick={() => { setAddingChecklist(false); setNewChecklistItem(""); }}>Batal</button></form> : <button className="planner-inline-edit" type="button" disabled={isUpdating} onClick={() => { setNewChecklistItem(""); setAddingChecklist(true); }}>+ Tambah item checklist</button>}</section>
      {task.attachments.length > 0 && <section className="planner-detail-section"><h3>Lampiran</h3>{task.attachments.map((file) => <div className="planner-attachment-row" key={file.id}><span className="planner-file-icon"><Icon name="file" size={16} /></span><span><strong>{file.name}</strong><small>{file.driveFileId ? "Google Drive" : file.externalUrl ? "Tautan eksternal" : "Lampiran tersimpan"}</small></span>{file.externalUrl && <a href={file.externalUrl} target="_blank" rel="noreferrer" aria-label={`Buka ${file.name}`}><Icon name="arrow" size={15} /></a>}</div>)}</section>}
      <section className="planner-detail-section planner-activity-section" aria-busy={activityLoading}>
        <h3>Aktivitas</h3>
        {task.activity.filter((item) => item.type !== "note_added").length
          ? <div className="planner-activity-timeline">{task.activity.filter((item) => item.type !== "note_added").map((item) => <div className="planner-activity-item" key={item.id}><Avatar name={item.actor} memberId={item.actorId} size="small" /><div><p><strong>{item.actor}</strong> {item.description}</p><time dateTime={item.createdAt}>{formatActivityDate(item.createdAt)}</time></div></div>)}</div>
          : !activityLoading && !activityError && <p className="planner-activity-empty">Riwayat akan muncul di sini saat task diperbarui.</p>}
        {activityLoading && <p className="planner-activity-loading" role="status">Memuat aktivitas...</p>}
        {activityError && <div className="planner-activity-error" role="alert"><span>{activityError}</span><button className="planner-inline-edit" type="button" disabled={activityLoading} onClick={onRetryActivities}>Coba lagi</button></div>}
        {!activityLoading && !activityError && activityHasMore && <button className="planner-inline-edit" type="button" onClick={onLoadMoreActivities}>Muat aktivitas sebelumnya</button>}
      </section>
    </div>
  </>;
}

function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="planner-empty-state"><span className="planner-empty-icon"><Icon name="calendar" size={20} /></span><strong>{title}</strong><p>{body}</p>{action}</div>;
}

function formatShortDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return new Intl.DateTimeFormat("id-ID", { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

function monthKeyFromLabel(label: string) {
  return parseWeeklyPlannerMonth(label);
}

function monthLabelFromDate(value: string) {
  return formatWeeklyPlannerMonth(value);
}

function getWeekRange(value: string, week: number) {
  const firstDay = `${value.slice(0, 7)}-01`;
  const start = new Date(`${getPlannerWeekStart(firstDay)}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() + (week - 1) * 7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const formatter = new Intl.DateTimeFormat("id-ID", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${formatter.format(start)} – ${formatter.format(end)}`;
}

function formatActivityDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}
