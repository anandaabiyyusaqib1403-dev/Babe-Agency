function localParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { day: days[values.weekday], minute: Number(values.hour) * 60 + Number(values.minute) };
}

export function quietNow(now, timeZone, start, end, days) {
  if (start === end) return false;
  const local = localParts(now, timeZone);
  const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
  const endMinute = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
  if (startMinute < endMinute) return days.includes(local.day) && local.minute >= startMinute && local.minute < endMinute;
  return (local.minute >= startMinute && days.includes(local.day)) || (local.minute < endMinute && days.includes((local.day + 6) % 7));
}

export function shouldDeferForQuietHours(priority, allowHighPriority, isQuiet) {
  return isQuiet && !(priority === "high" && allowHighPriority);
}

export function nextQuietEnd(now, timeZone, end) {
  const [hour, minute] = end.split(":").map(Number);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const local = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const localNow = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour), Number(local.minute));
  let target = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), hour, minute);
  if (target <= localNow) target += 86_400_000;
  let candidate = target;

  for (let attempt = 0; attempt < 4; attempt++) {
    const actualParts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(candidate));
    const actual = Object.fromEntries(actualParts.map(part => [part.type, part.value]));
    const actualCivil = Date.UTC(Number(actual.year), Number(actual.month) - 1, Number(actual.day), Number(actual.hour), Number(actual.minute));
    const correction = target - actualCivil;
    if (correction === 0) return new Date(candidate).toISOString();
    candidate += correction;
  }

  return new Date(candidate).toISOString();
}
