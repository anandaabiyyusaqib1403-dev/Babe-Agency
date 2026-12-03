"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Clock3,
  History,
  Layers3,
  Loader2,
  MoreHorizontal,
  Package,
  Plus,
  Search,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  clientPackageStatusUpdateSchema,
  serviceAssignmentInputSchema,
  type CatalogPackage,
  type ClientPackage,
  type ClientPackageStatusUpdate,
  type ServiceActionResult,
  type ServiceAssignmentInput,
  type ServiceQuota,
} from "@/lib/client-services";
import "./ClientServices.css";

type Props = {
  clientId: string;
  clientName?: string;
  packages: CatalogPackage[];
  assignments: ClientPackage[];
  currency?: string;
  usageError?: boolean;
  catalogError?: boolean;
  onAssignPackage?: (input: ServiceAssignmentInput) => Promise<ServiceActionResult>;
  onUpdatePackage?: (
    assignmentId: string,
    input: ClientPackageStatusUpdate,
  ) => Promise<ServiceActionResult>;
};

type AssignmentForm = {
  packageId: string;
  startDate: string;
  endDate: string;
};

const getToday = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const formatCurrency = (value: number, currency = "IDR") =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);

const formatDate = (value: string) => {
  if (!value) return "-";

  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(`${value.slice(0, 10)}T00:00:00+07:00`));
};

const getRemainingDays = (endDate: string) => {
  if (!endDate) return null;

  const today = getToday();
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const start = Date.parse(`${today}T00:00:00Z`);

  return Math.ceil((end - start) / 86_400_000);
};

const statusLabels: Record<ClientPackage["status"], string> = {
  active: "Berjalan",
  paused: "Dijeda",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};

function StatusBadge({ status }: { status: ClientPackage["status"] }) {
  return (
    <span className={`cs-status cs-status-${status}`}>
      <span className="cs-status-dot" aria-hidden="true" />
      {statusLabels[status]}
    </span>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="cs-metric">
      <span className="cs-metric-icon" aria-hidden="true">
        <Icon size={16} />
      </span>
      <div className="cs-metric-copy">
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{detail}</small>
      </div>
    </div>
  );
}

function QuotaProgress({ quota }: { quota: ServiceQuota }) {
  const percentage =
    quota.used === null || quota.total === 0
      ? 0
      : Math.min(100, Math.max(0, Math.round((quota.used / quota.total) * 100)));

  const exhausted =
    quota.used !== null && quota.total > 0 && quota.used >= quota.total;

  return (
    <div className="cs-quota">
      <div className="cs-quota-heading">
        <span>{quota.name}</span>
        <strong>
          {quota.used === null
            ? `-/${quota.total}`
            : `${quota.used}/${quota.total}`}{" "}
          <small>{quota.unit}</small>
        </strong>
      </div>

      {quota.used === null ? (
        <div
          className="cs-progress-track cs-progress-unavailable"
          role="img"
          aria-label={`Pemakaian ${quota.name} belum tersedia`}
        >
          <span>Data pemakaian belum tersedia</span>
        </div>
      ) : (
        <div
          className="cs-progress-track"
          role="progressbar"
          aria-label={`Penggunaan kuota ${quota.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percentage}
        >
          <div
            className={`cs-progress-fill${exhausted ? " cs-progress-complete" : ""}`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      )}

      <div className="cs-quota-footer">
        <span>
          {quota.used === null
            ? "Menunggu data penggunaan"
            : `${percentage}% terpakai`}
        </span>
        <span>
          {quota.used === null
            ? "-"
            : `${Math.max(0, quota.total - quota.used)} ${quota.unit} tersisa`}
        </span>
      </div>
    </div>
  );
}

function AssignPackageModal({
  packages,
  saving,
  onClose,
  onSubmit,
}: {
  packages: CatalogPackage[];
  saving: boolean;
  onClose: () => void;
  onSubmit: (input: AssignmentForm) => Promise<void>;
}) {
  const [form, setForm] = useState<AssignmentForm>({
    packageId: "",
    startDate: getToday(),
    endDate: "",
  });

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const selectedPackage = packages.find((item) => item.id === form.packageId);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    closeRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!saving) onClose();
        return;
      }

      if (event.key !== "Tab" || !dialog) return;

      const focusable = [
        ...dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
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
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [onClose, saving]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit(form);
  }

  return (
    <div
      className="cs-modal-backdrop"
      onMouseDown={(event) => {
        if (!saving && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="cs-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cs-modal-title"
        tabIndex={-1}
      >
        <header className="cs-modal-header">
          <div>
            <span className="cs-modal-kicker">LAYANAN CLIENT</span>
            <h2 id="cs-modal-title">Tambahkan layanan</h2>
            <p>Pilih paket dan tentukan kapan layanan mulai berjalan.</p>
          </div>

          <button
            ref={closeRef}
            type="button"
            className="cs-icon-button"
            onClick={onClose}
            disabled={saving}
            aria-label="Tutup dialog"
          >
            <X size={18} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="cs-modal-body">
          <div className="cs-form-field">
            <label htmlFor="cs-package">Paket layanan</label>

            <div className="cs-select-wrapper">
              <select
                id="cs-package"
                required
                value={form.packageId}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    packageId: event.target.value,
                  }))
                }
              >
                <option value="">Pilih paket dari katalog</option>
                {packages
                  .filter((item) => item.active)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} - {formatCurrency(item.price)}
                    </option>
                  ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>

          {selectedPackage && (
            <section
              className="cs-selected-package"
              aria-label="Ringkasan paket"
            >
              <div className="cs-selected-heading">
                <span className="cs-selected-icon" aria-hidden="true">
                  <Package size={18} />
                </span>
                <div>
                  <strong>{selectedPackage.name}</strong>
                  <span>{formatCurrency(selectedPackage.price)}</span>
                </div>
              </div>

              {selectedPackage.description && (
                <p>{selectedPackage.description}</p>
              )}

              <div className="cs-selected-quotas">
                <span>Kuota dalam paket</span>
                {selectedPackage.quotas.length ? (
                  <ul>
                    {selectedPackage.quotas.map((quota) => (
                      <li key={quota.id}>
                        {quota.name}:{" "}
                        <strong>
                          {quota.total} {quota.unit}
                        </strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Belum ada kuota yang ditetapkan untuk paket ini.</p>
                )}
              </div>
            </section>
          )}

          <div className="cs-form-grid">
            <div className="cs-form-field">
              <label htmlFor="cs-start-date">Mulai pada</label>
              <input
                id="cs-start-date"
                type="date"
                required
                value={form.startDate}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    startDate: event.target.value,
                  }))
                }
              />
            </div>

            <div className="cs-form-field">
              <label htmlFor="cs-end-date">
                Berakhir pada <span>Opsional</span>
              </label>
              <input
                id="cs-end-date"
                type="date"
                min={form.startDate || undefined}
                value={form.endDate}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    endDate: event.target.value,
                  }))
                }
              />
            </div>
          </div>

          <p className="cs-modal-note">
            Harga dan kuota mengikuti data katalog saat layanan ditetapkan.
            Kuota dapat disesuaikan setelah layanan dibuat.
          </p>

          <footer className="cs-modal-footer">
            <button
              type="button"
              className="cs-secondary-button"
              onClick={onClose}
              disabled={saving}
            >
              Batal
            </button>

            <button
              type="submit"
              className="cs-primary-button"
              disabled={saving || !form.packageId}
            >
              {saving ? (
                <Loader2 size={16} className="cs-spin" />
              ) : (
                <Plus size={16} />
              )}
              {saving ? "Menyimpan..." : "Tetapkan layanan"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

function PackageCard({
  assignment,
  currency,
  busy,
  onChangeStatus,
}: {
  assignment: ClientPackage;
  currency: string;
  busy: boolean;
  onChangeStatus: (status: ClientPackageStatusUpdate) => void;
}) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const remaining = getRemainingDays(assignment.endDate);

  const totalQuota = assignment.quotas.reduce(
    (sum, quota) => sum + quota.total,
    0,
  );

  const knownUsage = assignment.quotas.every(
    (quota) => quota.used !== null,
  );

  const usedQuota = assignment.quotas.reduce(
    (sum, quota) => sum + (quota.used ?? 0),
    0,
  );

  const quotaSummary =
    assignment.quotas.length === 0
      ? "Belum diatur"
      : knownUsage
        ? `${usedQuota}/${totalQuota} unit`
        : `-/${totalQuota} unit`;

  function chooseStatus(status: ClientPackageStatusUpdate) {
    if (menuRef.current) menuRef.current.open = false;
    onChangeStatus(status);
  }

  return (
    <article className="cs-package-card">
      <div className="cs-package-main">
        <div className="cs-package-heading">
          <div className="cs-package-title">
            <span className="cs-package-symbol" aria-hidden="true">
              <Package size={19} />
            </span>
            <div>
              <h4>{assignment.packageName}</h4>
              <p>{assignment.description || "Paket layanan client"}</p>
            </div>
          </div>

          <div className="cs-package-controls">
            <StatusBadge status={assignment.status} />

            {assignment.status === "active" && (
              <details className="cs-menu-container" ref={menuRef}>
                <summary
                  className="cs-icon-button"
                  aria-label={`Aksi untuk ${assignment.packageName}`}
                >
                  <MoreHorizontal size={19} />
                </summary>

                <div className="cs-dropdown">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => chooseStatus("completed")}
                  >
                    <CheckCircle2 size={15} />
                    Tandai selesai
                  </button>
                  <button
                    type="button"
                    className="cs-danger-action"
                    disabled={busy}
                    onClick={() => chooseStatus("cancelled")}
                  >
                    <X size={15} />
                    Batalkan layanan
                  </button>
                </div>
              </details>
            )}
          </div>
        </div>

        <div className="cs-package-facts">
          <div>
            <span>Nilai layanan</span>
            <strong>{formatCurrency(assignment.price, currency)}</strong>
          </div>
          <div>
            <span>Mulai</span>
            <strong>{formatDate(assignment.startDate)}</strong>
          </div>
          <div>
            <span>Masa layanan</span>
            <strong>
              {assignment.endDate
                ? `s.d. ${formatDate(assignment.endDate)}`
                : "Tanpa batas akhir"}
            </strong>
          </div>
        </div>

        {assignment.status === "active" && (
          <p
            className={`cs-duration-notice${
              remaining !== null && remaining < 7 ? " is-near-end" : ""
            }`}
          >
            <Clock3 size={15} aria-hidden="true" />
            {remaining === null
              ? "Layanan berjalan tanpa tanggal berakhir"
              : remaining < 0
                ? `Masa layanan berakhir ${Math.abs(remaining)} hari lalu`
                : remaining === 0
                  ? "Masa layanan berakhir hari ini"
                  : `Tersisa ${remaining} hari`}
          </p>
        )}
      </div>

      <section className="cs-package-quota">
        <div className="cs-package-quota-heading">
          <div>
            <h5>Penggunaan kuota</h5>
            <p>Pemakaian dari total kuota layanan</p>
          </div>
          <strong>{quotaSummary}</strong>
        </div>

        {assignment.quotas.length ? (
          <div className="cs-quota-list">
            {assignment.quotas.map((quota) => (
              <QuotaProgress key={quota.id} quota={quota} />
            ))}
          </div>
        ) : (
          <p className="cs-muted">
            Paket ini tidak memiliki kuota yang perlu dipantau.
          </p>
        )}
      </section>

      <footer className="cs-package-footer">
        <span>Ditambahkan {formatDate(assignment.createdAt)}</span>
        <span>Referensi {assignment.id.slice(0, 8)}</span>
      </footer>

      {busy && (
        <div className="cs-saving-overlay">
          <Loader2 size={17} className="cs-spin" />
          Memperbarui layanan…
        </div>
      )}
    </article>
  );
}

export default function ClientServices({
  clientId,
  clientName = "Client",
  packages,
  assignments,
  currency = "IDR",
  usageError = false,
  catalogError = false,
  onAssignPackage,
  onUpdatePackage,
}: Props) {
  const router = useRouter();

  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingAssignmentId, setSavingAssignmentId] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeTab, setActiveTab] = useState<"active" | "history">("active");
  const [error, setError] = useState("");

  const activeAssignments = useMemo(
    () => assignments.filter((item) => item.status === "active"),
    [assignments],
  );

  const totalValue = activeAssignments.reduce(
    (sum, item) => sum + item.price,
    0,
  );

  const totalQuotas = activeAssignments.reduce(
    (sum, item) =>
      sum +
      item.quotas.reduce(
        (quotaSum, quota) => quotaSum + quota.total,
        0,
      ),
    0,
  );

  const filteredAssignments = useMemo(
    () =>
      assignments.filter((item) => {
        const searchText =
          `${item.packageName} ${item.description}`.toLowerCase();

        const matchesSearch = searchText.includes(
          search.trim().toLowerCase(),
        );

        const matchesStatus =
          statusFilter === "all" || item.status === statusFilter;

        const matchesTab =
          activeTab === "active"
            ? item.status === "active"
            : item.status !== "active";

        return matchesSearch && matchesStatus && matchesTab;
      }),
    [assignments, search, statusFilter, activeTab],
  );

  async function handleAssign(form: AssignmentForm) {
    if (!clientId) {
      setError("Client ID tidak ditemukan.");
      return;
    }

    if (!onAssignPackage) {
      setError("Fitur penyimpanan layanan belum tersedia.");
      return;
    }

    const parsed = serviceAssignmentInputSchema.safeParse(form);

    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ??
          "Periksa kembali paket dan periode layanan.",
      );
      return;
    }

    if (activeAssignments.length) {
      setError(
        "Client masih memiliki layanan aktif. Selesaikan atau batalkan layanan tersebut sebelum menambahkan layanan baru.",
      );
      return;
    }

    setSaving(true);
    setError("");

    try {
      const result = await onAssignPackage(parsed.data);

      if (result.ok === false) {
        setError(result.message);
        return;
      }

      setShowModal(false);
      router.refresh();
    } catch (actionError) {
      console.error("Could not assign client package.", actionError);
      setError("Layanan gagal disimpan. Coba sekali lagi.");
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(
    id: string,
    status: ClientPackageStatusUpdate,
  ) {
    if (!onUpdatePackage) {
      setError("Fitur perubahan status layanan belum tersedia.");
      return;
    }

    const parsed = clientPackageStatusUpdateSchema.safeParse(status);

    if (!parsed.success) {
      setError("Status layanan tidak valid.");
      return;
    }

    setSavingAssignmentId(id);
    setError("");

    try {
      const result = await onUpdatePackage(id, parsed.data);

      if (result.ok === false) {
        setError(result.message);
        return;
      }

      router.refresh();
    } catch (actionError) {
      console.error("Could not update client package status.", actionError);
      setError("Status layanan gagal diperbarui. Coba sekali lagi.");
    } finally {
      setSavingAssignmentId("");
    }
  }

  function handleCancel(id: string) {
    if (
      !window.confirm(
        "Batalkan layanan ini? Riwayat dan transaksi invoice tetap disimpan.",
      )
    ) {
      return;
    }

    void handleStatusChange(id, "cancelled");
  }

  if (!clientId) {
    return (
      <div className="cs-error" role="alert">
        Client ID tidak ditemukan.
      </div>
    );
  }

  const hasActiveCatalogPackage = packages.some((item) => item.active);
  const hasActiveAssignment = activeAssignments.length > 0;
  const canAddPackage = hasActiveCatalogPackage && !hasActiveAssignment;

  function handleOpenAssignModal() {
    setError("");

    if (hasActiveAssignment) {
      setError(
        "Client masih memiliki layanan aktif. Selesaikan atau batalkan layanan berjalan sebelum menambahkan layanan baru.",
      );
      return;
    }

    if (!hasActiveCatalogPackage) {
      setError(
        "Belum ada paket aktif di katalog. Aktifkan paket terlebih dahulu di Daftar Paket.",
      );
      return;
    }

    setShowModal(true);
  }

  return (
    <div className="cs-container">
      <header className="cs-page-heading">
        <div>
          <span className="cs-eyebrow">LAYANAN</span>
          <h2>Layanan client</h2>
          <p>
            Kelola kerja sama dan pantau pemakaian layanan{" "}
            <strong>{clientName}</strong>.
          </p>
        </div>

        <button
          type="button"
          className="cs-primary-button"
          onClick={handleOpenAssignModal}
          disabled={hasActiveAssignment}
        >
          <Plus size={16} />
          Tambah layanan
        </button>
      </header>

      <section className="cs-overview" aria-label="Ringkasan layanan">
        <div className="cs-overview-intro">
          <div>
            <span className="cs-overview-label">RINGKASAN</span>
            <h3>Kondisi layanan</h3>
          </div>

          <span
            className={`cs-overview-state${
              hasActiveAssignment ? " is-active" : ""
            }`}
          >
            <i aria-hidden="true" />
            {hasActiveAssignment
              ? "Ada layanan berjalan"
              : "Tidak ada layanan aktif"}
          </span>
        </div>

        <div className="cs-metrics">
          <Metric
            icon={Package}
            label="Layanan berjalan"
            value={String(activeAssignments.length)}
            detail="Saat ini"
          />
          <Metric
            icon={Layers3}
            label="Total kuota"
            value={totalQuotas.toLocaleString("id-ID")}
            detail="Unit dalam paket aktif"
          />
          <Metric
            icon={Wallet}
            label="Nilai layanan"
            value={formatCurrency(totalValue, currency)}
            detail="Total nilai berjalan"
          />
          <Metric
            icon={History}
            label="Riwayat"
            value={String(assignments.length - activeAssignments.length)}
            detail="Selesai atau dibatalkan"
          />
        </div>
      </section>

      {error && (
        <p className="cs-error" role="alert">
          <AlertCircle size={16} />
          {error}
        </p>
      )}

      {catalogError && (
        <p className="cs-data-notice" role="status">
          Katalog paket belum dapat dimuat. Coba muat ulang halaman.
        </p>
      )}

      {!catalogError && !hasActiveCatalogPackage && (
        <p className="cs-data-notice" id="cs-catalog-package-notice">
          Belum ada paket aktif di katalog. Aktifkan paket di Daftar Paket
          sebelum menetapkannya ke client.
        </p>
      )}

      {usageError && (
        <p className="cs-data-notice" role="status">
          Data pemakaian kuota belum tersedia. Informasi total kuota tetap
          ditampilkan.
        </p>
      )}

      {hasActiveAssignment && (
        <p className="cs-data-notice">
          Satu layanan aktif diperbolehkan untuk setiap client. Selesaikan atau
          batalkan layanan berjalan sebelum menambahkan paket baru.
        </p>
      )}

      <section className="cs-assignment-section">
        <div className="cs-list-heading">
          <div>
            <span className="cs-section-kicker">DAFTAR LAYANAN</span>
            <h3>
              {activeTab === "active"
                ? "Sedang berjalan"
                : "Riwayat layanan"}
            </h3>
            <p>{filteredAssignments.length} layanan ditampilkan</p>
          </div>

          <div className="cs-filters">
            <label className="cs-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label="Cari paket layanan"
                placeholder="Cari nama paket"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>

            <label className="cs-filter-select">
              <span className="cs-visually-hidden">Filter status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="all">Semua status</option>
                {Object.entries(statusLabels)
                  .filter(([status]) =>
                    activeTab === "active"
                      ? status === "active"
                      : status !== "active",
                  )
                  .map(([status, label]) => (
                    <option key={status} value={status}>
                      {label}
                    </option>
                  ))}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
          </div>
        </div>

        <div className="cs-tabs" role="group" aria-label="Jenis layanan">
          <button
            type="button"
            aria-pressed={activeTab === "active"}
            onClick={() => {
              setActiveTab("active");
              setStatusFilter("all");
            }}
          >
            Berjalan <span>{activeAssignments.length}</span>
          </button>

          <button
            type="button"
            aria-pressed={activeTab === "history"}
            onClick={() => {
              setActiveTab("history");
              setStatusFilter("all");
            }}
          >
            Riwayat{" "}
            <span>{assignments.length - activeAssignments.length}</span>
          </button>
        </div>

        {filteredAssignments.length ? (
          <div className="cs-package-list">
            {filteredAssignments.map((assignment) => (
              <PackageCard
                key={assignment.id}
                assignment={assignment}
                currency={currency}
                busy={savingAssignmentId === assignment.id}
                onChangeStatus={(status) => {
                  if (status === "cancelled") {
                    handleCancel(assignment.id);
                  } else {
                    void handleStatusChange(assignment.id, status);
                  }
                }}
              />
            ))}
          </div>
        ) : (
          <div className="cs-empty" role="status">
            <span className="cs-empty-icon" aria-hidden="true">
              <Package size={20} />
            </span>

            <h3>
              {search || statusFilter !== "all"
                ? "Tidak ada hasil"
                : activeTab === "active"
                  ? "Belum ada layanan berjalan"
                  : "Riwayat masih kosong"}
            </h3>

            <p>
              {search || statusFilter !== "all"
                ? "Coba kata pencarian atau filter yang berbeda."
                : activeTab === "active"
                  ? "Tetapkan paket dari katalog untuk mulai mencatat layanan client ini."
                  : "Layanan yang selesai atau dibatalkan akan tercatat di sini."}
            </p>

            {activeTab === "active" && canAddPackage && (
              <button
                type="button"
                className="cs-secondary-button"
                onClick={() => setShowModal(true)}
              >
                <Plus size={15} />
                Tetapkan layanan pertama
              </button>
            )}
          </div>
        )}
      </section>

      {showModal && (
        <AssignPackageModal
          packages={packages.filter((item) => item.active)}
          saving={saving}
          onClose={() => {
            if (!saving) setShowModal(false);
          }}
          onSubmit={handleAssign}
        />
      )}
    </div>
  );
}