import { prisma } from '@se-platform/database';
import { z } from 'zod';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { getOrCreateDefaultRequirementCategory } from '@/lib/server/requirement-categories';

const createRequirementCategorySchema = z.object({
  name: z.string().trim().min(1).max(255),
});

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    await getOrCreateDefaultRequirementCategory(projectId);

    const categories = await prisma.requirementCategory.findMany({
      where: { projectId },
      orderBy: [{ number: 'asc' }, { createdAt: 'asc' }],
    });

    return jsonSuccess({
      projectId,
      categories: categories.map((category) => ({
        id: category.id,
        name: category.name,
        number: category.number,
        createdAt: category.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Failed to load requirement categories', error);
    return jsonError('Failed to load requirement categories', 'INTERNAL_SERVER_ERROR', 500);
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

  const parsed = createRequirementCategorySchema.safeParse(payload);
  if (!parsed.success) {
    return jsonError(parsed.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const lastCategory = await prisma.requirementCategory.findFirst({
      where: { projectId },
      orderBy: { number: 'desc' },
      select: { number: true },
    });

    const category = await prisma.requirementCategory.create({
      data: {
        projectId,
        name: parsed.data.name,
        number: (lastCategory?.number ?? 0) + 1,
      },
    });

    return jsonSuccess({
      id: category.id,
      name: category.name,
      number: category.number,
      createdAt: category.createdAt.toISOString(),
    });
  } catch (error) {
    console.error('Failed to create requirement category', error);
    return jsonError('Failed to create requirement category', 'INTERNAL_SERVER_ERROR', 500);
  }
}
