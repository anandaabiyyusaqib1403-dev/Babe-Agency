import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  clients,
  contentIdeas,
  contentPlans,
  demoId,
  fixtureCounts,
  packages,
  portfolioItems,
  projects,
  reports,
  workItems,
} from "./demo-fixtures.mjs";
import {
  assertOwnedChildRows,
  ensureReview,
  planMarkedWrite,
  saveMarked,
  saveOwnedRows,
  selectCleanupIds,
  selectExpectedApprovalHistoryRows,
  selectExpectedApprovalRows,
  selectExpectedCollaborators,
  validateFixtures,
  validateLocalDatabaseTarget,
} from "./seed-local-demo-data.mjs";

const expectedCounts = {
  clients: 24,
  clientBriefs: 24,
  clientProfiles: 24,
  contentPillars: 72,
  packages: 5,
  clientPackageAssignments: 24,
  portfolioProjects: 10,
  portfolioItems: 12,
  contentIdeas: 8,
  contentPlans: 20,
  workItems: 20,
  publishingSchedules: 6,
  contentApprovals: 18,
  productionSchedules: 20,
  reports: 24,
};

class FakeSupabase {
  constructor() {
    this.rows = new Map();
    this.insertCount = 0;
    this.updateCount = 0;
  }

  from(table) {
    return new FakeQuery(this, table);
  }
}

class FakeQuery {
  constructor(client, table) {
    this.client = client;
    this.table = table;
    this.filters = [];
    this.operation = "select";
    this.payload = null;
  }

  select() {
    this.operation = "select";
    return this;
  }

  eq(column, value) {
    this.filters.push([column, value]);
    return this;
  }

  update(row) {
    this.operation = "update";
    this.payload = row;
    return this;
  }

  insert(row) {
    this.operation = "insert";
    this.payload = row;
    return this;
  }

  maybeSingle() {
    const row = (this.client.rows.get(this.table) ?? []).find((candidate) =>
      this.filters.every(([column, value]) => candidate[column] === value)
    );
    return Promise.resolve({ data: row ?? null, error: null });
  }

  then(resolve, reject) {
    try {
      const rows = this.client.rows.get(this.table) ?? [];
      if (this.operation === "insert") {
        rows.push({ ...this.payload });
        this.client.rows.set(this.table, rows);
        this.client.insertCount += 1;
      } else if (this.operation === "update") {
        const row = rows.find((candidate) =>
          this.filters.every(([column, value]) => candidate[column] === value)
        );
        if (row) Object.assign(row, this.payload);
        this.client.updateCount += 1;
      }
      return Promise.resolve({ data: null, error: null }).then(resolve, reject);
    } catch (error) {
      return Promise.reject(error).then(resolve, reject);
    }
  }
}

test("fixture shape and published report counts match the implementation summary", () => {
  assert.deepEqual(validateFixtures(), expectedCounts);
  assert.deepEqual(fixtureCounts, expectedCounts);
});

test("fixture relationships, fictional contacts, and workflow variety are valid", () => {
  const clientByKey = new Map(clients.map((client) => [client.key, client]));
  const projectByKey = new Map(projects.map((project) => [project.key, project]));
  const contentByKey = new Map(contentPlans.map((content) => [content.key, content]));

  for (const client of clients) {
    assert.ok(clientByKey.has(client.key));
    assert.match(client.email, /\.example\.test$/);
    assert.match(client.phone, /^\+62 000 0000 \d{4}$/);
    assert.ok(client.pillars.length >= 3 && client.pillars.length <= 5);
  }
  for (const project of projects) assert.ok(clientByKey.has(project.client));
  for (const item of portfolioItems) {
    assert.ok(clientByKey.has(item.client));
    if (item.project) assert.equal(projectByKey.get(item.project)?.client, item.client);
  }
  for (const idea of contentIdeas) {
    assert.ok(clientByKey.has(idea.client));
    assert.ok(clientByKey.get(idea.client).pillars[idea.pillarIndex]);
  }
  for (const task of workItems) {
    assert.ok(clientByKey.has(task.client));
    assert.equal(contentByKey.get(task.content)?.client, task.client);
  }
  for (const report of reports) assert.ok(clientByKey.has(report.client));
  assert.ok(new Set(clients.map((client) => client.industry)).size >= 8);
  assert.ok(new Set(contentPlans.map((content) => content.status)).size >= 6);
  assert.ok(packages.every((pkg) => pkg.price > 0 && pkg.scope && pkg.frequency && pkg.deliverables));
});

test("approval fixture has the expected official-workflow states and rejects extra approvals", () => {
  const requiredPlans = contentPlans.filter((content) =>
    ["internal_review", "client_review", "approved", "published"].includes(content.status)
  );
  const contents = requiredPlans.map((content) => ({
    id: demoId("content", content.key),
    created_by: "existing-active-member",
  }));
  const approvals = [];
  for (const content of requiredPlans) {
    const contentId = demoId("content", content.key);
    const stages = content.status === "internal_review"
      ? [["internal", "pending"]]
      : content.status === "client_review"
        ? [["internal", "approved"], ["client", "pending"]]
        : [["internal", "approved"], ["client", "approved"]];
    for (const [review_stage, approval_status] of stages) {
      approvals.push({
        id: `approval-${approvals.length + 1}`,
        content_id: contentId,
        review_stage,
        approval_status,
        reviewer_id: "existing-active-member",
        created_by: "existing-active-member",
      });
    }
  }
  assert.equal(selectExpectedApprovalRows(contents, approvals).length, expectedCounts.contentApprovals);
  assert.throws(
    () => selectExpectedApprovalRows(contents, [...approvals, { ...approvals[0], id: "manual-extra-approval" }]),
    /refusing_to_delete_unexpected_content_approvals/
  );

  const histories = approvals.filter((row) => row.approval_status === "approved").map((row, index) => ({
    id: `history-${index + 1}`,
    approval_id: row.id,
    old_status: "pending",
    new_status: "approved",
    new_feedback: "[SIMULASI BABE AGENCY] seed:v1 Review disetujui untuk kebutuhan simulasi.",
  }));
  assert.equal(selectExpectedApprovalHistoryRows(approvals, histories).length, histories.length);
  assert.throws(
    () => selectExpectedApprovalHistoryRows(approvals, [...histories, { ...histories[0], id: "manual-history" }]),
    /refusing_to_delete_unexpected_approval_history/
  );
});

test("official approval submission is idempotent on a fixture content item", async () => {
  const rows = [];
  const calls = [];
  const supabase = {
    from(table) {
      assert.equal(table, "content_approvals");
      const filters = [];
      return {
        select() { return this; },
        eq(column, value) { filters.push([column, value]); return this; },
        order() {
          return Promise.resolve({
            data: rows.filter((row) => filters.every(([key, value]) => row[key] === value)),
            error: null,
          });
        },
      };
    },
    async rpc(name, args) {
      calls.push(name);
      if (name === "submit_workflow_review") {
        const row = {
          id: "official-approval-id",
          content_id: args.p_content_id,
          reviewer_id: args.p_reviewer_id,
          review_stage: args.p_stage,
          approval_status: "pending",
        };
        rows.push(row);
        return { data: row.id, error: null };
      }
      if (name === "review_content_approval") {
        const row = rows.find((item) => item.id === args.p_approval_id);
        row.approval_status = "approved";
        return { data: row.id, error: null };
      }
      throw new Error(`unexpected_rpc:${name}`);
    },
  };
  const contentId = demoId("content", "content-10");

  const pendingId = await ensureReview(supabase, contentId, "internal", "pending", "existing-active-member");
  assert.equal(await ensureReview(supabase, contentId, "internal", "pending", "existing-active-member"), pendingId);
  assert.equal(await ensureReview(supabase, contentId, "internal", "approved", "existing-active-member"), pendingId);
  assert.equal(await ensureReview(supabase, contentId, "internal", "approved", "existing-active-member"), pendingId);
  assert.equal(rows.length, 1);
  assert.deepEqual(calls, ["submit_workflow_review", "review_content_approval"]);
});

test("seeded task collaborators must have deterministic fixture IDs and owner relations", () => {
  const task = {
    id: demoId("work-task", "work-task-01"),
    created_by: "existing-active-member",
    assigned_to: "existing-active-member",
  };
  const collaborator = {
    id: demoId("task-collaborator", `${task.id}:existing-collaborator`),
    task_id: task.id,
    user_id: "existing-collaborator",
    added_by: task.created_by,
  };
  assert.deepEqual(selectExpectedCollaborators([task], [collaborator]), [collaborator]);
  assert.throws(
    () => selectExpectedCollaborators([task], [{ ...collaborator, id: "manually-added-id" }]),
    /refusing_to_delete_unowned_task_collaborator/
  );
});

test("rerunning marked writes inserts once and updates the same fixture ID", async () => {
  const client = new FakeSupabase();
  const first = { id: "fixture-1", notes: "[SIMULASI BABE AGENCY] seed:v1", value: "draft" };
  await saveMarked(client, "clients", [first], "id", "notes");
  await saveMarked(client, "clients", [first], "id", "notes");
  assert.equal(client.insertCount, 1);
  assert.equal(client.updateCount, 0);
  assert.equal(client.rows.get("clients").length, 1);

  await saveMarked(client, "clients", [{ ...first, value: "updated" }], "id", "notes");
  assert.equal(client.insertCount, 1);
  assert.equal(client.updateCount, 1);
  assert.equal(client.rows.get("clients").length, 1);
  assert.throws(
    () => planMarkedWrite({ ...first, notes: "real record" }, first, "notes", "clients", "id"),
    /refusing_to_overwrite_unmarked_clients/
  );
});

test("unmarked quota rows are reused only when every fixture field matches", async () => {
  const client = new FakeSupabase();
  const expected = { id: "quota-fixture-1", package_id: "package-fixture-1", content_type: "Reels", quota: 4 };
  const isExpectedPackage = (row) => row.package_id === expected.package_id;

  await saveOwnedRows(client, "package_content_quotas", [expected], "id", isExpectedPackage);
  await saveOwnedRows(client, "package_content_quotas", [expected], "id", isExpectedPackage);
  assert.equal(client.insertCount, 1);
  assert.equal(client.updateCount, 0);

  const collisionClient = new FakeSupabase();
  collisionClient.rows.set("package_content_quotas", [{ ...expected, quota: 99 }]);
  await assert.rejects(
    saveOwnedRows(collisionClient, "package_content_quotas", [expected], "id", isExpectedPackage),
    /refusing_to_overwrite_changed_package_content_quotas/
  );
  assert.equal(collisionClient.updateCount, 0);
  assert.equal(collisionClient.rows.get("package_content_quotas")[0].quota, 99);
});

test("cleanup refuses unmarked or unexpected rows before selecting any deletions", () => {
  const marked = { id: "fixture-1", notes: "[SIMULASI BABE AGENCY] seed:v1" };
  assert.deepEqual(
    selectCleanupIds([marked], { allowedIds: ["fixture-1"], markerColumn: "notes" }),
    ["fixture-1"]
  );
  assert.throws(
    () => selectCleanupIds([{ id: "fixture-1", notes: "real record" }], {
      allowedIds: ["fixture-1"],
      markerColumn: "notes",
    }),
    /refusing_to_delete_unmarked_record/
  );
  assert.throws(
    () => selectCleanupIds([{ id: "manual-child", task_id: "fixture-1" }], {
      allowedIds: ["fixture-child"],
    }),
    /refusing_to_delete_unexpected_record/
  );
  assert.throws(
    () => assertOwnedChildRows([{ id: "manual-child", parent_id: "fixture-1" }], "child", () => false),
    /refusing_to_delete_unowned_child/
  );
});

test("database target validation permits only explicitly enabled local Supabase", () => {
  const env = { NODE_ENV: "development", BABE_DEMO_DATA: "1" };
  assert.equal(
    validateLocalDatabaseTarget("http://127.0.0.1:54321", new Set(["--apply"]), env).url,
    "http://127.0.0.1:54321"
  );
  assert.equal(
    validateLocalDatabaseTarget("http://[::1]:54321", new Set(["--delete"]), env).url,
    "http://[::1]:54321"
  );
  for (const url of [
    "https://demo-project.supabase.co",
    "http://localhost:54322",
    "http://127.0.0.1.attacker.test:54321",
  ]) {
    assert.throws(
      () => validateLocalDatabaseTarget(url, new Set(["--apply"]), env),
      /refusing_nonlocal_database/
    );
  }
  assert.throws(
    () => validateLocalDatabaseTarget("http://localhost:54321", new Set(["--apply"]), {
      NODE_ENV: "production",
      BABE_DEMO_DATA: "1",
    }),
    /set_NODE_ENV_development/
  );
});

test("seed uses existing workspace members and never creates member or performance rows", async () => {
  const source = await readFile(new URL("./seed-local-demo-data.mjs", import.meta.url), "utf8");
  assert.match(source, /from\("agency_members"\)\.select/);
  assert.doesNotMatch(source, /from\("agency_members"\)\.(?:insert|upsert)\s*\(/);
  assert.doesNotMatch(source, /from\("performances"\)\.(?:insert|upsert)\s*\(/);
});
