import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { updateProjectSchema } from '@/lib/api/projects';
import { createProjectEvent } from '@/lib/server/request-context';
import { toIsoString } from '@/lib/api/serializers';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsedPayload = updateProjectSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const project = await prisma.project.update({
      where: { id: projectId },
      data: {
        name: parsedPayload.data.name,
        goals: parsedPayload.data.goals,
        objectives: parsedPayload.data.objectives,
        industryDomain: parsedPayload.data.industryDomain,
        systemType: parsedPayload.data.systemType,
        applicableStandards: parsedPayload.data.applicableStandards,
      },
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'project',
      entityId: project.id,
      eventType: 'PROJECT_CREATED',
      summary: `Project setup updated: ${project.name}`,
      detailJson: {
        goals: project.goals,
        objectives: project.objectives,
        industryDomain: project.industryDomain,
        systemType: project.systemType,
        applicableStandards: project.applicableStandards,
        source: 'project-setup-edit',
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess({
      id: project.id,
      workspaceId: project.workspaceId,
      name: project.name,
      goals: project.goals,
      objectives: project.objectives,
      industryDomain: project.industryDomain,
      systemType: project.systemType,
      applicableStandards: project.applicableStandards,
      status: project.status,
      ownerId: project.ownerId,
      createdAt: toIsoString(project.createdAt),
      updatedAt: toIsoString(project.updatedAt),
    });
  } catch (error) {
    console.error('Failed to update project setup', error);
    return jsonError('Failed to update project setup', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    await prisma.project.delete({
      where: { id: projectId },
    });

    return jsonSuccess({
      deleted: true,
      projectId,
    });
  } catch (error) {
    console.error('Failed to delete project', error);
    return jsonError('Failed to delete project', 'INTERNAL_SERVER_ERROR', 500);
  }
}
