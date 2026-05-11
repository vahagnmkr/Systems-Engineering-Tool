import { jsonError, jsonSuccess } from '@/lib/api/response';
import { assistantMessageSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { fetchRuntimeJsonResponse, getRuntimeBaseUrl } from '@/lib/server/runtime-client';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsedPayload = assistantMessageSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  if (!getRuntimeBaseUrl()) {
    return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
  }

  try {
    const runtimeResponse = await fetchRuntimeJsonResponse<{
      role: 'assistant';
      content: string;
      model: string;
      provider: string;
      usage?: {
        input: number;
        output: number;
        reasoning: number;
        cacheCreation: number;
        cacheRead: number;
        total: number;
      };
      estimatedCostUsd?: number | null;
      createdAt: string;
    }>('/assistant/respond', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        userId: scoped.actor.userId,
        projectId,
        message: parsedPayload.data.message,
      }),
    });

    const runtimePayload = runtimeResponse.body;

    if (runtimePayload.error || !runtimePayload.data) {
      return jsonError(
        runtimePayload.error?.message ?? 'Failed to generate assistant response',
        runtimePayload.error?.code ?? 'ASSISTANT_RUNTIME_ERROR',
        runtimeResponse.status || 500,
      );
    }

    return jsonSuccess({
      projectId,
      ...runtimePayload.data,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to generate assistant response', 'ASSISTANT_RUNTIME_ERROR', 500);
  }
}
