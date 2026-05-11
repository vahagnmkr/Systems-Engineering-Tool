import { jsonError, jsonSuccess } from '@/lib/api/response';
import { fetchRuntimeJsonResponse, getRuntimeBaseUrl } from '@/lib/server/runtime-client';

type CallbackPayload = {
  provider?: 'openai' | 'google';
  redirectUrl?: string;
};

export async function POST(request: Request) {
  let payload: CallbackPayload;

  try {
    payload = (await request.json()) as CallbackPayload;
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  if (!payload.redirectUrl) {
    return jsonError('Missing redirect URL', 'INVALID_OAUTH_CALLBACK', 400);
  }

  if (payload.provider !== 'openai' && payload.provider !== 'google') {
    return jsonError('Unsupported provider', 'UNSUPPORTED_PROVIDER', 400);
  }

  if (!getRuntimeBaseUrl()) {
    return jsonError('Agent runtime is not configured', 'RUNTIME_NOT_CONFIGURED', 500);
  }

  try {
    const runtimeResponse = await fetchRuntimeJsonResponse<unknown>('/providers/callback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!runtimeResponse.ok || runtimeResponse.body.error) {
      return jsonError(
        runtimeResponse.body.error?.message ?? `Failed to complete ${payload.provider} OAuth callback`,
        runtimeResponse.body.error?.code ?? 'OAUTH_CALLBACK_FAILED',
        runtimeResponse.status || 400,
      );
    }

    return jsonSuccess(runtimeResponse.body.data);
  } catch (error) {
    const message = error instanceof Error ? error.message : `Failed to complete ${payload.provider} OAuth callback`;
    return jsonError(message, 'OAUTH_CALLBACK_FAILED', 400);
  }
}
