import { jsonError, jsonSuccess } from '@/lib/api/response';
import { createOrUpdateSempWorkspaceSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { loadSempWorkspace, updateSempWorkspace } from '@/lib/server/semp';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

type SempRouteDependencies = {
  getProjectScopeForCurrentActor: typeof getProjectScopeForCurrentActor;
  loadSempWorkspace: typeof loadSempWorkspace;
  updateSempWorkspace: typeof updateSempWorkspace;
};

export function createSempRouteHandlers(deps: SempRouteDependencies = {
  getProjectScopeForCurrentActor,
  loadSempWorkspace,
  updateSempWorkspace,
}) {
  return {
    async GET(request: Request, context: RouteContext) {
      const { projectId } = await context.params;
      const scoped = await deps.getProjectScopeForCurrentActor(projectId, request);

      if (!scoped) {
        return jsonError('Project not found', 'NOT_FOUND', 404);
      }

      try {
        const workspace = await deps.loadSempWorkspace(projectId);
        return jsonSuccess(workspace);
      } catch (error) {
        console.error('Failed to load SEMP workspace', error);
        return jsonError('Failed to load SEMP workspace', 'INTERNAL_SERVER_ERROR', 500);
      }
    },

    async POST(request: Request, context: RouteContext) {
      const { projectId } = await context.params;
      const scoped = await deps.getProjectScopeForCurrentActor(projectId, request);

      if (!scoped) {
        return jsonError('Project not found', 'NOT_FOUND', 404);
      }

      let payload: unknown;
      try {
        payload = await request.json();
      } catch {
        return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
      }

      const parsed = createOrUpdateSempWorkspaceSchema.safeParse(payload);
      if (!parsed.success) {
        return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
      }

      try {
        const workspace = await deps.updateSempWorkspace(projectId, parsed.data);
        return jsonSuccess(workspace, { status: 201 });
      } catch (error) {
        console.error('Failed to update SEMP workspace', error);
        return jsonError('Failed to update SEMP workspace', 'INTERNAL_SERVER_ERROR', 500);
      }
    },
  };
}

export const { GET, POST } = createSempRouteHandlers();
