import { financeCapabilities, getFinancePageContext } from "@/lib/finance";
import { isSupabaseConfigured } from "@/lib/env";

const responseHeaders = { "Cache-Control": "private, no-store" };

export async function GET() {
  const context = await getFinancePageContext(
    [...financeCapabilities, "finance.access.manage"],
    { unauthenticated: "return" },
  );
  if (!context) {
    return Response.json({ message: "Workspace finance permissions are unavailable." }, {
      status: isSupabaseConfigured() ? 401 : 503,
      headers: responseHeaders,
    });
  }
  if (context.status === "unavailable") {
    return Response.json({ message: context.message }, { status: 503, headers: responseHeaders });
  }

  return Response.json({
    userId: context.status === "authorized" ? context.user.id : context.userId,
    permissions: context.permissions,
  }, { headers: responseHeaders });
}
