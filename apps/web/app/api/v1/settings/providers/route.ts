import { jsonError, jsonSuccess } from '@/lib/api/response';
import { resolveCurrentActor } from '@/lib/server/current-actor';
import { fetchRuntimeJsonResponse, getRuntimeBaseUrl } from '@/lib/server/runtime-client';

type ProviderName = 'openai' | 'google';

type ProviderPayload = {
  provider?: unknown;
  redirectTo?: unknown;
  primaryProvider?: unknown;
  fallbackProvider?: unknown;
};

function parseProviderName(value: unknown): ProviderName | null {
  if (value === 'openai' || value === 'google') {
    return value;
  }

  return null;
}

export async function GET(request: Request) {
  try {
    const actor = await resolveCurrentActor(request);

    if (!getRuntimeBaseUrl()) {
      return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
    }

    const runtimeResponse = await fetchRuntimeJsonResponse<unknown>(
      `/providers?userId=${encodeURIComponent(actor.userId)}&workspaceId=${encodeURIComponent(actor.workspaceId)}`,
    );

    if (!runtimeResponse.ok || runtimeResponse.body.error) {
      return jsonError(
        runtimeResponse.body.error?.message ?? 'Failed to list provider credentials',
        runtimeResponse.body.error?.code ?? 'PROVIDER_SETTINGS_ERROR',
        runtimeResponse.status || 500,
      );
    }

    return jsonSuccess(runtimeResponse.body.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to list provider credentials';
    return jsonError(message, 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function POST(request: Request) {
  let payload: ProviderPayload;

  try {
    payload = (await request.json()) as ProviderPayload;
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const provider = parseProviderName(payload.provider);
  const redirectTo = typeof payload.redirectTo === 'string' ? payload.redirectTo : undefined;

  if (!provider) {
    return jsonError('Unsupported provider', 'UNSUPPORTED_PROVIDER', 400);
  }

  try {
    const actor = await resolveCurrentActor(request);

    if (!getRuntimeBaseUrl()) {
      return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
    }

    const runtimeResponse = await fetchRuntimeJsonResponse<{ authorizationUrl: string }>('/providers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: actor.userId, provider, redirectTo }),
    });

    if (!runtimeResponse.ok || runtimeResponse.body.error) {
      return jsonError(
        runtimeResponse.body.error?.message ?? `Failed to initiate ${provider} OAuth flow`,
        runtimeResponse.body.error?.code ?? 'PROVIDER_SETTINGS_ERROR',
        runtimeResponse.status || 500,
      );
    }

    return jsonSuccess(runtimeResponse.body.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : `Failed to initiate ${provider} OAuth flow`;
    return jsonError(message, 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function PATCH(request: Request) {
  let payload: ProviderPayload;

  try {
    payload = (await request.json()) as ProviderPayload;
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const primaryProvider = parseProviderName(payload.primaryProvider);
  const fallbackProvider = payload.fallbackProvider === null ? null : parseProviderName(payload.fallbackProvider);

  if (!primaryProvider) {
    return jsonError('Primary provider is required', 'INVALID_PROVIDER_SELECTION', 400);
  }

  if (payload.fallbackProvider !== null && payload.fallbackProvider !== undefined && !fallbackProvider) {
    return jsonError('Fallback provider is invalid', 'INVALID_PROVIDER_SELECTION', 400);
  }

  if (fallbackProvider && fallbackProvider === primaryProvider) {
    return jsonError('Fallback provider must differ from the primary provider', 'INVALID_PROVIDER_SELECTION', 400);
  }

  try {
    const actor = await resolveCurrentActor(request);

    if (!getRuntimeBaseUrl()) {
      return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
    }

    const runtimeResponse = await fetchRuntimeJsonResponse<unknown>('/providers', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        userId: actor.userId,
        primaryProvider,
        fallbackProvider,
      }),
    });

    if (!runtimeResponse.ok || runtimeResponse.body.error) {
      return jsonError(
        runtimeResponse.body.error?.message ?? 'Failed to update provider preferences',
        runtimeResponse.body.error?.code ?? 'PROVIDER_SETTINGS_ERROR',
        runtimeResponse.status || 500,
      );
    }

    return jsonSuccess(runtimeResponse.body.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to update provider preferences';
    return jsonError(message, 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function DELETE(request: Request) {
  let payload: ProviderPayload;

  try {
    payload = (await request.json()) as ProviderPayload;
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const provider = parseProviderName(payload.provider);

  if (!provider) {
    return jsonError('Unsupported provider', 'UNSUPPORTED_PROVIDER', 400);
  }

  try {
    const actor = await resolveCurrentActor(request);

    if (!getRuntimeBaseUrl()) {
      return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
    }

    const runtimeResponse = await fetchRuntimeJsonResponse<unknown>('/providers', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: actor.userId, provider }),
    });

    if (!runtimeResponse.ok || runtimeResponse.body.error) {
      return jsonError(
        runtimeResponse.body.error?.message ?? 'Failed to disconnect provider credentials',
        runtimeResponse.body.error?.code ?? 'PROVIDER_SETTINGS_ERROR',
        runtimeResponse.status || 500,
      );
    }

    return jsonSuccess(runtimeResponse.body.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to disconnect provider credentials';
    return jsonError(message, 'INTERNAL_SERVER_ERROR', 500);
  }
}
