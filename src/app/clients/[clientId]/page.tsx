import Link from "next/link";
import { Button, Input, Select, Table, Textarea } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { Feedback, WorkspaceSubmitButton } from "@/components/workspace/client-form";
import { archiveClientPillar, assignClientPackageFromServices, saveClientBrief, saveClientBrandStrategy, saveClientPillar, updateClientPackageStatusFromServices } from "@/app/actions/workspace-actions";
import { ClientWorkspaceOverview } from "@/components/workspace/client-workspace-overview";
import { BrandMark } from "@/components/workspace/client-portfolio-grid";
import { formatIdr, isFixtureMetadata, statusLabel as detailStatusLabel, stripFixtureMetadata } from "@/lib/client-detail-presentation";
import ClientBrandStrategy from "@/components/clients/ClientBrandStrategy";
import ClientServices from "@/components/clients/ClientServices";
import { PackageManagement, type WorkspacePackage } from "@/components/workspace/package-management";
import { mapClientServiceAssignments, mapClientServiceCatalog } from "@/lib/client-services";
import { getInitialClientBrandStrategyData, type ClientBrandStrategyRecord } from "@/lib/client-brand-strategy";
import "./workspace.css";

const tabs = [
  ["overview", "Ringkasan"],
  ["brief", "Brief"],
  ["packages", "Paket & Layanan"],
  ["strategy", "Strategi konten"],
  ["content", "Konten"],
  ["activity", "Aktivitas"],
] as const;

type Params = Record<string, string | string[] | undefined>;

const one = (params: Params, key: string) =>
  typeof params[key] === "string" ? params[key] : "";

const date = (value: string) =>
  new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeZone: "Asia/Jakarta",
  }).format(new Date(`${value.slice(0, 10)}T00:00:00+07:00`));

export default async function ClientDetailPage({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<Params> }) {
  const ctx = await getActiveWorkspaceContext(); if (!ctx) return <SetupNotice />;
  const [{ clientId }, query] = await Promise.all([params, searchParams]);
  const { data: client, error } = await ctx.supabase.from("clients").select("id,client_name,brand_name,contact_person,email,phone,address,industry,notes,status,created_at,updated_at").eq("id", clientId).is("deleted_at", null).maybeSingle();
  if (error || !client) return <WorkspaceShell title="Detail client" section="Ruang kerja / Client" memberName={ctx.member.full_name} memberEmail={ctx.member.email}><section className="workspace-panel"><p role="alert">Client tidak ditemukan atau tidak dapat dibuka.</p><Link className="ui-button" href="/clients">Kembali ke daftar client</Link></section></WorkspaceShell>;
  const activeTab = tabs.some(([key]) => key === one(query, "tab")) ? one(query, "tab") : "overview";
  const serviceView = one(query, "view") === "catalog" ? "catalog" : "client";
  const clientBrandName = stripFixtureMetadata(client.brand_name);
  const clientDisplayName = stripFixtureMetadata(client.client_name) || clientBrandName;
  const [{ data: activePackage, error: activePackageError }, { data: pillars }, { data: contentRows, error: contentLoadError }, { data: brief }, { data: allPackages, error: packageCatalogError }, { data: portfolioProfile }] = await Promise.all([
    ctx.supabase.from("client_packages").select("id,package_name_snapshot,package_description_snapshot,package_price_snapshot,start_date,end_date,status,package_id").eq("client_id", clientId).eq("status", "active").order("start_date", { ascending: false }).limit(1).maybeSingle(),
    activeTab === "strategy" || activeTab === "content" ? ctx.supabase.from("content_pillars").select("id,pillar_name,description,status,objective,target_audience,content_direction,example_topics").eq("client_id", clientId).order("pillar_name").limit(100) : Promise.resolve({ data: [] }),
    ["content", "activity"].includes(activeTab) ? ctx.supabase.from("contents").select("id,title,content_type,content_description,platform,pillar_id,workflow_status,created_at,updated_at,assigned_to,created_by").eq("client_id", clientId).is("deleted_at", null).order("updated_at", { ascending: false }).limit(activeTab === "content" ? 50 : 100) : Promise.resolve({ data: [], error: null }),
    ctx.supabase.from("client_briefs").select("*").eq("client_id", clientId).maybeSingle(),
    activeTab === "packages" ? ctx.supabase.from("packages").select("id,package_name,description,base_price,status").order("package_name").limit(100) : Promise.resolve({ data: [], error: null }),
    ctx.supabase.from("client_portfolio_profiles").select("logo_document_id").eq("client_id", clientId).maybeSingle(),
  ]);
  const packageIds = (allPackages ?? []).map(item => item.id);
  const { data: catalogQuotas, error: packageQuotaCatalogError } = activeTab === "packages" && packageIds.length
    ? await ctx.supabase.from("package_content_quotas").select("package_id,content_type,quota").in("package_id", packageIds).limit(1000)
    : { data: [], error: null };
  const workspacePackages: WorkspacePackage[] = (allPackages ?? []).map(item => ({
    id: item.id,
    package_name: stripFixtureMetadata(item.package_name),
    description: stripFixtureMetadata(item.description),
    base_price: item.base_price,
    status: item.status,
    quotas: (catalogQuotas ?? [])
      .filter(quota => quota.package_id === item.id)
      .map(quota => ({
        content_type: quota.content_type,
        quota: quota.quota,
      })),
  }));
  const activeCatalogRows = (allPackages ?? []).filter(item => item.status === "active");
  const serviceCatalog = mapClientServiceCatalog(
    activeCatalogRows.map(item => ({
      ...item,
      package_name: stripFixtureMetadata(item.package_name),
      description: stripFixtureMetadata(item.description),
    })),
    catalogQuotas ?? [],
  );
  const { data: assignments, error: assignmentsError } = activeTab === "packages" ? await ctx.supabase.from("client_packages").select("id,package_id,package_name_snapshot,package_description_snapshot,package_price_snapshot,start_date,end_date,status,created_at").eq("client_id", clientId).order("created_at", { ascending: false }).limit(30) : { data: [], error: null };
  const assignmentIds = (assignments ?? []).map(item => item.id);
  const [{ data: packageQuotas, error: packageQuotasError }, { data: quotaUsage, error: quotaUsageError }] = activeTab === "packages" && assignmentIds.length ? await Promise.all([
    ctx.supabase.from("client_package_quotas").select("id,client_package_id,content_type,quota").in("client_package_id", assignmentIds).limit(500),
    ctx.supabase.from("client_package_quota_usage").select("client_package_id,content_type,quota,used").in("client_package_id", assignmentIds).limit(500),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const serviceAssignments = mapClientServiceAssignments(
    (assignments ?? []).map(item => ({
      ...item,
      package_name_snapshot: stripFixtureMetadata(item.package_name_snapshot),
      package_description_snapshot: stripFixtureMetadata(item.package_description_snapshot),
    })),
    packageQuotas ?? [],
    quotaUsage ?? [],
    !quotaUsageError,
  );
  const clientsBrief = brief as Record<string, unknown> | null;
  const pillarInfo = new Map((pillars ?? []).map(p => [p.id, { description: p.description ?? "", objective: p.objective ?? "", target_audience: p.target_audience ?? "", direction: p.content_direction ?? "", example_topics: Array.isArray(p.example_topics) ? p.example_topics as string[] : [] }]));
  const contentIds = (contentRows ?? []).map(row => row.id);
  const [statusHistoryResult, clientTasksResult] = activeTab === "activity" ? await Promise.all([
    contentIds.length ? ctx.supabase.from("content_status_history").select("id,content_id,old_status,new_status,actor_id,created_at").in("content_id", contentIds).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
    ctx.supabase.from("tasks").select("id,title,description").eq("client_id", clientId).limit(100),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const clientTaskIds = (clientTasksResult.data ?? []).map(task => task.id);
  const [taskHistoryResult, approvalsResult] = activeTab === "activity" ? await Promise.all([
    clientTaskIds.length ? ctx.supabase.from("task_activity_logs").select("id,task_id,action,actor_id,created_at,old_value,new_value").in("task_id", clientTaskIds).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
    contentIds.length ? ctx.supabase.from("content_approvals").select("id,content_id,approval_status,created_by,created_at").in("content_id", contentIds).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const approvalIds = (approvalsResult.data ?? []).map(approval => approval.id);
  const approvalHistoryResult = activeTab === "activity" && approvalIds.length ? await ctx.supabase.from("content_approval_history").select("id,approval_id,actor_id,old_status,new_status,created_at").in("approval_id", approvalIds).order("created_at", { ascending: false }).limit(100) : { data: [], error: null };
  const activityAssignmentsResult = activeTab === "activity"
    ? await ctx.supabase.from("client_packages").select("id,package_name_snapshot,package_description_snapshot,package_price_snapshot,created_by,created_at").eq("client_id", clientId).order("created_at", { ascending: false }).limit(100)
    : { data: [], error: null };
  const activityAssignmentIds = (activityAssignmentsResult.data ?? []).map(item => item.id);
  const [briefVersionsResult, packageAuditResult] = activeTab === "activity" ? await Promise.all([
    brief ? ctx.supabase.from("client_brief_versions").select("id,version_number,snapshot_data,changed_by,created_at").eq("client_brief_id", brief.id).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
    activityAssignmentIds.length ? ctx.supabase.from("workspace_operation_audit_events").select("id,entity_id,actor_id,action,occurred_at").eq("entity_type", "client_packages").in("entity_id", activityAssignmentIds).order("occurred_at", { ascending: false }).limit(100) : Promise.resolve({ data: [], error: null }),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  const clientAuditResult = activeTab === "activity"
    ? await ctx.supabase.from("workspace_operation_audit_events").select("id,actor_id,action,occurred_at").eq("entity_type", "clients").eq("entity_id", clientId).order("occurred_at", { ascending: false }).limit(100)
    : { data: [], error: null };
  const contentApprovalsResult = activeTab === "content" && contentIds.length
    ? await ctx.supabase.from("content_approvals").select("id,content_id,approval_status,submitted_at").in("content_id", contentIds).order("submitted_at", { ascending: false }).limit(200)
    : { data: [], error: null };
  const assignedMemberIds = [...new Set((contentRows ?? []).map(row => row.assigned_to).filter((id): id is string => Boolean(id)))];
  const assignedMembersResult = activeTab === "content" && assignedMemberIds.length
    ? await ctx.supabase.from("agency_members").select("id,full_name").in("id", assignedMemberIds).limit(100)
    : { data: [], error: null };
  const activityActorIds = [...new Set([
    ...(statusHistoryResult.data ?? []).map(row => row.actor_id),
    ...(taskHistoryResult.data ?? []).map(row => row.actor_id),
    ...(approvalsResult.data ?? []).map(row => row.created_by),
    ...(approvalHistoryResult.data ?? []).map(row => row.actor_id),
    ...(activityAssignmentsResult.data ?? []).map(row => row.created_by),
    ...(packageAuditResult.data ?? []).map(row => row.actor_id),
    ...(clientAuditResult.data ?? []).map(row => row.actor_id),
    ...(briefVersionsResult.data ?? []).map(row => row.changed_by),
  ].filter((id): id is string => Boolean(id)))];
  const activityMembersResult = activeTab === "activity" && activityActorIds.length
    ? await ctx.supabase.from("agency_members").select("id,full_name").in("id", activityActorIds).limit(200)
    : { data: [], error: null };
  const clientContentNames = new Map((contentRows ?? []).map(row => [row.id, row.title]));
  const clientTaskNames = new Map((clientTasksResult.data ?? []).map(task => [task.id, task.title]));
  const fixtureContentIds = new Set((contentRows ?? []).filter(row => isFixtureMetadata(row.content_description)).map(row => row.id));
  const fixtureTaskIds = new Set((clientTasksResult.data ?? []).filter(task => isFixtureMetadata(task.description)).map(task => task.id));
  const fixtureAssignmentIds = new Set((activityAssignmentsResult.data ?? []).filter(row => isFixtureMetadata(row.package_name_snapshot) || isFixtureMetadata(row.package_description_snapshot)).map(row => row.id));
  const fixtureBriefVersionIds = new Set((briefVersionsResult.data ?? []).filter(row => {
    const snapshot = row.snapshot_data && typeof row.snapshot_data === "object" && !Array.isArray(row.snapshot_data) ? row.snapshot_data as Record<string, unknown> : {};
    return isFixtureMetadata(typeof snapshot.special_requirements === "string" ? snapshot.special_requirements : null)
      || isFixtureMetadata(typeof snapshot.additional_information === "string" ? snapshot.additional_information : null);
  }).map(row => row.id));
  const approvalContents = new Map((approvalsResult.data ?? []).map(approval => [approval.id, approval.content_id]));
  const activityAssignmentNames = new Map((activityAssignmentsResult.data ?? []).map(item => [item.id, stripFixtureMetadata(item.package_name_snapshot)]));
  const activityActors = new Map((activityMembersResult.data ?? []).map(member => [member.id, member.full_name]));
  const activityActorName = (id: string | null) => id ? activityActors.get(id) ?? "Anggota tidak tersedia" : "Aktor tidak tercatat";
  const clientActivity = [
    ...(briefVersionsResult.data ?? []).map(row => ({ id: `brief-${row.id}`, at: row.created_at, label: row.version_number === 1 ? "Brief dibuat" : "Brief diperbarui", detail: `Versi ${row.version_number}`, actor: activityActorName(row.changed_by), href: `/clients/${clientId}?tab=brief`, simulated: fixtureBriefVersionIds.has(row.id) })),
    ...(activityAssignmentsResult.data ?? []).map(row => ({ id: `package-created-${row.id}`, at: row.created_at, label: "Layanan ditambahkan", detail: `${stripFixtureMetadata(row.package_name_snapshot)} · ${formatIdr(Number(row.package_price_snapshot))}`, actor: activityActorName(row.created_by), href: `/clients/${clientId}?tab=packages`, simulated: fixtureAssignmentIds.has(row.id) })),
    ...(packageAuditResult.data ?? []).map(row => ({ id: `package-audit-${row.id}`, at: row.occurred_at, label: row.action === "cancelled" ? "Layanan dibatalkan" : row.action === "reactivated" ? "Layanan diaktifkan kembali" : "Status layanan diperbarui", detail: activityAssignmentNames.get(row.entity_id) ?? "Paket client", actor: activityActorName(row.actor_id), href: `/clients/${clientId}?tab=packages`, simulated: fixtureAssignmentIds.has(row.entity_id) })),
    ...(clientAuditResult.data ?? []).map(row => ({ id: `client-audit-${row.id}`, at: row.occurred_at, label: row.action === "archived" ? "Client diarsipkan" : row.action === "restored" ? "Status client dipulihkan" : "Status client diperbarui", detail: clientBrandName, actor: activityActorName(row.actor_id), href: `/clients/${clientId}`, simulated: false })),
    ...(statusHistoryResult.data ?? []).map(row => ({ id: `content-status-${row.id}`, at: row.created_at, label: row.old_status ? "Status konten diperbarui" : "Konten dibuat", detail: `${clientContentNames.get(row.content_id) ?? "Konten"}${row.old_status ? ` · ${detailStatusLabel(row.old_status)} → ${detailStatusLabel(row.new_status)}` : ""}`, actor: activityActorName(row.actor_id), href: `/content/${row.content_id}`, simulated: fixtureContentIds.has(row.content_id) })),
    ...(approvalsResult.data ?? []).map(row => ({ id: `approval-created-${row.id}`, at: row.created_at, label: "Review diajukan", detail: clientContentNames.get(row.content_id) ?? "Konten", actor: activityActorName(row.created_by), href: `/content/${row.content_id}`, simulated: fixtureContentIds.has(row.content_id) })),
    ...(taskHistoryResult.data ?? []).map(row => ({ id: `task-${row.id}`, at: row.created_at, label: taskActivityLabel(row.action), detail: taskActivityDetail(row.action, clientTaskNames.get(row.task_id) ?? "Task", row.old_value, row.new_value), actor: activityActorName(row.actor_id), href: `/tasks?client_id=${clientId}`, simulated: fixtureTaskIds.has(row.task_id) })),
    ...(approvalHistoryResult.data ?? []).map(row => { const contentId = approvalContents.get(row.approval_id); return { id: `approval-${row.id}`, at: row.created_at, label: "Keputusan review diperbarui", detail: `${clientContentNames.get(contentId ?? "") ?? "Konten"} · ${detailStatusLabel(row.old_status)} → ${detailStatusLabel(row.new_status)}`, actor: activityActorName(row.actor_id), href: contentId ? `/content/${contentId}` : `/clients/${clientId}?tab=content`, simulated: contentId ? fixtureContentIds.has(contentId) : false }; }),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  const { data: schedules } = activeTab === "overview" && contentIds.length ? await ctx.supabase.from("content_schedules").select("id,content_id,platform,scheduled_at,published_at,publication_status").in("content_id", contentIds).eq("publication_status", "scheduled").gte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(5) : activeTab === "content" && contentIds.length ? await ctx.supabase.from("content_schedules").select("id,content_id,platform,scheduled_at,published_at,publication_status").in("content_id", contentIds).order("scheduled_at", { ascending: false }).limit(100) : { data: [] };
  const scheduleByContent = new Map<string, NonNullable<typeof schedules>[number]>();
  for (const schedule of schedules ?? []) if (!scheduleByContent.has(schedule.content_id)) scheduleByContent.set(schedule.content_id, schedule);
  const { data: clientsPillars } = activeTab === "content" && contentRows?.length ? await ctx.supabase.from("content_pillars").select("id,pillar_name").in("id", contentRows.map(row => row.pillar_id).filter((v): v is string => Boolean(v))) : { data: [] };
  const pillarNames = new Map((clientsPillars ?? []).map(p => [p.id, p.pillar_name]));
  const approvalByContent = new Map<string, NonNullable<typeof contentApprovalsResult.data>[number]>();
  for (const approval of contentApprovalsResult.data ?? []) if (!approvalByContent.has(approval.content_id)) approvalByContent.set(approval.content_id, approval);
  const assignedMembers = new Map((assignedMembersResult.data ?? []).map(member => [member.id, member.full_name]));
  const contentSearch = one(query, "q").trim().slice(0, 120).toLocaleLowerCase("id-ID");
  const contentStatusFilter = one(query, "status");
  const visibleContentRows = (contentRows ?? []).filter(row =>
    (!contentSearch || [row.title, row.content_type, row.platform ?? "", row.pillar_id ? pillarNames.get(row.pillar_id) ?? "" : ""].some(value => value.toLocaleLowerCase("id-ID").includes(contentSearch)))
    && (!contentStatusFilter || row.workflow_status === contentStatusFilter));
  const contentStatuses = [...new Set((contentRows ?? []).map(row => row.workflow_status))].sort();
  const usageByAssignment = new Map<string, NonNullable<typeof quotaUsage>[number][]>();
  for (const q of quotaUsage ?? []) usageByAssignment.set(q.client_package_id, [...(usageByAssignment.get(q.client_package_id) ?? []), q]);
  const clientDescription = stripFixtureMetadata(brief?.brand_description);
  const initialClientBrandStrategy = getInitialClientBrandStrategyData(
    (clientsBrief ?? {}) as ClientBrandStrategyRecord,
  );

  return <WorkspaceShell title={clientBrandName} description={client.industry || undefined} section={`Ruang kerja / Client / ${clientBrandName}`} memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page client-workspace">
      <header className="client-workspace-identity">
        <div className="client-workspace-brand"><BrandMark name={clientBrandName} documentId={portfolioProfile?.logo_document_id} compact className="client-workspace-avatar" /><div><div className="client-workspace-name"><h2>{clientBrandName}</h2><span className={`workspace-status-badge workspace-status-${client.status}`}>{detailStatusLabel(client.status)}</span></div><p>{clientDisplayName}{client.industry ? ` · ${client.industry}` : ""}</p>{clientDescription && <p className="client-workspace-description">{clientDescription}</p>}<Link className="client-workspace-portfolio" href={`/clients/${clientId}/portfolio`}>Lihat portofolio client</Link></div></div>
        <div className="client-workspace-actions"><Link className="ui-button ui-button-primary" href={`/content?client_id=${clientId}`}>Buat konten</Link><Link className="ui-button" href={`/clients/${clientId}/edit`}>Ubah data client</Link><details className="client-workspace-more"><summary className="ui-button">Lainnya</summary><div><Link href={`/clients/${clientId}?tab=packages`}>Atur layanan</Link><Link href={`/tasks?client_id=${clientId}`}>Task client</Link><Link href={`/clients/${clientId}?tab=activity`}>Lihat aktivitas</Link></div></details></div>
      </header>
      <Feedback saved={one(query, "saved")} error={one(query, "error")} />
      <nav className="workspace-tabs" aria-label="Client detail sections">{tabs.map(([key, label]) => <Link key={key} href={`/clients/${clientId}?tab=${key}`} aria-current={activeTab === key ? "page" : undefined}>{label}</Link>)}</nav>

      {activeTab === "overview" && <ClientWorkspaceOverview supabase={ctx.supabase} client={client} activePackage={activePackage} packageError={!!activePackageError} />}

      {activeTab === "brief" && <div className="workspace-page client-brief-panel">
        <section className="workspace-panel">
          <div className="workspace-panel-header"><div><h2>Brief client</h2><p>{brief ? `Terakhir diperbarui ${date(brief.updated_at)}` : "Brief belum dibuat."}{brief ? ` · Versi ${brief.current_version}` : ""}</p></div></div>
          <ClientBrandStrategy
            key={clientId}
            clientId={clientId}
            clientName={clientBrandName}
            initialData={initialClientBrandStrategy}
            onSave={saveClientBrandStrategy.bind(null, clientId)}
          />
        </section>
        <section className="workspace-panel client-brief-panel">
          <div className="workspace-panel-header"><div><h2>Informasi bisnis tambahan</h2><p>Catat konteks operasional dan kanal pemasaran di luar strategi brand.</p></div></div>
          <form action={saveClientBrief.bind(null, clientId)} className="workspace-form client-brief-form">
            <fieldset><legend>Identitas bisnis</legend><Field name="business_background" label="Latar belakang bisnis" rows={4} value={asString(clientsBrief?.business_background)} /><Field name="brand_description" label="Deskripsi brand" rows={4} value={asString(clientsBrief?.brand_description)} /><div className="client-brief-industry"><span>Konteks industri</span><strong>{client.industry || "Belum dicatat"}</strong></div></fieldset>
            <fieldset><legend>Tujuan bisnis dan pemasaran</legend><Field name="business_objectives" label="Tujuan bisnis" rows={3} value={asString(clientsBrief?.business_objectives)} /><Field name="marketing_objectives" label="Tujuan pemasaran" rows={3} value={asString(clientsBrief?.marketing_objectives, clientsBrief?.objectives)} /></fieldset>
            <fieldset className="client-brief-references"><legend>Kanal dan informasi tambahan</legend><Field name="existing_social_media" label="Media sosial aktif (satu URL per baris)" value={asString(clientsBrief?.existing_social_media)} /><Field name="website_links" label="Tautan website (satu per baris)" value={asString(clientsBrief?.website_links)} /><Field name="marketing_notes" label="Catatan pemasaran" value={asString(clientsBrief?.marketing_notes)} /><Field name="special_requirements" label="Kebutuhan khusus" value={asString(clientsBrief?.special_requirements)} /></fieldset>
            <div className="form-actions"><WorkspaceSubmitButton variant="primary" pendingLabel="Menyimpan brief…">Simpan informasi tambahan</WorkspaceSubmitButton></div>
          </form>
        </section>
        {brief && <details className="brief-history"><summary>Riwayat versi brief</summary><BriefHistory supabase={ctx.supabase} briefId={brief.id} /></details>}
      </div>}

      {activeTab === "packages" && <div className="workspace-page client-package-page">
        <section className="client-service-switcher" aria-label="Paket dan layanan">
          <header className="client-service-switcher-heading">
            <h2>Paket &amp; Layanan</h2>
            <p>Kelola daftar paket dan pantau penggunaan layanan client.</p>
          </header>
          <nav className="client-service-switcher-options" aria-label="Bagian paket dan layanan">
            <Link
              href={`/clients/${clientId}?tab=packages&view=catalog`}
              className={`client-service-switcher-link${serviceView === "catalog" ? " is-active" : ""}`}
              aria-current={serviceView === "catalog" ? "page" : undefined}
            >
              Daftar Paket
            </Link>
            <Link
              href={`/clients/${clientId}?tab=packages&view=client`}
              className={`client-service-switcher-link${serviceView === "client" ? " is-active" : ""}`}
              aria-current={serviceView === "client" ? "page" : undefined}
            >
              Monitoring
            </Link>
          </nav>
        </section>

        {serviceView === "catalog" ? (
          <section className="client-service-view client-service-catalog-view">
            {packageCatalogError ? <p role="alert">Katalog paket tidak dapat dimuat. Coba muat ulang halaman.</p> : null}
            {packageQuotaCatalogError ? <p role="alert">Kuota katalog tidak dapat dimuat. Pengelolaan katalog tidak tersedia.</p> : null}
            {!packageCatalogError && !packageQuotaCatalogError && <PackageManagement
              packages={workspacePackages}
              returnTo={`/clients/${clientId}?tab=packages&view=catalog`}
            />}
          </section>
        ) : (
          <section className="client-service-view client-service-assignment-view">
            {activePackageError ? <p role="alert">Status paket client tidak dapat dimuat. Coba muat ulang halaman.</p> : null}
            {packageCatalogError ? <p role="alert">Katalog paket tidak dapat dimuat. Penambahan layanan tidak tersedia.</p> : null}
            {packageQuotaCatalogError ? <p role="alert">Kuota katalog tidak dapat dimuat. Penambahan layanan tidak tersedia.</p> : null}
            {assignmentsError ? <p role="alert">Riwayat paket tidak dapat dimuat. Coba muat ulang halaman.</p> : null}
            {packageQuotasError ? <p role="alert">Kuota paket tidak dapat dimuat. Coba muat ulang halaman.</p> : null}
            {!activePackageError && !assignmentsError && !packageQuotasError && <ClientServices
              clientId={clientId}
              clientName={clientDisplayName}
              packages={packageCatalogError || packageQuotaCatalogError ? [] : serviceCatalog}
              assignments={serviceAssignments}
              usageError={!!quotaUsageError}
              catalogError={!!(packageCatalogError || packageQuotaCatalogError)}
              onAssignPackage={assignClientPackageFromServices.bind(null, clientId)}
              onUpdatePackage={updateClientPackageStatusFromServices.bind(null, clientId)}
            />}
          </section>
        )}
      </div>}

      {activeTab === "strategy" && (
        <div className="workspace-page">
          <details className="workspace-panel client-pillar-create" open>
            <summary className="workspace-summary client-pillar-create-summary">
              <span>
                <strong>Buat pilar konten</strong>
                <small>Tentukan tema utama untuk mengarahkan ide konten client ini.</small>
              </span>
            </summary>
            <div className="workspace-form-wrap client-pillar-create-body">
              <PillarForm action={saveClientPillar.bind(null, clientId, null)} />
            </div>
          </details>
          <section className="workspace-panel">
            <header className="workspace-panel-header">
              <div>
                <h2>Pilar konten</h2>
                <p>Setiap pilar memiliki tujuan, audiens, dan arah konten tersendiri.</p>
              </div>
            </header>
            {pillars?.length ? (
              <div className="pillar-list">
                {pillars.map(pillar => (
                  <article className="pillar-item client-pillar-item" key={pillar.id}>
                    <div className="client-pillar-heading">
                      <h3>{stripFixtureMetadata(pillar.pillar_name)}</h3>
                      <span className={`workspace-status-badge workspace-status-${pillar.status}`}>{detailStatusLabel(pillar.status)}</span>
                    </div>
                    <form action={saveClientPillar.bind(null, clientId, pillar.id)} className="workspace-form client-pillar-form">
                      <label>Nama pilar<Input name="pillar_name" required maxLength={120} defaultValue={stripFixtureMetadata(pillar.pillar_name)} /></label>
                      <label>Deskripsi<Textarea name="description" defaultValue={stripFixtureMetadata(pillarInfo.get(pillar.id)?.description)} rows={3} /></label>
                      <label>Tujuan<Textarea name="objective" defaultValue={pillarInfo.get(pillar.id)?.objective ?? ""} rows={2} /></label>
                      <label>Target audiens<Textarea name="target_audience" defaultValue={pillarInfo.get(pillar.id)?.target_audience ?? ""} rows={2} /></label>
                      <label>Arah konten<Textarea name="direction" defaultValue={pillarInfo.get(pillar.id)?.direction ?? ""} rows={2} /></label>
                      <label>Contoh topik (satu per baris)<Textarea name="example_topics" defaultValue={(pillarInfo.get(pillar.id)?.example_topics ?? []).join("\n")} rows={3} /></label>
                      <div className="form-actions client-pillar-actions">
                        <WorkspaceSubmitButton variant="primary" pendingLabel="Memproses pilar…">{pillar.status === "archived" ? "Pulihkan pilar" : "Simpan pilar"}</WorkspaceSubmitButton>
                        {pillar.status === "active" && <WorkspaceSubmitButton variant="quiet" formAction={archiveClientPillar.bind(null, clientId, pillar.id)} className="ui-button-danger client-pillar-archive" pendingLabel="Mengarsipkan pilar…">Arsipkan pilar</WorkspaceSubmitButton>}
                      </div>
                    </form>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState title="Belum ada pilar konten">Tambahkan pilar untuk memberi arah yang konsisten pada perencanaan konten client ini.</EmptyState>
            )}
          </section>
        </div>
      )}

      {activeTab === "content" && <section className="workspace-panel client-content-panel"><div className="workspace-panel-header"><div><h2>Konten client</h2><p>{number(contentRows?.length ?? 0)} konten terbaru</p></div><div className="client-content-actions"><Link className="ui-button ui-button-primary" href={`/content?client_id=${clientId}`}>Buat konten</Link><Link href={`/content?client_id=${clientId}`}>Buka daftar konten</Link></div></div>{contentLoadError && <p role="alert">Konten client tidak dapat dimuat. Coba muat ulang halaman.</p>}{contentApprovalsResult.error && <p role="status">Status persetujuan sebagian konten belum tersedia.</p>}{assignedMembersResult.error && <p role="status">Informasi PIC sebagian konten belum tersedia.</p>}{contentRows?.length ? <><form method="get" action={`/clients/${clientId}`} className="client-content-filters"><input type="hidden" name="tab" value="content" /><label>Cari konten<Input type="search" name="q" maxLength={120} defaultValue={one(query, "q")} placeholder="Judul, jenis, platform, atau pilar" /></label><label>Status<Select name="status" defaultValue={contentStatusFilter}><option value="">Semua status</option>{contentStatuses.map(status => <option value={status} key={status}>{detailStatusLabel(status)}</option>)}</Select></label><Button type="submit">Terapkan</Button>{(contentSearch || contentStatusFilter) && <Link href={`/clients/${clientId}?tab=content`}>Hapus filter</Link>}</form>{visibleContentRows.length ? <div className="client-content-table-wrap"><Table label="Konten client"><thead><tr><th>Judul</th><th>Jenis</th><th>Platform</th><th>Pilar</th><th>Tanggal publikasi</th><th>PIC</th><th>Persetujuan</th><th>Status produksi</th></tr></thead><tbody>{visibleContentRows.map(row => { const schedule = scheduleByContent.get(row.id), approval = approvalByContent.get(row.id); return <tr key={row.id}><td><Link className="workspace-primary-link" href={`/content/${row.id}`}>{row.title}</Link></td><td>{row.content_type}</td><td>{schedule?.platform ?? row.platform ?? "-"}</td><td>{row.pillar_id ? pillarNames.get(row.pillar_id) ?? "-" : "-"}</td><td>{schedule?.scheduled_at ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(schedule.scheduled_at)) : "Belum dijadwalkan"}</td><td>{row.assigned_to ? assignedMembers.get(row.assigned_to) ?? "Anggota tidak tersedia" : "Belum ditentukan"}</td><td>{approval ? detailStatusLabel(approval.approval_status) : "Belum diajukan"}</td><td><span className="workspace-status-badge">{detailStatusLabel(row.workflow_status)}</span></td></tr>; })}</tbody></Table></div> : <EmptyState title={contentSearch || contentStatusFilter ? "Tidak ada konten yang cocok" : "Belum ada konten"} action={contentSearch || contentStatusFilter ? <Link className="ui-button" href={`/clients/${clientId}?tab=content`}>Hapus filter</Link> : <Link className="ui-button ui-button-primary" href={`/content?client_id=${clientId}`}>Buat konten pertama</Link>}>{contentSearch || contentStatusFilter ? "Ubah pencarian atau filter status untuk melihat hasil lain." : "Buat konten pertama untuk client ini."}</EmptyState>}</> : !contentLoadError && <EmptyState title="Belum ada konten" action={<Link className="ui-button ui-button-primary" href={`/content?client_id=${clientId}`}>Buat konten pertama</Link>}>Buat konten pertama untuk client ini.</EmptyState>}</section>}
      {activeTab === "activity" && <section className="workspace-panel client-activity-panel"><div className="workspace-panel-header"><div><h2>Aktivitas client</h2><p>Riwayat perubahan brief, layanan, konten, review, dan task yang tercatat. Data fixture diberi penanda simulasi.</p></div></div>{statusHistoryResult.error || clientTasksResult.error || taskHistoryResult.error || approvalsResult.error || approvalHistoryResult.error || activityAssignmentsResult.error || briefVersionsResult.error || packageAuditResult.error || clientAuditResult.error || activityMembersResult.error ? <p role="alert" className="workspace-inline-error">Sebagian aktivitas gagal dimuat. Data yang berhasil tersedia tetap ditampilkan.</p> : null}{clientActivity.length ? <ol className="client-activity-list">{clientActivity.map(item => <li key={item.id}><span className="client-activity-mark" aria-hidden="true" /><div><Link href={item.href}>{item.label}</Link>{item.simulated && <span className="client-activity-fixture">Simulasi</span>}<p>{item.detail}</p><small>Aktor: {item.actor}</small></div><time dateTime={item.at}>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(item.at))}</time></li>)}</ol> : !(statusHistoryResult.error || clientTasksResult.error || taskHistoryResult.error || approvalsResult.error || approvalHistoryResult.error || activityAssignmentsResult.error || briefVersionsResult.error || packageAuditResult.error || clientAuditResult.error || activityMembersResult.error) && <EmptyState title="Belum ada aktivitas">Perubahan dari brief, layanan, konten, review, dan task akan tampil saat tersedia di sistem.</EmptyState>}</section>}
    </div>
  </WorkspaceShell>;
}

function Field({ name, label, value, rows = 3 }: { name: string; label: string; value: string; rows?: number }) { return <label>{label}<Textarea name={name} rows={rows} defaultValue={stripFixtureMetadata(value)} /></label>; }
function PillarForm({ action }: { action: (form: FormData) => Promise<void> }) {
  return (
    <form action={action} className="workspace-form client-pillar-create-form">
      <p className="client-pillar-form-note">Mulai dari tema utama; detail lain bisa ditambahkan atau disesuaikan nanti.</p>
      <fieldset className="client-pillar-form-section">
        <legend>Gambaran pilar</legend>
        <div className="client-pillar-form-grid">
          <label className="client-pillar-field-wide">
            <span>Nama pilar <span className="client-pillar-required">Wajib</span></span>
            <Input name="pillar_name" required maxLength={120} placeholder="Contoh: Tips memilih bahan berkualitas" />
          </label>
          <label className="client-pillar-field-wide">
            Deskripsi
            <Textarea name="description" rows={2} placeholder="Jelaskan tema dan batasan topik dalam pilar ini." />
          </label>
        </div>
      </fieldset>
      <fieldset className="client-pillar-form-section">
        <legend>Arah konten</legend>
        <div className="client-pillar-form-grid">
          <label>
            Tujuan
            <Textarea name="objective" rows={2} placeholder="Apa yang ingin dicapai lewat konten ini?" />
          </label>
          <label>
            Target audiens
            <Textarea name="target_audience" rows={2} placeholder="Siapa yang ingin dijangkau?" />
          </label>
          <label>
            Arah konten
            <Textarea name="direction" rows={2} placeholder="Sudut pandang atau pendekatan yang cocok." />
          </label>
          <label>
            Contoh topik
            <Textarea name="example_topics" rows={3} placeholder={"Tulis satu ide per baris.\nContoh: Cara menyimpan produk dengan benar"} />
          </label>
        </div>
      </fieldset>
      <div className="form-actions client-pillar-create-actions">
        <small>Nama pilar wajib diisi.</small>
        <WorkspaceSubmitButton variant="primary" pendingLabel="Menyimpan pilar…">Tambah pilar</WorkspaceSubmitButton>
      </div>
    </form>
  );
}
function EmptyState({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) { return <div className="workspace-empty"><h3>{title}</h3><p>{children}</p>{action && <div className="client-empty-action">{action}</div>}</div>; }
function number(value: number) { return new Intl.NumberFormat("id-ID").format(value); }
function asString(value: unknown, fallback?: unknown) { if (typeof value === "string" && value.trim()) return value; if (typeof fallback === "string") return fallback; return typeof value === "string" ? value : ""; }
function taskActivityLabel(action: string) { return ({ task_created: "Task dibuat", status_changed: "Status task diperbarui", assignee_changed: "PIC task diperbarui", deadline_changed: "Tenggat task diperbarui" } as Record<string, string>)[action] ?? "Aktivitas task"; }
function taskActivityDetail(action: string, title: string, oldValue: unknown, newValue: unknown) {
  const previous = typeof oldValue === "string" ? oldValue : "";
  const next = typeof newValue === "string" ? newValue : "";
  if (action === "status_changed" && previous && next) return `${title} · ${detailStatusLabel(previous)} → ${detailStatusLabel(next)}`;
  if (action === "deadline_changed" && previous && next) return `${title} · ${previous} → ${next}`;
  return title;
}
type WorkspaceSupabase = NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>["supabase"];
async function BriefHistory({ supabase, briefId }: { supabase: WorkspaceSupabase; briefId: string }) { const { data } = await supabase.from("client_brief_versions").select("id,version_number,created_at").eq("client_brief_id", briefId).order("version_number", { ascending: false }).limit(20); return data?.length ? <ul className="workspace-compact-list">{data.map(row => <li key={row.id}><span>Versi {row.version_number}</span><time>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(row.created_at))}</time></li>)}</ul> : <p>Belum ada versi sebelumnya.</p>; }