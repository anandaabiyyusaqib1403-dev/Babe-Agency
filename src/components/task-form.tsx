import { Button, Input, Select, Textarea } from "@/components/ui";

type Option = { id: string; label: string; clientId?: string };
type TaskValues = {
  title?: string;
  description?: string | null;
  category?: string;
  responsibility?: string;
  client_id?: string | null;
  content_id?: string | null;
  assigned_to?: string | null;
  priority?: string;
  status?: string;
  start_date?: string | null;
  due_date?: string | null;
  reminder_enabled?: boolean;
  dependency_notes?: string | null;
};

export function TaskForm({
  action,
  clients,
  contents,
  members,
  values = {},
  submitLabel,
  returnTo = "/tasks",
}: {
  action: (formData: FormData) => void | Promise<void>;
  clients: Option[];
  contents: Option[];
  members: Option[];
  values?: TaskValues;
  submitLabel: string;
  returnTo?: string;
}) {
  return (
    <form action={action} className="workspace-form task-form">
      <input type="hidden" name="return_to" value={returnTo} />

      <fieldset className="task-form-section">
        <legend>Detail tugas</legend>
        <div className="task-form-grid">
          <label className="field-wide">
            <span>
              Nama tugas <span aria-hidden="true">*</span>
              <span className="sr-only"> (wajib diisi)</span>
            </span>
            <Input
              name="title"
              required
              maxLength={160}
              defaultValue={values.title}
              placeholder="Contoh: Susun kalender konten minggu depan"
            />
          </label>

          <label>
            Kategori
            <Select name="category" defaultValue={values.category ?? "agency_task"}>
              <option value="agency_task">Tugas agency</option>
              <option value="client_task">Tugas klien</option>
            </Select>
          </label>

          <label>
            Klien (opsional)
            <Select name="client_id" defaultValue={values.client_id ?? ""}>
              <option value="">Tanpa klien</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.label}
                </option>
              ))}
            </Select>
          </label>

          <label className="field-wide">
            Konten terkait (opsional)
            <Select name="content_id" defaultValue={values.content_id ?? ""}>
              <option value="">Tidak ada konten terkait</option>
              {contents.map((content) => (
                <option key={content.id} value={content.id}>
                  {content.label}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </fieldset>

      <fieldset className="task-form-section">
        <legend>Pelaksana dan jadwal</legend>
        <div className="task-form-grid">
          <label>
            Penanggung jawab
            <Select name="responsibility" defaultValue={values.responsibility ?? "agency"}>
              <option value="agency">Agency</option>
              <option value="client">Klien</option>
              <option value="external">Pihak eksternal</option>
            </Select>
          </label>

          <label>
            <span>
              Anggota agency <span aria-hidden="true">*</span>
              <span className="sr-only"> (wajib diisi)</span>
            </span>
            <Select name="assigned_to" required defaultValue={values.assigned_to ?? ""}>
              <option value="" disabled>
                Pilih anggota agency
              </option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.label}
                </option>
              ))}
            </Select>
          </label>

          <label>
            Prioritas
            <Select name="priority" defaultValue={values.priority ?? "medium"}>
              <option value="low">Rendah</option>
              <option value="medium">Normal</option>
              <option value="high">Tinggi</option>
              <option value="urgent">Mendesak</option>
            </Select>
          </label>

          <label>
            Status
            <Select name="status" defaultValue={values.status ?? "todo"}>
              <option value="todo">Belum mulai</option>
              <option value="in_progress">Sedang dikerjakan</option>
              <option value="review">Ditinjau</option>
              <option value="done">Selesai</option>
            </Select>
          </label>

          <label>
            Tanggal mulai (opsional)
            <Input type="date" name="start_date" defaultValue={values.start_date ?? ""} />
          </label>

          <label>
            Tenggat waktu (opsional)
            <Input type="date" name="due_date" defaultValue={values.due_date ?? ""} />
          </label>
        </div>
      </fieldset>

      <fieldset className="task-form-section">
        <legend>Catatan</legend>
        <div className="task-form-grid">
          <label className="field-wide">
            Deskripsi (opsional)
            <Textarea
              name="description"
              rows={3}
              defaultValue={values.description ?? ""}
              maxLength={4000}
            />
          </label>

          <label className="field-wide">
            Catatan ketergantungan (opsional)
            <Textarea
              name="dependency_notes"
              rows={2}
              defaultValue={values.dependency_notes ?? ""}
              maxLength={2000}
            />
          </label>
        </div>
      </fieldset>

      <label className="task-form-reminder checkbox-line">
        <input
          type="checkbox"
          name="reminder_enabled"
          defaultChecked={values.reminder_enabled ?? true}
        />
        Kirim pengingat melalui email (3 hari sebelumnya, 1 hari sebelumnya, dan pukul 09.00 WIB pada tenggat)
      </label>

      <div className="form-actions">
        <Button variant="primary" type="submit">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}