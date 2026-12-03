"use client";

import { useMemo, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  MoreHorizontal,
} from "lucide-react";
import type { WeeklyTask } from "@/lib/weekly-work-overview";
import "./weekly-tasks.css";

type Props = {
  tasks: WeeklyTask[];
  totalTasks: number;
  today: string;
  hasFilters: boolean;
  onClearFilters: () => void;
  onOpenTask: (id: string) => void;
  onStatusChange: (
    id: string,
    status: WeeklyTask["status"],
  ) => void | Promise<void>;
};

const STATUS_OPTIONS: {
  value: WeeklyTask["status"];
  label: string;
  color: string;
}[] = [
  { value: "todo", label: "Belum dimulai", color: "#A6B2A9" },
  { value: "in_progress", label: "Dikerjakan", color: "#588469" },
  { value: "review", label: "Menunggu review", color: "#C49A53" },
  { value: "revision", label: "Perlu revisi", color: "#A98BB2" },
  { value: "completed", label: "Selesai", color: "#174F3B" },
  { value: "cancelled", label: "Dibatalkan", color: "#89958B" },
];

const PRIORITIES = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
} as const;

function getDateKey(value?: string) {
  const key = value?.slice(0, 10);
  if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;

  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return key;
}

function dateLabel(value?: string) {
  const key = getDateKey(value);
  if (!key) return value ? "Tanggal tidak valid" : "Tanpa deadline";

  const [year, month, day] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
  }).format(new Date(year, month - 1, day, 12));
}

export default function WeeklyTasks({
  tasks,
  totalTasks,
  today,
  hasFilters,
  onClearFilters,
  onOpenTask,
  onStatusChange,
}: Props) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [updating, setUpdating] = useState<string | null>(null);
  const [error, setError] = useState("");

  const grouped = useMemo(() => {
    const groups = new Map<string, { order: number; items: WeeklyTask[] }>();

    for (const task of tasks) {
      const label = task.weekLabel || "Tanpa minggu";
      const order = task.weekOrder ?? 999;
      const group = groups.get(label);

      if (group) {
        group.order = Math.min(group.order, order);
        group.items.push(task);
      } else {
        groups.set(label, { order, items: [task] });
      }
    }

    return Array.from(groups.entries())
      .sort((left, right) => left[1].order - right[1].order)
      .map(([label, group]) => [label, group.items] as const);
  }, [tasks]);

  const completedCount = tasks.filter((task) => task.status === "completed").length;

  function toggleWeek(label: string) {
    setCollapsed((previous) =>
      previous.includes(label)
        ? previous.filter((item) => item !== label)
        : [...previous, label],
    );
  }

  async function handleStatusChange(id: string, value: string) {
    const nextStatus = STATUS_OPTIONS.find((option) => option.value === value)?.value;
    if (!nextStatus || updating) return;

    setUpdating(id);
    setError("");
    try {
      await onStatusChange(id, nextStatus);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Status task gagal diperbarui. Coba lagi.",
      );
    } finally {
      setUpdating(null);
    }
  }

  return (
    <section className="wt-workspace" aria-label="Daftar task mingguan">
      <div className="wt-result">
        <div>
          <strong>{tasks.length} task</strong>
          <span> dari {totalTasks} total task</span>
        </div>
        <span>{completedCount} selesai</span>
      </div>

      {error && <p className="wt-error" role="alert">{error}</p>}

      {grouped.length ? (
        <div className="wt-groups">
          {grouped.map(([label, items]) => {
            const completed = items.filter((task) => task.status === "completed").length;
            const percentage = Math.round((completed / items.length) * 100);
            const isCollapsed = collapsed.includes(label);

            return (
              <article className="wt-group" key={label}>
                <button
                  type="button"
                  className="wt-group-heading"
                  onClick={() => toggleWeek(label)}
                  aria-expanded={!isCollapsed}
                >
                  <span className="wt-group-title">
                    {isCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                    <span>
                      <strong>{label}</strong>
                      <small>{items.length} task · {completed} selesai</small>
                    </span>
                  </span>
                  <span className="wt-group-progress">
                    <span className="wt-group-track" aria-hidden="true">
                      <span style={{ width: `${percentage}%` }} />
                    </span>
                    <span>{percentage}%</span>
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="wt-task-list">
                    {items.map((task) => {
                      const status = STATUS_OPTIONS.find((option) => option.value === task.status);
                      const dueKey = getDateKey(task.dueDate);
                      const isOverdue = Boolean(
                        dueKey &&
                        dueKey < today &&
                        task.status !== "completed" &&
                        task.status !== "cancelled",
                      );

                      return (
                        <article className="wt-task-row" key={task.id}>
                          <button
                            type="button"
                            className="wt-task-main"
                            onClick={() => onOpenTask(task.id)}
                          >
                            <span className="wt-task-indicator" aria-hidden="true">
                              {task.status === "completed"
                                ? <CheckCircle2 size={19} />
                                : <Clock3 size={19} />}
                            </span>
                            <span className="wt-task-info">
                              <strong>{task.title}</strong>
                              <small>{task.clientName || "Internal task"}</small>
                            </span>
                          </button>

                          <div className="wt-task-assignee">
                            <span className="wt-avatar" aria-hidden="true">
                              {(task.assigneeName || "NA").slice(0, 2).toUpperCase()}
                            </span>
                            <span>{task.assigneeName || "PIC belum ditentukan"}</span>
                          </div>

                          <div className="wt-task-date">
                            <CalendarDays size={14} aria-hidden="true" />
                            <span>{dateLabel(task.dueDate)}</span>
                            {isOverdue && <span className="wt-overdue">Terlambat</span>}
                          </div>

                          <div className="wt-task-actions">
                            {task.priority && (
                              <span className={`wt-priority wt-priority-${task.priority}`}>
                                {PRIORITIES[task.priority]}
                              </span>
                            )}
                            {status && (
                              <span
                                className="wt-status-indicator"
                                style={{
                                  color: status.color,
                                  backgroundColor: `${status.color}18`,
                                }}
                              >
                                {status.label}
                              </span>
                            )}
                            <select
                              value={task.status}
                              disabled={updating !== null}
                              onChange={(event) => void handleStatusChange(task.id, event.target.value)}
                              aria-label={`Ubah status ${task.title}`}
                            >
                              {STATUS_OPTIONS.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="wt-more"
                              onClick={() => onOpenTask(task.id)}
                              aria-label={`Buka detail ${task.title}`}
                            >
                              <MoreHorizontal size={19} />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="wt-empty" role="status">
          <div className="wt-empty-icon"><CheckCircle2 size={26} /></div>
          <strong>Tidak ada task ditemukan</strong>
          <p>
            {hasFilters
              ? "Coba ubah filter pencarian atau reset filter."
              : "Tambahkan task baru untuk mulai mengisi minggu ini."}
          </p>
          {hasFilters && (
            <button type="button" onClick={onClearFilters}>Hapus filter</button>
          )}
        </div>
      )}
    </section>
  );
}
