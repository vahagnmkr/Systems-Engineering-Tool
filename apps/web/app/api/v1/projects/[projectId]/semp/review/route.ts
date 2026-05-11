import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { runSempReview } from '@/lib/server/semp-review';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

type ReviewRouteDependencies = {
  getProjectScopeForCurrentActor: typeof getProjectScopeForCurrentActor;
  runSempReview: typeof runSempReview;
};

export function createReviewRouteHandlers(deps: ReviewRouteDependencies = {
  getProjectScopeForCurrentActor,
  runSempReview,
}) {
  return {
    async POST(request: Request, context: RouteContext) {
      const { projectId } = await context.params;
      const scoped = await deps.getProjectScopeForCurrentActor(projectId, request);

      if (!scoped) {
        return jsonError('Project not found', 'NOT_FOUND', 404);
      }

      try {
        const workspace = await deps.runSempReview(projectId);
        return jsonSuccess(workspace);
      } catch (error) {
        console.error('Failed to run SEMP review', error);
        return jsonError('Failed to run SEMP review', 'INTERNAL_SERVER_ERROR', 500);
      }
    },
  };
}

export const { POST } = createReviewRouteHandlers();
