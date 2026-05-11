import { prisma } from '@se-platform/database';
import { loadLatestRequirementSetAnalysis } from '../agents/requirements/set-intelligence-persistence';
import { buildProjectCompactionSummary } from '../memory/compaction';
import { loadLatestProjectRuntimeState } from '../memory/project-state';
import type { ProjectContext, RequirementProjectContext } from './types';

export async function buildProjectContext(input: { projectId: string }): Promise<ProjectContext | null> {
  const [project, requirements, recentEvents, architectureCount, testCaseCount, riskCount, documentCount, documentChunks, persistedSetAnalysis, runtimeState, compactionSummary] = await Promise.all([
    prisma.project.findUnique({
      where: { id: input.projectId },
      select: {
        id: true,
        name: true,
        status: true,
        goals: true,
        objectives: true,
      },
    }),
    prisma.requirement.findMany({
      where: { projectId: input.projectId },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      select: {
        id: true,
        text: true,
        score: true,
        lifecycleState: true,
        analyses: { select: { id: true }, take: 1 },
        category: {
          select: {
            number: true,
            name: true,
          },
        },
        architectureLinks: { select: { architectureElementId: true } },
        requirementRiskLinks: { select: { riskId: true } },
        requirementTestLinks: { select: { testCaseId: true } },
      },
    }),
    prisma.projectEvent.findMany({
      where: { projectId: input.projectId },
      orderBy: { createdAt: 'desc' },
      take: 12,
      select: {
        eventType: true,
        summary: true,
        createdAt: true,
      },
    }),
    prisma.architecture.count({ where: { projectId: input.projectId } }),
    prisma.testCase.count({ where: { projectId: input.projectId } }),
    prisma.risk.count({ where: { projectId: input.projectId } }),
    prisma.document.count({ where: { projectId: input.projectId } }),
    prisma.documentChunk.findMany({
      where: { projectId: input.projectId },
      orderBy: { document: { createdAt: 'desc' } },
      take: 6,
      select: {
        id: true,
        documentId: true,
        content: true,
      },
    }),
    loadLatestRequirementSetAnalysis(input.projectId),
    loadLatestProjectRuntimeState(input.projectId),
    buildProjectCompactionSummary(input.projectId),
  ]);

  if (!project) {
    return null;
  }

  const signalsByRequirementId = persistedSetAnalysis?.analysis?.signalsByRequirementId ?? {};
  const signalEntries = Object.values(signalsByRequirementId);

  return {
    projectId: input.projectId,
    project,
    requirements: {
      total: requirements.length,
      analyzedCount: requirements.filter((requirement) => requirement.analyses.length > 0).length,
      lowScoreCount: requirements.filter((requirement) => typeof requirement.score === 'number' && requirement.score < 60).length,
      readyForReviewCount: requirements.filter((requirement) => requirement.lifecycleState === 'READY_FOR_REVIEW').length,
      recent: requirements.map((requirement) => ({
        id: requirement.id,
        text: requirement.text,
        score: requirement.score,
        lifecycleState: requirement.lifecycleState,
        category: requirement.category ? `${requirement.category.number}. ${requirement.category.name}` : null,
        traceability: {
          architectureCount: requirement.architectureLinks.length,
          riskCount: requirement.requirementRiskLinks.length,
          testCaseCount: requirement.requirementTestLinks.length,
        },
      })),
    },
    artifacts: {
      architectureCount,
      testCaseCount,
      riskCount,
      documentCount,
      recentDocumentChunks: documentChunks.map((chunk) => ({
        id: chunk.id,
        documentId: chunk.documentId,
        contentPreview: chunk.content.slice(0, 280),
      })),
    },
    recentEvents: recentEvents.map((event) => ({
      eventType: event.eventType,
      summary: event.summary,
      createdAt: event.createdAt.toISOString(),
    })),
    runtimeState: runtimeState?.state
      ? {
          currentObjective: runtimeState.state.currentObjective,
          blockers: runtimeState.state.blockers,
          nextMoves: runtimeState.state.nextMoves,
        }
      : null,
    compactionSummary: compactionSummary
      ? {
          pendingWork: compactionSummary.pendingWork,
          blockers: compactionSummary.blockers,
          keyEntities: compactionSummary.keyEntities,
        }
      : null,
    setAnalysis: persistedSetAnalysis
      ? {
          duplicateSignalCount: signalEntries.filter((signal) => (signal.duplicateCandidateIds?.length ?? 0) > 0).length,
          contradictionSignalCount: signalEntries.filter((signal) => (signal.contradictionCandidateIds?.length ?? 0) > 0).length,
          verificationGapCount: signalEntries.filter((signal) => signal.verificationGap).length,
        }
      : null,
  };
}

export async function buildRequirementProjectContext(input: {
  projectId: string;
  requirementId: string;
}): Promise<RequirementProjectContext | null> {
  const [projectContext, requirement, persistedSetAnalysis] = await Promise.all([
    buildProjectContext({ projectId: input.projectId }),
    prisma.requirement.findUnique({
      where: { id: input.requirementId },
      select: {
        id: true,
        architectureLinks: {
          select: { architectureElementId: true },
        },
        requirementRiskLinks: {
          select: { riskId: true },
        },
        requirementTestLinks: {
          select: { testCaseId: true },
        },
      },
    }),
    loadLatestRequirementSetAnalysis(input.projectId),
  ]);

  if (!projectContext || !requirement) {
    return null;
  }

  return {
    projectId: input.projectId,
    requirementId: input.requirementId,
    project: {
      goals: projectContext.project.goals,
      objectives: projectContext.project.objectives,
    },
    traceability: {
      linkedArchitectureCount: requirement.architectureLinks.length,
      linkedRiskCount: requirement.requirementRiskLinks.length,
      linkedTestCaseCount: requirement.requirementTestLinks.length,
    },
    setSignals: persistedSetAnalysis?.analysis.signalsByRequirementId[input.requirementId] ?? null,
    recentEvents: projectContext.recentEvents,
  };
}
