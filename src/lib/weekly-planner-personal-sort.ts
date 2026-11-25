export const WEEKLY_PLANNER_BUCKETS = [
  "open",
  "in_progress",
  "in_review",
  "revision",
  "completed",
] as const;

export type WeeklyPlannerBucket = typeof WEEKLY_PLANNER_BUCKETS[number];
export type SortableTaskStatus = "todo" | "in_progress" | "review" | "revision" | "done";

export function activeUndoActionsAt<T extends { expires_at: string }>(
  actions: readonly T[],
  now: number,
): T[] {
  return actions.filter((action) => Date.parse(action.expires_at) > now);
}

const bucketByStatus: Record<SortableTaskStatus, WeeklyPlannerBucket> = {
  todo: "open",
  in_progress: "in_progress",
  review: "in_review",
  revision: "revision",
  done: "completed",
};

export function bucketForTaskStatus(status: string): WeeklyPlannerBucket | null {
  return status in bucketByStatus ? bucketByStatus[status as SortableTaskStatus] : null;
}

export function orderBucketTasks<T extends { id: string }>(
  tasks: readonly T[],
  savedTaskIds: readonly string[],
): T[] {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const savedIds = new Set(savedTaskIds);
  const newlyPlaced = tasks
    .map((task, index) => ({ task, index }))
    .filter(({ task }) => !savedIds.has(task.id))
    .sort((left, right) => {
      const leftCreatedAt = "createdAt" in left.task && typeof left.task.createdAt === "string"
        ? left.task.createdAt
        : "";
      const rightCreatedAt = "createdAt" in right.task && typeof right.task.createdAt === "string"
        ? right.task.createdAt
        : "";
      return rightCreatedAt.localeCompare(leftCreatedAt) || left.index - right.index;
    })
    .map(({ task }) => task);
  const savedOrder = savedTaskIds
    .map((taskId) => taskById.get(taskId))
    .filter((task): task is T => task !== undefined);
  return [...newlyPlaced, ...savedOrder];
}

export function orderTasksByBucket<T extends { id: string; status: string }>(
  tasks: readonly T[],
  orders: Record<WeeklyPlannerBucket, readonly string[]>,
): T[] {
  const taskGroups = Object.fromEntries(WEEKLY_PLANNER_BUCKETS.map((bucket) => [
    bucket,
    orderBucketTasks(
      tasks.filter((task) => bucketForTaskStatus(task.status) === bucket),
      orders[bucket],
    ),
  ])) as Record<WeeklyPlannerBucket, T[]>;
  const groupPositions = Object.fromEntries(WEEKLY_PLANNER_BUCKETS.map((bucket) => [bucket, 0])) as
    Record<WeeklyPlannerBucket, number>;

  return tasks.map((task) => {
    const bucket = bucketForTaskStatus(task.status);
    if (!bucket) return task;
    const position = groupPositions[bucket];
    groupPositions[bucket] += 1;
    return taskGroups[bucket][position];
  });
}

export function moveTaskInBucket(
  taskIds: readonly string[],
  taskId: string,
  targetPosition: number,
): string[] {
  const sourcePosition = taskIds.indexOf(taskId);
  if (sourcePosition < 0) throw new Error("Task is not in the bucket.");
  if (!Number.isInteger(targetPosition) || targetPosition < 0 || targetPosition >= taskIds.length) {
    throw new Error("Target position is outside the bucket.");
  }
  const next = [...taskIds];
  next.splice(sourcePosition, 1);
  next.splice(targetPosition, 0, taskId);
  return next;
}

export function resetBucketOrder(
  orders: Record<WeeklyPlannerBucket, readonly string[]>,
  bucket: WeeklyPlannerBucket,
): Record<WeeklyPlannerBucket, readonly string[] | null> {
  if (!WEEKLY_PLANNER_BUCKETS.includes(bucket)) throw new Error("Unknown sorting bucket.");
  return { ...orders, [bucket]: null };
}
