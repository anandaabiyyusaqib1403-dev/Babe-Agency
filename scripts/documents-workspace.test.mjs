import assert from "node:assert/strict";
import test from "node:test";
import { createDocumentUploadFormData } from "../src/lib/documents-workspace.ts";

test("maps the visible document category and metadata to the upload API contract", () => {
  const file = new File(["pdf content"], "brief.pdf", { type: "application/pdf" });
  const form = createDocumentUploadFormData({
    name: "Client brief",
    category: "Client Documents",
    client: "client-id",
    invoice: "invoice-id",
    description: "Approved brief",
    file,
  });

  assert.equal(form.get("document_name"), "Client brief");
  assert.equal(form.get("category_id"), "clients");
  assert.equal(form.get("client_id"), "client-id");
  assert.equal(form.get("invoice_id"), "invoice-id");
  assert.equal(form.get("description"), "Approved brief");
  assert.equal(form.get("file"), file);
});

test("maps agency and no-invoice choices to empty optional relations", () => {
  const form = createDocumentUploadFormData({
    name: "Operations plan",
    category: "Company Documents",
    client: "Agency document",
    invoice: "No invoice",
    description: "",
    file: new File(["content"], "plan.pdf", { type: "application/pdf" }),
  });

  assert.equal(form.get("category_id"), "operations");
  assert.equal(form.get("client_id"), "");
  assert.equal(form.get("invoice_id"), "");
});

test("rejects a category that the upload API does not recognize", () => {
  assert.throws(() => createDocumentUploadFormData({
    name: "Unknown",
    category: "Unknown category",
    client: "Agency document",
    invoice: "No invoice",
    description: "",
    file: new File(["content"], "file.pdf", { type: "application/pdf" }),
  }), /unsupported document category/i);
});
