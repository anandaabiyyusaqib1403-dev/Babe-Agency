"use client";

import { useRef, useState } from "react";
import { archiveDocumentAction, restoreDocumentAction, updateDocumentMetadataAction } from "@/app/actions/document-actions";
import { Button, Input, Select, Textarea } from "@/components/ui";
import { ConfirmationDialog, Dialog } from "@/components/ui-overlays";

type CategoryOption = { id: string; label: string };
type ClientOption = { id: string; brand_name: string };
type InvoiceOption = { id: string; invoice_number: string; client_id: string };
type MetadataAction = (formData: FormData) => void | Promise<void>;
type DocumentAction = () => void | Promise<void>;

export function DocumentDetailControls({
  documentId,
  name,
  driveLink,
  categoryId,
  clientId,
  invoiceId,
  description,
  tags,
  archived,
  canEditExtendedMetadata,
  categories,
  clients,
  invoices,
}: {
  documentId: string;
  name: string;
  driveLink: string;
  categoryId: string;
  clientId: string | null;
  invoiceId: string | null;
  description: string;
  tags: string[];
  archived: boolean;
  canEditExtendedMetadata: boolean;
  categories: CategoryOption[];
  clients: ClientOption[];
  invoices: InvoiceOption[];
}) {
  const [editOpen, setEditOpen] = useState(false);
  const [confirmingArchive, setConfirmingArchive] = useState(false);
  const [confirmingStatus, setConfirmingStatus] = useState<"active" | "archived" | null>(null);
  const [editStatus, setEditStatus] = useState(archived ? "archived" : "active");
  const [copyMessage, setCopyMessage] = useState("");
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const archiveFormRef = useRef<HTMLFormElement>(null);
  const editFormRef = useRef<HTMLFormElement>(null);
  const confirmStatusRef = useRef(false);
  const metadataAction: MetadataAction = updateDocumentMetadataAction.bind(null, documentId);
  const archiveAction: DocumentAction = archiveDocumentAction.bind(null, documentId);
  const restoreAction: DocumentAction = restoreDocumentAction.bind(null, documentId);

  async function copyDriveLink() {
    if (!driveLink) {
      setCopyMessage("This document is not linked to Google Drive.");
      return;
    }
    try {
      await navigator.clipboard.writeText(driveLink);
      setCopyMessage("Google Drive link copied.");
    } catch {
      setCopyMessage("Could not copy the Google Drive link. Open it in Drive and copy it from the address bar.");
    }
  }

  async function copyIdentifier(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyMessage(`${label} copied.`);
    } catch {
      setCopyMessage(`Could not copy ${label.toLowerCase()}.`);
    }
  }

  function requestStatusChange(status: "active" | "archived") {
    setEditStatus(status);
    if (!canEditExtendedMetadata || status === (archived ? "archived" : "active")) return;
    setConfirmingStatus(status);
  }

  function submitStatusChange() {
    confirmStatusRef.current = true;
    setConfirmingStatus(null);
    editFormRef.current?.requestSubmit();
  }

  return <>
    <div className="document-primary-actions">
      {driveLink && <>
        <a className="ui-button ui-button-primary" href={`/api/documents/${documentId}?download=1`}>Download</a>
        <a className="ui-button" href={driveLink} target="_blank" rel="noreferrer">Open in Google Drive</a>
      </>}
      <details className="document-more-actions" ref={detailsRef}>
        <summary className="ui-button">More actions <span aria-hidden="true">⌄</span></summary>
        <div className="document-actions-menu">
          <button type="button" onClick={() => { detailsRef.current?.removeAttribute("open"); setEditStatus(archived ? "archived" : "active"); setEditOpen(true); }}>Edit metadata</button>
          {driveLink && <button type="button" onClick={() => { detailsRef.current?.removeAttribute("open"); void copyDriveLink(); }}>Copy Drive link</button>}
          <button type="button" onClick={() => { detailsRef.current?.removeAttribute("open"); setConfirmingArchive(true); }}>{archived ? "Restore document" : "Archive document"}</button>
        </div>
      </details>
    </div>

    {copyMessage && <p className="document-action-feedback" role="status" aria-live="polite">{copyMessage}</p>}

    <Dialog open={editOpen} title="Edit document metadata" onClose={() => setEditOpen(false)}>
      <form ref={editFormRef} action={metadataAction} className="workspace-form document-metadata-form" onSubmit={event => {
        if (confirmStatusRef.current) {
          confirmStatusRef.current = false;
          return;
        }
        const nextStatus = new FormData(event.currentTarget).get("status");
        if (canEditExtendedMetadata && nextStatus !== (archived ? "archived" : "active")) {
          event.preventDefault();
          setConfirmingStatus(nextStatus === "archived" ? "archived" : "active");
        }
      }}>
        <label>Document name<Input name="name" defaultValue={name} maxLength={255} required /></label>
        <label>Category
          <Select name={canEditExtendedMetadata ? "category_id" : undefined} defaultValue={categoryId} disabled={!canEditExtendedMetadata}>
            {categories.filter(category => category.id !== "archive").map(category => <option key={category.id} value={category.id}>{category.label}</option>)}
          </Select>
          {!canEditExtendedMetadata && <input type="hidden" name="category_id" value={categoryId} />}
        </label>
        <label>Related client
          <Select name="client_id" defaultValue={clientId ?? ""}>
            <option value="">Agency document</option>
            {clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}
          </Select>
        </label>
        <label>Related invoice
          <Select name="invoice_id" defaultValue={invoiceId ?? ""}>
            <option value="">No invoice</option>
            {invoices.map(invoice => <option key={invoice.id} value={invoice.id}>{invoice.invoice_number}</option>)}
          </Select>
        </label>
        <label className="document-metadata-wide">Description<Textarea name="description" defaultValue={description} maxLength={2000} rows={4} /></label>
        <label className="document-metadata-wide">Tags
          <Input name={canEditExtendedMetadata ? "tags" : undefined} defaultValue={tags.join(", ")} maxLength={1000} placeholder="Separate tags with commas" disabled={!canEditExtendedMetadata} />
          {!canEditExtendedMetadata && <input type="hidden" name="tags" value={tags.join(", ")} />}
          <small>Up to 20 tags, 40 characters each.</small>
        </label>
        <label>Status
          <Select name={canEditExtendedMetadata ? "status" : undefined} value={editStatus} disabled={!canEditExtendedMetadata} onChange={event => requestStatusChange(event.currentTarget.value === "archived" ? "archived" : "active")}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>
          {!canEditExtendedMetadata && <input type="hidden" name="status" value={archived ? "archived" : "active"} />}
        </label>
        {!canEditExtendedMetadata && <p className="document-metadata-notice document-metadata-wide" role="status">Category, tags, and status editing will be available after the document metadata database migration is applied. Name, client, invoice, and description can still be updated.</p>}
        <div className="form-actions document-metadata-wide">
          <Button type="button" onClick={() => setEditOpen(false)}>Cancel</Button>
          <Button type="submit" variant="primary">Save changes</Button>
        </div>
      </form>
    </Dialog>

    <ConfirmationDialog
      open={confirmingStatus !== null}
      title={confirmingStatus === "archived" ? "Archive this document?" : "Restore this document?"}
      onCancel={() => { setConfirmingStatus(null); setEditStatus(archived ? "archived" : "active"); }}
      onConfirm={submitStatusChange}
      confirmLabel={confirmingStatus === "archived" ? "Archive document" : "Restore document"}
    >
      <p>{confirmingStatus === "archived"
        ? "The document will leave the active list, but its Google Drive file and activity history will remain unchanged."
        : "The document will return to the active list. Its Google Drive file and activity history will remain unchanged."}</p>
    </ConfirmationDialog>

    <ConfirmationDialog
      open={confirmingArchive}
      title={archived ? "Restore this document?" : "Archive this document?"}
      onCancel={() => setConfirmingArchive(false)}
      onConfirm={() => archiveFormRef.current?.requestSubmit()}
      confirmLabel={archived ? "Restore document" : "Archive document"}
    >
      <p>{archived
        ? "This restores the document to the active list. The Google Drive file stays in place."
        : "This removes the document from the active list. It does not delete or move the Google Drive file, and the activity history is preserved."}</p>
      <form ref={archiveFormRef} action={archived ? restoreAction : archiveAction} />
    </ConfirmationDialog>

  </>;
}

export function CopyDocumentIdentifier({ label, value }: { label: string; value: string | null }) {
  const [message, setMessage] = useState("");
  if (!value) return <span className="document-identifier-unavailable">Not available</span>;
  return <span className="document-identifier">
    <code title={value}>{value}</code>
    <button type="button" aria-label={`Copy ${label}`} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setMessage(`${label} copied.`);
      } catch {
        setMessage(`Could not copy ${label.toLowerCase()}.`);
      }
    }}>Copy</button>
    {message && <small role="status">{message}</small>}
  </span>;
}
