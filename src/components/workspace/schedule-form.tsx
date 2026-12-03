import { Input, Select, Textarea } from "@/components/ui";
import { WorkflowClose, WorkflowSubmit } from "./workflow-controls";
import { cancelPublishingSchedule, savePublishingSchedule } from "@/app/actions/creative-workflow-actions";
import { contentLabel, label, publishingStatuses } from "@/lib/creative-workflow";

type ScheduleContent = { id: string; title: string; content_type: string; client_name: string };
type ScheduleMember = { id: string; full_name: string };
type ScheduleRecord = { id: string; content_id: string; platform: string; scheduled_at: string | null; publication_status: string; post_url: string | null; responsible_user_id?: string | null; notes?: string | null };

export function ScheduleForm({ contents, members = [], schedule, drawerId, returnTo = "/publishing" }: { contents: ScheduleContent[]; members?: ScheduleMember[]; schedule?: ScheduleRecord; drawerId: string; returnTo?: "/content" | "/publishing" }) {
  const date = schedule?.scheduled_at ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(schedule.scheduled_at)).replace(" ", "T") : "";
  return <>
  <form action={savePublishingSchedule.bind(null, schedule?.id ?? null)} className="workspace-form publishing-schedule-form">
    <input type="hidden" name="return_to" value={returnTo} />
    <label>Konten yang disetujui <span className="publishing-required" aria-hidden="true">*</span>{schedule ? <><input type="hidden" name="content_id" value={schedule.content_id} /><Input readOnly value={contents.find(c => c.id === schedule.content_id)?.title ?? contentLabel(schedule.content_id)} /></> : <Select name="content_id" required defaultValue=""><option value="">Pilih konten</option>{contents.map(c => <option key={c.id} value={c.id}>{contentLabel(c.id)} · {c.title} · {c.client_name} · {c.content_type}</option>)}</Select>}</label>
    <label>Platform <span className="publishing-required" aria-hidden="true">*</span><Input name="platform" list={`schedule-platforms-${drawerId}`} maxLength={80} required defaultValue={schedule?.platform} placeholder="Pilih atau ketik platform" /><datalist id={`schedule-platforms-${drawerId}`}>{["Instagram", "TikTok", "Facebook", "YouTube", "LinkedIn", "Other"].map(platform => <option key={platform} value={platform} />)}</datalist></label>
    <label>Tanggal dan waktu tayang (WIB) <span className="publishing-required" aria-hidden="true">*</span><Input name="scheduled_at" type="datetime-local" required defaultValue={date} aria-describedby={`schedule-time-help-${drawerId}`} /><small id={`schedule-time-help-${drawerId}`} className="publishing-field-help">Waktu mengikuti WIB.</small></label>
    <label>Status publikasi <span className="publishing-required" aria-hidden="true">*</span><Select name="publication_status" required defaultValue={schedule?.publication_status ?? "scheduled"}>{publishingStatuses.filter(s => schedule ? schedule.publication_status === s || !["published", "cancelled", "failed"].includes(s) : ["scheduled", "ready_to_publish"].includes(s)).map(s => <option key={s} value={s}>{label(s)}</option>)}</Select></label>
    <label>PIC publikasi<Select name="responsible_user_id" defaultValue={schedule?.responsible_user_id ?? ""}><option value="">Belum ditentukan</option>{members.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}</Select></label>
    <label className="publishing-form-wide">URL postingan<Input type="url" name="post_url" maxLength={2048} defaultValue={schedule?.post_url ?? ""} placeholder="https://" aria-describedby={`schedule-url-help-${drawerId}`} /><small id={`schedule-url-help-${drawerId}`} className="publishing-field-help">Isi setelah konten tayang.</small></label>
    <label className="publishing-form-wide">Catatan<Textarea name="notes" maxLength={2000} rows={3} defaultValue={schedule?.notes ?? ""} /></label>
    <div className="form-actions publishing-form-wide"><WorkflowClose target={drawerId} className="ui-button">Batal</WorkflowClose><WorkflowSubmit>Simpan jadwal</WorkflowSubmit></div>
  </form>
  {schedule && !["published", "cancelled"].includes(schedule.publication_status) && <form action={cancelPublishingSchedule.bind(null, schedule.id)}><input type="hidden" name="return_to" value={returnTo} /><WorkflowSubmit confirm="Batalkan jadwal publikasi ini? Riwayatnya tetap tersimpan.">Batalkan jadwal</WorkflowSubmit></form>}
  </>;
}
