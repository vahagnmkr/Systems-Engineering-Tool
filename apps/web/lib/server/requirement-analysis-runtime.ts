import { fetchRuntimeJsonResponse } from '@/lib/server/runtime-client';

export async function requestRequirementReanalysisViaRuntime(input: {
  projectId: string;
  requirementId: string;
  userId: string;
}) {
  const runtimeResponse = await fetchRuntimeJsonResponse<{
    jobId: string;
    queued: boolean;
    deduped: boolean;
    status: string;
  }>(`/projects/${input.projectId}/requirements/${input.requirementId}/reanalyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: input.userId }),
  });

  if (!runtimeResponse.ok || runtimeResponse.body.error || !runtimeResponse.body.data) {
    const error = new Error(runtimeResponse.body.error?.message ?? 'Failed to queue requirement analysis');
    (error as Error & { code?: string; status?: number }).code = runtimeResponse.body.error?.code ?? 'INTERNAL_SERVER_ERROR';
    (error as Error & { code?: string; status?: number }).status = runtimeResponse.status || 500;
    throw error;
  }

  return runtimeResponse.body.data;
}

export async function requestRequirementReanalysisBatchViaRuntime(input: {
  projectId: string;
  requirementIds: string[];
  userId: string;
}) {
  const runtimeResponse = await fetchRuntimeJsonResponse<{
    queuedCount: number;
    dedupedCount: number;
    jobs: Array<{
      jobId: string;
      requirementId: string;
      requirementVersion: number;
      queued: boolean;
      deduped: boolean;
      status: string;
    }>;
  }>(`/projects/${input.projectId}/requirements/reanalyze-batch`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: input.userId, requirementIds: input.requirementIds }),
  });

  if (!runtimeResponse.ok || runtimeResponse.body.error || !runtimeResponse.body.data) {
    const error = new Error(runtimeResponse.body.error?.message ?? 'Failed to queue requirement analyses');
    (error as Error & { code?: string; status?: number }).code = runtimeResponse.body.error?.code ?? 'INTERNAL_SERVER_ERROR';
    (error as Error & { code?: string; status?: number }).status = runtimeResponse.status || 500;
    throw error;
  }

  return runtimeResponse.body.data;
}
