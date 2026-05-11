import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { createProjectEvent } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { loadRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';
import { refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

type RouteContext = {
  params: Promise<{
    projectId: string;
    reqId: string;
  }>;
};

export async function DELETE(request: Request, context: RouteContext) {
  const { projectId, reqId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  const requirement = await prisma.requirement.findFirst({
    where: { id: reqId, projectId },
    select: { id: true },
  });

  if (!requirement) {
    return jsonError('Requirement not found', 'NOT_FOUND', 404);
  }

  try {
    await prisma.$transaction([
      prisma.requirementAnalysis.deleteMany({
        where: {
          projectId,
          requirementId: reqId,
        },
      }),
      prisma.requirement.delete({
        where: { id: reqId },
      }),
    ]);

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: reqId,
      entityType: 'requirement',
      entityId: reqId,
      eventType: 'REQUIREMENT_UPDATED',
      summary: 'Requirement deleted',
      detailJson: { deleted: true },
      actorUserId: scoped.actor.userId,
    });

    void refreshRequirementSetAnalysis(projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after requirement delete', { projectId, error });
    });

    return jsonSuccess({ deleted: true, id: reqId });
  } catch (error) {
    console.error('Failed to delete requirement', error);
    return jsonError('Failed to delete requirement', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function GET(request: Request, context: RouteContext) {
  const { projectId, reqId } = await context.params;

  if (reqId !== 'set-analysis') {
    return jsonError('Method not allowed', 'METHOD_NOT_ALLOWED', 405);
  }

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    return jsonSuccess(await loadRequirementSetAnalysis(projectId));
  } catch (error) {
    console.error('Failed to load requirement set analysis', error);
    return jsonError('Failed to load requirement set analysis', 'INTERNAL_SERVER_ERROR', 500);
  }
}
