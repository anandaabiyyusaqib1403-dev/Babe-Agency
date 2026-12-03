import { z } from "zod";

const clientFormSchema = z.object({
  client_name: z.string().trim().min(2).max(120),
  brand_name: z.string().trim().min(2).max(120),
  contact_person: z.string().trim().max(120),
  email: z.string().trim().max(254).pipe(z.union([z.literal(""), z.string().email()])),
  phone: z.string().trim().max(40),
  address: z.string().trim().max(500),
  industry: z.string().trim().max(100),
  status: z.enum(["lead", "active", "inactive", "archived"]),
  notes: z.string().trim().max(4000),
});

export function parseClientFormFields(fields) {
  return clientFormSchema.safeParse(fields);
}

export function normalizeClientPhone(value) {
  const phone = value.replace(/[\s().-]/g, "");
  return { phone: phone || null, valid: !phone || /^\+?[0-9]{7,15}$/.test(phone) };
}
