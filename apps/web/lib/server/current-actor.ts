import { prisma } from '@se-platform/database';
import { developmentUserId } from '@/lib/dev';

const DEFAULT_USER_EMAIL = 'dev-user@se-platform.local';
const DEFAULT_WORKSPACE_NAME = 'SE Platform Development Workspace';
const DEFAULT_WORKSPACE_SLUG = 'se-platform-dev';
const CURRENT_ACTOR_USER_ID_HEADER = 'x-se-user-id';
const CURRENT_ACTOR_WORKSPACE_ID_HEADER = 'x-se-workspace-id';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CurrentActor = {
  userId: string;
  workspaceId: string;
};

function normalizeUuid(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  return UUID_PATTERN.test(trimmed) ? trimmed : null;
}

function buildDefaultWorkspaceSlug(userId: string) {
  return userId === developmentUserId ? DEFAULT_WORKSPACE_SLUG : `workspace-${userId.slice(0, 8)}`;
}

function buildDefaultWorkspaceName(userId: string) {
  return userId === developmentUserId ? DEFAULT_WORKSPACE_NAME : `Workspace ${userId.slice(0, 8)}`;
}

function buildDefaultUserEmail(userId: string) {
  return userId === developmentUserId ? DEFAULT_USER_EMAIL : `user-${userId}@se-platform.local`;
}

export async function resolveCurrentActor(request?: Request): Promise<CurrentActor> {
  const requestedUserId = normalizeUuid(request?.headers.get(CURRENT_ACTOR_USER_ID_HEADER));
  const requestedWorkspaceId = normalizeUuid(request?.headers.get(CURRENT_ACTOR_WORKSPACE_ID_HEADER));
  const userId = requestedUserId ?? developmentUserId;

  const user = await prisma.user.upsert({
    where: { id: userId },
    update: {},
    create: {
      id: userId,
      email: buildDefaultUserEmail(userId),
      name: userId === developmentUserId ? 'Development User' : `Workspace User ${userId.slice(0, 8)}`,
    },
    select: { id: true },
  });

  let workspace = requestedWorkspaceId
    ? await prisma.workspace.findUnique({ where: { id: requestedWorkspaceId }, select: { id: true } })
    : null;

  if (!workspace) {
    workspace = await prisma.workspace.upsert({
      where: { slug: buildDefaultWorkspaceSlug(user.id) },
      update: {
        ownerId: user.id,
        name: buildDefaultWorkspaceName(user.id),
      },
      create: {
        slug: buildDefaultWorkspaceSlug(user.id),
        name: buildDefaultWorkspaceName(user.id),
        ownerId: user.id,
      },
      select: { id: true },
    });
  }

  await prisma.workspaceMembership.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: workspace.id,
        userId: user.id,
      },
    },
    update: {
      role: user.id === developmentUserId ? 'OWNER' : 'MEMBER',
    },
    create: {
      workspaceId: workspace.id,
      userId: user.id,
      role: user.id === developmentUserId ? 'OWNER' : 'MEMBER',
    },
  });

  return {
    userId: user.id,
    workspaceId: workspace.id,
  };
}

export async function getProjectScopeForCurrentActor(projectId: string, request?: Request) {
  const actor = await resolveCurrentActor(request);

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      OR: [
        { ownerId: actor.userId },
        {
          workspace: {
            memberships: {
              some: {
                userId: actor.userId,
              },
            },
          },
        },
      ],
    },
  });

  if (!project) {
    return null;
  }

  if (!project.workspaceId) {
    if (project.ownerId !== actor.userId) {
      return { actor, project };
    }

    return {
      actor,
      project: await prisma.project.update({
        where: { id: project.id },
        data: { workspaceId: actor.workspaceId },
      }),
    };
  }

  return { actor, project };
}
