import assert from "node:assert/strict";
import test from "node:test";
import { normalizeClientPhone, parseClientFormFields } from "../src/lib/client-form-validation.mjs";

const validFields = {
  client_name: "Azmi Creative",
  brand_name: "Azmi",
  contact_person: "Ananda",
  email: "hello@example.com",
  phone: "+62 812 3456 7890",
  address: "",
  industry: "Creative",
  status: "active",
  notes: "",
};

test("client form parser trims fields and accepts optional blank email", () => {
  const parsed = parseClientFormFields({ ...validFields, client_name: "  Azmi Creative  ", email: "" });
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.client_name, "Azmi Creative");
    assert.equal(parsed.data.email, "");
  }
});

test("client form parser rejects missing names and malformed email", () => {
  assert.equal(parseClientFormFields({ ...validFields, client_name: " " }).success, false);
  assert.equal(parseClientFormFields({ ...validFields, email: "not-an-email" }).success, false);
});

test("phone normalization accepts formatted 7–15 digit numbers and rejects invalid lengths", () => {
  assert.deepEqual(normalizeClientPhone("+62 (812) 3456-7890"), { phone: "+6281234567890", valid: true });
  assert.deepEqual(normalizeClientPhone("123456"), { phone: "123456", valid: false });
  assert.deepEqual(normalizeClientPhone(""), { phone: null, valid: true });
});
