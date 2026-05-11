import type { ZodType } from 'zod';
import type { RuntimeActionType } from '../events/types';

export type RuntimePermissionScope = 'project_member' | 'project_editor' | 'workspace_admin';
export type RuntimeSideEffectLevel = 'read_only' | 'project_write' | 'dangerous';

export type RuntimeActionDefinition<Input = unknown, Output = unknown> = {
  id: RuntimeActionType;
  label: string;
  inputSchema: ZodType<Input>;
  outputSchema: ZodType<Output>;
  permissionScope: RuntimePermissionScope;
  sideEffectLevel: RuntimeSideEffectLevel;
  emitsEvents: boolean;
};
