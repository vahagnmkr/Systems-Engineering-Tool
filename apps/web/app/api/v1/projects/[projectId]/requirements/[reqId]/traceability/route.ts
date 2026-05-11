import { prisma } from '@se-platform/database';
import { jsonError, jsonSuccess } from '@/lib/api/response';
import { createProjectEvent } from '@/lib/server/request-context';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';

type RouteContext = {
  params: Promise<{
    projectId: string;
    reqId: string;
  }>;
};

type TraceabilityPayload = {
  action?: unknown;
};

function buildVerificationDraft(requirementText: string, verificationIntent: any) {
  const method = verificationIntent?.method ?? 'undetermined';
  const measuredAttributes = Array.isArray(verificationIntent?.measuredAttributes)
    ? verificationIntent.measuredAttributes.filter((value: unknown): value is string => typeof value === 'string' && value.length > 0)
    : [];
  const missingInfo = Array.isArray(verificationIntent?.missingVerificationInformation)
    ? verificationIntent.missingVerificationInformation.filter((value: unknown): value is string => typeof value === 'string' && value.length > 0)
    : [];

  return {
    title: `Verify requirement: ${requirementText.slice(0, 72)}`,
    procedure: `Planned verification method: ${method}. Confirm the requirement using objective evidence and record the observed outcome.`,
    verificationCriteria:
      measuredAttributes.length > 0
        ? `Measured attributes: ${measuredAttributes.join(', ')}`
        : missingInfo.length > 0
          ? `Missing verification definition: ${missingInfo.join(', ')}`
          : 'Verification criteria to be refined by engineering review.',
  };
}

function buildRiskDraft(requirementText: string, analysis: any) {
  const highFindings = Array.isArray(analysis?.findings)
    ? analysis.findings.filter((finding: any) => finding?.severity === 'high').map((finding: any) => finding.issue)
    : [];
  const missingInformation = Array.isArray(analysis?.missingInformation)
    ? analysis.missingInformation.map((item: any) => item.field).filter((value: unknown): value is string => typeof value === 'string')
    : [];

  return {
    likelihood: highFindings.length > 1 ? 3 : 2,
    consequence: analysis?.overallScore !== null && typeof analysis?.overallScore === 'number' && analysis.overallScore < 50 ? 3 : 2,
    riskLevel: highFindings.length > 0
      ? `Requirement quality risk: ${highFindings.join(', ')}`
      : `Requirement ambiguity risk for: ${requirementText.slice(0, 72)}`,
    riskCategory: highFindings.length > 1 ? 'HIGH' : 'MEDIUM',
    mitigations:
      missingInformation.length > 0
        ? [`Clarify: ${missingInformation.join(', ')}`, 'Re-run requirement analysis after clarification']
        : ['Review requirement wording', 'Re-run requirement analysis after revision'],
  };
}

export async function POST(request: Request, context: RouteContext) {
  const { projectId, reqId } = await context.params;

  let payload: TraceabilityPayload;
  try {
    payload = (await request.json()) as TraceabilityPayload;
  } catch {
    return jsonError('Invalid JSON body', 'INVALID_JSON', 400);
  }

  const action = payload.action;
  if (action !== 'create-testcase' && action !== 'create-risk' && action !== 'link-architecture') {
    return jsonError('Unsupported traceability action', 'VALIDATION_ERROR', 400);
  }

  const scoped = await getProjectScopeForCurrentActor(projectId, request);
  if (!scoped) {
    return jsonError('Project not found', 'NOT_FOUND', 404);
  }

  const requirement = await prisma.requirement.findFirst({
    where: { id: reqId, projectId },
    include: {
      analyses: {
        orderBy: { analysisNumber: 'desc' },
        take: 1,
      },
    },
  });

  if (!requirement) {
    return jsonError('Requirement not found', 'NOT_FOUND', 404);
  }

  const latestAnalysis = requirement.analyses[0];
  const analysis = latestAnalysis?.scoreBreakdown && typeof latestAnalysis.scoreBreakdown === 'object'
    ? (latestAnalysis.scoreBreakdown as Record<string, unknown>)
    : null;

  try {
    if (action === 'create-testcase') {
      const draft = buildVerificationDraft(requirement.text, analysis?.verificationIntent);
      const testCase = await prisma.testCase.create({
        data: {
          projectId,
          title: draft.title,
          procedure: draft.procedure,
          verificationCriteria: draft.verificationCriteria,
          resultNotes: 'Created from requirement traceability action',
        },
      });

      await prisma.requirementTestLink.create({
        data: {
          requirementId: requirement.id,
          testCaseId: testCase.id,
          notes: 'Created from requirements workbench',
        },
      });

      await prisma.requirement.update({
        where: { id: requirement.id },
        data: { lifecycleState: 'VERIFICATION_LINKED' },
      });

      await createProjectEvent({
        workspaceId: scoped.project.workspaceId,
        projectId,
        requirementId: requirement.id,
        entityType: 'test_case',
        entityId: testCase.id,
        eventType: 'TEST_CASE_CREATED',
        summary: 'Verification item created from requirement',
        detailJson: { testCaseId: testCase.id, source: 'requirements-workbench' },
        actorUserId: scoped.actor.userId,
      });

      return jsonSuccess({ action, linkedId: testCase.id });
    }

    if (action === 'create-risk') {
      const draft = buildRiskDraft(requirement.text, analysis);
      const risk = await prisma.risk.create({
        data: {
          projectId,
          sourceRequirementId: requirement.id,
          likelihood: draft.likelihood,
          consequence: draft.consequence,
          riskLevel: draft.riskLevel,
          riskCategory: draft.riskCategory as 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
          mitigations: draft.mitigations,
          status: 'OPEN',
        },
      });

      await prisma.requirementRiskLink.create({
        data: {
          requirementId: requirement.id,
          riskId: risk.id,
          notes: 'Created from requirements workbench',
        },
      });

      await createProjectEvent({
        workspaceId: scoped.project.workspaceId,
        projectId,
        requirementId: requirement.id,
        entityType: 'risk',
        entityId: risk.id,
        eventType: 'RISK_CREATED',
        summary: 'Risk record created from requirement',
        detailJson: { riskId: risk.id, source: 'requirements-workbench' },
        actorUserId: scoped.actor.userId,
      });

      return jsonSuccess({ action, linkedId: risk.id });
    }

    let architecture = await prisma.architecture.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });

    if (!architecture) {
      architecture = await prisma.architecture.create({
        data: {
          projectId,
          diagramMermaid: 'flowchart TD\n  A[Requirement] --> B[Architecture review pending]',
          decisionOverview: 'Architecture follow-up created from requirement traceability action.',
          status: 'REVIEW_PENDING',
        },
      });
    }

    await prisma.requirementArchitectureLink.create({
      data: {
        requirementId: requirement.id,
        architectureElementId: architecture.id,
        notes: 'Linked from requirements workbench',
      },
    });

    await createProjectEvent({
      workspaceId: scoped.project.workspaceId,
      projectId,
      requirementId: requirement.id,
      entityType: 'architecture',
      entityId: architecture.id,
      eventType: 'ARCHITECTURE_UPDATED',
      summary: 'Requirement linked to architecture review',
      detailJson: { architectureId: architecture.id, source: 'requirements-workbench' },
      actorUserId: scoped.actor.userId,
    });

    return jsonSuccess({ action, linkedId: architecture.id });
  } catch (error) {
    console.error('Failed to perform traceability action', error);
    return jsonError('Failed to perform traceability action', 'INTERNAL_SERVER_ERROR', 500);
  }
}
