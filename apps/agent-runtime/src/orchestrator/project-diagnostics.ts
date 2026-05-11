import { prisma } from '@se-platform/database';
import { buildProjectDiagnostics } from '../diagnostics/project-diagnostics';
import { buildProjectContext } from '../context/project-context';
import { loadLatestProjectRuntimeState } from '../memory/project-state';
import { buildProjectCompactionSummary } from '../memory/compaction';

export async function loadProjectDiagnosticsPayload(projectId: string) {
  const [projectContext, diagnostics, runtimeState, compactionSummary, latestJobs] = await Promise.all([
    buildProjectContext({ projectId }),
    buildProjectDiagnostics(projectId),
    loadLatestProjectRuntimeState(projectId),
    buildProjectCompactionSummary(projectId),
    prisma.analysisJob.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        status: true,
        provider: true,
        model: true,
        errorMessage: true,
        createdAt: true,
      },
    }),
  ]);

  return {
    projectContext,
    diagnostics,
    runtimeState: runtimeState?.state ?? null,
    compactionSummary,
    recentJobs: latestJobs.map((job) => ({
      id: job.id,
      status: job.status,
      provider: job.provider,
      model: job.model,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt.toISOString(),
    })),
  };
}

export async function loadProjectContextPayload(projectId: string) {
  return buildProjectContext({ projectId });
}
