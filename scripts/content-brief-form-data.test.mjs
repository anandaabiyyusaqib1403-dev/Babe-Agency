import assert from "node:assert/strict";
import test from "node:test";
import { createContentBriefFormData } from "../src/lib/content-brief-form-data.ts";

const brief = {
  title: "Spring launch",
  clientId: "client-id",
  platform: "Instagram",
  format: "Reels",
  pillar: "pillar-id",
  status: "in_production",
  objective: "Reach new customers",
  campaign: "Spring",
  description: "A short launch video",
  keyMessage: "Fresh for spring",
  caption: "Coming soon",
  reference: "https://example.com/reference",
  assignedTo: "member-id",
  priority: 3,
  productionNotes: "Use natural light",
};

test("maps a draft brief to the existing planner content action fields", () => {
  const form = createContentBriefFormData(brief, "draft");

  assert.equal(form.get("title"), brief.title);
  assert.equal(form.get("client_id"), brief.clientId);
  assert.equal(form.get("content_type"), brief.format);
  assert.equal(form.get("pillar_id"), brief.pillar);
  assert.equal(form.get("workflow_status"), "idea");
  assert.equal(form.get("content_description"), brief.description);
  assert.equal(form.get("visual_reference"), brief.reference);
  assert.equal(form.get("assigned_to"), brief.assignedTo);
  assert.equal(form.get("priority"), "3");
  assert.equal(form.get("production_notes"), brief.productionNotes);
});

test("keeps the selected supported starting status when creating a brief", () => {
  const form = createContentBriefFormData(
    { ...brief, status: "brief" },
    "create",
  );

  assert.equal(form.get("workflow_status"), "brief");
});
