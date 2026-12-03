import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getClientBrandMark } from "../src/lib/client-brand-mark.ts";

test("uses a client logo document when one is available", () => {
  assert.deepEqual(getClientBrandMark("Saji Senja", "logo-123", false), {
    type: "image",
    src: "/api/documents/logo-123",
    alt: "Saji Senja logo",
  });
});

test("uses initials when the logo is missing, blank, or failed to load", () => {
  for (const [documentId, imageFailed] of [
    [null, false],
    ["", false],
    ["   ", false],
    ["logo-123", true],
  ]) {
    assert.deepEqual(getClientBrandMark("Saji Senja", documentId, imageFailed), {
      type: "initials",
      text: "SS",
      label: "Saji Senja initials",
    });
  }
});

test("keeps the full brand name accessible while deriving initials from long names", () => {
  assert.deepEqual(getClientBrandMark("PT Rasa Senja Nusantara", "logo-123", false), {
    type: "image",
    src: "/api/documents/logo-123",
    alt: "PT Rasa Senja Nusantara logo",
  });
  assert.deepEqual(getClientBrandMark("PT Rasa Senja Nusantara", null, false), {
    type: "initials",
    text: "PR",
    label: "PT Rasa Senja Nusantara initials",
  });
});

test("BrandMark falls back on image errors and keeps optional image loading lazy", async () => {
  const source = await readFile(new URL("../src/components/workspace/client-portfolio-grid.tsx", import.meta.url), "utf8");
  assert.match(source, /getClientBrandMark\(/);
  assert.match(source, /onError=\{\(\) => setFailedDocumentId\(documentId\?\.trim\(\) \|\| null\)\}/);
  assert.match(source, /loading="lazy"/);
  assert.match(source, /presentation\.alt/);
});

test("client logos use a padded contain-fit avatar without changing its dimensions", async () => {
  const source = await readFile(new URL("../src/app/clients/directory.css", import.meta.url), "utf8");
  assert.match(source, /\.client-brand-avatar\{[^}]*width:42px[^}]*height:42px/);
  assert.match(source, /\.client-brand-avatar\{[^}]*background:var\(--color-surface-muted\)/);
  assert.match(source, /\.client-brand-avatar img\{[^}]*padding:[^}]*object-fit:contain/);
});
