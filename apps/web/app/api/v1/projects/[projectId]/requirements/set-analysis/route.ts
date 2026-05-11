import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { loadRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    return jsonSuccess(await loadRequirementSetAnalysis(projectId));
  } catch (error) {
    console.error('Failed to load requirement set analysis', error);
    return jsonError('Failed to load requirement set analysis', 'INTERNAL_SERVER_ERROR', 500);
  }
}
