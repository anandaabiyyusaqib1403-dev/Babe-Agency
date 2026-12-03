"use client";

import { useEffect, useState } from "react";

const sectionLabels: Record<string, string> = {
  executive_summary: "Executive summary",
  activity_summary: "Ringkasan aktivitas",
  client_activity: "Aktivitas per client",
  project_progress: "Progress project",
  achievements: "Pencapaian",
  evaluation: "Evaluasi",
  challenges: "Kendala",
  client_feedback: "Feedback client",
  recommendations: "Rekomendasi",
  next_plan: "Rencana periode berikutnya",
  kpi_targets: "Target KPI",
  content_analysis: "Analisis konten",
  audience_insights: "Audience insights",
  campaigns: "Campaign",
  key_insights: "Key insights",
  conclusion: "Kesimpulan",
};

export function ReportLivePreview({
  formId,
  title,
  client,
  period,
}: {
  formId: string;
  title: string;
  client: string;
  period: string;
}) {
  const [values, setValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    const readForm = () => {
      const next: Record<string, string> = {};
      for (const [name, value] of new FormData(form).entries()) {
        if (name.startsWith("detail_") && typeof value === "string" && value.trim()) {
          next[name.slice("detail_".length)] = value.trim();
        }
      }
      setValues(next);
    };
    readForm();
    form.addEventListener("input", readForm);
    form.addEventListener("change", readForm);
    return () => {
      form.removeEventListener("input", readForm);
      form.removeEventListener("change", readForm);
    };
  }, [formId]);

  const reportTitle = values.report_title || title;
  const sections = Object.entries(values).filter(([key, value]) => key !== "report_title" && key !== "source_reviewed" && key !== "no_source_reason" && value);

  return <aside className="report-live-preview" aria-live="polite">
    <p className="report-section-kicker">PRATINJAU LANGSUNG</p>
    <h3>{reportTitle}</h3>
    <p>{client} · {period}</p>
    {sections.length
      ? sections.map(([key, value]) => <section key={key}><h4>{sectionLabels[key] ?? key.replaceAll("_", " ")}</h4><p>{value}</p></section>)
      : <p className="report-empty-data">Isi bagian laporan untuk melihat pratinjau.</p>}
  </aside>;
}
