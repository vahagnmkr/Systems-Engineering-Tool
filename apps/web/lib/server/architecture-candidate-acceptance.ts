import { prisma } from '@se-platform/database';
import { createProjectEvent } from '@/lib/server/request-context';
import { assignNextRequirementSequence, getOrCreateDefaultRequirementCategory } from '@/lib/server/requirement-categories';
import { requestRequirementReanalysisViaRuntime } from '@/lib/server/requirement-analysis-runtime';
import { refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

type AcceptanceActorContext = {
  userId: string;
  workspaceId?: string | null;
};

export async function acceptArchitectureRequirementCandidate(input: {
  projectId: string;
  candidateId: string;
  actor: AcceptanceActorContext;
  text?: string;
  categoryId?: string;
  runAnalysis?: boolean;
}) {
  const candidate = await prisma.architectureRequirementCandidate.findFirst({
    where: {
      id: input.candidateId,
      projectId: input.projectId,
    },
    include: {
      architectureVersion: {
        select: {
          id: true,
          versionNumber: true,
        },
      },
    },
  });

  if (!candidate) {
    throw new Error('Architecture requirement candidate not found');
  }

  if (candidate.requirementId) {
    return {
      skipped: true as const,
      reason: 'already_accepted' as const,
      candidateId: candidate.id,
      requirementId: candidate.requirementId,
      linkedArchitectureElementKeys: [],
      analysisJobId: null,
      requirementText: null,
    };
  }

  const shouldRunAnalysis = input.runAnalysis ?? true;

  const selectedCategory = input.categoryId
    ? await prisma.requirementCategory.findFirst({
        where: {
          id: input.categoryId,
          projectId: input.projectId,
        },
      })
    : await getOrCreateDefaultRequirementCategory(input.projectId);

  if (!selectedCategory) {
    throw new Error('Requirement category not found');
  }

  const requirementText = input.text?.trim() || candidate.description?.trim() || candidate.name.trim();
  const sequenceNumber = await assignNextRequirementSequence(input.projectId, selectedCategory.id);
  const tracedElementKeys = Array.isArray((candidate.metadataJson as Record<string, unknown> | null)?.tracedElementKeys)
    ? (((candidate.metadataJson as Record<string, unknown> | null)?.tracedElementKeys as unknown[]) ?? []).filter(
        (value): value is string => typeof value === 'string' && value.trim().length > 0,
      )
    : [];

  const result = await prisma.$transaction(async (tx) => {
    const requirement = await tx.requirement.create({
      data: {
        projectId: input.projectId,
        categoryId: selectedCategory.id,
        sequenceNumber,
        text: requirementText,
        ownerId: input.actor.userId,
        lifecycleState: 'DRAFT',
      },
    });

    await tx.requirementRevision.create({
      data: {
        requirementId: requirement.id,
        projectId: input.projectId,
        revisionNumber: 1,
        text: requirement.text,
        status: requirement.status,
        lifecycleState: 'DRAFT',
        score: requirement.score,
        suggestedRewrite: requirement.suggestedRewrite,
        changeReason: 'Accepted from architecture requirement candidate',
        snapshotJson: {
          text: requirement.text,
          candidateId: candidate.id,
          architectureVersionId: candidate.architectureVersionId,
        },
        createdByUserId: input.actor.userId,
      },
    });

    if (tracedElementKeys.length > 0 && candidate.architectureVersionId) {
      const elements = await tx.architectureElement.findMany({
        where: {
          projectId: input.projectId,
          architectureVersionId: candidate.architectureVersionId,
          key: { in: tracedElementKeys },
        },
        select: { id: true },
      });

      if (elements.length > 0) {
        await tx.requirementArchitectureLink.createMany({
          data: elements.map((element) => ({
            requirementId: requirement.id,
            architectureElementId: element.id,
            notes: 'Linked from accepted architecture requirement candidate',
          })),
          skipDuplicates: true,
        });
      }
    }

    await tx.architectureRequirementCandidate.update({
      where: { id: candidate.id },
      data: {
        requirementId: requirement.id,
        metadataJson: {
          ...((candidate.metadataJson as Record<string, unknown> | null) ?? {}),
          acceptedAt: new Date().toISOString(),
          acceptedByUserId: input.actor.userId,
        },
      },
    });

    return {
      requirement,
    };
  });

  const queuedJob = shouldRunAnalysis
    ? await requestRequirementReanalysisViaRuntime({
        projectId: input.projectId,
        requirementId: result.requirement.id,
        userId: input.actor.userId,
      })
    : null;

  await createProjectEvent({
    workspaceId: input.actor.workspaceId,
    projectId: input.projectId,
    requirementId: result.requirement.id,
    entityType: 'requirement',
    entityId: result.requirement.id,
    eventType: 'REQUIREMENT_CREATED',
    summary: shouldRunAnalysis
      ? 'Requirement accepted from architecture candidate and queued for analysis'
      : 'Requirement accepted from architecture candidate',
    detailJson: {
      candidateId: candidate.id,
      categoryId: selectedCategory.id,
      sequenceNumber,
      architectureVersionId: candidate.architectureVersionId,
      tracedElementKeys,
      analysisJobId: queuedJob?.jobId ?? null,
      deduped: queuedJob?.deduped ?? false,
    },
    actorUserId: input.actor.userId,
  });

  if (tracedElementKeys.length > 0) {
    await createProjectEvent({
      workspaceId: input.actor.workspaceId,
      projectId: input.projectId,
      requirementId: result.requirement.id,
      entityType: 'requirement-traceability',
      entityId: result.requirement.id,
      eventType: 'REQUIREMENT_TRACE_LINKED',
      summary: 'Requirement linked to architecture elements from accepted candidate',
      detailJson: {
        candidateId: candidate.id,
        tracedElementKeys,
      },
      actorUserId: input.actor.userId,
    });
  }

  void refreshRequirementSetAnalysis(input.projectId).catch((error) => {
    console.error('Failed to refresh requirement set analysis after architecture candidate acceptance', {
      projectId: input.projectId,
      error,
    });
  });

  return {
    skipped: false as const,
    candidateId: candidate.id,
    requirementId: result.requirement.id,
    requirementText: result.requirement.text,
    analysisJobId: queuedJob?.jobId ?? null,
    linkedArchitectureElementKeys: tracedElementKeys,
  };
}
