import { fetchRuntimeJson } from './runtime-client';

export async function loadProjectDiagnostics(projectId: string) {
  const payload = await fetchRuntimeJson<{
    projectContext: unknown;
    diagnostics: unknown[];
    runtimeState: unknown;
    compactionSummary: unknown;
    recentJobs: unknown[];
  }>(`/projects/${projectId}/diagnostics`);

  if (payload.error || !payload.data) {
    throw new Error(payload.error?.message ?? 'Failed to load project diagnostics');
  }

  return payload.data;
}
