import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  clientBrandProfileSchema,
  getInitialClientBrandProfileData,
  isClientBrandProfileDataEqual,
  normalizeClientBrandProfileData,
  validateBrandAssetFile,
} from "../src/lib/client-brand-profile.ts";

const validProfile = {
  client: {
    brandName: "  Rempah Azmi  ",
    industry: "Food & Beverage",
    email: "hello@rempah.example",
    phone: "+62 812 0000",
    address: "Jakarta",
    contactPerson: "Ayu",
  },
  profile: {
    tagline: "Rasa rumah",
    website: "https://rempah.example",
    whatsapp: "+62 812 0000",
    city: "Jakarta",
    province: "DKI Jakarta",
    country: "Indonesia",
    description: "Bumbu rumahan",
    services: ["Photography"],
    colors: ["#174F3B", "#EAF2EC", "#D5B98C"],
    headingFont: "Inter",
    bodyFont: "Inter",
    typographyNotes: "",
    socialAccounts: [{
      id: "6f3b2f80-bc4c-4c69-8d81-90c9e6d65ae1",
      platform: "Instagram",
      otherPlatform: "",
      username: "@rempah",
      url: "https://instagram.com/rempah",
      followers: 1200,
      notes: "",
      isActive: true,
    }],
  },
  brief: {
    positioning: "Bumbu praktis",
    targetAudience: "Keluarga muda",
    usp: "Bahan lokal",
    toneOfVoice: "Hangat",
    visualDirection: "Natural",
    competitors: ["Bumbu Nusantara"],
  },
};

test("validates and normalizes client brand profile fields", () => {
  const result = clientBrandProfileSchema.safeParse(validProfile);

  assert.equal(result.success, true);
  if (result.success) {
    assert.equal(result.data.client.brandName, "Rempah Azmi");
    assert.equal(result.data.profile.website, "https://rempah.example");
    assert.equal(result.data.profile.socialAccounts[0]?.followers, 1200);
  }
});

test("rejects unsafe URLs and invalid social follower counts", () => {
  const unsafeUrl = structuredClone(validProfile);
  unsafeUrl.profile.socialAccounts[0].url = "javascript:alert(1)";
  assert.equal(clientBrandProfileSchema.safeParse(unsafeUrl).success, false);

  const invalidFollowers = structuredClone(validProfile);
  invalidFollowers.profile.socialAccounts[0].followers = -1;
  assert.equal(clientBrandProfileSchema.safeParse(invalidFollowers).success, false);
});

test("requires a custom platform name for Other social accounts", () => {
  const other = structuredClone(validProfile);
  other.profile.socialAccounts[0].platform = "Other";
  other.profile.socialAccounts[0].otherPlatform = "";
  assert.equal(clientBrandProfileSchema.safeParse(other).success, false);
});

test("accepts image files only when MIME, extension, size, and signature agree", () => {
  const valid = validateBrandAssetFile(
    { name: "logo.png", type: "image/png", size: 8 },
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  assert.deepEqual(valid, { ok: true, extension: "png" });

  const spoofed = validateBrandAssetFile(
    { name: "logo.png", type: "image/png", size: 8 },
    new Uint8Array([0x00, 0x01, 0x02]),
  );
  assert.equal(spoofed.ok, false);

  const oversized = validateBrandAssetFile(
    { name: "logo.png", type: "image/png", size: 5 * 1024 * 1024 + 1 },
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  assert.equal(oversized.ok, false);
});

test("keeps all saved client, profile, brief, and social fields in the dirty-state comparison", () => {
  const initial = getInitialClientBrandProfileData(validProfile);

  assert.equal(isClientBrandProfileDataEqual(initial, {
    ...initial,
    client: { ...initial.client, email: "new@rempah.example" },
  }), false);
  assert.equal(isClientBrandProfileDataEqual(initial, {
    ...initial,
    profile: {
      ...initial.profile,
      socialAccounts: [{ ...initial.profile.socialAccounts[0], username: "@new" }],
    },
  }), false);
  assert.equal(isClientBrandProfileDataEqual(initial, {
    ...initial,
    brief: { ...initial.brief, competitors: ["New competitor"] },
  }), false);
});

test("normalizes editable text while preserving the ordered brand palette", () => {
  const data = getInitialClientBrandProfileData(validProfile);
  data.profile.colors = ["#abc", "#d5b98c"];
  data.profile.services = [" Photo ", " "];
  data.brief.competitors = [" Brand A ", ""];

  const result = normalizeClientBrandProfileData(data);

  assert.deepEqual(result.profile.colors, ["#AABBCC", "#D5B98C"]);
  assert.deepEqual(result.profile.services, ["Photo"]);
  assert.deepEqual(result.brief.competitors, ["Brand A"]);
});

test("brand profile RPC updates client data without relying on clients table RLS", async () => {
  const [brandProfileMigration, hardeningMigration] = await Promise.all([
    readFile(
      new URL("../supabase/migrations/20261126190000_client_brand_profile.sql", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../supabase/migrations/20261201000000_client_brand_profile_security_definer.sql", import.meta.url),
      "utf8",
    ),
  ]);

  assert.match(
    brandProfileMigration,
    /security invoker/,
  );
  assert.match(
    hardeningMigration,
    /alter function public\.save_client_brand_profile\(uuid, jsonb\)[\s\S]*?security definer/,
  );
  assert.match(
    hardeningMigration,
    /set search_path = ''/,
  );
  assert.match(
    hardeningMigration,
    /revoke all on function public\.save_client_brand_profile\(uuid, jsonb\) from public, anon/,
  );
  assert.match(
    hardeningMigration,
    /grant execute on function public\.save_client_brand_profile\(uuid, jsonb\) to authenticated/,
  );
});
