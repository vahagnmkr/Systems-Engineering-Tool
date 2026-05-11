import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import { serializeAnalysisJob, summarizeSerializedJobs } from '@/lib/server/analysis-job-serialization';
import { ensureRequirementRevisionSnapshot } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { extractStructuredAnalysis, sanitizeCompactAnalysis, toLegacyScoreBreakdown } from '@/lib/server/requirement-analysis-shared';

type RouteContext = {
  params: Promise<{
    projectId: string;
    reqId: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId, reqId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const currentRequirement = await prisma.requirement.findFirst({
      where: { id: reqId, projectId },
      select: {
        id: true,
        projectId: true,
        text: true,
        status: true,
        lifecycleState: true,
        score: true,
        suggestedRewrite: true,
        changeReason: true,
        ownerId: true,
      },
    });

    if (currentRequirement) {
      await ensureRequirementRevisionSnapshot({
        requirementId: currentRequirement.id,
        projectId: currentRequirement.projectId,
        text: currentRequirement.text,
        status: currentRequirement.status,
        lifecycleState: (currentRequirement.lifecycleState as any) ?? 'DRAFT',
        score: currentRequirement.score,
        suggestedRewrite: currentRequirement.suggestedRewrite,
        changeReason: currentRequirement.changeReason,
        snapshotJson: {
          text: currentRequirement.text,
          score: currentRequirement.score,
        },
        createdByUserId: currentRequirement.ownerId,
      });
    }

    const [history, revisions, events, jobs] = await Promise.all([
      prisma.requirementAnalysis.findMany({
        where: {
          projectId,
          requirementId: reqId,
        },
        orderBy: {
          analysisNumber: 'desc',
        },
      }),
      prisma.requirementRevision.findMany({
        where: {
          projectId,
          requirementId: reqId,
        },
        orderBy: {
          revisionNumber: 'desc',
        },
      }),
      prisma.projectEvent.findMany({
        where: {
          projectId,
          requirementId: reqId,
        },
        orderBy: {
          createdAt: 'desc',
        },
      }),
      prisma.analysisJob.findMany({
        where: {
          projectId,
          requirementId: reqId,
        },
        orderBy: {
          createdAt: 'desc',
        },
      }),
    ]);

    const serializedJobs = jobs.map(serializeAnalysisJob);
    const jobSummary = summarizeSerializedJobs(serializedJobs);

    return jsonSuccess({
      analyses: history.map((analysis) => {
        const structuredAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(analysis.scoreBreakdown));
        return {
          id: analysis.id,
          requirementId: analysis.requirementId,
          projectId: analysis.projectId,
          score: analysis.score,
          scoreBreakdown: structuredAnalysis ? toLegacyScoreBreakdown(structuredAnalysis) : null,
          analysis: structuredAnalysis,
          explanation: analysis.explanation,
          suggestedRewrite: analysis.suggestedRewrite,
          model: analysis.model,
          provider: analysis.provider,
          analysisNumber: analysis.analysisNumber,
          analyzedAt: toIsoString(analysis.analyzedAt),
        };
      }),
      revisions: revisions.map((revision) => ({
        id: revision.id,
        revisionNumber: revision.revisionNumber,
        text: revision.text,
        status: revision.status,
        lifecycleState: revision.lifecycleState,
        score: revision.score,
        suggestedRewrite: revision.suggestedRewrite,
        changeReason: revision.changeReason,
        createdByUserId: revision.createdByUserId,
        createdAt: toIsoString(revision.createdAt),
      })),
      events: events.map((event) => ({
        id: event.id,
        eventType: event.eventType,
        summary: event.summary,
        detailJson: event.detailJson,
        actorUserId: event.actorUserId,
        createdAt: toIsoString(event.createdAt),
      })),
      jobs: serializedJobs,
      jobsMeta: {
        total: serializedJobs.length,
        activeCount: jobSummary.activeCount,
        failedCount: jobSummary.failedCount,
        succeededCount: jobSummary.succeededCount,
      },
    });
  } catch (error) {
    console.error('Failed to load requirement analysis history', error);
    return jsonError('Failed to load requirement analysis history', 'INTERNAL_SERVER_ERROR', 500);
  }
}
