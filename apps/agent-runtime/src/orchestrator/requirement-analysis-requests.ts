import { prisma } from '@se-platform/database';
import { getProviderExecutionOrderForUser } from '../providers';

function buildVersionMarker(requirementVersion: number) {
  return { requirementVersion };
}

async function findActiveRequirementAnalysisJob(projectId: string, requirementId: string, requirementVersion: number) {
  return prisma.analysisJob.findFirst({
    where: {
      projectId,
      requirementId,
      jobType: 'REQUIREMENT_ANALYSIS',
      resultJson: {
        equals: buildVersionMarker(requirementVersion),
      },
      status: {
        in: ['QUEUED', 'RUNNING'],
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function requestRequirementReanalysis(input: {
  projectId: string;
  requirementId: string;
  requestedByUserId: string;
}) {
  const requirement = await prisma.requirement.findFirst({
    where: {
      id: input.requirementId,
      projectId: input.projectId,
    },
    select: {
      id: true,
      projectId: true,
      version: true,
      project: {
        select: {
          workspaceId: true,
        },
      },
    },
  });

  if (!requirement) {
    throw new Error('Requirement not found');
  }

  const providerOrder = await getProviderExecutionOrderForUser(input.requestedByUserId);
  if (providerOrder.length === 0) {
    throw new Error('No connected AI providers found. Connect OpenAI or Gemini in settings first.');
  }

  const existing = await findActiveRequirementAnalysisJob(
    requirement.projectId,
    requirement.id,
    requirement.version,
  );

  if (existing) {
    return {
      jobId: existing.id,
      requirementId: requirement.id,
      requirementVersion: requirement.version,
      queued: false,
      deduped: true,
      status: existing.status,
    };
  }

  const job = await prisma.analysisJob.create({
    data: {
      workspaceId: requirement.project.workspaceId,
      projectId: requirement.projectId,
      requirementId: requirement.id,
      jobType: 'REQUIREMENT_ANALYSIS',
      status: 'QUEUED',
      resultJson: buildVersionMarker(requirement.version),
      requestedByUserId: input.requestedByUserId,
    },
  });

  return {
    jobId: job.id,
    requirementId: requirement.id,
    requirementVersion: requirement.version,
    queued: true,
    deduped: false,
    status: job.status,
  };
}

export async function requestRequirementReanalysisBatch(input: {
  projectId: string;
  requirementIds: string[];
  requestedByUserId: string;
}) {
  const requirementIds = Array.from(new Set(input.requirementIds.filter(Boolean)));
  if (requirementIds.length === 0) {
    return {
      queuedCount: 0,
      dedupedCount: 0,
      jobs: [] as Array<{ jobId: string; requirementId: string; requirementVersion: number; queued: boolean; deduped: boolean; status: string }>,
    };
  }

  const requirements = await prisma.requirement.findMany({
    where: {
      projectId: input.projectId,
      id: { in: requirementIds },
    },
    select: {
      id: true,
      projectId: true,
      version: true,
      project: {
        select: {
          workspaceId: true,
        },
      },
    },
  });

  if (requirements.length !== requirementIds.length) {
    throw new Error('One or more requirements were not found');
  }

  const providerOrder = await getProviderExecutionOrderForUser(input.requestedByUserId);
  if (providerOrder.length === 0) {
    throw new Error('No connected AI providers found. Connect OpenAI or Gemini in settings first.');
  }

  const jobs: Array<{ jobId: string; requirementId: string; requirementVersion: number; queued: boolean; deduped: boolean; status: string }> = [];

  for (const requirement of requirements) {
    const existing = await findActiveRequirementAnalysisJob(requirement.projectId, requirement.id, requirement.version);
    if (existing) {
      jobs.push({
        jobId: existing.id,
        requirementId: requirement.id,
        requirementVersion: requirement.version,
        queued: false,
        deduped: true,
        status: existing.status,
      });
      continue;
    }

    const job = await prisma.analysisJob.create({
      data: {
        workspaceId: requirement.project.workspaceId,
        projectId: requirement.projectId,
        requirementId: requirement.id,
        jobType: 'REQUIREMENT_ANALYSIS',
        status: 'QUEUED',
        resultJson: buildVersionMarker(requirement.version),
        requestedByUserId: input.requestedByUserId,
      },
    });

    jobs.push({
      jobId: job.id,
      requirementId: requirement.id,
      requirementVersion: requirement.version,
      queued: true,
      deduped: false,
      status: job.status,
    });
  }

  return {
    queuedCount: jobs.filter((job) => job.queued).length,
    dedupedCount: jobs.filter((job) => job.deduped).length,
    jobs,
  };
}
