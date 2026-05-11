import { prisma } from '@se-platform/database';

export type ProjectCompactionSummary = {
  stateType: 'project-compaction-summary';
  schemaVersion: 1;
  projectId: string;
  generatedAt: string;
  metrics: {
    recentEventCount: number;
    queuedJobCount: number;
    runningJobCount: number;
    failedJobCount: number;
  };
  pendingWork: string[];
  keyEntities: string[];
  blockers: string[];
};

const PROJECT_COMPACTION_SUMMARY_TYPE = 'project-compaction-summary';

function parseProjectCompactionSummary(value: unknown): ProjectCompactionSummary | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (candidate.stateType !== PROJECT_COMPACTION_SUMMARY_TYPE || candidate.schemaVersion !== 1) {
    return null;
  }

  return candidate as ProjectCompactionSummary;
}

export async function buildProjectCompactionSummary(projectId: string): Promise<ProjectCompactionSummary> {
  const [events, queuedJobCount, runningJobCount, failedJobCount] = await Promise.all([
    prisma.projectEvent.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        eventType: true,
        summary: true,
        requirementId: true,
      },
    }),
    prisma.analysisJob.count({ where: { projectId, status: 'QUEUED' } }),
    prisma.analysisJob.count({ where: { projectId, status: 'RUNNING' } }),
    prisma.analysisJob.count({ where: { projectId, status: 'FAILED' } }),
  ]);

  const pendingWork = [
    ...(queuedJobCount > 0 ? [`${queuedJobCount} analysis job(s) queued`] : []),
    ...(runningJobCount > 0 ? [`${runningJobCount} analysis job(s) running`] : []),
  ];

  const blockers = [
    ...(failedJobCount > 0 ? [`${failedJobCount} failed analysis job(s) need review`] : []),
  ];

  const keyEntities = events
    .map((event) => (event.requirementId ? `${event.eventType}:${event.requirementId}` : `${event.eventType}:${event.summary}`))
    .slice(0, 10);

  return {
    stateType: PROJECT_COMPACTION_SUMMARY_TYPE,
    schemaVersion: 1,
    projectId,
    generatedAt: new Date().toISOString(),
    metrics: {
      recentEventCount: events.length,
      queuedJobCount,
      runningJobCount,
      failedJobCount,
    },
    pendingWork,
    keyEntities,
    blockers,
  };
}

export async function saveProjectCompactionSummary(summary: ProjectCompactionSummary) {
  const states = await prisma.projectState.findMany({
    where: { projectId: summary.projectId },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      version: true,
      stateJson: true,
    },
  });

  const existing = states.find((state) => parseProjectCompactionSummary(state.stateJson));
  if (existing) {
    return prisma.projectState.update({
      where: { id: existing.id },
      data: {
        version: existing.version + 1,
        stateJson: summary,
      },
    });
  }

  return prisma.projectState.create({
    data: {
      projectId: summary.projectId,
      stateJson: summary,
    },
  });
}
