import { getProviderExecutionOrderForUser } from '../providers';
import type { RuntimeActionType } from '../events/types';
import { buildProjectCompactionSummary, saveProjectCompactionSummary } from '../memory/compaction';
import { saveProjectRuntimeState } from '../memory/project-state';

export type RuntimeHookContext = {
  actionType: RuntimeActionType;
  projectId: string;
  jobId: string;
  requirementId?: string | null;
  requestedByUserId?: string | null;
  metadata?: Record<string, unknown>;
};

export type RuntimeHookResult = {
  metadata?: Record<string, unknown>;
};

export type RuntimeHook = {
  id: string;
  beforeAction?: (context: RuntimeHookContext) => Promise<RuntimeHookResult | void>;
  afterAction?: (
    context: RuntimeHookContext & {
      status: 'SUCCEEDED' | 'FAILED';
      provider?: string | null;
      model?: string | null;
      error?: string | null;
    },
  ) => Promise<RuntimeHookResult | void>;
};

const providerAvailabilityHook: RuntimeHook = {
  id: 'provider-availability',
  async beforeAction(context) {
    if (!context.requestedByUserId) {
      return;
    }

    if (context.actionType !== 'requirement.analysis' && context.actionType !== 'requirement.reanalysis') {
      return;
    }

    const providerOrder = await getProviderExecutionOrderForUser(context.requestedByUserId);
    if (providerOrder.length === 0) {
      throw new Error('No connected OpenAI GPT provider found through Codex OAuth for this user.');
    }

    return {
      metadata: {
        providerOrder,
      },
    };
  },
};

const executionAuditHook: RuntimeHook = {
  id: 'execution-audit',
  async afterAction(context) {
    const nextMove =
      context.status === 'FAILED'
        ? 'Inspect the latest error and decide whether to retry or adjust provider/config.'
        : 'Review the updated project artifacts and continue with the next queued engineering action.';

    await saveProjectRuntimeState({
      stateType: 'project-runtime-state',
      schemaVersion: 1,
      projectId: context.projectId,
      updatedAt: new Date().toISOString(),
      currentObjective: 'Implement claw-code adoption roadmap without deviating from the approved plan.',
      lastAction: {
        actionType: context.actionType,
        status: context.status,
        jobId: context.jobId,
        requirementId: context.requirementId ?? null,
        provider: context.provider ?? null,
        model: context.model ?? null,
        error: context.error ?? null,
      },
      blockers: context.error ? [context.error] : [],
      nextMoves: [nextMove],
    });

    const compactionSummary = await buildProjectCompactionSummary(context.projectId);
    await saveProjectCompactionSummary(compactionSummary);

    return {
      metadata: {
        completedAt: new Date().toISOString(),
        status: context.status,
        provider: context.provider ?? null,
        model: context.model ?? null,
        error: context.error ?? null,
        compactionSummary,
      },
    };
  },
};

export const runtimeHooks: readonly RuntimeHook[] = [providerAvailabilityHook, executionAuditHook];

export async function runPreExecutionHooks(context: RuntimeHookContext) {
  const metadata: Record<string, unknown> = {};

  for (const hook of runtimeHooks) {
    const result = await hook.beforeAction?.(context);
    if (result?.metadata) {
      Object.assign(metadata, result.metadata);
    }
  }

  return metadata;
}

export async function runPostExecutionHooks(
  context: RuntimeHookContext & {
    status: 'SUCCEEDED' | 'FAILED';
    provider?: string | null;
    model?: string | null;
    error?: string | null;
  },
) {
  const metadata: Record<string, unknown> = {};

  for (const hook of runtimeHooks) {
    const result = await hook.afterAction?.(context);
    if (result?.metadata) {
      Object.assign(metadata, result.metadata);
    }
  }

  return metadata;
}
