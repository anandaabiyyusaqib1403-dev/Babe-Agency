import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { financeCapabilities, type FinanceCapability } from "@/lib/finance-capabilities";
import { notFound } from "next/navigation";
export { formatIdr } from "@/lib/finance-format";
export { financeCapabilities, financeCapabilityDetails, isFinanceCapability } from "@/lib/finance-capabilities";

export type { FinanceCapability } from "@/lib/finance-capabilities";
export type FinanceRequirement = FinanceCapability | "finance.access.manage";
type FinanceSupabase = NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>["supabase"];

export type FinancePageContext =
  | { status: "unavailable"; message: string }
  | { status: "forbidden"; userId: string; member: { full_name: string; email: string | null }; permissions: string[] }
  | {
      status: "authorized";
      supabase: NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>["supabase"];
      user: NonNullable<Awaited<ReturnType<typeof getActiveWorkspaceContext>>>["user"];
      member: { full_name: string; email: string | null };
      permissions: string[];
    };

export async function getUserFinancePermissions(
  supabase: FinanceSupabase,
  userId: string,
): Promise<
  | { status: "success"; permissions: string[]; role: string | null }
  | { status: "error"; role?: string | null }
> {
  const [memberResult, grantsResult, managerResult] = await Promise.all([
    supabase
      .from("agency_members")
      .select("role,is_active")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("finance_permission_grants")
      .select("capability")
      .eq("member_id", userId)
      .is("revoked_at", null),
    supabase.rpc("can_manage_finance_permissions"),
  ]);

  if (memberResult.error) {
    logFinanceDatabaseError("finance_member_role_lookup", memberResult.error);
    return { status: "error" };
  }
  if (!memberResult.data?.is_active) return { status: "success", permissions: [], role: memberResult.data?.role ?? null };
  if (memberResult.data.role === "owner") {
    return { status: "success", permissions: [...financeCapabilities, "finance.access.manage"], role: memberResult.data.role };
  }
  if (grantsResult.error) {
    logFinanceDatabaseError("finance_permission_lookup", grantsResult.error);
    return { status: "error", role: memberResult.data.role };
  }
  if (managerResult.error) {
    logFinanceDatabaseError("finance_permission_manager_lookup", managerResult.error);
    return { status: "error", role: memberResult.data.role };
  }

  const permissions = [...new Set(grantsResult.data.map((grant) => grant.capability))];
  if (permissions.includes("finance.account.manage") && !permissions.includes("finance.account.read")) {
    permissions.push("finance.account.read");
  }
  if (managerResult.data === true) permissions.push("finance.access.manage");
  return { status: "success", permissions, role: memberResult.data.role };
}

export function hasFinanceCapability(
  permissions: readonly string[],
  required: FinanceRequirement | readonly FinanceRequirement[],
): boolean {
  const requiredCapabilities = typeof required === "string" ? [required] : required;
  return requiredCapabilities.some((capability) => permissions.includes(capability));
}

export async function getFinancePageContext(
  required: FinanceRequirement | readonly FinanceRequirement[],
  options: { unauthenticated?: "redirect" | "return" } = {},
): Promise<FinancePageContext | null> {
  const context = await getActiveWorkspaceContext(options);
  if (!context) return null;

  const permissionResult = await getUserFinancePermissions(context.supabase, context.user.id);
  if (permissionResult.status === "error") {
    return {
      status: "unavailable",
      message: "Izin keuangan gagal dimuat. Periksa koneksi database dan coba lagi.",
    };
  }

  const { permissions } = permissionResult;
  if (!hasFinanceCapability(permissions, required)) {
    return { status: "forbidden", userId: context.user.id, member: context.member, permissions };
  }

  return {
    status: "authorized",
    supabase: context.supabase,
    user: context.user,
    member: context.member,
    permissions,
  };
}

export async function getAuthorizedFinancePageContext(
  required: FinanceRequirement | readonly FinanceRequirement[],
) {
  const context = await getFinancePageContext(required);
  if (!context) return null;
  if (context.status === "unavailable") throw new Error(context.message);
  if (context.status === "forbidden") notFound();
  return context;
}

export function jakartaToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function formatFinanceDate(value: string | null | undefined): string {
  if (!value) return "-";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function pageRange(page: number, pageSize = 25): { from: number; to: number } {
  const safePage = Number.isSafeInteger(page) && page > 0 ? Math.min(page, 100_000) : 1;
  return { from: (safePage - 1) * pageSize, to: safePage * pageSize - 1 };
}

type FinanceDatabaseError = {
  code?: string;
  message: string;
  hint?: string | null;
};

export function logFinanceDatabaseError(operation: string, error: FinanceDatabaseError): void {
  const code = error.code ?? "UNKNOWN";
  const category = code.startsWith("08") || code === "PGRST000"
    ? "database_connection"
    : ["42P01", "42703", "PGRST202", "PGRST204", "PGRST205"].includes(code)
      ? "missing_database_object"
      : code === "42501" || code.startsWith("PGRST3")
        ? "permission_denied"
        : code.startsWith("22") || code === "PGRST100"
          ? "invalid_query"
          : code === "23503" || code === "PGRST200" || code === "PGRST201"
            ? "invalid_relationship"
            : code === "P0001"
              ? "financial_rule_violation"
              : "unexpected_database_error";

  console.error("[finance] database operation failed", {
    operation,
    category,
    code,
    message: error.message,
    hint: error.hint ?? undefined,
  });
}
