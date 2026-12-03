import { NextRequest, NextResponse } from "next/server";
import { authorizeLeaderHubRequest, isRecord, isUuid, leaderHubRpcError } from "@/lib/leader-hub-api";
import { updateLeaderEvaluation } from "@/lib/leader-hub-service";
import { parseEvaluationInput } from "@/lib/leader-hub-validation";

type RouteContext = { params: Promise<{ evaluationId: string }> };
const placeholderId = "00000000-0000-4000-8000-000000000001";

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const result = await authorizeLeaderHubRequest();
  if ("response" in result) return result.response;
  const { evaluationId } = await params;
  if (!isUuid(evaluationId)) return NextResponse.json({ error: "invalid_evaluation_id" }, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (!isRecord(body)) return NextResponse.json({ error: "invalid_leader_evaluation" }, { status: 400 });

  const validated = parseEvaluationInput({ ...body, teamId: placeholderId, memberId: placeholderId });
  if (!validated) return NextResponse.json({ error: "invalid_leader_evaluation" }, { status: 400 });
  const updated = await updateLeaderEvaluation(result.access.context.supabase, evaluationId, {
    periodStart: validated.periodStart,
    periodEnd: validated.periodEnd,
    ratings: validated.ratings,
    observations: validated.observations,
    strengths: validated.strengths,
    improvementAreas: validated.improvementAreas,
    recommendations: validated.recommendations,
    status: validated.status,
  });
  if (updated.error) return leaderHubRpcError("leader evaluation update", updated.error);
  return NextResponse.json({ data: { id: evaluationId, status: validated.status } });
}
