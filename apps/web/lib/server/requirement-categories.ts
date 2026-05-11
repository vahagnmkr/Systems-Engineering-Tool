import { prisma } from '@se-platform/database';

export async function getOrCreateDefaultRequirementCategory(projectId: string) {
  const existing = await prisma.requirementCategory.findFirst({
    where: { projectId },
    orderBy: [{ number: 'asc' }, { createdAt: 'asc' }],
  });

  if (existing) {
    return existing;
  }

  return prisma.requirementCategory.create({
    data: {
      projectId,
      name: 'General',
      number: 1,
    },
  });
}

export async function assignNextRequirementSequence(projectId: string, categoryId: string) {
  const maxEntry = await prisma.requirement.findFirst({
    where: { projectId, categoryId },
    orderBy: { sequenceNumber: 'desc' },
    select: { sequenceNumber: true },
  });

  return (maxEntry?.sequenceNumber ?? 0) + 1;
}

export function buildRequirementDisplayId(categoryNumber?: number | null, sequenceNumber?: number | null) {
  if (!categoryNumber || !sequenceNumber) {
    return null;
  }

  return `${categoryNumber}.${sequenceNumber}`;
}
