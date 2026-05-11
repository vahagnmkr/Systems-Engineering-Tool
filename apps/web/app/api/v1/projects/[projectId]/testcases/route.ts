import { prisma } from '@se-platform/database';
import { jsonError, jsonPaginatedSuccess, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import { createTestCaseSchema, updateTestCaseSchema } from '@/lib/api/modules';
import { createProjectEvent } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

function serializeTestCase(testCase: {
  id: string;
  projectId: string;
  title: string;
  procedure: string;
  verificationCriteria: string;
  status: 'DRAFT' | 'READY' | 'EXECUTED' | 'PASSED' | 'FAILED';
  executedAt: Date | null;
  resultNotes: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: testCase.id,
    projectId: testCase.projectId,
    title: testCase.title,
    procedure: testCase.procedure,
    verificationCriteria: testCase.verificationCriteria,
    status: testCase.status,
    executedAt: testCase.executedAt ? toIsoString(testCase.executedAt) : null,
    resultNotes: testCase.resultNotes,
    createdAt: toIsoString(testCase.createdAt),
    updatedAt: toIsoString(testCase.updatedAt),
  };
}

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const testCases = await prisma.testCase.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });

    return jsonPaginatedSuccess(
      testCases.map(serializeTestCase),
      {
        total: testCases.length,
        page: 1,
        limit: testCases.length || 20,
      },
    );
  } catch (error) {
    console.error('Failed to load test cases', error);
    return jsonError('Failed to load test cases', 'INTERNAL_SERVER_ERROR', 500);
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

  const parsedPayload = createTestCaseSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const testCase = await prisma.testCase.create({
      data: {
        projectId,
        title: parsedPayload.data.title,
        procedure: parsedPayload.data.procedure,
        verificationCriteria: parsedPayload.data.verificationCriteria,
        resultNotes: 'Pending AI analysis',
      },
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      entityType: 'test_case',
      entityId: testCase.id,
      eventType: 'TEST_CASE_CREATED',
      summary: `Test case created: ${testCase.title}`,
      detailJson: {
        status: testCase.status,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess(serializeTestCase(testCase), { status: 201 });
  } catch (error) {
    console.error('Failed to create test case', error);
    return jsonError('Failed to create test case', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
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

  const testCaseId =
    typeof payload === 'object' && payload !== null && 'id' in payload && typeof payload.id === 'string'
      ? payload.id
      : null;

  if (!testCaseId) {
    return jsonError('Test case id is required', 'VALIDATION_ERROR', 400);
  }

  const parsedPayload = updateTestCaseSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const existingTestCase = await prisma.testCase.findFirst({
      where: {
        id: testCaseId,
        projectId,
      },
    });

    if (!existingTestCase) {
      return jsonError('Test case not found', 'NOT_FOUND', 404);
    }

    const testCase = await prisma.testCase.update({
      where: { id: testCaseId },
      data: {
        title: parsedPayload.data.title,
        procedure: parsedPayload.data.procedure,
        verificationCriteria: parsedPayload.data.verificationCriteria,
        status: parsedPayload.data.status,
        resultNotes: parsedPayload.data.resultNotes,
      },
    });

    return jsonSuccess(serializeTestCase(testCase));
  } catch (error) {
    console.error('Failed to update test case', error);
    return jsonError('Failed to update test case', 'INTERNAL_SERVER_ERROR', 500);
  }
}
