import { z } from "zod";
import {
  DEFAULT_BRAND_COLORS,
  normalizeBrandHex,
} from "./brand-portfolio.ts";

export const MAX_BRAND_ASSET_BYTES = 5 * 1024 * 1024;
export const BRAND_ASSET_ACCEPT = "image/jpeg,image/png,image/webp";
export const brandSocialPlatforms = [
  "Instagram",
  "TikTok",
  "Facebook",
  "YouTube",
  "LinkedIn",
  "Website",
  "Other",
] as const;

export const brandAssetTypes = [
  "primary_logo",
  "secondary_logo",
  "monochrome_logo",
  "favicon",
  "cover",
  "profile_image",
  "additional",
] as const;

export type BrandAssetType = typeof brandAssetTypes[number];

export const clientBrandAssetSchema = z.object({
  id: z.string().uuid(),
  client_id: z.string().uuid(),
  asset_type: z.enum(brandAssetTypes),
  storage_path: z.string(),
  file_name: z.string(),
  mime_type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size_bytes: z.number().int().positive(),
  status: z.enum(["active", "deleting"]),
  created_at: z.string(),
});

export type ClientBrandAsset = z.infer<typeof clientBrandAssetSchema>;

function isHttpUrl(value: string) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const optionalHttpUrl = z.string().trim().max(2048).refine(isHttpUrl);
export const clientBrandSocialAccountsSchema = z.array(z.object({
  id: z.string().uuid(),
  platform: z.enum(brandSocialPlatforms),
  otherPlatform: z.string().trim().max(80),
  username: z.string().trim().max(120),
  url: optionalHttpUrl,
  followers: z.number().int().min(0).max(100_000_000).nullable(),
  notes: z.string().trim().max(500),
  isActive: z.boolean(),
}).superRefine((account, context) => {
  if (account.platform === "Other" && !account.otherPlatform) {
    context.addIssue({
      code: "custom",
      path: ["otherPlatform"],
      message: "Nama platform wajib diisi.",
    });
  }
})).max(60);

export type ClientBrandSocialAccount = z.infer<typeof clientBrandSocialAccountsSchema>[number];

export const clientBrandProfileSchema = z.object({
  client: z.object({
    brandName: z.string().trim().min(1).max(160),
    industry: z.string().trim().max(120),
    email: z.string().trim().max(254).email().or(z.literal("")),
    phone: z.string().trim().max(80),
    address: z.string().trim().max(500),
    contactPerson: z.string().trim().max(160),
  }),
  profile: z.object({
    tagline: z.string().trim().max(240),
    website: optionalHttpUrl,
    whatsapp: z.string().trim().max(80),
    city: z.string().trim().max(120),
    province: z.string().trim().max(120),
    country: z.string().trim().max(120),
    description: z.string().trim().max(4000),
    services: z.array(z.string().trim().min(1).max(120)).max(30),
    colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).max(12),
    headingFont: z.string().trim().max(120),
    bodyFont: z.string().trim().max(120),
    typographyNotes: z.string().trim().max(2000),
    socialAccounts: clientBrandSocialAccountsSchema,
  }),
  brief: z.object({
    positioning: z.string().trim().max(4000),
    targetAudience: z.string().trim().max(4000),
    usp: z.string().trim().max(4000),
    toneOfVoice: z.string().trim().max(1000),
    visualDirection: z.string().trim().max(4000),
    competitors: z.array(z.string().trim().min(1).max(300)).max(30),
  }),
});

export type ClientBrandProfileData = z.infer<typeof clientBrandProfileSchema>;

export function getInitialClientBrandProfileData(
  data: ClientBrandProfileData,
): ClientBrandProfileData {
  return {
    client: { ...data.client },
    profile: {
      ...data.profile,
      country: data.profile.country || "Indonesia",
      services: [...data.profile.services],
      colors: data.profile.colors.length ? [...data.profile.colors] : [...DEFAULT_BRAND_COLORS],
      socialAccounts: data.profile.socialAccounts.map(account => ({ ...account })),
    },
    brief: {
      ...data.brief,
      competitors: [...data.brief.competitors],
    },
  };
}

export function normalizeClientBrandProfileData(
  data: ClientBrandProfileData,
): ClientBrandProfileData {
  return {
    client: {
      brandName: data.client.brandName.trim(),
      industry: data.client.industry.trim(),
      email: data.client.email.trim(),
      phone: data.client.phone.trim(),
      address: data.client.address.trim(),
      contactPerson: data.client.contactPerson.trim(),
    },
    profile: {
      tagline: data.profile.tagline.trim(),
      website: data.profile.website.trim(),
      whatsapp: data.profile.whatsapp.trim(),
      city: data.profile.city.trim(),
      province: data.profile.province.trim(),
      country: data.profile.country.trim(),
      description: data.profile.description.trim(),
      services: data.profile.services.map(service => service.trim()).filter(Boolean),
      colors: data.profile.colors.map(color => normalizeBrandHex(color.trim())),
      headingFont: data.profile.headingFont.trim(),
      bodyFont: data.profile.bodyFont.trim(),
      typographyNotes: data.profile.typographyNotes.trim(),
      socialAccounts: data.profile.socialAccounts.map(account => ({
        ...account,
        otherPlatform: account.otherPlatform.trim(),
        username: account.username.trim(),
        url: account.url.trim(),
        notes: account.notes.trim(),
      })),
    },
    brief: {
      positioning: data.brief.positioning.trim(),
      targetAudience: data.brief.targetAudience.trim(),
      usp: data.brief.usp.trim(),
      toneOfVoice: data.brief.toneOfVoice.trim(),
      visualDirection: data.brief.visualDirection.trim(),
      competitors: data.brief.competitors.map(competitor => competitor.trim()).filter(Boolean),
    },
  };
}

export function isClientBrandProfileDataEqual(
  left: ClientBrandProfileData,
  right: ClientBrandProfileData,
) {
  return JSON.stringify(left) === JSON.stringify(right);
}

type BrandAssetFile = {
  name: string;
  type: string;
  size: number;
};

export function validateBrandAssetFile(file: BrandAssetFile, signature: Uint8Array) {
  if (file.size < 1 || file.size > MAX_BRAND_ASSET_BYTES) {
    return { ok: false as const, message: "Ukuran gambar harus antara 1 byte dan 5 MB." };
  }
  if (file.name.length > 255) {
    return { ok: false as const, message: "Nama file terlalu panjang." };
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  const validExtension = file.type === "image/jpeg"
    ? extension === "jpg" || extension === "jpeg"
    : file.type === "image/png"
      ? extension === "png"
      : file.type === "image/webp"
        ? extension === "webp"
        : false;
  if (!validExtension) {
    return { ok: false as const, message: "Gunakan file JPG, PNG, atau WebP dengan ekstensi yang sesuai." };
  }

  const matchesSignature = file.type === "image/jpeg"
    ? signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff
    : file.type === "image/png"
      ? signature.length >= 8
        && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => signature[index] === byte)
      : file.type === "image/webp"
        ? signature.length >= 12
          && String.fromCharCode(...signature.slice(0, 4)) === "RIFF"
          && String.fromCharCode(...signature.slice(8, 12)) === "WEBP"
        : false;
  if (!matchesSignature) {
    return { ok: false as const, message: "Isi file tidak cocok dengan format gambar yang dipilih." };
  }

  return {
    ok: true as const,
    extension: file.type === "image/jpeg" && extension === "jpeg" ? "jpg" : extension!,
  };
}
