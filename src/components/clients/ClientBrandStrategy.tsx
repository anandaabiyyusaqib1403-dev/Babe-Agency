"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  LoaderCircle,
  Save,
} from "lucide-react";
import {
  clientBrandStrategySubmissionSchema,
  type ClientBrandStrategyData,
  type ClientBrandStrategyReference,
} from "@/lib/client-brand-strategy";
import styles from "./ClientBrandStrategy.module.css";
import { ClientBrandStrategyFields } from "./ClientBrandStrategyFields";

type SaveResult = { ok: true } | { ok: false; message: string };

type Props = {
  clientId: string;
  clientName: string;
  initialData?: Partial<ClientBrandStrategyData>;
  onSave: (data: ClientBrandStrategyData) => Promise<SaveResult>;
};

const emptyData: ClientBrandStrategyData = {
  targetAudience: "",
  customerProfile: "",
  customerNeeds: "",
  customerPainPoints: "",
  purchaseBehavior: "",
  purchaseMotivation: "",
  brandPersonality: "",
  brandPositioning: "",
  marketPosition: "",
  competitiveDifferentiation: "",
  uniqueSellingPoint: "",
  brandLanguage: "",
  communicationStyle: "",
  toneOfVoice: "",
  keyMessaging: "",
  visualDirection: "",
  competitorReferences: [],
  visualReferences: [],
  strategyNotes: "",
};

export default function ClientBrandStrategy({
  clientId,
  clientName,
  initialData = {},
  onSave,
}: Props) {
  const [form, setForm] = useState<ClientBrandStrategyData>(() => ({
    ...emptyData,
    ...initialData,
    competitorReferences: initialData.competitorReferences ?? [],
    visualReferences: initialData.visualReferences ?? [],
  }));
  const [original, setOriginal] = useState<ClientBrandStrategyData>(() => ({
    ...emptyData,
    ...initialData,
    competitorReferences: initialData.competitorReferences ?? [],
    visualReferences: initialData.visualReferences ?? [],
  }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const isDirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(original), [form, original]);
  function update(field: keyof ClientBrandStrategyData, value: string | ClientBrandStrategyReference[]) {
    setForm(previous => ({ ...previous, [field]: value }));
    setSaved(false);
    setError("");
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clientId) {
      setError("Client ID tidak ditemukan.");
      return;
    }

    const result = clientBrandStrategySubmissionSchema.safeParse(form);
    if (!result.success) {
      setError(result.error.issues[0]?.message ?? "Periksa kembali informasi strategi brand.");
      return;
    }

    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const response = await onSave(result.data);
      if (response.ok === false) {
        setError(response.message);
        return;
      }
      setForm(result.data);
      setOriginal(result.data);
      setSaved(true);
    } catch (saveError) {
      console.error("Client brand strategy save failed.", saveError);
      setError("Strategi brand gagal disimpan. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.container} onSubmit={handleSave}>
      <header className={styles.pageHeader}>
        <div>
          <span className={styles.eyebrow}>BRIEF BRAND · {clientName}</span>
          <h2>Strategi brand</h2>
          <p>Catat hal yang perlu diingat tim saat membuat konten dan materi promosi.</p>
          <p className={styles.requiredNote}>Kolom bertanda * wajib diisi.</p>
        </div>
        <div className={styles.headerActions}>
          <span className={`${styles.saveStatus}${saved ? ` ${styles.isSaved}` : ""}`}>
            {saved && <CheckCircle2 size={14} aria-hidden="true" />}
            {saved ? "Tersimpan" : isDirty ? "Ada perubahan belum disimpan" : "Belum diubah"}
          </span>
        </div>
      </header>

      <ClientBrandStrategyFields form={form} onUpdate={update} />

      {error && <p className={styles.error} role="alert">{error}</p>}
      <footer className={styles.footer}>
        <button className={styles.primaryButton} type="submit" disabled={saving || !isDirty}>
          {saving ? <LoaderCircle size={16} className={styles.spin} aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
          {saving ? "Menyimpan..." : "Simpan brief"}
        </button>
      </footer>
    </form>
  );
}
