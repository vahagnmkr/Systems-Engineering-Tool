export {
  buildProjectRequirementSetAnalysis as buildRequirementSetIntelligenceAnalysis,
  extractStructuredAnalysis,
  getRequirementSetSignalsFromPersistedAnalysis,
  sanitizeCompactAnalysis,
} from './requirement-analysis-shared';

export type {
  PersistedRequirementSetAnalysis,
  RequirementAnalysisResultLike as RequirementAnalysisResult,
  RequirementSetInput,
  RequirementSetSignals,
} from './requirement-analysis-shared';

import { buildProjectRequirementSetAnalysis, type RequirementSetInput, type RequirementSetSignals } from './requirement-analysis-shared';

export function buildRequirementSetIntelligence(requirements: RequirementSetInput[]) {
  const analysis = buildProjectRequirementSetAnalysis('in-memory', requirements);
  return new Map<string, RequirementSetSignals>(Object.entries(analysis.signalsByRequirementId));
}
