import { PrismaClient, ProjectStatus } from '@prisma/client';

const prisma = new PrismaClient();

const developmentUserId = '00000000-0000-0000-0000-000000000001';
const developmentProjectId = '00000000-0000-0000-0000-000000000101';

async function main() {
  await prisma.user.upsert({
    where: {
      id: developmentUserId,
    },
    update: {
      email: 'dev@example.com',
      name: 'Development User',
    },
    create: {
      id: developmentUserId,
      email: 'dev@example.com',
      name: 'Development User',
    },
  });

  await prisma.project.upsert({
    where: {
      id: developmentProjectId,
    },
    update: {
      name: 'Sample Development Project',
      goals: 'Scaffold and validate the systems engineering platform during development.',
      objectives: 'Use this seeded project to test project-scoped module pages and API routes.',
      status: ProjectStatus.ACTIVE,
      ownerId: developmentUserId,
    },
    create: {
      id: developmentProjectId,
      name: 'Sample Development Project',
      goals: 'Scaffold and validate the systems engineering platform during development.',
      objectives: 'Use this seeded project to test project-scoped module pages and API routes.',
      status: ProjectStatus.ACTIVE,
      ownerId: developmentUserId,
    },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error('Failed to seed development data', error);
    await prisma.$disconnect();
    process.exit(1);
  });
