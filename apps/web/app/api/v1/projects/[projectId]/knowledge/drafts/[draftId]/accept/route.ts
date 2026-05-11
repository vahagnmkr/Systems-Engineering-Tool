import { jsonError, jsonSuccess } from '@/lib/api/response';
import { knowledgeDraftAcceptSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { acceptKnowledgeDraft } from '@/lib/server/knowledge';

type RouteContext = {
  params: Promise<{ projectId: string; draftId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { projectId, draftId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  let payload: unknown = {};
  try {
    payload = await request.json();
  } catch {
    payload = {};
  }

  const parsed = knowledgeDraftAcceptSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const result = await acceptKnowledgeDraft(projectId, draftId, {
      ...parsed.data,
      actorUserId: scoped.actor.userId,
      workspaceId: scoped.project.workspaceId,
    });
    return jsonSuccess(result);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to accept draft', 'INTERNAL_SERVER_ERROR', 500);
  }
}
