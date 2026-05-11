import { jsonError, jsonSuccess } from '@/lib/api/response';
import { updateSempInputProfileSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { updateSempInputProfile } from '@/lib/server/semp';

type RouteContext = {
  params: Promise<{
    projectId: string;
    slug: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId, slug } = await context.params;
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

  const parsed = updateSempInputProfileSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const workspace = await updateSempInputProfile(projectId, slug, parsed.data);
    return jsonSuccess(workspace);
  } catch (error) {
    console.error('Failed to update SEMP input profile', error);
    return jsonError('Failed to update SEMP input profile', 'INTERNAL_SERVER_ERROR', 500);
  }
}
