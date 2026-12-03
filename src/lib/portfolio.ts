import type { ClientBrandSocialAccount } from "./client-brand-profile";

export const portfolioCategories = ['Photography', 'Videography', 'Social Media Content', 'Campaign', 'Graphic Design', 'Branding', 'Other Projects'] as const;
export type Media = { id: string; name: string; mime_type: string; drive_file_id: string | null };
export type PortfolioItem = { id: string; title: string; description: string; category: string; project_id: string | null; content_id: string | null; completed_on: string | null; platform: string; publication_status: string; document_ids: string[]; featured: boolean; sort_order: number; archived_at: string | null };
export type PortfolioProject = { id: string; name: string; description: string; objective: string; concept: string; deliverables: string; starts_on: string | null; ends_on: string | null; archived_at: string | null };
export type PortfolioProfile = {
  description: string;
  services: string[];
  colors: string[];
  typography: string;
  visual_direction: string;
  links: string[];
  references_text: string;
  logo_document_id: string | null;
  cover_document_id: string | null;
  tagline: string;
  website: string;
  whatsapp: string;
  city: string;
  province: string;
  country: string;
  social_accounts: ClientBrandSocialAccount[];
  heading_font: string;
  body_font: string;
  typography_notes: string;
};
export const portfolioDate = (value: string | null) => value ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' }).format(new Date(`${value.slice(0,10)}T00:00:00+07:00`)) : 'Belum ditentukan';
