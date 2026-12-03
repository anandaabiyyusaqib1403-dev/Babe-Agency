import Link from "next/link";
import type { CSSProperties } from "react";
import { WorkflowOpen } from "./workflow-controls";

export type UnifiedCalendarEvent = {
  id: string;
  type: "production" | "publication";
  recordId: string;
  contentId: string | null;
  clientId: string | null;
  clientName: string;
  title: string;
  contentTitle: string | null;
  contentType: string | null;
  platform: string | null;
  startAt: string;
  endAt: string | null;
  picName: string;
  collaboratorNames: string[];
  status: string;
  priority: string | null;
  approvalStatus: string | null;
  taskCode: string | null;
};

const dayNames = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const hourFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Jakarta",
});

function localDate(value: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  return `${parts.find(part => part.type === "year")?.value}-${parts.find(part => part.type === "month")?.value}-${parts.find(part => part.type === "day")?.value}`;
}

function dateLabel(value: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("id-ID", { ...options, timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
}

function timeLabel(value: string) {
  return hourFormatter.format(new Date(value));
}

function currentJakartaTime() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Jakarta",
  }).formatToParts(new Date());
  const hour = Number(parts.find(part => part.type === "hour")?.value ?? 0);
  const minute = Number(parts.find(part => part.type === "minute")?.value ?? 0);
  return { minuteOfDay: hour * 60 + minute, label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}` };
}

function statusLabel(value: string) {
  const labels: Record<string, string> = {
    planned: "Direncanakan",
    in_progress: "Dalam produksi",
    in_review: "Dalam review",
    revision_required: "Perlu revisi",
    completed: "Selesai",
    cancelled: "Dibatalkan",
    scheduled: "Terjadwal",
    ready_to_publish: "Siap tayang",
    published: "Sudah tayang",
    rescheduled: "Dijadwalkan ulang",
    failed: "Gagal",
    pending: "Menunggu review",
    approved: "Disetujui",
    revision_requested: "Perlu revisi",
    rejected: "Ditolak",
  };
  return labels[value] ?? value.replaceAll("_", " ");
}

function priorityLabel(value: string) {
  return ({ low: "Prioritas rendah", medium: "Prioritas normal", high: "Prioritas tinggi" } as Record<string, string>)[value] ?? value;
}

function plusDays(value: string, count: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function eventHref(event: UnifiedCalendarEvent, day: string, params: Record<string, string>) {
  const query = new URLSearchParams(params);
  query.set("date", day);
  query.set(event.type === "production" ? "edit_task" : "edit_publication", event.recordId);
  return `/content?${query.toString()}`;
}

function EventCard({ event, day, params, compact = false, style }: { event: UnifiedCalendarEvent; day: string; params: Record<string, string>; compact?: boolean; style?: CSSProperties }) {
  const publication = event.type === "publication";
  const eventTime = publication || !event.endAt
    ? `${timeLabel(event.startAt)} WIB`
    : `${timeLabel(event.startAt)}–${timeLabel(event.endAt)} WIB`;
  const eventDetails = [
    event.clientName,
    event.picName,
    event.status ? statusLabel(event.status) : "",
    event.priority ? priorityLabel(event.priority) : "",
  ].filter(Boolean).join(" · ");
  return <Link
    href={eventHref(event, day, params)}
    className={`unified-event-card unified-event-${event.type}`}
    aria-label={`${publication ? "Publikasi" : "Produksi"}: ${event.title}, ${eventTime}${eventDetails ? `, ${eventDetails}` : ""}`}
    title={`${event.title} · ${eventTime}${eventDetails ? ` · ${eventDetails}` : ""}`}
    style={style}
  >
    <span className="unified-event-kind">{publication ? "Publikasi" : "Produksi"} <span aria-hidden="true">·</span> {eventTime}</span>
    <strong>{event.title}</strong>
    {event.contentTitle && <span className="unified-event-content">{event.contentTitle}</span>}
    {!compact && event.clientName && <span className="unified-event-meta">{event.clientName}{event.contentId ? ` · CNT-${event.contentId.slice(0, 8).toUpperCase()}` : ""}</span>}
    {!compact && event.taskCode && <span className="unified-event-meta">{event.taskCode}</span>}
    {publication
      ? !compact && <span className="unified-event-meta">{[event.platform, event.contentType, event.picName].filter(Boolean).join(" · ")}</span>
      : !compact && (event.picName || event.collaboratorNames.length > 0) && <span className="unified-event-meta">{[event.picName, ...event.collaboratorNames].filter(Boolean).join(" · ")}</span>}
    {!compact && <span className={`unified-event-status status-${event.status}`}>{statusLabel(event.status)}{event.priority ? ` · ${priorityLabel(event.priority)}` : ""}</span>}
    {publication && !compact && <span className="unified-event-meta">Approval: {event.approvalStatus ? statusLabel(event.approvalStatus) : "Belum ada review"}</span>}
  </Link>;
}

type PositionedEvent = { event: UnifiedCalendarEvent; day: string; top: number; height: number; lane: number; laneCount: number };

function timelineEvents(day: string, events: UnifiedCalendarEvent[]): PositionedEvent[] {
  const dayStart = new Date(`${day}T00:00:00+07:00`).getTime();
  const dayEnd = dayStart + 24 * 60 * 60 * 1000;
  const timed = events.flatMap(event => {
    const start = new Date(event.startAt).getTime();
    if (event.type === "publication") {
      if (localDate(event.startAt) !== day) return [];
      const top = Math.floor((start - dayStart) / 60_000);
      return [{ event, day, top, height: 34, lane: 0, laneCount: 1, collisionEnd: top + 34 }];
    }
    const end = new Date(event.endAt ?? event.startAt).getTime();
    if (start >= dayEnd || end <= dayStart) return [];
    const segmentStart = Math.max(start, dayStart);
    const segmentEnd = Math.min(end, dayEnd);
    const top = Math.floor((segmentStart - dayStart) / 60_000);
    const height = Math.max(34, Math.ceil((segmentEnd - segmentStart) / 60_000));
    return [{ event, day, top, height, lane: 0, laneCount: 1, collisionEnd: top + height }];
  });
  timed.sort((a, b) => a.top - b.top || b.height - a.height || a.event.id.localeCompare(b.event.id));
  let cluster: typeof timed = [];
  let clusterEnd = -1;
  const placed: PositionedEvent[] = [];
  const flush = () => {
    if (!cluster.length) return;
    const laneEnds: number[] = [];
    const clusterLanes = cluster.map(item => {
      let lane = laneEnds.findIndex(end => end <= item.top);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = item.collisionEnd;
      return lane;
    });
    const count = laneEnds.length;
    cluster.forEach((item, index) => {
      placed.push({ event: item.event, day, top: item.top, height: item.height, lane: clusterLanes[index], laneCount: count });
    });
    cluster = [];
    clusterEnd = -1;
  };
  for (const item of timed) {
    if (cluster.length && item.top >= clusterEnd) flush();
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.collisionEnd);
  }
  flush();
  return placed;
}

export function UnifiedContentCalendar({
  events,
  start,
  days,
  mode,
  month,
  today,
  params,
  partialWarnings = [],
  hasLoadError = false,
}: {
  events: UnifiedCalendarEvent[];
  start: string;
  days: number;
  mode: "day" | "week" | "month" | "agenda";
  month: string;
  today: string;
  params: Record<string, string>;
  partialWarnings?: string[];
  hasLoadError?: boolean;
}) {
  const dates = Array.from({ length: days }, (_, index) => plusDays(start, index));
  const mobileDates = mode === "month" ? dates.filter(day => day.slice(0, 7) === month) : dates;
  const prevDate = mode === "month"
    ? `${plusDays(`${month}-01`, -1).slice(0, 7)}-01`
    : plusDays(start, mode === "week" || mode === "agenda" ? -7 : -1);
  const nextDate = mode === "month"
    ? `${plusDays(`${month}-01`, 32).slice(0, 7)}-01`
    : plusDays(start, mode === "week" || mode === "agenda" ? 7 : 1);
  const period = mode === "month"
    ? dateLabel(`${month}-01`, { month: "long", year: "numeric" })
    : mode === "week" || mode === "agenda"
      ? `${dateLabel(start, { day: "numeric", month: "short" })} – ${dateLabel(plusDays(start, 6), { day: "numeric", month: "short", year: "numeric" })}`
      : dateLabel(start, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const currentTime = currentJakartaTime();
  const baseParams = { ...params, view: "calendar", page: "1" };
  const navigationHref = (date: string, nextMode = mode) => {
    const targetDate = nextMode === "month" && mode !== "month" ? params.date ?? date : date;
    const query = new URLSearchParams({ ...baseParams, date: targetDate, month: targetDate.slice(0, 7), mode: nextMode });
    if (nextMode === "agenda") {
      query.set("date_from", targetDate);
      query.set("date_to", plusDays(targetDate, mode === "agenda" ? days - 1 : 13));
    }
    return `/content?${query}`;
  };
  const byDay = new Map(dates.map(day => [day, events.filter(event => {
    if (event.type === "publication") return localDate(event.startAt) === day;
    const dayStart = new Date(`${day}T00:00:00+07:00`).getTime();
    const dayEnd = dayStart + 24 * 60 * 60 * 1000;
    return new Date(event.startAt).getTime() < dayEnd && new Date(event.endAt ?? event.startAt).getTime() > dayStart;
  }).sort((a, b) => a.startAt.localeCompare(b.startAt))]));

  return <section className="unified-calendar-panel" aria-label="Kalender produksi dan publikasi">
    {partialWarnings.length > 0 && <div className="ui-alert ui-alert-warning calendar-partial-warning" role="alert">
      <span className="ui-alert-marker" aria-hidden="true">!</span>
      <div><strong>{hasLoadError ? "Ada masalah saat memuat data kalender" : "Perhatian pada kalender"}</strong><ul>{partialWarnings.map(warning => <li key={warning}>{warning}</li>)}</ul><Link className="ui-button" href={navigationHref(start)}>Coba lagi</Link></div>
    </div>}
    <header className="unified-calendar-toolbar">
      <div className="unified-calendar-toolbar-main">
        <div className="unified-calendar-period">
          <Link href={navigationHref(prevDate)} aria-label="Periode sebelumnya"><span aria-hidden="true">‹</span></Link>
          <div className="unified-calendar-period-label">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><rect x="2.5" y="4" width="15" height="13" rx="2" stroke="currentColor" strokeWidth="1.5"/><path d="M6 2.5v3M14 2.5v3M3 8h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
            <h2>{mode === "agenda" ? `${dateLabel(start, { day: "numeric", month: "short" })} – ${dateLabel(plusDays(start, days - 1), { day: "numeric", month: "short", year: "numeric" })}` : period}</h2>
          </div>
          <Link href={navigationHref(nextDate)} aria-label="Periode berikutnya"><span aria-hidden="true">›</span></Link>
        </div>
        <Link className="unified-calendar-today" href={navigationHref(today)}>Hari ini</Link>
      </div>
      <nav className="unified-calendar-view-switch" aria-label="Tampilan kalender">
        {(["day", "week", "month", "agenda"] as const).map(view => <Link key={view} href={navigationHref(params.date ?? `${month}-01`, view)} aria-current={mode === view ? "page" : undefined}>{view === "day" ? "Hari" : view === "week" ? "Minggu" : view === "month" ? "Bulan" : "Agenda"}</Link>)}
      </nav>
    </header>
    {events.length === 0 && partialWarnings.length === 0
      ? <div className="unified-calendar-empty"><h3>Belum ada aktivitas pada periode ini.</h3><p>Buat jadwal produksi atau publikasi untuk mengisinya.</p><WorkflowOpen target="calendar-add-activity">Tambah aktivitas</WorkflowOpen></div>
      : mode === "month"
        ? <div className="unified-month-wrap"><div className="unified-month-weekdays" aria-hidden="true">{dayNames.map(name => <span key={name}>{name}</span>)}</div><div className="unified-month-grid">
          {dates.map((day, index) => {
            const dayEvents = byDay.get(day) ?? [];
            const visibleEvents = dayEvents.slice(0, 3);
            const moreCount = dayEvents.length - visibleEvents.length;
            return <section className={`unified-month-day${day === today ? " is-today" : ""}${day.slice(0, 7) !== month ? " is-outside-month" : ""}`} key={day}>
              <Link className="unified-month-date" href={navigationHref(day, "day")} aria-label={`Lihat ${dateLabel(day, { weekday: "long", day: "numeric", month: "long" })}`}>
                <span className="unified-month-mobile-weekday">{dayNames[(index + (new Date(`${start}T00:00:00Z`).getUTCDay() + 6) % 7) % 7]}</span><strong>{Number(day.slice(8, 10))}</strong>
              </Link>
              <div>{visibleEvents.map(event => <EventCard key={event.id} event={event} day={day} params={params} compact />)}{moreCount > 0 && <Link className="unified-month-more" href={navigationHref(day, "day")}>+{moreCount} lainnya</Link>}</div>
            </section>;
          })}
        </div></div>
        : mode === "agenda"
          ? <div className="unified-agenda-list">
            {dates.map(day => {
              const dayEvents = byDay.get(day) ?? [];
              return <section key={day} className={`unified-agenda-day${day === today ? " is-today" : ""}`}>
                <header><h3><time dateTime={day}>{dateLabel(day, { weekday: "long", day: "numeric", month: "long" })}</time></h3><span>{dayEvents.length} aktivitas</span></header>
                {dayEvents.length ? <div>{dayEvents.map(event => <EventCard key={event.id} event={event} day={day} params={params} />)}</div> : <p className="unified-agenda-empty">Tidak ada aktivitas terjadwal.</p>}
              </section>;
            })}
          </div>
        : <div className="unified-timegrid-scroll">
          <div className="unified-timegrid" style={{ "--calendar-days": days } as React.CSSProperties}>
            <div className="unified-timegrid-corner">WIB</div>
            {dates.map(day => <div key={day} className={`unified-timegrid-day-header${day === today ? " is-today" : ""}`}>
              <span className="unified-timegrid-weekday">{dateLabel(day, { weekday: "long" })}</span>
              <strong className="unified-timegrid-date"><time dateTime={day}>{dateLabel(day, { day: "numeric" })}</time><small>{dateLabel(day, { month: "short" })}</small></strong>
            </div>)}
            {Array.from({ length: 24 }, (_, hour) => <div className="unified-timegrid-hour-label" key={`hour-${hour}`} style={{ gridRow: hour + 2, gridColumn: 1 }}>{hour ? `${String(hour).padStart(2, "0")}:00` : "00:00"}</div>)}
            {dates.map((day, dayIndex) => {
              const placed = timelineEvents(day, byDay.get(day) ?? []);
              return <div key={day} className={`unified-timegrid-column${day === today ? " is-today" : ""}`} style={{ gridColumn: dayIndex + 2, gridRow: "2 / 26" }}>
                {placed.map(item => <EventCard key={`${item.event.id}-${day}`} event={item.event} day={day} params={params} style={{ top: item.top, height: item.height, left: `calc(${100 / item.laneCount * item.lane}% + 2px)`, width: `calc(${100 / item.laneCount}% - 4px)` }} />)}
                {day === today && <span className="unified-current-time" aria-label={`Waktu sekarang ${currentTime.label} WIB`} style={{ top: currentTime.minuteOfDay }}><span>{currentTime.label}</span></span>}
              </div>;
            })}
            {dates.map((day, index) => <div className="unified-timegrid-day-background" key={`background-${day}`} style={{ gridColumn: index + 2, gridRow: "2 / 26" }} aria-hidden="true" />)}
          </div>
        </div>}
    {mode !== "agenda" && <div className="unified-mobile-agenda">
      {mobileDates.map(day => {
        const dayEvents = byDay.get(day) ?? [];
        return <section key={day} className={day === today ? "is-today" : undefined}>
          <h3><time dateTime={day}>{dateLabel(day, { weekday: "long", day: "numeric", month: "long" })}</time></h3>
          {dayEvents.length ? dayEvents.map(event => <EventCard key={event.id} event={event} day={day} params={params} />) : <p>Tidak ada aktivitas</p>}
        </section>;
      })}
    </div>}
  </section>;
}
