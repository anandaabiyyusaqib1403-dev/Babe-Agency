const DAY_MS = 86_400_000;

function parseDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("A valid YYYY-MM-DD date is required.");
  }
  return date;
}

export function getPlannerWeekStart(value: string) {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function getPlannerWeekNumber(value: string) {
  const date = parseDate(value);
  const firstDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const firstMonday = parseDate(getPlannerWeekStart(firstDay.toISOString().slice(0, 10)));
  const currentMonday = parseDate(getPlannerWeekStart(value));
  return Math.floor((currentMonday.getTime() - firstMonday.getTime()) / (7 * DAY_MS)) + 1;
}

export function getPlannerWibDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("A valid date and time is required.");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  const year = get("year");
  const month = get("month");
  const day = get("day");
  if (!year || !month || !day) throw new Error("The date could not be formatted in Asia/Jakarta.");
  return `${year}-${month}-${day}`;
}

export function formatPlannerSchedule(startAt: string, endAt: string) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error("A valid production schedule range is required.");
  }
  const formatter = new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  });
  return `${formatter.format(start)} – ${formatter.format(end)} WIB`;
}
