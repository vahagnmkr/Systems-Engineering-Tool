import { prisma } from '@se-platform/database';
import { jsonError, jsonPaginatedSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';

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
    const events = await prisma.projectEvent.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return jsonPaginatedSuccess(
      events.map((event) => ({
        id: event.id,
        projectId: event.projectId,
        requirementId: event.requirementId,
        entityType: event.entityType,
        entityId: event.entityId,
        eventType: event.eventType,
        summary: event.summary,
        detailJson: event.detailJson,
        actorUserId: event.actorUserId,
        createdAt: toIsoString(event.createdAt),
      })),
      {
        total: events.length,
        page: 1,
        limit,
      },
    );
  } catch (error) {
    console.error('Failed to load project events', error);
    return jsonError('Failed to load project events', 'INTERNAL_SERVER_ERROR', 500);
  }
}
