import { strToU8, zipSync } from "fflate";
import { buildPresentationCsv, createBrandedWorkbook } from "./export-design.mjs";

const columns = [
  ["Tanggal", event => { const parts = localParts(event.startAt); return `${parts.year}-${parts.month}-${parts.day}`; }],
  ["Waktu mulai", event => { const parts = localParts(event.startAt); return `${parts.hour}:${parts.minute}`; }],
  ["Waktu selesai", event => { if (!event.endAt) return ""; const parts = localParts(event.endAt); return `${parts.hour}:${parts.minute}`; }],
  ["Client", event => event.clientName],
  ["Judul konten", event => event.contentTitle ?? event.title],
  ["Aktivitas", event => event.title],
  ["Jenis aktivitas", event => event.type === "production" ? "Produksi" : "Publikasi"],
  ["Platform", event => event.platform ?? ""],
  ["Main PIC", event => event.picName],
  ["Kolaborator", event => (event.collaboratorNames ?? []).join(", ")],
  ["Status", event => event.status],
  ["Deskripsi", event => event.description ?? ""],
];

function localParts(value) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
}

function displayDate(value) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(value));
}

function displayTime(value) {
  return new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Jakarta" }).format(new Date(value));
}

function csvCell(value) {
  const raw = String(value ?? "");
  const text = /^\s*[=+@-]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildCalendarCsv(events) {
  const data = events.map(event => columns.map(([, value]) => value(event)));
  const dates = events.map(event => localParts(event.startAt)).map(parts => `${parts.year}-${parts.month}`);
  const period = [...new Set(dates)].sort().join(", ");
  return buildPresentationCsv({
    title: "Kalender Konten", period,
    client: [...new Set(events.map(event => event.clientName))].join(", ") || "Semua client",
    columns: columns.map(([header]) => header), rows: data,
    summary: [["Jumlah aktivitas", events.length], ["Produksi", events.filter(event => event.type === "production").length], ["Publikasi", events.filter(event => event.type !== "production").length]],
    note: "CSV berisi data tabular. Unduh XLSX atau PDF untuk presentasi bermerek.",
  });
}

function escapeIcs(value) {
  return String(value ?? "").replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replace(/\r?\n/g, "\\n");
}

function foldIcsLine(line) {
  const result = [];
  let current = "";
  let byteLength = 0;
  for (const character of line) {
    const size = new TextEncoder().encode(character).length;
    if (byteLength + size > 73) {
      result.push(current);
      current = ` ${character}`;
      byteLength = size + 1;
    } else {
      current += character;
      byteLength += size;
    }
  }
  result.push(current);
  return result.join("\r\n");
}

function icsDate(value) {
  const parts = localParts(value);
  return `${parts.year}${parts.month}${parts.day}T${parts.hour}${parts.minute}${parts.second}`;
}

export function buildCalendarIcs(events, generatedAt = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BABE AGENCY//Content Studio//ID",
    "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VTIMEZONE", "TZID:Asia/Jakarta",
    "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0700", "TZOFFSETTO:+0700", "TZNAME:WIB", "END:STANDARD", "END:VTIMEZONE",
  ];
  const stamp = generatedAt.toISOString().replaceAll("-", "").replaceAll(":", "").replace(/\.\d{3}/, "");
  for (const event of events) {
    const description = [
      event.type === "production" ? "Aktivitas produksi" : "Jadwal publikasi",
      `Client: ${event.clientName}`,
      event.platform ? `Platform: ${event.platform}` : "",
      `PIC: ${event.picName}`,
      `Status: ${event.status}`,
      event.description ?? "",
    ].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.type}-${event.recordId}@babeagency.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Asia/Jakarta:${icsDate(event.startAt)}`,
      ...(event.endAt ? [`DTEND;TZID=Asia/Jakarta:${icsDate(event.endAt)}`] : []),
      `SUMMARY:${escapeIcs(event.title)}`,
      `DESCRIPTION:${escapeIcs(description)}`,
      `CATEGORIES:${event.type === "production" ? "PRODUCTION" : "PUBLICATION"}`,
      `STATUS:${event.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

function xml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function columnName(index) {
  let value = index + 1;
  let result = "";
  while (value > 0) {
    value--;
    result = String.fromCharCode(65 + value % 26) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

function worksheet(rows, filterRange = null) {
  const rowXml = rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((cell, columnIndex) => `<c r="${columnName(columnIndex)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${rows[0].map((_, index) => `<col min="${index + 1}" max="${index + 1}" width="${index < 3 ? 20 : 24}" customWidth="1"/>`).join("")}</cols><sheetData>${rowXml}</sheetData>${filterRange ? `<autoFilter ref="${filterRange}"/>` : ""}</worksheet>`;
}

export function buildCalendarXlsx(events, metadata = {}) {
  const rows = [columns.map(([header]) => header), ...events.map(event => columns.map(([, value]) => value(event)))];
  return createBrandedWorkbook([
    { name: "Aktivitas Kalender", rows, headerRow: 1, widths: [14, 13, 13, 25, 30, 28, 18, 18, 22, 28, 20, 42] },
    { name: "Informasi Ekspor", rows: [["BABE AGENCY", ""], ["Informasi ekspor", "Nilai"], ["Laporan", "Kalender Konten"], ["Client", metadata.clientName ?? "Semua client"], ["Rentang tanggal", metadata.dateRange ?? ""], ["Tanggal dibuat", metadata.generatedAt ?? ""], ["Jumlah aktivitas", events.length], ["Jumlah produksi", events.filter(event => event.type === "production").length], ["Jumlah publikasi", events.filter(event => event.type !== "production").length]], headerRow: 2, widths: [36, 42] },
  ], { title: "Kalender Konten", period: metadata.dateRange ?? "", client: metadata.clientName ?? "Semua client", generatedAt: metadata.generatedAt ?? new Date().toISOString() });
}

function svgText(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export async function buildCalendarPng(events, metadata = {}) {
  if (events.length > 120) throw new Error("PNG dibatasi 120 aktivitas. Gunakan PDF untuk ekspor yang lebih panjang.");
  const width = 1600;
  const [startValue, endValue] = (metadata.dateRange ?? "").split(" – ");
  const start = /^\d{4}-\d{2}-\d{2}$/.test(startValue ?? "") ? startValue : localParts(events[0]?.startAt ?? new Date().toISOString()).year + "-01-01";
  const end = /^\d{4}-\d{2}-\d{2}$/.test(endValue ?? "") ? endValue : start;
  const startDate = new Date(`${start}T00:00:00Z`);
  const leadingDays = (startDate.getUTCDay() + 6) % 7;
  startDate.setUTCDate(startDate.getUTCDate() - leadingDays);
  const endDate = new Date(`${end}T00:00:00Z`);
  endDate.setUTCDate(endDate.getUTCDate() + (6 - ((endDate.getUTCDay() + 6) % 7)));
  const weekCount = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 604_800_000) + 1);
  const height = 160 + weekCount * 190;
  const byDay = new Map();
  for (const event of events) {
    const startParts = localParts(event.startAt);
    const endParts = localParts(event.endAt ?? event.startAt);
    const firstDay = `${startParts.year}-${startParts.month}-${startParts.day}`;
    let lastDay = `${endParts.year}-${endParts.month}-${endParts.day}`;
    if (event.endAt && lastDay > firstDay && endParts.hour === "00" && endParts.minute === "00" && endParts.second === "00") {
      const endDateAtMidnight = new Date(`${lastDay}T00:00:00Z`);
      endDateAtMidnight.setUTCDate(endDateAtMidnight.getUTCDate() - 1);
      lastDay = endDateAtMidnight.toISOString().slice(0, 10);
    }
    const dayCursor = new Date(`${firstDay}T00:00:00Z`);
    while (dayCursor.toISOString().slice(0, 10) <= lastDay) {
      const day = dayCursor.toISOString().slice(0, 10);
      byDay.set(day, [...(byDay.get(day) ?? []), event]);
      dayCursor.setUTCDate(dayCursor.getUTCDate() + 1);
    }
  }
  const weekdays = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
  const cellWidth = 1472 / 7;
  const grid = weekdays.map((name, index) => `<text x="${64 + index * cellWidth + 8}" y="142" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#ffffff">${name}</text>`).join("");
  let cells = "";
  for (let week = 0; week < weekCount; week++) {
    for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
      const date = new Date(startDate);
      date.setUTCDate(date.getUTCDate() + week * 7 + dayIndex);
      const day = date.toISOString().slice(0, 10);
      const x = 64 + dayIndex * cellWidth;
      const y = 158 + week * 190;
      const dayEvents = byDay.get(day) ?? [];
      cells += `<rect x="${x}" y="${y}" width="${cellWidth}" height="184" fill="#fffefa" stroke="#dfe5dd"/><text x="${x + 8}" y="${y + 21}" font-family="Arial,sans-serif" font-size="14" font-weight="700" fill="#26372d">${Number(day.slice(8, 10))}</text>`;
      dayEvents.slice(0, 3).forEach((event, eventIndex) => {
        const eventY = y + 31 + eventIndex * 47;
        const color = event.type === "production" ? "#536f92" : "#a77a24";
        const label = `${displayTime(event.startAt)} · ${event.type === "production" ? "Produksi" : event.platform ?? "Publikasi"} · ${event.clientName}`;
        cells += `<rect x="${x + 6}" y="${eventY}" width="${cellWidth - 12}" height="42" rx="4" fill="#f6f7f3" stroke="#e1e6e0"/><rect x="${x + 6}" y="${eventY}" width="3" height="42" fill="${color}"/><text x="${x + 14}" y="${eventY + 15}" font-family="Arial,sans-serif" font-size="12" font-weight="700" fill="#26372d">${svgText(Array.from(event.title).slice(0, 28).join(""))}</text><text x="${x + 14}" y="${eventY + 32}" font-family="Arial,sans-serif" font-size="11" fill="#59655c">${svgText(label)}</text>`;
      });
      if (dayEvents.length > 3) cells += `<text x="${x + 8}" y="${y + 177}" font-family="Arial,sans-serif" font-size="11" font-weight="700" fill="#254c3e">+${dayEvents.length - 3} lainnya</text>`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#f5f3ed"/><rect width="100%" height="150" fill="#173e31"/><text x="64" y="42" font-family="Arial,sans-serif" font-size="16" font-weight="700" fill="#dbe5dc">BABE AGENCY</text><text x="64" y="82" font-family="Arial,sans-serif" font-size="30" font-weight="700" fill="#ffffff">Content Calendar</text><text x="64" y="108" font-family="Arial,sans-serif" font-size="15" fill="#e2ebe3">${svgText(`${metadata.clientName ?? "Semua client"} · ${metadata.dateRange ?? ""}`)}</text>${grid}${cells || `<text x="64" y="200" font-family="Arial,sans-serif" font-size="18" fill="#59655c">Tidak ada aktivitas pada rentang ini.</text>`}</svg>`;
  const image = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas ekspor PNG tidak tersedia.");
    context.drawImage(image, 0, 0);
    return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("File PNG gagal dibuat.")), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
