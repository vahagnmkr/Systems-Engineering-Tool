import { prisma } from '@se-platform/database';
import { jsonError, jsonPaginatedSuccess, jsonSuccess } from '@/lib/api/response';
import { toIsoString } from '@/lib/api/serializers';
import { createProjectSchema, listProjectsQuerySchema } from '@/lib/api/projects';
import { createProjectEvent } from '@/lib/server/request-context';
import { resolveCurrentActor } from '@/lib/server/current-actor';

export async function POST(request: Request) {
  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const parsedPayload = createProjectSchema.safeParse(payload);

  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const actor = await resolveCurrentActor(request);
    const project = await prisma.project.create({
      data: {
        name: parsedPayload.data.name,
        goals: parsedPayload.data.goals,
        objectives: parsedPayload.data.objectives,
        industryDomain: parsedPayload.data.industryDomain,
        systemType: parsedPayload.data.systemType,
        applicableStandards: parsedPayload.data.applicableStandards,
        ownerId: actor.userId,
        workspaceId: actor.workspaceId,
      },
    });

    await createProjectEvent({
      workspaceId: actor.workspaceId,
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      eventType: 'PROJECT_CREATED',
      summary: `Project created: ${project.name}`,
      detailJson: {
        goals: project.goals,
        objectives: project.objectives,
        industryDomain: project.industryDomain,
        systemType: project.systemType,
        applicableStandards: project.applicableStandards,
      },
      actorUserId: actor.userId,
    });

    return jsonSuccess(
      {
        id: project.id,
        workspaceId: project.workspaceId,
        name: project.name,
        goals: project.goals,
        objectives: project.objectives,
        industryDomain: project.industryDomain,
        systemType: project.systemType,
        applicableStandards: project.applicableStandards,
        status: project.status,
        ownerId: project.ownerId,
        createdAt: toIsoString(project.createdAt),
        updatedAt: toIsoString(project.updatedAt),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Failed to create project', error);
    return jsonError('Failed to create project', 'INTERNAL_SERVER_ERROR', 500);
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsedQuery = listProjectsQuerySchema.safeParse({
    page: url.searchParams.get('page') ?? undefined,
    limit: url.searchParams.get('limit') ?? undefined,
  });

  if (!parsedQuery.success) {
    return jsonError(parsedQuery.error.message, 'VALIDATION_ERROR', 400);
  }

  const { page, limit } = parsedQuery.data;
  const skip = (page - 1) * limit;

  try {
    const actor = await resolveCurrentActor(request);
    await prisma.project.updateMany({
      where: {
        ownerId: actor.userId,
        workspaceId: null,
      },
      data: {
        workspaceId: actor.workspaceId,
      },
    });

    const [projects, total] = await Promise.all([
      prisma.project.findMany({
        where: {
          OR: [
            { ownerId: actor.userId },
            {
              workspace: {
                memberships: {
                  some: { userId: actor.userId },
                },
              },
            },
          ],
        },
        orderBy: {
          createdAt: 'desc',
        },
        skip,
        take: limit,
      }),
      prisma.project.count({
        where: {
          OR: [
            { ownerId: actor.userId },
            {
              workspace: {
                memberships: {
                  some: { userId: actor.userId },
                },
              },
            },
          ],
        },
      }),
    ]);

    return jsonPaginatedSuccess(
      projects.map((project) => ({
        id: project.id,
        workspaceId: project.workspaceId,
        name: project.name,
        goals: project.goals,
        objectives: project.objectives,
        industryDomain: project.industryDomain,
        systemType: project.systemType,
        applicableStandards: project.applicableStandards,
        status: project.status,
        ownerId: project.ownerId,
        createdAt: toIsoString(project.createdAt),
        updatedAt: toIsoString(project.updatedAt),
      })),
      {
        total,
        page,
        limit,
      },
    );
  } catch (error) {
    console.error('Failed to list projects', error);
    return jsonError('Failed to list projects', 'INTERNAL_SERVER_ERROR', 500);
  }
}
