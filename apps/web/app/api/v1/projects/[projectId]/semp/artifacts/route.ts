import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { ensureSempWorkspace } from '@/lib/server/semp';
import { loadSempArtifacts } from '@/lib/server/semp-artifacts';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

type ArtifactsRouteDependencies = {
  getProjectScopeForCurrentActor: typeof getProjectScopeForCurrentActor;
  ensureSempWorkspace: typeof ensureSempWorkspace;
  loadSempArtifacts: typeof loadSempArtifacts;
};

export function createArtifactsRouteHandlers(deps: ArtifactsRouteDependencies = {
  getProjectScopeForCurrentActor,
  ensureSempWorkspace,
  loadSempArtifacts,
}) {
  return {
    async GET(request: Request, context: RouteContext) {
      const { projectId } = await context.params;
      const scoped = await deps.getProjectScopeForCurrentActor(projectId, request);

      if (!scoped) {
        return jsonError('Project not found', 'NOT_FOUND', 404);
      }

      try {
        await deps.ensureSempWorkspace(projectId);
        const artifacts = await deps.loadSempArtifacts(projectId);
        return jsonSuccess(artifacts);
      } catch (error) {
        console.error('Failed to load SEMP artifacts', error);
        return jsonError('Failed to load SEMP artifacts', 'INTERNAL_SERVER_ERROR', 500);
      }
    },
  };
}

export const { GET } = createArtifactsRouteHandlers();
