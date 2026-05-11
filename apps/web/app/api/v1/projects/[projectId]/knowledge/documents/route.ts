import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { createKnowledgeDocumentFromUpload } from '@/lib/server/knowledge';

type RouteContext = {
  params: Promise<{ projectId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return jsonError('A file upload is required', 'VALIDATION_ERROR', 400);
    }

    const document = await createKnowledgeDocumentFromUpload(projectId, file);
    return jsonSuccess(document, { status: 201 });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : 'Failed to upload document', 'INTERNAL_SERVER_ERROR', 500);
  }
}
