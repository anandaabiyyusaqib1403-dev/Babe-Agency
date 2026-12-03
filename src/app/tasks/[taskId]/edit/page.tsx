import Link from "next/link";
import { notFound } from "next/navigation";
import { TaskForm } from "@/components/task-form";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";
import { updateTaskAction } from "@/app/actions/operational-actions";
import { z } from "zod";

type SearchParams = Record<string, string | string[] | undefined>;

function resolveReturnTo(raw: string, clientId: string | null | undefined) {
  const fallback = clientId && z.string().uuid().safeParse(clientId).success
    ? `/tasks?client_id=${encodeURIComponent(clientId)}`
    : "/tasks";

  if (!raw || raw.length > 1000 || !raw.startsWith("/") || raw.startsWith("//")) {
    return fallback;
  }

  const clientWorkspaceMatch = /^\/clients\/([0-9a-f-]{36})(?:\?tab=(overview|brief|packages|strategy|content|activity))?$/i.exec(raw);
  if (clientWorkspaceMatch && z.string().uuid().safeParse(clientWorkspaceMatch[1]).success) {
    return raw;
  }

  try {
    const url = new URL(raw, "https://babe-agency.invalid");
    if (url.origin !== "https://babe-agency.invalid" || url.pathname !== "/tasks" || url.hash) {
      return fallback;
    }

    const allowedKeys = new Set(["client_id", "status", "priority", "assigned_to", "deadline", "q", "view", "page"]);
    for (const key of url.searchParams.keys()) {
      if (!allowedKeys.has(key)) return fallback;
    }

    const requestedClientId = url.searchParams.get("client_id");
    if (requestedClientId && !z.string().uuid().safeParse(requestedClientId).success) {
      return fallback;
    }

    return `${url.pathname}${url.search}`;
  } catch {
    return fallback;
  }
}

export default async function EditTaskPage({
  params,
  searchParams,
}: {
  params: Promise<{ taskId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;

  const [{ taskId }, query] = await Promise.all([params, searchParams]);
  const [{ data: task }, { data: clients }, { data: contents }, { data: members }] = await Promise.all([
    ctx.supabase.from("tasks").select("*").eq("id", taskId).is("archived_at", null).maybeSingle(),
    ctx.supabase.from("clients").select("id,brand_name").order("brand_name").limit(100),
    ctx.supabase.from("contents").select("id,title,client_id").order("created_at", { ascending: false }).limit(100),
    ctx.supabase.from("agency_members").select("id,full_name,email").eq("is_active", true).order("full_name").limit(100),
  ]);

  if (!task) notFound();

  const requestedReturnTo = typeof query.return_to === "string" ? query.return_to : "";
  const returnTo = resolveReturnTo(requestedReturnTo, task.client_id);
  const action = updateTaskAction.bind(null, task.id);

  return (
    <WorkspaceShell
      title="Ubah tugas"
      section="Ruang kerja / Tugas / Ubah"
      memberName={ctx.member.full_name}
      memberEmail={ctx.member.email}
    >
      <div className="workspace-section">
        <section className="workspace-panel">
          <TaskForm
            action={action}
            values={task}
            clients={(clients ?? []).map((item) => ({ id: item.id, label: item.brand_name }))}
            contents={(contents ?? []).map((item) => ({ id: item.id, label: item.title, clientId: item.client_id }))}
            members={(members ?? []).map((item) => ({
              id: item.id,
              label: item.email ? `${item.full_name} (${item.email})` : item.full_name,
            }))}
            returnTo={returnTo}
            submitLabel="Simpan perubahan"
          />
        </section>
        <Link className="button button-quiet" href={returnTo}>
          Kembali
        </Link>
      </div>
    </WorkspaceShell>
  );
}