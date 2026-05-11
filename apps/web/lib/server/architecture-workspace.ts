import { prisma } from '@se-platform/database';
import { toIsoString } from '@/lib/api/serializers';

const ARCHITECTURE_STARTER_TEMPLATES: Record<string, string> = {
  system: `flowchart TD
  System[System of Interest]
  Inputs[External Inputs] --> System
  System --> Outputs[External Outputs]`,
  context: `flowchart LR
  User[Operator] --> System[System of Interest]
  System --> External[External System]`,
  logical: `flowchart TD
  subgraph Platform
    Core[Core Logic]
    Data[Data Services]
    UI[User Interface]
  end
  UI --> Core
  Core --> Data`,
  physical: `flowchart TD
  Sensor[Sensor Node] --> Compute[Compute Node]
  Compute --> Gateway[Gateway]
  Gateway --> Cloud[Cloud Service]`,
  interface: `sequenceDiagram
  participant Client
  participant Service
  Client->>Service: Request
  Service-->>Client: Response`,
  sequence: `sequenceDiagram
  participant Actor
  participant System
  Actor->>System: Trigger action
  System-->>Actor: Report result`,
  verification: `flowchart TD
  Requirement[Requirement] --> Method[Verification Method]
  Method --> Evidence[Evidence]
  Evidence --> Result[Verification Result]`,
};

function getArchitectureStarterTemplate(diagramType?: string | null) {
  return ARCHITECTURE_STARTER_TEMPLATES[diagramType ?? ''] ?? ARCHITECTURE_STARTER_TEMPLATES.system;
}

export type ArchitectureElementInput = {
  key: string;
  name: string;
  kind: string;
  description?: string | null;
  metadataJson?: Record<string, unknown> | null;
};

export type ArchitectureRelationshipInput = {
  sourceKey: string;
  targetKey: string;
  kind: string;
  description?: string | null;
  metadataJson?: Record<string, unknown> | null;
};

// Legacy graph extraction remains as derived metadata for inspector, history, and traceability views.
// The Mermaid source is the canonical architecture model.
export function extractArchitectureGraph(diagramMermaid: string) {
  const lines = diagramMermaid
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      elements: [] as ArchitectureElementInput[],
      relationships: [] as ArchitectureRelationshipInput[],
      parseStatus: 'empty' as const,
      renderStatus: 'idle' as const,
      summary: {
        elementCount: 0,
        relationshipCount: 0,
        nodeCount: 0,
        subgraphCount: 0,
      },
    };
  }

  const elementMap = new Map<string, ArchitectureElementInput>();
  const relationships: ArchitectureRelationshipInput[] = [];

  const ensureElement = (key: string, partial?: Partial<ArchitectureElementInput>) => {
    const existing = elementMap.get(key);
    const next: ArchitectureElementInput = {
      key,
      name: partial?.name ?? existing?.name ?? key,
      kind: partial?.kind ?? existing?.kind ?? 'node',
      description: partial?.description ?? existing?.description ?? null,
      metadataJson: partial?.metadataJson ?? existing?.metadataJson ?? null,
    };
    elementMap.set(key, next);
  };

  for (const line of lines) {
    const subgraphMatch = line.match(/^subgraph\s+([A-Za-z0-9_-]+)?\s*(?:\[(.+)\]|\"(.+)\")?$/i);
    if (subgraphMatch) {
      const rawKey = subgraphMatch[1] ?? `subgraph_${elementMap.size + 1}`;
      const rawName = subgraphMatch[2] ?? subgraphMatch[3] ?? rawKey;
      ensureElement(rawKey, { name: rawName.trim(), kind: 'subgraph' });
      continue;
    }

    const edgeMatch = line.match(/^([A-Za-z][\w-]*)[^\n]*?(-{1,2}|==|-.).*?>\s*([A-Za-z][\w-]*)/);
    if (edgeMatch) {
      const [, sourceKey, edgeToken, targetKey] = edgeMatch;
      ensureElement(sourceKey);
      ensureElement(targetKey);
      relationships.push({
        sourceKey,
        targetKey,
        kind: edgeToken.includes('=') ? 'emphasis-flow' : edgeToken.includes('-.') ? 'dashed-flow' : 'flow',
        description: line,
        metadataJson: { line },
      });
    }

    const nodeMatches = Array.from(line.matchAll(/([A-Za-z][\w-]*)\s*(\[[^\]]+\]|\([^\)]+\)|\{[^\}]+\}|\"[^\"]+\")/g));
    for (const match of nodeMatches) {
      const key = match[1];
      const wrapped = match[2];
      const name = wrapped.slice(1, -1).trim();
      const kind = wrapped.startsWith('[')
        ? 'component'
        : wrapped.startsWith('(')
          ? 'interface'
          : wrapped.startsWith('{')
            ? 'decision'
            : 'node';
      ensureElement(key, { name, kind, description: line });
    }
  }

  return {
    elements: Array.from(elementMap.values()),
    relationships,
    parseStatus: 'parsed' as const,
    renderStatus: 'ready' as const,
    summary: {
      elementCount: elementMap.size,
      relationshipCount: relationships.length,
      nodeCount: Array.from(elementMap.values()).filter((item) => item.kind !== 'subgraph').length,
      subgraphCount: Array.from(elementMap.values()).filter((item) => item.kind === 'subgraph').length,
    },
  };
}

async function getArchitectureTarget(input: { projectId: string; architectureId?: string | null }) {
  if (input.architectureId) {
    return prisma.architecture.findFirst({
      where: { id: input.architectureId, projectId: input.projectId },
      include: { currentVersion: true },
    });
  }

  return prisma.architecture.findFirst({
    where: { projectId: input.projectId },
    include: { currentVersion: true },
    orderBy: { updatedAt: 'desc' },
  });
}

export async function createArchitectureWorkspace(input: {
  projectId: string;
  userId?: string | null;
  title: string;
  diagramType?: string | null;
  diagramMermaid?: string | null;
  starterTemplate?: 'blank' | 'starter' | null;
  decisionOverview?: string | null;
  status?: string | null;
}) {
  const diagramType = input.diagramType ?? 'system';
  const diagramMermaid = input.diagramMermaid ?? (input.starterTemplate === 'starter' ? getArchitectureStarterTemplate(diagramType) : '');

  const architecture = await prisma.architecture.create({
    data: {
      projectId: input.projectId,
      title: input.title,
      diagramType,
      diagramMermaid,
      decisionOverview: input.decisionOverview ?? 'Pending architecture authoring',
      status: input.status ?? 'DRAFT',
    },
  });

  return persistArchitectureVersion({
    projectId: input.projectId,
    architectureId: architecture.id,
    userId: input.userId ?? null,
    title: architecture.title,
    diagramType: architecture.diagramType,
    diagramMermaid: architecture.diagramMermaid,
    decisionOverview: architecture.decisionOverview,
    status: architecture.status,
    changeSummary: architecture.diagramMermaid.trim() ? 'Initial architecture workspace seed from starter template' : 'Initial blank architecture workspace',
  });
}

export async function ensureArchitectureWorkspace(projectId: string, userId?: string | null, architectureId?: string | null) {
  let architecture = await getArchitectureTarget({ projectId, architectureId });

  if (!architecture) {
    const created = await createArchitectureWorkspace({
      projectId,
      userId: userId ?? null,
      title: 'Architecture Workspace',
      diagramType: 'system',
      starterTemplate: 'blank',
      decisionOverview: 'Blank architecture workspace',
      status: 'DRAFT',
    });

    return created.architecture;
  }

  if (architecture.currentVersion) {
    return architecture;
  }

  const created = await persistArchitectureVersion({
    projectId,
    architectureId: architecture.id,
    userId: userId ?? null,
    title: architecture.title,
    diagramType: architecture.diagramType,
    diagramMermaid: architecture.diagramMermaid ?? '',
    decisionOverview: architecture.decisionOverview ?? 'Blank architecture workspace',
    status: architecture.status ?? 'DRAFT',
    changeSummary: 'Seeded missing architecture current version',
  });

  return created.architecture;
}

export async function persistArchitectureVersion(input: {
  projectId: string;
  architectureId?: string | null;
  userId?: string | null;
  title?: string | null;
  diagramType?: string | null;
  diagramMermaid: string;
  decisionOverview?: string | null;
  status?: string | null;
  changeSummary?: string | null;
}) {
  const existingArchitecture = await getArchitectureTarget({
    projectId: input.projectId,
    architectureId: input.architectureId ?? null,
  });

  const graph = extractArchitectureGraph(input.diagramMermaid);

  const architecture = existingArchitecture
    ? existingArchitecture
    : await prisma.architecture.create({
        data: {
          projectId: input.projectId,
          title: input.title ?? 'Architecture Workspace',
          diagramType: input.diagramType ?? 'system',
          diagramMermaid: input.diagramMermaid,
          decisionOverview: input.decisionOverview ?? 'Pending architecture authoring',
          status: input.status ?? 'DRAFT',
        },
        include: { currentVersion: true },
      });

  const previousVersionNumber = existingArchitecture?.currentVersion?.versionNumber ?? existingArchitecture?.version ?? 0;
  const nextVersionNumber = previousVersionNumber + 1;

  const result = await prisma.$transaction(async (tx) => {
    const version = await tx.architectureVersion.create({
      data: {
        architectureId: architecture.id,
        projectId: input.projectId,
        versionNumber: nextVersionNumber,
        status: input.status ?? architecture.status,
        diagramMermaid: input.diagramMermaid,
        decisionOverview: input.decisionOverview ?? architecture.decisionOverview,
        changeSummary: input.changeSummary ?? null,
        sourceJson: {
          parseStatus: graph.parseStatus,
          renderStatus: graph.renderStatus,
          summary: graph.summary,
        },
        createdByUserId: input.userId ?? null,
      },
    });

    const createdElements = await Promise.all(
      graph.elements.map((element) =>
        tx.architectureElement.create({
          data: {
            projectId: input.projectId,
            architectureVersionId: version.id,
            key: element.key,
            name: element.name,
            kind: element.kind,
            description: element.description ?? null,
            metadataJson: (element.metadataJson ?? undefined) as any,
          },
        }),
      ),
    );

    const elementIdByKey = new Map(createdElements.map((element) => [element.key, element.id]));

    await Promise.all(
      graph.relationships
        .filter((relationship) => elementIdByKey.has(relationship.sourceKey) && elementIdByKey.has(relationship.targetKey))
        .map((relationship) =>
          tx.architectureRelationship.create({
            data: {
              projectId: input.projectId,
              architectureVersionId: version.id,
              sourceElementId: elementIdByKey.get(relationship.sourceKey)!,
              targetElementId: elementIdByKey.get(relationship.targetKey)!,
              kind: relationship.kind,
              description: relationship.description ?? null,
              metadataJson: (relationship.metadataJson ?? undefined) as any,
            },
          }),
        ),
    );

    const updatedArchitecture = await tx.architecture.update({
      where: { id: architecture.id },
      data: {
        title: input.title ?? architecture.title,
        diagramType: input.diagramType ?? architecture.diagramType,
        diagramMermaid: input.diagramMermaid,
        decisionOverview: input.decisionOverview ?? architecture.decisionOverview,
        status: input.status ?? architecture.status,
        version: nextVersionNumber,
        currentVersionId: version.id,
      },
      include: {
        currentVersion: true,
      },
    });

    return { architecture: updatedArchitecture, version };
  });

  return result;
}

export async function listArchitectureWorkspaces(projectId: string) {
  const architectures = await prisma.architecture.findMany({
    where: { projectId },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
  });

  return architectures.map((architecture) => ({
    id: architecture.id,
    projectId: architecture.projectId,
    title: architecture.title,
    diagramType: architecture.diagramType,
    status: architecture.status,
    version: architecture.version,
    currentVersionId: architecture.currentVersionId,
    decisionOverview: architecture.decisionOverview ?? null,
    diagramPreview: architecture.diagramMermaid.slice(0, 240),
    createdAt: toIsoString(architecture.createdAt),
    updatedAt: toIsoString(architecture.updatedAt),
  }));
}

export async function updateArchitectureWorkspace(input: {
  projectId: string;
  architectureId: string;
  title?: string | null;
  diagramType?: string | null;
  decisionOverview?: string | null;
  status?: string | null;
}) {
  const existing = await prisma.architecture.findFirst({
    where: { id: input.architectureId, projectId: input.projectId },
    select: { id: true },
  });

  if (!existing) {
    throw new Error('Architecture workspace not found');
  }

  const architecture = await prisma.architecture.update({
    where: { id: existing.id },
    data: {
      title: input.title ?? undefined,
      diagramType: input.diagramType ?? undefined,
      decisionOverview: input.decisionOverview ?? undefined,
      status: input.status ?? undefined,
    },
    include: {
      currentVersion: true,
    },
  });

  return architecture;
}

export async function deleteArchitectureWorkspace(input: { projectId: string; architectureId: string }) {
  const existing = await prisma.architecture.findFirst({
    where: { id: input.architectureId, projectId: input.projectId },
    select: { id: true },
  });

  if (!existing) {
    throw new Error('Architecture workspace not found');
  }

  return prisma.architecture.delete({
    where: { id: existing.id },
  });
}

export async function listArchitectureVersions(projectId: string, architectureId?: string | null) {
  const architecture = await ensureArchitectureWorkspace(projectId, undefined, architectureId);
  const versions = await prisma.architectureVersion.findMany({
    where: { projectId, architectureId: architecture.id },
    orderBy: [{ versionNumber: 'desc' }, { createdAt: 'desc' }],
    include: {
      elements: true,
      relationships: true,
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return versions.map((version) => ({
    id: version.id,
    architectureId: version.architectureId,
    projectId: version.projectId,
    versionNumber: version.versionNumber,
    status: version.status,
    diagramMermaid: version.diagramMermaid ?? '',
    decisionOverview: version.decisionOverview ?? null,
    changeSummary: version.changeSummary ?? null,
    parseStatus: (version.sourceJson as Record<string, unknown> | null)?.parseStatus ?? null,
    renderStatus: (version.sourceJson as Record<string, unknown> | null)?.renderStatus ?? null,
    elementCount: version.elements.length,
    relationshipCount: version.relationships.length,
    createdAt: toIsoString(version.createdAt),
    updatedAt: toIsoString(version.updatedAt),
    createdBy: version.createdBy
      ? {
          id: version.createdBy.id,
          name: version.createdBy.name,
          email: version.createdBy.email,
        }
      : null,
  }));
}

export async function loadArchitectureGraph(projectId: string, versionId?: string | null, architectureId?: string | null) {
  const architecture = await ensureArchitectureWorkspace(projectId, undefined, architectureId);
  const version = versionId
    ? await prisma.architectureVersion.findFirst({
        where: { id: versionId, projectId, architectureId: architecture.id },
      })
    : architecture.currentVersion;

  if (!version) {
    return null;
  }

  const [elements, relationships] = await Promise.all([
    prisma.architectureElement.findMany({
      where: { projectId, architectureVersionId: version.id },
      orderBy: [{ kind: 'asc' }, { key: 'asc' }],
    }),
    prisma.architectureRelationship.findMany({
      where: { projectId, architectureVersionId: version.id },
      orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }],
    }),
  ]);

  return {
    architecture: {
      id: architecture.id,
      projectId: architecture.projectId,
      title: architecture.title,
      diagramType: architecture.diagramType,
      status: architecture.status,
      version: architecture.version,
      currentVersionId: architecture.currentVersionId,
      decisionOverview: architecture.decisionOverview,
      diagramMermaid: architecture.diagramMermaid,
      createdAt: toIsoString(architecture.createdAt),
      updatedAt: toIsoString(architecture.updatedAt),
    },
    version: {
      id: version.id,
      architectureId: version.architectureId,
      projectId: version.projectId,
      versionNumber: version.versionNumber,
      status: version.status,
      diagramMermaid: version.diagramMermaid ?? architecture.diagramMermaid,
      decisionOverview: version.decisionOverview ?? architecture.decisionOverview,
      changeSummary: version.changeSummary ?? null,
      parseStatus: (version.sourceJson as Record<string, unknown> | null)?.parseStatus ?? null,
      renderStatus: (version.sourceJson as Record<string, unknown> | null)?.renderStatus ?? null,
      createdAt: toIsoString(version.createdAt),
      updatedAt: toIsoString(version.updatedAt),
    },
    graph: {
      elements: elements.map((element) => ({
        id: element.id,
        key: element.key,
        name: element.name,
        kind: element.kind,
        description: element.description ?? null,
        metadataJson: element.metadataJson ?? null,
      })),
      relationships: relationships.map((relationship) => ({
        id: relationship.id,
        sourceElementId: relationship.sourceElementId,
        targetElementId: relationship.targetElementId,
        kind: relationship.kind,
        description: relationship.description ?? null,
        metadataJson: relationship.metadataJson ?? null,
      })),
    },
  };
}
