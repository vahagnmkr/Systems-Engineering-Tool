import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { fetchRuntimeJson, getRuntimeBaseUrl } from '@/lib/server/runtime-client';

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

  if (!getRuntimeBaseUrl()) {
    return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
  }

  try {
    const payload = await fetchRuntimeJson<{
      projectContext: unknown;
      diagnostics: unknown[];
      runtimeState: unknown;
      compactionSummary: unknown;
      recentJobs: unknown[];
    }>(`/projects/${projectId}/diagnostics`);

    if (payload.error || !payload.data) {
      return jsonError(payload.error?.message ?? 'Failed to load project diagnostics', payload.error?.code ?? 'PROJECT_DIAGNOSTICS_ERROR', 500);
    }

    return jsonSuccess(payload.data);
  } catch (error) {
    console.error('Failed to load project diagnostics', error);
    return jsonError('Failed to load project diagnostics', 'INTERNAL_SERVER_ERROR', 500);
  }
}
