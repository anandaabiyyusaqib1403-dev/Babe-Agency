import assert from "node:assert/strict";
import test from "node:test";
import {
  clientBrandStrategySchema,
  clientBrandStrategySubmissionSchema,
  getInitialClientBrandStrategyData,
  mapClientBrandStrategyToBrief,
} from "../src/lib/client-brand-strategy.ts";

test("loads saved strategy data and falls back to existing client brief fields", () => {
  const initial = getInitialClientBrandStrategyData({
    target_audience: "Young families",
    customer_persona: "Busy parents",
    brand_personality: "Warm",
    brand_positioning: "Everyday premium",
    brand_voice: "Friendly",
    visual_direction: "Natural light",
    competitors: ["Competitor A"],
  });

  assert.equal(initial.targetAudience, "Young families");
  assert.equal(initial.customerProfile, "Busy parents");
  assert.equal(initial.brandPersonality, "Warm");
  assert.equal(initial.brandLanguage, "Friendly");
  assert.equal(initial.visualDirection, "Natural light");
  assert.equal(initial.competitorReferences[0]?.name, "Competitor A");
});

test("prefers the complete persisted strategy and preserves its references", () => {
  const saved = {
    targetAudience: "Saved audience",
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
    competitorReferences: [{ id: "c1", name: "Competitor", url: "https://example.com", notes: "Notes" }],
    visualReferences: [],
    strategyNotes: "",
  };
  const initial = getInitialClientBrandStrategyData({
    target_audience: "Legacy audience",
    brand_strategy_data: saved,
  });

  assert.equal(initial.targetAudience, "Saved audience");
  assert.deepEqual(initial.competitorReferences, saved.competitorReferences);
});

test("maps strategy fields to the existing client_briefs columns", () => {
  const data = getInitialClientBrandStrategyData({});
  data.targetAudience = "Young families";
  data.customerProfile = "Busy parents";
  data.customerNeeds = "Convenient meals";
  data.customerPainPoints = "Limited time";
  data.purchaseBehavior = "Buys online";
  data.purchaseMotivation = "Local ingredients";
  data.brandPersonality = "Warm";
  data.brandPositioning = "Everyday premium";
  data.marketPosition = "Affordable premium";
  data.competitiveDifferentiation = "Made fresh";
  data.uniqueSellingPoint = "Local ingredients";
  data.brandLanguage = "Friendly";
  data.communicationStyle = "Conversational";
  data.toneOfVoice = "Confident";
  data.keyMessaging = "Taste of home";
  data.visualDirection = "Natural light";
  data.competitorReferences = [{ id: "c1", name: "Competitor", url: "", notes: "" }];
  data.visualReferences = [{ id: "v1", name: "Campaign", url: "https://example.com", notes: "" }];
  data.strategyNotes = "Avoid discount messaging";

  const brief = mapClientBrandStrategyToBrief(data);

  assert.equal(brief.target_audience, "Young families");
  assert.equal(brief.customer_persona, "Busy parents");
  assert.equal(brief.customer_needs, "Convenient meals");
  assert.equal(brief.brand_positioning, "Everyday premium");
  assert.equal(brief.market_position, "Affordable premium");
  assert.equal(brief.communication_style, "Conversational");
  assert.deepEqual(brief.competitors, ["Competitor"]);
  assert.deepEqual(brief.brand_strategy_data, data);
});

test("rejects unsafe reference URLs and duplicate reference IDs", () => {
  const data = getInitialClientBrandStrategyData({});
  data.competitorReferences = [
    { id: "same", name: "One", url: "javascript:alert(1)", notes: "" },
    { id: "same", name: "Two", url: "", notes: "" },
  ];

  assert.equal(clientBrandStrategySchema.safeParse(data).success, false);

  data.competitorReferences[0].url = "https://example.com";
  assert.equal(clientBrandStrategySchema.safeParse(data).success, false);
});

test("requires the same key strategy fields marked as required by the form", () => {
  const data = getInitialClientBrandStrategyData({});
  data.targetAudience = "   ";

  const result = clientBrandStrategySubmissionSchema.safeParse(data);

  assert.equal(result.success, false);
  if (!result.success) {
    assert.ok(result.error.issues.some(issue => issue.path[0] === "targetAudience"));
  }
});
