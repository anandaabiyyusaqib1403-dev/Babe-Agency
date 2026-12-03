import assert from "node:assert/strict";
import test from "node:test";
import { defaultLocale, isLocale, localeCookieName, translate } from "../src/lib/locale.ts";

test("supports Indonesian as the default and only the configured locales", () => {
  assert.equal(defaultLocale, "id");
  assert.equal(localeCookieName, "babe-language");
  assert.equal(isLocale("id"), true);
  assert.equal(isLocale("en"), true);
  assert.equal(isLocale("fr"), false);
  assert.equal(isLocale(null), false);
});

test("translates shared interface messages to English and preserves Indonesian", () => {
  assert.equal(translate("id", "Bahasa dan wilayah"), "Bahasa dan wilayah");
  assert.equal(translate("en", "Bahasa dan wilayah"), "Language and region");
  assert.equal(translate("en", "Manajemen Tim"), "Team management");
  assert.equal(translate("en", "Kembali ke halaman masuk"), "Back to sign-in");
  assert.equal(translate("en", "Belum ada akun keuangan."), "No finance accounts yet.");
  assert.equal(translate("en", "(opsional)"), "(optional)");
});

test("leaves unrecognized user-provided content unchanged", () => {
  const userContent = "Campaign: Peluncuran Musim Semi";
  assert.equal(translate("en", userContent), userContent);
});
