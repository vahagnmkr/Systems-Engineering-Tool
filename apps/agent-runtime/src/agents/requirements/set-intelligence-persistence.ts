import { prisma } from '@se-platform/database';

export type RequirementSetSignals = {
  duplicateCandidateIds: string[];
  contradictionCandidateIds: string[];
  scopeAlert: boolean;
  allocationAlert: boolean;
  verificationGap: boolean;
};

export type RequirementSetInput = {
  id: string;
  text: string;
  scoreBreakdown: unknown;
  analyses?: Array<{
    scoreBreakdown: unknown;
  }>;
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

const REQUIREMENT_SET_ANALYSIS_STATE_TYPE = 'requirement-set-analysis';
const REQUIREMENT_SET_ANALYSIS_SCHEMA_VERSION = 1;
const PROJECT_SET_ANALYSIS_DEBOUNCE_MS = 250;

const scheduledRefreshes = new Map<
  string,
  {
    promise: Promise<PersistedRequirementSetAnalysis>;
    timer: NodeJS.Timeout;
  }
>();

function extractStructuredAnalysis(value: unknown) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  return candidate.quality_metrics && typeof candidate.quality_metrics === 'object' ? candidate : null;
}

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

export function buildProjectRequirementSetAnalysis(
  projectId: string,
  requirements: RequirementSetInput[],
): PersistedRequirementSetAnalysis {
  const exactDuplicateMap = new Map<string, string[]>();
  const contradictionMap = new Map<string, Set<string>>();

  for (const requirement of requirements) {
    const normalizedText = normalizeRequirementTextForSetComparison(requirement.text);
    if (!normalizedText) {
      continue;
    }

    exactDuplicateMap.set(normalizedText, [...(exactDuplicateMap.get(normalizedText) ?? []), requirement.id]);
  }

  for (let index = 0; index < requirements.length; index += 1) {
    for (let compareIndex = index + 1; compareIndex < requirements.length; compareIndex += 1) {
      const left = requirements[index];
      const right = requirements[compareIndex];
      const leftSubject = extractSubjectFingerprint(left.text);
      const rightSubject = extractSubjectFingerprint(right.text);

      if (!leftSubject || leftSubject !== rightSubject) {
        continue;
      }

      const leftNegative = /\bshall not\b|\bmust not\b|\bnever\b|\bno\b/.test(left.text.toLowerCase());
      const rightNegative = /\bshall not\b|\bmust not\b|\bnever\b|\bno\b/.test(right.text.toLowerCase());

      if (leftNegative === rightNegative) {
        continue;
      }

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
      const qualityMetrics = analysis?.quality_metrics as
        | {
            verifiable?: number;
          }
        | undefined;
      const topIssues = Array.isArray(analysis?.top_issues)
        ? (analysis.top_issues as Array<{ metric?: string }>)
        : [];

      const signals: RequirementSetSignals = {
        duplicateCandidateIds: duplicateIds,
        contradictionCandidateIds: contradictionIds,
        scopeAlert: false,
        allocationAlert: false,
        verificationGap:
          (qualityMetrics?.verifiable ?? 100) < 60 || topIssues.some((issue) => issue.metric === 'verifiable'),
      };

      return [requirement.id, signals] as const;
    }),
  ) as Record<string, RequirementSetSignals>;

  const allSignals = Object.values(signalsByRequirementId);

  return {
    stateType: REQUIREMENT_SET_ANALYSIS_STATE_TYPE,
    schemaVersion: REQUIREMENT_SET_ANALYSIS_SCHEMA_VERSION,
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

export function parsePersistedRequirementSetAnalysis(
  value: unknown,
): PersistedRequirementSetAnalysis | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (
    candidate.stateType !== REQUIREMENT_SET_ANALYSIS_STATE_TYPE ||
    candidate.schemaVersion !== REQUIREMENT_SET_ANALYSIS_SCHEMA_VERSION ||
    typeof candidate.projectId !== 'string' ||
    typeof candidate.generatedAt !== 'string' ||
    !Array.isArray(candidate.requirementIds) ||
    typeof candidate.requirementCount !== 'number' ||
    !candidate.signalsByRequirementId ||
    typeof candidate.signalsByRequirementId !== 'object' ||
    !candidate.summary ||
    typeof candidate.summary !== 'object'
  ) {
    return null;
  }

  return candidate as unknown as PersistedRequirementSetAnalysis;
}

export async function loadLatestRequirementSetAnalysis(projectId: string) {
  const projectStates = await prisma.projectState.findMany({
    where: { projectId },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      version: true,
      updatedAt: true,
      stateJson: true,
    },
  });

  for (const projectState of projectStates) {
    const parsed = parsePersistedRequirementSetAnalysis(projectState.stateJson);
    if (parsed) {
      return {
        id: projectState.id,
        version: projectState.version,
        updatedAt: projectState.updatedAt,
        analysis: parsed,
      };
    }
  }

  return null;
}

export async function persistLatestRequirementSetAnalysis(analysis: PersistedRequirementSetAnalysis) {
  const existing = await loadLatestRequirementSetAnalysis(analysis.projectId);

  if (existing) {
    return prisma.projectState.update({
      where: { id: existing.id },
      data: {
        stateJson: analysis,
        version: existing.version + 1,
      },
    });
  }

  return prisma.projectState.create({
    data: {
      projectId: analysis.projectId,
      stateJson: analysis,
    },
  });
}

export async function refreshLatestRequirementSetAnalysis(projectId: string) {
  const requirements = await prisma.requirement.findMany({
    where: { projectId },
    select: {
      id: true,
      text: true,
      scoreBreakdown: true,
      analyses: {
        orderBy: { analysisNumber: 'desc' },
        take: 1,
        select: {
          scoreBreakdown: true,
        },
      },
    },
  });

  const analysis = buildProjectRequirementSetAnalysis(projectId, requirements);
  await persistLatestRequirementSetAnalysis(analysis);
  return analysis;
}

export function scheduleLatestRequirementSetAnalysis(projectId: string) {
  const existing = scheduledRefreshes.get(projectId);
  if (existing) {
    return existing.promise;
  }

  let resolvePromise!: (value: PersistedRequirementSetAnalysis) => void;
  let rejectPromise!: (reason?: unknown) => void;

  const promise = new Promise<PersistedRequirementSetAnalysis>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });

  const timer = setTimeout(() => {
    void refreshLatestRequirementSetAnalysis(projectId)
      .then(resolvePromise)
      .catch(rejectPromise)
      .finally(() => {
        scheduledRefreshes.delete(projectId);
      });
  }, PROJECT_SET_ANALYSIS_DEBOUNCE_MS);

  scheduledRefreshes.set(projectId, { promise, timer });
  return promise;
}
