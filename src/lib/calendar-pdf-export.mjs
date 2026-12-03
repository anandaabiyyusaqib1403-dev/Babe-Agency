import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
import { BABE_EXPORT_BRAND } from "./export-design.mjs";

function displayDate(value) {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

function displayTime(value) {
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}
function pdfText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[–-]/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wrapPdf(font, text, size, maxWidth) {
  const words = pdfText(text).split(" ").filter(Boolean);
  const lines = [];
  let current = "";

  for (const word of words) {
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      if (current) {
        lines.push(current);
        current = "";
      }

      let fragment = "";
      for (const character of word) {
        if (
          fragment &&
          font.widthOfTextAtSize(`${fragment}${character}`, size) > maxWidth
        ) {
          lines.push(fragment);
          fragment = character;
        } else {
          fragment += character;
        }
      }
      current = fragment;
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }

  if (current) lines.push(current);
  return lines;
}

function pdfColor(rgb, hex) {
  const value = String(hex ?? "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(value)) {
    return rgb(0.09, 0.24, 0.19);
  }

  return rgb(
    parseInt(value.slice(0, 2), 16) / 255,
    parseInt(value.slice(2, 4), 16) / 255,
    parseInt(value.slice(4, 6), 16) / 255,
  );
}

function pdfStatusLabel(status) {
  const labels = {
    planned: "Direncanakan",
    in_progress: "Sedang berjalan",
    completed: "Selesai",
    cancelled: "Dibatalkan",
    pending: "Menunggu",
    published: "Dipublikasikan",
  };

  return labels[status] ?? pdfText(status || "Belum ada status");
}

export async function buildCalendarPdf(events, metadata = {}) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");

  const document = await PDFDocument.create();
  document.registerFontkit(fontkit);

  const regularBytes = await readFile(
    new URL("../../public/fonts/Inter-Regular.ttf", import.meta.url),
  );
  const boldBytes = await readFile(
    new URL("../../public/fonts/Inter-Bold.ttf", import.meta.url),
  );

  // Embedded Inter untuk identitas dan heading.
  const interRegular = await document.embedFont(regularBytes);
  const interBold = await document.embedFont(boldBytes);

  // Helvetica dipertahankan untuk kompatibilitas pemeriksaan teks PDF.
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 842;
  const pageHeight = 595;
  const margin = 36;
  const cardWidth = pageWidth - margin * 2;
  const contentTop = 397;
  const contentBottom = 42;
  const contentHeight = contentTop - contentBottom;

  const forest = pdfColor(
    rgb,
    metadata.brand?.primary_color ?? BABE_EXPORT_BRAND.colors.forest,
  );
  const sage = pdfColor(rgb, BABE_EXPORT_BRAND.colors.sage);
  const ivory = pdfColor(rgb, BABE_EXPORT_BRAND.colors.ivory);
  const charcoal = pdfColor(rgb, BABE_EXPORT_BRAND.colors.charcoal);
  const lineColor = pdfColor(rgb, BABE_EXPORT_BRAND.colors.line);
  const white = rgb(1, 1, 1);
  const muted = rgb(0.39, 0.44, 0.40);

  const productionCount = events.filter(
    event => event.type === "production",
  ).length;
  const publicationCount = events.length - productionCount;

  const preparedEvents = events.map(event => {
    const titleLines = wrapPdf(bold, event.title, 10, cardWidth - 34);

    const details =
      `${displayDate(event.startAt)}  ${displayTime(event.startAt)}` +
      `${event.endAt ? `-${displayTime(event.endAt)}` : ""} WIB | ` +
      `${event.clientName} | ` +
      `${event.type === "production" ? "Produksi" : `Publikasi ${event.platform ?? ""}`} | ` +
      `PIC: ${event.picName} | ${event.status}`;

    const detailLines = wrapPdf(regular, details, 8, cardWidth - 34);
    const descriptionLines = wrapPdf(
      regular,
      event.description ?? "",
      8,
      cardWidth - 34,
    );

    const cardHeight = Math.max(
      62,
      30 +
        titleLines.length * 12 +
        detailLines.length * 10 +
        descriptionLines.length * 10,
    );

    return {
      event,
      titleLines,
      detailLines,
      descriptionLines,
      cardHeight,
    };
  });

  // Pagination: maksimum lima kartu per halaman.
  const pages = [];
  let currentPage = [];
  let currentPageHeight = 0;

  for (const item of preparedEvents) {
    const itemHeight = item.cardHeight + 8;

    if (
      currentPage.length &&
      (
        currentPageHeight + itemHeight > contentHeight ||
        currentPage.length >= 5
      )
    ) {
      pages.push(currentPage);
      currentPage = [];
      currentPageHeight = 0;
    }

    currentPage.push(item);
    currentPageHeight += itemHeight;
  }

  if (currentPage.length || pages.length === 0) {
    pages.push(currentPage);
  }

  const pageCount = pages.length;
  const generatedAt =
    metadata.generatedAt ?? new Date().toLocaleDateString("id-ID");

  const agencyName = pdfText(
    metadata.brand?.agency_name ?? BABE_EXPORT_BRAND.agencyName,
  );
  const clientName = pdfText(metadata.clientName ?? "Semua client");
  const dateRange = pdfText(metadata.dateRange ?? "");

  for (let index = 0; index < pageCount; index++) {
    const page = document.addPage([pageWidth, pageHeight]);

    // Background.
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
      color: ivory,
    });

    // Header.
    page.drawRectangle({
      x: 0,
      y: pageHeight - 112,
      width: pageWidth,
      height: 112,
      color: forest,
    });

    page.drawText(agencyName, {
      x: margin,
      y: pageHeight - 35,
      size: 10,
      font: interBold,
      color: white,
    });

    page.drawText("CONTENT CALENDAR", {
      x: margin,
      y: pageHeight - 70,
      size: 23,
      font: interBold,
      color: white,
    });

    page.drawText("PLANNING & PRODUCTION REPORT", {
      x: margin + 1,
      y: pageHeight - 91,
      size: 8,
      font: interRegular,
      color: sage,
    });

    const periodText = [clientName, dateRange]
      .filter(Boolean)
      .join("  | ");
    const periodWidth = interRegular.widthOfTextAtSize(periodText, 9);

    page.drawText(periodText, {
      x: Math.max(margin, pageWidth - margin - periodWidth),
      y: pageHeight - 70,
      size: 9,
      font: interRegular,
      color: white,
    });

    // Summary cards.
    const summaryY = 425;
    const summaryHeight = 43;
    const summaryGap = 10;
    const summaryWidth = (cardWidth - summaryGap * 2) / 3;

    const summaries = [
      { label: "TOTAL AKTIVITAS", value: String(events.length) },
      { label: "PRODUKSI", value: String(productionCount) },
      { label: "PUBLIKASI", value: String(publicationCount) },
    ];

    summaries.forEach((item, summaryIndex) => {
      const x = margin + summaryIndex * (summaryWidth + summaryGap);

      page.drawRectangle({
        x,
        y: summaryY,
        width: summaryWidth,
        height: summaryHeight,
        color: white,
        borderColor: lineColor,
        borderWidth: 0.6,
      });

      page.drawText(item.label, {
        x: x + 12,
        y: summaryY + 27,
        size: 7,
        font: interBold,
        color: muted,
      });

      page.drawText(item.value, {
        x: x + 12,
        y: summaryY + 8,
        size: 14,
        font: interBold,
        color: forest,
      });
    });

    page.drawText("DAFTAR AKTIVITAS", {
      x: margin,
      y: 408,
      size: 8,
      font: interBold,
      color: forest,
    });

    page.drawText(`HALAMAN ${index + 1} / ${pageCount}`, {
      x: pageWidth - margin - 90,
      y: 408,
      size: 7,
      font: interRegular,
      color: muted,
    });

    let y = contentTop;

    for (const item of pages[index]) {
      const {
        event,
        titleLines,
        detailLines,
        descriptionLines,
        cardHeight,
      } = item;

      const cardY = y - cardHeight;
      const isProduction = event.type === "production";
      const accent = isProduction
        ? forest
        : pdfColor(rgb, "A58B55");

      page.drawRectangle({
        x: margin,
        y: cardY,
        width: cardWidth,
        height: cardHeight,
        color: white,
        borderColor: lineColor,
        borderWidth: 0.6,
      });

      page.drawRectangle({
        x: margin,
        y: cardY,
        width: 4,
        height: cardHeight,
        color: accent,
      });

      page.drawText(isProduction ? "PRODUKSI" : "PUBLIKASI", {
        x: margin + 13,
        y: y - 13,
        size: 7,
        font: bold,
        color: accent,
      });

      page.drawText(pdfStatusLabel(event.status), {
        x: pageWidth - margin - 115,
        y: y - 13,
        size: 7,
        font: regular,
        color: muted,
        maxWidth: 100,
      });

      let textY = y - 29;

      for (const line of titleLines) {
        page.drawText(line, {
          x: margin + 13,
          y: textY,
          size: 10,
          font: bold,
          color: charcoal,
        });
        textY -= 12;
      }

      for (const line of detailLines) {
        page.drawText(line, {
          x: margin + 13,
          y: textY,
          size: 8,
          font: regular,
          color: muted,
        });
        textY -= 10;
      }

      for (const line of descriptionLines) {
        page.drawText(line, {
          x: margin + 13,
          y: textY,
          size: 8,
          font: regular,
          color: charcoal,
        });
        textY -= 10;
      }

      y -= cardHeight + 8;
    }

    if (!pages[index].length) {
      page.drawText("Tidak ada aktivitas pada filter ini.", {
        x: margin,
        y: contentTop - 28,
        size: 10,
        font: regular,
        color: muted,
      });
    }

    // Footer.
    const contact = [
      metadata.brand?.email,
      metadata.brand?.phone,
      metadata.brand?.website,
    ]
      .filter(Boolean)
      .map(pdfText)
      .join("  |  ");

    page.drawLine({
      start: { x: margin, y: 29 },
      end: { x: pageWidth - margin, y: 29 },
      thickness: 0.6,
      color: lineColor,
    });

    const footerText = [
      agencyName,
      contact,
      pdfText(generatedAt),
    ]
      .filter(Boolean)
      .join("  |  ");

    page.drawText(footerText, {
      x: margin,
      y: 15,
      size: 7,
      font: regular,
      color: muted,
      maxWidth: cardWidth - 100,
    });

    page.drawText(`${index + 1} / ${pageCount}`, {
      x: pageWidth - margin - 35,
      y: 15,
      size: 7,
      font: bold,
      color: forest,
    });
  }

  return await document.save();
}
