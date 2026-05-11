import { prisma } from '@se-platform/database';
import { jsonError, jsonPaginatedSuccess } from '@/lib/api/response';
import {
  serializeAnalysisJob,
  summarizeSerializedJobs,
} from '@/lib/server/analysis-job-serialization';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { loadRuntimeHealthState } from '@/lib/server/runtime-health';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? '25'), 1), 100);

  try {
    const [jobs, runtimeHealth] = await Promise.all([
      prisma.analysisJob.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      loadRuntimeHealthState(),
    ]);

    const serializedJobs = jobs.map(serializeAnalysisJob);
    const summary = summarizeSerializedJobs(serializedJobs);

    return jsonPaginatedSuccess(
      serializedJobs,
      {
        total: jobs.length,
        page: 1,
        limit,
        activeCount: summary.activeCount,
        failedCount: summary.failedCount,
        succeededCount: summary.succeededCount,
        runtimeHealth,
      },
    );
  } catch (error) {
    console.error('Failed to load analysis jobs', error);
    return jsonError('Failed to load analysis jobs', 'INTERNAL_SERVER_ERROR', 500);
  }
}
