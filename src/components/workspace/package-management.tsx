"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  archiveWorkspacePackage,
  restoreWorkspacePackage,
  saveWorkspacePackage,
} from "@/app/actions/workspace-actions";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { Button, Input, Textarea } from "@/components/ui";

type Quota = {
  content_type: string;
  quota: number;
};

type EditableQuota = {
  content_type: string;
  quota: string;
};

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
};

export function PackageManagement({
  packages,
}: PackageManagementProps) {
  const [editorPackage, setEditorPackage] =
    useState<WorkspacePackage | null | undefined>(undefined);

  const activePackages = packages.filter(
    (item) => item.status === "active",
  );

  const archivedPackages = packages.filter(
    (item) => item.status === "archived",
  );

  const closeEditor = () => setEditorPackage(undefined);

  return (
    <div className="packages-layout">
      <section className="workspace-panel packages-toolbar">
        <div>
          <h2>Daftar paket</h2>
          <p>
            Kelola katalog layanan, harga, dan kuota konten BABE AGENCY.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          onClick={() => setEditorPackage(null)}
        >
          + Tambah paket
        </Button>
      </section>

      <PackageList
        title="Paket aktif"
        packages={activePackages}
        emptyMessage="Belum ada paket aktif."
        onEdit={(item) => setEditorPackage(item)}
      />

      <PackageList
        title="Paket diarsipkan"
        packages={archivedPackages}
        emptyMessage="Belum ada paket yang diarsipkan."
        archived
      />

      {editorPackage !== undefined && (
        <PackageModal
          pkg={editorPackage}
          onClose={closeEditor}
        />
      )}
    </div>
  );
}

function PackageList({
  title,
  packages,
  emptyMessage,
  archived = false,
  onEdit,
}: {
  title: string;
  packages: WorkspacePackage[];
  emptyMessage: string;
  archived?: boolean;
  onEdit?: (pkg: WorkspacePackage) => void;
}) {
  return (
    <section className="workspace-panel packages-list-panel">
      <div className="workspace-panel-header">
        <div>
          <h2>{title}</h2>
          <p>{packages.length} paket</p>
        </div>
      </div>

      {packages.length === 0 ? (
        <div className="workspace-empty">
          <h3>{emptyMessage}</h3>
        </div>
      ) : (
        <ul className="packages-list">
          {packages.map((item) => (
            <li key={item.id}>
              <article className="packages-card">
                <header className="packages-card-header">
                  <div>
                    <h3>{item.package_name}</h3>
                    <p>
                      {item.description || "Belum ada deskripsi."}
                    </p>
                  </div>

                  <strong>
                    {formatRupiah(item.base_price)}
                  </strong>
                </header>

                <div className="packages-quotas">
                  <h4>Kuota konten</h4>

                  {item.quotas.length > 0 ? (
                    <ul>
                      {item.quotas.map((quota) => (
                        <li key={quota.content_type}>
                          <span>{quota.content_type}</span>
                          <strong>{quota.quota}</strong>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>Tidak ada kuota konten.</p>
                  )}
                </div>

                <div className="packages-card-actions">
                  {archived ? (
                    <form action={restoreWorkspacePackage}>
                      <input
                        type="hidden"
                        name="package_id"
                        value={item.id}
                      />

                      <ConfirmSubmitButton
                        className="ui-button ui-button-secondary"
                        prompt={`Pulihkan paket ${item.package_name}?`}
                      >
                        Pulihkan
                      </ConfirmSubmitButton>
                    </form>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => onEdit?.(item)}
                      >
                        Ubah
                      </Button>

                      <form action={archiveWorkspacePackage}>
                        <input
                          type="hidden"
                          name="package_id"
                          value={item.id}
                        />

                        <ConfirmSubmitButton
                          className="ui-button ui-button-quiet"
                          prompt={`Arsipkan paket ${item.package_name}? Paket yang telah digunakan client tetap tersimpan pada snapshot layanan.`}
                        >
                          Arsipkan
                        </ConfirmSubmitButton>
                      </form>
                    </>
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PackageModal({
  pkg,
  onClose,
}: {
  pkg: WorkspacePackage | null;
  onClose: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.body.classList.add("packages-modal-open");

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.classList.remove("packages-modal-open");
    };
  }, [onClose]);

  return (
    <div
      className="packages-modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <section
        className="packages-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="packages-modal-title"
      >
        <header className="packages-modal-header">
          <div>
            <span className="packages-modal-eyebrow">
              PACKAGE MANAGEMENT
            </span>

            <h2 id="packages-modal-title">
              {pkg ? "Edit Paket" : "Tambah Paket"}
            </h2>

            <p>
              {pkg
                ? "Perbarui informasi dan kuota paket layanan."
                : "Buat paket layanan baru untuk katalog BABE AGENCY."}
            </p>
          </div>

          <button
            type="button"
            className="packages-modal-close"
            onClick={onClose}
            aria-label="Tutup modal"
          >
            ×
          </button>
        </header>

        <div className="packages-modal-content">
          <PackageEditor
            key={pkg?.id ?? "new-package"}
            pkg={pkg ?? undefined}
            onCancel={onClose}
          />
        </div>
      </section>
    </div>
  );
}

function PackageEditor({
  pkg,
  onCancel,
}: {
  pkg?: WorkspacePackage;
  onCancel: () => void;
}) {
  const [quotas, setQuotas] = useState<EditableQuota[]>(
    (pkg?.quotas ?? []).map((quota) => ({
      content_type: quota.content_type,
      quota: String(quota.quota),
    })),
  );

  const packageKey = pkg?.id ?? "new";

  const serializedQuotas = JSON.stringify(
    quotas.map((quota) => ({
      content_type: quota.content_type.trim(),
      quota: Number(quota.quota),
    })),
  );

  const updateQuota = (
    index: number,
    field: keyof EditableQuota,
    value: string,
  ) => {
    setQuotas((current) =>
      current.map((entry, entryIndex) =>
        entryIndex === index
          ? { ...entry, [field]: value }
          : entry,
      ),
    );
  };

  return (
    <form
      action={saveWorkspacePackage}
      className="workspace-form packages-form"
    >
      <input
        type="hidden"
        name="package_id"
        value={pkg?.id ?? ""}
      />

      <input
        type="hidden"
        name="quotas"
        value={serializedQuotas}
      />

      <section className="packages-form-section">
        <div className="packages-section-heading">
          <span className="packages-section-number">01</span>
          <div>
            <h3>Informasi paket</h3>
            <p>Informasi dasar layanan dan harga paket.</p>
          </div>
        </div>

        <div className="packages-form-grid">
          <label
            className="field-wide"
            htmlFor={`package-name-${packageKey}`}
          >
            Nama paket
            <Input
              id={`package-name-${packageKey}`}
              name="package_name"
              defaultValue={pkg?.package_name ?? ""}
              placeholder="Contoh: Starter Package"
              maxLength={120}
              required
            />
          </label>

          <label
            className="field-wide"
            htmlFor={`package-price-${packageKey}`}
          >
            Harga dasar (Rp)
            <Input
              id={`package-price-${packageKey}`}
              type="number"
              name="base_price"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="1500000"
              defaultValue={pkg?.base_price ?? ""}
              required
            />
            <span className="packages-field-hint">
              Masukkan harga dalam Rupiah tanpa tanda titik.
            </span>
          </label>

          <label
            className="field-wide"
            htmlFor={`package-description-${packageKey}`}
          >
            Deskripsi
            <Textarea
              id={`package-description-${packageKey}`}
              name="description"
              rows={3}
              maxLength={2000}
              placeholder="Jelaskan layanan yang termasuk dalam paket ini..."
              defaultValue={pkg?.description ?? ""}
            />
          </label>
        </div>
      </section>

      <section className="packages-form-section">
        <div className="packages-section-heading">
          <span className="packages-section-number">02</span>
          <div>
            <h3>Kuota konten</h3>
            <p>
              Tentukan jenis konten dan jumlah kuota yang diberikan.
            </p>
          </div>
        </div>

        <fieldset className="packages-quota-editor">
          <legend className="packages-visually-hidden">
            Pengaturan kuota konten
          </legend>

          {quotas.length > 0 ? (
            <div className="packages-quota-table">
              <div className="packages-quota-table-header">
                <span>Jenis konten</span>
                <span>Jumlah kuota</span>
                <span>Aksi</span>
              </div>

              <ul className="packages-quota-rows">
                {quotas.map((quota, index) => (
                  <li key={`${packageKey}-${index}`}>
                    <label
                      htmlFor={`package-type-${packageKey}-${index}`}
                    >
                      <span className="packages-mobile-label">
                        Jenis konten
                      </span>

                      <Input
                        id={`package-type-${packageKey}-${index}`}
                        value={quota.content_type}
                        placeholder="Contoh: Instagram Feed"
                        maxLength={80}
                        required
                        onChange={(event) =>
                          updateQuota(
                            index,
                            "content_type",
                            event.target.value,
                          )
                        }
                      />
                    </label>

                    <label
                      htmlFor={`package-quota-${packageKey}-${index}`}
                    >
                      <span className="packages-mobile-label">
                        Jumlah
                      </span>

                      <Input
                        id={`package-quota-${packageKey}-${index}`}
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={quota.quota}
                        required
                        onChange={(event) =>
                          updateQuota(
                            index,
                            "quota",
                            event.target.value,
                          )
                        }
                      />
                    </label>

                    <Button
                      type="button"
                      variant="quiet"
                      className="packages-remove-quota"
                      aria-label={`Hapus kuota ${quota.content_type || index + 1}`}
                      onClick={() =>
                        setQuotas((current) =>
                          current.filter(
                            (_, entryIndex) => entryIndex !== index,
                          ),
                        )
                      }
                    >
                      Hapus
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="packages-quota-empty">
              <strong>Belum ada kuota konten</strong>
              <p>
                Tambahkan jenis konten untuk menentukan batas layanan paket.
              </p>
            </div>
          )}

          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              setQuotas((current) => [
                ...current,
                { content_type: "", quota: "0" },
              ])
            }
          >
            + Tambah jenis konten
          </Button>
        </fieldset>
      </section>

      <div className="packages-modal-footer">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
        >
          Batal
        </Button>

        <PackageSubmitButton
          label={pkg ? "Simpan perubahan" : "Simpan paket"}
        />
      </div>
    </form>
  );
}

function PackageSubmitButton({
  label,
}: {
  label: string;
}) {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      variant="primary"
      loading={pending}
      disabled={pending}
    >
      {pending ? "Menyimpan..." : label}
    </Button>
  );
}

function formatRupiah(value: number | string) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(value));
}
