import { z } from 'zod';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { acceptArchitectureRequirementCandidate } from '@/lib/server/architecture-candidate-acceptance';

const acceptArchitectureCandidateSchema = z.object({
  text: z.string().trim().min(1).max(10000).optional(),
  categoryId: z.string().uuid().optional(),
  runAnalysis: z.boolean().optional(),
});

type RouteContext = {
  params: Promise<{
    projectId: string;
    candidateId: string;
  }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { projectId, candidateId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  let payload: unknown = {};
  try {
    if (request.headers.get('content-length') !== '0') {
      payload = await request.json();
    }
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsedPayload = acceptArchitectureCandidateSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const result = await acceptArchitectureRequirementCandidate({
      projectId,
      candidateId,
      actor: {
        userId: scoped.actor.userId,
        workspaceId: scoped.project.workspaceId,
      },
      text: parsedPayload.data.text,
      categoryId: parsedPayload.data.categoryId,
      runAnalysis: parsedPayload.data.runAnalysis,
    });

    if (result.skipped) {
      return jsonError('Architecture requirement candidate has already been accepted', 'CONFLICT', 409);
    }

    return jsonSuccess(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to accept architecture requirement candidate';
    if (message === 'Architecture requirement candidate not found') {
      return jsonError(message, 'NOT_FOUND', 404);
    }
    if (message === 'Requirement category not found') {
      return jsonError(message, 'NOT_FOUND', 404);
    }
    if (message.includes('not connected')) {
      return jsonError(message, 'PROVIDER_NOT_CONNECTED', 412);
    }
    console.error('Failed to accept architecture requirement candidate', error);
    return jsonError('Failed to accept architecture requirement candidate', 'INTERNAL_SERVER_ERROR', 500);
  }
}
