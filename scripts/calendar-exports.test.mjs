import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument, decodePDFRawStream } from "pdf-lib";
import {
  buildCalendarCsv,
  buildCalendarIcs,
  buildCalendarPng,
  buildCalendarXlsx,
} from "../src/lib/calendar-export.mjs";
import { buildCalendarPdf } from "../src/lib/calendar-pdf-export.mjs";
import { deduplicateCalendarEvents } from "../src/lib/calendar-event-utils.mjs";

const sample = {
  id: "production:task-001",
  type: "production",
  recordId: "task-001",
  contentId: "content-001",
  clientId: "client-001",
  clientName: "Kopi, Pagi",
  title: "Naskah \"Pagi\" - Revisi",
  contentTitle: "Kampanye kopi",
  contentType: "Reels",
  platform: "Instagram",
  description: "Baris satu\nBaris dua; selesai",
  startAt: "2026-11-09T02:00:00.000Z",
  endAt: "2026-11-09T03:30:00.000Z",
  picName: "Ayu",
  collaboratorNames: ["Bima", "Sari"],
  status: "in_progress",
  priority: "high",
  approvalStatus: null,
  taskCode: "WK-001",
};

function pdfDrawnText(pdf) {
  const streams = pdf.getPages().flatMap(page => page.node.Contents().asArray().map(reference => {
    const stream = pdf.context.lookup(reference);
    return Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
  }));
  return streams.flatMap(stream => [...stream.matchAll(/<([0-9A-F]+)> Tj/g)].map(([, hex]) => Buffer.from(hex, "hex").toString("latin1")));
}

test("CSV keeps Indonesian UTF-8 and quotes embedded delimiters", () => {
  const csv = buildCalendarCsv([sample]);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.match(csv, /\"Kopi, Pagi\"/);
  assert.match(csv, /\"Naskah \"\"Pagi\"\" - Revisi\"/);
  assert.match(csv, /\"Baris satu\nBaris dua; selesai\"/);
  assert.match(csv, /"2026-11-09","09:00","10:30"/);
});

test("PNG export parses the selected date range and renders readable separators", async () => {
  const previousImage = globalThis.Image;
  const previousDocument = globalThis.document;
  const previousCreateObjectURL = URL.createObjectURL;
  const previousRevokeObjectURL = URL.revokeObjectURL;
  let svgPromise = Promise.resolve("");

  globalThis.Image = class {
    async decode() {}
  };
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ drawImage() {} }),
      toBlob: callback => callback(new Blob(["png"], { type: "image/png" })),
    }),
  };
  URL.createObjectURL = blob => {
    svgPromise = blob.text();
    return "blob:calendar-export-test";
  };
  URL.revokeObjectURL = () => {};

  try {
    await buildCalendarPng([sample], {
      dateRange: "2026-11-02 – 2026-11-29",
      clientName: sample.clientName,
    });
    const svg = await svgPromise;

    assert.match(svg, /viewBox="0 0 1600 1110"/);
    assert.match(svg, /Kopi, Pagi · 2026-11-02 – 2026-11-29/);
    assert.match(svg, /09\.00 · Produksi · Kopi, Pagi/);
  } finally {
    if (previousImage) globalThis.Image = previousImage;
    else delete globalThis.Image;
    if (previousDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
    URL.createObjectURL = previousCreateObjectURL;
    URL.revokeObjectURL = previousRevokeObjectURL;
  }
});

test("CSV neutralizes spreadsheet formula prefixes in untrusted event text", () => {
  const csv = buildCalendarCsv([{ ...sample, title: "=HYPERLINK(\"https://example.test\")" }]);
  assert.match(csv, /'=HYPERLINK\(""https:\/\/example\.test""\)/);
});

test("ICS includes stable identity, Jakarta timezone, escaped content and folded lines", () => {
  const ics = buildCalendarIcs([sample], new Date("2026-11-09T00:00:00.000Z"));
  assert.match(ics, /TZID:Asia\/Jakarta/);
  assert.match(ics, /DTSTART;TZID=Asia\/Jakarta:20261109T090000/);
  assert.match(ics, /DTEND;TZID=Asia\/Jakarta:20261109T103000/);
  assert.match(ics, /UID:production-task-001@babeagency\.local/);
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(unfolded, /SUMMARY:Naskah \"Pagi\"/);
  assert.match(unfolded, /DESCRIPTION:Aktivitas produksi\\nClient: Kopi\\, Pagi/);
  assert.ok(ics.split("\r\n").filter(Boolean).every(line => Buffer.byteLength(line, "utf8") <= 75));
});

test("XLSX is a readable branded two-sheet workbook with frozen header and filter", () => {
  const workbook = unzipSync(buildCalendarXlsx([sample], { clientName: sample.clientName, dateRange: "2026-11-09" }));
  const contentTypes = strFromU8(workbook["[Content_Types].xml"]);
  const sheet = strFromU8(workbook["xl/worksheets/sheet1.xml"]);
  const infoSheet = strFromU8(workbook["xl/worksheets/sheet2.xml"]);
  assert.match(contentTypes, /spreadsheetml\.sheet\.main\+xml/);
  assert.match(strFromU8(workbook["xl/styles.xml"]), /173E31/);
  assert.match(sheet, /<pane ySplit="1" topLeftCell="A2"/);
  assert.match(sheet, /<autoFilter ref="A1:L2"/);
  assert.match(sheet, /Naskah &quot;Pagi&quot; - Revisi/);
  assert.match(infoSheet, /Kopi, Pagi/);
  assert.match(infoSheet, /BABE AGENCY/);
});

test("PDF opens as A4 landscape and adds pages instead of shrinking a long export", async () => {
  const bytes = await buildCalendarPdf(Array.from({ length: 7 }, (_, index) => ({ ...sample, id: `production-${index}`, recordId: `task-${index}`, title: `Aktivitas ${index + 1}` })), { dateRange: "2026-11-09" });
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(), 2);
  const { width, height } = pdf.getPage(0).getSize();
  assert.ok(width > height);
  assert.ok(Math.abs(width - 842) < 1);
  assert.ok(Math.abs(height - 595) < 1);
});

test("PDF converts valid typographic punctuation without losing separators", async () => {
  const pdf = await PDFDocument.load(await buildCalendarPdf([{
    ...sample,
    title: "Naskah “Pagi” - Revisi",
  }]));

  assert.ok(pdfDrawnText(pdf).includes('Naskah "Pagi" - Revisi'));
});

test("calendar export deduplicates repeated IDs but preserves distinct matching activities", () => {
  const activity = {
    ...sample,
    title: "Identifikasi Target Pelanggan & Karakter Brand",
    clientName: "Azmi",
    picName: "Ananda Abiyyu Saqib",
    status: "planned",
    startAt: "2026-11-09T17:00:00.000Z",
    endAt: "2026-11-09T17:00:00.000Z",
  };
  const result = deduplicateCalendarEvents([
    { ...activity, id: "production:task-1", recordId: "task-1" },
    { ...activity, id: "production:task-1", recordId: "task-1" },
    { ...activity, id: "production:task-2", recordId: "task-2" },
  ]);

  assert.equal(result.duplicateCount, 1);
  assert.deepEqual(result.events.map(event => event.id), ["production:task-1", "production:task-2"]);
});

test("PDF preserves identical activities with separate IDs and source midnight times", async () => {
  const activity = {
    ...sample,
    title: "Identifikasi Target Pelanggan & Karakter Brand",
    clientName: "Azmi",
    picName: "Ananda Abiyyu Saqib",
    status: "planned",
    startAt: "2026-11-09T17:00:00.000Z",
    endAt: "2026-11-09T17:00:00.000Z",
  };
  const { events } = deduplicateCalendarEvents([
    { ...activity, id: "production:task-1", recordId: "task-1" },
    { ...activity, id: "production:task-2", recordId: "task-2" },
  ]);
  const pdf = await PDFDocument.load(await buildCalendarPdf(events, { dateRange: "2026-11-10" }));
  const drawnText = pdfDrawnText(pdf);

  assert.equal(drawnText.filter(text => text === "Identifikasi Target Pelanggan & Karakter Brand").length, 2);
  assert.equal(drawnText.filter(text => text.includes("00.00-00.00 WIB | Azmi")).length, 2);
});

test("PDF wraps long content instead of truncating its ending", async () => {
  const descriptionEnd = "DESKRIPSI_AKHIR_TETAP_TERCETAK";
  const event = { ...sample, description: `${"Informasi kampanye ".repeat(120)}${descriptionEnd}` };
  const pdf = await PDFDocument.load(await buildCalendarPdf([event]));

  assert.ok(pdfDrawnText(pdf).some(text => text.includes(descriptionEnd)));
});
