import { z } from "zod";

export const MAX_INVOICE_SIGNATURE_FILE_BYTES = 256 * 1024;

export const invoiceSignatureImageSchema = z.object({
  mime_type: z.enum(["image/png", "image/jpeg"]),
  data: z.string()
    .min(4)
    .max(350_000)
    .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
}).strict();

export type InvoiceSignatureImage = z.infer<typeof invoiceSignatureImageSchema>;

export function invoiceSignatureImageDataUrl(image: InvoiceSignatureImage): string {
  return `data:${image.mime_type};base64,${image.data}`;
}
