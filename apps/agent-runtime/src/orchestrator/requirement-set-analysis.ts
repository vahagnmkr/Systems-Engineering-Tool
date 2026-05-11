import { loadLatestRequirementSetAnalysis, refreshLatestRequirementSetAnalysis } from '../agents/requirements/set-intelligence-persistence';

export async function loadRequirementSetAnalysisPayload(projectId: string) {
  const setAnalysis = await loadLatestRequirementSetAnalysis(projectId);

  return {
    projectId,
    latest: setAnalysis?.analysis ?? null,
    updatedAt: setAnalysis?.updatedAt.toISOString() ?? null,
    version: setAnalysis?.version ?? null,
  };
}

export async function refreshRequirementSetAnalysisPayload(projectId: string) {
  const refreshed = await refreshLatestRequirementSetAnalysis(projectId);

  return {
    projectId,
    latest: refreshed,
    updatedAt: refreshed.generatedAt,
    version: null,
  };
}
