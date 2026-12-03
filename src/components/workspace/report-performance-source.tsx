"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

type SourceRecord = Record<string, unknown> & {
  id: string;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  schedule: Record<string, unknown>;
  content: Record<string, unknown>;
};

function label(value: unknown) {
  return typeof value === "string" && value ? value : "Belum tersedia";
}

function metric(value: unknown) {
  return typeof value === "number" ? new Intl.NumberFormat("id-ID").format(value) : "Belum tersedia";
}

function interactions(record: SourceRecord) {
  const fields = [record.likes, record.comments, record.shares, record.saves];
  return fields.every(value => value !== null) ? fields.reduce<number>((sum, value) => sum + Number(value), 0) : null;
}

function date(value: unknown) {
  if (typeof value !== "string") return "Belum tersedia";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(value));
}

export function ReportPerformanceSource({ records, defaultSelected = [], reviewed = false, noSourceReason = "", defaultTargets = {} }: {
  records: SourceRecord[];
  defaultSelected?: string[];
  reviewed?: boolean;
  noSourceReason?: string;
  defaultTargets?: Record<string, unknown>;
}) {
  const [search, setSearch] = useState("");
  const [format, setFormat] = useState("");
  const [sort, setSort] = useState("date");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set(defaultSelected.length ? defaultSelected : records.map(record => record.id)));
  const [targets, setTargets] = useState<Record<string, string>>(() => Object.fromEntries(
    ["reach", "impressions", "views", "engagement", "engagement_rate_by_reach"].map(key => [
      key,
      typeof defaultTargets[`target_${key}`] === "string" || typeof defaultTargets[`target_${key}`] === "number"
        ? String(defaultTargets[`target_${key}`])
        : "",
    ]),
  ));
  const pageSize = 10;
  const formats = [...new Set(records.map(record => String(record.content.content_type ?? "")).filter(Boolean))].sort();
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("id-ID");
    return records.filter(record => {
      const title = String(record.content.title ?? "").toLocaleLowerCase("id-ID");
      return (!query || title.includes(query)) && (!format || record.content.content_type === format);
    }).sort((a, b) => {
      if (sort === "engagement") return (interactions(b) ?? -1) - (interactions(a) ?? -1);
      if (sort === "reach") return (b.reach ?? -1) - (a.reach ?? -1);
      return String(b.schedule.published_at ?? "").localeCompare(String(a.schedule.published_at ?? ""));
    });
  }, [format, records, search, sort]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);
  const sums = useMemo(() => {
    const selectedRecords = records.filter(record => selected.has(record.id));
    const sum = (key: "reach" | "impressions" | "views") => selectedRecords.length && selectedRecords.every(record => record[key] !== null)
      ? selectedRecords.reduce((total, record) => total + Number(record[key]), 0)
      : null;
    const engagement = selectedRecords.length && selectedRecords.every(record => interactions(record) !== null)
      ? selectedRecords.reduce((total, record) => total + Number(interactions(record)), 0)
      : null;
    const reach = sum("reach");
    const ranked = selectedRecords.filter(record => interactions(record) !== null)
      .sort((a, b) => Number(interactions(b)) - Number(interactions(a)));
    return {
      content: selectedRecords.length,
      reach,
      impressions: sum("impressions"),
      views: sum("views"),
      engagement,
      rate: reach && engagement !== null ? Number((engagement / reach * 100).toFixed(2)) : null,
      averageReach: reach === null || !selectedRecords.length ? null : Number((reach / selectedRecords.length).toFixed(2)),
      topContent: ranked[0]?.content.title,
      lowContent: ranked.at(-1)?.content.title,
    };
  }, [records, selected]);

  function toggle(id: string) {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const kpis = [
    ["reach", "Reach", sums.reach],
    ["impressions", "Impressions", sums.impressions],
    ["views", "Views", sums.views],
    ["engagement", "Engagement", sums.engagement],
    ["engagement_rate_by_reach", "Engagement rate by reach", sums.rate],
  ] as const;
  const formatMetric = (value: number | null) => value === null ? "Belum tersedia" : metric(value);
  const targetStatus = (actual: number | null, rawTarget: string) => {
    const target = Number(rawTarget);
    if (actual === null) return { achievement: "-", status: "Insufficient Data" };
    if (!rawTarget) return { achievement: "-", status: "No Target" };
    if (!Number.isFinite(target) || target <= 0) return { achievement: "-", status: "Insufficient Data" };
    const achievement = actual / target * 100;
    return { achievement: `${achievement.toFixed(2)}%`, status: achievement >= 100 ? achievement > 100 ? "Exceeded Target" : "Achieved" : "Below Target" };
  };

  return <section className="report-source-review" aria-labelledby="report-source-title">
    <input type="hidden" name="performance_ids" value={JSON.stringify([...selected])} />
    <header><div><h4 id="report-source-title">Data sumber · Performa Konten</h4><p>{records.length} snapshot terbaru per publikasi pada client, platform, dan periode ini. Nilai kosong tetap ditandai sebagai tidak tersedia.</p></div><button className="ui-button ui-button-secondary" type="button" onClick={() => window.location.reload()}>Muat ulang data performa</button></header>
    <div className="report-source-kpis" aria-label="Ringkasan data performa terpilih">
      {[["Snapshot publikasi dipilih", sums.content], ["Reach", sums.reach], ["Impressions", sums.impressions], ["Views", sums.views], ["Engagement", sums.engagement], ["Engagement rate by reach", sums.rate === null ? null : `${sums.rate}%`], ["Pertumbuhan followers", null], ["Kunjungan profil", null], ["Klik tautan", null]].map(([name, value]) => <div key={String(name)}><span>{name}</span><strong>{value === null ? "Belum tersedia" : typeof value === "number" ? metric(value) : value}</strong></div>)}
      <p>Rumus: likes + comments + shares + saves. Engagement rate memakai total engagement ÷ total reach × 100%; hanya dihitung saat semua nilainya tersedia.</p>
    </div>
    <section className="report-kpi-analysis" aria-label="Analisis target KPI">
      <h5>KPI & target manual</h5>
      <p>Target diinput manual. Nilai sebelumnya tidak tersedia dari sumber ini; capaian hanya dihitung saat aktual dan target valid tersedia.</p>
      <div className="report-document-table"><table><thead><tr><th>Metrik</th><th>Periode sebelumnya</th><th>Aktual · sumber</th><th>Target · manual</th><th>Capaian target</th><th>Pertumbuhan</th><th>Status</th></tr></thead><tbody>
        {kpis.map(([key, title, actual]) => {
          const result = targetStatus(actual, targets[key]);
          return <tr key={key}><th scope="row">{title}</th><td>Belum tersedia</td><td>{key === "engagement_rate_by_reach" && actual !== null ? `${actual}%` : formatMetric(actual)}</td><td><label className="report-kpi-target">{title}<input type="number" min="0" step="any" name={`detail_target_${key}`} value={targets[key]} onChange={event => setTargets(previous => ({ ...previous, [key]: event.target.value }))} placeholder="Masukkan target" /></label></td><td>{result.achievement}</td><td>Belum tersedia</td><td>{result.status}</td></tr>;
        })}
        {["Pertumbuhan followers", "Kunjungan profil", "Klik tautan"].map(title => <tr key={title}><th scope="row">{title}</th><td>Belum tersedia</td><td>Belum tersedia dari Performa Konten</td><td>-</td><td>-</td><td>Belum tersedia</td><td>Insufficient Data</td></tr>)}
      </tbody></table></div>
      <p>Rata-rata reach per publikasi: {formatMetric(sums.averageReach)}. Peringkat konten menggunakan total engagement.</p>
      {sums.topContent && <p>Engagement tertinggi: <strong>{label(sums.topContent)}</strong>{sums.lowContent ? ` · terendah: ${label(sums.lowContent)}` : ""}</p>}
    </section>
    <div className="report-source-controls">
      <label>Cari konten<input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Judul konten" /></label>
      <label>Format<select value={format} onChange={event => { setFormat(event.target.value); setPage(1); }}><option value="">Semua format</option>{formats.map(item => <option key={item}>{item}</option>)}</select></label>
      <label>Urutkan<select value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}><option value="date">Tanggal terbaru</option><option value="reach">Reach tertinggi</option><option value="engagement">Engagement tertinggi</option></select></label>
    </div>
    <div className="report-document-table report-source-table"><table><thead><tr><th>Pilih</th><th>No</th><th>Tanggal</th><th>Judul konten</th><th>Format</th><th>Platform</th><th>Reach</th><th>Impressions</th><th>Engagement</th></tr></thead><tbody>
      {visible.map((record, index) => {
        const engagement = interactions(record);
        return <tr key={record.id}><td><input type="checkbox" aria-label={`Sertakan ${label(record.content.title)}`} checked={selected.has(record.id)} onChange={() => toggle(record.id)} /></td><td>{(page - 1) * pageSize + index + 1}</td><td>{date(record.schedule.published_at)}</td><td><Link href={`/content/${String(record.schedule.content_id ?? "")}`}>{label(record.content.title)}</Link></td><td>{label(record.content.content_type)}</td><td>{label(record.schedule.platform)}</td><td>{metric(record.reach)}</td><td>{metric(record.impressions)}</td><td>{metric(engagement)}</td></tr>;
      })}
    </tbody></table>{filtered.length === 0 && <p className="report-empty-data">Tidak ada catatan yang cocok dengan pencarian atau format.</p>}</div>
    <nav className="report-source-pagination" aria-label="Halaman data performa"><span>{filtered.length} catatan · {selected.size} dipilih · halaman {page} dari {pageCount}</span><div><button className="ui-button ui-button-secondary" type="button" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Sebelumnya</button><button className="ui-button ui-button-secondary" type="button" disabled={page >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>Berikutnya</button></div></nav>
    <label className="report-source-reviewed"><input type="hidden" name="detail_source_reviewed" value="false" /><input type="checkbox" name="detail_source_reviewed" value="true" defaultChecked={reviewed} /> Saya sudah meninjau data sumber dan pilihan publikasi untuk laporan ini.</label>
    {records.length === 0
      ? <label>Alasan tidak ada snapshot performa pada periode ini<textarea name="detail_no_source_reason" rows={2} maxLength={2000} defaultValue={noSourceReason} placeholder="Jelaskan bahwa tidak ada catatan performa, atau data belum tersedia." /></label>
      : selected.size === 0 && <p className="report-inline-warning" role="status">Pilih setidaknya satu publikasi yang memiliki snapshot performa. Jika periode memang tidak memiliki data, muat ulang sumber untuk mengonfirmasi.</p>}
  </section>;
}
