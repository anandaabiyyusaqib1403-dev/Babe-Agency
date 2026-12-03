export type NotificationHistoryEntry = {
  id: string;
  source: "general" | "work_task";
  notificationType: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
};

const mojibakeReplacements: Record<string, string> = {
  "\u00e2\u20ac\u201d": "\u2014",
  "\u00e2\u20ac\u201c": "\u2013",
  "\u00e2\u20ac\u02dc": "\u2018",
  "\u00e2\u20ac\u2122": "\u2019",
  "\u00e2\u20ac\u0153": "\u201c",
  "\u00e2\u20ac\u00a6": "\u2026",
  "\u00c2\u00a0": " ",
};

const notificationTitleTranslations: Record<string, string> = {
  "Content review requested": "Permintaan review konten",
  "You were added to a task": "Kamu ditambahkan ke tugas",
};

function cleanNotificationText(value: string) {
  let cleaned = value;
  for (const [broken, corrected] of Object.entries(mojibakeReplacements)) {
    cleaned = cleaned.replaceAll(broken, corrected);
  }
  return cleaned;
}

export function formatNotificationHistoryEntry(entry: NotificationHistoryEntry): NotificationHistoryEntry {
  const cleanedTitle = cleanNotificationText(entry.title);
  const cleanedMessage = cleanNotificationText(entry.message).replace(
    /\s+[\u2014\u2013-]\s+pending\b$/i,
    " \u00b7 Menunggu review",
  );

  return {
    ...entry,
    title: notificationTitleTranslations[cleanedTitle] ?? cleanedTitle,
    message: cleanedMessage,
  };
}

export type NotificationHistoryStatus = "all" | "unread" | "read";
export type NotificationHistoryCategory = "tasks" | "approvals" | "invoices" | "planner" | "other";
export type NotificationHistoryCategoryFilter = "all" | NotificationHistoryCategory;

export type NotificationHistoryFilters = {
  status: NotificationHistoryStatus;
  category: NotificationHistoryCategoryFilter;
  query: string;
};

export function mergeNotificationHistory(
  generalNotifications: NotificationHistoryEntry[],
  workTaskNotifications: NotificationHistoryEntry[],
  limit = 100,
) {
  return [...generalNotifications, ...workTaskNotifications]
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .slice(0, limit);
}

export function getNotificationCategory(entry: NotificationHistoryEntry): NotificationHistoryCategory {
  if (entry.source === "work_task") return "planner";
  if (entry.notificationType.startsWith("approval_")) return "approvals";
  if (entry.notificationType === "invoice_status") return "invoices";
  if (entry.notificationType.startsWith("task_")) return "tasks";
  return "other";
}

export function filterNotificationHistory(
  history: NotificationHistoryEntry[],
  filters: NotificationHistoryFilters,
) {
  const query = filters.query.trim().toLowerCase();

  return history.filter(entry => {
    if (filters.status === "unread" && entry.isRead) return false;
    if (filters.status === "read" && !entry.isRead) return false;
    if (filters.category !== "all" && getNotificationCategory(entry) !== filters.category) return false;
    if (query) {
      const displayEntry = formatNotificationHistoryEntry(entry);
      const searchableText = `${entry.title} ${entry.message} ${displayEntry.title} ${displayEntry.message}`;
      if (!searchableText.toLowerCase().includes(query)) return false;
    }
    return true;
  });
}
