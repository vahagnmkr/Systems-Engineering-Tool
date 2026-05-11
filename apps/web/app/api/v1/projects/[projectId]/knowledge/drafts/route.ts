import { jsonError, jsonSuccess } from '@/lib/api/response';
import { knowledgeDraftRequestSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { generateKnowledgeDrafts } from '@/lib/server/knowledge';

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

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

  const parsed = knowledgeDraftRequestSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const drafts = await generateKnowledgeDrafts(projectId, parsed.data, scoped.actor.userId);
    return jsonSuccess({ drafts });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to draft knowledge candidates', 'INTERNAL_SERVER_ERROR', 500);
  }
}
