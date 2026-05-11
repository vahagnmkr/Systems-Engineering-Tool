import { getAnalysisJobWorkerState } from './analysis-jobs';
import { getAssistantRuntimeReadiness } from './assistant';
import { getRequirementAnalyzerRuntimeReadiness } from '../providers/openai/codex-sdk-provider';
import { listRuntimePlugins } from '../plugins';

export async function createHealthResponse() {
  const [worker, assistant, requirementAnalyzer] = await Promise.all([
    getAnalysisJobWorkerState(),
    getAssistantRuntimeReadiness(),
    getRequirementAnalyzerRuntimeReadiness(),
  ]);
  const plugins = listRuntimePlugins();

  return {
    data: {
      status: 'ok',
      service: 'agent-runtime',
      timestamp: new Date().toISOString(),
      worker,
      assistant,
      requirementAnalyzer,
      plugins,
    },
    error: null,
  } as const;
}
