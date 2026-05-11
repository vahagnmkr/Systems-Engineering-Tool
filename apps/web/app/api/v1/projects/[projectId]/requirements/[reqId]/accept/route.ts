import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import {
  createProjectEvent,
  createRequirementRevision,
} from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { requestRequirementReanalysisViaRuntime } from '@/lib/server/requirement-analysis-runtime';
import { extractStructuredAnalysis, sanitizeCompactAnalysis, toLegacyScoreBreakdown } from '@/lib/server/requirement-analysis-shared';
import { refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

type RouteContext = {
  params: Promise<{
    projectId: string;
    reqId: string;
  }>;
};

function serializeRequirement(updatedRequirement: any) {
  const nextLatestAnalysis = updatedRequirement.analyses[0] ?? null;
  const requirementAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(updatedRequirement.scoreBreakdown));
  const latestStructuredAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(nextLatestAnalysis?.scoreBreakdown));

  return {
    id: updatedRequirement.id,
    projectId: updatedRequirement.projectId,
    text: updatedRequirement.text,
    score: updatedRequirement.score,
    scoreBreakdown: requirementAnalysis ? toLegacyScoreBreakdown(requirementAnalysis) : null,
    analysis: requirementAnalysis,
    suggestedRewrite: updatedRequirement.suggestedRewrite,
    explanation: nextLatestAnalysis?.explanation ?? null,
    status: updatedRequirement.status,
    riskFlagged: updatedRequirement.riskFlagged,
    ownerId: updatedRequirement.ownerId,
    version: updatedRequirement.version,
    analysisCount: updatedRequirement.analysisCount,
    latestAnalysis: nextLatestAnalysis
      ? {
          id: nextLatestAnalysis.id,
          score: nextLatestAnalysis.score,
          scoreBreakdown: latestStructuredAnalysis ? toLegacyScoreBreakdown(latestStructuredAnalysis) : null,
          analysis: latestStructuredAnalysis,
          explanation: nextLatestAnalysis.explanation,
          suggestedRewrite: nextLatestAnalysis.suggestedRewrite,
          model: nextLatestAnalysis.model,
          provider: nextLatestAnalysis.provider,
          analysisNumber: nextLatestAnalysis.analysisNumber,
          analyzedAt: toIsoString(nextLatestAnalysis.analyzedAt),
        }
      : null,
    createdAt: toIsoString(updatedRequirement.createdAt),
    updatedAt: toIsoString(updatedRequirement.updatedAt),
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

  const latestAnalysis = requirement.analyses[0];

  if (!latestAnalysis?.suggestedRewrite) {
    return jsonError('No suggested rewrite available', 'NO_SUGGESTED_REWRITE', 400);
  }

  try {
    const rewrittenRequirement = await prisma.requirement.update({
      where: { id: requirement.id },
      data: {
        text: latestAnalysis.suggestedRewrite,
        status: 'REVIEWED',
        lifecycleState: 'ACCEPTED',
        changeReason: 'Accepted AI rewrite',
        score: null,
        scoreBreakdown: null as any,
        suggestedRewrite: null,
        version: {
          increment: 1,
        },
      },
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

    const queuedJob = await requestRequirementReanalysisViaRuntime({
      projectId,
      requirementId: rewrittenRequirement.id,
      userId: scoped.actor.userId,
    });

    const updatedRequirement = await prisma.requirement.findUniqueOrThrow({
      where: { id: rewrittenRequirement.id },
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

    await createRequirementRevision({
      requirementId: updatedRequirement.id,
      projectId,
      revisionNumber: updatedRequirement.version,
      text: updatedRequirement.text,
      status: updatedRequirement.status,
      lifecycleState: (updatedRequirement.lifecycleState as any) ?? 'READY_FOR_REVIEW',
      score: updatedRequirement.score,
      suggestedRewrite: updatedRequirement.suggestedRewrite,
      changeReason: updatedRequirement.changeReason,
      snapshotJson: {
        acceptedSuggestedRewrite: latestAnalysis.suggestedRewrite,
      },
      createdByUserId: scoped.actor.userId,
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: updatedRequirement.id,
      entityType: 'requirement',
      entityId: updatedRequirement.id,
      eventType: 'REQUIREMENT_REWRITE_ACCEPTED',
      summary: 'Accepted AI rewrite and queued refreshed analysis',
      detailJson: {
        analysisJobId: queuedJob.jobId,
        queued: queuedJob.queued,
        deduped: queuedJob.deduped,
      },
      actorUserId: scoped.actor.userId,
    });

    void refreshRequirementSetAnalysis(projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after rewrite accept', { projectId, error });
    });

    return jsonSuccess({
      ...serializeRequirement(updatedRequirement),
      analysisJobId: queuedJob.jobId,
      queued: queuedJob.queued,
      deduped: queuedJob.deduped,
    });
  } catch (error) {
    return jsonError(
      error instanceof Error ? error.message : 'Failed to accept requirement rewrite',
      typeof error === 'object' && error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'INTERNAL_SERVER_ERROR',
      typeof error === 'object' && error && 'status' in error && typeof error.status === 'number'
        ? error.status
        : 500,
    );
  }
}
