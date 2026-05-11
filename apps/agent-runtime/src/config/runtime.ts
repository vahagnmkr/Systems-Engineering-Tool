import { prisma } from '@se-platform/database';

export type ProjectRuntimeConfig = {
  assistant: {
    model: string;
    maxTokens: number;
    thinkingBudgetTokens: number;
  };
  diagnostics: {
    maxEntityIdsPerDiagnostic: number;
  };
};

const DEFAULT_RUNTIME_CONFIG: ProjectRuntimeConfig = {
  assistant: {
    model: 'gpt-5.4',
    maxTokens: 1200,
    thinkingBudgetTokens: 3000,
  },
  diagnostics: {
    maxEntityIdsPerDiagnostic: 25,
  },
};

type PersistedProjectRuntimeConfig = {
  stateType: 'project-runtime-config';
  schemaVersion: 1;
  projectId: string;
  config: Partial<ProjectRuntimeConfig>;
};

function parsePersistedProjectRuntimeConfig(value: unknown): PersistedProjectRuntimeConfig | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (candidate.stateType !== 'project-runtime-config' || candidate.schemaVersion !== 1 || !candidate.config || typeof candidate.config !== 'object') {
    return null;
  }

  return candidate as PersistedProjectRuntimeConfig;
}

export async function loadProjectRuntimeConfig(projectId: string): Promise<ProjectRuntimeConfig> {
  const states = await prisma.projectState.findMany({
    where: { projectId },
    orderBy: { updatedAt: 'desc' },
    select: {
      stateJson: true,
    },
  });

  const persisted = states
    .map((state) => parsePersistedProjectRuntimeConfig(state.stateJson))
    .find((state): state is PersistedProjectRuntimeConfig => Boolean(state));

  if (!persisted) {
    return DEFAULT_RUNTIME_CONFIG;
  }

  return {
    assistant: {
      model: persisted.config.assistant?.model ?? DEFAULT_RUNTIME_CONFIG.assistant.model,
      maxTokens: persisted.config.assistant?.maxTokens ?? DEFAULT_RUNTIME_CONFIG.assistant.maxTokens,
      thinkingBudgetTokens:
        persisted.config.assistant?.thinkingBudgetTokens ?? DEFAULT_RUNTIME_CONFIG.assistant.thinkingBudgetTokens,
    },
    diagnostics: {
      maxEntityIdsPerDiagnostic:
        persisted.config.diagnostics?.maxEntityIdsPerDiagnostic ?? DEFAULT_RUNTIME_CONFIG.diagnostics.maxEntityIdsPerDiagnostic,
    },
  };
}

export function getDefaultRuntimeConfig() {
  return DEFAULT_RUNTIME_CONFIG;
}
