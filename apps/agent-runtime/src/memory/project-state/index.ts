import { prisma } from '@se-platform/database';

export type PersistedProjectRuntimeState = {
  stateType: 'project-runtime-state';
  schemaVersion: 1;
  projectId: string;
  updatedAt: string;
  currentObjective: string | null;
  lastAction: {
    actionType: string;
    status: 'SUCCEEDED' | 'FAILED';
    jobId: string;
    requirementId?: string | null;
    provider?: string | null;
    model?: string | null;
    error?: string | null;
  } | null;
  blockers: string[];
  nextMoves: string[];
};

const PROJECT_RUNTIME_STATE_TYPE = 'project-runtime-state';

function parseProjectRuntimeState(value: unknown): PersistedProjectRuntimeState | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (candidate.stateType !== PROJECT_RUNTIME_STATE_TYPE || candidate.schemaVersion !== 1) {
    return null;
  }

  return candidate as PersistedProjectRuntimeState;
}

export async function loadLatestProjectRuntimeState(projectId: string) {
  const states = await prisma.projectState.findMany({
    where: { projectId },
    orderBy: { updatedAt: 'desc' },
    select: {
      id: true,
      version: true,
      updatedAt: true,
      stateJson: true,
    },
  });

  for (const state of states) {
    const parsed = parseProjectRuntimeState(state.stateJson);
    if (parsed) {
      return {
        id: state.id,
        version: state.version,
        updatedAt: state.updatedAt,
        state: parsed,
      };
    }
  }

  return null;
}

export async function saveProjectRuntimeState(state: PersistedProjectRuntimeState) {
  const latest = await loadLatestProjectRuntimeState(state.projectId);

  if (latest) {
    return prisma.projectState.update({
      where: { id: latest.id },
      data: {
        version: latest.version + 1,
        stateJson: state,
      },
    });
  }

  return prisma.projectState.create({
    data: {
      projectId: state.projectId,
      stateJson: state,
    },
  });
}
