import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { loadSempWorkspace } from '@/lib/server/semp';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

type SectionsRouteDependencies = {
  getProjectScopeForCurrentActor: typeof getProjectScopeForCurrentActor;
  loadSempWorkspace: typeof loadSempWorkspace;
};

export function createSectionsRouteHandlers(deps: SectionsRouteDependencies = {
  getProjectScopeForCurrentActor,
  loadSempWorkspace,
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
        return jsonSuccess(workspace.sections);
      } catch (error) {
        console.error('Failed to load SEMP sections', error);
        return jsonError('Failed to load SEMP sections', 'INTERNAL_SERVER_ERROR', 500);
      }
    },
  };
}

export const { GET } = createSectionsRouteHandlers();
