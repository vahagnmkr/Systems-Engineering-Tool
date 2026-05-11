import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { fetchRuntimeJsonResponse } from '@/lib/server/runtime-client';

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
    const architectureId = url.searchParams.get('architectureId');
    const runtime = await fetchRuntimeJsonResponse<unknown[]>(
      `/projects/${projectId}/architecture/analyses${architectureId ? `?architectureId=${encodeURIComponent(architectureId)}` : ''}`,
    );
    if (!runtime.ok || ('error' in runtime.body && runtime.body.error)) {
      return jsonError(runtime.body.error?.message ?? 'Failed to load architecture analyses', runtime.body.error?.code ?? 'ARCHITECTURE_ANALYSIS_ERROR', runtime.status);
    }

    return jsonSuccess(runtime.body.data);
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to load architecture analyses', 'ARCHITECTURE_ANALYSIS_ERROR', 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const url = new URL(request.url);
    const architectureId = url.searchParams.get('architectureId');
    const runtime = await fetchRuntimeJsonResponse<unknown>(`/projects/${projectId}/architecture/analyses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: scoped.actor.userId, architectureId }),
    });

    if (!runtime.ok || ('error' in runtime.body && runtime.body.error)) {
      return jsonError(runtime.body.error?.message ?? 'Failed to run architecture analysis', runtime.body.error?.code ?? 'ARCHITECTURE_ANALYSIS_ERROR', runtime.status);
    }

    return jsonSuccess(runtime.body.data, { status: runtime.status || 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to run architecture analysis', 'ARCHITECTURE_ANALYSIS_ERROR', 500);
  }
}
