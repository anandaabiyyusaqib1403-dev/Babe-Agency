export type ContentBriefAction = "draft" | "create";

export type ContentBriefSubmission = {
  title: string;
  clientId: string;
  platform: string;
  format: string;
  pillar: string;
  status: "idea" | "brief" | "in_production";
  objective: string;
  campaign: string;
  description: string;
  keyMessage: string;
  caption: string;
  reference: string;
  copywritingDocumentUrl: string;
  assignedTo: string;
  priority: number;
  productionNotes: string;
};

export function createContentBriefFormData(
  data: ContentBriefSubmission,
  action: ContentBriefAction,
): FormData {
  const form = new FormData();

  form.set("title", data.title.trim());
  form.set("client_id", data.clientId);
  form.set("platform", data.platform);
  form.set("content_type", data.format);
  form.set("pillar_id", data.pillar);
  form.set("workflow_status", action === "draft" ? "idea" : data.status);
  form.set("objective", data.objective);
  form.set("campaign", data.campaign);
  form.set("content_description", data.description);
  form.set("key_message", data.keyMessage);
  form.set("caption", data.caption);
  form.set("visual_reference", data.reference.trim());
  form.set("copywriting_document_url", data.copywritingDocumentUrl.trim());
  form.set("assigned_to", data.assignedTo);
  form.set("priority", String(data.priority));
  form.set("production_notes", data.productionNotes);

  return form;
}
