"use client";
import { createPortal } from "react-dom";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  FileText,
  Info,
  Megaphone,
  Save,
  Send,
  Target,
  X,
} from "lucide-react";
import type {
  ContentBriefAction,
  ContentBriefSubmission,
} from "@/lib/content-brief-form-data";

type Props = {
  open: boolean;
  onClose: () => void;
  clients: { id: string; name: string }[];
  pillars: { id: string; clientId: string; name: string }[];
  members: { id: string; name: string }[];
  assignments: {
    id: string;
    clientId: string;
    packageName: string;
    startDate: string;
    endDate: string | null;
  }[];
  quotas: {
    clientPackageId: string;
    contentType: string;
    quota: number;
    used?: number;
  }[];
  onSubmit: (
    data: ContentBriefSubmission,
    action: ContentBriefAction,
    file?: File | null,
  ) => Promise<void>;
  uploadPending?: boolean;
  initialData?: Partial<ContentBriefSubmission>;
  initialError?: string;
};

const initialBrief: ContentBriefSubmission = {
  title: "",
  clientId: "",
  platform: "",
  format: "",
  pillar: "",
  status: "idea",
  objective: "",
  campaign: "",
  description: "",
  keyMessage: "",
  caption: "",
  reference: "",
  copywritingDocumentUrl: "",
  assignedTo: "",
  priority: 2,
  productionNotes: "",
};

const platforms = [
  "Instagram",
  "TikTok",
  "Facebook",
  "LinkedIn",
  "YouTube",
  "Multiple Platforms",
];

const formats = [
  "Reels",
  "Carousel",
  "Story",
  "Static Post",
  "Short Video",
  "Long-form Video",
  "Article",
];

const statuses: { value: ContentBriefSubmission["status"]; label: string }[] = [
  { value: "idea", label: "Idea" },
  { value: "brief", label: "Brief" },
  { value: "in_production", label: "In Production" },
];

const fieldClass =
  "w-full min-w-0 rounded-lg border border-[#D5E0D8] bg-white px-3.5 py-3 text-[13px] text-[#25352E] outline-none transition placeholder:text-[#99A49C] hover:border-[#A8BBAE] focus:border-[#174F3B] focus:ring-3 focus:ring-[#174F3B]/10 disabled:bg-slate-50";

export default function ContentBriefDrawer({
  open,
  onClose,
  clients,
  pillars,
  members,
  assignments,
  quotas,
  onSubmit,
  initialData,
  initialError = "",
  uploadPending = false,
}: Props) {
  const [form, setForm] = useState<ContentBriefSubmission>({
    ...initialBrief,
    ...initialData,
  });
  // BABE_GUIDED_WIZARD_V1
  const [currentStep, setCurrentStep] = useState(1);
  const [autosaveStatus, setAutosaveStatus] = useState("idle");
  const autosaveReadyRef = useRef(false);
  const skipAutosaveRef = useRef(true);
  const draftStorageKey = "babe:content-brief-draft:v1";

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const loadingRef = useRef(false);
  const [mounted, setMounted] = useState(false);

  loadingRef.current = loading;
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const firstField =
      dialogRef.current?.querySelector<HTMLElement>(
        "input:not([type=hidden]), select, textarea",
      );
    (firstField ?? dialogRef.current)?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !loadingRef.current) {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)",
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      autosaveReadyRef.current = false;
      return;
    }

    skipAutosaveRef.current = true;
    setError(initialError);

    if (initialData) {
      setForm({ ...initialBrief, ...initialData });
      setCurrentStep(1);
      autosaveReadyRef.current = true;
      return;
    }

    try {
      const raw = sessionStorage.getItem(draftStorageKey);
      const saved = raw ? JSON.parse(raw) : null;

      if (saved?.version === 1 && saved?.form) {
        setForm({ ...initialBrief, ...saved.form });
        setCurrentStep(
          Number.isInteger(saved.step) && saved.step >= 1 && saved.step <= 4
            ? saved.step
            : 1
        );
      } else {
        setForm({ ...initialBrief });
        setCurrentStep(1);
      }
    } catch {
      setForm({ ...initialBrief });
      setCurrentStep(1);
    }

    autosaveReadyRef.current = true;
  }, [open, initialData, initialError]);

  useEffect(() => {
    if (!open || !autosaveReadyRef.current) return;

    if (skipAutosaveRef.current) {
      skipAutosaveRef.current = false;
      return;
    }

    setAutosaveStatus("saving");

    const timeout = window.setTimeout(() => {
      try {
        sessionStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            version: 1,
            form,
            step: currentStep,
            updatedAt: new Date().toISOString(),
          })
        );
        setAutosaveStatus("saved");
      } catch {
        setAutosaveStatus("error");
      }
    }, 700);

    return () => window.clearTimeout(timeout);
  }, [open, form, currentStep]);

  if (!open || !mounted) return null;

  const update = <K extends keyof ContentBriefSubmission>(
    field: K,
    value: ContentBriefSubmission[K],
  ) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const handleAction = async (action: ContentBriefAction) => {
    if (!formRef.current?.reportValidity()) return;

    if (!form.title.trim()) {
      setError("Judul konten wajib diisi.");
      return;
    }

    if (!form.clientId) {
      setError("Silakan pilih klien.");
      return;
    }

    if (!form.platform.trim() || !form.format.trim()) {
      setError("Platform dan format konten wajib diisi.");
      return;
    }

    if (selectedFile) {
      const extension = selectedFile.name.split(".").pop()?.toLowerCase();
      if (selectedFile.size < 1 || selectedFile.size > 4 * 1024 * 1024) {
        setError("Ukuran file harus lebih dari 0 dan maksimal 4 MB.");
        return;
      }
      if (!["pdf", "doc", "docx"].includes(extension ?? "")) {
        setError("Format file yang didukung: PDF, DOC, dan DOCX.");
        return;
      }
    }

    setError("");

    try {
      setLoading(true);
      await onSubmit(form, action, selectedFile);
      onClose();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Terjadi kesalahan. Silakan coba kembali.",
      );
    } finally {
      setLoading(false);
    }
  };

  // BABE_WIZARD_UI_V2
  const goNext = () => {
    if (currentStep === 1 && !formRef.current?.reportValidity()) return;
    setError("");
    setCurrentStep((step) => Math.min(4, step + 1));
  };

  const goBack = () => {
    setError("");
    setCurrentStep((step) => Math.max(1, step - 1));
  };
  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (currentStep < 4) goNext();
    else void handleAction("create");
  };

  const activeAssignment = assignments.find(
    (assignment) => assignment.clientId === form.clientId,
  );
  const assignmentQuotas = quotas.filter(
    (quota) => quota.clientPackageId === activeAssignment?.id,
  );
  const clientPillars = pillars.filter(
    (pillar) => pillar.clientId === form.clientId,
  );

  return createPortal(
    <div className="content-brief-layer">
      <button
        type="button"
        aria-label="Tutup form konten"
        disabled={loading}
        onClick={onClose}
        className="content-brief-backdrop"
      />

      <aside
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="content-brief-title"
        tabIndex={-1}
        className="content-brief-drawer"
      >
        <header className="z-10 flex shrink-0 items-center justify-between border-b border-[#E5EBE6] bg-white px-6 py-4 sm:px-8">
          <div>
            <p className="mb-1 text-[10px] font-bold tracking-[0.16em] text-[#174F3B]">
              BABE AGENCY / CONTENT STUDIO
            </p>
            <h2
              id="content-brief-title"
              className="text-[20px] font-bold tracking-tight text-[#174F3B]"
            >
              Buat Konten
            </h2>
            <p className="mt-1 text-[12px] text-[#7A877F]">
              Susun brief, tentukan arah kreatif, dan siapkan produksi konten.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Tutup"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#DCE5DE] text-[#526158] transition hover:bg-[#EAF2ED] hover:text-[#174F3B] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </header>

        {/* BABE_BRIEF_STUDIO_REDESIGN_V1 */}
        <div className="shrink-0 border-b border-[#E5EBE6] bg-white px-6 py-4 sm:px-8">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
            {[
              { number: 1, label: "Informasi" },
              { number: 2, label: "Strategi" },
              { number: 3, label: "Produksi" },
              { number: 4, label: "Review" },
            ].map((item) => {
              const completed = currentStep > item.number;
              const active = currentStep === item.number;

              return (
                <div key={item.number} className="flex min-w-0 flex-1 items-center gap-2">
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${
                    active
                      ? "border-[#174F3B] bg-[#174F3B] text-white"
                      : completed
                        ? "border-[#174F3B] bg-[#EAF2ED] text-[#174F3B]"
                        : "border-[#DCE5DE] bg-white text-[#89948C]"
                  }`}>
                    {completed ? "✓" : item.number}
                  </div>
                  <span className={`hidden truncate text-xs sm:block ${
                    active ? "font-semibold text-[#174F3B]" : "text-[#89948C]"
                  }`}>
                    {item.label}
                  </span>
                  {item.number !== 4 && (
                    <div className={`h-px min-w-2 flex-1 ${
                      completed ? "bg-[#174F3B]" : "bg-[#E5EBE6]"
                    }`} />
                  )}
                </div>
              );
            })}
          </div>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-[#EAF0EB]">
            <div
              className="h-full rounded-full bg-[#174F3B] transition-all duration-300"
              style={{ width: `${currentStep * 25}%` }}
            />
          </div>
        </div>
        <form
          id="content-brief-form"
          ref={formRef}
          onSubmit={handleCreate}
          className="content-brief-body space-y-8 px-6 py-7 sm:px-10 sm:py-9"
        >
          <div hidden={currentStep !== 1}>
<BriefSection
            icon={FileText}
            title="Informasi konten"
            description="Informasi dasar untuk mengidentifikasi konten."
          >
            <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
              <BriefField id="brief-title" label="Judul konten" required>
                <input
                  id="brief-title"
                  className={fieldClass}
                  placeholder="Contoh: Peluncuran menu baru"
                  value={form.title}
                  onChange={(event) => update("title", event.target.value)}
                  maxLength={160}
                  required
                />
              </BriefField>

              <BriefField id="brief-client" label="Klien" required>
                <div className="relative">
                  <select
                    id="brief-client"
                    className={`${fieldClass} appearance-none pr-9`}
                    value={form.clientId}
                    onChange={(event) => {
                      update("clientId", event.target.value);
                      update("pillar", "");
                    }}
                    required
                  >
                    <option value="">Pilih klien</option>
                    {clients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7A877F]"
                  />
                </div>
              </BriefField>

              <BriefField id="brief-platform" label="Platform" required>
                <div className="relative">
                  <select
                    id="brief-platform"
                    className={`${fieldClass} appearance-none pr-9`}
                    value={form.platform}
                    onChange={(event) => update("platform", event.target.value)}
                    required
                  >
                    <option value="">Pilih platform</option>
                    {platforms.map((platform) => (
                      <option key={platform}>{platform}</option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7A877F]"
                  />
                </div>
              </BriefField>

              <BriefField id="brief-format" label="Format konten" required>
                <div className="relative">
                  <select
                    id="brief-format"
                    className={`${fieldClass} appearance-none pr-9`}
                    value={form.format}
                    onChange={(event) => update("format", event.target.value)}
                    required
                  >
                    <option value="">Pilih format</option>
                    {formats.map((format) => (
                      <option key={format}>{format}</option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7A877F]"
                  />
                </div>
              </BriefField>

              <BriefField id="brief-pillar" label="Pilar konten">
                <div className="relative">
                  <select
                    id="brief-pillar"
                    className={`${fieldClass} appearance-none pr-9`}
                    value={form.pillar}
                    onChange={(event) => update("pillar", event.target.value)}
                  >
                    <option value="">Pilih pilar</option>
                    {clientPillars.map((pillar) => (
                      <option key={pillar.id} value={pillar.id}>
                        {pillar.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7A877F]"
                  />
                </div>
              </BriefField>

              <BriefField id="brief-status" label="Status awal">
                <div className="relative">
                  <select
                    id="brief-status"
                    className={`${fieldClass} appearance-none pr-9`}
                    value={form.status}
                    onChange={(event) =>
                      update(
                        "status",
                        event.target.value as ContentBriefSubmission["status"],
                      )
                    }
                  >
                    {statuses.map((status) => (
                      <option key={status.value} value={status.value}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#7A877F]"
                  />
                </div>
              </BriefField>
            </div>
          </BriefSection>
</div>

          <div hidden={currentStep !== 2}>
<BriefSection
            icon={Target}
            title="Brief konten"
            description="Jelaskan arah, tujuan, dan pesan yang ingin disampaikan."
          >
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <BriefField id="brief-objective" label="Tujuan">
                <input
                  id="brief-objective"
                  className={fieldClass}
                  placeholder="Apa yang ingin dicapai?"
                  value={form.objective}
                  onChange={(event) => update("objective", event.target.value)}
                  maxLength={250}
                />
              </BriefField>

              <BriefField id="brief-campaign" label="Nama campaign">
                <input
                  id="brief-campaign"
                  className={fieldClass}
                  placeholder="Opsional"
                  value={form.campaign}
                  onChange={(event) => update("campaign", event.target.value)}
                  maxLength={160}
                />
              </BriefField>

              <div className="sm:col-span-2">
                <BriefField id="brief-description" label="Deskripsi konten">
                  <textarea
                    id="brief-description"
                    className={`${fieldClass} min-h-[120px] resize-y leading-relaxed`}
                    placeholder="Ringkasan ide dan arahan konten..."
                    value={form.description}
                    onChange={(event) =>
                      update("description", event.target.value)
                    }
                    maxLength={4000}
                  />
                </BriefField>
              </div>
            </div>
          </BriefSection>
</div>

          <div hidden={currentStep !== 2}>
<BriefSection
            icon={Megaphone}
            title="Pesan dan copywriting"
            description="Tentukan komunikasi utama yang akan digunakan."
          >
            <div className="space-y-5">
              <BriefField id="brief-key-message" label="Pesan utama">
                <textarea
                  id="brief-key-message"
                  className={`${fieldClass} min-h-[100px] resize-y`}
                  placeholder="Apa pesan utama yang harus diterima audiens?"
                  value={form.keyMessage}
                  onChange={(event) => update("keyMessage", event.target.value)}
                  maxLength={2000}
                />
              </BriefField>

              <BriefField id="brief-caption" label="Caption">
                <textarea
                  id="brief-caption"
                  className={`${fieldClass} min-h-[130px] resize-y`}
                  placeholder="Tulis draft caption untuk konten..."
                  value={form.caption}
                  onChange={(event) => update("caption", event.target.value)}
                  maxLength={4000}
                />
              </BriefField>

              <BriefField id="brief-reference" label="Referensi konten">
                <input
                  id="brief-reference"
                  type="url"
                  className={fieldClass}
                  placeholder="https://..."
                  value={form.reference}
                  onChange={(event) => update("reference", event.target.value)}
                  maxLength={2048}
                />
                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[#89948C]">
                  <Info size={13} aria-hidden="true" />
                  Masukkan URL referensi jika tersedia.
                </p>
              </BriefField>
            </div>
          </BriefSection>
</div>

          <div hidden={currentStep !== 3}>
<BriefSection
            icon={FileText}
            title="Dokumen pendukung"
            description="Simpan dokumen copywriting dan lampirkan file pendukung ke Google Drive."
          >
            <div className="space-y-5">
              <BriefField id="brief-copywriting-url" label="URL Google Docs">
                <input
                  id="brief-copywriting-url"
                  type="url"
                  className={fieldClass}
                  placeholder="https://docs.google.com/document/d/..."
                  value={form.copywritingDocumentUrl}
                  onChange={(event) => update("copywritingDocumentUrl", event.target.value)}
                  maxLength={2048}
                />
                <p className="mt-2 text-[11px] text-[#89948C]">Gunakan link Google Docs. Pastikan akses dokumen sudah diatur sesuai kebutuhan tim.</p>
              </BriefField>
              <BriefField id="brief-supporting-file" label="Upload dokumen pendukung">
                <input
                  id="brief-supporting-file"
                  type="file"
                  accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-[#EAF2ED] file:px-3 file:py-2 file:text-[11px] file:font-semibold file:text-[#174F3B]`}
                  onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
                />
                <p className="mt-2 text-[11px] text-[#89948C]">PDF, DOC, atau DOCX. Maksimal 4 MB.</p>
                {selectedFile && (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[#E2E9E3] bg-white p-3 text-[12px]">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#35443B]">{selectedFile.name}</p>
                      <p className="mt-1 text-[11px] text-[#89948C]">{(selectedFile.size / 1024 / 1024).toFixed(2)} MB</p>
                    </div>
                    <button type="button" disabled={loading || uploadPending} onClick={() => setSelectedFile(null)} className="shrink-0 text-[11px] font-semibold text-[#A34E42] disabled:opacity-50">Hapus</button>
                  </div>
                )}
              </BriefField>
            </div>
          </BriefSection>
</div>

          <div hidden={currentStep !== 3}>
<BriefSection
            icon={Info}
            title="Produksi"
            description="Tetapkan penanggung jawab dan detail produksi."
          >
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <BriefField id="brief-assignee" label="PIC">
                <select
                  id="brief-assignee"
                  className={fieldClass}
                  value={form.assignedTo}
                  onChange={(event) => update("assignedTo", event.target.value)}
                >
                  <option value="">Belum ditentukan</option>
                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
              </BriefField>

              <BriefField id="brief-priority" label="Prioritas">
                <select
                  id="brief-priority"
                  className={fieldClass}
                  value={form.priority}
                  onChange={(event) =>
                    update("priority", Number(event.target.value))
                  }
                >
                  <option value={1}>Rendah</option>
                  <option value={2}>Normal</option>
                  <option value={3}>Tinggi</option>
                </select>
              </BriefField>

              <div className="sm:col-span-2">
                <BriefField
                  id="brief-production-notes"
                  label="Catatan produksi"
                >
                  <textarea
                    id="brief-production-notes"
                    className={`${fieldClass} min-h-[100px] resize-y`}
                    placeholder="Catatan untuk tim produksi (opsional)"
                    value={form.productionNotes}
                    onChange={(event) =>
                      update("productionNotes", event.target.value)
                    }
                    maxLength={4000}
                  />
                </BriefField>
              </div>
            </div>

            {activeAssignment && (
              <div className="mt-5 rounded-lg border border-[#E2E9E3] bg-white p-4 text-[12px] text-[#526158]">
                <strong className="text-[#25352E]">
                  Paket aktif: {activeAssignment.packageName}
                </strong>
                {assignmentQuotas.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 pl-5">
                    {assignmentQuotas.map((quota) => (
                      <li key={quota.contentType}>
                        {quota.contentType}: {quota.used ?? 0} / {quota.quota}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </BriefSection>
</div>

          {currentStep === 4 && (
            <section className="mx-auto max-w-4xl space-y-6">
              <div>
                <h3 className="text-xl font-semibold tracking-tight text-[#25352E]">Review brief konten</h3>
                <p className="mt-1 text-xs text-[#89948C]">Periksa kembali sebelum membuat konten.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div><p className="text-[#89948C]">Judul</p><p className="font-semibold text-[#25352E]">{form.title || "Belum diisi"}</p></div>
                <div><p className="text-[#89948C]">Klien</p><p className="font-semibold text-[#25352E]">{clients.find((item) => item.id === form.clientId)?.name || "Belum dipilih"}</p></div>
                <div><p className="text-[#89948C]">Platform</p><p className="font-semibold text-[#25352E]">{form.platform || "Belum dipilih"}</p></div>
                <div><p className="text-[#89948C]">Format</p><p className="font-semibold text-[#25352E]">{form.format || "Belum dipilih"}</p></div>
                <div><p className="text-[#89948C]">Tujuan</p><p className="font-semibold text-[#25352E]">{form.objective || "-"}</p></div>
                <div><p className="text-[#89948C]">Campaign</p><p className="font-semibold text-[#25352E]">{form.campaign || "-"}</p></div>
                <div className="sm:col-span-2"><p className="text-[#89948C]">Deskripsi</p><p className="whitespace-pre-wrap text-[#25352E]">{form.description || "-"}</p></div>
                <div className="sm:col-span-2"><p className="text-[#89948C]">Pesan utama</p><p className="whitespace-pre-wrap text-[#25352E]">{form.keyMessage || "-"}</p></div>
                <div className="sm:col-span-2"><p className="text-[#89948C]">Caption</p><p className="whitespace-pre-wrap text-[#25352E]">{form.caption || "-"}</p></div>
                <div><p className="text-[#89948C]">PIC</p><p className="font-semibold text-[#25352E]">{members.find((item) => item.id === form.assignedTo)?.name || "Belum ditentukan"}</p></div>
                <div><p className="text-[#89948C]">Prioritas</p><p className="font-semibold text-[#25352E]">{form.priority === 1 ? "Rendah" : form.priority === 3 ? "Tinggi" : "Normal"}</p></div>
                <div className="sm:col-span-2"><p className="text-[#89948C]">Dokumen pendukung</p><p className="break-all text-[#25352E]">{form.copywritingDocumentUrl || selectedFile?.name || "Tidak ada dokumen"}</p></div>
              </div>
            </section>
          )}
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[12px] text-red-700"
            >
              {error}
            </div>
          )}
        </form>

        <footer className="z-10 flex shrink-0 items-center justify-between gap-3 border-t border-[#E5EBE6] bg-white px-6 py-4 sm:px-8">
  <div className="min-w-0">
    <p className="text-xs font-semibold text-[#35443B]">
      {currentStep === 4 ? "Brief siap dikirim" : `Langkah ${currentStep} dari 4`}
    </p>
    <p className="mt-1 text-[11px] text-[#89948C]">
      {autosaveStatus === "saved"
        ? "Tersimpan otomatis"
        : autosaveStatus === "saving"
          ? "Menyimpan perubahan..."
          : autosaveStatus === "error"
            ? "Autosave gagal"
            : "Perubahan disimpan dalam sesi"}
    </p>
  </div>

  <div className="flex shrink-0 items-center gap-2">
    <button
      type="button"
      onClick={onClose}
      disabled={loading}
      className="hidden rounded-lg px-3 py-2.5 text-xs font-medium text-[#7A877F] transition hover:bg-[#F5F8F5] disabled:opacity-50 sm:block"
    >
      Batal
    </button>

    <button
      type="button"
      disabled={loading || uploadPending}
      onClick={() => void handleAction("draft")}
      className="flex items-center gap-2 rounded-lg border border-[#DCE5DE] px-3 py-2.5 text-xs font-semibold text-[#35443B] transition hover:bg-[#F5F8F5] disabled:opacity-50"
    >
      <Save size={14} aria-hidden="true" />
      <span className="hidden sm:inline">Simpan draft</span>
      <span className="sm:hidden">Draft</span>
    </button>

    {currentStep > 1 && (
      <button
        type="button"
        onClick={goBack}
        disabled={loading}
        className="rounded-lg border border-[#DCE5DE] px-4 py-2.5 text-xs font-semibold text-[#526158] transition hover:bg-[#F5F8F5] disabled:opacity-50"
      >
        Kembali
      </button>
    )}

    {currentStep < 4 ? (
      <button
        type="button"
        onClick={goNext}
        disabled={loading}
        style={{ color: "#FFFFFF" }} className="rounded-lg bg-[#174F3B] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#103D2D] disabled:opacity-50"
      >
        Lanjutkan
      </button>
    ) : (
      <button
        type="submit"
        form="content-brief-form"
        disabled={loading}
        style={{ color: "#FFFFFF" }} className="rounded-lg bg-[#174F3B] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#103D2D] disabled:opacity-50"
      >
        {loading ? "Menyimpan..." : uploadPending ? "Coba upload lagi" : "Buat konten"}
      </button>
    )}
  </div>
</footer>
      </aside>
    </div>,
    document.body,
  );
}

function BriefSection({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof FileText;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-5">
      <div className="mb-7 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF2ED] text-[#174F3B]">
          <Icon size={17} aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-semibold tracking-tight text-[#25352E]">{title}</h3>
          <p className="mt-1 text-[12px] leading-relaxed text-[#7A877F]">
            {description}
          </p>
        </div>
      </div>
      {children}
    </section>
  );
}

function BriefField({
  id,
  label,
  required = false,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-2 block text-[12px] font-semibold text-[#35443B]">
        {label}
        {required && (
          <span className="ml-1 text-[#B65D4D]" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
    </div>
  );
}
