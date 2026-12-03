import { zipSync, strToU8 } from "fflate";

export const BABE_EXPORT_BRAND = Object.freeze({
  agencyName: "BABE AGENCY",
  colors: Object.freeze({ forest: "173E31", sage: "A8B9A5", ivory: "F7F5EF", charcoal: "26332D", line: "DCE3DC", white: "FFFFFF" }),
  font: "Aptos",
  footer: "BABE AGENCY · Dokumen dibuat dari BABE CONTENT STUDIO",
});

export function exportMetadata({ title, period = "", client = "", generatedAt = new Date(), brand = BABE_EXPORT_BRAND } = {}) {
  return { title, period, client, generatedAt: generatedAt instanceof Date ? generatedAt.toISOString() : String(generatedAt), brand };
}

export function formatIdr(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 2 }).format(amount);
}

export function csvCell(value) {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+@\-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** @param {{ title: string, period?: string, client?: string, generatedAt?: Date | string, generatedAtLabel?: string, summary?: any[][], columns: any[], rows: any[][], tableTitle?: string, note?: string }} options */
export function buildPresentationCsv({ title, period = "", client = "", generatedAt = new Date(), generatedAtLabel = "Tanggal ekspor", summary = [], columns, rows, tableTitle = "", note = "" }) {
  const width = columns.length;
  for (const row of [...summary, ...rows]) {
    if (row.length > width) throw new Error("CSV row has more cells than its header.");
  }
  const padded = row => [...row, ...Array(Math.max(0, width - row.length)).fill("")];
  const records = [
    [BABE_EXPORT_BRAND.agencyName],
    ["Dokumen", title],
    ...(period ? [["Periode", period]] : []),
    ...(client ? [["Client", client]] : []),
    [generatedAtLabel, generatedAt instanceof Date ? generatedAt.toISOString() : String(generatedAt)],
    ...(summary.length ? [[], ["Ringkasan"], ...summary] : []),
    [], ...(tableTitle ? [[tableTitle], []] : []), columns,
    ...rows,
    ...(note ? [[], ["Catatan", note]] : []),
  ];
  return `\uFEFF${records.map(row => padded(row).map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function xml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

function excelColumn(index) {
  let result = "";
  for (let value = index + 1; value; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + (value - 1) % 26) + result;
  return result;
}

function sheetXml(rows, { headerRow = 1, headerRows = [], numericColumns = [], widths = [], freezeRows = headerRow, autoFilter = true, footer = BABE_EXPORT_BRAND.footer } = {}) {
  const maxColumns = Math.max(1, ...rows.map(row => row.length));
  const lastColumn = excelColumn(maxColumns - 1);
  const headerRowSet = new Set([headerRow, ...headerRows]);
  const body = rows.map((row, rowIndex) => {
    const header = headerRowSet.has(rowIndex + 1);
    const height = rowIndex === 0 ? 30 : header ? 28 : Math.min(120, Math.max(24, ...row.map((value, index) => {
      const width = Math.max(8, widths[index] ?? 22);
      const lines = String(value ?? "").split(/\r?\n/).reduce((total, line) => total + Math.max(1, Math.ceil(line.length / (width * 1.05))), 0);
      return lines * 15 + 8;
    })));
    return `<row r="${rowIndex + 1}" ht="${height}" customHeight="1">${row.map((value, columnIndex) => {
    const ref = `${excelColumn(columnIndex)}${rowIndex + 1}`;
    const text = String(value ?? "");
    const style = header ? 1 : rowIndex === 0 ? 2 : rowIndex % 2 ? 3 : 4;
    const styleAttribute = ` s="${style}"`;
    if (numericColumns.includes(columnIndex) && /^-?\d+(?:\.\d{1,2})?$/.test(text) && text.replace(/[-.]/g, "").length <= 15) return `<c r="${ref}"${styleAttribute}><v>${text}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${styleAttribute}><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
  }).join("")}</row>`;
  }).join("");
  const cols = Array.from({ length: maxColumns }, (_, index) => `<col min="${index + 1}" max="${index + 1}" width="${widths[index] ?? 22}" customWidth="1"/>`).join("");
  const filter = autoFilter && rows.length > headerRow ? `<autoFilter ref="A${headerRow}:${lastColumn}${rows.length}"/>` : "";
  const pane = freezeRows > 0 ? `<pane ySplit="${freezeRows}" topLeftCell="A${freezeRows + 1}" activePane="bottomLeft" state="frozen"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="24"/><cols>${cols}</cols><sheetData>${body}</sheetData>${filter}<printOptions horizontalCentered="0"/><pageMargins left="0.35" right="0.35" top="0.55" bottom="0.55" header="0.2" footer="0.25"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddFooter>&amp;L${xml(footer)}&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter></worksheet>`;
}

export function createBrandedWorkbook(sheets, metadata = {}) {
  const names = sheets.filter(sheet => sheet.rows.length).slice(0, 10);
  if (!names.length) throw new Error("At least one populated worksheet is required.");
  const safeSheets = names.map(sheet => ({ ...sheet, rows: sheet.rows, headerRow: sheet.headerRow ?? 1 }));
  const files = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${safeSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${safeSheets.map((sheet, i) => `<sheet name="${xml(sheet.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safeSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="${BABE_EXPORT_BRAND.font}"/><color rgb="FF26332D"/></font><font><b/><sz val="11"/><name val="${BABE_EXPORT_BRAND.font}"/><color rgb="FFFFFFFF"/></font><font><b/><sz val="17"/><name val="${BABE_EXPORT_BRAND.font}"/><color rgb="FF${BABE_EXPORT_BRAND.colors.forest}"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${BABE_EXPORT_BRAND.colors.forest}"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF${BABE_EXPORT_BRAND.colors.sage}"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F4EF"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF${BABE_EXPORT_BRAND.colors.line}"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`),
  };
  safeSheets.forEach((sheet, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet.rows, { ...sheet, footer: metadata.footer ?? BABE_EXPORT_BRAND.footer })); });
  return zipSync(files, { level: 6 });
}
