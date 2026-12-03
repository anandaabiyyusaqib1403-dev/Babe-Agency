import "./document-detail.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentDetailControls, CopyDocumentIdentifier } from "@/components/documents/document-detail-controls";
import { DocumentPreview } from "@/components/documents/document-preview";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";

type RelatedClient = { brand_name: string } | { brand_name: string }[] | null;
type RelatedMember = { full_name: string } | { full_name: string }[] | null;
type RelatedContent = { title: string } | { title: string }[] | null;
const assetCategories = [
  { id: "photography", label: "Photography" },
  { id: "videography", label: "Videography" },
  { id: "graphic_design", label: "Graphic design" },
  { id: "production_assets", label: "Production assets" },
  { id: "social_media_content", label: "Social media content" },
  { id: "campaign_assets", label: "Campaign assets" },
  { id: "branding_assets", label: "Branding assets" },
  { id: "other_files", label: "Other files" },
];

export default async function DocumentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ documentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;
  const [{ documentId }, query] = await Promise.all([params, searchParams]);
  const { data: document, error } = await ctx.supabase.from("agency_documents")
    .select("id,name,description,category_id,storage_provider,client_id,invoice_id,drive_file_id,drive_folder_id,web_view_link,mime_type,size_bytes,uploaded_by,uploaded_at,updated_at,archived_at,clients(brand_name),agency_members!agency_documents_uploaded_by_fkey(full_name)")
    .eq("id", documentId)
    .maybeSingle();
  if (error) throw new Error("Document details could not be loaded.");
  if (!document) notFound();

  const { data: tagsRow, error: tagsError } = await ctx.supabase.from("agency_documents").select("tags").eq("id", documentId).maybeSingle();
  const canEditExtendedMetadata = !tagsError;
  if (tagsError && tagsError.code !== "42703") throw new Error("Document metadata could not be loaded.");
  const tags = Array.isArray(tagsRow?.tags) ? tagsRow.tags.filter((tag): tag is string => typeof tag === "string") : [];

  const [categoriesResult, clientsResult, invoicesResult, eventsResult, contentLinksResult] = await Promise.all([
    ctx.supabase.from("document_categories").select("id,label").order("sort_order").limit(50),
    ctx.supabase.from("clients").select("id,brand_name").neq("status", "archived").order("brand_name").limit(200),
    ctx.supabase.from("invoices").select("id,invoice_number,client_id").neq("status", "cancelled").order("created_at", { ascending: false }).limit(100),
    ctx.supabase.from("agency_document_events").select("id,event_type,created_at,details,agency_members(full_name)").eq("document_id", documentId).order("created_at", { ascending: false }).limit(20),
    ctx.supabase.from("content_document_links").select("id,content_id,asset_category,description,contents(title)").eq("document_id", documentId).is("archived_at", null).order("created_at", { ascending: false }).limit(20),
  ]);
  if (categoriesResult.error || clientsResult.error || invoicesResult.error || eventsResult.error || contentLinksResult.error) {
    throw new Error("Document information could not be loaded.");
  }
  const categories = categoriesResult.data;
  const clients = clientsResult.data;
  const invoices = invoicesResult.data;
  const events = eventsResult.data;
  const contentLinks = contentLinksResult.data;
  const relatedClient = relatedName(document.clients as RelatedClient);
  const member = relatedMemberName(document.agency_members as RelatedMember);
  const driveLink = document.web_view_link || (document.drive_file_id ? `https://drive.google.com/open?id=${encodeURIComponent(document.drive_file_id)}` : "");
  const result = typeof query.result === "string" ? query.result : "";
  const errorMessage = typeof query.error === "string" ? query.error : "";

  return <WorkspaceShell title={document.name} section="Documents / Document Center" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page document-detail-page">
      <header className="document-detail-header">
        <nav className="document-detail-breadcrumb" aria-label="Document breadcrumb">
          <Link href="/documents">Document Center</Link><span aria-hidden="true">/</span><span>Agency</span><span aria-hidden="true">/</span><span aria-current="page">Document Detail</span>
        </nav>
        <div className="document-detail-header-row">
          <div className="document-supporting-meta">
            <span>{fileType(document.mime_type)}</span>
            <span>{formatSize(Number(document.size_bytes))}</span>
            <span className={`document-status-chip${document.archived_at ? " is-archived" : ""}`}>{document.archived_at ? "Archived" : "Active"}</span>
          </div>
          <DocumentDetailControls
            documentId={document.id}
            name={document.name}
            driveLink={driveLink}
            categoryId={document.category_id}
            clientId={document.client_id}
            invoiceId={document.invoice_id}
            description={document.description ?? ""}
            tags={tags}
            archived={Boolean(document.archived_at)}
            canEditExtendedMetadata={canEditExtendedMetadata}
            categories={categories ?? []}
            clients={clients ?? []}
            invoices={invoices ?? []}
          />
        </div>
      </header>

      {errorMessage && <p className="workspace-inline-error" role="alert">{errorMessage}</p>}
      {result === "metadata-updated" && <p className="workspace-inline-success" role="status">Document metadata updated.</p>}

      <div className="document-detail-grid">
        <section className="workspace-panel document-preview-panel" aria-labelledby="document-preview-heading">
          <div className="document-section-heading"><h2 id="document-preview-heading">Preview</h2></div>
          <DocumentPreview documentId={document.id} name={document.name} mimeType={document.mime_type} storageProvider={document.storage_provider} />
        </section>

        <aside className="workspace-panel document-information-panel" aria-label="Document information">
          <section className="document-information-section">
            <h2>General information</h2>
            <dl className="document-detail-list">
              <InfoRow label="Category">{categories?.find(item => item.id === document.category_id)?.label ?? document.category_id}</InfoRow>
              <InfoRow label="Storage source">{document.storage_provider === "google_drive" ? "Google Drive reference" : "Supabase Storage upload"}</InfoRow>
              <InfoRow label="Client">{relatedClient}</InfoRow>
              <InfoRow label="Status"><span className={`document-status-chip${document.archived_at ? " is-archived" : ""}`}>{document.archived_at ? "Archived" : "Active"}</span></InfoRow>
              <InfoRow label="File type">{fileType(document.mime_type)}</InfoRow>
              <InfoRow label="File size">{formatSize(Number(document.size_bytes))}</InfoRow>
              {document.invoice_id && <InfoRow label="Invoice"><Link href={`/documents/invoices/${document.invoice_id}`}>View invoice</Link></InfoRow>}
            </dl>
          </section>

          <section className="document-information-section">
            <h2>File details</h2>
            <dl className="document-detail-list">
              <InfoRow label="Uploaded by">{document.uploaded_by === ctx.user.id ? "You" : member}</InfoRow>
              <InfoRow label="Uploaded"><time dateTime={document.uploaded_at}>{formatDate(document.uploaded_at)}</time></InfoRow>
              <InfoRow label="Last updated"><time dateTime={document.updated_at}>{formatDate(document.updated_at)}</time></InfoRow>
              {tags.length > 0 && <InfoRow label="Tags"><span className="document-tag-list">{tags.map(tag => <span className="document-tag" key={tag}>{tag}</span>)}</span></InfoRow>}
            </dl>
          </section>

          <section className="document-information-section document-drive-information">
            <div className="document-section-heading"><h2>Google Drive</h2>{driveLink && <a href={driveLink} target="_blank" rel="noreferrer">Open in Drive</a>}</div>
            <p className="document-version-note">Google Drive remains the source for this file and any Drive-managed revision history; the library does not make version copies.</p>
            <dl className="document-detail-list document-identifiers">
              <InfoRow label="File ID"><CopyDocumentIdentifier label="Google Drive file ID" value={document.drive_file_id} /></InfoRow>
              <InfoRow label="Folder ID"><CopyDocumentIdentifier label="Drive folder ID" value={document.drive_folder_id} /></InfoRow>
            </dl>
          </section>
        </aside>
      </div>

      {contentLinks && contentLinks.length > 0 && <section className="workspace-panel document-activity-panel">
        <div className="document-section-heading"><h2>Linked content</h2></div>
        <ul className="document-content-links">
          {contentLinks.map(link => <li key={link.id}>
            <Link href={`/content/${link.content_id}`}>{relatedContentName(link.contents as RelatedContent, "Content record")}</Link>
            <span>{assetCategories.find(category => category.id === link.asset_category)?.label ?? link.asset_category}</span>
          </li>)}
        </ul>
      </section>}

      <section className="workspace-panel document-activity-panel">
        <div className="document-section-heading"><h2>Document activity</h2><p>Changes are recorded without deleting the original Drive file.</p></div>
        {events?.length
          ? <ol className="document-activity-list">{events.map(event => <li key={event.id}>
            <strong>{event.event_type.replaceAll("_", " ")}</strong>
            <time dateTime={event.created_at}>{formatDate(event.created_at)}</time>
            <span>{activityMemberName(event.agency_members)}</span>
          </li>)}</ol>
          : <p className="document-muted-note">No activity history yet.</p>}
      </section>
    </div>
  </WorkspaceShell>;
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function relatedName(value: RelatedClient) {
  return Array.isArray(value) ? value[0]?.brand_name ?? "Agency" : value?.brand_name ?? "Agency";
}

function relatedMemberName(value: RelatedMember) {
  return Array.isArray(value) ? value[0]?.full_name ?? "Agency member" : value?.full_name ?? "Agency member";
}
function relatedContentName(value: RelatedContent, fallback: string) {
  return Array.isArray(value) ? value[0]?.title ?? fallback : value?.title ?? fallback;
}
function activityMemberName(value: unknown) {
  const member = value as RelatedMember;
  return relatedMemberName(member);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(value));
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function fileType(mime: string) {
  return ({
    "application/pdf": "PDF",
    "application/msword": "DOC",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "DOCX",
    "application/vnd.ms-excel": "XLS",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "XLSX",
    "application/vnd.ms-powerpoint": "PPT",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PPTX",
    "image/jpeg": "JPEG",
    "image/png": "PNG",
  } as Record<string, string>)[mime] ?? mime;
}
