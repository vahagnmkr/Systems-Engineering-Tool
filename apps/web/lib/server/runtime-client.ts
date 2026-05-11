type RuntimeJsonSuccess<T> = {
  data: T;
  error: null;
};

type RuntimeJsonFailure = {
  data: null;
  error: {
    message: string;
    code?: string;
  };
};

export type RuntimeJsonResponse<T> = {
  status: number;
  ok: boolean;
  body: RuntimeJsonSuccess<T> | RuntimeJsonFailure;
};

export function getRuntimeBaseUrl() {
  return process.env.AGENT_RUNTIME_URL ?? 'http://127.0.0.1:3001';
}

function buildRuntimeHeaders(init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const runtimeSecret = process.env.AGENT_RUNTIME_SECRET;

  if (runtimeSecret && !headers.has('authorization')) {
    headers.set('authorization', `Bearer ${runtimeSecret}`);
  }

  return headers;
}

export function requireRuntimeBaseUrl() {
  const runtimeUrl = getRuntimeBaseUrl();
  if (!runtimeUrl) {
    throw new Error('Agent runtime is not configured');
  }

  return runtimeUrl;
}

export async function fetchRuntimeJson<T>(path: string, init?: RequestInit): Promise<RuntimeJsonSuccess<T> | RuntimeJsonFailure> {
  const response = await fetchRuntimeJsonResponse<T>(path, init);
  return response.body;
}

export async function fetchRuntimeJsonResponse<T>(path: string, init?: RequestInit): Promise<RuntimeJsonResponse<T>> {
  const runtimeUrl = requireRuntimeBaseUrl();
  const response = await fetch(new URL(path, runtimeUrl), {
    cache: 'no-store',
    ...init,
    headers: buildRuntimeHeaders(init),
  });

  return {
    status: response.status,
    ok: response.ok,
    body: (await response.json()) as RuntimeJsonSuccess<T> | RuntimeJsonFailure,
  };
}

export function createRuntimeUrl(path: string) {
  return new URL(path, requireRuntimeBaseUrl());
}
