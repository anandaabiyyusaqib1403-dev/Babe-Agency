"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useFormStatus } from "react-dom";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { createPlannerContent } from "@/app/actions/workspace-actions";

export type ContentCreateFormProps = {
  clients: { id: string; brand_name: string }[];
  pillars: { id: string; client_id: string; pillar_name: string }[];
  assignments: { id: string; client_id: string; package_name_snapshot: string; start_date: string; end_date: string | null }[];
  quotas: { client_package_id: string; content_type: string; quota: number; used?: number }[];
  members: { id: string; full_name: string }[];
  initialClientId?: string;
  errorMessage?: string;
  onCancel?: () => void;
};

const draftKey = "babe-content-create-draft";

export function ContentCreateForm({ clients, pillars, assignments, quotas, members, initialClientId = "", errorMessage, onCancel }: ContentCreateFormProps) {
  const [clientId, setClientId] = useState(initialClientId);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const selectedPillars = useMemo(() => pillars.filter(row => row.client_id === clientId), [pillars, clientId]);
  const assignment = assignments.find(row => row.client_id === clientId);
  const assignmentQuotas = quotas.filter(row => row.client_package_id === assignment?.id);
  const contentTypes = useMemo(
    () => [...new Set([...quotas.map(quota => quota.content_type), "Reels", "Carousel", "Single Feed", "Story"])],
    [quotas],
  );
  useEffect(() => {
    if (!errorMessage || !formRef.current) return;
    let draft: Record<string, string>;
    try {
      const saved = sessionStorage.getItem(draftKey);
      if (!saved) return;
      const parsed: unknown = JSON.parse(saved);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
      draft = Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    } catch {
      return;
    }
    if (typeof draft.client_id === "string") setClientId(draft.client_id);
    requestAnimationFrame(() => {
      if (!formRef.current) return;
      for (const [name, value] of Object.entries(draft)) {
        const field = formRef.current.elements.namedItem(name);
        if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) field.value = value;
      }
    });
  }, [errorMessage]);

  function saveDraft(form: HTMLFormElement) {
    try {
      const draft = Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, String(value)]));
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // Storage is optional; the form remains usable when the browser blocks it.
    }
  }

  function handleInput(event: FormEvent<HTMLFormElement>) {
    saveDraft(event.currentTarget);
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) {
      setFieldErrors(errors => {
        if (!errors[target.name]) return errors;
        const next = { ...errors };
        delete next[target.name];
        return next;
      });
    }
  }

  function handleInvalid(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return;
    const lengthTarget = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : null;
    const message = target.validity.valueMissing
      ? "Wajib diisi."
      : target.validity.tooShort
        ? `Isi minimal ${lengthTarget?.minLength} karakter.`
        : target.validity.tooLong
          ? `Maksimal ${lengthTarget?.maxLength} karakter.`
          : "Periksa kembali format isian.";
    setFieldErrors(errors => ({ ...errors, [target.name]: message }));
  }

  return <form ref={formRef} action={createPlannerContent} className="workspace-form content-create-form" onInput={handleInput} onInvalid={handleInvalid}>
    <div className="content-create-body">
      {errorMessage && <p className="workspace-feedback workspace-feedback-error content-drawer-error" role="alert">{errorMessage}</p>}
      <fieldset className="content-create-section">
        <legend>Informasi konten</legend>
        <label>Judul konten <span aria-hidden="true">*</span><Input name="title" required minLength={2} maxLength={160} placeholder="Contoh: Peluncuran menu baru" aria-invalid={Boolean(fieldErrors.title) || undefined} aria-describedby={fieldErrors.title ? "content-title-error" : undefined} />{fieldErrors.title && <small id="content-title-error" className="content-field-error">{fieldErrors.title}</small>}</label>
        <label>Klien <span aria-hidden="true">*</span><Select name="client_id" required value={clientId} onChange={event => { setClientId(event.target.value); saveDraft(event.currentTarget.form!); }} aria-invalid={Boolean(fieldErrors.client_id) || undefined} aria-describedby={fieldErrors.client_id ? "content-client-error" : undefined}><option value="">Pilih klien</option>{clients.map(row => <option key={row.id} value={row.id}>{row.brand_name}</option>)}</Select>{fieldErrors.client_id && <small id="content-client-error" className="content-field-error">{fieldErrors.client_id}</small>}</label>
        <label>Platform <span aria-hidden="true">*</span><Input name="platform" list="platform-list" required maxLength={80} placeholder="Instagram, TikTok…" aria-invalid={Boolean(fieldErrors.platform) || undefined} aria-describedby={fieldErrors.platform ? "content-platform-error" : undefined} />{fieldErrors.platform && <small id="content-platform-error" className="content-field-error">{fieldErrors.platform}</small>}<datalist id="platform-list">{["Instagram", "TikTok", "Facebook", "YouTube", "LinkedIn"].map(platform => <option key={platform} value={platform} />)}</datalist></label>
        <label>Format konten <span aria-hidden="true">*</span><Input name="content_type" list="content-type-list" required maxLength={80} placeholder="Reels, Carousel, Story…" aria-invalid={Boolean(fieldErrors.content_type) || undefined} aria-describedby={fieldErrors.content_type ? "content-type-error" : undefined} />{fieldErrors.content_type && <small id="content-type-error" className="content-field-error">{fieldErrors.content_type}</small>}<datalist id="content-type-list">{contentTypes.map(type => <option key={type} value={type} />)}</datalist></label>
        <label>Pilar konten<Select name="pillar_id" defaultValue=""><option value="">Pilih pilar</option>{selectedPillars.map(p => <option key={p.id} value={p.id}>{p.pillar_name}</option>)}</Select></label>
        <label>Status awal<Select name="workflow_status" defaultValue="idea">{[["idea", "Ide"], ["brief", "Brief"], ["in_production", "Produksi"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
      </fieldset>

      <fieldset className="content-create-section">
        <legend>Brief konten</legend>
        <label>Tujuan<Input name="objective" maxLength={250} placeholder="Apa yang ingin dicapai?" /></label>
        <label>Nama campaign<Input name="campaign" maxLength={160} placeholder="Opsional" /></label>
        <label className="content-create-wide">Deskripsi konten<Textarea name="content_description" rows={3} maxLength={4000} placeholder="Ringkasan ide dan arahan konten…" /></label>
      </fieldset>

      <fieldset className="content-create-section">
        <legend>Dokumen copywriting</legend>
        <label className="content-create-wide">
          Link Google Docs
          <Input
            name="copywriting_document_url"
            type="url"
            maxLength={2000}
            placeholder="https://docs.google.com/document/d/..."
          />
          <small className="content-form-help">
            Tempel tautan dokumen copywriting yang sudah dibuat. Pastikan akses dokumen sudah dibagikan kepada tim.
          </small>
        </label>
        <div className="content-document-upload-placeholder content-create-wide">
          <strong>Upload dokumen</strong>
          <p>Upload PDF, DOC, atau DOCX akan tersedia setelah penyimpanan private Supabase Storage dikonfigurasi.</p>
        </div>
      </fieldset>

      <fieldset className="content-create-section">
        <legend>Produksi</legend>
        <label>PIC<Select name="assigned_to" defaultValue=""><option value="">Belum ditentukan</option>{members.map(member => <option key={member.id} value={member.id}>{member.full_name}</option>)}</Select></label>
        <label>Prioritas<Select name="priority" defaultValue="2"><option value="1">Rendah</option><option value="2">Normal</option><option value="3">Tinggi</option></Select></label>
        <label className="content-create-wide">Catatan produksi<Textarea name="production_notes" rows={2} maxLength={2000} placeholder="Catatan untuk tim produksi (opsional)" /></label>
      </fieldset>

      {clientId && <div className="content-quota-hint"><strong>{assignment ? `Paket aktif: ${assignment.package_name_snapshot}` : "Belum ada paket aktif"}</strong>{assignment ? <ul>{assignmentQuotas.length ? assignmentQuotas.map(quota => <li key={quota.content_type}>{quota.content_type}: {quota.used ?? 0} / {quota.quota}</li>) : <li>Kuota belum ditetapkan</li>}</ul> : <p>Konten tetap bisa dibuat.</p>}</div>}

      <aside className="content-create-workflow" aria-label="Informasi workflow">
        <strong>Informasi workflow</strong>
        <p>Konten dimulai dari ide, brief, atau produksi. Jadwal tayang dapat dibuat setelah konten disetujui.</p>
        <p>Penjadwalan produksi dikelola sebagai aktivitas terpisah di kalender.</p>
      </aside>
    </div>
    <ContentCreateActions onCancel={onCancel} />
  </form>;
}

function ContentCreateActions({ onCancel }: { onCancel?: () => void }) {
  const { pending } = useFormStatus();
  return <div className="form-actions content-create-actions" aria-label="Aksi form konten">
    {onCancel && <Button type="button" disabled={pending} onClick={onCancel}>Batal</Button>}
    <Button type="submit" variant="primary" loading={pending}>{pending ? "Menyimpan konten..." : "Simpan konten"}</Button>
  </div>;
}
