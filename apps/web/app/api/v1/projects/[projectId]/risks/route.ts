import { prisma } from '@se-platform/database';
import { jsonError, jsonPaginatedSuccess, jsonSuccess } from '@/lib/api/response';
import { createRiskSchema, updateRiskSchema } from '@/lib/api/modules';
import { createProjectEvent } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

function serializeRisk(risk: {
  id: string;
  projectId: string;
  sourceRequirementId: string | null;
  likelihood: number;
  consequence: number;
  riskLevel: string;
  riskCategory: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  mitigations: unknown;
  status: 'OPEN' | 'MITIGATED' | 'CLOSED';
}) {
  return {
    id: risk.id,
    projectId: risk.projectId,
    sourceRequirementId: risk.sourceRequirementId,
    likelihood: risk.likelihood,
    consequence: risk.consequence,
    riskLevel: risk.riskLevel,
    riskCategory: risk.riskCategory,
    mitigations: Array.isArray(risk.mitigations) ? risk.mitigations : [],
    status: risk.status,
  };
}

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  try {
    const risks = await prisma.risk.findMany({
      where: { projectId },
      orderBy: [{ riskCategory: 'desc' }, { likelihood: 'desc' }, { consequence: 'desc' }, { id: 'desc' }],
    });

    return jsonPaginatedSuccess(
      risks.map(serializeRisk),
      {
        total: risks.length,
        page: 1,
        limit: risks.length || 20,
      },
    );
  } catch (error) {
    console.error('Failed to load risks', error);
    return jsonError('Failed to load risks', 'INTERNAL_SERVER_ERROR', 500);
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

  const parsedPayload = createRiskSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    if (parsedPayload.data.sourceRequirementId) {
      const requirement = await prisma.requirement.findFirst({
        where: {
          id: parsedPayload.data.sourceRequirementId,
          projectId,
        },
      });

      if (!requirement) {
        return jsonError('Source requirement not found', 'NOT_FOUND', 404);
      }
    }

    const risk = await prisma.risk.create({
      data: {
        projectId,
        sourceRequirementId: parsedPayload.data.sourceRequirementId ?? null,
        likelihood: parsedPayload.data.likelihood,
        consequence: parsedPayload.data.consequence,
        riskLevel: parsedPayload.data.riskLevel,
        riskCategory: parsedPayload.data.riskCategory,
        mitigations: parsedPayload.data.mitigations,
        status: parsedPayload.data.status ?? 'OPEN',
      },
    });

    if (parsedPayload.data.sourceRequirementId) {
      await prisma.requirementRiskLink.create({
        data: {
          requirementId: parsedPayload.data.sourceRequirementId,
          riskId: risk.id,
          notes: 'Created from risk workspace',
        },
      });
    }

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: parsedPayload.data.sourceRequirementId ?? undefined,
      entityType: 'risk',
      entityId: risk.id,
      eventType: 'RISK_CREATED',
      summary: `Risk created: ${risk.riskLevel}`,
      detailJson: {
        riskCategory: risk.riskCategory,
        status: risk.status,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess(serializeRisk(risk), { status: 201 });
  } catch (error) {
    console.error('Failed to create risk', error);
    return jsonError('Failed to create risk', 'INTERNAL_SERVER_ERROR', 500);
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

  const riskId =
    typeof payload === 'object' && payload !== null && 'id' in payload && typeof payload.id === 'string'
      ? payload.id
      : null;

  if (!riskId) {
    return jsonError('Risk id is required', 'VALIDATION_ERROR', 400);
  }

  const parsedPayload = updateRiskSchema.safeParse(payload);
  if (!parsedPayload.success) {
    return jsonError(parsedPayload.error.message, 'VALIDATION_ERROR', 400);
  }

  try {
    const existingRisk = await prisma.risk.findFirst({
      where: {
        id: riskId,
        projectId,
      },
    });

    if (!existingRisk) {
      return jsonError('Risk not found', 'NOT_FOUND', 404);
    }

    const risk = await prisma.risk.update({
      where: { id: riskId },
      data: {
        status: parsedPayload.data.status,
        riskCategory: parsedPayload.data.riskCategory,
        riskLevel: parsedPayload.data.riskLevel,
        likelihood: parsedPayload.data.likelihood,
        consequence: parsedPayload.data.consequence,
        mitigations: parsedPayload.data.mitigations,
      },
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: existingRisk.sourceRequirementId ?? undefined,
      entityType: 'risk',
      entityId: risk.id,
      eventType: 'RISK_CREATED',
      summary: `Risk updated: ${risk.riskLevel}`,
      detailJson: {
        riskCategory: risk.riskCategory,
        status: risk.status,
        likelihood: risk.likelihood,
        consequence: risk.consequence,
      },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess(serializeRisk(risk));
  } catch (error) {
    console.error('Failed to update risk', error);
    return jsonError('Failed to update risk', 'INTERNAL_SERVER_ERROR', 500);
  }
}
