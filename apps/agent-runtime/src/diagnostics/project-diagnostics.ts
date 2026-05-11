import { prisma } from '@se-platform/database';
import { loadLatestRequirementSetAnalysis } from '../agents/requirements/set-intelligence-persistence';

export type ProjectDiagnosticSeverity = 'info' | 'warning' | 'error';
export type ProjectDiagnosticCategory =
  | 'project'
  | 'requirements'
  | 'traceability'
  | 'analysis'
  | 'runtime'
  | 'documents'
  | 'consistency';

export type ProjectDiagnostic = {
  id: string;
  severity: ProjectDiagnosticSeverity;
  category: ProjectDiagnosticCategory;
  title: string;
  message: string;
  entityIds?: string[];
};

export async function buildProjectDiagnostics(projectId: string): Promise<ProjectDiagnostic[]> {
  const [project, requirements, failedJobs, documents, architectureCount, testCaseCount, riskCount, setAnalysis] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        goals: true,
        objectives: true,
      },
    }),
    prisma.requirement.findMany({
      where: { projectId },
      select: {
        id: true,
        score: true,
        analyses: { select: { id: true }, take: 1 },
        requirementTestLinks: { select: { testCaseId: true } },
        requirementRiskLinks: { select: { riskId: true } },
        architectureLinks: { select: { architectureElementId: true } },
      },
    }),
    prisma.analysisJob.findMany({
      where: { projectId, status: 'FAILED' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        requirementId: true,
        errorMessage: true,
      },
    }),
    prisma.document.count({ where: { projectId } }),
    prisma.architecture.count({ where: { projectId } }),
    prisma.testCase.count({ where: { projectId } }),
    prisma.risk.count({ where: { projectId } }),
    loadLatestRequirementSetAnalysis(projectId),
  ]);

  if (!project) {
    return [];
  }

  const diagnostics: ProjectDiagnostic[] = [];

  if (!project.goals?.trim() || !project.objectives?.trim()) {
    diagnostics.push({
      id: 'project-context-missing',
      severity: 'warning',
      category: 'project',
      title: 'Project context is thin',
      message: 'Goals or objectives are missing, which weakens analysis quality and scope checking.',
    });
  }

  if (documents === 0) {
    diagnostics.push({
      id: 'documents-missing',
      severity: 'info',
      category: 'documents',
      title: 'No project documents uploaded',
      message: 'Document summaries and chunks are unavailable for context assembly because no documents are indexed yet.',
    });
  }

  if (architectureCount === 0) {
    diagnostics.push({
      id: 'architecture-missing',
      severity: 'info',
      category: 'traceability',
      title: 'No architecture records linked',
      message: 'Architecture context is still thin. Cross-checks between requirements and architecture are limited.',
    });
  }

  if (testCaseCount === 0) {
    diagnostics.push({
      id: 'testcases-missing',
      severity: 'warning',
      category: 'traceability',
      title: 'No verification records exist yet',
      message: 'Traceability to verification is currently empty across the project.',
    });
  }

  if (riskCount === 0) {
    diagnostics.push({
      id: 'risks-missing',
      severity: 'info',
      category: 'traceability',
      title: 'No risk records exist yet',
      message: 'Risk-linked context is empty, so requirement-to-risk checks are limited.',
    });
  }

  const unanalyzedRequirementIds = requirements.filter((requirement) => requirement.analyses.length === 0).map((requirement) => requirement.id);
  if (unanalyzedRequirementIds.length > 0) {
    diagnostics.push({
      id: 'requirements-unanalyzed',
      severity: 'warning',
      category: 'analysis',
      title: 'Some requirements were never analyzed',
      message: `${unanalyzedRequirementIds.length} requirement(s) do not have a recorded AI analysis yet.`,
      entityIds: unanalyzedRequirementIds,
    });
  }

  const lowScoreRequirementIds = requirements
    .filter((requirement) => typeof requirement.score === 'number' && requirement.score < 60)
    .map((requirement) => requirement.id);
  if (lowScoreRequirementIds.length > 0) {
    diagnostics.push({
      id: 'requirements-low-score',
      severity: 'warning',
      category: 'requirements',
      title: 'Low-quality requirements need revision',
      message: `${lowScoreRequirementIds.length} requirement(s) are below the quality threshold score of 60.`,
      entityIds: lowScoreRequirementIds,
    });
  }

  const missingVerificationLinks = requirements
    .filter((requirement) => requirement.requirementTestLinks.length === 0)
    .map((requirement) => requirement.id);
  if (missingVerificationLinks.length > 0) {
    diagnostics.push({
      id: 'traceability-verification-gaps',
      severity: 'warning',
      category: 'traceability',
      title: 'Requirements are missing test links',
      message: `${missingVerificationLinks.length} requirement(s) have no linked test cases.`,
      entityIds: missingVerificationLinks.slice(0, 25),
    });
  }

  const missingAllTraceability = requirements
    .filter(
      (requirement) =>
        requirement.requirementTestLinks.length === 0 &&
        requirement.requirementRiskLinks.length === 0 &&
        requirement.architectureLinks.length === 0,
    )
    .map((requirement) => requirement.id);
  if (missingAllTraceability.length > 0) {
    diagnostics.push({
      id: 'traceability-empty',
      severity: 'warning',
      category: 'traceability',
      title: 'Requirements have no linked engineering artifacts',
      message: `${missingAllTraceability.length} requirement(s) are not linked to architecture, risk, or verification records.`,
      entityIds: missingAllTraceability.slice(0, 25),
    });
  }

  if (failedJobs.length > 0) {
    diagnostics.push({
      id: 'runtime-failed-jobs',
      severity: 'error',
      category: 'runtime',
      title: 'Recent analysis jobs failed',
      message: failedJobs.map((job) => job.errorMessage ?? `Job ${job.id} failed`).join(' | '),
      entityIds: failedJobs.map((job) => job.requirementId).filter((value): value is string => Boolean(value)),
    });
  }

  const setSignals = setAnalysis?.analysis?.signalsByRequirementId ?? {};
  const duplicateSignalIds = Object.entries(setSignals)
    .filter(([, signal]) => (signal.duplicateCandidateIds?.length ?? 0) > 0)
    .map(([requirementId]) => requirementId);
  const contradictionSignalIds = Object.entries(setSignals)
    .filter(([, signal]) => (signal.contradictionCandidateIds?.length ?? 0) > 0)
    .map(([requirementId]) => requirementId);

  if (duplicateSignalIds.length > 0) {
    diagnostics.push({
      id: 'consistency-duplicates',
      severity: 'warning',
      category: 'consistency',
      title: 'Possible duplicate requirements detected',
      message: `${duplicateSignalIds.length} requirement(s) were flagged as duplicate candidates by set-level intelligence.`,
      entityIds: duplicateSignalIds,
    });
  }

  if (contradictionSignalIds.length > 0) {
    diagnostics.push({
      id: 'consistency-contradictions',
      severity: 'error',
      category: 'consistency',
      title: 'Possible requirement contradictions detected',
      message: `${contradictionSignalIds.length} requirement(s) were flagged as contradiction candidates by set-level intelligence.`,
      entityIds: contradictionSignalIds,
    });
  }

  return diagnostics;
}
