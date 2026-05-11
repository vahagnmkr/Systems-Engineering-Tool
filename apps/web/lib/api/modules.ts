import { z } from 'zod';

export const requirementStatusSchema = z.enum(['DRAFT', 'REVIEWED', 'APPROVED']);
export const testCaseStatusSchema = z.enum(['DRAFT', 'READY', 'EXECUTED', 'PASSED', 'FAILED']);
export const riskStatusSchema = z.enum(['OPEN', 'MITIGATED', 'CLOSED']);
export const riskCategorySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const createRequirementSchema = z.object({
  text: z.string().trim().min(1).max(10000),
  categoryId: z.string().uuid().optional(),
  runAnalysis: z.boolean().optional(),
});

export const updateRequirementSchema = z.object({
  text: z.string().trim().min(1).max(10000).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  status: requirementStatusSchema.optional(),
  lifecycleState: z
    .enum([
      'DRAFT',
      'ANALYZED',
      'NEEDS_CLARIFICATION',
      'READY_FOR_REVIEW',
      'REVIEWED',
      'ACCEPTED',
      'BASELINED',
      'CHANGED_AFTER_BASELINE',
      'VERIFICATION_LINKED',
      'VERIFIED',
    ])
    .optional(),
  baselineLabel: z.string().trim().max(255).optional(),
  changeReason: z.string().trim().max(2000).optional(),
  riskFlagged: z.boolean().optional(),
});

export const updateArchitectureSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  diagramType: z.string().trim().min(1).max(100).optional(),
  diagramMermaid: z.string().trim().max(20000).optional(),
  decisionOverview: z.string().trim().max(10000).optional(),
  status: z.string().trim().min(1).max(255).optional(),
  changeSummary: z.string().trim().max(2000).optional(),
});

export const createArchitectureWorkspaceSchema = z.object({
  title: z.string().trim().min(1).max(255),
  diagramType: z.string().trim().min(1).max(100).default('system').optional(),
  diagramMermaid: z.string().trim().max(20000).optional(),
  starterTemplate: z.enum(['blank', 'starter']).optional(),
  decisionOverview: z.string().trim().max(10000).optional(),
  status: z.string().trim().min(1).max(255).optional(),
});

export const createTestCaseSchema = z.object({
  title: z.string().trim().min(1).max(255),
  procedure: z.string().trim().min(1).max(10000),
  verificationCriteria: z.string().trim().min(1).max(10000),
});

export const updateTestCaseSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  procedure: z.string().trim().min(1).max(10000).optional(),
  verificationCriteria: z.string().trim().min(1).max(10000).optional(),
  status: testCaseStatusSchema.optional(),
  resultNotes: z.string().trim().max(10000).optional(),
});

export const createRiskSchema = z.object({
  sourceRequirementId: z.string().uuid().nullable().optional(),
  likelihood: z.number().int().min(1).max(4),
  consequence: z.number().int().min(1).max(4),
  riskLevel: z.string().trim().min(1).max(255),
  riskCategory: riskCategorySchema,
  mitigations: z.array(z.string().trim().min(1).max(1000)).min(1).max(10),
  status: riskStatusSchema.optional(),
});

export const updateRiskSchema = z.object({
  status: riskStatusSchema.optional(),
  riskCategory: riskCategorySchema.optional(),
  riskLevel: z.string().trim().min(1).max(255).optional(),
  likelihood: z.number().int().min(1).max(4).optional(),
  consequence: z.number().int().min(1).max(4).optional(),
  mitigations: z.array(z.string().trim().min(1).max(1000)).min(1).max(10).optional(),
});

export const assistantMessageSchema = z.object({
  message: z.string().trim().min(1).max(10000),
});

export const knowledgeSourceSetSchema = z.object({
  sourceSetId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(255),
  draftGoal: z.string().trim().max(4000).optional().default(''),
  focusArea: z.string().trim().max(4000).optional().default(''),
  documentIds: z.array(z.string().uuid()).max(100),
});

export const knowledgeDraftRequestSchema = z.object({
  sourceSetId: z.string().uuid(),
  brief: z.string().trim().min(1).max(4000),
  focusArea: z.string().trim().max(4000).optional().default(''),
  candidateCount: z.number().int().min(1).max(8).optional().default(4),
});

export const knowledgeDraftUpdateSchema = z.object({
  text: z.string().trim().min(1).max(10000),
});

export const knowledgeDraftAcceptSchema = z.object({
  text: z.string().trim().min(1).max(10000).optional(),
  categoryId: z.string().uuid().optional(),
});

export const requirementBuilderSourceSetSchema = knowledgeSourceSetSchema;
export const requirementBuilderDraftRequestSchema = knowledgeDraftRequestSchema;
export const requirementBuilderDraftUpdateSchema = knowledgeDraftUpdateSchema;
export const requirementBuilderDraftAcceptSchema = knowledgeDraftAcceptSchema;

export type RequirementRecord = {
  id: string;
  projectId: string;
  displayId?: string | null;
  category?: {
    id: string;
    name: string;
    number: number;
  } | null;
  text: string;
  score: number | null;
  scoreBreakdown: Record<string, unknown> | null;
  suggestedRewrite: string | null;
  status: 'DRAFT' | 'REVIEWED' | 'APPROVED';
  riskFlagged: boolean;
  ownerId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type ArchitectureRecord = {
  id: string;
  projectId: string;
  title: string;
  diagramType: string;
  diagramMermaid: string;
  decisionOverview: string | null;
  status: string;
  version: number;
  currentVersionId?: string | null;
  currentVersion?: ArchitectureVersionRecord | null;
  createdAt: string;
  updatedAt: string;
};

export type ArchitectureWorkspaceSummaryRecord = {
  id: string;
  projectId: string;
  title: string;
  diagramType: string;
  status: string;
  version: number;
  currentVersionId?: string | null;
  decisionOverview: string | null;
  diagramPreview: string;
  createdAt: string;
  updatedAt: string;
};

export type ArchitectureVersionRecord = {
  id: string;
  architectureId: string;
  projectId: string;
  versionNumber: number;
  status: string;
  diagramMermaid: string;
  decisionOverview: string | null;
  changeSummary: string | null;
  parseStatus?: string | null;
  renderStatus?: string | null;
  elementCount?: number;
  relationshipCount?: number;
  createdAt: string;
  updatedAt: string;
  createdBy?: {
    id: string;
    name: string | null;
    email: string;
  } | null;
};

export type ArchitectureElementRecord = {
  id: string;
  key: string;
  name: string;
  kind: string;
  description: string | null;
  metadataJson?: Record<string, unknown> | null;
};

export type ArchitectureRelationshipRecord = {
  id: string;
  sourceElementId: string;
  targetElementId: string;
  kind: string;
  description: string | null;
  metadataJson?: Record<string, unknown> | null;
};

export type ArchitectureGraphRecord = {
  architecture: ArchitectureRecord;
  version: ArchitectureVersionRecord;
  graph: {
    elements: ArchitectureElementRecord[];
    relationships: ArchitectureRelationshipRecord[];
  };
};

export type ArchitectureAnalysisRecord = {
  id: string;
  projectId: string;
  architectureId: string;
  architectureVersionId: string | null;
  analysisType: string;
  status: string;
  summary: string | null;
  findings: Array<{
    title: string;
    severity: 'info' | 'warning' | 'error';
    detail: string;
    elementKeys: string[];
  }> | null;
  recommendations: Array<{
    title: string;
    priority: 'low' | 'medium' | 'high';
    detail: string;
    elementKeys: string[];
  }> | null;
  provider: string | null;
  model: string | null;
  usage?: {
    input?: number;
    output?: number;
    reasoning?: number;
    cacheCreation?: number;
    cacheRead?: number;
    total?: number;
  } | null;
  estimatedCostUsd?: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  requirementCandidates: Array<{
    id: string;
    requirementId?: string | null;
    candidateKey: string;
    kind: string;
    name: string;
    description: string | null;
    rationale: string | null;
    confidence: number | null;
    metadataJson?: Record<string, unknown> | null;
  }>;
  version?: {
    id: string;
    versionNumber: number;
    status: string;
  } | null;
};

export type TestCaseRecord = {
  id: string;
  projectId: string;
  title: string;
  procedure: string;
  verificationCriteria: string;
  status: 'DRAFT' | 'READY' | 'EXECUTED' | 'PASSED' | 'FAILED';
  executedAt: string | null;
  resultNotes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type RiskRecord = {
  id: string;
  projectId: string;
  sourceRequirementId: string | null;
  likelihood: number;
  consequence: number;
  riskLevel: string;
  riskCategory: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  mitigations: string[];
  status: 'OPEN' | 'MITIGATED' | 'CLOSED';
};

export type AssistantMessageRecord = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  model?: string;
  provider?: string;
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

export type KnowledgeDocumentRecord = {
  id: string;
  projectId: string;
  filename: string;
  moduleScope: 'PROJECT' | 'REQUIREMENTS' | 'ARCHITECTURE' | 'VERIFICATION' | 'RISK';
  indexed: boolean;
  chunkCount: number;
  extractionSummary: string;
  createdAt: string;
};

export type KnowledgeDraftCitationRecord = {
  documentId: string;
  filename: string;
  chunkId: string;
  chunkIndex: number;
  excerpt: string;
};

export type KnowledgeSourceSetRecord = {
  id: string;
  projectId: string;
  name: string;
  draftGoal: string;
  focusArea: string;
  documentIds: string[];
  documentCount: number;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeDraftRecord = {
  id: string;
  projectId: string;
  sourceSetId: string;
  title: string;
  text: string;
  rationale: string;
  citations: KnowledgeDraftCitationRecord[];
  ordinal: number;
  acceptedRequirementId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeWorkspaceRecord = {
  projectId: string;
  documents: KnowledgeDocumentRecord[];
  sourceSets: KnowledgeSourceSetRecord[];
  activeSourceSet: KnowledgeSourceSetRecord | null;
  drafts: KnowledgeDraftRecord[];
  acceptedDrafts: KnowledgeDraftRecord[];
  documentSummary: {
    total: number;
    indexed: number;
  };
};

export type ProjectDiagnosticRecord = {
  id: string;
  severity: 'info' | 'warning' | 'error';
  category: 'project' | 'requirements' | 'traceability' | 'analysis' | 'runtime' | 'documents' | 'consistency';
  title: string;
  message: string;
  entityIds?: string[];
};

export const sempDocumentStatusSchema = z.enum(['DRAFT', 'IN_REVIEW', 'APPROVED', 'ARCHIVED']);
export const sempSectionStatusSchema = z.enum([
  'NOT_STARTED',
  'IN_PROGRESS',
  'READY_FOR_REVIEW',
  'REVIEWED',
  'APPROVED',
  'BLOCKED',
]);

export const createOrUpdateSempWorkspaceSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  versionLabel: z.string().trim().max(100).optional(),
  summary: z.string().trim().max(10000).optional(),
  status: sempDocumentStatusSchema.optional(),
  metadataJson: z.record(z.string(), z.unknown()).optional(),
});

export const updateSempSectionSchema = z.object({
  status: sempSectionStatusSchema.optional(),
  contentMarkdown: z.string().trim().max(100000).nullable().optional(),
  generatedMarkdown: z.string().trim().max(100000).nullable().optional(),
  isLocked: z.boolean().optional(),
  metadataJson: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const updateSempInputProfileSchema = z.object({
  dataJson: z.record(z.string(), z.unknown()).nullable().optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
});

export const generateSempSectionDraftSchema = z.object({
  mode: z.enum(['generate', 'regenerate']).optional(),
});

export const updateSempArtifactSchema = z.object({
  status: z.string().trim().min(1).max(100).optional(),
  contentJson: z.record(z.string(), z.unknown()).nullable().optional(),
  contentMarkdown: z.string().trim().max(100000).nullable().optional(),
});

export type SempInputProfileRecord = {
  id: string;
  slug: string;
  label: string;
  status: string;
  completionPercent: number;
  notes: string | null;
  dataJson: Record<string, unknown> | null;
  schema?: {
    slug: string;
    label: string;
    description: string;
    groups: Array<{
      key: string;
      title: string;
      description?: string;
      fields: Array<{
        key: string;
        label: string;
        kind: 'text' | 'textarea';
        placeholder?: string;
        helpText?: string;
        required?: boolean;
      }>;
    }>;
  } | null;
  fieldCount: number;
  completedFieldCount: number;
  missingFields: string[];
  createdAt: string;
  updatedAt: string;
};

export type SempEvidenceSourceRecord = {
  key: string;
  label: string;
  status: 'available' | 'partial' | 'missing';
  summary: string;
  count?: number | null;
  details?: string[];
};

export type SempSectionGapRecord = {
  id: string;
  category:
    | 'document_control'
    | 'project_context'
    | 'customer_alignment'
    | 'technical_baseline'
    | 'verification'
    | 'risk'
    | 'lifecycle'
    | 'organization'
    | 'process'
    | 'configuration'
    | 'staffing'
    | 'compliance'
    | 'content';
  severity: 'blocking' | 'partial' | 'advisory';
  title: string;
  detail: string;
  sourceKey?: string;
  sourceLabel?: string;
  recommendedProfileSlug?: string | null;
  recommendedProfileLabel?: string | null;
  questions: string[];
};

export type SempDraftRecord = {
  mode: 'deterministic-v1';
  generatedAt: string;
  confidence: number;
  missingInputs: string[];
  warnings: string[];
  evidenceUsed: SempEvidenceSourceRecord[];
};

export type SempSectionRecord = {
  id: string;
  documentId: string;
  projectId: string;
  sectionKey: string;
  title: string;
  ordinal: number;
  kind: 'front_matter' | 'section' | 'appendix';
  generationPolicy: 'auto' | 'assisted' | 'input_required';
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY_FOR_REVIEW' | 'REVIEWED' | 'APPROVED' | 'BLOCKED';
  contentMarkdown: string | null;
  generatedMarkdown: string | null;
  guidanceMarkdown: string | null;
  readinessScore: number | null;
  readinessState: 'ready' | 'partial' | 'blocked';
  readinessLabel: 'can_generate_now' | 'partial_generation' | 'blocked' | 'not_applicable';
  readinessReason: string;
  blockingReasons: string[];
  nextQuestions: string[];
  gaps: SempSectionGapRecord[];
  confidenceScore: number | null;
  isLocked: boolean;
  requiredInputs: string[];
  inputProfiles: string[];
  evidence:
    | {
        summary: string;
        sources: SempEvidenceSourceRecord[];
        contentStatus: 'available' | 'missing';
      }
    | null;
  drafting: SempDraftRecord | null;
  warnings: string[];
  missingInputPrompts: string[];
  recommendedProfileSlugs: string[];
  metadata: Record<string, unknown> | null;
  description: string;
  createdAt: string;
  updatedAt: string;
  lastAnalyzedAt: string | null;
  lastEditedAt: string | null;
};

export type SempReviewFindingRecord = {
  id: string;
  severity: 'INFO' | 'WARNING' | 'ERROR';
  status: 'OPEN' | 'RESOLVED' | 'ACCEPTED';
  category: string;
  title: string;
  detail: string;
  recommendation: string | null;
  sectionId: string | null;
  analysisRunId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

export type SempArtifactRecord = {
  id: string;
  projectId: string;
  documentId: string;
  sectionId: string | null;
  artifactKey: string;
  name: string;
  type: 'MATRIX' | 'REGISTER' | 'TABLE' | 'APPENDIX' | 'NOTE';
  status: string;
  description: string;
  contentJson: {
    artifactKey: string;
    kind: 'matrix' | 'register' | 'table';
    columns: Array<{ key: string; label: string }>;
    rows: Array<Record<string, string>>;
    notes?: string[];
    summary?: {
      headline: string;
      stats: Array<{ label: string; value: string }>;
    };
  } | null;
  contentMarkdown: string | null;
  generatedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SempWorkspaceRecord = {
  document: {
    id: string;
    projectId: string;
    title: string;
    versionLabel: string | null;
    summary: string | null;
    templateVersion: string;
    status: 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'ARCHIVED';
    readinessScore: number | null;
    createdAt: string;
    updatedAt: string;
  };
  sections: SempSectionRecord[];
  artifacts: SempArtifactRecord[];
  inputProfiles: SempInputProfileRecord[];
  reviewFindings: SempReviewFindingRecord[];
  summary: {
    totalSections: number;
    completedSections: number;
    blockedSections: number;
    readyForReviewSections: number;
    appendixCount: number;
    readySections: number;
    partialSections: number;
    blockedReadinessSections: number;
    artifactCount: number;
    missingInputPrompts: string[];
  };
};
