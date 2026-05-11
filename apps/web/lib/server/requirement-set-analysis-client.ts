import { fetchRuntimeJson } from './runtime-client';

export async function loadRequirementSetAnalysis(projectId: string) {
  const payload = await fetchRuntimeJson<{
    projectId: string;
    latest: unknown;
    updatedAt: string | null;
    version: number | null;
  }>(`/projects/${projectId}/requirements/set-analysis`);

  if (payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'Failed to load requirement set analysis');
  }

  return payload.data;
}

export async function refreshRequirementSetAnalysis(projectId: string) {
  const payload = await fetchRuntimeJson<{
    projectId: string;
    latest: unknown;
    updatedAt: string | null;
    version: number | null;
  }>(`/projects/${projectId}/requirements/set-analysis/refresh`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ projectId }),
  });

  if (payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'Failed to refresh requirement set analysis');
  }

  return payload.data;
}
