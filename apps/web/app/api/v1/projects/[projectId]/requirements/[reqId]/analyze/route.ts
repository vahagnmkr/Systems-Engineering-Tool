import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { fetchRuntimeJsonResponse } from '@/lib/server/runtime-client';

type RouteContext = {
  params: Promise<{
    projectId: string;
    reqId: string;
  }>;
};

function toSingleRewrite(value: unknown) {
  if (Array.isArray(value)) {
    const first = value.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
    return first?.trim() ?? '';
  }

  if (typeof value !== 'string') {
    return '';
  }

  return value
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean)[0] ?? '';
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId, reqId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  const runtimeResponse = await fetchRuntimeJsonResponse<unknown>(`/projects/${projectId}/requirements/analyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      userId: scoped.actor.userId,
      requirementId: reqId,
    }),
  });

  if (!runtimeResponse.ok || runtimeResponse.body.error) {
    return jsonError(
      runtimeResponse.body.error?.message ?? 'Failed to analyze requirement',
      runtimeResponse.body.error?.code ?? 'REQUIREMENT_ANALYZER_ERROR',
      runtimeResponse.status || 500,
    );
  }

  const raw = (runtimeResponse.body.data && typeof runtimeResponse.body.data === 'object'
    ? runtimeResponse.body.data
    : {}) as Record<string, unknown>;

  return jsonSuccess({
    ...raw,
    rewrite_type: raw.rewrite_type === 'final_rewrite' ? 'final_rewrite' : 'template_with_placeholders',
    suggested_rewrite: toSingleRewrite(raw.suggested_rewrite),
  });
}
