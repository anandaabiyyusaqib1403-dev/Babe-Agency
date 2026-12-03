"use client";

import { useRef, useState, type FormEvent } from "react";
import { saveScheduledWorkTask, unscheduleWorkTask } from "@/app/actions/creative-workflow-actions";
import { Input, Select, Textarea } from "@/components/ui";
import { WorkflowClose, WorkflowSubmit } from "./workflow-controls";

type ClientOption = { id: string; brand_name: string };
type ContentOption = { id: string; client_id: string; title: string; content_type: string };
type MemberOption = { id: string; full_name: string };
type ScheduledTask = {
  id: string;
  client_id: string | null;
  content_id: string | null;
  title: string;
  description: string | null;
  assigned_to: string;
  due_date: string;
  priority: string;
  status: string;
  scheduled_start_at: string;
  scheduled_end_at: string;
  calendar_notes: string;
  cancellation_reason: string | null;
  work_task_collaborators: { user_id: string }[];
};

function localParts(value?: string) {
  if (!value) return { date: "", time: "" };
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const get = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

export function ProductionScheduleForm({
  clients,
  contents,
  members,
  task,
  today,
  drawerId,
}: {
  clients: ClientOption[];
  contents: ContentOption[];
  members: MemberOption[];
  task?: ScheduledTask;
  today: string;
  drawerId: string;
}) {
  // BABE_PRODUCTION_GUIDED_V1
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(1);
  const [clientId, setClientId] = useState(task?.client_id ?? "");
  const [contentId, setContentId] = useState(
    task?.content_id && task.client_id ? task.content_id : ""
  );
  const [assignedTo, setAssignedTo] = useState(task?.assigned_to ?? "");
  const [collaboratorIds, setCollaboratorIds] = useState<string[]>(
    (task?.work_task_collaborators ?? []).map(item => item.user_id)
  );
  const [status, setStatus] = useState(task?.status ?? "todo");

  const start = localParts(task?.scheduled_start_at);
  const end = localParts(task?.scheduled_end_at);
  const selectedContent = contents.find(item => item.id === contentId);
  const selectedClient = clients.find(item => item.id === clientId);
  const selectedMember = members.find(item => item.id === assignedTo);
  const collaboratorNames = members
    .filter(member => collaboratorIds.includes(member.id) && member.id !== assignedTo)
    .map(member => member.full_name);

  const validateStep = (stepNumber: number) => {
    const panel = formRef.current?.querySelector<HTMLElement>(
      `[data-production-step="${stepNumber}"]`
    );
    if (!panel) return false;

    const fields = Array.from(
      panel.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        "input, select, textarea"
      )
    ).filter(field => !field.disabled);

    for (const field of fields) {
      if (!field.checkValidity()) {
        field.reportValidity();
        field.focus();
        return false;
      }
    }

    if (stepNumber === 2) {
      const data = new FormData(formRef.current!);
      const startDate = String(data.get("start_date") ?? "");
      const startTime = String(data.get("start_time") ?? "");
      const endDate = String(data.get("end_date") ?? "");
      const endTime = String(data.get("end_time") ?? "");

      if (`${endDate}T${endTime}` <= `${startDate}T${startTime}`) {
        const endField = panel.querySelector<HTMLInputElement>('[name="end_time"]');
        endField?.setCustomValidity("Waktu selesai harus setelah waktu mulai.");
        endField?.reportValidity();
        endField?.focus();
        endField?.setCustomValidity("");
        return false;
      }
    }

    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) return;
    setStep(current => Math.min(3, current + 1));
  };

  const goBack = () => setStep(current => Math.max(1, current - 1));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (step < 3) {
      event.preventDefault();
      goNext();
      return;
    }

    if (!validateStep(1) || !validateStep(2)) {
      event.preventDefault();
      if (!validateStep(1)) setStep(1);
      else setStep(2);
    }
  };

  const updateCollaborator = (memberId: string, checked: boolean) => {
    setCollaboratorIds(current => checked
      ? [...new Set([...current, memberId])]
      : current.filter(id => id !== memberId)
    );
  };

  return (
    <>
      <form
        ref={formRef}
        action={saveScheduledWorkTask.bind(null, task?.id ?? null)}
        onSubmit={handleSubmit}
        className="workspace-form calendar-activity-form publishing-schedule-form publishing-guided-form"
      >
        <div className="production-stepper calendar-form-wide" aria-label="Tahapan aktivitas produksi">
          {[
            { number: 1, label: "Aktivitas & tim" },
            { number: 2, label: "Penjadwalan" },
            { number: 3, label: "Review" },
          ].map(item => (
            <div key={item.number} className={`production-stepper-item ${step === item.number ? "is-active" : step > item.number ? "is-complete" : ""}`}>
              <span>{step > item.number ? "✓" : item.number}</span>
              <strong>{item.label}</strong>
            </div>
          ))}
          <div className="production-stepper-track">
            <span style={{ width: `${((step - 1) / 2) * 100}%` }} />
          </div>
        </div>

        <section data-production-step="1" hidden={step !== 1} className="production-step-panel calendar-form-wide">
          <div className="production-step-heading">
            <p>LANGKAH 01</p>
            <h3>Informasi aktivitas dan tim</h3>
            <span>Tentukan pekerjaan yang akan dilakukan dan siapa yang bertanggung jawab.</span>
          </div>

          <div className="production-field-grid">
            <label className="production-field-wide">
              Nama aktivitas produksi <em>*</em>
              <Input name="title" required minLength={1} maxLength={200} defaultValue={task?.title} placeholder="Contoh: Edit video Reels campaign November" />
            </label>

            <label>
              Client
              <Select name="client_id" value={clientId} onChange={event => {
                setClientId(event.target.value);
                setContentId("");
              }}>
                <option value="">Internal agency</option>
                {clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}
              </Select>
              <small>Pilih Internal Agency jika pekerjaan bukan untuk klien.</small>
            </label>

            <label>
              Konten terkait
              <Select name="content_id" value={contentId} disabled={!clientId} onChange={event => setContentId(event.target.value)}>
                <option value="">Tanpa konten</option>
                {contents.filter(content => content.client_id === clientId).map(content => (
                  <option key={content.id} value={content.id}>{content.title} · {content.content_type}</option>
                ))}
              </Select>
              <small>{clientId ? "Pilih konten milik klien ini." : "Pilih klien terlebih dahulu."}</small>
            </label>

            <label className="production-field-wide">
              Deskripsi pekerjaan
              <Textarea name="description" rows={3} maxLength={2000} defaultValue={task?.description ?? ""} placeholder="Jelaskan hasil pekerjaan yang diharapkan..." />
            </label>

            <label className="production-field-wide">
              Main PIC <em>*</em>
              <Select name="assigned_to" required value={assignedTo} onChange={event => {
                const nextId = event.target.value;
                setAssignedTo(nextId);
                setCollaboratorIds(current => current.filter(id => id !== nextId));
              }}>
                <option value="">Pilih penanggung jawab utama</option>
                {members.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}
              </Select>
            </label>

            <fieldset className="calendar-collaborator-field production-field-wide">
              <legend>Kolaborator</legend>
              <div>
                {members.filter(member => member.id !== assignedTo).map(member => (
                  <label key={member.id}>
                    <input
                      type="checkbox"
                      name="collaborators"
                      value={member.id}
                      checked={collaboratorIds.includes(member.id)}
                      onChange={event => updateCollaborator(member.id, event.target.checked)}
                    />
                    {member.full_name}
                  </label>
                ))}
              </div>
              <small>Main PIC otomatis dikecualikan dari daftar kolaborator.</small>
            </fieldset>
          </div>
        </section>

        <section data-production-step="2" hidden={step !== 2} className="production-step-panel calendar-form-wide">
          <div className="production-step-heading">
            <p>LANGKAH 02</p>
            <h3>Penjadwalan dan pengaturan</h3>
            <span>Atur blok waktu pengerjaan. Deadline planner tetap dicatat secara terpisah.</span>
          </div>

          <div className="production-schedule-callout">
            <strong>Waktu produksi ≠ deadline tugas</strong>
            <span>Blok waktu menunjukkan kapan tim bekerja. Deadline Weekly Work Planner adalah batas akhir penyelesaian tugas.</span>
          </div>

          <div className="production-field-grid">
            <label>
              Tanggal mulai produksi (WIB) <em>*</em>
              <Input type="date" name="start_date" required defaultValue={start.date || today} />
            </label>
            <label>
              Jam mulai (WIB) <em>*</em>
              <Input type="time" name="start_time" required defaultValue={start.time || "09:00"} />
            </label>
            <label>
              Tanggal selesai produksi (WIB) <em>*</em>
              <Input type="date" name="end_date" required defaultValue={end.date || start.date || today} />
            </label>
            <label>
              Jam selesai (WIB) <em>*</em>
              <Input type="time" name="end_time" required defaultValue={end.time || "10:00"} />
            </label>
            <label className="production-field-wide">
              Deadline Weekly Work Planner <em>*</em>
              <Input type="date" name="due_date" required defaultValue={task?.due_date ?? start.date ?? today} />
              <small>Tenggat penyelesaian tugas, bukan waktu blok produksi.</small>
            </label>
            <label>
              Status produksi
              <Select name="production_status" value={status} onChange={event => setStatus(event.target.value)}>
                <option value="todo">Planned</option>
                <option value="in_progress">In Progress</option>
                <option value="review">In Review</option>
                <option value="revision">Revision Required</option>
                <option value="done">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </label>
            <label>
              Prioritas
              <Select name="priority" defaultValue={task?.priority ?? "medium"}>
                <option value="low">Rendah</option>
                <option value="medium">Normal</option>
                <option value="high">Tinggi</option>
              </Select>
            </label>
            {status === "cancelled" && (
              <label className="production-field-wide">
                Alasan pembatalan <em>*</em>
                <Input name="cancellation_reason" required maxLength={500} defaultValue={task?.cancellation_reason ?? ""} placeholder="Jelaskan alasan aktivitas dibatalkan" />
              </label>
            )}
            {status !== "cancelled" && (
              <input type="hidden" name="cancellation_reason" value={task?.cancellation_reason ?? ""} />
            )}
            <label className="production-field-wide">
              Catatan produksi
              <Textarea name="calendar_notes" rows={3} maxLength={2000} defaultValue={task?.calendar_notes ?? ""} placeholder="Catatan tambahan untuk tim..." />
            </label>
          </div>
        </section>

        <section data-production-step="3" hidden={step !== 3} className="production-step-panel calendar-form-wide">
          <div className="production-step-heading">
            <p>LANGKAH 03</p>
            <h3>Review aktivitas produksi</h3>
            <span>Periksa kembali informasi sebelum menyimpan aktivitas.</span>
          </div>

          <div className="production-review">
            <section>
              <div><span>AKTIVITAS</span><strong>{formRef.current ? (new FormData(formRef.current).get("title")?.toString() || "-") : (task?.title || "-")}</strong></div>
              <div><span>CLIENT</span><strong>{selectedClient?.brand_name ?? "Internal Agency"}</strong></div>
              <div><span>KONTEN TERKAIT</span><strong>{selectedContent?.title ?? "Tanpa konten"}</strong></div>
              <div><span>MAIN PIC</span><strong>{selectedMember?.full_name ?? "Belum dipilih"}</strong></div>
              <div><span>KOLABORATOR</span><strong>{collaboratorNames.length ? collaboratorNames.join(", ") : "Tidak ada"}</strong></div>
            </section>
            <section>
              <div><span>STATUS</span><strong>{status.replace("_", " ")}</strong></div>
              <div><span>DEADLINE PLANNER</span><strong>{task?.due_date ?? "Periksa tanggal yang diisi"}</strong></div>
              <div><span>CATATAN</span><strong>{task?.calendar_notes || "-"}</strong></div>
            </section>
            <p className="production-review-note">Jadwal produksi dan deadline Weekly Work Planner akan tetap disimpan sebagai informasi terpisah.</p>
          </div>
        </section>

        <div className="production-form-footer calendar-form-wide">
          <div className="production-form-footer-meta">
            <span>Langkah {step} dari 3</span>
            <small>{task ? "Mode edit aktivitas" : "Aktivitas baru"}</small>
          </div>
          <div className="production-form-footer-actions">
            <WorkflowClose target={drawerId} className="ui-button production-secondary-button">Batal</WorkflowClose>
            {step > 1 && (
              <button type="button" className="ui-button production-secondary-button" onClick={goBack}>Kembali</button>
            )}
            {step < 3 ? (
              <button type="button" className="ui-button production-primary-button" onClick={goNext}>Lanjutkan</button>
            ) : (
              <WorkflowSubmit>{task ? "Simpan perubahan" : "Tambah aktivitas"}</WorkflowSubmit>
            )}
          </div>
        </div>
      </form>

      {task && (
        <form action={unscheduleWorkTask.bind(null, task.id)} className="calendar-unschedule-form">
          <WorkflowSubmit confirm="Hapus blok waktu dari kalender? Task dan deadline Weekly Work Planner tetap tersimpan.">
            Hapus jadwal produksi
          </WorkflowSubmit>
        </form>
      )}
    </>
  );
}