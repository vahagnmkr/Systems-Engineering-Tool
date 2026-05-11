import { prisma } from '@se-platform/database';
import { buildProjectContext } from '../context/project-context';
import { analyzeWithCodex } from '../providers/openai/codex-sdk-provider';
import { getDefaultModelForSubagent, snapshotUsage } from '../providers';
import type { BillableModelId } from '../providers/usage-tracker';

const architectureAnalysisResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['info', 'warning', 'error'] },
          detail: { type: 'string' },
          elementKeys: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['title', 'severity', 'detail', 'elementKeys'],
      },
    },
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          title: { type: 'string' },
          priority: { type: 'string', enum: ['low', 'medium', 'high'] },
          detail: { type: 'string' },
          elementKeys: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['title', 'priority', 'detail', 'elementKeys'],
      },
    },
    requirementCandidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          candidateKey: { type: 'string' },
          kind: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          rationale: { type: 'string' },
          confidence: { type: 'number' },
          tracedElementKeys: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['candidateKey', 'kind', 'name', 'description', 'rationale', 'confidence', 'tracedElementKeys'],
      },
    },
  },
  required: ['summary', 'findings', 'recommendations', 'requirementCandidates'],
} as const;

type ArchitectureAnalysisOutput = {
  summary: string;
  findings: Array<{
    title: string;
    severity: 'info' | 'warning' | 'error';
    detail: string;
    elementKeys: string[];
  }>;
  recommendations: Array<{
    title: string;
    priority: 'low' | 'medium' | 'high';
    detail: string;
    elementKeys: string[];
  }>;
  requirementCandidates: Array<{
    candidateKey: string;
    kind: string;
    name: string;
    description: string;
    rationale: string;
    confidence: number;
    tracedElementKeys: string[];
  }>;
};

function normalizeCandidateKey(projectId: string, key: string, index: number) {
  const normalized = key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${projectId.slice(0, 8)}-${normalized || `candidate-${index + 1}`}`;
}

export async function listArchitectureAnalyses(projectId: string, architectureId?: string | null) {
  const analyses = await prisma.architectureAnalysis.findMany({
    where: { projectId, ...(architectureId ? { architectureId } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: {
      architectureVersion: true,
      requirementCandidates: true,
      job: true,
      createdBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return analyses.map((analysis) => ({
    id: analysis.id,
    projectId: analysis.projectId,
    architectureId: analysis.architectureId,
    architectureVersionId: analysis.architectureVersionId,
    analysisType: analysis.analysisType,
    status: analysis.status,
    summary: analysis.summary,
    findings: analysis.findingsJson,
    recommendations: analysis.recommendationsJson,
    provider: analysis.provider,
    model: analysis.model,
    createdAt: analysis.createdAt.toISOString(),
    updatedAt: analysis.updatedAt.toISOString(),
    completedAt: analysis.completedAt?.toISOString() ?? null,
    usage: (analysis.job?.resultJson as Record<string, unknown> | null)?.usage ?? null,
    estimatedCostUsd: (analysis.job?.resultJson as Record<string, unknown> | null)?.estimatedCostUsd ?? null,
    requirementCandidates: analysis.requirementCandidates.map((candidate) => ({
      id: candidate.id,
      requirementId: candidate.requirementId,
      candidateKey: candidate.candidateKey,
      kind: candidate.kind,
      name: candidate.name,
      description: candidate.description,
      rationale: candidate.rationale,
      confidence: candidate.confidence,
      metadataJson: candidate.metadataJson,
    })),
    version: analysis.architectureVersion
      ? {
          id: analysis.architectureVersion.id,
          versionNumber: analysis.architectureVersion.versionNumber,
          status: analysis.architectureVersion.status,
        }
      : null,
    createdBy: analysis.createdBy,
  }));
}

export async function runArchitectureAnalysis(input: { projectId: string; userId: string; architectureId?: string | null }) {
  const [architecture, projectContext] = await Promise.all([
    prisma.architecture.findFirst({
      where: { projectId: input.projectId, ...(input.architectureId ? { id: input.architectureId } : {}) },
      include: { currentVersion: true },
      orderBy: { updatedAt: 'desc' },
    }),
    buildProjectContext({ projectId: input.projectId }),
  ]);

  if (!architecture?.currentVersion || !projectContext) {
    throw new Error('Architecture workspace is not ready for analysis');
  }

  const currentVersion = architecture.currentVersion;

  const [elements, relationships, requirements] = await Promise.all([
    prisma.architectureElement.findMany({
      where: { projectId: input.projectId, architectureVersionId: currentVersion.id },
      orderBy: [{ kind: 'asc' }, { key: 'asc' }],
      select: {
        id: true,
        key: true,
        name: true,
        kind: true,
        description: true,
      },
    }),
    prisma.architectureRelationship.findMany({
      where: { projectId: input.projectId, architectureVersionId: currentVersion.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        kind: true,
        description: true,
        sourceElement: { select: { key: true, name: true } },
        targetElement: { select: { key: true, name: true } },
      },
    }),
    prisma.requirement.findMany({
      where: { projectId: input.projectId },
      orderBy: { updatedAt: 'desc' },
      take: 30,
      select: {
        id: true,
        text: true,
        lifecycleState: true,
        score: true,
        architectureLinks: {
          select: {
            architectureElement: {
              select: {
                key: true,
                name: true,
              },
            },
          },
        },
      },
    }),
  ]);

  const model = getDefaultModelForSubagent('orchestrator', 'openai') as BillableModelId;

  const job = await prisma.analysisJob.create({
    data: {
      projectId: input.projectId,
      architectureId: architecture.id,
      architectureVersionId: currentVersion.id,
      jobType: 'ARCHITECTURE_ANALYSIS',
      status: 'RUNNING',
      requestedByUserId: input.userId,
      provider: 'openai',
      model,
      attempts: 1,
      startedAt: new Date(),
    },
  });

  const analysis = await prisma.architectureAnalysis.create({
    data: {
      projectId: input.projectId,
      architectureId: architecture.id,
      architectureVersionId: currentVersion.id,
      analysisType: 'ARCHITECTURE_REVIEW',
      status: 'RUNNING',
      provider: 'openai',
      model,
      createdByUserId: input.userId,
      jobId: job.id,
    },
  });

  try {
    const systemPrompt = [
      'You are the SE Platform architecture analysis engine.',
      'Use OpenAI GPT through Codex OAuth behavior.',
      'Analyze the saved Mermaid architecture as a systems engineering architecture artifact.',
      'Be concrete and critical, do not flatter the draft.',
      'Return only the structured JSON requested by the schema.',
      'Use the provided element keys when attaching findings and recommendations to specific architecture parts.',
      'Generate requirement candidates only when the architecture clearly implies missing verifiable requirements.',
    ].join('\n');

    const userMessage = JSON.stringify(
      {
        architecture: {
          id: architecture.id,
          versionId: currentVersion.id,
          versionNumber: currentVersion.versionNumber,
          status: currentVersion.status,
          decisionOverview: currentVersion.decisionOverview,
          diagramMermaid: currentVersion.diagramMermaid,
          elements,
          relationships: relationships.map((relationship) => ({
            id: relationship.id,
            kind: relationship.kind,
            description: relationship.description,
            source: relationship.sourceElement,
            target: relationship.targetElement,
          })),
        },
        projectContext,
        requirements: requirements.map((requirement) => ({
          id: requirement.id,
          text: requirement.text,
          lifecycleState: requirement.lifecycleState,
          score: requirement.score,
          linkedArchitectureElements: requirement.architectureLinks.map((link) => link.architectureElement),
        })),
      },
      null,
      2,
    );

    const completion = await analyzeWithCodex({
      userId: input.userId,
      systemPrompt,
      userMessage,
      responseSchema: architectureAnalysisResponseSchema,
    });

    const parsed = JSON.parse(completion.responseText) as ArchitectureAnalysisOutput;
    const usageSnapshot = snapshotUsage(model, completion.usage.usage);

    await prisma.$transaction(async (tx) => {
      await tx.analysisJob.update({
        where: { id: job.id },
        data: {
          status: 'SUCCEEDED',
          completedAt: new Date(),
          resultJson: {
            summary: parsed.summary,
            findings: parsed.findings,
            recommendations: parsed.recommendations,
            usage: usageSnapshot.usage,
            estimatedCostUsd: usageSnapshot.estimatedCostUsd,
          },
        },
      });

      await tx.architectureAnalysis.update({
        where: { id: analysis.id },
        data: {
          status: 'COMPLETED',
          summary: parsed.summary,
          findingsJson: parsed.findings,
          recommendationsJson: parsed.recommendations,
          completedAt: new Date(),
        },
      });

      await tx.architectureRequirementCandidate.deleteMany({
        where: { architectureAnalysisId: analysis.id },
      });

      for (let index = 0; index < parsed.requirementCandidates.length; index += 1) {
        const candidate = parsed.requirementCandidates[index]!;
        await tx.architectureRequirementCandidate.create({
          data: {
            projectId: input.projectId,
            architectureAnalysisId: analysis.id,
            architectureVersionId: currentVersion.id,
            candidateKey: normalizeCandidateKey(input.projectId, candidate.candidateKey, index),
            kind: candidate.kind,
            name: candidate.name,
            description: candidate.description,
            rationale: candidate.rationale,
            confidence: candidate.confidence,
            metadataJson: {
              tracedElementKeys: candidate.tracedElementKeys,
            },
          },
        });
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Architecture analysis failed';

    await prisma.$transaction(async (tx) => {
      await tx.analysisJob.update({
        where: { id: job.id },
        data: {
          status: 'FAILED',
          errorMessage: message,
          completedAt: new Date(),
        },
      });

      await tx.architectureAnalysis.update({
        where: { id: analysis.id },
        data: {
          status: 'FAILED',
          summary: message,
          completedAt: new Date(),
        },
      });
    });

    throw error;
  }

  const latest = await prisma.architectureAnalysis.findUnique({
    where: { id: analysis.id },
    include: {
      requirementCandidates: true,
      job: true,
      architectureVersion: true,
    },
  });

  if (!latest) {
    throw new Error('Architecture analysis record disappeared after completion');
  }

  return {
    id: latest.id,
    projectId: latest.projectId,
    architectureId: latest.architectureId,
    architectureVersionId: latest.architectureVersionId,
    analysisType: latest.analysisType,
    status: latest.status,
    summary: latest.summary,
    findings: latest.findingsJson,
    recommendations: latest.recommendationsJson,
    provider: latest.provider,
    model: latest.model,
    createdAt: latest.createdAt.toISOString(),
    updatedAt: latest.updatedAt.toISOString(),
    completedAt: latest.completedAt?.toISOString() ?? null,
    usage: (latest.job?.resultJson as Record<string, unknown> | null)?.usage ?? null,
    estimatedCostUsd: (latest.job?.resultJson as Record<string, unknown> | null)?.estimatedCostUsd ?? null,
    requirementCandidates: latest.requirementCandidates.map((candidate) => ({
      id: candidate.id,
      requirementId: candidate.requirementId,
      candidateKey: candidate.candidateKey,
      kind: candidate.kind,
      name: candidate.name,
      description: candidate.description,
      rationale: candidate.rationale,
      confidence: candidate.confidence,
      metadataJson: candidate.metadataJson,
    })),
    version: latest.architectureVersion
      ? {
          id: latest.architectureVersion.id,
          versionNumber: latest.architectureVersion.versionNumber,
          status: latest.architectureVersion.status,
        }
      : null,
  };
}
