import assert from "node:assert/strict";
import test from "node:test";
import { validatePasswordChange } from "../src/lib/password-change-validation.ts";

test("rejects a new password shorter than eight characters", () => {
  assert.equal(
    validatePasswordChange("current-password", "short7", "short7"),
    "Password baru harus memiliki minimal 8 karakter.",
  );
});

test("rejects a confirmation that does not match", () => {
  assert.equal(
    validatePasswordChange("current-password", "new-password", "other-password"),
    "Konfirmasi password belum sesuai.",
  );
});

test("rejects reusing the current password", () => {
  assert.equal(
    validatePasswordChange("same-password", "same-password", "same-password"),
    "Gunakan password baru yang berbeda dari password saat ini.",
  );
});

test("accepts a distinct password of at least eight characters", () => {
  assert.equal(
    validatePasswordChange("current-password", "new-password", "new-password"),
    null,
  );
});
