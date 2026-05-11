import { jsonError, jsonSuccess } from '@/lib/api/response';
import { knowledgeDraftUpdateSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { updateKnowledgeDraft } from '@/lib/server/knowledge';

type RouteContext = {
  params: Promise<{ projectId: string; draftId: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId, draftId } = await context.params;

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

  const parsed = knowledgeDraftUpdateSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const draft = await updateKnowledgeDraft(projectId, draftId, parsed.data.text);
    return jsonSuccess(draft);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to update draft', 'INTERNAL_SERVER_ERROR', 500);
  }
}
