export type ReportPeriodType = "daily" | "weekly" | "monthly";

export type ReportPeriod = {
  type: ReportPeriodType;
  value: string;
  start: string;
  end: string;
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(value: string) {
  if (!datePattern.test(value) || Number(value.slice(0, 4)) < 1000) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isoWeekYear(date: Date) {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  return day.getUTCFullYear();
}

function weekStart(year: number, week: number) {
  const januaryFourth = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(januaryFourth);
  monday.setUTCDate(januaryFourth.getUTCDate() - ((januaryFourth.getUTCDay() || 7) - 1) + (week - 1) * 7);
  return monday;
}

export function resolveReportPeriod(type: ReportPeriodType, value: string): ReportPeriod | null {
  if (type === "daily") {
    return isValidDate(value) ? { type, value, start: value, end: value } : null;
  }

  if (type === "weekly") {
    const match = /^(\d{4})-W(\d{2})$/.exec(value);
    if (!match) return null;
    const year = Number(match[1]);
    const week = Number(match[2]);
    if (year < 1000 || year > 9998 || week < 1 || week > 53) return null;
    const monday = weekStart(year, week);
    if (isoWeekYear(monday) !== year) return null;
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return { type, value, start: monday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
  }

  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1000 || month < 1 || month > 12) return null;
  const start = `${match[1]}-${match[2]}-01`;
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { type, value, start, end };
}

export function reportPeriodValue(type: ReportPeriodType, start: string) {
  if (type === "daily") return start;
  if (type === "monthly") return start.slice(0, 7);
  const date = new Date(`${start}T00:00:00.000Z`);
  const year = isoWeekYear(date);
  const firstMonday = weekStart(year, 1);
  const week = Math.floor((date.getTime() - firstMonday.getTime()) / 604_800_000) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

export function currentJakartaDate(now = new Date()) {
  return jakartaDateString(now);
}

export function jakartaDateString(value: Date | string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value instanceof Date ? value : new Date(value));
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function nextReportDate(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function reportPeriodTimestamp(value: string) {
  return `${value}T00:00:00+07:00`;
}
