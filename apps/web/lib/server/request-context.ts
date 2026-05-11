export {
  resolveCurrentActor,
  type CurrentActor,
} from './current-actor';

import { prisma } from '@se-platform/database';

export async function createProjectEvent(input: {
  workspaceId?: string | null;
  projectId: string;
  requirementId?: string | null;
  entityType: string;
  entityId: string;
  eventType:
    | 'PROJECT_CREATED'
    | 'REQUIREMENT_CREATED'
    | 'REQUIREMENT_UPDATED'
    | 'REQUIREMENT_ANALYZED'
    | 'REQUIREMENT_REWRITE_ACCEPTED'
    | 'REQUIREMENT_BASELINED'
    | 'REQUIREMENT_TRACE_LINKED'
    | 'TEST_CASE_CREATED'
    | 'RISK_CREATED'
    | 'ARCHITECTURE_UPDATED';
  summary: string;
  detailJson?: Record<string, unknown> | null;
  actorUserId?: string | null;
}) {
  await prisma.projectEvent.create({
    data: {
      workspaceId: input.workspaceId ?? null,
      projectId: input.projectId,
      requirementId: input.requirementId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      eventType: input.eventType,
      summary: input.summary,
      detailJson: (input.detailJson as any) ?? undefined,
      actorUserId: input.actorUserId ?? null,
    },
  });
}

export async function createRequirementRevision(input: {
  requirementId: string;
  projectId: string;
  revisionNumber: number;
  text: string;
  status: 'DRAFT' | 'REVIEWED' | 'APPROVED';
  lifecycleState:
    | 'DRAFT'
    | 'ANALYZED'
    | 'NEEDS_CLARIFICATION'
    | 'READY_FOR_REVIEW'
    | 'REVIEWED'
    | 'ACCEPTED'
    | 'BASELINED'
    | 'CHANGED_AFTER_BASELINE'
    | 'VERIFICATION_LINKED'
    | 'VERIFIED';
  score?: number | null;
  suggestedRewrite?: string | null;
  changeReason?: string | null;
  snapshotJson?: Record<string, unknown> | null;
  createdByUserId?: string | null;
}) {
  await prisma.requirementRevision.create({
    data: {
      requirementId: input.requirementId,
      projectId: input.projectId,
      revisionNumber: input.revisionNumber,
      text: input.text,
      status: input.status,
      lifecycleState: input.lifecycleState,
      score: input.score ?? null,
      suggestedRewrite: input.suggestedRewrite ?? null,
      changeReason: input.changeReason ?? null,
      snapshotJson: (input.snapshotJson as any) ?? undefined,
      createdByUserId: input.createdByUserId ?? null,
    },
  });
}

export async function ensureRequirementRevisionSnapshot(input: {
  requirementId: string;
  projectId: string;
  text: string;
  status: 'DRAFT' | 'REVIEWED' | 'APPROVED';
  lifecycleState:
    | 'DRAFT'
    | 'ANALYZED'
    | 'NEEDS_CLARIFICATION'
    | 'READY_FOR_REVIEW'
    | 'REVIEWED'
    | 'ACCEPTED'
    | 'BASELINED'
    | 'CHANGED_AFTER_BASELINE'
    | 'VERIFICATION_LINKED'
    | 'VERIFIED';
  score?: number | null;
  suggestedRewrite?: string | null;
  changeReason?: string | null;
  snapshotJson?: Record<string, unknown> | null;
  createdByUserId?: string | null;
}) {
  const existing = await prisma.requirementRevision.findFirst({
    where: { requirementId: input.requirementId },
    select: { id: true },
  });

  if (existing) {
    return;
  }

  await createRequirementRevision({
    requirementId: input.requirementId,
    projectId: input.projectId,
    revisionNumber: 1,
    text: input.text,
    status: input.status,
    lifecycleState: input.lifecycleState,
    score: input.score,
    suggestedRewrite: input.suggestedRewrite,
    changeReason: input.changeReason ?? 'Backfilled initial revision',
    snapshotJson: input.snapshotJson,
    createdByUserId: input.createdByUserId ?? null,
  });
}
