export function deduplicateCalendarEvents<T extends { id: string }>(
  events: T[],
): { events: T[]; duplicateCount: number };
