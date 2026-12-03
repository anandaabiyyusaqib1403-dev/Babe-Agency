"use client";

import { useMemo, useState } from "react";
import { Button, Checkbox, Input, Select } from "@/components/ui";
import { Dialog } from "@/components/ui-overlays";
import type { CalendarExportEvent } from "@/lib/calendar-export.mjs";

type CalendarClient = { id: string; brand_name: string };
type ExportFilters = {
  platform: string;
  activityType: string;
  picId: string;
  collaboratorId: string;
  status: string;
  productionStatus: string;
  publicationStatus: string;
};

function plusDays(value: string, count: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function startOfWeek(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function lastDayOfMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function safeFilename(value: string) {
  return value.normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "kalender";
}

function downloadFile(data: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

export function CalendarExportCenter({
  clients,
  selectedClientId,
  selectedDate,
  selectedMonth,
  currentMode,
  filters,
}: {
  clients: CalendarClient[];
  selectedClientId: string;
  selectedDate: string;
  selectedMonth: string;
  currentMode: "day" | "week" | "month" | "agenda";
  filters: ExportFilters;
}) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState("pdf");
  const initialRangeType = currentMode === "month" ? "month" : "week";
  const [rangeType, setRangeType] = useState(initialRangeType);
  const [month, setMonth] = useState(selectedMonth);
  const [weekDate, setWeekDate] = useState(selectedDate);
  const [customStart, setCustomStart] = useState(selectedDate);
  const [customEnd, setCustomEnd] = useState(selectedDate);
  const [clientId, setClientId] = useState(selectedClientId);
  const [includeProduction, setIncludeProduction] = useState(filters.activityType !== "publication");
  const [includePublication, setIncludePublication] = useState(filters.activityType !== "production");
  const [includePic, setIncludePic] = useState(true);
  const [includeCollaborators, setIncludeCollaborators] = useState(true);
  const [includeStatus, setIncludeStatus] = useState(true);
  const [includePlatform, setIncludePlatform] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const range = useMemo(() => {
    if (rangeType === "month") return { start: `${month}-01`, end: lastDayOfMonth(`${month}-01`) };
    if (rangeType === "week") {
      const start = startOfWeek(weekDate);
      return { start, end: plusDays(start, 6) };
    }
    return { start: customStart, end: customEnd };
  }, [rangeType, month, weekDate, customStart, customEnd]);

  async function exportCalendar() {
    setMessage("");
    setError("");
    if (!includeProduction && !includePublication) {
      setError("Pilih setidaknya satu jenis aktivitas.");
      return;
    }
    if (!range.start || !range.end || range.end < range.start) {
      setError("Rentang tanggal tidak valid.");
      return;
    }
    if ((new Date(`${range.end}T00:00:00Z`).getTime() - new Date(`${range.start}T00:00:00Z`).getTime()) / 86_400_000 > 89) {
      setError("Rentang ekspor maksimal 90 hari.");
      return;
    }

    setBusy(true);
    try {
      const query = new URLSearchParams({ date_from: range.start, date_to: range.end });
      query.set("activity_type", includeProduction && includePublication ? "all" : includeProduction ? "production" : "publication");
      if (clientId) query.set("client_id", clientId);
      for (const [key, value] of Object.entries(filters)) if (value && !(key === "activityType")) {
        const queryKey = key === "activityType" ? "activity_type" : key === "picId" ? "pic_id" : key === "collaboratorId" ? "collaborator_id" : key === "productionStatus" ? "production_status" : key === "publicationStatus" ? "publication_status" : key;
        query.set(queryKey, value);
      }
      const clientName = clientId
        ? clients.find(client => client.id === clientId)?.brand_name ?? "Client"
        : "Semua client";

      const filename = `${safeFilename(clientName)}-${range.start}-${range.end}`;

      if (format === "pdf") {
        query.set("format", "pdf");
        query.set("include_pic", String(includePic));
        query.set("include_collaborators", String(includeCollaborators));
        query.set("include_status", String(includeStatus));
        query.set("include_platform", String(includePlatform));

        const pdfResponse = await fetch(
          `/api/content-calendar/export?${query.toString()}`,
          { credentials: "same-origin", cache: "no-store" }
        );

        if (!pdfResponse.ok) {
          const errorPayload = await pdfResponse.json().catch(() => null) as { error?: string } | null;
          throw new Error(errorPayload?.error ?? "PDF gagal dibuat.");
        }

        downloadFile(await pdfResponse.blob(), "application/pdf", `${filename}.pdf`);
        setMessage("PDF kalender berhasil diunduh.");
        return;
      }

      const response = await fetch(
        `/api/content-calendar/export?${query.toString()}`,
        { credentials: "same-origin", cache: "no-store" }
      );

      const payload = await response.json() as {
        events?: CalendarExportEvent[];
        brand?: {
          agency_name?: string;
          email?: string;
          phone?: string;
          website?: string;
          address?: string;
          logo_url?: string;
          primary_color?: string;
          secondary_color?: string;
        };
        error?: string;
      };

      if (!response.ok || !payload.events) {
        throw new Error(payload.error ?? "Data kalender gagal dimuat untuk ekspor.");
      }

      const events: CalendarExportEvent[] = payload.events.map(event => ({
        ...event,
        ...(includePic ? {} : { picName: "" }),
        ...(includeCollaborators ? {} : { collaboratorNames: [] }),
        ...(includeStatus ? {} : { status: "" }),
        ...(includePlatform ? {} : { platform: null }),
      }));

      const dateRange = `${range.start} – ${range.end}`;
      const generatedAt = new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Jakarta",
      }).format(new Date());

      const metadata = { clientName, dateRange, generatedAt, brand: payload.brand };

      const {
        buildCalendarCsv,
        buildCalendarIcs,
        buildCalendarPng,
        buildCalendarXlsx,
      } = await import("@/lib/calendar-export.mjs");

      if (format === "csv") downloadFile(buildCalendarCsv(events), "text/csv;charset=utf-8", `${filename}.csv`);
      else if (format === "ics") downloadFile(buildCalendarIcs(events), "text/calendar;charset=utf-8", `${filename}.ics`);
      else if (format === "xlsx") downloadFile(toArrayBuffer(buildCalendarXlsx(events, metadata)), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${filename}.xlsx`);
      else {
        const png = await buildCalendarPng(events, metadata);
        downloadFile(png, "image/png", `${filename}.png`);
      }
      setMessage(`${events.length} aktivitas diekspor ke ${format.toUpperCase()}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Ekspor gagal dibuat.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <Button onClick={() => { setOpen(true); setError(""); setMessage(""); }}>Ekspor kalender</Button>
    <Dialog open={open} title="Ekspor kalender konten" onClose={() => { if (!busy) setOpen(false); }}>
      <div className="calendar-export-form">
        <p className="calendar-export-intro">Ekspor mengambil data terbaru sesuai filter dan akses workspace Anda. Maksimal 90 hari per ekspor.</p>
        <div className="calendar-export-grid">
          <label>Format file<Select value={format} onChange={event => setFormat(event.target.value)}>
            <option value="pdf">PDF - A4 landscape</option><option value="png">PNG - gambar kalender</option><option value="csv">CSV - data tabel</option><option value="xlsx">Excel - .xlsx</option><option value="ics">iCalendar - .ics</option>
          </Select></label>
          <label>Rentang tanggal<Select value={rangeType} onChange={event => setRangeType(event.target.value)}>
            <option value="month">Bulan terpilih</option><option value="week">Minggu terpilih</option><option value="custom">Rentang khusus</option>
          </Select></label>
          {rangeType === "month" && <label>Bulan<Input type="month" value={month} onChange={event => setMonth(event.target.value)} required /></label>}
          {rangeType === "week" && <label>Tanggal dalam minggu<Input type="date" value={weekDate} onChange={event => setWeekDate(event.target.value)} required /></label>}
          {rangeType === "custom" && <>
            <label>Dari tanggal<Input type="date" value={customStart} onChange={event => setCustomStart(event.target.value)} required /></label>
            <label>Sampai tanggal<Input type="date" value={customEnd} onChange={event => setCustomEnd(event.target.value)} required /></label>
          </>}
          <label>Client<Select value={clientId} onChange={event => setClientId(event.target.value)}><option value="">Semua client</option>{clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</Select></label>
        </div>
        <fieldset className="calendar-export-options"><legend>Jenis aktivitas</legend>
          <label><Checkbox checked={includeProduction} onChange={event => setIncludeProduction(event.target.checked)} /> Produksi</label>
          <label><Checkbox checked={includePublication} onChange={event => setIncludePublication(event.target.checked)} /> Publikasi</label>
        </fieldset>
        <fieldset className="calendar-export-options"><legend>Kolom dan informasi</legend>
          <label><Checkbox checked={includePic} onChange={event => setIncludePic(event.target.checked)} /> Main PIC</label>
          <label><Checkbox checked={includeCollaborators} onChange={event => setIncludeCollaborators(event.target.checked)} /> Kolaborator</label>
          <label><Checkbox checked={includeStatus} onChange={event => setIncludeStatus(event.target.checked)} /> Status</label>
          <label><Checkbox checked={includePlatform} onChange={event => setIncludePlatform(event.target.checked)} /> Platform</label>
        </fieldset>
        <p className="calendar-export-range">Rentang aktif: <strong>{range.start} - {range.end}</strong></p>
        {message && <p className="calendar-export-success" role="status">{message}</p>}
        {error && <p className="calendar-export-error" role="alert">{error}</p>}
        <footer className="calendar-export-actions"><Button onClick={() => setOpen(false)} disabled={busy}>Tutup</Button><Button variant="primary" onClick={exportCalendar} loading={busy}>{busy ? "Menyiapkan ekspor..." : "Unduh file"}</Button></footer>
      </div>
    </Dialog>
  </>;
}
