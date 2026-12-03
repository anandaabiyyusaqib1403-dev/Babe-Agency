"use client";

import { useMemo, useState } from "react";
import { useLocale } from "@/components/locale-provider";
import {
  filterNotificationHistory,
  formatNotificationHistoryEntry,
  type NotificationHistoryCategoryFilter,
  type NotificationHistoryEntry,
  type NotificationHistoryStatus,
} from "@/lib/notification-history";

type NotificationDateRange = "all" | "today" | "7days" | "30days";
type NotificationSort = "newest" | "oldest";

const typeLabels: Record<string, string> = {
  task_created: "Tugas baru",
  task_assigned: "Penugasan tugas",
  task_updated: "Pembaruan tugas",
  approval_requested: "Persetujuan konten",
  approval_reviewed: "Pembaruan persetujuan",
  invoice_status: "Status invoice",
  collaborator_added: "Kolaborator baru",
  pic_changed: "Penanggung jawab berubah",
  deadline_changed: "Tenggat berubah",
};

const statusOptions: Array<{ value: NotificationHistoryStatus; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "unread", label: "Belum dibaca" },
  { value: "read", label: "Sudah dibaca" },
];

const categoryOptions: Array<{ value: NotificationHistoryCategoryFilter; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "tasks", label: "Tugas" },
  { value: "approvals", label: "Persetujuan" },
  { value: "invoices", label: "Invoice" },
  { value: "planner", label: "Planner" },
  { value: "other", label: "Lainnya" },
];

const dateRangeOptions: Array<{ value: NotificationDateRange; label: string }> = [
  { value: "all", label: "Semua waktu" },
  { value: "today", label: "Hari ini" },
  { value: "7days", label: "7 hari terakhir" },
  { value: "30days", label: "30 hari terakhir" },
];

const sortOptions: Array<{ value: NotificationSort; label: string }> = [
  { value: "newest", label: "Terbaru" },
  { value: "oldest", label: "Terlama" },
];

const dateOptions: Intl.DateTimeFormatOptions = {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
};

function isWithinDateRange(createdAt: string, range: NotificationDateRange, now: number) {
  if (range === "all") return true;

  const timestamp = Date.parse(createdAt);
  if (!Number.isFinite(timestamp)) return false;

  if (range === "today") {
    const jakartaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
    const notificationDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(timestamp);
    return jakartaDate === notificationDate;
  }

  const duration = range === "7days" ? 7 : 30;
  return timestamp >= now - duration * 24 * 60 * 60 * 1000 && timestamp <= now;
}

export function NotificationHistoryList({ history }: { history: NotificationHistoryEntry[] }) {
  const { locale, t } = useLocale();
  const [status, setStatus] = useState<NotificationHistoryStatus>("all");
  const [category, setCategory] = useState<NotificationHistoryCategoryFilter>("all");
  const [dateRange, setDateRange] = useState<NotificationDateRange>("all");
  const [sort, setSort] = useState<NotificationSort>("newest");
  const [query, setQuery] = useState("");
  const unreadCount = history.filter(notification => !notification.isRead).length;
  const readCount = history.length - unreadCount;
  const dateFormatter = new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", dateOptions);

  const visibleHistory = useMemo(() => {
    const now = Date.now();
    const filtered = filterNotificationHistory(history, { status, category, query })
      .filter(notification => isWithinDateRange(notification.createdAt, dateRange, now));

    return filtered.sort((left, right) => {
      const difference = Date.parse(left.createdAt) - Date.parse(right.createdAt);
      return sort === "newest" ? -difference : difference;
    });
  }, [history, status, category, dateRange, sort, query]);

  const hasActiveFilters = status !== "all"
    || category !== "all"
    || dateRange !== "all"
    || Boolean(query.trim());

  function resetFilters() {
    setStatus("all");
    setCategory("all");
    setDateRange("all");
    setSort("newest");
    setQuery("");
  }

  if (!history.length) {
    return (
      <section className="notification-history-empty" role="status">
        <h2>{t("Belum ada notifikasi")}</h2>
        <p>{t("Notifikasi terbaru untuk akun ini akan muncul di sini.")}</p>
      </section>
    );
  }

  return (
    <div className="notification-history-content-area">
      <section className="notification-history-overview" aria-label={t("Ringkasan notifikasi")}>
        <div className="notification-history-overview-copy">
          <span className="notification-history-overview-icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4.5 14.5h11l-1.3-1.8V8.5a4.2 4.2 0 0 0-8.4 0v4.2z" />
              <path d="M8 16.5h4M10 2.5v1" />
            </svg>
          </span>
          <div>
            <p>{t("Ringkasan aktivitas notifikasi akun ini.")}</p>
            <strong>{unreadCount} {t("belum dibaca")}</strong>
          </div>
        </div>
        <div className="notification-history-stats" role="group" aria-label={t("Filter status notifikasi")}>
          {statusOptions.map(option => {
            const count = option.value === "all"
              ? history.length
              : option.value === "unread" ? unreadCount : readCount;

            return (
              <button
                className="notification-history-stat"
                type="button"
                key={option.value}
                aria-pressed={status === option.value}
                onClick={() => setStatus(option.value)}
              >
                <span>{t(option.label)}</span>
                <strong>{count}</strong>
              </button>
            );
          })}
        </div>
      </section>

      <section className="notification-history-controls" aria-label={t("Cari dan filter notifikasi")}>
        <div className="notification-history-search">
          <label htmlFor="notification-search">{t("Cari notifikasi")}</label>
          <span className="notification-history-search-control">
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="m13 13 4 4" />
            </svg>
            <input
              type="search"
              id="notification-search"
              value={query}
              maxLength={120}
              placeholder={t("Cari judul, isi, atau aktivitas notifikasi")}
              onChange={event => setQuery(event.target.value)}
            />
            {query && (
              <button
                type="button"
                className="notification-history-clear-search"
                aria-label={t("Hapus pencarian")}
                onClick={() => setQuery("")}
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d="m4 4 8 8m0-8-8 8" />
                </svg>
              </button>
            )}
          </span>
        </div>

        <div className="notification-history-filter-grid">
          <label className="notification-history-select-field">
            <span>{t("Status")}</span>
            <select value={status} onChange={event => setStatus(event.target.value as NotificationHistoryStatus)}>
              {statusOptions.map(option => <option key={option.value} value={option.value}>{t(option.label === "Semua" ? "Semua status" : option.label)}</option>)}
            </select>
          </label>
          <label className="notification-history-select-field">
            <span>{t("Periode")}</span>
            <select value={dateRange} onChange={event => setDateRange(event.target.value as NotificationDateRange)}>
              {dateRangeOptions.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
            </select>
          </label>
          <label className="notification-history-select-field">
            <span>{t("Urutkan")}</span>
            <select value={sort} onChange={event => setSort(event.target.value as NotificationSort)}>
              {sortOptions.map(option => <option key={option.value} value={option.value}>{t(option.label)}</option>)}
            </select>
          </label>
        </div>

        <div className="notification-history-categories" role="group" aria-label={t("Filter kategori")}>
          <span className="notification-history-category-label">{t("Kategori")}</span>
          {categoryOptions.map(option => (
            <button
              className="notification-history-category"
              type="button"
              key={option.value}
              aria-pressed={category === option.value}
              onClick={() => setCategory(option.value)}
            >
              {t(option.label)}
            </button>
          ))}
        </div>
      </section>

      <div className="notification-history-results">
        <p aria-live="polite" aria-atomic="true">
          <strong>{visibleHistory.length}</strong> {t("dari")} {history.length} {t("notifikasi")}
        </p>
        <div className="notification-history-results-actions">
          {hasActiveFilters && (
            <button type="button" className="notification-history-reset" onClick={resetFilters}>
              {t("Reset filter")}
            </button>
          )}
        </div>
      </div>

      {visibleHistory.length ? (
        <ol className="notification-history-list" aria-label={t("Daftar riwayat notifikasi")}>
          {visibleHistory.map(notification => {
            const displayEntry = formatNotificationHistoryEntry(notification);
            const displayMessage = displayEntry.message.endsWith("Menunggu review")
              ? `${displayEntry.message.slice(0, -"Menunggu review".length)}${t("Menunggu review")}`
              : displayEntry.message;

            return (
              <li key={`${notification.source}:${notification.id}`}>
                <article className="notification-history-item" data-unread={!notification.isRead}>
                  <span className="notification-history-icon" aria-hidden="true">
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4.5 14.5h11l-1.3-1.8V8.5a4.2 4.2 0 0 0-8.4 0v4.2z" />
                      <path d="M8 16.5h4M10 2.5v1" />
                    </svg>
                  </span>
                  <div className="notification-history-content">
                    <div className="notification-history-meta">
                      <span>{t(typeLabels[notification.notificationType] ?? "Aktivitas workspace")}</span>
                      <time dateTime={notification.createdAt}>
                        {dateFormatter.format(new Date(notification.createdAt))}
                      </time>
                    </div>
                    <h2>{t(displayEntry.title)}</h2>
                    <p>{displayMessage}</p>
                    <span className="notification-history-state">
                      {t(notification.isRead ? "Sudah dibaca" : "Belum dibaca")}
                    </span>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      ) : (
        <section className="notification-history-empty" role="status">
          <h2>{t("Tidak ada notifikasi yang cocok")}</h2>
          <p>{t("Coba ubah pencarian atau filter.")}</p>
        </section>
      )}
    </div>
  );
}
