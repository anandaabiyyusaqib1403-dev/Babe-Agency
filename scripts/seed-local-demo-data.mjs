import { pathToFileURL } from "node:url";
import {
  clients,
  contentIdeas,
  contentPlans,
  dateTimeFromNow,
  dayFromNow,
  demoId,
  DEMO_MARKER,
  fixtureCounts,
  packages,
  portfolioItems,
  projects,
  reports,
  workItems,
} from "./demo-fixtures.mjs";

const platformsWithSchedules = new Set(["approved", "published"]);
const contentStages = new Set([
  "idea", "brief", "in_production", "internal_review", "client_review",
  "approved", "published", "completed",
]);
const portfolioCategories = new Set([
  "Photography", "Videography", "Social Media Content", "Campaign",
  "Graphic Design", "Branding", "Other Projects",
]);
const marker = `${DEMO_MARKER} seed:v1`;
const clientByKey = new Map(clients.map((client) => [client.key, client]));
const projectByKey = new Map(projects.map((item) => [item.key, item]));
const contentByKey = new Map(contentPlans.map((item) => [item.key, item]));
const pillarByClientAndIndex = new Map();

for (const client of clients) {
  client.pillars.forEach((pillar, index) => {
    pillarByClientAndIndex.set(`${client.key}:${index}`, {
      id: demoId("pillar", `${client.key}:${index}`),
      client,
      name: pillar[0],
      description: pillar[1],
      topics: pillar[2],
    });
  });
}

function assertUnique(values, label) {
  if (new Set(values).size !== values.length) throw new Error(`duplicate_fixture_${label}`);
}

export function validateFixtures() {
  if (clients.length <= 20 || projects.length < 8 || portfolioItems.length < 10 || workItems.length < 20) {
    throw new Error("fixture_minimum_counts_not_met");
  }
  assertUnique(clients.map((item) => item.key), "client_keys");
  assertUnique(clients.map((item) => item.brand_name), "client_brands");
  assertUnique(clients.map((item) => item.email), "client_emails");
  assertUnique(packages.map((item) => item.key), "package_keys");
  assertUnique(projects.map((item) => item.key), "project_keys");
  assertUnique(portfolioItems.map((item) => item.key), "portfolio_keys");
  assertUnique(contentPlans.map((item) => item.key), "content_keys");
  assertUnique(contentIdeas.map((item) => item.key), "idea_keys");
  assertUnique(workItems.map((item) => item.key), "work_keys");
  assertUnique(reports.map((item) => item.key), "report_keys");

  for (const client of clients) {
    if (!client.email.endsWith(".example.test")) throw new Error(`non_reserved_demo_email:${client.key}`);
    if (!["lead", "active", "inactive"].includes(client.status)) throw new Error(`invalid_client_status:${client.key}`);
    if (client.pillars.length < 3 || client.pillars.length > 5) throw new Error(`invalid_pillar_count:${client.key}`);
    const digits = client.phone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || !client.phone.startsWith("+62 000 0000 ")) {
      throw new Error(`invalid_demo_phone:${client.key}`);
    }
    if (![client.client_name, client.brand_name, client.contact_person, client.address, client.description,
      client.personality, client.audience, client.positioning, client.business, client.objectives, client.pains,
      client.voice, client.notes].every((value) => typeof value === "string" && value.trim())) {
      throw new Error(`incomplete_client_fixture:${client.key}`);
    }
    for (const pillar of client.pillars) {
      if (!pillar[0]?.trim() || !pillar[1]?.trim() || !Array.isArray(pillar[2]) || pillar[2].length < 2) {
        throw new Error(`incomplete_content_pillar:${client.key}`);
      }
    }
  }
  for (const project of projects) {
    if (!clientByKey.has(project.client)) throw new Error(`orphan_project:${project.key}`);
  }
  for (const item of portfolioItems) {
    const owner = clientByKey.get(item.client);
    if (!owner || (item.project && projectByKey.get(item.project)?.client !== owner.key)) {
      throw new Error(`invalid_portfolio_relation:${item.key}`);
    }
    if (!portfolioCategories.has(item.category)) throw new Error(`invalid_portfolio_category:${item.key}`);
  }
  for (const content of contentPlans) {
    if (!clientByKey.has(content.client) || !contentStages.has(content.status)) {
      throw new Error(`invalid_content_plan:${content.key}`);
    }
  }
  for (const stage of ["idea", "brief", "in_production", "internal_review", "client_review", "approved", "published"]) {
    if (!contentPlans.some((content) => content.status === stage)) throw new Error(`missing_content_workflow_stage:${stage}`);
  }
  if (new Set(clients.map((client) => client.industry)).size < 8) throw new Error("industry_variety_below_fixture_target");
  if (!portfolioItems.some((item) => item.published) || !portfolioItems.some((item) => !item.published)) {
    throw new Error("portfolio_publication_status_variety_missing");
  }
  for (const work of workItems) {
    if (contentByKey.get(work.content)?.client !== work.client ||
      !["todo", "in_progress", "review", "revision", "done"].includes(work.status)) {
      throw new Error(`invalid_work_relation:${work.key}`);
    }
  }
  for (const idea of contentIdeas) {
    const client = clientByKey.get(idea.client);
    if (!client || !client.pillars[idea.pillarIndex]) throw new Error(`invalid_content_idea:${idea.key}`);
  }
  for (const report of reports) {
    if (!clientByKey.has(report.client)) throw new Error(`orphan_report:${report.key}`);
  }
  for (const item of packages) {
    if (item.price <= 0 || !item.scope || !item.frequency || !item.deliverables) {
      throw new Error(`invalid_package_fixture:${item.key}`);
    }
  }
  return fixtureCounts;
}

function usage() {
  console.log([
    "Validasi fixture (tanpa koneksi database):",
    "  node scripts/seed-local-demo-data.mjs --validate",
    "",
    "Seed lokal eksplisit:",
    "  Set NODE_ENV=development, BABE_DEMO_DATA=1, SUPABASE_URL, SUPABASE_ANON_KEY,",
    "  BABE_DEMO_EMAIL, dan BABE_DEMO_PASSWORD; lalu jalankan --apply.",
    "",
    "Hapus hanya baris fixture:",
    "  Set BABE_DEMO_CONFIRM_DELETE=1 dan SUPABASE_SERVICE_ROLE_KEY lokal; lalu jalankan --delete.",
    "  --delete selalu memverifikasi URL localhost:54321, kepemilikan, dan relasi sebelum menghapus.",
  ].join("\n"));
}

export function validateLocalDatabaseTarget(urlValue, args, env = process.env) {
  if (!urlValue) throw new Error("SUPABASE_URL_required");
  let url;
  try {
    url = new URL(urlValue);
  } catch {
    throw new Error("invalid_SUPABASE_URL");
  }
  const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
  if (url.protocol !== "http:" || !localHosts.has(url.hostname) || url.port !== "54321") {
    throw new Error("refusing_nonlocal_database_expected_http_localhost_54321");
  }
  if (env.NODE_ENV !== "development" || env.BABE_DEMO_DATA !== "1") {
    throw new Error("set_NODE_ENV_development_and_BABE_DEMO_DATA_1");
  }
  if (args.has("--apply") && args.has("--delete")) throw new Error("choose_one_operation");
  return { url: url.origin };
}

function requireLocalTarget(args) {
  const urlValue = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  return validateLocalDatabaseTarget(urlValue, args);
}

function failIfError(result, label) {
  if (result?.error) {
    const code = result.error.code ? ` (${result.error.code})` : "";
    throw new Error(`${label}${code}: ${result.error.message || "database operation failed"}`);
  }
  return result?.data;
}

function startsWithMarker(value) {
  return typeof value === "string" && value.startsWith(marker);
}

function sameValue(current, desired) {
  if (current === desired) return true;
  if (current == null || desired == null) return false;
  if (typeof desired === "number") return Number(current) === desired;
  if (typeof desired === "object") return JSON.stringify(current) === JSON.stringify(desired);
  return false;
}

function hasChanges(existing, desired, ignoredFields = []) {
  const ignored = new Set(ignoredFields);
  return Object.entries(desired).some(([key, value]) => !ignored.has(key) && !sameValue(existing[key], value));
}

export function planMarkedWrite(existing, desired, markerColumn, table = "record", keyColumn = "id") {
  if (!existing) return "insert";
  if (!startsWithMarker(existing[markerColumn])) {
    throw new Error(`refusing_to_overwrite_unmarked_${table}:${desired[keyColumn]}`);
  }
  return hasChanges(existing, desired) ? "update" : "skip";
}

export function selectCleanupIds(records, { allowedIds, keyColumn = "id", markerColumn }) {
  const allowed = new Set(allowedIds);
  return records.map((record) => {
    const id = record[keyColumn];
    if (!allowed.has(id)) throw new Error(`refusing_to_delete_unexpected_record:${id}`);
    if (markerColumn && !startsWithMarker(record[markerColumn])) {
      throw new Error(`refusing_to_delete_unmarked_record:${id}`);
    }
    return id;
  });
}

export function assertOwnedChildRows(rows, label, isOwned) {
  const unexpected = rows.find((row) => !isOwned(row));
  if (unexpected) {
    const identity = unexpected.id ?? unexpected.task_id ?? unexpected.client_id ?? unexpected.content_id ?? "unknown";
    throw new Error(`refusing_to_delete_unowned_${label}:${identity}`);
  }
  return rows;
}

export function selectExpectedApprovalRows(contents, approvalRows) {
  const contentById = new Map(contents.map((content) => [content.id, content]));
  const expectedByContent = new Map(contents.map((content) => [content.id, []]));
  for (const content of contentPlans) {
    const id = demoId("content", content.key);
    if (!expectedByContent.has(id)) continue;
    if (content.status === "internal_review") expectedByContent.get(id).push(["internal", "pending"]);
    if (content.status === "client_review") expectedByContent.get(id).push(["internal", "approved"], ["client", "pending"]);
    if (["approved", "published"].includes(content.status)) expectedByContent.get(id).push(["internal", "approved"], ["client", "approved"]);
  }
  const actualByContent = new Map(contents.map((content) => [content.id, []]));
  for (const approval of approvalRows) {
    const content = contentById.get(approval.content_id);
    if (!content || approval.created_by !== content.created_by || approval.reviewer_id !== content.created_by) {
      throw new Error(`refusing_to_delete_unowned_content_approval:${approval.id}`);
    }
    actualByContent.get(approval.content_id).push(approval);
  }
  for (const [contentId, expected] of expectedByContent) {
    const actual = actualByContent.get(contentId) ?? [];
    if (actual.length !== expected.length || expected.some(([stage, status]) =>
      actual.filter((row) => row.review_stage === stage && row.approval_status === status).length !== 1
    )) {
      throw new Error(`refusing_to_delete_unexpected_content_approvals:${contentId}`);
    }
  }
  return approvalRows;
}

export function selectExpectedApprovalHistoryRows(approvalRows, historyRows) {
  const expected = new Set(approvalRows.filter((row) => row.approval_status === "approved").map((row) => row.id));
  const grouped = new Map();
  for (const row of historyRows) {
    if (!expected.has(row.approval_id)) throw new Error(`refusing_to_delete_unexpected_approval_history:${row.id}`);
    grouped.set(row.approval_id, [...(grouped.get(row.approval_id) ?? []), row]);
  }
  for (const approvalId of expected) {
    const rows = grouped.get(approvalId) ?? [];
    if (rows.length !== 1 || rows[0].old_status !== "pending" || rows[0].new_status !== "approved" ||
      !startsWithMarker(rows[0].new_feedback)) {
      throw new Error(`refusing_to_delete_unexpected_approval_history:${approvalId}`);
    }
  }
  return historyRows;
}

export function selectExpectedCollaborators(tasks, collaborators) {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  return assertOwnedChildRows(collaborators, "task_collaborator", (row) => {
    const task = taskById.get(row.task_id);
    return Boolean(task) && row.id === demoId("task-collaborator", `${row.task_id}:${row.user_id}`) &&
      row.added_by === task.created_by && row.user_id !== task.assigned_to;
  });
}

async function findByKey(client, table, column, value, select = "*") {
  const result = await client.from(table).select(select).eq(column, value).maybeSingle();
  return failIfError(result, `read_${table}`);
}

export async function saveMarked(client, table, rows, keyColumn, markerColumn) {
  for (const row of rows) {
    const existing = await findByKey(client, table, keyColumn, row[keyColumn]);
    const plan = planMarkedWrite(existing, row, markerColumn, table, keyColumn);
    if (plan === "skip") continue;
    const result = plan === "update"
      ? await client.from(table).update(row).eq(keyColumn, row[keyColumn])
      : await client.from(table).insert(row);
    failIfError(result, `write_${table}`);
  }
}

export async function saveOwnedRows(client, table, rows, keyColumn, isOwned) {
  for (const row of rows) {
    const existing = await findByKey(client, table, keyColumn, row[keyColumn]);
    if (existing && !isOwned(existing)) throw new Error(`refusing_to_overwrite_unowned_${table}:${row[keyColumn]}`);
    if (existing && hasChanges(existing, row)) {
      throw new Error(`refusing_to_overwrite_changed_${table}:${row[keyColumn]}`);
    }
    if (existing) continue;
    const result = await client.from(table).insert(row);
    failIfError(result, `write_${table}`);
  }
}

async function saveContentRows(client, rows) {
  for (const row of rows) {
    const existing = await findByKey(client, "contents", "id", row.id);
    if (existing && !startsWithMarker(existing.production_notes)) {
      throw new Error(`refusing_to_overwrite_unmarked_contents:${row.id}`);
    }
    const data = { ...row };
    if (existing) delete data.workflow_status;
    if (existing && !hasChanges(existing, data)) continue;
    const result = existing ? await client.from("contents").update(data).eq("id", row.id) : await client.from("contents").insert(row);
    failIfError(result, "write_contents");
  }
}

async function removeMarked(client, table, rows, keyColumn, markerColumn) {
  const existingRows = [];
  for (const row of rows) {
    const existing = await findByKey(client, table, keyColumn, row[keyColumn], `${keyColumn},${markerColumn}`);
    if (existing) existingRows.push(existing);
  }
  const ids = selectCleanupIds(existingRows, { allowedIds: rows.map((row) => row[keyColumn]), keyColumn, markerColumn });
  for (const id of ids) {
    const result = await client.from(table).delete().eq(keyColumn, id);
    failIfError(result, `delete_${table}`);
  }
}

async function verifyMarked(client, table, rows, keyColumn, markerColumn) {
  const existingRows = [];
  for (const row of rows) {
    const existing = await findByKey(client, table, keyColumn, row[keyColumn], `${keyColumn},${markerColumn}`);
    if (existing) existingRows.push(existing);
  }
  selectCleanupIds(existingRows, { allowedIds: rows.map((row) => row[keyColumn]), keyColumn, markerColumn });
}

async function connect() {
  const apiKey = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!apiKey) throw new Error("SUPABASE_ANON_KEY_required");
  if (!process.env.BABE_DEMO_EMAIL || !process.env.BABE_DEMO_PASSWORD) {
    throw new Error("BABE_DEMO_EMAIL_and_BABE_DEMO_PASSWORD_required_use_existing_local_member");
  }
  const { createClient } = await import("@supabase/supabase-js");
  const { url } = requireLocalTarget(new Set(["--apply"]));
  const supabase = createClient(url, apiKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const signIn = await supabase.auth.signInWithPassword({
    email: process.env.BABE_DEMO_EMAIL,
    password: process.env.BABE_DEMO_PASSWORD,
  });
  failIfError(signIn, "local_member_sign_in");
  const user = signIn.data.user;
  if (!user) throw new Error("local_member_sign_in_returned_no_user");
  const member = await supabase.from("agency_members").select("id,full_name,is_active").eq("id", user.id).maybeSingle();
  failIfError(member, "verify_existing_member");
  if (!member.data?.is_active) throw new Error("signed_in_user_is_not_an_active_workspace_member");
  const settings = await supabase.from("agency_settings").select("id").eq("is_singleton", true).maybeSingle();
  failIfError(settings, "verify_local_workspace");
  if (!settings.data?.id) throw new Error("local_workspace_settings_missing");
  const members = await supabase.from("agency_members").select("id,full_name").eq("is_active", true);
  failIfError(members, "load_existing_workspace_members");
  return { supabase, user, workspaceId: settings.data.id, members: members.data ?? [] };
}

function asClientRow(client, userId) {
  return {
    id: demoId("client", client.key),
    client_code: `SIM-${client.key.toUpperCase()}`,
    client_name: client.client_name,
    brand_name: client.brand_name,
    contact_person: client.contact_person,
    email: client.email,
    phone: client.phone,
    address: client.address,
    industry: client.industry,
    status: client.status,
    notes: `${marker} ${client.notes}`,
    created_by: userId,
  };
}

function asPackageRow(pkg, userId) {
  return {
    id: demoId("package", pkg.key),
    package_name: pkg.package_name,
    description: `${marker} Cakupan: ${pkg.scope} Frekuensi: ${pkg.frequency} Deliverables: ${pkg.deliverables} Harga simulasi per bulan, bukan penawaran komersial.`,
    base_price: pkg.price,
    status: "active",
    created_by: userId,
  };
}

function assignmentRows(userId) {
  return clients.map((client, index) => {
    const pkg = packages[index % packages.length];
    return {
      id: demoId("client-package", client.key),
      client_id: demoId("client", client.key),
      package_id: demoId("package", pkg.key),
      start_date: dayFromNow(-60 - index),
      end_date: null,
      package_name_snapshot: `${marker} ${pkg.package_name.replace("[SIMULASI] ", "")}`,
      package_description_snapshot: `${marker} ${pkg.scope} Frekuensi: ${pkg.frequency} Deliverables: ${pkg.deliverables}`,
      package_price_snapshot: pkg.price,
      status: "active",
      created_by: userId,
    };
  });
}

function packageQuotaRows(packageRows) {
  return packageRows.flatMap((pkg, index) => [
    { id: demoId("package-quota", `${pkg.id}:Reels`), package_id: pkg.id, content_type: "Reels", quota: 4 + index },
    { id: demoId("package-quota", `${pkg.id}:Carousel`), package_id: pkg.id, content_type: "Carousel", quota: 4 },
  ]);
}

function assignmentQuotaRows(assignmentData) {
  return assignmentData.flatMap((assignment) => [
    { id: demoId("assignment-quota", `${assignment.id}:Reels`), client_package_id: assignment.id, content_type: "Reels", quota: 6 },
    { id: demoId("assignment-quota", `${assignment.id}:Carousel`), client_package_id: assignment.id, content_type: "Carousel", quota: 6 },
  ]);
}

function briefRows(userId) {
  return clients.map((client) => ({
    id: demoId("brief", client.key),
    client_id: demoId("client", client.key),
    business_background: client.business,
    brand_description: client.description,
    business_objectives: client.objectives,
    marketing_objectives: client.objectives,
    objectives: client.objectives,
    target_audience: client.audience,
    customer_persona: client.audience,
    customer_needs: client.pains,
    brand_personality: client.personality,
    brand_positioning: client.positioning,
    market_position: client.positioning,
    brand_voice: client.voice,
    communication_style: client.voice,
    visual_direction: `${client.personality}. Arah visual mendukung positioning: ${client.positioning}`,
    competitors: client.competitors,
    differentiation: client.positioning,
    marketing_notes: client.notes,
    special_requirements: `${marker} Hindari klaim faktual atau performa nyata; seluruh contoh hanya simulasi.`,
    additional_information: `${marker} Expected outcomes (simulasi): ${client.objectives}`,
    created_by: userId,
  }));
}

function pillarRows(userId) {
  return [...pillarByClientAndIndex.values()].map((pillar) => ({
    id: pillar.id,
    client_id: demoId("client", pillar.client.key),
    pillar_name: pillar.name,
    description: `${marker} ${pillar.description}`,
    objective: pillar.client.objectives,
    target_audience: pillar.client.audience,
    content_direction: pillar.description,
    example_topics: pillar.topics,
    status: "active",
    created_by: userId,
  }));
}

function contentRow(content, userId) {
  const client = clientByKey.get(content.client);
  const clientIndex = clients.findIndex((item) => item.key === client.key);
  const pillarIndex = (contentPlans.indexOf(content) + clientIndex) % client.pillars.length;
  const pillar = pillarByClientAndIndex.get(`${client.key}:${pillarIndex}`);
  const packageForClient = packages[clientIndex % packages.length];
  return {
    id: demoId("content", content.key),
    content_code: `SIM-${content.key.toUpperCase()}`,
    client_id: demoId("client", client.key),
    client_package_id: demoId("client-package", client.key),
    pillar_id: pillar.id,
    title: content.title,
    content_type: content.content_type,
    platform: content.platform,
    objective: client.objectives,
    brief: `${marker} ${client.voice} Target: ${client.audience}`,
    content_description: `${marker} ${client.description}`,
    campaign: `${marker} ${packageForClient.package_name}`,
    key_message: client.positioning,
    production_notes: `${marker} Alur simulasi untuk preview dan pengujian workflow.`,
    assigned_to: userId,
    workflow_status: ["internal_review", "client_review", "approved", "published"].includes(content.status)
      ? "in_production"
      : content.status,
    priority: content.priority,
    deadline: dayFromNow(content.dueOffset),
    created_by: userId,
  };
}

function projectRows() {
  return projects.map((project, index) => ({
    id: demoId("portfolio-project", project.key),
    client_id: demoId("client", project.client),
    name: project.name,
    description: `${marker} ${project.description} ${project.outcome}`,
    objective: project.objective,
    concept: project.concept,
    deliverables: project.deliverables,
    starts_on: dayFromNow(-180 + index * 3),
    ends_on: dayFromNow(-130 + index * 3),
  }));
}

function portfolioRows() {
  const publishedByClient = new Map();
  for (const content of contentPlans.filter((item) => item.status === "published")) {
    const key = content.client;
    if (!publishedByClient.has(key)) publishedByClient.set(key, []);
    publishedByClient.get(key).push(content);
  }
  return portfolioItems.map((item, index) => {
    const relatedContent = (publishedByClient.get(item.client) ?? [])[0];
    return {
      id: demoId("portfolio-item", item.key),
      client_id: demoId("client", item.client),
      project_id: item.project ? demoId("portfolio-project", item.project) : null,
      content_id: relatedContent ? demoId("content", relatedContent.key) : null,
      title: item.title,
      description: `${marker} ${item.outcome} Hasil merupakan ilustrasi simulasi, bukan klaim performa aktual.`,
      category: item.category,
      completed_on: dayFromNow(-50 + index),
      platform: item.platform,
      publication_status: item.published ? "published" : "draft",
      document_ids: [],
      featured: item.featured,
      sort_order: index + 1,
    };
  });
}

export async function ensureReview(supabase, contentId, stage, wantedStatus, reviewerId) {
  const result = await supabase.from("content_approvals")
    .select("id,reviewer_id,approval_status")
    .eq("content_id", contentId)
    .eq("review_stage", stage)
    .order("submitted_at", { ascending: false });
  const approvals = failIfError(result, "read_content_approvals") ?? [];
  const latest = approvals[0];
  if (latest?.approval_status === wantedStatus) return latest.id;
  const pending = latest?.approval_status === "pending" ? latest : null;
  if (pending) {
    if (wantedStatus === "pending") return pending.id;
    if (pending.reviewer_id !== reviewerId) throw new Error(`demo_approval_pending_for_another_workspace_member:${contentId}:${stage}`);
    const reviewed = await supabase.rpc("review_content_approval", {
      p_approval_id: pending.id,
      p_decision: "approved",
      p_feedback: `${marker} Review disetujui untuk kebutuhan simulasi.`,
    });
    failIfError(reviewed, "approve_demo_content");
    return pending.id;
  }
  if (approvals.length) throw new Error(`demo_approval_history_conflicts_with_fixture:${contentId}:${stage}`);
  const submitted = await supabase.rpc("submit_workflow_review", {
    p_content_id: contentId,
    p_reviewer_id: reviewerId,
    p_stage: stage,
  });
  const approvalId = failIfError(submitted, "submit_demo_content_review");
  if (!approvalId) throw new Error(`demo_review_rpc_returned_no_approval:${contentId}:${stage}`);
  if (wantedStatus === "approved") {
    const reviewed = await supabase.rpc("review_content_approval", {
      p_approval_id: approvalId,
      p_decision: "approved",
      p_feedback: `${marker} Review disetujui untuk kebutuhan simulasi.`,
    });
    failIfError(reviewed, "approve_demo_content");
  }
  return approvalId;
}

async function seedWorkflowApprovals(supabase, content, userId) {
  const contentId = demoId("content", content.key);
  if (content.status === "internal_review") {
    await ensureReview(supabase, contentId, "internal", "pending", userId);
  } else if (content.status === "client_review") {
    await ensureReview(supabase, contentId, "internal", "approved", userId);
    await ensureReview(supabase, contentId, "client", "pending", userId);
  } else if (["approved", "published"].includes(content.status)) {
    await ensureReview(supabase, contentId, "internal", "approved", userId);
    await ensureReview(supabase, contentId, "client", "approved", userId);
  }
}

function scheduleRows(userId) {
  return contentPlans.filter((content) => platformsWithSchedules.has(content.status)).map((content) => {
    const isPublished = content.status === "published";
    return {
      id: demoId("schedule", content.key),
      content_id: demoId("content", content.key),
      client_id: demoId("client", content.client),
      platform: content.platform,
      scheduled_at: dateTimeFromNow(isPublished ? -5 : 2 + contentPlans.indexOf(content), 11),
      published_at: isPublished ? dateTimeFromNow(-5, 11) : null,
      publication_status: isPublished ? "published" : "scheduled",
      post_url: isPublished ? `https://example.test/demo/${content.key}` : null,
      responsible_user_id: userId,
      notes: `${marker} Jadwal simulasi, tidak mengirim atau menjadwalkan publikasi ke platform.`,
    };
  });
}

function workTaskRows(userId, workspaceId) {
  return workItems.map((item, index) => {
    const dueDate = dayFromNow(item.dueOffset);
    const startDate = dayFromNow(item.startOffset);
    const weekStart = new Date(`${dueDate}T00:00:00Z`);
    weekStart.setUTCDate(weekStart.getUTCDate() - ((weekStart.getUTCDay() + 6) % 7));
    const weekStartDay = weekStart.toISOString().slice(0, 10);
    return {
      id: demoId("work-task", item.key),
      workspace_id: workspaceId,
      client_id: demoId("client", item.client),
      task_code: `SIM-WORK-${String(index + 1).padStart(3, "0")}`,
      title: item.title,
      description: `${marker} Tugas terhubung ke client dan konten planner yang sesuai.`,
      task_scope: "client",
      created_by: userId,
      assigned_to: userId,
      start_date: startDate,
      due_date: dueDate,
      period_month: `${weekStartDay.slice(0, 7)}-01`,
      period_week_start: weekStartDay,
      priority: item.priority,
      status: item.status,
      scheduled_start_at: dateTimeFromNow(item.startOffset, 9 + (index % 4)),
      scheduled_end_at: dateTimeFromNow(item.startOffset, 10 + (index % 4)),
      content_id: demoId("content", item.content),
      calendar_notes: `${marker} PIC: member workspace aktif. Collaborator hanya memakai member aktif yang sudah ada.`,
    };
  });
}

function reportRows(userId) {
  return reports.map((report) => {
    const firstOfCurrentMonth = new Date(`${dayFromNow(0)}T00:00:00Z`);
    firstOfCurrentMonth.setUTCDate(1);
    firstOfCurrentMonth.setUTCMonth(firstOfCurrentMonth.getUTCMonth() - report.periodMonthsAgo);
    const firstOfNextMonth = new Date(firstOfCurrentMonth);
    firstOfNextMonth.setUTCMonth(firstOfNextMonth.getUTCMonth() + 1);
    const start = firstOfCurrentMonth.toISOString().slice(0, 10);
    const end = new Date(firstOfNextMonth.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    return {
      id: demoId("monthly-report", report.key),
      client_id: demoId("client", report.client),
      period_type: "monthly",
      period_start: start,
      period_end: end,
      work_summary: `${marker} Ringkasan pekerjaan dan angka di laporan ini adalah ilustrasi.`,
      evaluation: "Simulasi: format konten edukasi menunjukkan respons yang stabil.",
      challenges: "Simulasi: variasi jadwal produksi perlu diselaraskan dengan agenda client.",
      next_plan: "Simulasi: uji format video pendek dan evaluasi metrik pada periode berikutnya.",
      created_by: userId,
    };
  });
}

function recordKeyRows(rows, keyColumn = "id") {
  return rows.map((row) => ({ [keyColumn]: row[keyColumn] }));
}

async function seed(supabase, user, workspaceId, members) {
  const clientRows = clients.map((client) => asClientRow(client, user.id));
  const packageRows = packages.map((pkg) => asPackageRow(pkg, user.id));
  const assignmentData = assignmentRows(user.id);
  const briefs = briefRows(user.id);
  const pillars = pillarRows(user.id);
  const contents = contentPlans.map((content) => contentRow(content, user.id));
  const ideas = contentIdeas.map(([key, title, clientKey, pillarIndex]) => {
    const client = clientByKey.get(clientKey);
    const pillar = pillarByClientAndIndex.get(`${clientKey}:${pillarIndex}`);
    return {
      id: demoId("content-idea", key),
      client_id: demoId("client", clientKey),
      pillar_id: pillar.id,
      title,
      content_type: "Reels",
      objective: client.objectives,
      concept: `${marker} ${client.voice} Target: ${client.audience}`,
      creative_reference: `${marker} Reference direction disusun khusus untuk simulasi lokal.`,
      platform: "Instagram",
      priority: 2,
      status: "new_idea",
      created_by: user.id,
    };
  });
  const pkgQuotas = packageQuotaRows(packageRows);
  const assignmentQuotas = assignmentQuotaRows(assignmentData);

  await saveMarked(supabase, "clients", clientRows, "id", "notes");
  await saveMarked(supabase, "packages", packageRows, "id", "description");
  await saveOwnedRows(supabase, "package_content_quotas", pkgQuotas, "id", (row) => packageRows.some((pkg) => pkg.id === row.package_id));
  await saveMarked(supabase, "client_packages", assignmentData, "id", "package_description_snapshot");
  await saveOwnedRows(supabase, "client_package_quotas", assignmentQuotas, "id", (row) => assignmentData.some((assignment) => assignment.id === row.client_package_id));
  await saveMarked(supabase, "client_briefs", briefs, "id", "additional_information");
  await saveMarked(supabase, "content_pillars", pillars, "id", "description");
  await saveContentRows(supabase, contents);

  for (const content of contentPlans) {
    await seedWorkflowApprovals(supabase, content, user.id);
    const desired = content.status;
    if (!["internal_review", "client_review", "approved", "published"].includes(desired)) {
      const result = await supabase.from("contents").update({ workflow_status: desired }).eq("id", demoId("content", content.key));
      failIfError(result, "set_content_workflow");
    } else {
      const approvalState = desired === "internal_review" ? "internal_review" :
        desired === "client_review" ? "client_review" : "approved";
      const current = await findByKey(supabase, "contents", "id", demoId("content", content.key), "id,workflow_status");
      if (current?.workflow_status !== approvalState && current?.workflow_status !== "published") {
        const result = await supabase.from("contents").update({ workflow_status: approvalState }).eq("id", current.id);
        failIfError(result, "set_approved_content_workflow");
      }
    }
  }

  const schedules = scheduleRows(user.id);
  for (const schedule of schedules) {
    const existing = await findByKey(supabase, "content_schedules", "id", schedule.id);
    if (existing && (existing.content_id !== schedule.content_id || !startsWithMarker(existing.notes))) {
      throw new Error(`refusing_to_overwrite_unowned_content_schedule:${schedule.id}`);
    }
    if (existing && !hasChanges(existing, schedule)) continue;
    const result = existing ? await supabase.from("content_schedules").update(schedule).eq("id", schedule.id) : await supabase.from("content_schedules").insert(schedule);
    failIfError(result, "write_content_schedules");
  }

  const projectsData = projectRows();
  await saveMarked(supabase, "client_portfolio_projects", projectsData, "id", "description");
  const portfolioProfileRows = clients.map((client) => ({
    client_id: demoId("client", client.key),
    description: client.description,
    services: ["Strategi konten", "Produksi kreatif", "Pengelolaan media sosial"],
    colors: ["#254C3E", "#DCE8DE", "#F6F5F0"],
    typography: "Sans-serif modern (simulasi)",
    visual_direction: `${client.personality}. ${client.positioning}`,
    links: [],
    references_text: `${marker} Data profil portfolio simulasi; tautan dan media eksternal tidak ditambahkan.`,
    logo_document_id: null,
    cover_document_id: null,
  }));
  await saveMarked(supabase, "client_portfolio_profiles", portfolioProfileRows, "client_id", "references_text");
  const portfolioData = portfolioRows();
  await saveMarked(supabase, "client_portfolio_items", portfolioData, "id", "description");

  const taskData = workTaskRows(user.id, workspaceId);
  await saveMarked(supabase, "work_tasks", taskData, "id", "calendar_notes");
  const collaborator = members.find((member) => member.id !== user.id);
  if (collaborator) {
    for (const task of taskData.filter((_, index) => index % 2 === 0)) {
      const row = {
        id: demoId("task-collaborator", `${task.id}:${collaborator.id}`),
        task_id: task.id,
        user_id: collaborator.id,
        added_by: user.id,
      };
      const existing = await findByKey(supabase, "work_task_collaborators", "id", row.id);
      if (existing && (existing.task_id !== row.task_id || existing.user_id !== row.user_id || existing.added_by !== row.added_by)) {
        throw new Error(`refusing_to_overwrite_unowned_task_collaborator:${row.id}`);
      }
      const byPair = await supabase.from("work_task_collaborators").select("id,task_id,user_id")
        .eq("task_id", row.task_id).eq("user_id", row.user_id).maybeSingle();
      failIfError(byPair, "check_work_task_collaborator");
      if (byPair.data && byPair.data.id !== row.id) {
        throw new Error(`refusing_to_overwrite_existing_task_collaborator:${row.task_id}`);
      }
      const result = existing
        ? await supabase.from("work_task_collaborators").update(row).eq("id", row.id)
        : await supabase.from("work_task_collaborators").insert(row);
      failIfError(result, "write_work_task_collaborators");
    }
  } else {
    console.warn("Tidak ada member workspace lain yang dapat dilihat; PIC tetap memakai member aktif saat ini dan collaborator tidak dibuat.");
  }

  await saveMarked(supabase, "monthly_reports", reportRows(user.id), "id", "work_summary");
  console.log(`Seed simulasi selesai untuk ${clientRows.length} client, ${portfolioData.length} portfolio items, ${taskData.length} work items.`);
  console.log(`Member aktif yang dipakai sebagai PIC: ${members.find((member) => member.id === user.id)?.full_name || "member workspace"}.`);
  console.log("Semua kontak, harga, outcome, konten, dan laporan ditandai sebagai data simulasi.");
}

async function remove(url) {
  const { createClient } = await import("@supabase/supabase-js");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY_required_for_local_task_cleanup");
  if (process.env.BABE_DEMO_CONFIRM_DELETE !== "1") throw new Error("set_BABE_DEMO_CONFIRM_DELETE_1_to_confirm_fixture_removal");
  const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const ids = {
    clients: clients.map((client) => demoId("client", client.key)),
    packages: packages.map((pkg) => demoId("package", pkg.key)),
    assignments: clients.map((client) => demoId("client-package", client.key)),
    briefs: clients.map((client) => demoId("brief", client.key)),
    pillars: [...pillarByClientAndIndex.values()].map((item) => item.id),
    contents: contentPlans.map((content) => demoId("content", content.key)),
    ideas: contentIdeas.map(([key]) => demoId("content-idea", key)),
    projectRows: projects.map((project) => demoId("portfolio-project", project.key)),
    portfolio: portfolioItems.map((item) => demoId("portfolio-item", item.key)),
    tasks: workItems.map((item) => demoId("work-task", item.key)),
    reports: reports.map((report) => demoId("monthly-report", report.key)),
  };
  const allClientRows = clients.map((client) => ({ id: demoId("client", client.key) }));
  const scheduleIds = contentPlans.filter((item) => platformsWithSchedules.has(item.status)).map((item) => demoId("schedule", item.key));
  const taskIds = ids.tasks;
  const expectedContentIds = new Set(ids.contents);
  const expectedIdeaIds = new Set(ids.ideas);
  const expectedPillarIds = new Set(ids.pillars);
  const expectedBriefIds = new Set(ids.briefs);
  const expectedAssignmentIds = new Set(ids.assignments);
  const expectedReportIds = new Set(ids.reports);
  const expectedPackageRows = packages.map((pkg) => ({ id: demoId("package", pkg.key) }));
  const expectedAssignments = clients.map((client) => ({ id: demoId("client-package", client.key) }));
  const expectedPackageQuotas = packageQuotaRows(expectedPackageRows);
  const expectedAssignmentQuotas = assignmentQuotaRows(expectedAssignments);

  const readChildren = async (table, columns, foreignKey, foreignIds, label) => {
    if (!foreignIds.length) return [];
    const result = await admin.from(table).select(columns).in(foreignKey, foreignIds);
    return failIfError(result, label) ?? [];
  };
  const deleteIds = async (table, rows, label) => {
    if (!rows.length) return;
    failIfError(await admin.from(table).delete().in("id", rows.map((row) => row.id)), label);
  };

  await verifyMarked(admin, "clients", allClientRows, "id", "notes");
  await verifyMarked(admin, "packages", recordKeyRows(ids.packages), "id", "description");
  await verifyMarked(admin, "client_packages", recordKeyRows(ids.assignments), "id", "package_description_snapshot");
  await verifyMarked(admin, "client_briefs", recordKeyRows(ids.briefs), "id", "additional_information");
  await verifyMarked(admin, "content_pillars", recordKeyRows(ids.pillars), "id", "description");
  await verifyMarked(admin, "contents", recordKeyRows(ids.contents), "id", "production_notes");
  await verifyMarked(admin, "content_ideas", recordKeyRows(ids.ideas), "id", "creative_reference");
  await verifyMarked(admin, "client_portfolio_projects", recordKeyRows(ids.projectRows), "id", "description");
  await verifyMarked(admin, "client_portfolio_items", recordKeyRows(ids.portfolio), "id", "description");
  await verifyMarked(admin, "client_portfolio_profiles", clients.map((client) => ({ client_id: demoId("client", client.key) })), "client_id", "references_text");
  await verifyMarked(admin, "monthly_reports", recordKeyRows(ids.reports), "id", "work_summary");
  await verifyMarked(admin, "work_tasks", recordKeyRows(ids.tasks), "id", "calendar_notes");

  const [contents, schedules, scheduleHistory, approvals, portfolioRowsInDb, projectRowsInDb, briefVersions,
    assignmentQuotas, packageQuotas, reportVersions, revisions, collaborators, taskRows,
    taskChecklists, taskAttachments, taskActivities, taskNotifications, ideasInDb, pillarsInDb,
    assignmentsByClient, assignmentsByPackage, reportsInDb, legacyTasks, socialReports, creativeBriefs,
    storyboards, teamMembers, documentLinks, documents, invoices, performances, briefsByClient,
    contentStatusHistory] = await Promise.all([
    readChildren("contents", "id,client_id,created_by,workflow_status,production_notes", "client_id", ids.clients, "verify_demo_contents"),
    readChildren("content_schedules", "id,content_id,notes", "content_id", ids.contents, "verify_demo_schedules"),
    readChildren("content_schedule_history", "id,content_schedule_id", "content_schedule_id", scheduleIds, "verify_demo_schedule_history"),
    readChildren("content_approvals", "id,content_id,review_stage,approval_status,reviewer_id,created_by", "content_id", ids.contents, "verify_demo_content_approvals"),
    readChildren("client_portfolio_items", "id,client_id,project_id", "client_id", ids.clients, "verify_demo_portfolio_items"),
    readChildren("client_portfolio_projects", "id,client_id", "client_id", ids.clients, "verify_demo_portfolio_projects"),
    readChildren("client_brief_versions", "id,client_brief_id,version_number,snapshot_data", "client_brief_id", ids.briefs, "verify_demo_brief_versions"),
    readChildren("client_package_quotas", "id,client_package_id", "client_package_id", ids.assignments, "verify_demo_client_package_quotas"),
    readChildren("package_content_quotas", "id,package_id", "package_id", ids.packages, "verify_demo_package_quotas"),
    readChildren("monthly_report_versions", "id,monthly_report_id", "monthly_report_id", ids.reports, "verify_demo_monthly_report_versions"),
    readChildren("content_revisions", "id,content_id", "content_id", ids.contents, "verify_demo_content_revisions"),
    readChildren("work_task_collaborators", "id,task_id,user_id,added_by", "task_id", taskIds, "verify_demo_task_collaborators"),
    readChildren("work_tasks", "id,client_id,created_by,assigned_to,calendar_notes", "client_id", ids.clients, "verify_demo_work_tasks"),
    readChildren("work_task_checklists", "id,task_id", "task_id", taskIds, "verify_demo_task_checklists"),
    readChildren("work_task_attachments", "id,task_id", "task_id", taskIds, "verify_demo_task_attachments"),
    readChildren("work_task_activities", "id,task_id", "task_id", taskIds, "verify_demo_task_activities"),
    readChildren("work_task_notifications", "id,task_id", "task_id", taskIds, "verify_demo_task_notifications"),
    readChildren("content_ideas", "id,client_id,creative_reference", "client_id", ids.clients, "verify_demo_content_ideas"),
    readChildren("content_pillars", "id,client_id,description", "client_id", ids.clients, "verify_demo_content_pillars"),
    readChildren("client_packages", "id,client_id,package_id,package_description_snapshot", "client_id", ids.clients, "verify_demo_client_packages"),
    readChildren("client_packages", "id,client_id,package_id,package_description_snapshot", "package_id", ids.packages, "verify_demo_package_assignments"),
    readChildren("monthly_reports", "id,client_id,work_summary", "client_id", ids.clients, "verify_demo_monthly_reports"),
    readChildren("tasks", "id,client_id", "client_id", ids.clients, "verify_demo_legacy_tasks"),
    readChildren("social_reports", "id,client_id", "client_id", ids.clients, "verify_demo_social_reports"),
    readChildren("content_creative_briefs", "id,content_id", "content_id", ids.contents, "verify_demo_content_creative_briefs"),
    readChildren("content_storyboards", "id,content_id", "content_id", ids.contents, "verify_demo_content_storyboards"),
    readChildren("content_team_members", "content_id,member_id", "content_id", ids.contents, "verify_demo_content_team_members"),
    readChildren("content_document_links", "id,content_id", "content_id", ids.contents, "verify_demo_content_document_links"),
    readChildren("agency_documents", "id,client_id", "client_id", ids.clients, "verify_demo_client_documents"),
    readChildren("invoices", "id,client_id,client_package_id", "client_id", ids.clients, "verify_demo_client_invoices"),
    readChildren("performances", "id,client_id", "client_id", ids.clients, "verify_demo_client_performances"),
    readChildren("client_briefs", "id,client_id,additional_information", "client_id", ids.clients, "verify_demo_client_briefs"),
    readChildren("content_status_history", "id,content_id", "content_id", ids.contents, "verify_demo_content_status_history"),
  ]);
  assertOwnedChildRows(contents, "content", (row) =>
    expectedContentIds.has(row.id) && startsWithMarker(row.production_notes));
  assertOwnedChildRows(ideasInDb, "content_idea", (row) =>
    expectedIdeaIds.has(row.id) && startsWithMarker(row.creative_reference));
  assertOwnedChildRows(pillarsInDb, "content_pillar", (row) =>
    expectedPillarIds.has(row.id) && startsWithMarker(row.description));
  assertOwnedChildRows(briefsByClient, "client_brief", (row) =>
    expectedBriefIds.has(row.id) && startsWithMarker(row.additional_information));
  assertOwnedChildRows(assignmentsByClient, "client_package", (row) =>
    expectedAssignmentIds.has(row.id) && startsWithMarker(row.package_description_snapshot));
  assertOwnedChildRows(assignmentsByPackage, "package_assignment", (row) =>
    expectedAssignmentIds.has(row.id) && startsWithMarker(row.package_description_snapshot));
  assertOwnedChildRows(reportsInDb, "monthly_report", (row) =>
    expectedReportIds.has(row.id) && startsWithMarker(row.work_summary));
  if (legacyTasks.length || socialReports.length || documents.length || invoices.length || performances.length) {
    throw new Error("refusing_to_delete_clients_with_non_fixture_tasks_reports_documents_invoices_or_performance");
  }
  if (creativeBriefs.length || storyboards.length || teamMembers.length || documentLinks.length) {
    throw new Error("refusing_to_delete_content_with_non_fixture_descendants");
  }
  const scheduleExpected = new Set(scheduleIds);
  assertOwnedChildRows(schedules, "content_schedule", (row) =>
    scheduleExpected.has(row.id) && ids.contents.includes(row.content_id) && startsWithMarker(row.notes));
  const approvalRows = selectExpectedApprovalRows(contents, approvals);
  const feedback = await readChildren("content_review_feedback", "id,approval_id", "approval_id",
    approvalRows.map((row) => row.id), "verify_demo_review_feedback");
  const historyRows = await readChildren("content_approval_history", "id,approval_id,old_status,new_status,new_feedback",
    "approval_id", approvalRows.map((row) => row.id), "verify_demo_approval_history");
  const approvalHistory = selectExpectedApprovalHistoryRows(approvalRows, historyRows);
  if (feedback.length) throw new Error("refusing_to_delete_content_with_review_feedback");
  if (revisions.length) throw new Error("refusing_to_delete_content_with_revisions");
  if (reportVersions.length) throw new Error("refusing_to_delete_monthly_report_with_versions");

  const portfolioExpected = new Set(ids.portfolio);
  assertOwnedChildRows(portfolioRowsInDb, "portfolio_item", (row) =>
    portfolioExpected.has(row.id) && ids.clients.includes(row.client_id));
  const projectExpected = new Set(ids.projectRows);
  assertOwnedChildRows(projectRowsInDb, "portfolio_project", (row) =>
    projectExpected.has(row.id) && ids.clients.includes(row.client_id));

  const briefIds = new Set(ids.briefs);
  assertOwnedChildRows(briefVersions, "client_brief_version", (row) =>
    briefIds.has(row.client_brief_id) && row.version_number === 1 &&
    startsWithMarker(row.snapshot_data?.additional_information));
  const packageQuotaIds = new Set(expectedPackageQuotas.map((row) => row.id));
  const packageQuotaParent = new Map(expectedPackageQuotas.map((row) => [row.id, row.package_id]));
  assertOwnedChildRows(packageQuotas, "package_quota", (row) =>
    packageQuotaIds.has(row.id) && packageQuotaParent.get(row.id) === row.package_id);
  const assignmentQuotaIds = new Set(expectedAssignmentQuotas.map((row) => row.id));
  const assignmentQuotaParent = new Map(expectedAssignmentQuotas.map((row) => [row.id, row.client_package_id]));
  assertOwnedChildRows(assignmentQuotas, "assignment_quota", (row) =>
    assignmentQuotaIds.has(row.id) && assignmentQuotaParent.get(row.id) === row.client_package_id);

  const taskExpectedIds = new Set(taskIds);
  assertOwnedChildRows(taskRows, "work_task", (row) =>
    taskExpectedIds.has(row.id) && startsWithMarker(row.calendar_notes));
  const seedCollaborators = selectExpectedCollaborators(taskRows, collaborators);
  if (taskChecklists.length || taskAttachments.length) {
    throw new Error("refusing_to_delete_work_tasks_with_user_checklists_or_attachments");
  }
  assertOwnedChildRows(taskActivities, "work_task_activity", (row) => taskExpectedIds.has(row.task_id));
  assertOwnedChildRows(taskNotifications, "work_task_notification", (row) => taskExpectedIds.has(row.task_id));
  assertOwnedChildRows(contentStatusHistory, "content_status_history", (row) => expectedContentIds.has(row.content_id));

  assertOwnedChildRows(scheduleHistory, "content_schedule_history", (row) => scheduleExpected.has(row.content_schedule_id));
  const actualApprovalHistoryIds = new Set(approvalHistory.map((row) => row.id));
  if (actualApprovalHistoryIds.size !== approvalHistory.length) throw new Error("duplicate_demo_approval_history_ids");

  await removeMarked(admin, "client_portfolio_items", recordKeyRows(ids.portfolio), "id", "description");
  await removeMarked(admin, "client_portfolio_projects", recordKeyRows(ids.projectRows), "id", "description");
  await removeMarked(admin, "client_portfolio_profiles", clients.map((client) => ({ client_id: demoId("client", client.key) })), "client_id", "references_text");
  await removeMarked(admin, "monthly_reports", recordKeyRows(ids.reports), "id", "work_summary");
  await deleteIds(admin, "work_task_collaborators", seedCollaborators, "delete_demo_task_collaborators");
  const taskActivityRows = await readChildren("work_task_activities", "id,task_id", "task_id", taskIds, "read_demo_task_activities_before_delete");
  await deleteIds(admin, "work_task_activities", taskActivityRows, "delete_demo_task_activities");
  await deleteIds(admin, "work_task_notifications", taskNotifications, "delete_demo_task_notifications");
  await deleteIds(admin, "work_tasks", taskRows, "delete_demo_work_tasks");
  await deleteIds(admin, "content_schedule_history", scheduleHistory, "delete_demo_content_schedule_history");
  await deleteIds(admin, "content_schedules", schedules, "delete_demo_content_schedules");
  await deleteIds(admin, "content_approval_history", approvalHistory, "delete_demo_approval_history");
  await deleteIds(admin, "content_approvals", approvalRows, "delete_demo_content_approvals");
  await deleteIds(admin, "content_status_history", contentStatusHistory, "delete_demo_content_status_history");
  await removeMarked(admin, "content_ideas", recordKeyRows(ids.ideas), "id", "creative_reference");
  await deleteIds(admin, "client_brief_versions", briefVersions, "delete_demo_brief_versions");
  await removeMarked(admin, "client_briefs", recordKeyRows(ids.briefs), "id", "additional_information");
  await removeMarked(admin, "contents", recordKeyRows(ids.contents), "id", "production_notes");
  await removeMarked(admin, "content_pillars", recordKeyRows(ids.pillars), "id", "description");
  await deleteIds(admin, "client_package_quotas", assignmentQuotas, "delete_demo_client_package_quotas");
  await removeMarked(admin, "client_packages", recordKeyRows(ids.assignments), "id", "package_description_snapshot");
  await deleteIds(admin, "package_content_quotas", packageQuotas, "delete_demo_package_quotas");
  await removeMarked(admin, "packages", recordKeyRows(ids.packages), "id", "description");
  await removeMarked(admin, "clients", allClientRows, "id", "notes");
  console.log("Baris simulasi terverifikasi beserta relasi turunannya berhasil dihapus.");
}

async function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has("--validate")) {
    if (args.size !== 1) throw new Error("--validate_cannot_be_combined_with_database_operations");
    const counts = validateFixtures();
    console.log("Fixture valid; tidak ada koneksi database dibuat.");
    console.log(JSON.stringify(counts, null, 2));
    return;
  }
  if (!args.has("--apply") && !args.has("--delete")) {
    usage();
    return;
  }
  const { url } = requireLocalTarget(args);
  if (args.has("--delete")) {
    if (args.size !== 1) throw new Error("--delete_cannot_be_combined_with_other_operations");
    if (process.env.BABE_DEMO_CONFIRM_DELETE !== "1") throw new Error("set_BABE_DEMO_CONFIRM_DELETE_1_to_confirm_fixture_removal");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY_required_for_local_task_cleanup");
    await remove(url);
    return;
  }
  if (args.size !== 1) throw new Error("unsupported_seed_arguments");
  validateFixtures();
  const context = await connect();
  try {
    await seed(context.supabase, context.user, context.workspaceId, context.members);
  } finally {
    const result = await context.supabase.auth.signOut();
    failIfError(result, "local_member_sign_out");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Dummy data operation failed: ${error.message}`);
    process.exitCode = 1;
  });
}
