import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getPlannerWeekStart } from "@/lib/work-task-period";
import { WEEKLY_PLANNER_BUCKETS, type WeeklyPlannerBucket } from "@/lib/weekly-planner-personal-sort";

const dateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Enter a valid calendar date.");
const bucketSchema = z.enum(WEEKLY_PLANNER_BUCKETS);
const expectedVersionsSchema = z.record(z.string(), z.number().int().min(0));

const workTaskCreateSchema = z.object({
  client_id: z.string().uuid().nullable(),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable(),
  task_scope: z.enum(["client", "internal"]),
  assigned_to: z.string().uuid(),
  collaborators: z.array(z.string().uuid()).max(100).default([]),
  checklist: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
  start_date: dateSchema.nullable(),
  due_date: dateSchema,
  priority: z.enum(["low", "medium", "high"]),
}).superRefine((task, context) => {
  if (task.start_date && task.start_date > task.due_date) {
    context.addIssue({ code: "custom", path: ["due_date"], message: "The deadline cannot be before the start date." });
  }
});

const taskMutationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("status"),
    task_id: z.string().uuid(),
    status: z.enum(["todo", "in_progress", "review", "revision", "done", "cancelled"]),
    cancellation_reason: z.string().trim().min(1).max(500).optional(),
  }),
  z.object({ action: z.literal("deadline"), task_id: z.string().uuid(), due_date: dateSchema }),
  z.object({ action: z.literal("assignee"), task_id: z.string().uuid(), assigned_to: z.string().uuid() }),
  z.object({ action: z.literal("collaborators"), task_id: z.string().uuid(), user_ids: z.array(z.string().uuid()) }),
  z.object({ action: z.literal("checklist_toggle"), task_id: z.string().uuid(), checklist_id: z.string().uuid(), is_completed: z.boolean() }),
  z.object({ action: z.literal("checklist_add"), task_id: z.string().uuid(), title: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("checklist_edit"), task_id: z.string().uuid(), checklist_id: z.string().uuid(), title: z.string().trim().min(1).max(200) }),
  z.object({ action: z.literal("note"), task_id: z.string().uuid(), note: z.string().trim().min(1).max(2000) }),
  z.object({
    action: z.literal("sort"),
    bucket_key: bucketSchema,
    action_type: z.enum(["drag", "move_up", "move_down"]),
    tab_id: z.string().trim().min(1).max(128),
    task_ids: z.array(z.string().uuid()).max(1000),
    expected_version: z.number().int().min(0),
  }),
  z.object({
    action: z.literal("reset_sort"),
    bucket_key: z.union([bucketSchema, z.literal("all")]),
    tab_id: z.string().trim().min(1).max(128),
    expected_versions: expectedVersionsSchema,
  }),
  z.object({
    action: z.literal("undo_sort"),
    tab_id: z.string().trim().min(1).max(128),
    undo_id: z.string().uuid(),
  }),
]);

async function getSessionContext() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || session.user.id !== user.id) {
    throw new Error("The active authentication session is unavailable.");
  }
  const tokenClaims = JSON.parse(
    Buffer.from(session.access_token.split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as { session_id?: string };
  const sessionId = z.string().uuid().parse(tokenClaims.session_id);

  const { data: member, error } = await supabase
    .from("agency_members")
    .select("id, full_name, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!member?.is_active) return null;

  const { data: workspace, error: workspaceError } = await supabase
    .from("agency_settings")
    .select("id")
    .eq("is_singleton", true)
    .single();
  if (workspaceError) throw new Error(workspaceError.message);
  return { supabase, user, member, workspaceId: workspace.id, sessionId };
}

class ChecklistTitleConflictError extends Error {}
class SortingConflictError extends Error {}
class SortingValidationError extends Error {}
class SortingAuthorizationError extends Error {}
class UndoUnavailableError extends Error {}

function throwOnSortingRpcError(error: { message: string; code?: string } | null) {
  if (!error) return;
  const message = error.message.toLowerCase();
  if (message.includes("sorting_conflict")) throw new SortingConflictError();
  if (message.includes("undo_unavailable") || message.includes("undo_expired")) {
    throw new UndoUnavailableError();
  }
  if (message.includes("undo_task_bucket_mismatch")) throw new SortingConflictError();
  if (message.includes("active_agency_membership_required")) throw new SortingAuthorizationError();
  if (message.includes("invalid_workspace")) throw new SortingAuthorizationError();
  if ([
    "invalid_sort_",
    "duplicate_sort_task_ids",
    "sort_task_bucket_mismatch",
    "expected_sort_version_required",
  ].some((code) => message.includes(code))) {
    throw new SortingValidationError(error.message);
  }
  throw new Error("The sorting operation could not be completed.");
}

function throwOnError(error: { message: string; code?: string } | null) {
  if (!error) return;
  if (error.code === "23505" && error.message.includes("work_task_checklists_task_title_unique")) {
    throw new ChecklistTitleConflictError("A checklist item with this name already exists for this task.");
  }
  throw new Error(error.message);
}

async function loadPlanner(
  ctx: NonNullable<Awaited<ReturnType<typeof getSessionContext>>>,
  tabId = "",
) {
  const [membersResult, clientsResult, tasksResult, preferencesResult, versionsResult, undoResult] = await Promise.all([
    ctx.supabase.from("agency_members").select("id, full_name, is_active").order("full_name"),
    ctx.supabase.from("clients").select("id, brand_name, status").order("brand_name"),
    ctx.supabase.from("work_tasks")
      .select("id, task_code, title, description, task_scope, client_id, assigned_to, created_by, start_date, due_date, scheduled_start_at, scheduled_end_at, period_month, period_week_start, priority, status, cancellation_reason, created_at, updated_at")
      .eq("workspace_id", ctx.workspaceId)
      .order("due_date", { ascending: true })
      .order("created_at", { ascending: false }),
    ctx.supabase.from("weekly_planner_personal_sort_preferences")
      .select("filter_key, task_id, position")
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", ctx.member.id)
      .in("filter_key", WEEKLY_PLANNER_BUCKETS)
      .order("position", { ascending: true })
      .order("task_id", { ascending: true }),
    ctx.supabase.from("weekly_planner_sort_versions")
      .select("filter_key, version")
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", ctx.member.id)
      .in("filter_key", WEEKLY_PLANNER_BUCKETS),
    ctx.supabase.from("weekly_planner_sort_undo")
      .select("id, filter_key, action_type, expires_at, created_at, stack_order")
      .eq("workspace_id", ctx.workspaceId)
      .eq("user_id", ctx.member.id)
      .eq("tab_id", tabId)
      .eq("auth_session_id", ctx.sessionId)
      .is("undone_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("stack_order", { ascending: false }),
  ]);
  throwOnError(membersResult.error);
  throwOnError(clientsResult.error);
  throwOnError(tasksResult.error);
  throwOnError(preferencesResult.error);
  throwOnError(versionsResult.error);
  throwOnError(undoResult.error);

  const tasks = tasksResult.data ?? [];
  const taskIds = tasks.map((task) => task.id);
  const [collaboratorsResult, checklistsResult, attachmentsResult] = taskIds.length
    ? await Promise.all([
      ctx.supabase.from("work_task_collaborators").select("id, task_id, user_id").in("task_id", taskIds),
      ctx.supabase.from("work_task_checklists").select("id, task_id, title, is_completed, sort_order").in("task_id", taskIds).order("sort_order"),
      ctx.supabase.from("work_task_attachments").select("id, task_id, file_name, external_url, drive_file_id, created_at").in("task_id", taskIds).order("created_at", { ascending: false }),
    ])
    : [
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
    ];
  throwOnError(collaboratorsResult.error);
  throwOnError(checklistsResult.error);
  throwOnError(attachmentsResult.error);

  const members = membersResult.data ?? [];
  const memberNames = new Map(members.map((member) => [member.id, member.full_name]));
  const allClients = clientsResult.data ?? [];
  const clientNames = new Map(allClients.map((client) => [client.id, client.brand_name]));
  const collaboratorsByTask = new Map<string, NonNullable<typeof collaboratorsResult.data>>();
  const checklistsByTask = new Map<string, NonNullable<typeof checklistsResult.data>>();
  const attachmentsByTask = new Map<string, NonNullable<typeof attachmentsResult.data>>();
  for (const collaborator of collaboratorsResult.data ?? []) {
    const items = collaboratorsByTask.get(collaborator.task_id) ?? [];
    items.push(collaborator);
    collaboratorsByTask.set(collaborator.task_id, items);
  }

  for (const item of checklistsResult.data ?? []) {
    const items = checklistsByTask.get(item.task_id) ?? [];
    items.push(item);
    checklistsByTask.set(item.task_id, items);
  }
  for (const attachment of attachmentsResult.data ?? []) {
    const items = attachmentsByTask.get(attachment.task_id) ?? [];
    items.push(attachment);
    attachmentsByTask.set(attachment.task_id, items);
  }

  const sorting = Object.fromEntries(WEEKLY_PLANNER_BUCKETS.map((bucket) => [
    bucket,
    {
      task_ids: (preferencesResult.data ?? [])
        .filter((row) => row.filter_key === bucket)
        .map((row) => row.task_id),
      version: (versionsResult.data ?? []).find((row) => row.filter_key === bucket)?.version ?? 0,
    },
  ])) as Record<WeeklyPlannerBucket, { task_ids: string[]; version: number }>;

  return {
    currentMemberId: ctx.member.id,
    members: members.filter((member) => member.is_active).map(({ id, full_name }) => ({ id, name: full_name })),
    clients: allClients.filter((client) => client.status === "active").map(({ id, brand_name }) => ({ id, brand_name })),
    tasks: tasks.map((task) => ({
      ...task,
      client_name: task.client_id ? clientNames.get(task.client_id) ?? null : null,
      assigned_to_name: memberNames.get(task.assigned_to) ?? null,
      created_by_name: memberNames.get(task.created_by) ?? null,
      collaborators: (collaboratorsByTask.get(task.id) ?? []).map((collaborator) => ({
          id: collaborator.id,
          user_id: collaborator.user_id,
          name: memberNames.get(collaborator.user_id) ?? null,
        })),
      checklist: (checklistsByTask.get(task.id) ?? []).map(({ id, title, is_completed }) => ({ id, title, is_completed })),
      activities: [],
      attachments: attachmentsByTask.get(task.id) ?? [],
    })),
    sorting,
    undoActions: (undoResult.data ?? []).map((action) => ({
      id: action.id,
      bucket_key: action.filter_key,
      action_type: action.action_type,
      expires_at: action.expires_at,
      created_at: action.created_at,
    })),
  };
}

async function logActivity(
  ctx: NonNullable<Awaited<ReturnType<typeof getSessionContext>>>,
  taskId: string,
  activityType: string,
  description: string,
  oldValue?: unknown,
  newValue?: unknown,
) {
  const { error } = await ctx.supabase.rpc("log_work_task_activity", {
    p_task_id: taskId,
    p_activity_type: activityType,
    p_description: description,
    p_old_value: oldValue ?? null,
    p_new_value: newValue ?? null,
  });
  throwOnError(error);
}

function monthStart(value: string) {
  return `${value.slice(0, 7)}-01`;
}

function getRequestedTabId(request: Request) {
  const tabId = new URL(request.url).searchParams.get("tab_id") ?? "";
  if (tabId && !z.string().trim().min(1).max(128).safeParse(tabId).success) {
    throw new SortingValidationError("invalid_sort_tab");
  }
  return tabId;
}

export async function GET(request: Request) {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "An active agency membership is required." }, { status: 401 });
    }

    const searchParams = new URL(request.url).searchParams;
    const tabId = searchParams.get("tab_id") ?? "";
    if (tabId && !z.string().trim().min(1).max(128).safeParse(tabId).success) {
      return NextResponse.json({ error: "The sorting tab ID is invalid." }, { status: 400 });
    }
    const taskId = searchParams.get("task_id");
    if (taskId) {
      if (!z.string().uuid().safeParse(taskId).success) {
        return NextResponse.json({ error: "The task ID is invalid." }, { status: 400 });
      }
      const page = Math.max(1, Math.min(1000, Number(searchParams.get("page")) || 1));
      const pageSize = 20;
      const { data: task, error: taskError } = await ctx.supabase
        .from("work_tasks")
        .select("id")
        .eq("id", taskId)
        .eq("workspace_id", ctx.workspaceId)
        .maybeSingle();
      throwOnError(taskError);
      if (!task) return NextResponse.json({ error: "The task is unavailable." }, { status: 404 });

      const { data: activities, error: activityError } = await ctx.supabase
        .from("work_task_activities")
        .select("id, actor_id, activity_type, description, created_at")
        .eq("task_id", taskId)
        .order("created_at", { ascending: false })
        .range((page - 1) * pageSize, page * pageSize - 1);
      throwOnError(activityError);
      const actorIds = [...new Set((activities ?? []).map((activity) => activity.actor_id))];
      const { data: actors, error: actorsError } = actorIds.length
        ? await ctx.supabase.from("agency_members").select("id, full_name").in("id", actorIds)
        : { data: [], error: null };
      throwOnError(actorsError);
      const actorNames = new Map((actors ?? []).map((actor) => [actor.id, actor.full_name]));
      const items = (activities ?? []).map((activity) => ({
        ...activity,
        actor_name: actorNames.get(activity.actor_id) ?? null,
      }));
      return NextResponse.json({
        activities: items,
        hasMore: items.length === pageSize,
      }, { headers: { "cache-control": "private, no-store" } });
    }

    return NextResponse.json(await loadPlanner(ctx, tabId), {
      headers: { "cache-control": "private, no-store" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The weekly planner is unavailable.";
    return NextResponse.json({ error: message }, { status: 500, headers: { "cache-control": "private, no-store" } });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "An active agency membership is required." }, { status: 401 });
    }

    const tabId = getRequestedTabId(request);
    const payload = workTaskCreateSchema.parse(await request.json());
    const collaboratorIds = payload.collaborators;
    if (new Set(collaboratorIds).size !== collaboratorIds.length) {
      return NextResponse.json({ error: "A collaborator may only be added once." }, { status: 400 });
    }
    const checklist = [...new Map(payload.checklist.map((title) => [title.toLocaleLowerCase(), title])).values()];

    const { data: taskId, error } = await ctx.supabase.rpc("create_work_task_with_details", {
      p_client_id: payload.client_id,
      p_title: payload.title,
      p_description: payload.description,
      p_task_scope: payload.task_scope,
      p_assigned_to: payload.assigned_to,
      p_collaborators: collaboratorIds,
      p_checklist: checklist,
      p_start_date: payload.start_date,
      p_due_date: payload.due_date,
      p_priority: payload.priority,
    });
    throwOnError(error);
    if (!taskId) throw new Error("The task could not be created.");

    return NextResponse.json(await loadPlanner(ctx, tabId), { status: 201, headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof z.ZodError
      ? error.issues.map((issue) => issue.message).join(" ")
      : error instanceof Error ? error.message : "The task could not be created.";
    const status = error instanceof z.ZodError || error instanceof SortingValidationError
      ? 400
      : error instanceof ChecklistTitleConflictError ? 409 : 500;
    return NextResponse.json({ error: status === 500 ? "The task could not be created." : message }, {
      status,
      headers: { "cache-control": "private, no-store" },
    });
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "An active agency membership is required." }, { status: 401 });
    }

    const tabId = getRequestedTabId(request);
    const payload = taskMutationSchema.parse(await request.json());
    if (payload.action === "sort" || payload.action === "reset_sort" || payload.action === "undo_sort") {
      if (payload.action === "sort" && new Set(payload.task_ids).size !== payload.task_ids.length) {
        return NextResponse.json({ error: "duplicate_sort_task_ids" }, { status: 400 });
      }
      if (payload.action === "reset_sort") {
        const requiredBuckets = payload.bucket_key === "all" ? WEEKLY_PLANNER_BUCKETS : [payload.bucket_key];
        if (requiredBuckets.some((bucket) => payload.expected_versions[bucket] === undefined)) {
          return NextResponse.json({ error: "expected_sort_version_required" }, { status: 400 });
        }
      }

      if (payload.action === "sort") {
        const { error } = await ctx.supabase.rpc("save_weekly_planner_personal_sort", {
          p_workspace_id: ctx.workspaceId,
          p_bucket_key: payload.bucket_key,
          p_tab_id: payload.tab_id,
          p_task_ids: payload.task_ids,
          p_expected_version: payload.expected_version,
          p_action_type: payload.action_type,
        });
        throwOnSortingRpcError(error);
      } else if (payload.action === "reset_sort") {
        const { error } = await ctx.supabase.rpc("reset_weekly_planner_personal_sort", {
          p_workspace_id: ctx.workspaceId,
          p_bucket_key: payload.bucket_key,
          p_tab_id: payload.tab_id,
          p_expected_versions: payload.expected_versions,
        });
        throwOnSortingRpcError(error);
      } else {
        const { error } = await ctx.supabase.rpc("undo_weekly_planner_personal_sort", {
          p_workspace_id: ctx.workspaceId,
          p_tab_id: payload.tab_id,
          p_undo_id: payload.undo_id,
        });
        throwOnSortingRpcError(error);
      }
      return NextResponse.json(await loadPlanner(ctx, payload.tab_id), {
        headers: { "cache-control": "private, no-store" },
      });
    }

    const { data: task, error: taskError } = await ctx.supabase
      .from("work_tasks")
      .select("id, due_date, start_date, status, assigned_to")
      .eq("id", payload.task_id)
      .maybeSingle();
    throwOnError(taskError);
    if (!task) return NextResponse.json({ error: "The task is unavailable." }, { status: 404 });

    if (payload.action === "status") {
      if (payload.status === "cancelled" && !payload.cancellation_reason) {
        return NextResponse.json({ error: "A cancellation reason is required." }, { status: 400 });
      }
      const { error } = await ctx.supabase.from("work_tasks").update({
        status: payload.status,
        cancellation_reason: payload.status === "cancelled" ? payload.cancellation_reason : null,
      }).eq("id", task.id).select("id").single();
      throwOnError(error);
    } else if (payload.action === "deadline") {
      if (task.start_date && task.start_date > payload.due_date) {
        return NextResponse.json({ error: "The deadline cannot be before the start date." }, { status: 400 });
      }
      const { error } = await ctx.supabase.from("work_tasks").update({
        due_date: payload.due_date,
        period_month: monthStart(payload.due_date),
        period_week_start: getPlannerWeekStart(payload.due_date),
      }).eq("id", task.id);
      throwOnError(error);
    } else if (payload.action === "assignee") {
      const { error } = await ctx.supabase.rpc("set_work_task_assignee", {
        p_task_id: task.id,
        p_assigned_to: payload.assigned_to,
      });
      throwOnError(error);
    } else if (payload.action === "collaborators") {
      const { error } = await ctx.supabase.rpc("replace_work_task_collaborators", {
        p_task_id: task.id,
        p_user_ids: payload.user_ids,
      });
      throwOnError(error);
    } else if (payload.action === "checklist_toggle") {
      const { error } = await ctx.supabase.from("work_task_checklists")
        .update({
          is_completed: payload.is_completed,
          completed_by: payload.is_completed ? ctx.member.id : null,
          completed_at: payload.is_completed ? new Date().toISOString() : null,
        })
        .eq("id", payload.checklist_id)
        .eq("task_id", task.id)
        .select("id")
        .single();
      throwOnError(error);
    } else if (payload.action === "checklist_add") {
      const { data: latestItem, error: latestError } = await ctx.supabase.from("work_task_checklists")
        .select("sort_order")
        .eq("task_id", task.id)
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      throwOnError(latestError);
      const { error } = await ctx.supabase.from("work_task_checklists").insert({
        task_id: task.id,
        title: payload.title,
        sort_order: (latestItem?.sort_order ?? -1) + 1,
        created_by: ctx.member.id,
      });
      throwOnError(error);
    } else if (payload.action === "checklist_edit") {
      const { error } = await ctx.supabase.from("work_task_checklists")
        .update({ title: payload.title })
        .eq("id", payload.checklist_id)
        .eq("task_id", task.id)
        .select("id")
        .single();
      throwOnError(error);
    } else {
      await logActivity(ctx, task.id, "note_added", payload.note, undefined, { note: payload.note });
    }

    return NextResponse.json(await loadPlanner(ctx, tabId), { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof z.ZodError
      ? error.issues.map((issue) => issue.message).join(" ")
      : error instanceof Error ? error.message : "The task could not be updated.";
    if (error instanceof SortingConflictError || error instanceof UndoUnavailableError) {
      return NextResponse.json({
        error: error instanceof SortingConflictError ? "sorting_conflict" : "undo_unavailable",
        reloadRequired: true,
      }, { status: 409, headers: { "cache-control": "private, no-store" } });
    }
    if (error instanceof SortingAuthorizationError) {
      return NextResponse.json({ error: "The active workspace is unavailable." }, {
        status: 403,
        headers: { "cache-control": "private, no-store" },
      });
    }
    const status = error instanceof z.ZodError || error instanceof SortingValidationError
      ? 400
      : error instanceof ChecklistTitleConflictError ? 409 : 500;
    const responseMessage = error instanceof SortingValidationError
      ? error.message
      : status === 500 ? "The weekly planner update could not be completed." : message;
    return NextResponse.json({ error: responseMessage }, { status, headers: { "cache-control": "private, no-store" } });
  }
}
