"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import {
  archiveWorkspacePackage,
  restoreWorkspacePackage,
  saveWorkspacePackage,
} from "@/app/actions/workspace-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Button, Input, Textarea } from "@/components/ui";
import styles from "./package-modal-redesign.module.css";

type Quota = { content_type: string; quota: number };
type EditableQuota = { content_type: string; quota: string };

export type WorkspacePackage = {
  id: string;
  package_name: string;
  description: string;
  base_price: number | string;
  status: string;
  quotas: Quota[];
};

type PackageManagementProps = {
  packages: WorkspacePackage[];
  returnTo?: string;
};

type PackageFilter = "all" | "active" | "archived";

export function PackageManagement({
  packages,
  returnTo = "/packages",
}: PackageManagementProps) {
  const [editorPackage, setEditorPackage] = useState<WorkspacePackage | null | undefined>(undefined);
  const [filter, setFilter] = useState<PackageFilter>("all");
  const activePackages = packages.filter((item) => item.status === "active");
  const archivedPackages = packages.filter((item) => item.status === "archived");
  const closeEditor = useCallback(() => setEditorPackage(undefined), []);

  const visiblePackages = useMemo(() => {
    if (filter === "active") return activePackages;
    if (filter === "archived") return archivedPackages;
    return packages;
  }, [filter, activePackages, archivedPackages, packages]);

  return (
    <div className={styles.catalog}>
      <section className={styles.hero}>
        <div className={styles.heroCopy}>
          <span className={styles.eyebrow}>PAKET LAYANAN</span>
          <h2>Daftar Paket</h2>
          <p>Atur nama paket, harga, dan kuota layanan yang ditawarkan.</p>
        </div>
        <button
          type="button"
          className={styles.addPackageButton}
          onClick={() => setEditorPackage(null)}
          aria-haspopup="dialog"
        >
          <span aria-hidden="true">+</span>
          Buat Paket
        </button>
      </section>

      <section className={styles.summary} aria-label="Ringkasan katalog paket">
        <div className={styles.summaryItem}>
          <strong>{packages.length}</strong>
          <span>Total paket</span>
        </div>
        <div className={styles.summaryItem}>
          <strong>{activePackages.length}</strong>
          <span>Tersedia</span>
        </div>
        <div className={styles.summaryItem}>
          <strong>{archivedPackages.length}</strong>
          <span>Diarsipkan</span>
        </div>
      </section>

      <section className={styles.catalogPanel}>
        <div className={styles.panelHeading}>
          <div>
            <h3>Paket layanan</h3>
            <p>Bandingkan harga, rincian kuota, dan status setiap paket.</p>
          </div>
          <div className={styles.filterTabs} role="group" aria-label="Filter paket">
            {([
              ["all", "Semua", packages.length],
              ["active", "Tersedia", activePackages.length],
              ["archived", "Diarsipkan", archivedPackages.length],
            ] as const).map(([key, label, count]) => (
              <button
                type="button"
                key={key}
                aria-pressed={filter === key}
                className={filter === key ? styles.filterActive : styles.filterButton}
                onClick={() => setFilter(key)}
              >
                {label}<span>{count}</span>
              </button>
            ))}
          </div>
        </div>

        {visiblePackages.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon} aria-hidden="true">▦</span>
            <h4>{filter === "archived" ? "Belum ada paket yang diarsipkan" : filter === "active" ? "Belum ada paket tersedia" : "Belum ada paket"}</h4>
            <p>
              {filter === "all"
                ? "Buat paket pertama agar dapat dipilih saat mengatur layanan client."
                : filter === "active"
                  ? "Buat paket baru untuk ditampilkan sebagai paket tersedia."
                  : "Paket yang diarsipkan akan muncul di bagian ini."}
            </p>
            {filter !== "archived" && (
              <button type="button" className={styles.emptyAction} onClick={() => setEditorPackage(null)}>
                + Buat Paket
              </button>
            )}
          </div>
        ) : (
          <div className={styles.packageList}>
            {visiblePackages.map((item) => (
              <PackageCard
                key={item.id}
                item={item}
                archived={item.status === "archived"}
                returnTo={returnTo}
                onEdit={() => setEditorPackage(item)}
              />
            ))}
          </div>
        )}
      </section>

      {editorPackage !== undefined && (
        <PackageModal pkg={editorPackage} onClose={closeEditor} returnTo={returnTo} />
      )}
    </div>
  );
}

function PackageCard({
  item,
  archived,
  returnTo,
  onEdit,
}: {
  item: WorkspacePackage;
  archived: boolean;
  returnTo: string;
  onEdit: () => void;
}) {
  return (
    <article className={styles.packageRow}>
      <div className={styles.packageIdentity}>
        <span className={archived ? styles.statusArchived : styles.statusActive}>
          <span aria-hidden="true" />{archived ? "Diarsipkan" : "Tersedia"}
        </span>
        <h4>{item.package_name}</h4>
        <p>{item.description || "Belum ada deskripsi paket."}</p>
      </div>
      <div className={styles.packagePrice}>
        <span>Harga paket</span>
        <strong>{formatRupiah(item.base_price)}</strong>
      </div>
      <div className={styles.packageQuotas}>
        <div className={styles.quotaHeading}>Rincian kuota <span>{item.quotas.length} jenis</span></div>
        {item.quotas.length ? (
          <ul>
            {item.quotas.map((quota) => (
              <li key={quota.content_type}>
                <span>{quota.content_type}</span><strong>{quota.quota}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.noQuota}>Kuota belum diatur.</p>
        )}
      </div>
      <footer className={styles.cardActions}>
        {archived ? (
          <form action={restoreWorkspacePackage}>
            <input type="hidden" name="package_id" value={item.id} />
            <input type="hidden" name="return_to" value={returnTo} />
            <ConfirmSubmitButton
              className={`ui-button ${styles.restoreButton}`}
              prompt={`Pulihkan ${item.package_name}?`}
            >
              Pulihkan
            </ConfirmSubmitButton>
          </form>
        ) : (
          <>
            <Button type="button" variant="secondary" onClick={onEdit}>Ubah</Button>
            <form action={archiveWorkspacePackage}>
              <input type="hidden" name="package_id" value={item.id} />
              <input type="hidden" name="return_to" value={returnTo} />
              <ConfirmSubmitButton
                className={`ui-button ${styles.archiveButton}`}
                prompt={`Arsipkan paket ${item.package_name}? Paket yang telah digunakan client tetap tersimpan pada snapshot layanan.`}
              >
                Arsipkan
              </ConfirmSubmitButton>
            </form>
          </>
        )}
      </footer>
    </article>
  );
}

function PackageModal({
  pkg,
  onClose,
  returnTo,
}: {
  pkg: WorkspacePackage | null;
  onClose: () => void;
  returnTo: string;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab" || !dialogRef.current) return;

      const focusable = [
        ...dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.addEventListener("keydown", handleKeyDown);
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={styles.modal}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="packages-modal-title"
        tabIndex={-1}
      >
        <header className={styles.modalHeader}>
          <div>
            <span className={styles.eyebrow}>BABE AGENCY · PAKET LAYANAN</span>
            <h2 id="packages-modal-title">{pkg ? "Ubah Paket" : "Buat Paket"}</h2>
            <p>{pkg ? "Perbarui informasi dan kuota paket." : "Isi informasi paket dan kuota yang termasuk di dalamnya."}</p>
          </div>
          <button ref={closeRef} type="button" className={styles.closeButton} onClick={onClose} aria-label="Tutup modal">×</button>
        </header>
        <PackageEditor key={pkg?.id ?? "new-package"} pkg={pkg ?? undefined} onCancel={onClose} returnTo={returnTo} />
      </section>
    </div>,
    document.body,
  );
}

function PackageEditor({
  pkg,
  onCancel,
  returnTo,
}: {
  pkg?: WorkspacePackage;
  onCancel: () => void;
  returnTo: string;
}) {
  const [quotas, setQuotas] = useState<EditableQuota[]>(
    (pkg?.quotas ?? []).map((quota) => ({
      content_type: quota.content_type,
      quota: formatThousands(String(quota.quota)),
    })),
  );
  const [priceInput, setPriceInput] = useState(
    pkg?.base_price == null ? "" : formatThousands(String(pkg.base_price)),
  );
  const packageKey = pkg?.id ?? "new";
  const normalizedPrice = priceInput.replace(/\D/g, "");
  const serializedQuotas = JSON.stringify(quotas.map((quota) => ({
    content_type: quota.content_type.trim(),
    quota: Number(quota.quota.replace(/\D/g, "")),
  })));

  const updateQuota = (index: number, field: keyof EditableQuota, value: string) => {
    setQuotas((current) => current.map((entry, entryIndex) =>
      entryIndex === index ? { ...entry, [field]: value } : entry,
    ));
  };

  return (
    <form action={saveWorkspacePackage} className={styles.form}>
      <input type="hidden" name="package_id" value={pkg?.id ?? ""} />
      <input type="hidden" name="base_price" value={normalizedPrice} />
      <input type="hidden" name="quotas" value={serializedQuotas} />
      <input type="hidden" name="return_to" value={returnTo} />

      <div className={styles.editorGrid}>
        <div className={styles.editorColumn}>
          <section className={styles.editorSection}>
            <div className={styles.sectionHeading}>
              <span>01</span>
              <div>
                <h3>Informasi dasar</h3>
                <p>Tentukan nama yang memudahkan tim mengenali paket.</p>
              </div>
            </div>
            <div className={styles.fields}>
              <label htmlFor={`package-name-${packageKey}`}>
                <span>Nama Paket <i>*</i></span>
                <Input
                  id={`package-name-${packageKey}`}
                  name="package_name"
                  defaultValue={pkg?.package_name ?? ""}
                  placeholder="Contoh: Social Media Starter"
                  maxLength={120}
                  required
                />
              </label>
            </div>
          </section>

          <section className={styles.editorSection}>
            <div className={styles.sectionHeading}>
              <span>02</span>
              <div>
                <h3>Harga</h3>
                <p>Nominal yang ditawarkan kepada client.</p>
              </div>
            </div>
            <div className={styles.fields}>
              <label htmlFor={`package-price-${packageKey}`}>
                <span>Harga (Rp) <i>*</i></span>
                <Input
                  id={`package-price-${packageKey}`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="1.500.000"
                  value={priceInput}
                  onChange={(event) => setPriceInput(formatThousands(event.target.value))}
                  required
                />
                <small>Masukkan nominal harga dalam Rupiah.</small>
              </label>
            </div>
          </section>

          <section className={styles.editorSection}>
            <div className={styles.sectionHeading}>
              <span>03</span>
              <div>
                <h3>Deskripsi</h3>
                <p>Jelaskan cakupan paket secara singkat.</p>
              </div>
            </div>
            <div className={styles.fields}>
              <label htmlFor={`package-description-${packageKey}`}>
                <span>Deskripsi Paket</span>
                <Textarea
                  id={`package-description-${packageKey}`}
                  name="description"
                  rows={5}
                  maxLength={2000}
                  placeholder="Tuliskan layanan yang termasuk dalam paket ini..."
                  defaultValue={pkg?.description ?? ""}
                />
                <small>Gunakan ringkasan yang jelas agar mudah dibandingkan di katalog.</small>
              </label>
            </div>
          </section>
        </div>

        <section className={styles.editorSection}>
          <div className={styles.sectionHeading}>
            <span>04</span><div><h3>Rincian kuota</h3><p>Tentukan jenis layanan dan jumlah yang termasuk.</p></div>
          </div>
          <div className={styles.quotaArea}>
            {quotas.length ? (
              <div className={styles.quotaItems}>
                {quotas.map((quota, index) => (
                  <div className={styles.quotaItem} key={`${packageKey}-${index}`}>
                    <label htmlFor={`package-type-${packageKey}-${index}`}>
                      <span>Jenis Layanan</span>
                      <Input id={`package-type-${packageKey}-${index}`} value={quota.content_type} placeholder="Contoh: Instagram Feed" maxLength={80} required onChange={(event) => updateQuota(index, "content_type", event.target.value)} />
                    </label>
                    <div className={styles.quotaBottom}>
                      <label htmlFor={`package-quota-${packageKey}-${index}`}>
                        <span>Jumlah</span>
                        <Input
                        id={`package-quota-${packageKey}-${index}`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={quota.quota}
                        required
                        onChange={(event) => updateQuota(index, "quota", formatThousands(event.target.value))}
                      />
                      </label>
                      <Button type="button" variant="quiet" className={styles.removeQuota} aria-label={`Hapus kuota ${quota.content_type || index + 1}`} onClick={() => setQuotas((current) => current.filter((_, entryIndex) => entryIndex !== index))}>Hapus</Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyQuota}>
                <span aria-hidden="true">+</span>
                <strong>Belum ada rincian kuota</strong>
                <p>Tambahkan jenis layanan dan jumlah yang termasuk dalam paket.</p>
              </div>
            )}
            <Button type="button" variant="secondary" className={styles.addQuota} onClick={() => setQuotas((current) => [...current, { content_type: "", quota: "0" }])}>
              + Tambah Jenis Layanan
            </Button>
          </div>
        </section>
      </div>

      <footer className={styles.modalFooter}>
        <Button type="button" variant="secondary" onClick={onCancel}>Batal</Button>
        <PackageSubmitButton label={pkg ? "Simpan Perubahan" : "Simpan Paket"} />
      </footer>
    </form>
  );
}

function PackageSubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" loading={pending} disabled={pending}>
      {pending ? "Menyimpan..." : label}
    </Button>
  );
}

function formatThousands(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatRupiah(value: number | string) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value));
}