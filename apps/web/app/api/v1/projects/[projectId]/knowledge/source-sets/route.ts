import { jsonError, jsonSuccess } from '@/lib/api/response';
import { knowledgeSourceSetSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { upsertKnowledgeSourceSet } from '@/lib/server/knowledge';

type RouteContext = {
  params: Promise<{ projectId: string }>;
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

  const parsed = knowledgeSourceSetSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const sourceSet = await upsertKnowledgeSourceSet(projectId, parsed.data);
    return jsonSuccess(sourceSet);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to save knowledge set', 'INTERNAL_SERVER_ERROR', 500);
  }
}
