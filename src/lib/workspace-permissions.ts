import type { createClient } from "@/lib/supabase/server";

type WorkspaceSupabase = Awaited<ReturnType<typeof createClient>>;

export async function canManageOperationalArchives(
  supabase: WorkspaceSupabase,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("can_manage_operational_archives");
  if (error) throw new Error("Workspace archive permission could not be verified.");
  return data === true;
}
