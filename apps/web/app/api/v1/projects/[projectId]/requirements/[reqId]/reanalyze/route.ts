import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { requestRequirementReanalysisViaRuntime } from '@/lib/server/requirement-analysis-runtime';
import { extractStructuredAnalysis, sanitizeCompactAnalysis, toLegacyScoreBreakdown } from '@/lib/server/requirement-analysis-shared';

type RouteContext = {
  params: Promise<{
    projectId: string;
    reqId: string;
  }>;
};

function serializeRequirement(requirement: any) {
  const latestAnalysis = requirement.analyses?.[0] ?? null;
  const requirementAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(requirement.scoreBreakdown));
  const latestStructuredAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(latestAnalysis?.scoreBreakdown));

  return {
    id: requirement.id,
    projectId: requirement.projectId,
    text: requirement.text,
    score: requirement.score,
    scoreBreakdown: requirementAnalysis ? toLegacyScoreBreakdown(requirementAnalysis) : null,
    analysis: requirementAnalysis,
    suggestedRewrite: requirement.suggestedRewrite,
    explanation: latestAnalysis?.explanation ?? null,
    status: requirement.status,
    riskFlagged: requirement.riskFlagged,
    ownerId: requirement.ownerId,
    version: requirement.version,
    analysisCount: requirement.analysisCount,
    latestAnalysis: latestAnalysis
      ? {
          id: latestAnalysis.id,
          score: latestAnalysis.score,
          scoreBreakdown: latestStructuredAnalysis ? toLegacyScoreBreakdown(latestStructuredAnalysis) : null,
          analysis: latestStructuredAnalysis,
          explanation: latestAnalysis.explanation,
          suggestedRewrite: latestAnalysis.suggestedRewrite,
          model: latestAnalysis.model,
          provider: latestAnalysis.provider,
          usage: latestStructuredAnalysis?.usage ?? null,
          estimatedCostUsd: latestStructuredAnalysis?.estimatedCostUsd ?? null,
          analysisNumber: latestAnalysis.analysisNumber,
          analyzedAt: toIsoString(latestAnalysis.analyzedAt),
        }
      : null,
    createdAt: toIsoString(requirement.createdAt),
    updatedAt: toIsoString(requirement.updatedAt),
  };
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId, reqId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  const requirement = await prisma.requirement.findFirst({
    where: { id: reqId, projectId },
    include: {
      analyses: {
        orderBy: { analysisNumber: 'desc' },
        take: 1,
      },
    },
  });

  if (!requirement) {
    return jsonError('Requirement not found', 'NOT_FOUND', 404);
  }

  try {
    const queuedJob = await requestRequirementReanalysisViaRuntime({
      projectId,
      requirementId: requirement.id,
      userId: scoped.actor.userId,
    });

    const updatedRequirement = await prisma.requirement.update({
      where: { id: requirement.id },
      data: {},
      include: {
        analyses: {
          orderBy: { analysisNumber: 'desc' },
          take: 1,
        },
        analysisJobs: {
          where: { jobType: 'REQUIREMENT_ANALYSIS' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    return jsonSuccess({
      ...serializeRequirement(updatedRequirement),
      analysisJobId: queuedJob.jobId,
      queued: queuedJob.queued,
      deduped: queuedJob.deduped,
    });
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : 'Failed to reanalyze requirement',
      typeof error === 'object' && error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'INTERNAL_SERVER_ERROR',
      typeof error === 'object' && error && 'status' in error && typeof error.status === 'number'
        ? error.status
        : 500,
    );
  }
}
