import { jsonError, jsonSuccess } from '@/lib/api/response';
import { updateArchitectureSchema } from '@/lib/api/modules';
import { createProjectEvent } from '@/lib/server/request-context';
import { deleteArchitectureWorkspace, updateArchitectureWorkspace } from '@/lib/server/architecture-workspace';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';

type RouteContext = {
  params: Promise<{
    projectId: string;
    architectureId: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId, architectureId } = await context.params;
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

  const parsedPayload = updateArchitectureSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const architecture = await updateArchitectureWorkspace({
      projectId,
      architectureId,
      title: parsedPayload.data.title,
      diagramType: parsedPayload.data.diagramType,
      decisionOverview: parsedPayload.data.decisionOverview,
      status: parsedPayload.data.status,
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'architecture',
      entityId: architecture.id,
      eventType: 'ARCHITECTURE_UPDATED',
      summary: `Architecture workspace updated: ${architecture.title}`,
      detailJson: {
        architectureId: architecture.id,
        title: architecture.title,
        diagramType: architecture.diagramType,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess({
      id: architecture.id,
      projectId: architecture.projectId,
      title: architecture.title,
      diagramType: architecture.diagramType,
      decisionOverview: architecture.decisionOverview,
      status: architecture.status,
      version: architecture.version,
      currentVersionId: architecture.currentVersionId,
      createdAt: architecture.createdAt.toISOString(),
      updatedAt: architecture.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Failed to update architecture workspace', error);
    return jsonError('Failed to update architecture workspace', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const { projectId, architectureId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    await deleteArchitectureWorkspace({ projectId, architectureId });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'architecture',
      entityId: architectureId,
      eventType: 'ARCHITECTURE_UPDATED',
      summary: 'Architecture workspace deleted',
      detailJson: {
        architectureId,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess({ id: architectureId, deleted: true });
  } catch (error) {
    console.error('Failed to delete architecture workspace', error);
    return jsonError('Failed to delete architecture workspace', 'INTERNAL_SERVER_ERROR', 500);
  }
}
