import { prisma } from '@se-platform/database';
import { z } from 'zod';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { createProjectEvent } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

const bulkDeleteSchema = z.object({
  requirementIds: z.array(z.string().uuid()).optional(),
  deleteAll: z.boolean().optional(),
}).refine((value) => value.deleteAll === true || (value.requirementIds?.length ?? 0) > 0, {
  message: 'Provide requirementIds or set deleteAll=true',
});

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function DELETE(request: Request, context: RouteContext) {
  const { projectId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  let payload: unknown = {};
  try {
    if (request.headers.get('content-length') !== '0') {
      payload = await request.json();
    }
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsed = bulkDeleteSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const where = parsed.data.deleteAll
      ? { projectId }
      : {
          projectId,
          id: { in: parsed.data.requirementIds ?? [] },
        };

    const requirements = await prisma.requirement.findMany({
      where,
      select: { id: true },
    });

    if (requirements.length === 0) {
      return jsonSuccess({ deletedCount: 0, deletedIds: [] });
    }

    const deletedIds = requirements.map((requirement) => requirement.id);

    await prisma.requirement.deleteMany({
      where: {
        projectId,
        id: { in: deletedIds },
      },
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'requirement',
      entityId: projectId,
      eventType: 'REQUIREMENT_UPDATED',
      summary: parsed.data.deleteAll ? 'All requirements deleted' : 'Requirements deleted in bulk',
      detailJson: {
        deletedIds,
        deleteAll: parsed.data.deleteAll === true,
      },
      actorUserId: scoped.actor.userId,
    });

    void refreshRequirementSetAnalysis(projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after bulk delete', { projectId, error });
    });

    return jsonSuccess({
      deletedCount: deletedIds.length,
      deletedIds,
    });
  } catch (error) {
    console.error('Failed to delete requirements in bulk', error);
    return jsonError('Failed to delete requirements in bulk', 'INTERNAL_SERVER_ERROR', 500);
  }
}
