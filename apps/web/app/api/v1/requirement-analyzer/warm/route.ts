import { jsonError, jsonSuccess } from '@/lib/api/response';
import { fetchRuntimeJsonResponse } from '@/lib/server/runtime-client';
import { resolveCurrentActor } from '@/lib/server/current-actor';

export async function GET() {
  const runtimeResponse = await fetchRuntimeJsonResponse<unknown>('/requirement-analyzer/warm');

  if (!runtimeResponse.ok || runtimeResponse.body.error) {
    return jsonError(
      runtimeResponse.body.error?.message ?? 'Failed to load analyzer warm state',
      runtimeResponse.body.error?.code ?? 'REQUIREMENT_ANALYZER_WARM_ERROR',
      runtimeResponse.status || 500,
    );
  }

  return jsonSuccess(runtimeResponse.body.data);
}

export async function POST(request: Request) {
  const actor = await resolveCurrentActor(request);

  const runtimeResponse = await fetchRuntimeJsonResponse<unknown>('/requirement-analyzer/warm', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: actor.userId }),
  });

  if (!runtimeResponse.ok || runtimeResponse.body.error) {
    return jsonError(
      runtimeResponse.body.error?.message ?? 'Failed to warm analyzer',
      runtimeResponse.body.error?.code ?? 'REQUIREMENT_ANALYZER_WARM_ERROR',
      runtimeResponse.status || 500,
    );
  }

  return jsonSuccess(runtimeResponse.body.data);
}
