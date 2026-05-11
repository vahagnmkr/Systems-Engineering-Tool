import { jsonError, jsonSuccess } from '@/lib/api/response';
import { createArchitectureWorkspaceSchema } from '@/lib/api/modules';
import { createProjectEvent } from '@/lib/server/request-context';
import { createArchitectureWorkspace, listArchitectureWorkspaces, loadArchitectureGraph } from '@/lib/server/architecture-workspace';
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

  try {
    const workspaces = await listArchitectureWorkspaces(projectId);
    return jsonSuccess(workspaces);
  } catch (error) {
    console.error('Failed to load architecture workspaces', error);
    return jsonError('Failed to load architecture workspaces', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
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

  const parsedPayload = createArchitectureWorkspaceSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const created = await createArchitectureWorkspace({
      projectId,
      userId: scoped.actor.userId,
      title: parsedPayload.data.title,
      diagramType: parsedPayload.data.diagramType ?? 'system',
      diagramMermaid: parsedPayload.data.diagramMermaid,
      starterTemplate: parsedPayload.data.starterTemplate,
      decisionOverview: parsedPayload.data.decisionOverview,
      status: parsedPayload.data.status ?? 'DRAFT',
    });

    const payload = await loadArchitectureGraph(projectId, created.version.id, created.architecture.id);

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'architecture',
      entityId: created.architecture.id,
      eventType: 'ARCHITECTURE_UPDATED',
      summary: `Architecture workspace created: ${created.architecture.title}`,
      detailJson: {
        architectureId: created.architecture.id,
        title: created.architecture.title,
        diagramType: created.architecture.diagramType,
        architectureVersionId: created.version.id,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess(payload ?? { id: created.architecture.id }, { status: 201 });
  } catch (error) {
    console.error('Failed to create architecture workspace', error);
    return jsonError('Failed to create architecture workspace', 'INTERNAL_SERVER_ERROR', 500);
  }
}
