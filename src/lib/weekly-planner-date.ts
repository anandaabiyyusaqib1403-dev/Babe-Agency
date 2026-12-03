const monthFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  timeZone: "UTC",
});

const monthNames = Array.from({ length: 12 }, (_, index) =>
  monthFormatter.format(new Date(Date.UTC(2000, index, 1))).toLocaleLowerCase("id-ID"),
);
const legacyMonthNames = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" })
    .format(new Date(Date.UTC(2000, index, 1)))
    .toLocaleLowerCase("en"),
);

export function formatWeeklyPlannerMonth(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T00:00:00Z`));
}

export function parseWeeklyPlannerMonth(label: string) {
  const [monthName, year] = label.trim().toLocaleLowerCase("id-ID").split(/\s+/);
  const localizedMonth = monthNames.indexOf(monthName);
  const month = (localizedMonth >= 0 ? localizedMonth : legacyMonthNames.indexOf(monthName)) + 1;
  if (!month || !/^\d{4}$/.test(year ?? "")) {
    throw new Error(`Bulan planner tidak valid: ${label}`);
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}
