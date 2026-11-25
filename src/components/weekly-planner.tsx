"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MemberAvatar } from "@/components/member-avatar";
import { LoadingState } from "@/components/ui";
import { unscheduleWorkTask } from "@/app/actions/creative-workflow-actions";
import { WorkflowSubmit } from "@/components/workspace/workflow-controls";
import { formatPlannerSchedule, getPlannerWeekNumber, getPlannerWeekStart, getPlannerWibDate } from "@/lib/work-task-period";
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
const internalClientName = "Internal agency";
const PlannerTodayContext = createContext<string | null>(null);
const emptySortingState = Object.fromEntries(WEEKLY_PLANNER_BUCKETS.map((bucket) => [
  bucket,
  { task_ids: [], version: 0 },
])) as PlannerApiPayload["sorting"];

function usePlannerToday() {
  const today = useContext(PlannerTodayContext);
  if (!today) throw new Error("The weekly planner date is unavailable.");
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
  const client = task.task_scope === "internal" ? internalClientName : task.client_name ?? "Unavailable client";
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
    createdBy: task.created_by_name ?? "Unavailable member",
    createdById: task.created_by,
    startDate: task.start_date,
    deadline: task.due_date,
    scheduledStartAt: task.scheduled_start_at,
    scheduledEndAt: task.scheduled_end_at,
    week: getPlannerWeekNumber(task.due_date),
    priority: (task.priority.charAt(0).toUpperCase() + task.priority.slice(1)) as Priority,
    status: task.status,
    pic: task.assigned_to_name ?? "Unavailable member",
    picId: task.assigned_to,
    collaborators: task.collaborators.map((item) => item.name ?? "Unavailable member"),
    collaboratorIds: task.collaborators.map((item) => item.user_id),
    checklist: task.checklist.map((item) => ({ id: item.id, label: item.title, done: item.is_completed })),
    activity: task.activities.map((item) => ({
      id: item.id,
      actorId: item.actor_id,
      actor: item.actor_name ?? "Unavailable member",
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
    throw new Error("error" in result && result.error ? result.error : "The weekly planner is unavailable.");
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
    case "open": return "Open";
    case "in_progress": return "In progress";
    case "in_review": return "In review";
    case "revision": return "Revision";
    case "completed": return "Completed";
    case "all_filters": return "All buckets";
    default: return "Sorting";
  }
}

const statusNames: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  revision: "Revision",
  done: "Done",
  cancelled: "Cancelled",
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
    <button type="button" className="planner-status-trigger" aria-label={`Change status for ${taskTitle ?? "task"}; current status ${statusNames[status]}`} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => { setActiveIndex(statuses.indexOf(status)); setOpen((value) => !value); }} onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); setActiveIndex((index) => (index + (event.key === "ArrowDown" ? 1 : statuses.length - 1)) % statuses.length); }
      if (event.key === "Escape") setOpen(false);
    }}><StatusBadge status={status} /><span className="planner-status-hint">Change status</span><span className="planner-status-chevron"><Icon name="chevron" size={15} /></span></button>
    {open && <div className="planner-status-menu" role="listbox" aria-label="Task status" onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setActiveIndex((index) => (index + (event.key === "ArrowDown" ? 1 : statuses.length - 1)) % statuses.length); }
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(statuses[activeIndex]); }
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); rootRef.current?.querySelector("button")?.focus(); }
    }} tabIndex={0} ref={(element) => { if (element) element.focus(); }}>{statuses.map((item, index) => <button type="button" key={item} role="option" aria-selected={item === status} className={`planner-status-option${item === status ? " is-selected" : ""}${index === activeIndex ? " is-active" : ""}`} onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(item)}><StatusBadge status={item} />{item === status && <Icon name="check" size={14} />}</button>)}</div>}
  </div>;
}

function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`planner-priority planner-priority-${priority.toLowerCase()}`}><i />{priority}</span>;
}

function ClientMark({ name, color }: { name: string; color?: string }) {
  const markColor = name === internalClientName ? "internal" : color ?? colorFor(name, clientPalette);
  return <span className={`planner-client-mark planner-client-${markColor}`}>{initialsFor(name)}</span>;
}

function AvatarGroup({ names, memberIds, limit = 3 }: { names: string[]; memberIds?: string[]; limit?: number }) {
  const shown = names.slice(0, limit);
  return <span className="planner-avatar-group" aria-label={`Collaborators: ${names.join(", ")}`}>
    {shown.map((name, index) => <Avatar key={memberIds?.[index] ?? name} name={name} memberId={memberIds?.[index]} size="small" />)}
    {names.length > limit && <span className="planner-avatar-more">+{names.length - limit}</span>}
  </span>;
}

function ProgressBar({ value, label }: { value: number; label?: string }) {
  return <div className="planner-progress" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? `${value}% complete`}>
    <span style={{ width: `${value}%` }} />
  </div>;
}

export function WeeklyPlanner({ today }: { today: string }) {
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
  const [activeSection, setActiveSection] = useState<"overview" | "tasks" | "workload">("overview");
  const [scopeView, setScopeView] = useState<"agency" | "client">("agency");
  const [selectedClientId, setSelectedClientId] = useState("");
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
        if (active) setLoadError(error instanceof Error ? error.message : "The weekly planner is unavailable.");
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
        throw new Error(result.error || "Task activity could not be loaded.");
      }
      const activities = result.activities.map((item) => ({
        id: item.id,
        actorId: item.actor_id,
        actor: item.actor_name ?? "Unavailable member",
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
      setActivityError(error instanceof Error ? error.message : "Task activity could not be loaded.");
    } finally {
      setActivityLoading(false);
    }
  }

  useEffect(() => {
    if (!selectedClientId && clients.length) setSelectedClientId(clients[0].id);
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
  const completed = monthTasks.filter((task) => task.status === "done").length;
  const overdue = monthTasks.filter((task) => task.deadline < today && !["done", "cancelled"].includes(task.status)).length;
  const inProgress = monthTasks.filter((task) => task.status === "in_progress").length;
  const toDo = monthTasks.filter((task) => task.status === "todo").length;
  const completionRate = monthTasks.length ? Math.round((completed / monthTasks.length) * 100) : 0;
  const clientTasks = monthTasks.filter((task) => task.clientId === selectedClientId);
  const clientDone = clientTasks.filter((task) => task.status === "done").length;
  const clientOverdue = clientTasks.filter((task) => task.deadline < today && !["done", "cancelled"].includes(task.status)).length;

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
      showToast(error instanceof Error ? error.message : "The weekly planner could not be reloaded.", true);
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
      showToast(error instanceof Error ? error.message : "Personal sorting could not be saved.", true);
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
      showToast(error instanceof Error ? error.message : "The task could not be moved.", true);
    }
  }

  async function resetPersonalOrder(resetAll: boolean) {
    if (!tabId || sortingBusy) return;
    const description = resetAll ? "all five sorting buckets" : `${bucketLabel(activeBucket ?? "")} sorting`;
    if (!window.confirm(`Reset ${description}? You can undo this for 10 seconds.`)) return;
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
      showToast(error instanceof Error ? error.message : "Sorting could not be reset.", true);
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
      showToast(error instanceof Error ? error.message : "The sorting action could not be undone.", true);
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
      showToast(error instanceof Error ? error.message : "The task could not be updated.", true);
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

  function changeStatus(id: string, status: TaskStatus) {
    if (mutatingTaskIds.current.has(id)) return;
    const cancellationReason = status === "cancelled" ? window.prompt("Why is this task being cancelled?")?.trim() : undefined;
    if (status === "cancelled" && !cancellationReason) {
      showToast("A cancellation reason is required.", true);
      return;
    }
    void mutateTask({ action: "status", task_id: id, status, cancellation_reason: cancellationReason }, `Task status updated to ${statusNames[status]}`);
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
      showToast("Task created and saved");
    } catch (error) {
      const message = error instanceof Error ? error.message : "The task could not be created.";
      setCreateTaskError(message);
      showToast(message, true);
    } finally {
      setCreatingTask(false);
    }
  }

  function toggleChecklist(taskId: string, itemId: string, isCompleted: boolean) {
    void mutateTask({ action: "checklist_toggle", task_id: taskId, checklist_id: itemId, is_completed: isCompleted }, "Checklist updated");
  }

  function updatePic(taskId: string, assignedTo: string) {
    return mutateTask({ action: "assignee", task_id: taskId, assigned_to: assignedTo }, "Main PIC updated");
  }

  function updateCollaborators(taskId: string, userIds: string[]) {
    return mutateTask({ action: "collaborators", task_id: taskId, user_ids: userIds }, "Collaborators updated");
  }

  function updateDeadline(taskId: string, deadline: string) {
    return mutateTask({ action: "deadline", task_id: taskId, due_date: deadline }, "Deadline updated")
      .then((saved) => {
        if (saved) setSelectedMonth(monthLabelFromDate(deadline));
        return saved;
      });
  }

  function addChecklistItem(taskId: string, label: string) {
    return mutateTask({ action: "checklist_add", task_id: taskId, title: label }, "Checklist item added");
  }

  function editChecklistItem(taskId: string, itemId: string, title: string) {
    return mutateTask({ action: "checklist_edit", task_id: taskId, checklist_id: itemId, title }, "Checklist item updated");
  }

  function addTaskNote(taskId: string, note: string) {
    return mutateTask({ action: "note", task_id: taskId, note }, "Note saved");
  }

  const monthOptions = Array.from(new Set([selectedMonth, ...tasks.map((task) => monthLabelFromDate(task.deadline))]));

  if (loading) {
    return <div className="weekly-planner" aria-busy="true"><LoadingState label="Memuat rencana mingguan…" /></div>;
  }
  if (loadError) {
    return <div className="weekly-planner"><EmptyState title="Planner data could not be loaded" body={loadError} action={<button className="planner-button planner-button-secondary" type="button" onClick={() => {
      setLoading(true);
      const activeTabId = tabId || getPlannerTabId();
      setTabId(activeTabId);
      requestPlanner("GET", undefined, activeTabId).then(applyPlannerData).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : "The weekly planner is unavailable.")).finally(() => setLoading(false));
    }}>Try again</button>} /></div>;
  }

  return <PlannerTodayContext.Provider value={today}><div className="weekly-planner">
    <header className="planner-page-header">
      <div className="planner-title-group">
        <div className="planner-title-line"><span className="planner-title-icon"><Icon name="calendar" size={20} /></span><span className="planner-eyebrow">STUDIO OPERATIONS · {selectedMonth.toUpperCase()} PLAN</span></div>
        <BabeAgencyWordmark />
        <p>Make space for the work that moves every client forward.</p>
      </div>
      <div className="planner-header-actions">
        <label className="planner-month-select"><Icon name="calendar" size={16} /><select aria-label="Select month" value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)}>{monthOptions.map((month) => <option key={month}>{month}</option>)}</select><Icon name="chevron" size={15} /></label>
        <button className="planner-button planner-button-primary" type="button" onClick={() => { setSelectedTaskId(null); setCreateTaskError(""); setDrawer("create"); }}><Icon name="plus" size={17} /> New task</button>
      </div>
    </header>

    <div className="planner-view-toolbar">
      <div className="planner-scope-switch" role="tablist" aria-label="Planner scope">
        <button type="button" role="tab" aria-selected={scopeView === "agency"} className={scopeView === "agency" ? "is-active" : ""} onClick={() => setScopeView("agency")}>Agency view</button>
        <button type="button" role="tab" aria-selected={scopeView === "client"} className={scopeView === "client" ? "is-active" : ""} onClick={() => setScopeView("client")}>Client view</button>
      </div>
      {scopeView === "client" && <label className="planner-client-picker"><ClientMark name={selectedClient} /><select aria-label="Choose a client" value={selectedClientId} onChange={(event) => setSelectedClientId(event.target.value)}>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select><Icon name="chevron" size={15} /></label>}
      <nav className="planner-sections" aria-label="Planner sections">
        <button type="button" className={activeSection === "overview" ? "is-active" : ""} onClick={() => setActiveSection("overview")}>Overview</button>
        <button type="button" className={activeSection === "tasks" ? "is-active" : ""} onClick={() => setActiveSection("tasks")}>Weekly tasks <span>{viewTasks.length}</span></button>
        <button type="button" className={activeSection === "workload" ? "is-active" : ""} onClick={() => setActiveSection("workload")}>Team workload</button>
      </nav>
    </div>

    {activeSection === "overview" && <OverviewSection
      tasks={scopeView === "client" ? clientTasks : monthTasks}
      total={scopeView === "client" ? clientTasks.length : monthTasks.length}
      completed={scopeView === "client" ? clientDone : completed}
      inProgress={scopeView === "client" ? clientTasks.filter((task) => task.status === "in_progress").length : inProgress}
      toDo={scopeView === "client" ? clientTasks.filter((task) => task.status === "todo").length : toDo}
      overdue={scopeView === "client" ? clientOverdue : overdue}
      completionRate={scopeView === "client" ? (clientTasks.length ? Math.round((clientDone / clientTasks.length) * 100) : 0) : completionRate}
      month={selectedMonth}
      onOpenTask={openTask}
      onGoToTasks={() => setActiveSection("tasks")}
      clientName={selectedClient}
      members={members}
      scopeView={scopeView}
      onStatusChange={changeStatus}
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
      undoActions={undoActions}
      now={clock}
      onMoveTask={(taskId, position, actionType) => void movePersonalTask(taskId, position, actionType)}
      onResetCurrent={() => void resetPersonalOrder(false)}
      onResetAll={() => void resetPersonalOrder(true)}
      onUndo={(undoId) => void undoPersonalOrder(undoId)}
      onReload={() => void reloadPlanner()}
    />}

    {activeSection === "workload" && <WorkloadSection tasks={scopeView === "client" ? clientTasks : monthTasks} clientName={scopeView === "client" ? selectedClient : ""} members={members} />}

    {drawer &&     <div className="planner-drawer-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !creatingTask) setDrawer(null); }}>
      <aside className={`planner-drawer${drawer === "detail" ? " planner-drawer-detail" : " planner-drawer-create"}`} role="dialog" aria-modal="true" aria-labelledby="planner-drawer-title">
        {drawer === "create"
          ? <CreateTaskDrawer clientDefault={scopeView === "client" ? selectedClientId : clients[0]?.id ?? ""} clients={clients} members={members} currentMemberId={currentMemberId} onClose={() => setDrawer(null)} onSubmit={createTask} submitting={creatingTask} error={createTaskError} />
          : selectedTask && <TaskDetailDrawer key={selectedTask.id} task={selectedTask} members={members} onClose={() => setDrawer(null)} onStatusChange={changeStatus} onToggleChecklist={toggleChecklist} onUpdatePic={updatePic} onUpdateCollaborators={updateCollaborators} onUpdateDeadline={updateDeadline} onAddChecklistItem={addChecklistItem} onEditChecklistItem={editChecklistItem} onAddNote={addTaskNote} onLoadMoreActivities={() => void loadTaskActivities(selectedTask.id, activityPage + 1)} onRetryActivities={() => void loadTaskActivities(selectedTask.id, 1)} activityHasMore={activityHasMore} activityLoading={activityLoading} activityError={activityError} isUpdating={mutatingTaskId === selectedTask.id} />}
      </aside>
    </div>}
    {toast && <div className={`planner-toast${toastError ? " planner-toast-error" : ""}`} role={toastError ? "alert" : "status"}><span>{toastError ? "!" : <Icon name="check" size={16} />}</span>{toast}</div>}
  </div></PlannerTodayContext.Provider>;
}

function OverviewSection({
  tasks, total, completed, inProgress, toDo, overdue, completionRate, onOpenTask, onGoToTasks, clientName, members, scopeView, onStatusChange, month,
}: {
  tasks: Task[]; total: number; completed: number; inProgress: number; toDo: number; overdue: number; completionRate: number;
  onOpenTask: (task: Task) => void; onGoToTasks: () => void; clientName: string; members: Member[]; scopeView: "agency" | "client"; onStatusChange: (id: string, status: TaskStatus) => void; month: string;
}) {
  const today = usePlannerToday();
  const upcoming = tasks.filter((task) => task.deadline >= today && !["done", "cancelled"].includes(task.status)).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 4);
  const lateTasks = tasks.filter((task) => task.deadline < today && !["done", "cancelled"].includes(task.status)).sort((a, b) => a.deadline.localeCompare(b.deadline));
  return <section className="planner-overview">
    {scopeView === "client" && <div className="planner-client-banner">
      <span className="planner-client-avatar"><ClientMark name={clientName} /></span>
      <div><span className="planner-overline">CLIENT WORKSPACE</span><h2>{clientName}</h2><p>{month} · Shared team workspace</p></div>
      <div className="planner-client-banner-progress"><span>Monthly completion</span><strong>{completionRate}%</strong><ProgressBar value={completionRate} /></div>
    </div>}
    <div className="planner-kpi-grid">
      <KpiCard label="Total tasks" value={total} detail={scopeView === "client" ? "for this client" : "across all clients"} icon={<Icon name="grid" size={18} />} tone="green" />
      <KpiCard label="To do" value={toDo} detail="ready to pick up" icon={<span className="planner-kpi-dot dot-todo" />} />
      <KpiCard label="In progress" value={inProgress} detail="moving this week" icon={<span className="planner-kpi-dot dot-progress" />} />
      <KpiCard label="Completed" value={completed} detail={`${completionRate}% of this month`} icon={<Icon name="check" size={18} />} tone="sage" />
      <KpiCard label="Overdue" value={overdue} detail={overdue ? "needs a quick check" : "you're all caught up"} icon={<Icon name="clock" size={18} />} tone={overdue ? "alert" : "neutral"} />
    </div>

    <div className="planner-overview-grid">
      <section className="planner-card planner-month-progress">
        <div className="planner-card-heading"><div><span className="planner-overline">MONTHLY OVERVIEW</span><h2>{scopeView === "client" ? "Client progress" : "A month in motion"}</h2></div><span className="planner-period-pill">{month.toUpperCase()}</span></div>
        <div className="planner-progress-summary"><div><strong>{completionRate}%</strong><span>of monthly work completed</span></div><div className="planner-donut" style={{ "--progress": `${completionRate}%` } as React.CSSProperties}><span>{completionRate}%</span></div></div>
        <ProgressBar value={completionRate} label="Monthly completion" />
        <div className="planner-progress-legend"><span><i className="legend-done" />{completed} completed</span><span><i className="legend-remaining" />{Math.max(0, total - completed)} remaining</span></div>
        <div className="planner-weekly-progress">{Array.from({ length: weeksInMonth(month) }, (_, index) => index + 1).map((week) => {
          const weekTasks = tasks.filter((task) => task.week === week);
          const done = weekTasks.filter((task) => task.status === "done").length;
          const progress = weekTasks.length ? Math.round((done / weekTasks.length) * 100) : 0;
          return <div className="planner-week-progress-row" key={week}><span>Week {week}</span><ProgressBar value={progress} /><span>{weekTasks.length ? `${done}/${weekTasks.length}` : "—"}</span></div>;
        })}</div>
        <button className="planner-text-button" type="button" onClick={onGoToTasks}>Explore weekly plan <Icon name="arrow" size={15} /></button>
      </section>

      <section className="planner-card planner-deadline-card">
        <div className="planner-card-heading"><div><span className="planner-overline">NEXT UP</span><h2>Upcoming deadlines</h2></div><span className="planner-count-pill">{upcoming.length} tasks</span></div>
        {upcoming.length ? <div className="planner-deadline-list">{upcoming.map((task) => <TaskPeek key={task.id} task={task} onOpen={onOpenTask} />)}</div> : <EmptyState title="Nothing due soon" body="Your next deadlines will show up here." />}
        {lateTasks.length > 0 && <div className="planner-overdue-note"><span className="planner-overdue-icon"><Icon name="clock" size={15} /></span><span><strong>{lateTasks.length} overdue {lateTasks.length === 1 ? "task" : "tasks"}</strong><small>Check in with the task owner</small></span><button type="button" onClick={() => onOpenTask(lateTasks[0])} aria-label="Open overdue task"><Icon name="arrow" size={15} /></button></div>}
      </section>
    </div>

    <section className="planner-card planner-current-week">
      <div className="planner-card-heading"><div><span className="planner-overline">{getWeekRange(today, getPlannerWeekNumber(today)).toUpperCase()}</span><h2>Current week <span className="planner-live-dot" /></h2></div><button className="planner-text-button" type="button" onClick={onGoToTasks}>See all tasks <Icon name="arrow" size={15} /></button></div>
      <div className="planner-current-task-list">{tasks.filter((task) => task.week === getPlannerWeekNumber(today)).slice(0, 3).map((task) => <TaskLine key={task.id} task={task} onOpen={onOpenTask} onStatusChange={onStatusChange} />)}</div>
    </section>
    {scopeView === "client" && <PicDistribution tasks={tasks} clientName={clientName} members={members} />}
  </section>;
}

function PicDistribution({ tasks, clientName, members }: { tasks: Task[]; clientName: string; members: Member[] }) {
  const distribution = members.map((member) => {
    const assigned = tasks.filter((task) => task.pic === member.name);
    return { ...member, assigned, done: assigned.filter((task) => task.status === "done").length };
  }).filter((member) => member.assigned.length);
  return <section className="planner-card planner-pic-distribution"><div className="planner-card-heading"><div><span className="planner-overline">OWNERSHIP</span><h2>PIC distribution</h2></div><span className="planner-count-pill">{clientName}</span></div><div className="planner-pic-distribution-list">{distribution.map((member) => <div className="planner-pic-distribution-row" key={member.name}><Avatar name={member.name} memberId={member.id} size="normal" /><div><strong>{member.name}</strong><small>{member.done} of {member.assigned.length} complete</small></div><ProgressBar value={member.assigned.length ? Math.round(member.done / member.assigned.length * 100) : 0} /><span>{member.assigned.length}</span></div>)}</div></section>;
}

function KpiCard({ label, value, detail, icon, tone = "neutral" }: { label: string; value: number; detail: string; icon: ReactNode; tone?: string }) {
  return <article className={`planner-kpi planner-kpi-${tone}`}><div className="planner-kpi-top"><span>{label}</span><span className="planner-kpi-icon">{icon}</span></div><strong>{value.toString().padStart(2, "0")}</strong><small>{detail}</small></article>;
}

function TaskWorkspace({
  tasks, allTasks, activeBucket, bucketTaskIds, filters, onFilterChange, view, onViewChange, onOpenTask, onStatusChange, onClearFilters, scopeView, clients, members, month, onCreate,
  sortingBusy, sortingConflict, undoActions, now, onMoveTask, onResetCurrent, onResetAll, onUndo, onReload,
}: {
  tasks: Task[]; allTasks: Task[]; filters: { search: string; client: string; week: string; pic: string; status: string; priority: string };
  activeBucket: WeeklyPlannerBucket | null; bucketTaskIds: string[];
  onFilterChange: (key: keyof typeof filters, value: string) => void; view: "weekly" | "table" | "month"; onViewChange: (view: "weekly" | "table" | "month") => void;
  onOpenTask: (task: Task) => void; onStatusChange: (id: string, status: TaskStatus) => void; onClearFilters: () => void; scopeView: "agency" | "client"; clients: Client[]; members: Member[]; month: string; onCreate: () => void;
  sortingBusy: boolean; sortingConflict: boolean; undoActions: PlannerApiPayload["undoActions"]; now: number;
  onMoveTask: (taskId: string, targetPosition: number, actionType: "drag" | "move_up" | "move_down") => void;
  onResetCurrent: () => void; onResetAll: () => void; onUndo: (undoId: string) => void; onReload: () => void;
}) {
  const draggedTaskId = useRef<string | null>(null);
  const hasFilters = Object.values(filters).some(Boolean);
  const clientOptions = [...clients.map((client) => client.name), internalClientName];
  const weekOptions = [...new Set(allTasks.map((task) => String(task.week)))]
    .sort((left, right) => Number(left) - Number(right));
  const groupedTasks = [...new Set(tasks.map((task) => task.week))]
    .sort((left, right) => left - right)
    .map((week) => ({ week, tasks: tasks.filter((task) => task.week === week) }));
  return <section className="planner-tasks-workspace">
    <div className="planner-task-workspace-heading"><div><span className="planner-overline">{scopeView === "client" ? "CLIENT DELIVERY" : "AGENCY PLANNING"}</span><h2>{scopeView === "client" ? "Client task plan" : "Weekly task plan"}</h2><p>Keep the next steps visible and the right people in the loop.</p></div><button className="planner-button planner-button-secondary" type="button" onClick={onCreate}><Icon name="plus" size={16} /> Add task</button></div>
    <div className="planner-filter-bar">
      <label className="planner-search"><Icon name="search" size={16} /><input type="search" aria-label="Search tasks" placeholder="Search tasks or clients..." value={filters.search} onChange={(event) => onFilterChange("search", event.target.value)} /><kbd>⌘ K</kbd></label>
      <FilterSelect label="Client" value={filters.client} options={clientOptions} onChange={(value) => onFilterChange("client", value)} />
      <FilterSelect label="Week" value={filters.week} options={weekOptions} labels={weekOptions.map((week) => `Week ${week}`)} onChange={(value) => onFilterChange("week", value)} />
      <FilterSelect label="Main PIC" value={filters.pic} options={members.map((member) => member.name)} onChange={(value) => onFilterChange("pic", value)} />
      <FilterSelect label="Status" value={filters.status} options={Object.keys(statusNames)} labels={Object.values(statusNames)} onChange={(value) => onFilterChange("status", value)} />
      <FilterSelect label="Priority" value={filters.priority} options={["Low", "Medium", "High"]} onChange={(value) => onFilterChange("priority", value)} />
      {hasFilters && <button className="planner-clear-filters" type="button" onClick={onClearFilters}>Clear</button>}
    </div>
    <div className="planner-list-toolbar"><div className="planner-results-label"><strong>{tasks.length}</strong> tasks <span>·</span> {scopeView === "client" ? "this client" : "all clients"}</div><div className="planner-list-views" role="tablist" aria-label="Task layout">
      {([["weekly", "Weekly list", "list"], ["table", "Table", "table"], ["month", "Month", "grid"]] as const).map(([key, label, icon]) => <button key={key} type="button" role="tab" aria-selected={view === key} className={view === key ? "is-active" : ""} onClick={() => onViewChange(key)}><Icon name={icon} size={15} /><span>{label}</span></button>)}
    </div></div>
    <div className="planner-personal-sort-toolbar">
      <span>{activeBucket ? `Personal order · ${bucketLabel(activeBucket)}` : "Choose a task status to reorder its bucket."}</span>
      <button className="planner-button planner-button-secondary" type="button" disabled={!activeBucket || sortingBusy} onClick={onResetCurrent}>Reset current bucket</button>
      <button className="planner-button planner-button-secondary" type="button" disabled={sortingBusy} onClick={onResetAll}>Reset all five</button>
    </div>
    {sortingConflict && <div className="planner-sort-conflict" role="alert">
      <span>Sorting changed in another tab. Reload the latest list before continuing.</span>
      <button className="planner-button planner-button-secondary" type="button" disabled={sortingBusy} onClick={onReload}>Reload list</button>
    </div>}
    {!tasks.length ? <EmptyState title={hasFilters ? "No tasks match these filters" : "A fresh month ahead"} body={hasFilters ? "Try a different search or clear a filter to see more work." : "Create the first task for this planning period."} action={hasFilters ? <button className="planner-button planner-button-secondary" type="button" onClick={onClearFilters}>Clear filters</button> : <button className="planner-button planner-button-primary" type="button" onClick={onCreate}><Icon name="plus" size={16} /> Create first task</button>} /> :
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
        : view === "weekly" ? <div className="planner-week-list">{groupedTasks.filter((group) => group.tasks.length).map(({ week, tasks: weekTasks }) => <WeekGroup key={week} week={week} tasks={weekTasks} allTasks={allTasks} onOpenTask={onOpenTask} onStatusChange={onStatusChange} />)}</div>
        : view === "table" ? <TaskTable tasks={tasks} onOpenTask={onOpenTask} onStatusChange={onStatusChange} />
          : <MonthGrid tasks={tasks} month={month} onOpenTask={onOpenTask} />}
    {undoActions.length > 0 && <div className="planner-undo-stack" aria-label="Recent sorting actions">
      {undoActions.map((action, index) => {
        const remainingSeconds = Math.max(0, Math.ceil((Date.parse(action.expires_at) - now) / 1000));
        if (!remainingSeconds) return null;
        const actionLabel = action.action_type === "reset_all"
          ? "Reset all five buckets"
          : action.action_type === "reset_current"
            ? `Reset ${bucketLabel(action.bucket_key)} bucket`
            : `Reordered ${bucketLabel(action.bucket_key)} tasks`;
        return <div className="planner-undo-item" key={action.id}>
          <span>{actionLabel} · {remainingSeconds}s</span>
          <button
            type="button"
            aria-label={`Undo ${actionLabel}`}
            title={index !== 0 ? "Undo the newest action first." : undefined}
            disabled={sortingBusy || index !== 0}
            onClick={() => onUndo(action.id)}
          >Undo</button>
        </div>;
      })}
    </div>}
  </section>;
}

function FilterSelect({ label, value, options, labels, onChange }: { label: string; value: string; options: string[]; labels?: string[]; onChange: (value: string) => void }) {
  return <label className="planner-filter-select"><span>{label}</span><select aria-label={`Filter by ${label.toLowerCase()}`} value={value} onChange={(event) => onChange(event.target.value)}><option value="">All</option>{options.map((option, index) => <option key={option} value={option}>{labels?.[index] ?? option}</option>)}</select><Icon name="chevron" size={14} /></label>;
}

function WeekGroup({ week, tasks, allTasks, onOpenTask, onStatusChange }: { week: number; tasks: Task[]; allTasks: Task[]; onOpenTask: (task: Task) => void; onStatusChange: (id: string, status: TaskStatus) => void }) {
  const [open, setOpen] = useState(true);
  const done = tasks.filter((task) => task.status === "done").length;
  const progress = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  return <section className="planner-week-group">
    <button className="planner-week-heading" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className={`planner-week-chevron${open ? " is-open" : ""}`}><Icon name="chevron" size={16} /></span>
      <span className="planner-week-title"><strong>Week {week}</strong><span>{getWeekRange(tasks[0].deadline, week)}</span></span>
      <span className="planner-week-task-count">{tasks.length} tasks <i>·</i> {done} done</span>
      <span className="planner-week-progress"><ProgressBar value={progress} /><small>{progress}%</small></span>
      <span className="planner-week-remaining">{allTasks.filter((task) => task.week === week && !["done", "cancelled"].includes(task.status)).length} open</span>
    </button>
    {open && <div className="planner-week-tasks">{tasks.map((task) => <TaskLine key={task.id} task={task} onOpen={onOpenTask} onStatusChange={onStatusChange} />)}</div>}
  </section>;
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
      <span className="planner-task-title">{task.title}<span className="planner-task-id">{task.code}</span><span className="planner-task-id">Week {task.week}</span></span>
      <span className="planner-task-client"><ClientMark name={task.client} /><span>{task.client}</span></span>
      <span className="planner-task-owner"><Avatar name={task.pic} memberId={task.picId} size="small" /><span>{task.pic}</span></span>
      <span className="planner-task-collaborators"><AvatarGroup names={task.collaborators} memberIds={task.collaboratorIds} /></span>
      <span className={`planner-task-deadline${isOverdue ? " is-overdue" : ""}`}><Icon name="calendar" size={14} />{formatShortDate(task.deadline)}{isOverdue && <em>Overdue</em>}</span>
      <span className="planner-task-priority"><PriorityBadge priority={task.priority} /></span>
    </button>
    <StatusDropdown status={task.status} taskTitle={task.title} className="planner-status-select" onChange={(status) => onStatusChange(task.id, status)} />
    {(onMoveUp || onMoveDown) && <div className="planner-sort-controls" aria-label={`Sorting controls for ${task.title}`}>
      <button type="button" aria-label={`Move ${task.title} up`} disabled={!canMoveUp || sortingDisabled} onClick={(event) => { event.stopPropagation(); onMoveUp?.(); }}>↑</button>
      <button type="button" aria-label={`Move ${task.title} down`} disabled={!canMoveDown || sortingDisabled} onClick={(event) => { event.stopPropagation(); onMoveDown?.(); }}>↓</button>
    </div>}
    <button className="planner-task-more" type="button" aria-label={`Open ${task.title}`} onClick={() => onOpen(task)}><Icon name="more" size={17} /></button>
  </article>;
}

function TaskTable({ tasks, onOpenTask, onStatusChange }: { tasks: Task[]; onOpenTask: (task: Task) => void; onStatusChange: (id: string, status: TaskStatus) => void }) {
  const today = usePlannerToday();
  return <div className="planner-table-wrap"><table className="planner-task-table"><thead><tr><th>Task</th><th>Client</th><th>Main PIC</th><th>Collaborators</th><th>Deadline</th><th>Priority</th><th>Status</th></tr></thead><tbody>{tasks.map((task) => <tr key={task.id}><td><button className="planner-table-title" type="button" onClick={() => onOpenTask(task)}>{task.title}<small>{task.code} · Week {task.week}</small></button></td><td><span className="planner-table-client"><ClientMark name={task.client} />{task.client}</span></td><td><span className="planner-table-person"><Avatar name={task.pic} memberId={task.picId} size="small" />{task.pic}</span></td><td><AvatarGroup names={task.collaborators} memberIds={task.collaboratorIds} /></td><td className={task.deadline < today && !["done", "cancelled"].includes(task.status) ? "is-overdue" : ""}>{formatShortDate(task.deadline)}</td><td><PriorityBadge priority={task.priority} /></td><td><StatusDropdown status={task.status} taskTitle={task.title} onChange={(status) => onStatusChange(task.id, status)} className="planner-table-status" /></td></tr>)}</tbody></table></div>;
}

function MonthGrid({ tasks, month, onOpenTask }: { tasks: Task[]; month: string; onOpenTask: (task: Task) => void }) {
  const today = usePlannerToday();
  const monthKey = monthKeyFromLabel(month);
  const [year, monthNumber] = monthKey.split("-").map(Number);
  const days = Array.from({ length: new Date(Date.UTC(year, monthNumber, 0)).getUTCDate() }, (_, index) => index + 1);
  const offset = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  return <section className="planner-card planner-month-grid"><div className="planner-calendar-weekdays">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day}>{day}</span>)}</div><div className="planner-calendar-days">{Array.from({ length: offset }).map((_, index) => <span key={`blank-${index}`} />)}{days.map((day) => {
    const dayTasks = tasks.filter((task) => Number(task.deadline.slice(8, 10)) === day);
    const date = `${monthKey}-${String(day).padStart(2, "0")}`;
    return <div className={`planner-calendar-day${date === today ? " is-today" : ""}`} key={day}><span className="planner-day-number">{day}</span>{dayTasks.slice(0, 2).map((task) => <button className={`planner-calendar-task planner-calendar-${task.clientColor}`} key={task.id} type="button" onClick={() => onOpenTask(task)}>{task.title}</button>)}{dayTasks.length > 2 && <small>+{dayTasks.length - 2} more</small>}</div>;
  })}</div></section>;
}

function WorkloadSection({ tasks, clientName, members }: { tasks: Task[]; clientName: string; members: Member[] }) {
  const today = usePlannerToday();
  const [memberFilter, setMemberFilter] = useState("");
  const workload = members.map((member) => {
    const mainTasks = tasks.filter((task) => task.pic === member.name);
    const sharedTasks = tasks.filter((task) => task.collaborators.includes(member.name));
    const countStatus = (status: TaskStatus) => mainTasks.filter((task) => task.status === status).length;
    const late = mainTasks.filter((task) => task.deadline < today && !["done", "cancelled"].includes(task.status)).length;
    const done = countStatus("done");
    return { ...member, mainTasks, sharedTasks, done, inProgress: countStatus("in_progress"), review: countStatus("review"), revision: countStatus("revision"), late, completion: mainTasks.length ? Math.round((done / mainTasks.length) * 100) : 0 };
  }).filter((member) => !memberFilter || member.name === memberFilter);
  return <section className="planner-workload">
    <div className="planner-task-workspace-heading"><div><span className="planner-overline">PEOPLE & CAPACITY</span><h2>{clientName ? `${clientName} team workload` : "Team workload"}</h2><p>Main PIC work and collaboration, counted separately.</p></div><label className="planner-workload-filter"><Icon name="users" size={16} /><select aria-label="Filter by team member" value={memberFilter} onChange={(event) => setMemberFilter(event.target.value)}><option value="">All team members</option>{members.map((member) => <option key={member.name}>{member.name}</option>)}</select><Icon name="chevron" size={14} /></label></div>
    <div className="planner-workload-summary"><div><span>Agency tasks</span><strong>{tasks.length}</strong><small>Counted once by task, not by collaborator</small></div><div><span>Primary ownership</span><strong>{tasks.length}</strong><small>Each task has one Main PIC</small></div><div><span>Collaboration links</span><strong>{tasks.reduce((sum, task) => sum + task.collaborators.length, 0)}</strong><small>Shared assignments across the team</small></div></div>
    <div className="planner-member-grid">{workload.map((member) => <article className="planner-member-card" key={member.name}><div className="planner-member-header"><Avatar name={member.name} size="large" /><div><strong>{member.name}</strong><span>Agency member</span></div><button type="button" className="planner-task-more" aria-label={`More workload options for ${member.name}`}><Icon name="more" size={17} /></button></div><div className="planner-member-load"><div><span>Main PIC</span><strong>{member.mainTasks.length}</strong></div><div><span>Collaborator</span><strong>{member.sharedTasks.length}</strong></div><div><span>Completed</span><strong>{member.done}</strong></div></div><div className="planner-member-statuses"><span><i className="dot-progress" />{member.inProgress} in progress</span><span><i className="dot-review" />{member.review} review</span><span><i className="dot-revision" />{member.revision} revision</span><span className={member.late ? "is-overdue" : ""}><i className="dot-overdue" />{member.late} overdue</span></div><div className="planner-member-progress"><ProgressBar value={member.completion} /><span>{member.completion}% complete</span></div><div className="planner-member-shared"><AvatarGroup names={member.sharedTasks.map((task) => task.pic)} limit={4} /><small>Working with {member.sharedTasks.length} {member.sharedTasks.length === 1 ? "task" : "tasks"}</small></div></article>)}</div>
    <p className="planner-workload-footnote"><span><Icon name="users" size={15} /></span> Collaborator assignments are shown as shared work and never increase the agency task total.</p>
  </section>;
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
    if (!title) errors.title = "Enter a task title.";
    if (scope === "client" && !selectedClient) errors.client_id = "Select a client.";
    if (!deadline) errors.deadline = "Choose a deadline.";
    if (startDate && deadline && startDate > deadline) errors.start_date = "Start date must be on or before the deadline.";
    if (!assignedTo || !members.some((member) => member.id === assignedTo)) errors.assigned_to = "Choose an active team member as the Main PIC.";
    if (Object.keys(errors).length) {
      event.preventDefault();
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    onSubmit(event);
  }
  return <>
    <div className="planner-drawer-header"><div><span className="planner-overline">ADD TO THE PLAN</span><h2 id="planner-drawer-title">Create a task</h2><p>Give the team a clear next step.</p></div><button className="planner-icon-button" type="button" aria-label="Close create task panel" onClick={onClose} disabled={submitting}><Icon name="close" /></button></div>
    <form className="planner-create-form" onSubmit={submitForm} noValidate>
      <div className="planner-create-scroll">
        <div className="planner-create-section"><span className="planner-section-index">01</span><div className="planner-create-section-body"><h3>Basic information</h3><p>Set the task context and due date.</p>
          <label className="planner-field planner-field-wide"><span>Task title <b>*</b></span><input name="title" required aria-required="true" aria-invalid={Boolean(fieldErrors.title)} aria-describedby={fieldErrors.title ? "create-task-title-error" : undefined} maxLength={200} placeholder="e.g. Draft the November campaign brief" autoFocus />{fieldErrors.title && <small className="planner-field-error" id="create-task-title-error">{fieldErrors.title}</small>}</label>
          <label className="planner-field planner-field-wide"><span>Description <small>Optional</small></span><textarea name="description" rows={3} maxLength={2000} placeholder="Add context, links or a useful handoff note..." /></label>
          <fieldset className="planner-fieldset planner-field-wide"><legend>Task scope</legend><div className="planner-scope-options">{clients.length > 0 && <label className={scope === "client" ? "is-selected" : ""}><input type="radio" name="scope" value="client" checked={scope === "client"} onChange={() => setScope("client")} /><span><ClientMark name={clients[0].name} /><strong>Client task</strong></span></label>}<label className={scope === "internal" ? "is-selected" : ""}><input type="radio" name="scope" value="internal" checked={scope === "internal"} onChange={() => setScope("internal")} /><span><ClientMark name={internalClientName} /><strong>Internal agency</strong></span></label></div></fieldset>
          {scope === "client" && <label className="planner-field planner-field-wide"><span>Client <b>*</b></span><select name="client_id" required aria-required="true" aria-invalid={Boolean(fieldErrors.client_id)} aria-describedby={fieldErrors.client_id ? "create-task-client-error" : undefined} value={selectedClient} onChange={(event) => setSelectedClient(event.target.value)}><option value="" disabled>Select a client</option>{clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select>{fieldErrors.client_id && <small className="planner-field-error" id="create-task-client-error">{fieldErrors.client_id}</small>}</label>}
          <div className="planner-form-grid"><label className="planner-field"><span>Start date <small>Optional</small></span><input type="date" name="start_date" aria-invalid={Boolean(fieldErrors.start_date)} aria-describedby={fieldErrors.start_date ? "create-task-start-error" : undefined} max={deadline || undefined} />{fieldErrors.start_date && <small className="planner-field-error" id="create-task-start-error">{fieldErrors.start_date}</small>}</label>
            <label className="planner-field"><span>Deadline <b>*</b></span><input type="date" name="deadline" required aria-required="true" aria-invalid={Boolean(fieldErrors.deadline)} aria-describedby={fieldErrors.deadline ? "create-task-deadline-error" : undefined} value={deadline} onChange={(event) => setDeadline(event.target.value)} />{fieldErrors.deadline && <small className="planner-field-error" id="create-task-deadline-error">{fieldErrors.deadline}</small>}</label>
            <label className="planner-field"><span>Priority</span><select name="priority" defaultValue="medium">{["low", "medium", "high"].map((priority) => <option key={priority} value={priority}>{priority.charAt(0).toUpperCase() + priority.slice(1)}</option>)}</select></label>
          </div>
          <div className="planner-period-preview"><span>PLANNING PERIOD</span><strong>{deadline ? monthLabelFromDate(deadline) : "Choose a deadline"}</strong><small>{deadline ? `Week ${week} · ${getWeekRange(deadline, week)}` : "The plan week is based on the selected deadline."}</small></div>
        </div></div>
        <div className="planner-create-section"><span className="planner-section-index">02</span><div className="planner-create-section-body"><h3>People & assignment</h3><p>Choose an owner and invite collaborators.</p>
          <fieldset className="planner-fieldset planner-field-wide"><legend>Main PIC <b>*</b></legend><label className="planner-assign-self"><input type="checkbox" checked={assignToMe} onChange={(event) => {
              if (event.target.checked) {
              setAssignedTo(currentMemberId);
              setSelectedCollaborators((current) => current.filter((id) => id !== currentMemberId));
              } else {
                const nextPic = members.find((member) => member.id !== currentMemberId);
                if (nextPic) setAssignedTo(nextPic.id);
            }
          }} /><span>Assign to myself</span><small>{members.find((member) => member.id === currentMemberId)?.name ?? "Current member"}</small></label>
            <label className="planner-member-search"><Icon name="search" size={15} /><input type="search" aria-label="Search Main PIC" value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Search team members..." /></label>
            <div className="planner-pic-options" role="radiogroup" aria-label="Main PIC">{availablePics.map((member) => <label key={member.id} className={assignedTo === member.id ? "is-selected" : ""}><input type="radio" name="main_pic_selector" value={member.id} checked={assignedTo === member.id} onChange={() => { setAssignedTo(member.id); setSelectedCollaborators((current) => current.filter((id) => id !== member.id)); }} /><Avatar name={member.name} memberId={member.id} size="small" /><span><strong>{member.name}</strong></span></label>)}{availablePics.length === 0 && <p className="planner-member-empty">No team members match that search.</p>}</div>
            <input type="hidden" name="assigned_to" value={assignedTo} />{fieldErrors.assigned_to && <small className="planner-field-error">{fieldErrors.assigned_to}</small>}
          </fieldset>
          <fieldset className="planner-fieldset planner-field-wide"><legend>Collaborators <small>Optional · select more than one</small></legend>
            <label className="planner-member-search"><Icon name="search" size={15} /><input type="search" aria-label="Search collaborators" value={collaboratorSearch} onChange={(event) => setCollaboratorSearch(event.target.value)} placeholder="Search team members..." /></label>
            <div className="planner-collaborator-list">{availableCollaborators.map((member) => <label key={member.id} className={selectedCollaborators.includes(member.id) ? "is-selected" : ""}><input type="checkbox" name="collaborators" value={member.id} checked={selectedCollaborators.includes(member.id)} onChange={(event) => setSelectedCollaborators((current) => event.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id))} /><Avatar name={member.name} memberId={member.id} size="small" /><span>{member.name}</span><small>{selectedCollaborators.includes(member.id) ? "Selected" : ""}</small></label>)}{availableCollaborators.length === 0 && <p className="planner-member-empty">No team members match that search.</p>}</div>
          </fieldset>
        </div></div>
        <div className="planner-create-section"><span className="planner-section-index">03</span><div className="planner-create-section-body"><h3>Checklist</h3><p>Enter one checklist item per line. Blank lines and duplicates are ignored.</p>
          <label className="planner-field planner-field-wide"><span>Checklist items <small>Optional</small></span><textarea name="checklist" rows={3} value={checklistText} onChange={(event) => setChecklistText(event.target.value)} placeholder={"Add checklist items\nPrepare references"} /></label>
          {checklistItems.length > 0 && <ul className="planner-checklist-draft">{checklistItems.map((item) => <li key={item}><span>{item}</span><button type="button" aria-label={`Remove checklist item ${item}`} onClick={() => setChecklistText((current) => current.split("\n").filter((line) => line.trim().toLocaleLowerCase() !== item.toLocaleLowerCase()).join("\n"))}><Icon name="close" size={15} /></button></li>)}</ul>}
        </div></div>
        <div className="planner-assignment-summary"><span>ASSIGNMENT SUMMARY</span><div className="planner-summary-people"><Avatar name={assignee?.name ?? "Unavailable member"} memberId={assignee?.id} size="small" /><strong>{assignee?.name ?? "Unavailable member"}</strong><span>Main PIC</span>{selectedCollaborators.length > 0 && <><b>·</b><AvatarGroup names={selectedCollaboratorMembers.map((member) => member.name)} memberIds={selectedCollaboratorMembers.map((member) => member.id)} /><span>{selectedCollaborators.length} collaborators</span></>}</div><div className="planner-summary-period"><span>{deadline ? `${monthLabelFromDate(deadline)} · Week ${week} · ${getWeekRange(deadline, week)}` : "Select a deadline"}</span><strong>{deadline ? `Due ${formatShortDate(deadline)}` : "Deadline required"}</strong></div></div>
      </div>
      {error && <p className="planner-form-error" role="alert">{error}</p>}
      <footer className="planner-drawer-footer"><button className="planner-button planner-button-quiet" type="button" onClick={onClose} disabled={submitting}>Cancel</button><button className="planner-button planner-button-primary" type="submit" disabled={submitting || !members.length || (scope === "client" && !clients.length) || !assignedTo}><Icon name={submitting ? "clock" : "plus"} size={16} />{submitting ? "Creating task…" : "Create task"}</button></footer>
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
    <div className="planner-drawer-header planner-detail-header"><div className="planner-detail-heading"><span className="planner-overline">{task.code} <i /> {task.scope.toUpperCase()} TASK</span><h2 id="planner-drawer-title">{task.title}</h2><div className="planner-detail-badges"><StatusBadge status={task.status} /><PriorityBadge priority={task.priority} /></div></div><button className="planner-icon-button" type="button" aria-label="Close task details" onClick={onClose}><Icon name="close" /></button></div>
    <div className="planner-detail-scroll">
      <div className="planner-detail-actions">
        <div className="planner-detail-status"><span>Current status</span><StatusDropdown status={task.status} taskTitle={task.title} disabled={isUpdating} onChange={(status) => onStatusChange(task.id, status)} /></div>
        <span className={`planner-update-state${isUpdating ? " is-active" : ""}`} aria-live="polite">{isUpdating ? "Saving..." : ""}</span>
        <div className="planner-production-action">
          {scheduledRange && <span className="planner-schedule-state"><Icon name="calendar" size={14} />Scheduled · {scheduledRange}</span>}
          <Link className="planner-schedule-link" href={`/content?view=calendar&mode=week&date=${scheduleDate}&edit_task=${encodeURIComponent(task.id)}`}><Icon name="calendar" size={15} />{scheduledRange ? "Edit production schedule" : "Schedule production"}</Link>
          {scheduledRange && <form action={unscheduleWorkTask.bind(null, task.id)}><WorkflowSubmit confirm="Remove this production schedule? The task and deadline will remain in the Weekly Work Planner.">Remove schedule</WorkflowSubmit></form>}
        </div>
      </div>
      <section className="planner-detail-section">
        <h3>Task information</h3>
        <div className="planner-detail-info">
          <div><span>Client</span><strong><ClientMark name={task.client} />{task.client}</strong></div>
          <div><span>Planning period</span><strong>Week {task.week}<small>{getWeekRange(task.deadline, task.week)}</small></strong></div>
          <div><span>Start date</span><strong>{task.startDate ? formatShortDate(task.startDate) : <em className="planner-placeholder">Not set</em>}</strong></div>
          <div>
            <span>Deadline</span>
            <strong className={overdueTask ? "is-overdue" : ""}><Icon name="calendar" size={15} />{formatShortDate(task.deadline)}{overdueTask && <em>Overdue</em>}</strong>
            {editingDeadline ? <form className="planner-inline-edit-form" onSubmit={async (event) => {
              event.preventDefault();
              if (!editedDeadline || isUpdating) return;
              if (await onUpdateDeadline(task.id, editedDeadline)) setEditingDeadline(false);
            }}>
              <input className="planner-inline-date" type="date" required min={task.startDate ?? undefined} value={editedDeadline} onChange={(event) => setEditedDeadline(event.target.value)} aria-label="Change task deadline" disabled={isUpdating} />
              <button className="planner-inline-save" type="submit" disabled={!editedDeadline || editedDeadline === task.deadline || isUpdating}>{isUpdating ? "Saving…" : "Save"}</button>
              <button className="planner-inline-save is-quiet" type="button" disabled={isUpdating} onClick={() => { setEditedDeadline(task.deadline); setEditingDeadline(false); }}>Cancel</button>
            </form> : <button className="planner-inline-edit" type="button" disabled={isUpdating} onClick={() => { setEditedDeadline(task.deadline); setEditingDeadline(true); }}>Change deadline</button>}
          </div>
        </div>
      </section>
      <section className="planner-detail-section">
        <h3>People & assignment</h3>
        <div className="planner-detail-person">
          <Avatar name={task.pic} memberId={task.picId} size="normal" />
          <span><small>Main PIC</small>{editingPic ? <>
            <label className="sr-only" htmlFor={`planner-pic-search-${task.id}`}>Search Main PIC</label>
            <input id={`planner-pic-search-${task.id}`} className="planner-inline-search" type="search" value={picSearch} onChange={(event) => setPicSearch(event.target.value)} placeholder="Search active members" disabled={isUpdating} />
            <select className="planner-inline-select" aria-label="Select Main PIC" value={selectedPic} onChange={(event) => setSelectedPic(event.target.value)} disabled={isUpdating}>
              {!visiblePicMembers.some((member) => member.id === selectedPic)
                && (selectedPicMember
                  ? <option value={selectedPicMember.id}>{selectedPicMember.name}</option>
                  : selectedPic === task.picId && <option value={task.picId}>{task.pic}</option>)}
              {visiblePicMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
              {!visiblePicMembers.length && <option disabled>No matching active members</option>}
            </select>
          </> : <strong>{task.pic}</strong>}</span>
          {editingPic ? <>
            <button type="button" disabled={selectedPic === task.picId || isUpdating} onClick={async () => {
              if (await onUpdatePic(task.id, selectedPic)) {
                setEditingPic(false);
                setPicSearch("");
              }
            }}>{isUpdating ? "Saving…" : "Save"}</button>
            <button type="button" className="planner-text-action" disabled={isUpdating} onClick={() => { setSelectedPic(task.picId); setPicSearch(""); setEditingPic(false); }}>Cancel</button>
          </> : <button type="button" aria-label="Edit Main PIC" disabled={isUpdating} onClick={() => { setSelectedPic(task.picId); setPicSearch(""); setEditingPic(true); }}>Edit</button>}
        </div>
        <div className="planner-detail-person planner-detail-collaborators">
          <AvatarGroup names={task.collaborators} memberIds={task.collaboratorIds} />
          <span><small>Collaborators</small><strong>{task.collaborators.length ? task.collaborators.join(", ") : "No collaborators yet"}</strong></span>
          {!editingCollaborators
            ? <button type="button" aria-label="Edit collaborators" disabled={isUpdating} onClick={() => { setEditedCollaborators(task.collaboratorIds); setCollaboratorSearch(""); setEditingCollaborators(true); }}>Edit</button>
            : <>
              <button type="button" aria-label="Save collaborators" disabled={isUpdating} onClick={async () => {
                const uniqueIds = [...new Set(editedCollaborators)].filter((id) => id !== task.picId);
                if (await onUpdateCollaborators(task.id, uniqueIds)) {
                  setEditingCollaborators(false);
                  setCollaboratorSearch("");
                }
              }}>{isUpdating ? "Saving…" : "Save"}</button>
              <button type="button" className="planner-text-action" disabled={isUpdating} onClick={() => { setEditedCollaborators(task.collaboratorIds); setCollaboratorSearch(""); setEditingCollaborators(false); }}>Cancel</button>
            </>}
        </div>
        {editingCollaborators && <div className="planner-detail-collab-editor">
          <label className="sr-only" htmlFor={`planner-collaborator-search-${task.id}`}>Search collaborators</label>
          <input id={`planner-collaborator-search-${task.id}`} className="planner-inline-search" type="search" value={collaboratorSearch} onChange={(event) => setCollaboratorSearch(event.target.value)} placeholder="Search active members" disabled={isUpdating} />
          {visibleCollaborators.map((member) => <label key={member.id}>
            <input type="checkbox" checked={editedCollaborators.includes(member.id)} disabled={isUpdating} onChange={(event) => setEditedCollaborators((current) => event.target.checked ? [...new Set([...current, member.id])] : current.filter((id) => id !== member.id))} />
            <Avatar name={member.name} memberId={member.id} size="small" /><span>{member.name}</span>
          </label>)}
          {!visibleCollaborators.length && <p className="planner-member-empty">No active members match that search.</p>}
        </div>}
        <div className="planner-detail-person">
          <Avatar name={task.createdBy} memberId={creator?.id ?? task.createdById} size="normal" />
          <span><small>Created by</small><strong>{task.createdBy}</strong></span>
        </div>
      </section>
      <section className="planner-detail-section">
        <div className="planner-detail-section-heading"><h3>Description & notes</h3><button className="planner-inline-edit" type="button" disabled={isUpdating} onClick={() => setAddingNote(true)}>+ Add a note</button></div>
        <p className="planner-detail-description">{task.description || "No description provided."}</p>
        {notes.length
          ? notes.map((item) => <article className="planner-detail-note" key={item.id}><div><Avatar name={item.actor} memberId={item.actorId} size="small" /><strong>{item.actor}</strong><time dateTime={item.createdAt}>{formatActivityDate(item.createdAt)}</time></div><p>{item.description}</p></article>)
          : <p className="planner-notes-empty">No notes yet. Add a note to share a task update with the team.</p>}
        {addingNote && <form className="planner-add-note" onSubmit={async (event) => {
          event.preventDefault();
          const note = newNote.trim();
          if (!note || isUpdating) return;
          if (await onAddNote(task.id, note)) {
            setNewNote("");
            setAddingNote(false);
          }
        }}>
          <label className="sr-only" htmlFor={`planner-note-${task.id}`}>Task note</label>
          <textarea id={`planner-note-${task.id}`} autoFocus rows={3} maxLength={2000} value={newNote} onChange={(event) => setNewNote(event.target.value)} placeholder="Write an update for the team..." disabled={isUpdating} />
          <div>
            <button className="planner-button planner-button-quiet" type="button" disabled={isUpdating} onClick={() => { setAddingNote(false); setNewNote(""); }}>Cancel</button>
            <button className="planner-button planner-button-secondary" type="submit" disabled={!newNote.trim() || isUpdating}>{isUpdating ? "Saving…" : "Add note"}</button>
          </div>
        </form>}
      </section>
      <section className="planner-detail-section"><div className="planner-detail-section-heading"><h3>Checklist</h3><span>{done} of {task.checklist.length} complete</span></div><ProgressBar value={task.checklist.length ? Math.round(done / task.checklist.length * 100) : 0} label="Checklist progress" /><div className="planner-checklist">{task.checklist.length ? task.checklist.map((item) => <div key={item.id} className={`planner-checklist-row${item.done ? " is-done" : ""}`}>{editingChecklistId === item.id ? <form className="planner-checklist-edit-form" onSubmit={async (event) => { event.preventDefault(); const title = editedChecklistTitle.trim(); if (!title || isUpdating) return; if (title === item.label) { setEditingChecklistId(null); return; } if (task.checklist.some((other) => other.id !== item.id && other.label.toLocaleLowerCase() === title.toLocaleLowerCase())) return; if (await onEditChecklistItem(task.id, item.id, title)) setEditingChecklistId(null); }}><input autoFocus aria-label="Edit checklist item" maxLength={200} value={editedChecklistTitle} onChange={(event) => setEditedChecklistTitle(event.target.value)} /><button type="submit" aria-label="Save checklist item" disabled={!editedChecklistTitle.trim() || isUpdating}>Save</button><button type="button" aria-label="Cancel checklist edit" disabled={isUpdating} onClick={() => setEditingChecklistId(null)}>Cancel</button></form> : <><label><input type="checkbox" checked={item.done} disabled={isUpdating} onChange={(event) => onToggleChecklist(task.id, item.id, event.target.checked)} /><span className="planner-check-custom"><Icon name="check" size={13} /></span><span>{item.label}</span></label><div className="planner-checklist-actions"><button type="button" aria-label={`Edit ${item.label}`} disabled={isUpdating} onClick={() => { setEditingChecklistId(item.id); setEditedChecklistTitle(item.label); }}>Edit</button></div></>}</div>) : <p className="planner-checklist-empty">No checklist items yet.</p>}</div>{addingChecklist ? <form className="planner-add-checklist" onSubmit={async (event) => { event.preventDefault(); const label = newChecklistItem.trim(); if (!label || isUpdating || task.checklist.some((item) => item.label.toLocaleLowerCase() === label.toLocaleLowerCase())) return; if (await onAddChecklistItem(task.id, label)) { setNewChecklistItem(""); setAddingChecklist(false); } }}><input autoFocus value={newChecklistItem} maxLength={200} onChange={(event) => setNewChecklistItem(event.target.value)} placeholder="Write a checklist item" aria-label="New checklist item" /><button className="planner-button planner-button-secondary" type="submit" disabled={!newChecklistItem.trim() || isUpdating || task.checklist.some((item) => item.label.toLocaleLowerCase() === newChecklistItem.trim().toLocaleLowerCase())}>Save</button><button className="planner-button planner-button-quiet" type="button" disabled={isUpdating} onClick={() => { setAddingChecklist(false); setNewChecklistItem(""); }}>Cancel</button></form> : <button className="planner-inline-edit" type="button" disabled={isUpdating} onClick={() => { setNewChecklistItem(""); setAddingChecklist(true); }}>+ Add checklist item</button>}</section>
      {task.attachments.length > 0 && <section className="planner-detail-section"><h3>Attachments</h3>{task.attachments.map((file) => <div className="planner-attachment-row" key={file.id}><span className="planner-file-icon"><Icon name="file" size={16} /></span><span><strong>{file.name}</strong><small>{file.driveFileId ? "Google Drive" : file.externalUrl ? "External link" : "Stored attachment"}</small></span>{file.externalUrl && <a href={file.externalUrl} target="_blank" rel="noreferrer" aria-label={`Open ${file.name}`}><Icon name="arrow" size={15} /></a>}</div>)}</section>}
      <section className="planner-detail-section planner-activity-section" aria-busy={activityLoading}>
        <h3>Activity</h3>
        {task.activity.filter((item) => item.type !== "note_added").length
          ? <div className="planner-activity-timeline">{task.activity.filter((item) => item.type !== "note_added").map((item) => <div className="planner-activity-item" key={item.id}><Avatar name={item.actor} memberId={item.actorId} size="small" /><div><p><strong>{item.actor}</strong> {item.description}</p><time dateTime={item.createdAt}>{formatActivityDate(item.createdAt)}</time></div></div>)}</div>
          : !activityLoading && !activityError && <p className="planner-activity-empty">Activity history will appear here as task updates are made.</p>}
        {activityLoading && <p className="planner-activity-loading" role="status">Loading activity…</p>}
        {activityError && <div className="planner-activity-error" role="alert"><span>{activityError}</span><button className="planner-inline-edit" type="button" disabled={activityLoading} onClick={onRetryActivities}>Try again</button></div>}
        {!activityLoading && !activityError && activityHasMore && <button className="planner-inline-edit" type="button" onClick={onLoadMoreActivities}>Load older activity</button>}
      </section>
    </div>
  </>;
}

function TaskPeek({ task, onOpen }: { task: Task; onOpen: (task: Task) => void }) {
  return <button className="planner-deadline-item" type="button" onClick={() => onOpen(task)}><span className="planner-deadline-date"><strong>{new Intl.DateTimeFormat("en", { day: "2-digit", timeZone: "UTC" }).format(new Date(`${task.deadline}T00:00:00Z`))}</strong><small>{new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(new Date(`${task.deadline}T00:00:00Z`))}</small></span><span className="planner-deadline-copy"><strong>{task.title}</strong><small><ClientMark name={task.client} />{task.client} · {task.pic}</small></span><PriorityBadge priority={task.priority} /><Icon name="arrow" size={15} /></button>;
}

function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="planner-empty-state"><span className="planner-empty-icon"><Icon name="calendar" size={20} /></span><strong>{title}</strong><p>{body}</p>{action}</div>;
}

function formatShortDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
}

function monthKeyFromLabel(label: string) {
  const [monthName, year] = label.split(" ");
  const month = new Date(`${monthName} 1, 2000`).getMonth() + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthLabelFromDate(value: string) {
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

function weeksInMonth(month: string) {
  const lastDay = new Date(`${monthKeyFromLabel(month)}-01T00:00:00.000Z`);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1);
  lastDay.setUTCDate(0);
  return getPlannerWeekNumber(lastDay.toISOString().slice(0, 10));
}

function getWeekRange(value: string, week: number) {
  const firstDay = `${value.slice(0, 7)}-01`;
  const start = new Date(`${getPlannerWeekStart(firstDay)}T00:00:00.000Z`);
  start.setUTCDate(start.getUTCDate() + (week - 1) * 7);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const formatter = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${formatter.format(start)} – ${formatter.format(end)}`;
}

function formatActivityDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}
