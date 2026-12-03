import type { LeaderAnnouncementInput, LeaderEvaluationInput } from "@/lib/leader-hub-service";
import { safeAnnouncementDestination, safeAnnouncementImagePath } from "./announcement-media-validation.mjs";

const categories = new Set(["general", "important", "meeting", "deadline", "project_update", "policy", "emergency"]);
const priorities = new Set(["normal", "high", "urgent"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseAnnouncementInput(value: unknown): LeaderAnnouncementInput | null {
  if (!isRecord(value)
    || typeof value.title !== "string" || value.title.trim().length < 1 || value.title.trim().length > 200
    || typeof value.content !== "string" || value.content.trim().length < 1 || value.content.length > 12000
    || typeof value.category !== "string" || !categories.has(value.category)
    || typeof value.priority !== "string" || !priorities.has(value.priority)
    || !isRecord(value.target)) return null;

  const imagePath = value.imagePath === undefined || value.imagePath === null || value.imagePath === ""
    ? null : typeof value.imagePath === "string" ? safeAnnouncementImagePath(value.imagePath) ?? undefined : undefined;
  const destinationCandidate = typeof value.destinationUrl === "string" ? value.destinationUrl.trim() : value.destinationUrl;
  const safeDestination = typeof destinationCandidate === "string" ? safeAnnouncementDestination(destinationCandidate) : null;
  const destinationUrl = destinationCandidate === undefined || destinationCandidate === null || destinationCandidate === ""
    ? null : safeDestination !== null ? safeDestination : undefined;
  const ctaLabel = value.ctaLabel === undefined || value.ctaLabel === null || value.ctaLabel === ""
    ? null : typeof value.ctaLabel === "string" && value.ctaLabel.trim().length <= 50 ? value.ctaLabel.trim() : undefined;
  if (imagePath === undefined || destinationUrl === undefined || ctaLabel === undefined
    || Boolean(destinationUrl) !== Boolean(ctaLabel)) return null;

  let target: LeaderAnnouncementInput["target"];
  if (value.target.scope === "all") {
    target = { scope: "all" };
  } else if (value.target.scope === "teams" || value.target.scope === "members") {
    const key = value.target.scope === "teams" ? "team_ids" : "member_ids";
    const ids = value.target[key];
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > 200
      || ids.some(id => typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))) return null;
    const uniqueIds = [...new Set(ids as string[])];
    target = value.target.scope === "teams"
      ? { scope: "teams", team_ids: uniqueIds }
      : { scope: "members", member_ids: uniqueIds };
  } else {
    return null;
  }

  let expiresAt: string | null = null;
  if (value.expiresAt !== undefined && value.expiresAt !== null) {
    if (typeof value.expiresAt !== "string" || !Number.isFinite(Date.parse(value.expiresAt))) return null;
    expiresAt = new Date(value.expiresAt).toISOString();
  }
  return {
    title: value.title.trim(),
    content: value.content,
    category: value.category,
    priority: value.priority,
    target,
    expiresAt,
    imagePath,
    destinationUrl,
    ctaLabel,
  };
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00.000Z`))
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

export function parseEvaluationInput(value: unknown): LeaderEvaluationInput | null {
  if (!isRecord(value) || !isUuidValue(value.teamId) || !isUuidValue(value.memberId)
    || !validDate(value.periodStart) || !validDate(value.periodEnd)
    || value.periodEnd < value.periodStart
    || !isRecord(value.ratings) || Object.keys(value.ratings).length > 50
    || typeof value.observations !== "string" || value.observations.length > 12000
    || typeof value.strengths !== "string" || value.strengths.length > 5000
    || typeof value.improvementAreas !== "string" || value.improvementAreas.length > 5000
    || typeof value.recommendations !== "string" || value.recommendations.length > 5000
    || (value.status !== "draft" && value.status !== "finalized")) return null;
  try {
    if (JSON.stringify(value.ratings).length > 12000) return null;
  } catch {
    return null;
  }
  return {
    teamId: value.teamId,
    memberId: value.memberId,
    periodStart: value.periodStart,
    periodEnd: value.periodEnd,
    ratings: value.ratings,
    observations: value.observations,
    strengths: value.strengths,
    improvementAreas: value.improvementAreas,
    recommendations: value.recommendations,
    status: value.status,
  };
}

function isUuidValue(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
