import test from "node:test";
import assert from "node:assert/strict";
import { buildPortfolioHref, resolvePortfolioView, sanitizePortfolioSearch } from "./client-portfolio.mjs";

test("portfolio view defaults to the visual grid and preserves explicit list view", () => {
  assert.equal(resolvePortfolioView("grid"), "grid");
  assert.equal(resolvePortfolioView("unknown"), "grid");
  assert.equal(resolvePortfolioView("list"), "list");
});

test("client search removes PostgREST filter delimiters", () => {
  assert.equal(sanitizePortfolioSearch("  Acme,(Retail)%  "), "Acme  Retail");
});

test("portfolio links preserve active filters and view while paging", () => {
  const href = buildPortfolioHref({ q: "Acme", status: "active", industry: "Retail", sort: "brand_name", direction: "asc", view: "grid" }, 2);
  assert.equal(href, "/clients?q=Acme&status=active&industry=Retail&sort=brand_name&direction=asc&view=grid&page=2");
});
