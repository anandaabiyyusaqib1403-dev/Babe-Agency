import assert from "node:assert/strict";
import test from "node:test";
import {
  getInitialBrandPortfolioData,
  isBrandPortfolioDataEqual,
  normalizeBrandPortfolioData,
} from "../src/lib/brand-portfolio.ts";

test("normalizes brand text and short HEX colors before saving", () => {
  const result = normalizeBrandPortfolioData({
    description: "  Brand description  ",
    positioning: "  Premium studio  ",
    targetMarket: "  Young families  ",
    services: ["  Photography  ", " "],
    colors: ["#abc", "#173e31"],
  });

  assert.deepEqual(result, {
    description: "Brand description",
    positioning: "Premium studio",
    targetMarket: "Young families",
    services: ["Photography"],
    colors: ["#AABBCC", "#173E31"],
  });
});

test("keeps invalid HEX values visible for validation instead of rewriting them", () => {
  const result = normalizeBrandPortfolioData({
    description: "",
    positioning: "",
    targetMarket: "",
    services: [],
    colors: ["#12G"],
  });

  assert.deepEqual(result.colors, ["#12G"]);
});

test("treats a changed service or color as an unsaved change", () => {
  const initial = getInitialBrandPortfolioData({
    description: "Brand",
    positioning: "",
    targetMarket: "",
    services: ["Photo"],
    colors: ["#173E31"],
  });

  assert.equal(isBrandPortfolioDataEqual(initial, { ...initial, services: ["Video"] }), false);
  assert.equal(isBrandPortfolioDataEqual(initial, { ...initial, colors: ["#D7B56D"] }), false);
  assert.equal(isBrandPortfolioDataEqual(initial, { ...initial, services: [...initial.services] }), true);
});

test("uses the default palette when a portfolio has no saved colors", () => {
  const initial = getInitialBrandPortfolioData({
    description: "",
    positioning: "",
    targetMarket: "",
    services: [],
    colors: [],
  });

  assert.deepEqual(initial.colors, ["#173E31", "#D7B56D", "#F2EBDD"]);
});
