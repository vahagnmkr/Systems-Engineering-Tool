export type RequirementAnalysisResultLike = {
  analysis_version?: string;
  confidence?: 'high' | 'medium' | 'low';
  model?: string;
  provider?: string;
  usage?: {
    input: number;
    output: number;
    reasoning: number;
    cacheCreation: number;
    cacheRead: number;
    total: number;
  } | null;
  estimatedCostUsd?: number | null;
  quality_metrics?: {
    clear: number;
    unambiguous: number;
    complete: number;
    verifiable: number;
    correct_structure: number;
  };
  top_issues?: Array<{
    code: string;
    severity: 'low' | 'medium' | 'high';
    quote: string;
    message: string;
    metric: 'clear' | 'unambiguous' | 'complete' | 'verifiable' | 'correct_structure';
  }>; 
  rewrite_type?: 'final_rewrite' | 'template_with_placeholders';
  suggested_rewrite?: string;
  needs_user_inputs?: string[];
};

function toSingleRewrite(value: unknown) {
  if (Array.isArray(value)) {
    const first = value.find((item): item is string => typeof item === 'string' && item.trim().length > 0);
    return first?.trim() ?? '';
  }

  if (typeof value !== 'string') {
    return '';
  }

  return value
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean)[0] ?? '';
}

export function extractStructuredAnalysis(value: unknown): RequirementAnalysisResultLike | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const hasCompactScores = candidate.quality_metrics && typeof candidate.quality_metrics === 'object';

  return hasCompactScores ? (candidate as unknown as RequirementAnalysisResultLike) : null;
}

export function sanitizeCompactAnalysis(result: RequirementAnalysisResultLike | null): RequirementAnalysisResultLike | null {
  if (!result?.quality_metrics) {
    return null;
  }

  return {
    analysis_version: typeof result.analysis_version === 'string' ? result.analysis_version : 'requirement-compact-v1',
    confidence: result.confidence ?? 'medium',
    model: result.model,
    provider: result.provider,
    usage: result.usage ?? null,
    estimatedCostUsd: result.estimatedCostUsd ?? null,
    quality_metrics: {
      clear: result.quality_metrics.clear,
      unambiguous: result.quality_metrics.unambiguous,
      complete: result.quality_metrics.complete,
      verifiable: result.quality_metrics.verifiable,
      correct_structure: result.quality_metrics.correct_structure,
    },
    top_issues: Array.isArray(result.top_issues)
      ? result.top_issues.slice(0, 3).map((issue) => ({
          code: issue.code,
          severity: issue.severity,
          quote: issue.quote,
          message: issue.message,
          metric: issue.metric,
        }))
      : [],
    rewrite_type: result.rewrite_type === 'final_rewrite' ? 'final_rewrite' : 'template_with_placeholders',
    suggested_rewrite: toSingleRewrite(result.suggested_rewrite),
    needs_user_inputs: Array.isArray(result.needs_user_inputs)
      ? result.needs_user_inputs.filter((item): item is string => typeof item === 'string').slice(0, 2)
      : [],
  };
}

export function toLegacyScoreBreakdown(result: RequirementAnalysisResultLike) {
  return result.quality_metrics
    ? {
        clear: result.quality_metrics.clear,
        unambiguous: result.quality_metrics.unambiguous,
        complete: result.quality_metrics.complete,
        verifiable: result.quality_metrics.verifiable,
        correct_structure: result.quality_metrics.correct_structure,
      }
    : null;
}

export type RequirementSetSignals = {
  duplicateCandidateIds: string[];
  contradictionCandidateIds: string[];
  scopeAlert: boolean;
  allocationAlert: boolean;
  verificationGap: boolean;
};

export type PersistedRequirementSetAnalysis = {
  stateType: 'requirement-set-analysis';
  schemaVersion: 1;
  generatedAt: string;
  projectId: string;
  requirementIds: string[];
  requirementCount: number;
  signalsByRequirementId: Record<string, RequirementSetSignals>;
  summary: {
    duplicateRequirementCount: number;
    contradictionRequirementCount: number;
    scopeAlertCount: number;
    allocationAlertCount: number;
    verificationGapCount: number;
  };
};

export type RequirementSetInput = {
  id: string;
  text: string;
  scoreBreakdown: unknown;
  analyses?: Array<{
    scoreBreakdown: unknown;
  }>;
};

function normalizeRequirementTextForSetComparison(text: string) {
  return text
    .toLowerCase()
    .replace(/\bthe system shall\b/g, '')
    .replace(/\bshall\b/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSubjectFingerprint(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const shallIndex = normalized.indexOf(' shall ');
  const source = shallIndex >= 0 ? normalized.slice(0, shallIndex) : normalized;

  return source
    .split(' ')
    .filter((token) => token.length > 2)
    .slice(0, 5)
    .join(' ');
}

export function buildProjectRequirementSetAnalysis(projectId: string, requirements: RequirementSetInput[]): PersistedRequirementSetAnalysis {
  const exactDuplicateMap = new Map<string, string[]>();
  const contradictionMap = new Map<string, Set<string>>();

  for (const requirement of requirements) {
    const normalizedText = normalizeRequirementTextForSetComparison(requirement.text);
    if (!normalizedText) continue;
    exactDuplicateMap.set(normalizedText, [...(exactDuplicateMap.get(normalizedText) ?? []), requirement.id]);
  }

  for (let index = 0; index < requirements.length; index += 1) {
    for (let compareIndex = index + 1; compareIndex < requirements.length; compareIndex += 1) {
      const left = requirements[index];
      const right = requirements[compareIndex];
      const leftSubject = extractSubjectFingerprint(left.text);
      const rightSubject = extractSubjectFingerprint(right.text);
      if (!leftSubject || leftSubject !== rightSubject) continue;

      const leftNegative = /\bshall not\b|\bmust not\b|\bnever\b|\bno\b/.test(left.text.toLowerCase());
      const rightNegative = /\bshall not\b|\bmust not\b|\bnever\b|\bno\b/.test(right.text.toLowerCase());
      if (leftNegative === rightNegative) continue;

      contradictionMap.set(left.id, new Set([...(contradictionMap.get(left.id) ?? new Set()), right.id]));
      contradictionMap.set(right.id, new Set([...(contradictionMap.get(right.id) ?? new Set()), left.id]));
    }
  }

  const signalsByRequirementId = Object.fromEntries(
    requirements.map((requirement) => {
      const analysis =
        extractStructuredAnalysis(requirement.analyses?.[0]?.scoreBreakdown) ??
        extractStructuredAnalysis(requirement.scoreBreakdown);
      const duplicateIds = (exactDuplicateMap.get(normalizeRequirementTextForSetComparison(requirement.text)) ?? []).filter(
        (id) => id !== requirement.id,
      );
      const contradictionIds = Array.from(contradictionMap.get(requirement.id) ?? []);
      const verifiableScore = analysis?.quality_metrics?.verifiable ?? 100;
      const verificationIssueCount = analysis?.top_issues?.filter((issue) => issue.metric === 'verifiable').length ?? 0;

      const signals: RequirementSetSignals = {
        duplicateCandidateIds: duplicateIds,
        contradictionCandidateIds: contradictionIds,
        scopeAlert: false,
        allocationAlert: false,
        verificationGap: verifiableScore < 60 || verificationIssueCount > 0,
      };

      return [requirement.id, signals] as const;
    }),
  ) as Record<string, RequirementSetSignals>;

  const allSignals = Object.values(signalsByRequirementId);

  return {
    stateType: 'requirement-set-analysis',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    projectId,
    requirementIds: requirements.map((requirement) => requirement.id),
    requirementCount: requirements.length,
    signalsByRequirementId,
    summary: {
      duplicateRequirementCount: allSignals.filter((signal) => signal.duplicateCandidateIds.length > 0).length,
      contradictionRequirementCount: allSignals.filter((signal) => signal.contradictionCandidateIds.length > 0).length,
      scopeAlertCount: allSignals.filter((signal) => signal.scopeAlert).length,
      allocationAlertCount: allSignals.filter((signal) => signal.allocationAlert).length,
      verificationGapCount: allSignals.filter((signal) => signal.verificationGap).length,
    },
  };
}

export function getRequirementSetSignalsFromPersistedAnalysis(analysis: PersistedRequirementSetAnalysis | null | undefined) {
  return new Map<string, RequirementSetSignals>(Object.entries(analysis?.signalsByRequirementId ?? {}));
}
