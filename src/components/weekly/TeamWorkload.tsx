"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  BriefcaseBusiness,
  CheckCircle2,
  Search,
  UserRound,
  Users,
} from "lucide-react";
import {
  buildTeamWorkloadData,
  type TeamWorkloadMember,
  type WeeklyTask,
} from "@/lib/weekly-work-overview";
import "./team-workload.css";

type Props = {
  tasks: WeeklyTask[];
  memberNames: string[];
  today: string;
  clientName?: string;
  onOpenTask?: (id: string) => void;
};

function EmptyState({ children }: { children: string }) {
  return <div className="tw-empty" role="status">{children}</div>;
}

export default function TeamWorkload({
  tasks,
  memberNames,
  today,
  clientName,
  onOpenTask,
}: Props) {
  const [search, setSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState("all");
  const data = useMemo(() => buildTeamWorkloadData(tasks, today), [tasks, today]);
  const members = useMemo(() => {
    const workloadByName = new Map(data.members.map((member) => [member.name, member]));
    for (const name of memberNames) {
      if (!workloadByName.has(name)) {
        workloadByName.set(name, {
          name,
          main: 0,
          collaboration: 0,
          completed: 0,
          overdue: 0,
          total: 0,
          taskIds: [],
          percentage: 0,
        });
      }
    }
    return Array.from(workloadByName.values());
  }, [data.members, memberNames]);

  const filteredMembers = useMemo(
    () => {
      const query = search.toLocaleLowerCase();
      return members.filter((member) => {
        const matchesSearch = member.name.toLocaleLowerCase().includes(query);
        const matchesSelection = selectedMember === "all" || member.name === selectedMember;
        return matchesSearch && matchesSelection;
      });
    },
    [members, search, selectedMember],
  );

  const chartData = filteredMembers.filter((member) => member.main > 0).map((member) => ({
    name: member.name,
    completed: member.completed,
    remaining: Math.max(0, member.main - member.completed),
  }));

  function openMemberTask(member: TeamWorkloadMember) {
    if (!onOpenTask) return;
    const task = tasks.find(
      (item) => item.status !== "cancelled" && item.assigneeName?.trim() === member.name,
    ) ?? tasks.find((item) => member.taskIds.includes(item.id));
    if (task) onOpenTask(task.id);
  }

  return (
    <section className="tw-container" aria-labelledby="tw-heading">
      <header className="tw-header">
        <div>
          <span className="tw-eyebrow">TEAM &amp; KAPASITAS</span>
          <h2 id="tw-heading">
            {clientName ? `Workload ${clientName}` : "Workload team"}
          </h2>
          <p>Pantau pembagian task dan progres setiap anggota BABE.</p>
        </div>
        <div className="tw-member-count">
          <Users size={16} aria-hidden="true" />
          {members.length} anggota
        </div>
      </header>

      <section className="tw-metrics" aria-label="Ringkasan workload">
        <article className="tw-metric">
          <div className="tw-metric-icon green"><BriefcaseBusiness size={19} aria-hidden="true" /></div>
          <span>Total task</span>
          <strong>{data.total}</strong>
          <small>{clientName ? "Task client ini" : "Seluruh task periode ini"}</small>
        </article>
        <article className="tw-metric">
          <div className="tw-metric-icon sage"><UserRound size={19} aria-hidden="true" /></div>
          <span>Task utama</span>
          <strong>{data.primary}</strong>
          <small>PIC utama</small>
        </article>
        <article className="tw-metric">
          <div className="tw-metric-icon blue"><Users size={19} aria-hidden="true" /></div>
          <span>Kolaborasi</span>
          <strong>{data.collaboration}</strong>
          <small>Assignment pendukung</small>
        </article>
        <article className="tw-metric">
          <div className="tw-metric-icon success"><CheckCircle2 size={19} aria-hidden="true" /></div>
          <span>Task selesai</span>
          <strong>{data.completed}</strong>
          <small>
            {data.total
              ? Math.round((data.completed / data.total) * 100)
              : 0}% dari seluruh task
          </small>
        </article>
        <article className="tw-metric">
          <div className="tw-metric-icon danger"><AlertTriangle size={19} aria-hidden="true" /></div>
          <span>Terlambat</span>
          <strong>{data.overdue}</strong>
          <small>Memerlukan perhatian</small>
        </article>
      </section>

      <section className="tw-panel" aria-labelledby="tw-chart-title">
        <div className="tw-panel-heading">
          <div>
            <span className="tw-eyebrow">KINERJA TEAM</span>
            <h3 id="tw-chart-title">Produktivitas team</h3>
            <p>Perbandingan task utama yang selesai dan belum selesai.</p>
          </div>
        </div>
        {chartData.length ? (
          <div
            className="tw-chart"
            style={{ height: Math.max(240, chartData.length * 42) }}
            role="img"
            aria-label="Grafik task utama selesai dan belum selesai per anggota"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 5, right: 20, bottom: 5, left: 5 }}
                barSize={16}
              >
                <CartesianGrid
                  stroke="#EDF1ED"
                  strokeDasharray="3 3"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#87948A", fontSize: 10 }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={120}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#536459", fontSize: 10 }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: 10,
                    border: "1px solid #E3EAE4",
                    fontSize: 11,
                  }}
                />
                <Bar dataKey="completed" name="Selesai" stackId="work" fill="#174F3B" />
                <Bar dataKey="remaining" name="Belum selesai" stackId="work" fill="#DCE8DE" radius={[0, 5, 5, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState>Belum ada data pembagian task.</EmptyState>
        )}
        <div className="tw-chart-legend" aria-hidden="true">
          <span><i className="tw-legend-done" /> Selesai</span>
          <span><i className="tw-legend-pending" /> Belum selesai</span>
        </div>
      </section>

      <section className="tw-panel" aria-labelledby="tw-members-title">
        <div className="tw-panel-heading">
          <div>
            <span className="tw-eyebrow">DIREKTORI TEAM</span>
            <h3 id="tw-members-title">Rincian task anggota</h3>
            <p>Lihat tanggung jawab dan progres setiap anggota.</p>
          </div>
        </div>

        <div className="tw-filters">
          <label className="tw-search">
            <Search size={16} aria-hidden="true" />
            <span className="tw-sr-only">Cari anggota team</span>
            <input
              type="search"
              placeholder="Cari anggota team..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label>
            <span className="tw-sr-only">Filter anggota</span>
            <select
              value={selectedMember}
              onChange={(event) => setSelectedMember(event.target.value)}
              aria-label="Filter anggota"
            >
              <option value="all">Semua anggota</option>
              {members.map((member) => (
                <option key={member.name} value={member.name}>{member.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="tw-member-list">
          {filteredMembers.length ? (
            filteredMembers.map((member) => {
              const mainTasks = tasks.filter(
                (task) => task.assigneeName?.trim() === member.name && task.status !== "cancelled",
              );
              const assignedTasks = member.taskIds
                .map((id) => tasks.find((task) => task.id === id))
                .filter((task): task is WeeklyTask => Boolean(task))
                .slice(0, 3);
              const countStatus = (status: WeeklyTask["status"]) =>
                mainTasks.filter((task) => task.status === status).length;
              const hasMainTask = mainTasks.length > 0;

              return (
                <article className="tw-member-card" key={member.name}>
                  <div className="tw-member-top">
                    <div className="tw-person">
                      <span className="tw-avatar" aria-hidden="true">
                        {member.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span>
                        <strong>{member.name}</strong>
                        <small>Anggota BABE AGENCY</small>
                      </span>
                    </div>
                    <span className="tw-member-progress">{member.percentage}% selesai</span>
                  </div>

                  <div className="tw-member-stats">
                    <div><span>Task utama</span><strong>{member.main}</strong></div>
                    <div><span>Kolaborasi</span><strong>{member.collaboration}</strong></div>
                    <div><span>Selesai</span><strong>{member.completed}</strong></div>
                    <div>
                      <span>Terlambat</span>
                      <strong className={member.overdue ? "tw-danger-text" : ""}>{member.overdue}</strong>
                    </div>
                  </div>

                  <div
                    className="tw-member-progress-track"
                    role="progressbar"
                    aria-label={`${member.percentage}% task utama selesai untuk ${member.name}`}
                    aria-valuenow={member.percentage}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <span style={{ width: `${member.percentage}%` }} />
                  </div>

                  <div className="tw-member-statuses">
                    <span>{countStatus("in_progress")} sedang dikerjakan</span>
                    <span>{countStatus("review")} menunggu review</span>
                    <span>{countStatus("revision")} revisi</span>
                  </div>

                  {assignedTasks.length > 0 && (
                    <ul className="tw-assigned-tasks" aria-label={`Task ${member.name}`}>
                      {assignedTasks.map((task) => (
                        <li key={task.id}>
                          <button
                            type="button"
                            onClick={() => onOpenTask?.(task.id)}
                            disabled={!onOpenTask}
                          >
                            <span>{task.title}</span>
                            <small>
                              {task.assigneeName?.trim() === member.name ? "Utama" : "Kolaborasi"}
                              {" · "}
                              {task.clientName || "Internal task"}
                            </small>
                          </button>
                        </li>
                      ))}
                      {member.taskIds.length > assignedTasks.length && (
                        <li className="tw-more-tasks">
                          +{member.taskIds.length - assignedTasks.length} task lainnya
                        </li>
                      )}
                    </ul>
                  )}

                  <div className="tw-member-footer">
                    <span>{Math.max(0, member.main - member.completed)} task utama tersisa</span>
                    <button
                      type="button"
                      onClick={() => openMemberTask(member)}
                      disabled={!onOpenTask || (!hasMainTask && member.taskIds.length === 0)}
                    >
                      Lihat task
                    </button>
                  </div>
                </article>
              );
            })
          ) : (
            <EmptyState>
              {members.length
                ? "Tidak ada anggota yang sesuai dengan pencarian."
                : "Belum ada task yang dibagikan kepada anggota."}
            </EmptyState>
          )}
        </div>
      </section>
    </section>
  );
}
