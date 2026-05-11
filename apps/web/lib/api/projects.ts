import { z } from 'zod';

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(255),
  goals: z.string().trim().max(10_000).optional(),
  objectives: z.string().trim().max(10_000).optional(),
  industryDomain: z.string().trim().min(1).max(255),
  systemType: z.string().trim().min(1).max(255),
  applicableStandards: z.string().trim().min(1).max(10_000),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).max(255).optional(),
  goals: z.string().trim().max(10_000).optional(),
  objectives: z.string().trim().max(10_000).optional(),
  industryDomain: z.string().trim().min(1).max(255).optional(),
  systemType: z.string().trim().min(1).max(255).optional(),
  applicableStandards: z.string().trim().min(1).max(10_000).optional(),
});

export const listProjectsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

export type ProjectRecord = {
  id: string;
  name: string;
  goals: string | null;
  objectives: string | null;
  industryDomain: string | null;
  systemType: string | null;
  applicableStandards: string | null;
  status: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
};
