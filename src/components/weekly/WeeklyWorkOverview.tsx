"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Users,
} from "lucide-react";
import type { WeeklyTask } from "@/lib/weekly-work-overview";
import "./weekly-work-overview.css";

type Props = {
  tasks: WeeklyTask[];
  monthLabel: string;
  today?: string;
  onOpenTask?: (id: string) => void;
  onViewAllTasks?: () => void;
};

const STATUS = {
  todo: { label: "Belum dimulai", color: "#B6C2B9" },
  in_progress: { label: "Sedang dikerjakan", color: "#477D60" },
  review: { label: "Menunggu review", color: "#D0A35D" },
  revision: { label: "Perlu revisi", color: "#A98BB2" },
  completed: { label: "Selesai", color: "#174F3B" },
} as const;

function getLocalDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(value?: string) {
  if (!value) return null;
  const key = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;

  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return { key, date };
}

function formatDate(value?: string) {
  const parsed = parseDateKey(value);
  if (!parsed) return value ? "Tanggal tidak valid" : "Belum ditentukan";

  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed.date);
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="ww-empty" role="status">
      <ClipboardList size={23} aria-hidden="true" />
      <strong>Belum ada data</strong>
      <span>{message}</span>
    </div>
  );
}

export default function WeeklyWorkOverview({
  tasks,
  monthLabel,
  today,
  onOpenTask,
  onViewAllTasks,
}: Props) {
  const todayKey = today ?? getLocalDateKey(new Date());

  const metrics = useMemo(() => {
    const completed = tasks.filter((task) => task.status === "completed").length;
    const inProgress = tasks.filter((task) => task.status === "in_progress").length;
    const todo = tasks.filter((task) => task.status === "todo").length;
    const overdue = tasks.filter((task) => {
      const due = parseDateKey(task.dueDate);
      return due !== null && due.key < todayKey && task.status !== "completed";
    }).length;
    const percentage = tasks.length
      ? Math.round((completed / tasks.length) * 100)
      : 0;

    return {
      total: tasks.length,
      completed,
      inProgress,
      todo,
      overdue,
      percentage,
    };
  }, [tasks, todayKey]);

  const statusData = useMemo(
    () =>
      (Object.keys(STATUS) as Array<keyof typeof STATUS>)
        .map((key) => ({
          name: STATUS[key].label,
          value: tasks.filter((task) => task.status === key).length,
          color: STATUS[key].color,
        }))
        .filter((item) => item.value > 0),
    [tasks],
  );

  const weeklyData = useMemo(() => {
    const groups = new Map<
      string,
      { order: number; total: number; completed: number }
    >();

    for (const task of tasks) {
      const label = task.weekLabel || "Minggu tanpa label";
      const order = task.weekOrder ?? 999;
      const group = groups.get(label);

      if (group) {
        group.order = Math.min(group.order, order);
        group.total += 1;
        if (task.status === "completed") group.completed += 1;
        continue;
      }

      groups.set(label, {
        order,
        total: 1,
        completed: task.status === "completed" ? 1 : 0,
      });
    }

    return Array.from(groups.entries())
      .sort((left, right) => left[1].order - right[1].order)
      .map(([week, data]) => ({
        week,
        completed: data.completed,
        remaining: data.total - data.completed,
        total: data.total,
        percentage: data.total
          ? Math.round((data.completed / data.total) * 100)
          : 0,
      }));
  }, [tasks]);

  const workloadData = useMemo(() => {
    const groups = new Map<
      string,
      { total: number; completed: number; overdue: number }
    >();

    for (const task of tasks) {
      const name = task.assigneeName?.trim() || "PIC belum ditentukan";
      const group = groups.get(name) ?? { total: 0, completed: 0, overdue: 0 };
      group.total += 1;
      if (task.status === "completed") group.completed += 1;

      const due = parseDateKey(task.dueDate);
      if (due && due.key < todayKey && task.status !== "completed") {
        group.overdue += 1;
      }
      groups.set(name, group);
    }

    return Array.from(groups.entries())
      .map(([name, data]) => ({ name, ...data }))
      .sort((left, right) => right.total - left.total || left.name.localeCompare(right.name))
      .slice(0, 6);
  }, [tasks, todayKey]);

  const upcomingTasks = useMemo(
    () =>
      tasks
        .filter((task) => {
          const due = parseDateKey(task.dueDate);
          return due !== null && due.key >= todayKey && task.status !== "completed";
        })
        .sort((left, right) =>
          (left.dueDate ?? "").slice(0, 10).localeCompare((right.dueDate ?? "").slice(0, 10)),
        )
        .slice(0, 5),
    [tasks, todayKey],
  );

  const overdueTasks = useMemo(
    () =>
      tasks
        .filter((task) => {
          const due = parseDateKey(task.dueDate);
          return due !== null && due.key < todayKey && task.status !== "completed";
        })
        .sort((left, right) =>
          (left.dueDate ?? "").slice(0, 10).localeCompare((right.dueDate ?? "").slice(0, 10)),
        )
        .slice(0, 5),
    [tasks, todayKey],
  );

  const cards = [
    {
      label: "Total task",
      value: metrics.total,
      description: "Semua task periode ini",
      icon: ClipboardList,
      color: "green",
    },
    {
      label: "Belum dimulai",
      value: metrics.todo,
      description: "Menunggu dikerjakan",
      icon: Clock3,
      color: "neutral",
    },
    {
      label: "Sedang dikerjakan",
      value: metrics.inProgress,
      description: "Dalam proses",
      icon: ArrowUpRight,
      color: "sage",
    },
    {
      label: "Selesai",
      value: metrics.completed,
      description: "Berhasil diselesaikan",
      icon: CheckCircle2,
      color: "green",
    },
    {
      label: "Terlambat",
      value: metrics.overdue,
      description: "Melewati deadline",
      icon: AlertTriangle,
      color: "red",
    },
  ];

  return (
    <section className="ww-dashboard" aria-labelledby="ww-heading">
      <header className="ww-header">
        <div>
          <span className="ww-eyebrow">OPERASIONAL STUDIO / WORKSPACE</span>
          <h1 id="ww-heading">Ringkasan task</h1>
          <p>Progres, deadline, dan pembagian task tim BABE.</p>
        </div>
        <div className="ww-month">
          <CalendarDays size={16} aria-hidden="true" />
          <span>{monthLabel}</span>
        </div>
      </header>

      <section className="ww-metrics" aria-label="Ringkasan task">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article key={card.label} className={`ww-metric ${card.color}`}>
              <div className="ww-metric-top">
                <span>{card.label}</span>
                <Icon size={18} aria-hidden="true" />
              </div>
              <strong>{String(card.value).padStart(2, "0")}</strong>
              <span className="ww-metric-description">{card.description}</span>
            </article>
          );
        })}
      </section>

      <section className="ww-main-grid" aria-label="Analisis task">
        <article className="ww-panel ww-weekly-panel">
          <div className="ww-panel-header">
            <div>
              <span className="ww-eyebrow">PERFORMA MINGGUAN</span>
              <h2>Progres task</h2>
              <p>Perbandingan task selesai dan yang masih tersisa.</p>
            </div>
          </div>
          <div
            className="ww-chart"
            role="img"
            aria-label="Grafik progres task selesai dan belum selesai per minggu"
          >
            {weeklyData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={weeklyData}
                  barSize={25}
                  margin={{ top: 12, right: 8, left: -20, bottom: 5 }}
                >
                  <CartesianGrid
                    stroke="#EDF1ED"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="week"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#78867C", fontSize: 11 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#78867C", fontSize: 10 }}
                  />
                  <Tooltip
                    cursor={{ fill: "#F3F6F3" }}
                    contentStyle={{
                      borderRadius: 10,
                      border: "1px solid #E3EAE4",
                      fontSize: 12,
                    }}
                    formatter={(value, name) => [
                      value,
                      name === "completed" ? "Selesai" : "Belum selesai",
                    ]}
                  />
                  <Bar dataKey="completed" name="completed" stackId="tasks" fill="#174F3B" />
                  <Bar dataKey="remaining" name="remaining" stackId="tasks" fill="#DCE8DE" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart message="Tambahkan task untuk melihat progres mingguan." />
            )}
          </div>
          <div className="ww-chart-legend" aria-hidden="true">
            <span><i className="legend-completed" /> Selesai</span>
            <span><i className="legend-remaining" /> Belum selesai</span>
          </div>
        </article>

        <article className="ww-panel">
          <div className="ww-panel-header">
            <div>
              <span className="ww-eyebrow">DISTRIBUSI TASK</span>
              <h2>Status task</h2>
              <p>Komposisi seluruh task pada periode ini.</p>
            </div>
          </div>
          {metrics.total > 0 ? (
            <>
              <div
                className="ww-donut"
                role="img"
                aria-label={`Distribusi status dari ${metrics.total} task`}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius="64%"
                      outerRadius="87%"
                      paddingAngle={3}
                      stroke="none"
                    >
                      {statusData.map((item) => (
                        <Cell key={item.name} fill={item.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: 10,
                        border: "1px solid #E3EAE4",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="ww-donut-center" aria-hidden="true">
                  <strong>{metrics.total}</strong>
                  <span>Total task</span>
                </div>
              </div>
              <div className="ww-status-legend">
                {statusData.map((item) => (
                  <div key={item.name}>
                    <span><i style={{ background: item.color }} />{item.name}</span>
                    <strong>{item.value}</strong>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <EmptyChart message="Belum ada status task untuk ditampilkan." />
          )}
        </article>
      </section>

      <section className="ww-secondary-grid" aria-label="Progres dan deadline">
        <article className="ww-panel">
          <div className="ww-panel-header">
            <div>
              <span className="ww-eyebrow">PROGRES BULANAN</span>
              <h2>Progres bulan ini</h2>
              <p>Persentase task yang sudah diselesaikan.</p>
            </div>
          </div>
          <div className="ww-progress-summary">
            <div>
              <strong>{metrics.percentage}%</strong>
              <span>{metrics.completed} dari {metrics.total} task selesai</span>
            </div>
            <div
              className="ww-progress-ring"
              role="img"
              aria-label={`${metrics.percentage}% task selesai`}
            >
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle cx="50" cy="50" r="42" fill="none" stroke="#E9EFEA" strokeWidth="9" />
                <circle
                  cx="50"
                  cy="50"
                  r="42"
                  fill="none"
                  stroke="#174F3B"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={`${2 * Math.PI * 42}`}
                  strokeDashoffset={2 * Math.PI * 42 * (1 - metrics.percentage / 100)}
                  transform="rotate(-90 50 50)"
                />
              </svg>
              <span aria-hidden="true">{metrics.percentage}%</span>
            </div>
          </div>
          <div className="ww-progress-track" aria-hidden="true">
            <div style={{ width: `${metrics.percentage}%` }} />
          </div>
          <div className="ww-progress-foot">
            <span>{metrics.completed} selesai</span>
            <span>{metrics.total - metrics.completed} tersisa</span>
          </div>
          <div className="ww-week-list">
            {weeklyData.map((week) => (
              <div key={week.week} className="ww-week-row">
                <span>{week.week}</span>
                <div
                  className="ww-week-track"
                  role="progressbar"
                  aria-label={`Progres ${week.week}`}
                  aria-valuenow={week.percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div style={{ width: `${week.percentage}%` }} />
                </div>
                <strong>{week.completed}/{week.total}</strong>
              </div>
            ))}
          </div>
        </article>

        <article className="ww-panel">
          <div className="ww-panel-header">
            <div>
              <span className="ww-eyebrow">SEGERA</span>
              <h2>Deadline mendatang</h2>
              <p>Task yang perlu segera diperhatikan.</p>
            </div>
            <span className="ww-count">{upcomingTasks.length}</span>
          </div>
          {upcomingTasks.length ? (
            <div className="ww-deadline-list">
              {upcomingTasks.map((task) => (
                <button
                  type="button"
                  className="ww-deadline-item"
                  key={task.id}
                  onClick={() => onOpenTask?.(task.id)}
                  disabled={!onOpenTask}
                >
                  <span className="ww-deadline-date"><CalendarDays size={17} aria-hidden="true" /></span>
                  <span className="ww-deadline-info">
                    <strong>{task.title}</strong>
                    <span>{task.clientName || "Internal task"} · {task.assigneeName || "PIC belum ditentukan"}</span>
                  </span>
                  <span className="ww-deadline-right">
                    <span>{formatDate(task.dueDate)}</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <EmptyChart message="Tidak ada deadline mendatang." />
          )}
          {overdueTasks.length > 0 && (
            <div className="ww-overdue-alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <div>
                <strong>{metrics.overdue} task terlambat</strong>
                <span>Periksa task yang sudah melewati deadline.</span>
              </div>
              <button type="button" onClick={onViewAllTasks} disabled={!onViewAllTasks}>
                Lihat
              </button>
            </div>
          )}
        </article>
      </section>

      <section className="ww-panel" aria-labelledby="ww-workload-title">
        <div className="ww-panel-header">
          <div>
            <span className="ww-eyebrow">TEAM &amp; KAPASITAS</span>
            <h2 id="ww-workload-title">Team workload</h2>
            <p>Jumlah task utama yang menjadi tanggung jawab setiap anggota.</p>
          </div>
          <Users size={20} aria-hidden="true" />
        </div>
        {workloadData.length ? (
          <div className="ww-workload">
            {workloadData.map((person) => (
              <div key={person.name} className="ww-workload-row">
                <div className="ww-workload-person">
                  <span className="ww-avatar" aria-hidden="true">
                    {person.name.slice(0, 2).toUpperCase()}
                  </span>
                  <strong>{person.name}</strong>
                </div>
                <div
                  className="ww-workload-track"
                  role="progressbar"
                  aria-label={`${person.completed} dari ${person.total} task selesai untuk ${person.name}`}
                  aria-valuenow={person.total ? Math.round(person.completed / person.total * 100) : 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div style={{ width: `${person.total ? person.completed / person.total * 100 : 0}%` }} />
                </div>
                <div className="ww-workload-numbers">
                  <strong>{person.completed}/{person.total}</strong>
                  <span>{person.overdue > 0 ? `${person.overdue} terlambat` : "Tidak terlambat"}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyChart message="Belum ada anggota yang memiliki task." />
        )}
      </section>

      <footer className="ww-footer">
        <span>Data berdasarkan task yang tersedia pada periode {monthLabel}.</span>
        <button type="button" onClick={onViewAllTasks} disabled={!onViewAllTasks}>
          Lihat semua task <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </footer>
    </section>
  );
}
