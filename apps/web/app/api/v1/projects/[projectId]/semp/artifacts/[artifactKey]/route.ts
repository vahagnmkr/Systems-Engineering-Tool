import { jsonError, jsonSuccess } from '@/lib/api/response';
import { updateSempArtifactSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { ensureSempWorkspace } from '@/lib/server/semp';
import { loadSempArtifact, regenerateSempArtifact, updateSempArtifact } from '@/lib/server/semp-artifacts';

type RouteContext = {
  params: Promise<{
    projectId: string;
    artifactKey: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId, artifactKey } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    await ensureSempWorkspace(projectId);
    const artifact = await loadSempArtifact(projectId, artifactKey);
    if (!artifact) {
      return jsonError('SEMP artifact not found', 'NOT_FOUND', 404);
    }

    return jsonSuccess(artifact);
  } catch (error) {
    console.error('Failed to load SEMP artifact', error);
    return jsonError('Failed to load SEMP artifact', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId, artifactKey } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    await ensureSempWorkspace(projectId);
    const artifact = await regenerateSempArtifact(projectId, artifactKey);
    return jsonSuccess(artifact);
  } catch (error) {
    console.error('Failed to regenerate SEMP artifact', error);
    return jsonError('Failed to regenerate SEMP artifact', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId, artifactKey } = await context.params;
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

  const parsed = updateSempArtifactSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    await ensureSempWorkspace(projectId);
    const artifact = await updateSempArtifact(projectId, artifactKey, parsed.data);
    return jsonSuccess(artifact);
  } catch (error) {
    console.error('Failed to update SEMP artifact', error);
    return jsonError('Failed to update SEMP artifact', 'INTERNAL_SERVER_ERROR', 500);
  }
}
