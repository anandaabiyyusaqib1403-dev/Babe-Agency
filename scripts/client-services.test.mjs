import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  clientPackageStatusUpdateSchema,
  mapClientServiceAssignments,
  mapClientServiceCatalog,
  serviceAssignmentInputSchema,
} from "../src/lib/client-services.ts";

test("maps the active package catalog and quota snapshots to the service component", () => {
  const packages = mapClientServiceCatalog([
    { id: "package-1", package_name: "Starter", description: "Social content", base_price: 500000 },
  ], [
    { package_id: "package-1", content_type: "Reels", quota: 4 },
  ]);

  assert.deepEqual(packages, [{
    id: "package-1",
    name: "Starter",
    description: "Social content",
    price: 500000,
    quotas: [{
      id: "package-1:Reels",
      name: "Reels",
      total: 4,
      used: 0,
      unit: "konten",
    }],
    active: true,
  }]);
});

test("maps nullable assignment end dates and actual quota usage", () => {
  const assignments = mapClientServiceAssignments([
    {
      id: "assignment-1",
      package_id: "package-1",
      package_name_snapshot: "Starter",
      package_description_snapshot: "Social content",
      package_price_snapshot: 500000,
      start_date: "2026-11-01",
      end_date: null,
      status: "active",
      created_at: "2026-11-01T00:00:00Z",
    },
  ], [
    { id: "quota-1", client_package_id: "assignment-1", content_type: "Reels", quota: 4 },
  ], [
    { client_package_id: "assignment-1", content_type: "Reels", used: 2 },
  ]);

  assert.equal(assignments[0].endDate, "");
  assert.equal(assignments[0].quotas[0].used, 2);
  assert.equal(assignments[0].status, "active");

  const unavailableUsage = mapClientServiceAssignments([
    {
      id: "assignment-1",
      package_id: "package-1",
      package_name_snapshot: "Starter",
      package_description_snapshot: "Social content",
      package_price_snapshot: 500000,
      start_date: "2026-11-01",
      end_date: null,
      status: "active",
      created_at: "2026-11-01T00:00:00Z",
    },
  ], [
    { id: "quota-1", client_package_id: "assignment-1", content_type: "Reels", quota: 4 },
  ], [], false);

  assert.equal(unavailableUsage[0].quotas[0].used, null);
});

test("validates assignment periods and only exposes supported terminal status actions", () => {
  const valid = { packageId: "a7ca62b0-6a1e-4aeb-b00d-4c764381f214", startDate: "2026-11-01", endDate: "" };
  assert.equal(serviceAssignmentInputSchema.safeParse(valid).success, true);
  assert.equal(serviceAssignmentInputSchema.safeParse({ ...valid, endDate: "2026-10-31" }).success, false);
  assert.equal(clientPackageStatusUpdateSchema.safeParse("completed").success, true);
  assert.equal(clientPackageStatusUpdateSchema.safeParse("paused").success, false);
});

test("removes redundant active service management while keeping assignment monitoring", async () => {
  const page = await readFile(new URL("../src/app/clients/[clientId]/page.tsx", import.meta.url), "utf8");
  const actions = await readFile(new URL("../src/app/actions/workspace-actions.ts", import.meta.url), "utf8");

  assert.doesNotMatch(page, /package-assignment-edit|Kelola layanan aktif/);
  assert.doesNotMatch(actions, /export async function updateClientPackage\(/);
  assert.match(page, /<ClientServices/);
});
