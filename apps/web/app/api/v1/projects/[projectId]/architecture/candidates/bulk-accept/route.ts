import { z } from 'zod';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { acceptArchitectureRequirementCandidate } from '@/lib/server/architecture-candidate-acceptance';

const bulkAcceptArchitectureCandidatesSchema = z.object({
  candidates: z.array(
    z.object({
      candidateId: z.string().uuid(),
      text: z.string().trim().min(1).max(10000).optional(),
      categoryId: z.string().uuid().optional(),
      runAnalysis: z.boolean().optional(),
    }),
  ).min(1).max(50),
});

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsedPayload = bulkAcceptArchitectureCandidatesSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const results = [] as Array<{
      candidateId: string;
      requirementId: string | null;
      requirementText: string | null;
      analysisJobId: string | null;
      linkedArchitectureElementKeys: string[];
      skipped: boolean;
      reason?: string;
    }>;

    for (const candidate of parsedPayload.data.candidates) {
      const result = await acceptArchitectureRequirementCandidate({
        projectId,
        candidateId: candidate.candidateId,
        actor: {
          userId: scoped.actor.userId,
          workspaceId: scoped.project.workspaceId,
        },
        text: candidate.text,
        categoryId: candidate.categoryId,
        runAnalysis: candidate.runAnalysis,
      });

      results.push({
        candidateId: result.candidateId,
        requirementId: result.requirementId,
        requirementText: result.requirementText,
        analysisJobId: result.analysisJobId,
        linkedArchitectureElementKeys: result.linkedArchitectureElementKeys,
        skipped: result.skipped,
        reason: result.skipped ? result.reason : undefined,
      });
    }

    return jsonSuccess({
      acceptedCount: results.filter((result) => !result.skipped).length,
      skippedCount: results.filter((result) => result.skipped).length,
      results,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to bulk accept architecture requirement candidates';
    if (message === 'Architecture requirement candidate not found') {
      return jsonError(message, 'NOT_FOUND', 404);
    }
    if (message === 'Requirement category not found') {
      return jsonError(message, 'NOT_FOUND', 404);
    }
    if (message.includes('not connected')) {
      return jsonError(message, 'PROVIDER_NOT_CONNECTED', 412);
    }
    console.error('Failed to bulk accept architecture requirement candidates', error);
    return jsonError('Failed to bulk accept architecture requirement candidates', 'INTERNAL_SERVER_ERROR', 500);
  }
}
