import assert from "node:assert/strict";
import test from "node:test";
import {
  formatIdr,
  isFixtureMetadata,
  preserveFixtureMetadata,
  statusLabel,
  stripFixtureMetadata,
} from "../src/lib/client-detail-presentation.ts";

test("strips only a leading fixture marker from user-facing text", () => {
  assert.equal(
    stripFixtureMetadata("[SIMULASI BABE AGENCY] seed:v1 Saji Senja"),
    "Saji Senja",
  );
  assert.equal(
    stripFixtureMetadata("Catatan menyebut [SIMULASI BABE AGENCY] secara literal."),
    "Catatan menyebut [SIMULASI BABE AGENCY] secara literal.",
  );
});

test("identifies fixture records only when the marker is at the start of a field", () => {
  assert.equal(isFixtureMetadata("[SIMULASI BABE AGENCY] seed:v1 Catatan simulasi"), true);
  assert.equal(isFixtureMetadata("Konten menyebut [SIMULASI BABE AGENCY] secara literal"), false);
  assert.equal(isFixtureMetadata("Catatan biasa"), false);
});

test("preserves the original fixture marker when a marked field is edited", () => {
  assert.equal(
    preserveFixtureMetadata(
      "[SIMULASI BABE AGENCY] seed:v1 Catatan lama",
      "Catatan baru",
    ),
    "[SIMULASI BABE AGENCY] seed:v1 Catatan baru",
  );
});

test("preserves fixture ownership when a marked field is cleared", () => {
  assert.equal(
    preserveFixtureMetadata("[SIMULASI BABE AGENCY] seed:v1 Catatan lama", ""),
    "[SIMULASI BABE AGENCY] seed:v1",
  );
});

test("does not add fixture metadata to ordinary fields", () => {
  assert.equal(preserveFixtureMetadata("Catatan biasa", "Catatan baru"), "Catatan baru");
});

test("uses Indonesian client and assignment status labels", () => {
  assert.equal(statusLabel("active"), "Aktif");
  assert.equal(statusLabel("paused"), "Dijeda");
  assert.equal(statusLabel("completed"), "Selesai");
  assert.equal(statusLabel("cancelled"), "Dibatalkan");
});

test("formats snapshot prices in IDR without decimals", () => {
  assert.equal(formatIdr(15000000), "Rp15.000.000");
});
