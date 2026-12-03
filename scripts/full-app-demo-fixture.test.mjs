import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const fixturePath = new URL("../fixtures/full-app-demo-fixture.json", import.meta.url);
const financePath = new URL("../fixtures/finance/finance-dummy-full.json", import.meta.url);

test("demo fixture bundle is present and structurally valid", async () => {
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));

  assert.equal(fixture._meta.title, "BABE AGENCY - Full Application Demo Dataset");
  assert.equal(fixture._meta.database_importable, false);
  assert.ok(Array.isArray(fixture.clients));
  assert.ok(Array.isArray(fixture.team_personas));
  assert.ok(Array.isArray(fixture.coverage.local_database_seed));
  assert.ok(Array.isArray(fixture.coverage.mock_preview_only));
  assert.ok(fixture.finance && typeof fixture.finance === "object");

  const finance = JSON.parse(await readFile(financePath, "utf8"));
  assert.deepEqual(finance, fixture.finance);
});

test("fixture bundle includes the expected pricing and coverage modules", async () => {
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));

  assert.ok(fixture.clients.length >= 20);
  assert.ok(fixture.coverage.local_database_seed.includes("clients"));
  assert.ok(fixture.coverage.mock_preview_only.includes("finance"));
  assert.ok(fixture.workspace.agency_name === "BABE AGENCY");
});
