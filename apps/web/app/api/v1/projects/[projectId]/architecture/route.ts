import { jsonError, jsonSuccess } from '@/lib/api/response';
import { updateArchitectureSchema } from '@/lib/api/modules';
import { createProjectEvent } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { ensureArchitectureWorkspace, loadArchitectureGraph, persistArchitectureVersion } from '@/lib/server/architecture-workspace';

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
    const url = new URL(request.url);
    const architectureId = url.searchParams.get('architectureId');
    const payload = await loadArchitectureGraph(projectId, null, architectureId);
    if (!payload) {
      return jsonError('Architecture not found', 'NOT_FOUND', 404);
    }

    return jsonSuccess({
      ...payload.architecture,
      currentVersion: payload.version,
      graphSummary: {
        elementCount: payload.graph.elements.length,
        relationshipCount: payload.graph.relationships.length,
      },
    });
  } catch (error) {
    console.error('Failed to load architecture', error);
    return jsonError('Failed to load architecture', 'INTERNAL_SERVER_ERROR', 500);
  }
}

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

  const parsedPayload = updateArchitectureSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const url = new URL(request.url);
    const architectureId = url.searchParams.get('architectureId');
    const existing = await ensureArchitectureWorkspace(projectId, scoped.actor.userId, architectureId);
    const versioned = await persistArchitectureVersion({
      projectId,
      architectureId: architectureId ?? existing.id,
      userId: scoped.actor.userId,
      title: parsedPayload.data.title ?? existing.title,
      diagramType: parsedPayload.data.diagramType ?? existing.diagramType,
      diagramMermaid: parsedPayload.data.diagramMermaid ?? existing.diagramMermaid,
      decisionOverview:
        parsedPayload.data.decisionOverview ?? existing.decisionOverview ?? 'Pending architecture authoring',
      status: parsedPayload.data.status ?? existing.status,
      changeSummary: parsedPayload.data.changeSummary ?? 'Architecture workspace updated',
    });

    const payload = await loadArchitectureGraph(projectId, versioned.version.id, versioned.architecture.id);
    if (!payload) {
      return jsonError('Failed to load updated architecture', 'INTERNAL_SERVER_ERROR', 500);
    }

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'architecture',
      entityId: versioned.architecture.id,
      eventType: 'ARCHITECTURE_UPDATED',
      summary: 'Architecture record updated',
      detailJson: {
        status: versioned.architecture.status,
        version: versioned.architecture.version,
        architectureVersionId: versioned.version.id,
        versionNumber: versioned.version.versionNumber,
        changeSummary: parsedPayload.data.changeSummary ?? null,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess({
      ...payload.architecture,
      currentVersion: payload.version,
      graphSummary: {
        elementCount: payload.graph.elements.length,
        relationshipCount: payload.graph.relationships.length,
      },
    });
  } catch (error) {
    console.error('Failed to update architecture', error);
    return jsonError('Failed to update architecture', 'INTERNAL_SERVER_ERROR', 500);
  }
}
