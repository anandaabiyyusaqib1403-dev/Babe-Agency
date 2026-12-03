import { z } from "zod";
import { stripFixtureMetadata } from "./client-detail-presentation.ts";

export type ClientBrandStrategyReference = {
  id: string;
  name: string;
  url: string;
  notes: string;
};

export type ClientBrandStrategyData = {
  targetAudience: string;
  customerProfile: string;
  customerNeeds: string;
  customerPainPoints: string;
  purchaseBehavior: string;
  purchaseMotivation: string;
  brandPersonality: string;
  brandPositioning: string;
  marketPosition: string;
  competitiveDifferentiation: string;
  uniqueSellingPoint: string;
  brandLanguage: string;
  communicationStyle: string;
  toneOfVoice: string;
  keyMessaging: string;
  visualDirection: string;
  competitorReferences: ClientBrandStrategyReference[];
  visualReferences: ClientBrandStrategyReference[];
  strategyNotes: string;
};

const referenceSchema = z.object({
  id: z.string().trim().min(1).max(100),
  name: z.string().trim().max(200),
  url: z.string().trim().max(2048).refine(value => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }),
  notes: z.string().trim().max(2000),
});

export const clientBrandStrategySchema = z.object({
  targetAudience: z.string().trim().max(4000),
  customerProfile: z.string().trim().max(4000),
  customerNeeds: z.string().trim().max(4000),
  customerPainPoints: z.string().trim().max(4000),
  purchaseBehavior: z.string().trim().max(4000),
  purchaseMotivation: z.string().trim().max(4000),
  brandPersonality: z.string().trim().max(4000),
  brandPositioning: z.string().trim().max(4000),
  marketPosition: z.string().trim().max(4000),
  competitiveDifferentiation: z.string().trim().max(4000),
  uniqueSellingPoint: z.string().trim().max(4000),
  brandLanguage: z.string().trim().max(4000),
  communicationStyle: z.string().trim().max(4000),
  toneOfVoice: z.string().trim().max(4000),
  keyMessaging: z.string().trim().max(4000),
  visualDirection: z.string().trim().max(4000),
  competitorReferences: z.array(referenceSchema).max(30),
  visualReferences: z.array(referenceSchema).max(30),
  strategyNotes: z.string().trim().max(4000),
}).superRefine((data, context) => {
  for (const [field, references] of [
    ["competitorReferences", data.competitorReferences],
    ["visualReferences", data.visualReferences],
  ] as const) {
    const ids = new Set<string>();
    for (const [index, reference] of references.entries()) {
      if (ids.has(reference.id)) {
        context.addIssue({
          code: "custom",
          path: [field, index, "id"],
          message: "ID referensi harus unik.",
        });
      }
      ids.add(reference.id);
    }
  }
});

export const clientBrandStrategySubmissionSchema = clientBrandStrategySchema.superRefine((data, context) => {
  const requiredFields = [
    "targetAudience",
    "customerProfile",
    "customerNeeds",
    "brandPersonality",
    "brandPositioning",
    "marketPosition",
    "brandLanguage",
    "communicationStyle",
    "visualDirection",
  ] as const;

  for (const field of requiredFields) {
    if (!data[field].trim()) {
      context.addIssue({
        code: "custom",
        path: [field],
        message: "Informasi utama wajib diisi.",
      });
    }
  }
});

export type ClientBrandStrategyRecord = {
  brand_strategy_data?: unknown;
  target_audience?: unknown;
  customer_persona?: unknown;
  customer_needs?: unknown;
  brand_personality?: unknown;
  brand_positioning?: unknown;
  market_position?: unknown;
  differentiation?: unknown;
  brand_voice?: unknown;
  communication_style?: unknown;
  visual_direction?: unknown;
  competitors?: unknown;
  visual_references?: unknown;
  additional_notes?: unknown;
  marketing_notes?: unknown;
};

const emptyStrategy: ClientBrandStrategyData = {
  targetAudience: "",
  customerProfile: "",
  customerNeeds: "",
  customerPainPoints: "",
  purchaseBehavior: "",
  purchaseMotivation: "",
  brandPersonality: "",
  brandPositioning: "",
  marketPosition: "",
  competitiveDifferentiation: "",
  uniqueSellingPoint: "",
  brandLanguage: "",
  communicationStyle: "",
  toneOfVoice: "",
  keyMessaging: "",
  visualDirection: "",
  competitorReferences: [],
  visualReferences: [],
  strategyNotes: "",
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function referencesFromLegacy(value: unknown, prefix: string): ClientBrandStrategyReference[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (typeof item !== "string" || !item.trim()) return [];
    return [{
      id: `${prefix}-${index + 1}`,
      name: item.trim(),
      url: "",
      notes: "",
    }];
  });
}

function visualReferencesFromLegacy(value: unknown): ClientBrandStrategyReference[] {
  if (typeof value !== "string") return [];
  return value.split(/\r?\n/).flatMap((line, index) => {
    const reference = line.trim();
    if (!reference) return [];
    let isUrl = false;
    try {
      const parsed = new URL(reference);
      isUrl = parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      isUrl = false;
    }
    return [{
      id: `legacy-visual-${index + 1}`,
      name: isUrl ? "" : reference,
      url: isUrl ? reference : "",
      notes: "",
    }];
  });
}

export function getInitialClientBrandStrategyData(
  record: ClientBrandStrategyRecord,
): ClientBrandStrategyData {
  const legacy: ClientBrandStrategyData = {
    ...emptyStrategy,
    targetAudience: text(record.target_audience),
    customerProfile: text(record.customer_persona),
    customerNeeds: text(record.customer_needs),
    brandPersonality: text(record.brand_personality),
    brandPositioning: text(record.brand_positioning),
    marketPosition: text(record.market_position),
    competitiveDifferentiation: text(record.differentiation),
    brandLanguage: text(record.brand_voice),
    toneOfVoice: text(record.brand_voice),
    communicationStyle: text(record.communication_style),
    visualDirection: text(record.visual_direction),
    competitorReferences: referencesFromLegacy(record.competitors, "legacy-competitor"),
    visualReferences: visualReferencesFromLegacy(record.visual_references),
    strategyNotes: stripFixtureMetadata(text(record.additional_notes) || text(record.marketing_notes)),
  };
  const parsed = clientBrandStrategySchema.safeParse(record.brand_strategy_data);
  return parsed.success ? parsed.data : legacy;
}

export function mapClientBrandStrategyToBrief(data: ClientBrandStrategyData) {
  return {
    target_audience: data.targetAudience,
    customer_persona: data.customerProfile,
    customer_needs: data.customerNeeds,
    brand_personality: data.brandPersonality,
    brand_positioning: data.brandPositioning,
    market_position: data.marketPosition,
    differentiation: data.competitiveDifferentiation || data.uniqueSellingPoint,
    brand_voice: data.brandLanguage,
    communication_style: data.communicationStyle,
    visual_direction: data.visualDirection,
    competitors: data.competitorReferences.map(reference => reference.name.trim()).filter(Boolean),
    visual_references: data.visualReferences.map(reference =>
      [reference.name.trim(), reference.url.trim(), reference.notes.trim()].filter(Boolean).join(" - "),
    ).filter(Boolean).join("\n"),
    additional_notes: data.strategyNotes,
    brand_strategy_data: data,
  };
}
