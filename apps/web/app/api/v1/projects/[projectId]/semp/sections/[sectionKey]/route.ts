import { jsonError, jsonSuccess } from '@/lib/api/response';
import { generateSempSectionDraftSchema, updateSempSectionSchema } from '@/lib/api/modules';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { generateSempSectionDraft } from '@/lib/server/semp-drafting';
import { loadSempSection, updateSempSection } from '@/lib/server/semp';

type RouteContext = {
  params: Promise<{
    projectId: string;
    sectionKey: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId, sectionKey } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const section = await loadSempSection(projectId, sectionKey);
    if (!section) {
      return jsonError('SEMP section not found', 'NOT_FOUND', 404);
    }

    return jsonSuccess(section);
  } catch (error) {
    console.error('Failed to load SEMP section', error);
    return jsonError('Failed to load SEMP section', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId, sectionKey } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  let payload: unknown = {};
  try {
    const rawBody = await request.text();
    payload = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsed = generateSempSectionDraftSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const section = await generateSempSectionDraft(projectId, sectionKey, parsed.data.mode);
    return jsonSuccess(section);
  } catch (error) {
    console.error('Failed to generate SEMP draft', error);
    return jsonError('Failed to generate SEMP draft', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const { projectId, sectionKey } = await context.params;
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

  const parsed = updateSempSectionSchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const section = await updateSempSection(projectId, sectionKey, parsed.data);
    return jsonSuccess(section);
  } catch (error) {
    console.error('Failed to update SEMP section', error);
    return jsonError('Failed to update SEMP section', 'INTERNAL_SERVER_ERROR', 500);
  }
}
