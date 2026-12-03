export type ClientFormFields = {
  client_name: string;
  brand_name: string;
  contact_person: string;
  email: string;
  phone: string;
  address: string;
  industry: string;
  status: "lead" | "active" | "inactive" | "archived";
  notes: string;
};

export function parseClientFormFields(fields: Record<string, unknown>):
  | { success: true; data: ClientFormFields }
  | { success: false; error: unknown };

export function normalizeClientPhone(value: string): { phone: string | null; valid: boolean };
