"use client";

import {
  ArrowUpRight,
  Plus,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import type { ClientBrandStrategyReference } from "@/lib/client-brand-strategy";
import styles from "./ClientBrandStrategy.module.css";

export function Field({
  label,
  value,
  onChange,
  placeholder,
  rows = 4,
  required = false,
  full = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  required?: boolean;
  full?: boolean;
}) {
  return (
    <label className={`${styles.field}${full ? ` ${styles.full}` : ""}`}>
      <span>{label}{required && <span className={styles.required}> *</span>}</span>
      <textarea
        rows={rows}
        value={value}
        required={required}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder ?? `Masukkan ${label.toLowerCase()}...`}
      />
    </label>
  );
}

export function ReferenceManager({
  title,
  description,
  items,
  onChange,
  type,
}: {
  title: string;
  description: string;
  items: ClientBrandStrategyReference[];
  onChange: (items: ClientBrandStrategyReference[]) => void;
  type: "competitor" | "visual";
}) {
  function addItem() {
    onChange([...items, { id: crypto.randomUUID(), name: "", url: "", notes: "" }]);
  }

  function updateItem(id: string, field: keyof ClientBrandStrategyReference, value: string) {
    onChange(items.map(item => item.id === id ? { ...item, [field]: value } : item));
  }

  return (
    <section className={styles.referenceGroup}>
      <header className={styles.referenceHeading}>
        <div><h4>{title}</h4><p>{description}</p></div>
        <button type="button" className={styles.secondaryButton} onClick={addItem}>
          <Plus size={15} aria-hidden="true" /> Tambah
        </button>
      </header>
      {items.length === 0 ? (
        <div className={styles.emptyReference}>
          <strong>Belum ada referensi</strong>
          <span>Tambahkan {type === "competitor" ? "kompetitor brand" : "referensi visual"} lewat tombol di atas.</span>
        </div>
      ) : (
        <div className={styles.referenceList}>
          {items.map((item, index) => {
            let safeUrl = "";
            try {
              const parsed = new URL(item.url);
              if (parsed.protocol === "http:" || parsed.protocol === "https:") safeUrl = parsed.href;
            } catch {
              safeUrl = "";
            }
            return (
              <article className={styles.referenceCard} key={item.id}>
                <header className={styles.referenceCardHeading}>
                  <span>{String(index + 1).padStart(2, "0")}</span>
                  <strong>{type === "competitor" ? "Kompetitor" : "Referensi visual"} {index + 1}</strong>
                  <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => onChange(items.filter(reference => reference.id !== item.id))}
                    aria-label={`Hapus ${type === "competitor" ? "kompetitor" : "referensi visual"} ${index + 1}`}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </header>
                <div className={styles.grid}>
                  <label className={styles.field}>
                    <span>{type === "competitor" ? "Nama kompetitor" : "Nama referensi"}</span>
                    <input
                      value={item.name}
                      maxLength={200}
                      onChange={event => updateItem(item.id, "name", event.target.value)}
                      placeholder={type === "competitor" ? "Contoh: Brand A" : "Contoh: Visual campaign"}
                    />
                  </label>
                  <div className={styles.field}>
                    <label htmlFor={`strategy-reference-url-${item.id}`}>URL / Website</label>
                    <span className={styles.urlInput}>
                      <input
                        id={`strategy-reference-url-${item.id}`}
                        type="url"
                        value={item.url}
                        maxLength={2048}
                        onChange={event => updateItem(item.id, "url", event.target.value)}
                        placeholder="https://..."
                      />
                      {safeUrl && (
                        <a href={safeUrl} target="_blank" rel="noopener noreferrer" aria-label="Buka referensi">
                          <ArrowUpRight size={15} aria-hidden="true" />
                        </a>
                      )}
                    </span>
                  </div>
                  <label className={`${styles.field} ${styles.full}`}>
                    <span>Catatan analisis</span>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={item.notes}
                      onChange={event => updateItem(item.id, "notes", event.target.value)}
                      placeholder="Apa yang menarik dari referensi ini?"
                    />
                  </label>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <header className={styles.sectionHeader}>
        <div className={styles.sectionTitle}><h3>{title}</h3></div>
        <p>{description}</p>
      </header>
      {children}
    </section>
  );
}
