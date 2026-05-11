import { jsonError, jsonSuccess } from '@/lib/api/response';
import { updateArchitectureSchema } from '@/lib/api/modules';
import { createProjectEvent } from '@/lib/server/request-context';
import { ensureArchitectureWorkspace, listArchitectureVersions, loadArchitectureGraph, persistArchitectureVersion } from '@/lib/server/architecture-workspace';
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
    const url = new URL(request.url);
    const architectureId = url.searchParams.get('architectureId');
    const versions = await listArchitectureVersions(projectId, architectureId);
    return jsonSuccess(versions);
  } catch (error) {
    console.error('Failed to load architecture versions', error);
    return jsonError('Failed to load architecture versions', 'INTERNAL_SERVER_ERROR', 500);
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

  const parsedPayload = updateArchitectureSchema.safeParse(payload);
  if (!parsedPayload.success || typeof parsedPayload.data.diagramMermaid !== 'string') {
    return jsonError('diagramMermaid is required to create an architecture version', 'VALIDATION_ERROR', 400);
  }

  try {
    const url = new URL(request.url);
    const architectureId = url.searchParams.get('architectureId');
    const architecture = await ensureArchitectureWorkspace(projectId, scoped.actor.userId, architectureId);
    const versioned = await persistArchitectureVersion({
      projectId,
      architectureId: architecture.id,
      userId: scoped.actor.userId,
      title: parsedPayload.data.title ?? architecture.title,
      diagramType: parsedPayload.data.diagramType ?? architecture.diagramType,
      diagramMermaid: parsedPayload.data.diagramMermaid,
      decisionOverview: parsedPayload.data.decisionOverview ?? architecture.decisionOverview ?? 'Pending architecture authoring',
      status: parsedPayload.data.status ?? architecture.status,
      changeSummary: parsedPayload.data.changeSummary ?? 'Architecture version created',
    });
    const graphPayload = await loadArchitectureGraph(projectId, versioned.version.id, versioned.architecture.id);

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'architecture-version',
      entityId: versioned.version.id,
      eventType: 'ARCHITECTURE_UPDATED',
      summary: 'Architecture version created',
      detailJson: {
        architectureId: versioned.architecture.id,
        architectureVersionId: versioned.version.id,
        versionNumber: versioned.version.versionNumber,
        changeSummary: parsedPayload.data.changeSummary ?? null,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess(graphPayload ?? { versionId: versioned.version.id }, { status: 201 });
  } catch (error) {
    console.error('Failed to create architecture version', error);
    return jsonError('Failed to create architecture version', 'INTERNAL_SERVER_ERROR', 500);
  }
}
