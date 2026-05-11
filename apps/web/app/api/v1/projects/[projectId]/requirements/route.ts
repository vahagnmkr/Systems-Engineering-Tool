import { prisma } from '@se-platform/database';
import { jsonError, jsonPaginatedSuccess, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import { serializeAnalysisJob } from '@/lib/server/analysis-job-serialization';
import {
  assignNextRequirementSequence,
  buildRequirementDisplayId,
  getOrCreateDefaultRequirementCategory,
} from '@/lib/server/requirement-categories';
import {
  createRequirementSchema,
  updateRequirementSchema,
} from '@/lib/api/modules';
import {
  createProjectEvent,
  createRequirementRevision,
  ensureRequirementRevisionSnapshot,
} from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { requestRequirementReanalysisViaRuntime } from '@/lib/server/requirement-analysis-runtime';
import { loadRequirementSetAnalysis, refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';
import { toLegacyScoreBreakdown } from '@/lib/server/requirement-analysis-shared';
import {
  buildRequirementSetIntelligence,
  extractStructuredAnalysis,
  getRequirementSetSignalsFromPersistedAnalysis,
  sanitizeCompactAnalysis,
  type RequirementSetSignals,
} from '@/lib/server/requirement-set-intelligence';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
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
  categoryId?: string | null;
  sequenceNumber?: number | null;
  createdAt: Date;
  updatedAt: Date;
  lifecycleState?: string;
  baselineLabel?: string | null;
  changeReason?: string | null;
  category?: {
    id: string;
    name: string;
    number: number;
  } | null;
  analyses?: Array<{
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
  revisions?: Array<{
    id: string;
    revisionNumber: number;
    createdAt: Date;
    changeReason: string | null;
  }>;
  requirementTestLinks?: Array<{
    testCaseId: string;
    notes?: string | null;
    createdAt: Date;
    testCase?: {
      id: string;
      title: string;
      status: string;
      verificationCriteria: string;
    };
  }>;
  requirementRiskLinks?: Array<{
    riskId: string;
    notes?: string | null;
    createdAt: Date;
    risk?: {
      id: string;
      riskCategory: string;
      riskLevel: string;
      status: string;
    };
  }>;
  architectureLinks?: Array<{
    architectureElementId: string;
    notes?: string | null;
    createdAt: Date;
    architectureElement?: {
      id: string;
      key: string;
      name: string;
      kind: string;
      description: string | null;
      architectureVersion?: {
        id: string;
        versionNumber: number;
        architecture?: {
          id: string;
          status: string;
          decisionOverview: string | null;
        };
      } | null;
    };
  }>;
  analysisJobs?: Array<{
    id: string;
    projectId: string;
    requirementId: string | null;
    jobType: string;
    status: string;
    provider: string | null;
    model: string | null;
    attempts: number;
    createdAt: Date;
    startedAt: Date | null;
    completedAt: Date | null;
    errorMessage: string | null;
  }>;
};

function serializeRequirement(
  requirement: RequirementWithLatestAnalysis,
  setSignals?: RequirementSetSignals,
) {
  const latestAnalysis = requirement.analyses?.[0] ?? null;
  const requirementAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(requirement.scoreBreakdown));
  const latestStructuredAnalysis = sanitizeCompactAnalysis(extractStructuredAnalysis(latestAnalysis?.scoreBreakdown));

  return {
    id: requirement.id,
    projectId: requirement.projectId,
    displayId: buildRequirementDisplayId(requirement.category?.number, requirement.sequenceNumber),
    category: requirement.category
      ? {
          id: requirement.category.id,
          name: requirement.category.name,
          number: requirement.category.number,
        }
      : null,
    text: requirement.text,
    score: requirement.score,
    scoreBreakdown: requirementAnalysis ? toLegacyScoreBreakdown(requirementAnalysis) : null,
    analysis: requirementAnalysis,
    suggestedRewrite: requirement.suggestedRewrite,
    explanation: latestAnalysis?.explanation ?? null,
    status: requirement.status,
    lifecycleState: requirement.lifecycleState ?? 'DRAFT',
    baselineLabel: requirement.baselineLabel ?? null,
    changeReason: requirement.changeReason ?? null,
    riskFlagged: requirement.riskFlagged,
    ownerId: requirement.ownerId,
    version: requirement.version,
    analysisCount: requirement.analysisCount,
    latestRevision:
      requirement.revisions?.[0]
        ? {
            id: requirement.revisions[0].id,
            revisionNumber: requirement.revisions[0].revisionNumber,
            changeReason: requirement.revisions[0].changeReason,
            createdAt: toIsoString(requirement.revisions[0].createdAt),
          }
        : null,
    traceability: {
      testCaseCount: requirement.requirementTestLinks?.length ?? 0,
      riskCount: requirement.requirementRiskLinks?.length ?? 0,
      architectureCount: requirement.architectureLinks?.length ?? 0,
    },
    linkedRecords: {
      testCases:
        requirement.requirementTestLinks?.map((link) => ({
          id: link.testCase?.id ?? link.testCaseId,
          title: link.testCase?.title ?? 'Untitled test case',
          status: link.testCase?.status ?? 'UNKNOWN',
          verificationCriteria: link.testCase?.verificationCriteria ?? '',
          notes: link.notes ?? null,
          linkedAt: toIsoString(link.createdAt),
        })) ?? [],
      risks:
        requirement.requirementRiskLinks?.map((link) => ({
          id: link.risk?.id ?? link.riskId,
          category: link.risk?.riskCategory ?? 'UNKNOWN',
          riskLevel: link.risk?.riskLevel ?? 'UNKNOWN',
          status: link.risk?.status ?? 'UNKNOWN',
          notes: link.notes ?? null,
          linkedAt: toIsoString(link.createdAt),
        })) ?? [],
      architecture:
        requirement.architectureLinks?.map((link) => ({
          id: link.architectureElement?.architectureVersion?.architecture?.id ?? link.architectureElementId,
          architectureElementId: link.architectureElementId,
          elementKey: link.architectureElement?.key ?? null,
          elementName: link.architectureElement?.name ?? null,
          elementKind: link.architectureElement?.kind ?? null,
          status: link.architectureElement?.architectureVersion?.architecture?.status ?? 'UNKNOWN',
          version: link.architectureElement?.architectureVersion?.versionNumber ?? 1,
          decisionOverview: link.architectureElement?.architectureVersion?.architecture?.decisionOverview ?? null,
          notes: link.notes ?? null,
          linkedAt: toIsoString(link.createdAt),
        })) ?? [],
    },
    latestJob:
      requirement.analysisJobs?.[0]
        ? serializeAnalysisJob(requirement.analysisJobs[0])
        : null,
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
    setSignals: setSignals ?? null,
    createdAt: toIsoString(requirement.createdAt),
    updatedAt: toIsoString(requirement.updatedAt),
  };
}

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const requirements = await prisma.requirement.findMany({
      where: { projectId },
      orderBy: [
        { category: { number: 'asc' } },
        { sequenceNumber: 'asc' },
        { createdAt: 'asc' },
      ],
      include: {
        analyses: {
          orderBy: { analysisNumber: 'desc' },
          take: 1,
        },
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
        },
        requirementTestLinks: {
          select: {
            testCaseId: true,
            notes: true,
            createdAt: true,
            testCase: {
              select: {
                id: true,
                title: true,
                status: true,
                verificationCriteria: true,
              },
            },
          },
        },
        requirementRiskLinks: {
          select: {
            riskId: true,
            notes: true,
            createdAt: true,
            risk: {
              select: {
                id: true,
                riskCategory: true,
                riskLevel: true,
                status: true,
              },
            },
          },
        },
        architectureLinks: {
          select: {
            architectureElementId: true,
            notes: true,
            createdAt: true,
            architectureElement: {
              select: {
                id: true,
                key: true,
                name: true,
                kind: true,
                description: true,
                architectureVersion: {
                  select: {
                    id: true,
                    versionNumber: true,
                    architecture: {
                      select: {
                        id: true,
                        status: true,
                        decisionOverview: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        analysisJobs: {
          where: { jobType: 'REQUIREMENT_ANALYSIS' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        category: {
          select: {
            id: true,
            name: true,
            number: true,
          },
        },
      },
    });

    await Promise.all(
      requirements.map((requirement) =>
        ensureRequirementRevisionSnapshot({
          requirementId: requirement.id,
          projectId: requirement.projectId,
          text: requirement.text,
          status: requirement.status,
          lifecycleState: (requirement.lifecycleState as any) ?? 'DRAFT',
          score: requirement.score,
          suggestedRewrite: requirement.suggestedRewrite,
          changeReason: requirement.changeReason,
          snapshotJson: {
            text: requirement.text,
            score: requirement.score,
          },
          createdByUserId: requirement.ownerId,
        }),
      ),
    );

    const refreshedRequirements = await prisma.requirement.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: {
        analyses: {
          orderBy: { analysisNumber: 'desc' },
          take: 1,
        },
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
        },
        requirementTestLinks: {
          select: {
            testCaseId: true,
            notes: true,
            createdAt: true,
            testCase: {
              select: {
                id: true,
                title: true,
                status: true,
                verificationCriteria: true,
              },
            },
          },
        },
        requirementRiskLinks: {
          select: {
            riskId: true,
            notes: true,
            createdAt: true,
            risk: {
              select: {
                id: true,
                riskCategory: true,
                riskLevel: true,
                status: true,
              },
            },
          },
        },
        architectureLinks: {
          select: {
            architectureElementId: true,
            notes: true,
            createdAt: true,
            architectureElement: {
              select: {
                id: true,
                key: true,
                name: true,
                kind: true,
                description: true,
                architectureVersion: {
                  select: {
                    id: true,
                    versionNumber: true,
                    architecture: {
                      select: {
                        id: true,
                        status: true,
                        decisionOverview: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        analysisJobs: {
          where: { jobType: 'REQUIREMENT_ANALYSIS' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        category: {
          select: {
            id: true,
            name: true,
            number: true,
          },
        },
      },
    });

    const persistedSetAnalysisPayload =
      (await loadRequirementSetAnalysis(projectId).catch(() => null)) ??
      (await refreshRequirementSetAnalysis(projectId).catch(() => null));
    const fallbackSetSignals = buildRequirementSetIntelligence(refreshedRequirements);
    const persistedSetSignals = getRequirementSetSignalsFromPersistedAnalysis(persistedSetAnalysisPayload?.latest as any);
    const setSignals =
      persistedSetSignals.size > 0 ? persistedSetSignals : fallbackSetSignals;
    const setAnalysisMeta = persistedSetAnalysisPayload?.latest
      ? {
          source: 'persisted',
          generatedAt: (persistedSetAnalysisPayload.latest as any).generatedAt,
          requirementCount: (persistedSetAnalysisPayload.latest as any).requirementCount,
          summary: (persistedSetAnalysisPayload.latest as any).summary,
        }
      : {
          source: 'computed',
          generatedAt: new Date().toISOString(),
          requirementCount: refreshedRequirements.length,
          summary: {
            duplicateRequirementCount: refreshedRequirements.filter(
              (requirement) => (setSignals.get(requirement.id)?.duplicateCandidateIds.length ?? 0) > 0,
            ).length,
            contradictionRequirementCount: refreshedRequirements.filter(
              (requirement) => (setSignals.get(requirement.id)?.contradictionCandidateIds.length ?? 0) > 0,
            ).length,
            scopeAlertCount: refreshedRequirements.filter((requirement) => setSignals.get(requirement.id)?.scopeAlert).length,
            allocationAlertCount: refreshedRequirements.filter(
              (requirement) => setSignals.get(requirement.id)?.allocationAlert,
            ).length,
            verificationGapCount: refreshedRequirements.filter(
              (requirement) => setSignals.get(requirement.id)?.verificationGap,
            ).length,
          },
        };

    return jsonPaginatedSuccess(
      refreshedRequirements.map((requirement) => serializeRequirement(requirement, setSignals.get(requirement.id))),
      {
        total: refreshedRequirements.length,
        page: 1,
        limit: refreshedRequirements.length || 20,
        setAnalysis: setAnalysisMeta,
      },
    );
  } catch (error) {
    console.error('Failed to list requirements', error);
    return jsonError('Failed to list requirements', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsedPayload = createRequirementSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const shouldRunAnalysis = parsedPayload.data.runAnalysis ?? true;

    const selectedCategory = parsedPayload.data.categoryId
      ? await prisma.requirementCategory.findFirst({
          where: {
            id: parsedPayload.data.categoryId,
            projectId,
          },
        })
      : await getOrCreateDefaultRequirementCategory(projectId);

    if (!selectedCategory) {
      return jsonError('Requirement category not found', 'NOT_FOUND', 404);
    }

    const sequenceNumber = await assignNextRequirementSequence(projectId, selectedCategory.id);

    const requirement = await prisma.requirement.create({
      data: {
        projectId,
        categoryId: selectedCategory.id,
        sequenceNumber,
        text: parsedPayload.data.text,
        ownerId: scoped.actor.userId,
        lifecycleState: 'DRAFT',
      },
    });

    const queuedJob = shouldRunAnalysis
      ? await requestRequirementReanalysisViaRuntime({
          projectId,
          requirementId: requirement.id,
          userId: scoped.actor.userId,
        })
      : null;
    const job = queuedJob ? { id: queuedJob.jobId } : null;

    await createRequirementRevision({
      requirementId: requirement.id,
      projectId,
      revisionNumber: 1,
      text: requirement.text,
      status: requirement.status,
      lifecycleState: 'DRAFT',
      score: requirement.score,
      suggestedRewrite: requirement.suggestedRewrite,
      changeReason: 'Initial requirement creation',
      snapshotJson: { text: requirement.text },
      createdByUserId: scoped.actor.userId,
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: requirement.id,
      entityType: 'requirement',
      entityId: requirement.id,
      eventType: 'REQUIREMENT_CREATED',
      summary: shouldRunAnalysis ? 'Requirement created and queued for analysis' : 'Requirement created',
      detailJson: {
        text: requirement.text,
        categoryId: selectedCategory.id,
        sequenceNumber,
        analysisJobId: job?.id ?? null,
        deduped: queuedJob?.deduped ?? false,
      },
      actorUserId: scoped.actor.userId,
    });

    void refreshRequirementSetAnalysis(projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after requirement create', { projectId, error });
    });

    const latestRequirement = await prisma.requirement.findUniqueOrThrow({
      where: { id: requirement.id },
      include: {
        analyses: {
          orderBy: { analysisNumber: 'desc' },
          take: 1,
        },
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
        },
        requirementTestLinks: {
          select: {
            testCaseId: true,
            notes: true,
            createdAt: true,
            testCase: {
              select: {
                id: true,
                title: true,
                status: true,
                verificationCriteria: true,
              },
            },
          },
        },
        requirementRiskLinks: {
          select: {
            riskId: true,
            notes: true,
            createdAt: true,
            risk: {
              select: {
                id: true,
                riskCategory: true,
                riskLevel: true,
                status: true,
              },
            },
          },
        },
        architectureLinks: {
          select: {
            architectureElementId: true,
            notes: true,
            createdAt: true,
            architectureElement: {
              select: {
                id: true,
                key: true,
                name: true,
                kind: true,
                description: true,
                architectureVersion: {
                  select: {
                    id: true,
                    versionNumber: true,
                    architecture: {
                      select: {
                        id: true,
                        status: true,
                        decisionOverview: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        analysisJobs: {
          where: { jobType: 'REQUIREMENT_ANALYSIS' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        category: {
          select: {
            id: true,
            name: true,
            number: true,
          },
        },
      },
    });

    return jsonSuccess(
      {
        requirement: serializeRequirement(latestRequirement),
        analysisError: null,
        analysisJobId: job?.id ?? null,
        queued: queuedJob?.queued ?? false,
        deduped: queuedJob?.deduped ?? false,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Failed to create requirement', error);

    const message =
      error && typeof error === 'object'
        ? [
            error instanceof Error ? error.message : 'Failed to create requirement',
            'status' in error && typeof error.status === 'number' ? `(status ${error.status})` : null,
            'requestID' in error && typeof error.requestID === 'string' && error.requestID.length > 0
              ? `[request ${error.requestID}]`
              : null,
            'code' in error && typeof error.code === 'string' && error.code.length > 0 ? `{code ${error.code}}` : null,
            'param' in error && typeof error.param === 'string' && error.param.length > 0 ? `{param ${error.param}}` : null,
          ]
            .filter(Boolean)
            .join(' ')
        : 'Failed to create requirement';

    return jsonError(message, 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const requirementId =
    typeof payload === 'object' && payload !== null && 'id' in payload && typeof payload.id === 'string'
      ? payload.id
      : null;

  if (!requirementId) {
    return jsonError('Requirement id is required', 'VALIDATION_ERROR', 400);
  }

  const parsedPayload = updateRequirementSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const existingRequirement = await prisma.requirement.findFirst({
      where: {
        id: requirementId,
        projectId,
      },
      select: {
        id: true,
        categoryId: true,
      },
    });

    if (!existingRequirement) {
      return jsonError('Requirement not found', 'NOT_FOUND', 404);
    }

    const nextCategoryId =
      parsedPayload.data.categoryId === undefined
        ? existingRequirement.categoryId
        : parsedPayload.data.categoryId;

    let nextSequenceNumber: number | undefined;
    if (parsedPayload.data.categoryId !== undefined && nextCategoryId !== existingRequirement.categoryId) {
      if (nextCategoryId) {
        const nextCategory = await prisma.requirementCategory.findFirst({
          where: {
            id: nextCategoryId,
            projectId,
          },
        });

        if (!nextCategory) {
          return jsonError('Requirement category not found', 'NOT_FOUND', 404);
        }

        nextSequenceNumber = await assignNextRequirementSequence(projectId, nextCategoryId);
      } else {
        const defaultCategory = await getOrCreateDefaultRequirementCategory(projectId);
        nextSequenceNumber = await assignNextRequirementSequence(projectId, defaultCategory.id);
      }
    }

    const requirement = await prisma.requirement.update({
      where: {
        id: requirementId,
        projectId,
      },
      data: {
        text: parsedPayload.data.text,
        categoryId:
          parsedPayload.data.categoryId === undefined
            ? undefined
            : parsedPayload.data.categoryId ?? (await getOrCreateDefaultRequirementCategory(projectId)).id,
        sequenceNumber: nextSequenceNumber,
        status: parsedPayload.data.status,
        riskFlagged: parsedPayload.data.riskFlagged,
        score: parsedPayload.data.text ? null : undefined,
        scoreBreakdown: parsedPayload.data.text ? (null as any) : undefined,
        suggestedRewrite: parsedPayload.data.text ? null : undefined,
        lifecycleState:
          parsedPayload.data.lifecycleState ??
          (parsedPayload.data.text ? 'DRAFT' : undefined) ??
          (parsedPayload.data.status === 'APPROVED' ? 'ACCEPTED' : undefined),
        baselineLabel: parsedPayload.data.baselineLabel,
        changeReason: parsedPayload.data.changeReason ?? (parsedPayload.data.text ? 'Requirement text updated' : undefined),
        version: parsedPayload.data.text ? { increment: 1 } : undefined,
      },
      include: {
        analyses: {
          orderBy: { analysisNumber: 'desc' },
          take: 1,
        },
        revisions: {
          orderBy: { revisionNumber: 'desc' },
          take: 1,
        },
        requirementTestLinks: {
          select: {
            testCaseId: true,
            notes: true,
            createdAt: true,
            testCase: {
              select: {
                id: true,
                title: true,
                status: true,
                verificationCriteria: true,
              },
            },
          },
        },
        requirementRiskLinks: {
          select: {
            riskId: true,
            notes: true,
            createdAt: true,
            risk: {
              select: {
                id: true,
                riskCategory: true,
                riskLevel: true,
                status: true,
              },
            },
          },
        },
        architectureLinks: {
          select: {
            architectureElementId: true,
            notes: true,
            createdAt: true,
            architectureElement: {
              select: {
                id: true,
                key: true,
                name: true,
                kind: true,
                description: true,
                architectureVersion: {
                  select: {
                    id: true,
                    versionNumber: true,
                    architecture: {
                      select: {
                        id: true,
                        status: true,
                        decisionOverview: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        analysisJobs: {
          where: { jobType: 'REQUIREMENT_ANALYSIS' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    await createRequirementRevision({
      requirementId: requirement.id,
      projectId,
      revisionNumber: requirement.version,
      text: requirement.text,
      status: requirement.status,
      lifecycleState: (requirement.lifecycleState as any) ?? 'DRAFT',
      score: requirement.score,
      suggestedRewrite: requirement.suggestedRewrite,
      changeReason: requirement.changeReason,
      snapshotJson: {
        text: requirement.text,
        status: requirement.status,
        riskFlagged: requirement.riskFlagged,
      },
      createdByUserId: requirement.ownerId,
    });

    const queuedJob = parsedPayload.data.text
      ? await requestRequirementReanalysisViaRuntime({
          projectId,
          requirementId: requirement.id,
          userId: scoped.actor.userId,
        })
      : null;
    const job = queuedJob ? { id: queuedJob.jobId } : null;

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: requirement.id,
      entityType: 'requirement',
      entityId: requirement.id,
      eventType: requirement.lifecycleState === 'BASELINED' ? 'REQUIREMENT_BASELINED' : 'REQUIREMENT_UPDATED',
      summary:
        requirement.lifecycleState === 'BASELINED'
          ? 'Requirement baselined'
          : job
            ? 'Requirement updated and queued for analysis'
            : 'Requirement updated',
      detailJson: {
        status: requirement.status,
        lifecycleState: requirement.lifecycleState,
        riskFlagged: requirement.riskFlagged,
        analysisJobId: job?.id ?? null,
        deduped: queuedJob?.deduped ?? false,
      },
      actorUserId: scoped.actor.userId,
    });

    void refreshRequirementSetAnalysis(projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after requirement update', { projectId, error });
    });

    return jsonSuccess({
      ...serializeRequirement(requirement as any),
      analysisJobId: job?.id ?? null,
      queued: queuedJob?.queued ?? false,
      deduped: queuedJob?.deduped ?? false,
    });
  } catch (error) {
    console.error('Failed to update requirement', error);
    return jsonError(
      error instanceof Error ? error.message : 'Failed to update requirement',
      typeof error === 'object' && error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'INTERNAL_SERVER_ERROR',
      typeof error === 'object' && error && 'status' in error && typeof error.status === 'number'
        ? error.status
        : 500,
    );
  }
}
