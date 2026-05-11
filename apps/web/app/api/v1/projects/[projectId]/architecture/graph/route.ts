import { jsonError, jsonSuccess } from '@/lib/api/response';
import { loadArchitectureGraph } from '@/lib/server/architecture-workspace';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';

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
    const url = new URL(request.url);
    const versionId = url.searchParams.get('versionId');
    const architectureId = url.searchParams.get('architectureId');
    const payload = await loadArchitectureGraph(projectId, versionId, architectureId);

    if (!payload) {
      return jsonError('Architecture graph not found', 'NOT_FOUND', 404);
    }

    return jsonSuccess(payload);
  } catch (error) {
    console.error('Failed to load architecture graph', error);
    return jsonError('Failed to load architecture graph', 'INTERNAL_SERVER_ERROR', 500);
  }
}
