import { connection } from "next/server";
import { Feedback } from "@/components/workspace/client-form";
import {
  PackageManagement,
  type WorkspacePackage,
} from "@/components/workspace/package-management";
import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import "./packages.css";

type Params = Record<string, string | string[] | undefined>;
const one = (params: Params, key: string) =>
  typeof params[key] === "string" ? params[key] as string : "";

export default async function PackagesPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await connection();
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;

  const params = await searchParams;
  const { data: packageRows, error: packageError } = await ctx.supabase
    .from("packages")
    .select("id,package_name,description,base_price,status")
    .order("package_name")
    .limit(200);
  const packageIds = (packageRows ?? []).map((pkg) => pkg.id);
  const quotaResult = packageIds.length
    ? await ctx.supabase
        .from("package_content_quotas")
        .select("package_id,content_type,quota")
        .in("package_id", packageIds)
        .order("content_type")
        .limit(1000)
    : { data: [], error: null };
  const loadError = packageError ?? quotaResult.error;
  const quotasByPackage = new Map<string, WorkspacePackage["quotas"]>();

  for (const quota of quotaResult.data ?? []) {
    const current = quotasByPackage.get(quota.package_id) ?? [];
    current.push({
      content_type: quota.content_type,
      quota: quota.quota,
    });
    quotasByPackage.set(quota.package_id, current);
  }

  const packages: WorkspacePackage[] = (packageRows ?? []).map((pkg) => ({
    ...pkg,
    description: pkg.description ?? "",
    quotas: quotasByPackage.get(pkg.id) ?? [],
  }));

  return (
    <WorkspaceShell
      title="Paket layanan"
      section="Management / Paket layanan"
      memberName={ctx.member.full_name}
      memberEmail={ctx.member.email}
    >
      <div className="workspace-page packages-page">
        <header className="workspace-page-intro">
          <div>
            <p>Kelola katalog paket yang dapat digunakan pada layanan client.</p>
          </div>
        </header>
        <Feedback saved={one(params, "saved")} error={one(params, "error")} />
        {loadError ? (
          <p className="workspace-inline-error" role="alert">
            Katalog paket gagal dimuat. Coba muat ulang halaman.
          </p>
        ) : (
          <PackageManagement packages={packages} />
        )}
      </div>
    </WorkspaceShell>
  );
}
