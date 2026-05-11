import { requirementAnalysisActionDefinition } from './requirement-analysis';
import type { RuntimeActionDefinition } from './types';
import type { RuntimeActionType } from '../events/types';

const runtimeActionDefinitions = [
  requirementAnalysisActionDefinition,
] as const satisfies readonly RuntimeActionDefinition[];

const runtimeActionRegistry = new Map<RuntimeActionType, RuntimeActionDefinition>(
  runtimeActionDefinitions.map((definition) => [definition.id, definition]),
);

export function getRuntimeActionDefinition(actionType: RuntimeActionType) {
  const definition = runtimeActionRegistry.get(actionType);
  if (!definition) {
    throw new Error(`Unknown runtime action: ${actionType}`);
  }

  return definition;
}

export function listRuntimeActionDefinitions() {
  return [...runtimeActionRegistry.values()];
}
