import { prisma } from '@se-platform/database';
import {
  analyzeRequirementWithWarmCodex,
  getRequirementAnalyzerRuntimeReadiness,
  warmRequirementAnalyzerRuntime,
} from '../providers/openai/codex-sdk-provider';
import { getOpenAIProviderCredentialState } from '../providers/openai/oauth';
import { lintRequirementText, buildFallbackMissingInformation, computeConfidence } from '../agents/requirements/deterministic';
import type { BillableModelId } from '../providers/usage-tracker';

export const REQUIREMENT_ANALYZER_VERSION = 'requirement-compact-v1';
const REQUIREMENT_ANALYZER_MODEL = (process.env.REQUIREMENT_ANALYZER_MODEL?.trim() || 'gpt-5.4') as BillableModelId;

const QUALITY_METRIC_KEYS = ['clear', 'unambiguous', 'complete', 'verifiable', 'correct_structure'] as const;
type QualityMetricKey = (typeof QUALITY_METRIC_KEYS)[number];

type RequirementAnalyzerIssue = {
  code: string;
  severity: 'low' | 'medium' | 'high';
  quote: string;
  message: string;
  metric: QualityMetricKey;
};

export type RequirementAnalyzerResult = {
  requirementId?: string;
  analysis_version: string;
  overall_score: number;
  confidence: 'low' | 'medium' | 'high';
  quality_metrics: Record<QualityMetricKey, number>;
  top_issues: RequirementAnalyzerIssue[];
  rewrite_type: 'final_rewrite';
  suggested_rewrite: string;
  needs_user_inputs: string[];
  provider: 'openai';
  model: string;
  usage?: {
    input: number;
    output: number;
    reasoning: number;
    cacheCreation: number;
    cacheRead: number;
    total: number;
  } | null;
  estimatedCostUsd?: number | null;
};

type RequirementAnalyzerWarmState = {
  available: boolean;
  warmedAt: string | null;
  provider: 'openai';
  model: string;
  binaryAvailable: boolean;
  binaryPath?: string;
  warmSessionCount?: number;
  reason?: string;
};

const REQUIREMENT_ANALYZER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'quality_metrics',
    'top_issues',
    'rewrite_type',
    'suggested_rewrite',
    'needs_user_inputs',
  ],
  properties: {
    quality_metrics: {
      type: 'object',
      additionalProperties: false,
      required: ['clear', 'unambiguous', 'complete', 'verifiable', 'correct_structure'],
      properties: {
        clear: { type: 'number', minimum: 0, maximum: 100 },
        unambiguous: { type: 'number', minimum: 0, maximum: 100 },
        complete: { type: 'number', minimum: 0, maximum: 100 },
        verifiable: { type: 'number', minimum: 0, maximum: 100 },
        correct_structure: { type: 'number', minimum: 0, maximum: 100 },
      },
    },
    top_issues: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'severity', 'quote', 'message', 'metric'],
        properties: {
          code: { type: 'string', maxLength: 40 },
          severity: { type: 'string', enum: ['low', 'medium', 'high'] },
          quote: { type: 'string', maxLength: 80 },
          message: { type: 'string', maxLength: 120 },
          metric: { type: 'string', enum: ['clear', 'unambiguous', 'complete', 'verifiable', 'correct_structure'] },
        },
      },
    },
    rewrite_type: { type: 'string', enum: ['final_rewrite'] },
    suggested_rewrite: { type: 'string', maxLength: 240 },
    needs_user_inputs: { type: 'array', maxItems: 2, items: { type: 'string', maxLength: 120 } },
  },
} as const;

const REQUIREMENT_ANALYZER_SYSTEM_PROMPT = `You are a systems-engineering requirement analyzer for a production web app.

You will receive a short project profile. Treat it as authoritative context for domain, system type, and framework alignment.
Use it to align interpretation, issue detection, terminology, and rewrite quality to the project's industry/domain, system type, and applicable standards or regulations.
Examples: aerospace projects should be analyzed with aerospace-aware systems-engineering judgment, medical-device projects with medical-device-aware systems-engineering judgment.
Use the profile to choose better domain terminology and better requirement framing. Do not invent missing engineering values or make unsupported compliance claims.

If reference document excerpts are provided, treat them as authoritative project knowledge.
Use them to ground terminology, scope, interfaces, operating conditions, constraints, safety assumptions, and verification context.
Do not claim a document says something unless the excerpt supports it.

Apply standards-aligned requirement-quality judgment consistent with mainstream systems-engineering guidance, while following this product house style: accepted rewrites must use exactly "The system shall ...".

Use exactly these visible quality metrics and no others:
- clear: understandable and easy for an engineer to read and interpret
- unambiguous: has one intended meaning and avoids vague, subjective, or multi-interpretation wording
- complete: enough information to understand the obligation properly
- verifiable: supports objective verification with measurable or observable pass/fail criteria
- correct_structure: formal system requirement structure, singular obligation where possible, minimal unnecessary implementation bias, and house-style compliance

Scoring rules:
- score each visible metric from 0 to 100
- overall_score must equal round(clear*0.20 + unambiguous*0.20 + complete*0.20 + verifiable*0.25 + correct_structure*0.15)
- do not use hidden dimensions or hidden scoring

Rewrite rules:
- preserve intent
- never invent missing engineering values
- always use "The system shall ..." in accepted rewrites
- use the project profile to produce a strong, usable, final rewrite sentence, not a template
- always return exactly one rewrite suggestion, never a list of rewrites
- if the source sentence contains multiple obligations, return the single best normalized rewrite for the dominant obligation and use issues to call out the structural problem
- if precise limits or values are missing, choose the strongest defensible high-level obligation using domain-appropriate language rather than placeholders
- the rewrite must be production-usable and final, not a fill-in-the-blank template

Output rules:
- be concise
- no essay explanations
- no duplicate issues in different wording
- return at most 3 issues
- keep each issue message short and direct
- return at most 2 missing-input items
- keep rewrites compact
- quote only the smallest useful problematic text span
- prefer lower confidence over false certainty
- return only valid JSON matching the schema.`;

let lastWarmAtMs: number | null = null;

async function loadReferenceKnowledgeBlock(projectId: string) {
  const latestSourceSet = await prisma.requirementBuilderSourceSet.findFirst({
    where: { projectId },
    orderBy: { updatedAt: 'desc' },
    select: {
      name: true,
      documents: {
        take: 4,
        select: {
          document: {
            select: {
              filename: true,
              chunks: {
                orderBy: { chunkIndex: 'asc' },
                take: 2,
                select: { content: true },
              },
            },
          },
        },
      },
    },
  });

  const sourceSetExcerpts = latestSourceSet?.documents
    .flatMap(({ document }) =>
      document.chunks.map((chunk) => ({
        filename: document.filename,
        content: chunk.content,
      })),
    )
    .filter((entry) => entry.content.trim().length > 0);

  const fallbackExcerpts = sourceSetExcerpts && sourceSetExcerpts.length > 0
    ? []
    : await prisma.documentChunk.findMany({
        where: { projectId },
        orderBy: [{ document: { createdAt: 'desc' } }, { chunkIndex: 'asc' }],
        take: 6,
        select: {
          content: true,
          document: { select: { filename: true } },
        },
      });

  const excerpts = (sourceSetExcerpts && sourceSetExcerpts.length > 0
    ? sourceSetExcerpts
    : fallbackExcerpts.map((chunk) => ({ filename: chunk.document.filename, content: chunk.content })))
    .slice(0, 6)
    .map((entry, index) => `Excerpt ${index + 1} — ${entry.filename}:\n${entry.content.slice(0, 700).trim()}`)
    .filter((entry) => entry.trim().length > 0);

  if (excerpts.length === 0) {
    return 'Reference Knowledge:\nNo uploaded document excerpts were available for this analysis run.';
  }

  const sourceLabel = latestSourceSet?.name ? `Latest knowledge set: ${latestSourceSet.name}` : 'Project document excerpts';
  return `Reference Knowledge (${sourceLabel}):\n${excerpts.join('\n\n')}`;
}

function buildProjectProfileBlock(project: {
  name: string;
  goals: string | null;
  objectives: string | null;
  industryDomain: string | null;
  systemType: string | null;
  applicableStandards: string | null;
}) {
  const lines = [
    `Project Name: ${project.name}`,
    `Goal: ${project.goals?.trim() || 'Not provided'}`,
    `Objective: ${project.objectives?.trim() || 'Not provided'}`,
    `Industry / Domain: ${project.industryDomain?.trim() || 'Not provided'}`,
    `System Type: ${project.systemType?.trim() || 'Not provided'}`,
    `Applicable Standards / Regulations: ${project.applicableStandards?.trim() || 'Not provided'}`,
  ];

  return lines.join('\n');
}

type RequirementProjectProfile = {
  name: string;
  goals: string | null;
  objectives: string | null;
  industryDomain: string | null;
  systemType: string | null;
  applicableStandards: string | null;
};

function roundMetric(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.round(value)))
    : fallback;
}

function computeOverallScore(metrics: Record<QualityMetricKey, number>) {
  return Math.round(metrics.clear * 0.2 + metrics.unambiguous * 0.2 + metrics.complete * 0.2 + metrics.verifiable * 0.25 + metrics.correct_structure * 0.15);
}

function mapFlagToMetric(code: string): QualityMetricKey {
  if (code.includes('vague') || code.includes('pronoun') || code === 'and-or' || code.includes('ambiguous')) return 'unambiguous';
  if (code.includes('measure') || code.includes('units')) return 'verifiable';
  if (code.includes('condition')) return 'complete';
  if (code.includes('implementation')) return 'correct_structure';
  if (code.includes('modal') || code.includes('statement-form') || code.includes('canonical-system-shall') || code.includes('multi-obligation')) return 'correct_structure';
  return 'clear';
}

function dedupeIssues(issues: RequirementAnalyzerIssue[]) {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.metric}:${issue.code}:${issue.quote.toLowerCase()}:${issue.message.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function stripRequirementLead(text: string) {
  return text
    .trim()
    .replace(/^the system shall\s+/i, '')
    .replace(/^system shall\s+/i, '')
    .replace(/^the system\s+/i, '')
    .replace(/^software shall\s+/i, '')
    .replace(/^software\s+/i, '');
}

function containsPlaceholder(text: string) {
  return /\[[^\]]+\]|<[^>]+>/.test(text);
}

function buildProfileAwareFinalRewrite(requirementText: string, profile: RequirementProjectProfile) {
  const domain = `${profile.industryDomain ?? ''} ${profile.systemType ?? ''} ${profile.applicableStandards ?? ''}`.toLowerCase();
  const normalizedText = requirementText.trim();
  const lower = normalizedText.toLowerCase();

  if (domain.includes('aerospace') || domain.includes('flight') || domain.includes('avionics') || domain.includes('autopilot')) {
    if (lower.includes('safe') || lower.includes('safety')) {
      return 'The system shall maintain aircraft controllability throughout intended flight operations and transition to a safe state upon detection of internal faults or out-of-limit conditions.';
    }
    if (lower.includes('log')) {
      return 'The system shall record flight-relevant events needed for operational monitoring, fault investigation, and airworthiness evidence during intended operation.';
    }
  }

  if (domain.includes('medical') || domain.includes('fda') || domain.includes('iec 62304') || domain.includes('iso 13485')) {
    if (lower.includes('safe') || lower.includes('safety')) {
      return 'The system shall perform its intended medical function without creating unacceptable risk and shall transition to a safe state upon detection of hazardous faults or invalid operating conditions.';
    }
  }

  if (lower.includes('safe') || lower.includes('safety')) {
    return 'The system shall operate without entering hazardous behavior during intended operation and shall transition to a safe state upon detection of internal faults or invalid operating conditions.';
  }

  if (lower.includes('log')) {
    return 'The system shall record the events required for operational monitoring, traceability, and fault investigation during intended operation.';
  }

  const stripped = stripRequirementLead(normalizedText).replace(/[.]+$/g, '').trim();
  return stripped.length > 0
    ? `The system shall ${stripped.charAt(0).toLowerCase()}${stripped.slice(1)}.`
    : 'The system shall perform its intended function within the defined operating conditions and transition to a safe state upon detection of internal faults or invalid operating conditions.';
}

function buildFallbackMetrics(requirementText: string) {
  const flags = lintRequirementText(requirementText);
  let clear = 84;
  let unambiguous = 84;
  let complete = 84;
  let verifiable = 84;
  let correctStructure = 84;

  for (const flag of flags) {
    switch (mapFlagToMetric(flag.code)) {
      case 'clear':
        clear = Math.max(0, clear - (flag.severity === 'high' ? 28 : flag.severity === 'medium' ? 18 : 8));
        break;
      case 'complete':
        complete = Math.max(0, complete - (flag.severity === 'high' ? 30 : flag.severity === 'medium' ? 18 : 8));
        break;
      case 'unambiguous':
        unambiguous = Math.max(0, unambiguous - (flag.severity === 'high' ? 30 : flag.severity === 'medium' ? 18 : 8));
        break;
      case 'verifiable':
        verifiable = Math.max(0, verifiable - (flag.severity === 'high' ? 34 : flag.severity === 'medium' ? 20 : 8));
        break;
      case 'correct_structure':
        correctStructure = Math.max(0, correctStructure - (flag.severity === 'high' ? 30 : flag.severity === 'medium' ? 18 : 8));
        break;
    }
  }

  return {
    clear,
    unambiguous,
    complete,
    verifiable,
    correct_structure: correctStructure,
  } satisfies Record<QualityMetricKey, number>;
}

function extractJsonObject(text: string) {
  const fencedMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch?.[1]) return fencedMatch[1];
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end >= start ? text.slice(start, end + 1) : text;
}

function normalizeToSingleRewrite(value: string) {
  const normalized = value
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (normalized.length === 0) {
    return 'The system shall [DEFINED_OBLIGATION] under [OPERATING_CONDITIONS].';
  }

  const firstRequirementLine = normalized.find((line) => /^the system shall\b/i.test(line));
  return firstRequirementLine ?? normalized[0];
}

function normalizeCompactAnalysis(input: unknown, requirementText: string, projectProfile: RequirementProjectProfile): RequirementAnalyzerResult {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const flags = lintRequirementText(requirementText);
  const fallbackMetrics = buildFallbackMetrics(requirementText);
  const qualityMetricsSource = source.quality_metrics && typeof source.quality_metrics === 'object'
    ? (source.quality_metrics as Record<string, unknown>)
    : {};

  const quality_metrics = {
    clear: roundMetric(qualityMetricsSource.clear, fallbackMetrics.clear),
    unambiguous: roundMetric(qualityMetricsSource.unambiguous, fallbackMetrics.unambiguous),
    complete: roundMetric(qualityMetricsSource.complete, fallbackMetrics.complete),
    verifiable: roundMetric(qualityMetricsSource.verifiable, fallbackMetrics.verifiable),
    correct_structure: roundMetric(qualityMetricsSource.correct_structure, fallbackMetrics.correct_structure),
  } satisfies Record<QualityMetricKey, number>;

  const fallbackMissing = buildFallbackMissingInformation(requirementText, flags).map((item) => item.field);
  const top_issues = dedupeIssues(
    Array.isArray(source.top_issues)
      ? (source.top_issues as unknown[])
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map((item) => ({
            code: typeof item.code === 'string' ? item.code : 'issue',
            severity: item.severity === 'low' || item.severity === 'medium' || item.severity === 'high' ? item.severity : 'medium',
            quote: typeof item.quote === 'string' ? item.quote : '',
            message: typeof item.message === 'string' ? item.message : 'Issue detected.',
            metric: item.metric === 'clear' || item.metric === 'unambiguous' || item.metric === 'complete' || item.metric === 'verifiable' || item.metric === 'correct_structure'
              ? item.metric
              : 'clear',
          }))
      : flags.slice(0, 4).map((flag) => ({
          code: flag.code,
          severity: flag.severity,
          quote: flag.matchedText,
          message: flag.explanation,
          metric: mapFlagToMetric(flag.code),
        })),
  ).slice(0, 3);

  const needs_user_inputs = Array.isArray(source.needs_user_inputs)
    ? (source.needs_user_inputs as unknown[]).filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : fallbackMissing;

  const compactNeedsUserInputs = needs_user_inputs.slice(0, 2);
  const modelSuggestedRewrite = Array.isArray(source.suggested_rewrite)
    ? normalizeToSingleRewrite((source.suggested_rewrite as unknown[]).filter((item): item is string => typeof item === 'string' && item.trim().length > 0)[0] ?? '')
    : typeof source.suggested_rewrite === 'string' && source.suggested_rewrite.trim().length > 0
      ? normalizeToSingleRewrite(source.suggested_rewrite.trim())
      : '';

  const suggested_rewrite = modelSuggestedRewrite && !containsPlaceholder(modelSuggestedRewrite)
    ? modelSuggestedRewrite
    : buildProfileAwareFinalRewrite(requirementText, projectProfile);

  const confidence = source.confidence === 'low' || source.confidence === 'medium' || source.confidence === 'high'
    ? source.confidence
    : computeConfidence(flags, buildFallbackMissingInformation(requirementText, flags), top_issues.map((issue) => ({
        characteristic: 'correct',
        severity: issue.severity,
        issue: issue.message,
        quotedText: issue.quote,
        rationale: issue.message,
        sourceType: 'deterministic',
      })));

  return {
    analysis_version: REQUIREMENT_ANALYZER_VERSION,
    overall_score: computeOverallScore(quality_metrics),
    confidence,
    quality_metrics,
    top_issues,
    rewrite_type: 'final_rewrite',
    suggested_rewrite,
    needs_user_inputs: compactNeedsUserInputs,
    provider: 'openai',
    model: REQUIREMENT_ANALYZER_MODEL,
  };
}

export async function warmRequirementAnalyzer(userId: string): Promise<RequirementAnalyzerWarmState> {
  const credentials = await getOpenAIProviderCredentialState(userId);

  if (!credentials?.accessToken) {
    const readiness = await getRequirementAnalyzerRuntimeReadiness();
    return {
      available: false,
      warmedAt: readiness.lastWarmedAt,
      provider: 'openai',
      model: readiness.model,
      binaryAvailable: readiness.binaryAvailable,
      binaryPath: readiness.binaryPath,
      warmSessionCount: readiness.warmSessionCount,
      reason: 'OpenAI Codex OAuth is not connected for this user.',
    };
  }

  const warmed = await warmRequirementAnalyzerRuntime({ userId, model: REQUIREMENT_ANALYZER_MODEL });
  lastWarmAtMs = Date.now();
  return {
    available: warmed.available,
    warmedAt: warmed.lastWarmedAt,
    provider: warmed.provider,
    model: warmed.model,
    binaryAvailable: true,
  };
}

export async function getRequirementAnalyzerWarmState() {
  const readiness = await getRequirementAnalyzerRuntimeReadiness();
  return {
    available: readiness.available,
    warmedAt: readiness.lastWarmedAt,
    provider: readiness.provider,
    model: readiness.model,
    binaryAvailable: readiness.binaryAvailable,
    binaryPath: readiness.binaryPath,
    warmSessionCount: readiness.warmSessionCount,
  };
}

export async function analyzeRequirementCompact(input: { projectId: string; requirementId: string; userId: string }) {
  const requirement = await prisma.requirement.findFirst({
    where: { id: input.requirementId, projectId: input.projectId },
    select: {
      id: true,
      projectId: true,
      text: true,
      version: true,
      project: {
        select: {
          name: true,
          goals: true,
          objectives: true,
          industryDomain: true,
          systemType: true,
          applicableStandards: true,
        },
      },
    },
  });

  if (!requirement) {
    throw new Error('Requirement not found');
  }

  const knowledgeBlock = await loadReferenceKnowledgeBlock(input.projectId);

  const userMessage = [
    `Project Profile:\n${buildProjectProfileBlock(requirement.project)}`,
    knowledgeBlock,
    `Requirement Text:\n${requirement.text}`,
  ].join('\n\n');

  const completion = await analyzeRequirementWithWarmCodex({
    userId: input.userId,
    model: REQUIREMENT_ANALYZER_MODEL,
    systemPrompt: REQUIREMENT_ANALYZER_SYSTEM_PROMPT,
    userMessage,
    responseSchema: REQUIREMENT_ANALYZER_SCHEMA,
  });

  const normalized = normalizeCompactAnalysis(JSON.parse(extractJsonObject(completion.responseText)), requirement.text, requirement.project);
  normalized.requirementId = requirement.id;
  normalized.usage = completion.usage.usage;
  normalized.estimatedCostUsd = completion.usage.estimatedCostUsd;

  const persistedAnalysis: Record<string, unknown> = {
    analysis_version: normalized.analysis_version,
    overall_score: normalized.overall_score,
    confidence: normalized.confidence,
    quality_metrics: normalized.quality_metrics,
    top_issues: normalized.top_issues,
    rewrite_type: normalized.rewrite_type,
    suggested_rewrite: normalized.suggested_rewrite,
    needs_user_inputs: normalized.needs_user_inputs,
    model: normalized.model,
    provider: normalized.provider,
  };
  persistedAnalysis.usage = normalized.usage ?? null;
  persistedAnalysis.estimatedCostUsd = normalized.estimatedCostUsd ?? null;

  const analysisNumber = await prisma.requirementAnalysis.count({ where: { requirementId: requirement.id } });
  const persistedRewrite = normalized.suggested_rewrite;

  await prisma.requirementAnalysis.create({
    data: {
      requirementId: requirement.id,
      projectId: requirement.projectId,
      score: normalized.overall_score,
      scoreBreakdown: persistedAnalysis as any,
      explanation: '',
        suggestedRewrite: persistedRewrite,
        model: normalized.model,
        provider: normalized.provider,
      analysisNumber: analysisNumber + 1,
    },
  });

  await prisma.requirement.update({
    where: { id: requirement.id },
    data: {
      score: normalized.overall_score,
      scoreBreakdown: persistedAnalysis as any,
      suggestedRewrite: persistedRewrite,
      lifecycleState: 'READY_FOR_REVIEW',
      analysisCount: { increment: 1 },
    },
  });

  return normalized;
}
