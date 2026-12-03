import Link from "next/link";
import { contentLabel, dateKey, displayDate, displayTime, hrefWith, label, plusDays } from "@/lib/creative-workflow";

export type CalendarSchedule = {
  id: string;
  content_id: string;
  client_id: string;
  platform: string;
  scheduled_at: string | null;
  publication_status: string;
  post_url: string | null;
  responsible_user_id: string | null;
  contents: { title: string; workflow_status: string; content_type?: string } | { title: string; workflow_status: string; content_type?: string }[];
};

const weekDays = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const contentFor = (schedule: CalendarSchedule) => Array.isArray(schedule.contents) ? schedule.contents[0] : schedule.contents;
const hourFormatter = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Asia/Jakarta" });
const scheduleHour = (schedule: CalendarSchedule) => schedule.scheduled_at ? Number(hourFormatter.format(new Date(schedule.scheduled_at))) : -1;

function ScheduleEvent({ schedule, client, member, day, mode, compact = false }: { schedule: CalendarSchedule; client: string; member: string; day: string; mode: string; compact?: boolean }) {
  const content = contentFor(schedule);
  return <Link href={`/publishing?edit=${encodeURIComponent(schedule.id)}&date=${day}&view=${mode}`} className={`workflow-calendar-event workflow-calendar-event-${schedule.publication_status}`}>
    <small>{schedule.scheduled_at ? `${displayTime(schedule.scheduled_at)} WIB` : "Time not set"} <span aria-hidden="true">·</span> {schedule.platform}</small>
    <strong>{content?.title ?? "Content"}</strong>
    <span className="publishing-event-meta">{client || "Client"} <span aria-hidden="true">·</span> <b className={`publishing-status publishing-status-${schedule.publication_status}`}>{label(schedule.publication_status)}</b></span>
    {!compact && member && <span className="publishing-event-pic">PIC: {member}</span>}
    {!compact && <small className="workflow-calendar-content-id">{contentLabel(schedule.content_id)}</small>}
    <span className="visually-hidden">Approval: {label(content?.workflow_status ?? "review")}</span>
  </Link>;
}

export function PublishingCalendar({ schedules, start, days, mode, clients, members, today, monthStart }: { schedules: CalendarSchedule[]; start: string; days: number; mode: string; clients: Map<string, string>; members: Map<string, string>; today: string; monthStart: string }) {
  const dates = Array.from({ length: days }, (_, i) => plusDays(start, i));
  const entries = dates.map(day => ({
    day,
    items: schedules.filter(s => s.scheduled_at && dateKey(new Date(s.scheduled_at)) === day)
      .sort((a, b) => (a.scheduled_at ?? "").localeCompare(b.scheduled_at ?? "")),
  }));
  const monthView = mode === "month";
  const timeView = mode === "week" || mode === "day";
  const hours = Array.from({ length: 18 }, (_, index) => index + 6);
  return <>
    {monthView && <div className="publishing-weekdays" aria-label="Hari dalam minggu">{weekDays.map(day => <span key={day}>{day}</span>)}</div>}
    <div className={`workflow-calendar workflow-calendar-${mode}`} role="group" aria-label="Kalender jadwal tayang">
      {entries.map(({ day, items }, index) => {
        const outsideMonth = monthView && day.slice(0, 7) !== monthStart;
        const dayLabel = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
        return <section key={day} aria-label={`${dayLabel}, ${items.length} jadwal`} className={`workflow-calendar-day${day === today ? " publishing-calendar-today" : ""}${outsideMonth ? " publishing-calendar-outside-month" : ""}`} style={monthView && index === 0 ? { gridColumnStart: (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7 + 1 } : undefined}>
        <h3 className={day === today ? "publishing-calendar-today-label" : undefined}><time dateTime={day}>{new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: mode === "month" || outsideMonth ? "short" : undefined, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}</time></h3>
        {timeView ? items.length ? <div className="publishing-timeline" aria-label={`Schedules for ${displayDate(day)}`}>
          {hours.map(hour => {
            const hourItems = items.filter(item => scheduleHour(item) === hour);
            return <div className="publishing-timeline-slot" key={hour}>
              <time>{String(hour).padStart(2, "0")}:00</time>
              <div>{hourItems.map(schedule => <ScheduleEvent key={schedule.id} schedule={schedule} client={clients.get(schedule.client_id) ?? ""} member={members.get(schedule.responsible_user_id) ?? ""} day={day} mode={mode} />)}</div>
            </div>;
          })}
          {items.some(item => scheduleHour(item) < 6) && <div className="publishing-timeline-slot"><time>Sebelum 06:00</time><div>{items.filter(item => scheduleHour(item) < 6).map(schedule => <ScheduleEvent key={schedule.id} schedule={schedule} client={clients.get(schedule.client_id) ?? ""} member={members.get(schedule.responsible_user_id) ?? ""} day={day} mode={mode} />)}</div></div>}
        </div> : <span className="workflow-calendar-empty">Tidak ada jadwal</span> : <div className="publishing-day-events">
          {(monthView ? items.slice(0, 3) : items).map(schedule => <ScheduleEvent key={schedule.id} schedule={schedule} client={clients.get(schedule.client_id) ?? ""} member={members.get(schedule.responsible_user_id) ?? ""} day={day} mode={mode} compact={monthView} />)}
          {monthView && items.length > 3 && <Link className="publishing-more-events" href={hrefWith("/publishing", { view: "list", date: day }, { view: "list", date: day, from: day, to: day, page: "1" })}>+{items.length - 3} jadwal lainnya</Link>}
        </div>}
        {!timeView && !items.length && <span className="workflow-calendar-empty">{monthView ? "Belum ada jadwal" : "Tidak ada jadwal"}</span>}
      </section>;
      })}
    </div>
    {monthView && <div className="publishing-mobile-agenda" aria-label="Monthly schedule agenda">
      {entries.filter(({ items }) => items.length > 0).map(({ day, items }) => <section key={day} className="publishing-mobile-agenda-day">
        <h3><time dateTime={day}>{new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}</time></h3>
        {items.map(schedule => <ScheduleEvent key={schedule.id} schedule={schedule} client={clients.get(schedule.client_id) ?? ""} member={members.get(schedule.responsible_user_id) ?? ""} day={day} mode={mode} />)}
      </section>)}
    </div>}
    {mode === "day" && schedules.length > 0 && <p className="publishing-calendar-note">{schedules.length} jadwal publikasi untuk {displayDate(start)}.</p>}
  </>;
}
