import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { loadKnowledgeWorkspace } from '@/lib/server/knowledge';

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const { searchParams } = new URL(request.url);
    const sourceSetId = searchParams.get('sourceSetId');
    const workspace = await loadKnowledgeWorkspace(projectId, sourceSetId);
    return jsonSuccess(workspace);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to load knowledge workspace', 'INTERNAL_SERVER_ERROR', 500);
  }
}
