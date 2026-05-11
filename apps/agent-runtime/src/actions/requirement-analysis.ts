import { z } from 'zod';
import type { RuntimeActionDefinition } from './types';

export const requirementAnalysisInputSchema = z.object({
  projectId: z.string().uuid(),
  jobId: z.string().uuid(),
  requirementId: z.string().uuid(),
  requirementVersion: z.number().int().positive().nullable(),
  requestedByUserId: z.string().uuid(),
});

export const requirementAnalysisOutputSchema = z.object({
  jobId: z.string().uuid(),
  requirementId: z.string().uuid(),
  status: z.enum(['SUCCEEDED', 'FAILED']),
  provider: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  error: z.string().nullable().optional(),
});

export const requirementAnalysisActionDefinition: RuntimeActionDefinition<
  z.infer<typeof requirementAnalysisInputSchema>,
  z.infer<typeof requirementAnalysisOutputSchema>
> = {
  id: 'requirement.analysis',
  label: 'Requirement analysis',
  inputSchema: requirementAnalysisInputSchema,
  outputSchema: requirementAnalysisOutputSchema,
  permissionScope: 'project_member',
  sideEffectLevel: 'project_write',
  emitsEvents: true,
};
