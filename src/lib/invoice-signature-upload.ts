import {
  invoiceSignatureImageSchema,
  MAX_INVOICE_SIGNATURE_FILE_BYTES,
  type InvoiceSignatureImage,
} from "./invoice-signature.ts";

export { MAX_INVOICE_SIGNATURE_FILE_BYTES } from "./invoice-signature.ts";
const MAX_INVOICE_SIGNATURE_PIXELS = 2_000_000;
const MAX_INVOICE_SIGNATURE_DIMENSION = 4096;

export class InvoiceSignatureFileError extends Error {
  readonly code: "invoice_signature_file_invalid" | "invoice_signature_file_too_large" | "invoice_signature_file_type_not_supported";

  constructor(code: "invoice_signature_file_invalid" | "invoice_signature_file_too_large" | "invoice_signature_file_type_not_supported") {
    super(code);
    this.name = "InvoiceSignatureFileError";
    this.code = code;
  }
}

function invalidFile(): never {
  throw new InvoiceSignatureFileError("invoice_signature_file_invalid");
}

function validateDimensions(width: number, height: number) {
  if (
    width < 1 ||
    height < 1 ||
    width > MAX_INVOICE_SIGNATURE_DIMENSION ||
    height > MAX_INVOICE_SIGNATURE_DIMENSION ||
    width * height > MAX_INVOICE_SIGNATURE_PIXELS
  ) {
    invalidFile();
  }
}

function pngCrc32(bytes: Buffer, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let index = start; index < end; index += 1) {
    crc ^= bytes[index];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngDimensions(bytes: Buffer): { width: number; height: number } {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(signature)) invalidFile();

  let offset = 8;
  let chunkCount = 0;
  let width = 0;
  let height = 0;
  let hasImageData = false;
  let hasEnd = false;

  while (offset + 12 <= bytes.length && chunkCount < 1024) {
    const chunkLength = bytes.readUInt32BE(offset);
    const chunkType = bytes.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const crcOffset = dataStart + chunkLength;
    const chunkEnd = crcOffset + 4;
    if (chunkEnd > bytes.length) invalidFile();
    if (bytes.readUInt32BE(crcOffset) !== pngCrc32(bytes, offset + 4, crcOffset)) invalidFile();

    if (chunkCount === 0) {
      if (chunkType !== "IHDR" || chunkLength !== 13) invalidFile();
      width = bytes.readUInt32BE(dataStart);
      height = bytes.readUInt32BE(dataStart + 4);
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const supportedDepths: Record<number, number[]> = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16],
      };
      if (
        !supportedDepths[colorType]?.includes(bitDepth) ||
        bytes[dataStart + 10] !== 0 ||
        bytes[dataStart + 11] !== 0 ||
        bytes[dataStart + 12] > 1
      ) invalidFile();
      validateDimensions(width, height);
    } else if (chunkType === "IHDR") {
      invalidFile();
    }

    if (chunkType === "IDAT" && chunkLength > 0) hasImageData = true;
    if (chunkType === "IEND") {
      if (chunkLength !== 0 || chunkEnd !== bytes.length) invalidFile();
      hasEnd = true;
      break;
    }

    offset = chunkEnd;
    chunkCount += 1;
  }

  if (!hasEnd || !hasImageData) invalidFile();
  return { width, height };
}

const jpegFrameMarkers = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7,
  0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function jpegDimensions(bytes: Buffer): { width: number; height: number } {
  if (
    bytes.length < 12 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[bytes.length - 2] !== 0xff ||
    bytes[bytes.length - 1] !== 0xd9
  ) invalidFile();

  let offset = 2;
  let dimensions: { width: number; height: number } | null = null;
  let foundScan = false;

  while (offset < bytes.length - 2) {
    if (bytes[offset] !== 0xff) invalidFile();
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    offset += 1;

    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (offset + 2 > bytes.length) invalidFile();

    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) invalidFile();

    if (jpegFrameMarkers.has(marker)) {
      if (segmentLength < 8) invalidFile();
      if (bytes[offset + 2] !== 8 && bytes[offset + 2] !== 12) invalidFile();
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      const componentCount = bytes[offset + 7];
      if (segmentLength < 8 + componentCount * 3) invalidFile();
      dimensions = { width, height };
      validateDimensions(width, height);
    }

    if (marker === 0xda) {
      if (!dimensions || segmentLength < 6) invalidFile();
      if (offset + segmentLength >= bytes.length - 2) invalidFile();
      foundScan = true;
      break;
    }
    offset += segmentLength;
  }

  if (!dimensions || !foundScan) invalidFile();
  return dimensions;
}

export async function encodeInvoiceSignatureFile(file: File): Promise<InvoiceSignatureImage> {
  if (file.size > MAX_INVOICE_SIGNATURE_FILE_BYTES) {
    throw new InvoiceSignatureFileError("invoice_signature_file_too_large");
  }
  if (file.type !== "image/png" && file.type !== "image/jpeg") {
    throw new InvoiceSignatureFileError("invoice_signature_file_type_not_supported");
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeType = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    ? "image/png"
    : bytes[0] === 0xff && bytes[1] === 0xd8
      ? "image/jpeg"
      : null;

  if (!mimeType || mimeType !== file.type) invalidFile();
  if (mimeType === "image/png") pngDimensions(bytes);
  else jpegDimensions(bytes);

  return invoiceSignatureImageSchema.parse({
    mime_type: mimeType,
    data: bytes.toString("base64"),
  });
}
