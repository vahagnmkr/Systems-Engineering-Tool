import { randomUUID } from 'node:crypto';
import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import {
  createProjectEvent,
  createRequirementRevision,
} from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { requestRequirementReanalysisBatchViaRuntime } from '@/lib/server/requirement-analysis-runtime';
import { extractStructuredAnalysis, sanitizeCompactAnalysis, toLegacyScoreBreakdown } from '@/lib/server/requirement-analysis-shared';
import { refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

type ImportItem = string | { text?: string; status?: 'DRAFT' | 'REVIEWED' | 'APPROVED' | string | null };

type ImportRequestBody =
  | ImportItem[]
  | {
      requirements?: ImportItem[];
      runAnalysis?: boolean;
    };

type RequirementWithLatestAnalysis = {
  id: string;
  projectId: string;
  text: string;
  score: number | null;
  scoreBreakdown: unknown;
  suggestedRewrite: string | null;
  status: 'DRAFT' | 'REVIEWED' | 'APPROVED';
  riskFlagged: boolean;
  ownerId: string | null;
  version: number;
  analysisCount: number;
  createdAt: Date;
  updatedAt: Date;
  analyses: Array<{
    id: string;
    score: number;
    scoreBreakdown: unknown;
    explanation: string;
    suggestedRewrite: string;
    model: string;
    provider: string;
    analysisNumber: number;
    analyzedAt: Date;
  }>;
};

function serializeRequirement(requirement: RequirementWithLatestAnalysis) {
  const latestAnalysis = requirement.analyses[0] ?? null;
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
          analysisNumber: latestAnalysis.analysisNumber,
          analyzedAt: toIsoString(latestAnalysis.analyzedAt),
        }
      : null,
    createdAt: toIsoString(requirement.createdAt),
    updatedAt: toIsoString(requirement.updatedAt),
  };
}

function normalizeItem(item: ImportItem): { text: string; status: 'DRAFT' | 'REVIEWED' | 'APPROVED' } {
  if (typeof item === 'string') {
    return { text: item.trim(), status: 'DRAFT' };
  }

  const text = typeof item?.text === 'string' ? item.text.trim() : '';
  const status: 'DRAFT' | 'REVIEWED' | 'APPROVED' =
    item?.status === 'REVIEWED' || item?.status === 'APPROVED' || item?.status === 'DRAFT' ? item.status : 'DRAFT';

  return { text, status };
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const runAnalysis =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload) && 'runAnalysis' in payload
      ? payload.runAnalysis !== false
      : true;

  const items = Array.isArray(payload)
    ? payload
    : typeof payload === 'object' && payload !== null && Array.isArray((payload as ImportRequestBody & { requirements?: unknown }).requirements)
      ? (payload as { requirements: ImportItem[] }).requirements
      : null;

  if (!items) {
    return jsonError('Request body must be an array or an object with requirements[]', 'VALIDATION_ERROR', 400);
  }

  const normalizedItems = items.map(normalizeItem).filter((item) => item.text.length > 0);

  if (normalizedItems.length === 0) {
    return jsonError('At least one requirement text is required', 'VALIDATION_ERROR', 400);
  }

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const createdAt = new Date();
    const records = normalizedItems.map((item) => ({
      requirementId: randomUUID(),
      revisionId: randomUUID(),
      eventId: randomUUID(),
      item,
    }));

    await prisma.$transaction([
      prisma.requirement.createMany({
        data: records.map(({ requirementId, item }) => ({
          id: requirementId,
          projectId,
          text: item.text,
          status: item.status,
          ownerId: scoped.actor.userId,
          lifecycleState: 'DRAFT',
        })),
      }),
      prisma.requirementRevision.createMany({
        data: records.map(({ requirementId, revisionId, item }) => ({
          id: revisionId,
          requirementId,
          projectId,
          revisionNumber: 1,
          text: item.text,
          status: item.status,
          lifecycleState: 'DRAFT',
          changeReason: 'Requirement imported',
          snapshotJson: { text: item.text },
          createdByUserId: scoped.actor.userId,
        })),
      }),
      prisma.projectEvent.createMany({
        data: records.map(({ requirementId, eventId }) => ({
          id: eventId,
          workspaceId: scoped.project.workspaceId,
          projectId,
          requirementId,
          entityType: 'requirement',
          entityId: requirementId,
          eventType: 'REQUIREMENT_CREATED',
          summary: 'Requirement imported',
          detailJson: { analysisJobId: null },
          actorUserId: scoped.actor.userId,
        })),
      }),
    ]);

    const queuedBatch = runAnalysis
      ? await requestRequirementReanalysisBatchViaRuntime({
          projectId,
          requirementIds: records.map(({ requirementId }) => requirementId),
          userId: scoped.actor.userId,
        })
      : null;

    const importedRequirements = records.map(({ requirementId, item }) =>
      serializeRequirement({
        id: requirementId,
        projectId,
        text: item.text,
        score: null,
        scoreBreakdown: null,
        suggestedRewrite: null,
        status: item.status,
        riskFlagged: false,
        ownerId: scoped.actor.userId,
        version: 1,
        analysisCount: 0,
        createdAt,
        updatedAt: createdAt,
        analyses: [],
      }),
    );

    const queuedAnalysisCount = queuedBatch?.queuedCount ?? 0;

    void refreshRequirementSetAnalysis(projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after requirement import', { projectId, error });
    });

    return jsonSuccess({
      requirements: importedRequirements,
      importedCount: importedRequirements.length,
      queuedAnalysisCount,
      dedupedAnalysisCount: queuedBatch?.dedupedCount ?? 0,
      analysisFailures: [],
    });
  } catch (error) {
    console.error('Failed to import requirements', error);
    return jsonError(
      error instanceof Error ? error.message : 'Failed to import requirements',
      typeof error === 'object' && error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'INTERNAL_SERVER_ERROR',
      typeof error === 'object' && error && 'status' in error && typeof error.status === 'number'
        ? error.status
        : 500,
    );
  }
}
