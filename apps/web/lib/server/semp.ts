import { prisma } from '@se-platform/database';
import { toIsoString } from '@/lib/api/serializers';
import {
  defaultSempInputProfiles,
  sempSectionDefinitions,
  type SempSectionDefinition,
} from '@/lib/semp/section-definitions';
import {
  getGuidedSempInputProfileDefinition,
  getGuidedSempInputProfileFields,
} from '@/lib/semp/input-profiles';
import { ensureSempArtifacts, loadSempArtifacts } from '@/lib/server/semp-artifacts';

function toPrismaJson(value: Record<string, unknown> | string[] | null | undefined) {
  return value as any;
}

function defaultSectionBody(definition: SempSectionDefinition) {
  return [`# ${definition.title}`, '', '_Foundation scaffold. Replace with authored or generated content._'].join('\n');
}

function asRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function isMeaningfulText(value: string | null | undefined) {
  if (!value) {
    return false;
  }

  const normalized = value
    .replace(/[#_*`>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!normalized) {
    return false;
  }

  return !normalized.includes('foundation scaffold. replace with authored or generated content.');
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

type EvidenceSourceStatus = 'available' | 'partial' | 'missing';
type SectionReadinessState = 'ready' | 'partial' | 'blocked';
type GapSeverity = 'blocking' | 'partial' | 'advisory';
type MissingInformationCategory =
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

type InputProfileAnalysis = {
  completionPercent: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY';
  completedFieldCount: number;
  fieldCount: number;
  missingFields: string[];
  missingPrompts: string[];
  dataJson: Record<string, unknown> | null;
};

type EvidenceSource = {
  key: string;
  label: string;
  status: EvidenceSourceStatus;
  summary: string;
  count?: number | null;
  details?: string[];
  missingPrompts?: string[];
};

type SectionGap = {
  id: string;
  category: MissingInformationCategory;
  severity: GapSeverity;
  title: string;
  detail: string;
  sourceKey?: string;
  sourceLabel?: string;
  recommendedProfileSlug?: string | null;
  recommendedProfileLabel?: string | null;
  questions: string[];
};

type SectionAnalysis = {
  readinessState: SectionReadinessState;
  readinessLabel: 'can_generate_now' | 'partial_generation' | 'blocked' | 'not_applicable';
  readinessReason: string;
  readinessScore: number;
  confidenceScore: number;
  blockingReasons: string[];
  missingInputPrompts: string[];
  nextQuestions: string[];
  recommendedProfileSlugs: string[];
  readinessChecklist: string[];
  gaps: SectionGap[];
  evidence: {
    summary: string;
    sources: EvidenceSource[];
    contentStatus: 'available' | 'missing';
  };
};

type WorkspaceAnalysis = {
  inputProfileAnalyses: Map<string, InputProfileAnalysis>;
  sectionAnalyses: Map<string, SectionAnalysis>;
  documentReadinessScore: number;
  summary: {
    readySections: number;
    partialSections: number;
    blockedSections: number;
    missingInputPrompts: string[];
  };
};

async function reconcileSempWorkspace(documentId: string, projectId: string) {
  const existingSections = await prisma.sempSection.findMany({
    where: { documentId },
    select: { sectionKey: true },
  });
  const existingSectionKeys = new Set(existingSections.map((section) => section.sectionKey));
  const missingSections = sempSectionDefinitions.filter((definition) => !existingSectionKeys.has(definition.key));

  if (missingSections.length > 0) {
    await prisma.sempSection.createMany({
      data: missingSections.map((definition) => ({
        documentId,
        projectId,
        sectionKey: definition.key,
        title: definition.title,
        ordinal: definition.ordinal,
        kind: definition.kind,
        generationPolicy: definition.generationPolicy,
        guidanceMarkdown: definition.description,
        contentMarkdown: defaultSectionBody(definition),
        requiredInputsJson: definition.inputProfiles,
        metadataJson: { description: definition.description },
      })),
      skipDuplicates: true,
    });
  }

  const existingProfiles = await prisma.sempInputProfile.findMany({
    where: { documentId },
    select: { slug: true },
  });
  const existingProfileSlugs = new Set(existingProfiles.map((profile) => profile.slug));
  const missingProfiles = defaultSempInputProfiles.filter((profile) => !existingProfileSlugs.has(profile.slug));

  if (missingProfiles.length > 0) {
    await prisma.sempInputProfile.createMany({
      data: missingProfiles.map((profile) => ({
        documentId,
        projectId,
        slug: profile.slug,
        label: profile.label,
      })),
      skipDuplicates: true,
    });
  }
}

export async function ensureSempWorkspace(projectId: string) {
  let document = await prisma.sempDocument.findFirst({
    where: { projectId },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: { id: true },
  });

  if (!document) {
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true },
    });

    document = await prisma.sempDocument.create({
      data: {
        projectId,
        title: `${project?.name ?? 'Project'} SEMP`,
        summary: 'SEMP workspace foundation initialized.',
        metadataJson: {
          source: 'phase-0-1-foundation',
        },
      },
      select: { id: true },
    });
  }

  await reconcileSempWorkspace(document.id, projectId);
  await ensureSempArtifacts(document.id, projectId);

  return document.id;
}

function analyzeInputProfile(slug: string, dataJson: unknown): InputProfileAnalysis {
  const definition = getGuidedSempInputProfileDefinition(slug);
  const data = asRecord(dataJson);
  const fields = getGuidedSempInputProfileFields(slug);

  if (!definition || fields.length === 0) {
    const presentFields = Object.values(data).filter((value) => asString(value).length > 0).length;
    return {
      completionPercent: presentFields > 0 ? 50 : 0,
      status: presentFields > 0 ? 'IN_PROGRESS' : 'NOT_STARTED',
      completedFieldCount: presentFields,
      fieldCount: Object.keys(data).length,
      missingFields: [],
      missingPrompts: [],
      dataJson: Object.keys(data).length > 0 ? data : null,
    };
  }

  const missingFields: string[] = [];
  const missingPrompts: string[] = [];
  let completedFieldCount = 0;

  for (const field of fields) {
    const value = asString(data[field.key]);
    if (value.length > 0) {
      completedFieldCount += 1;
      continue;
    }

    if (field.required) {
      missingFields.push(field.label);
      missingPrompts.push(`Add ${field.label.toLowerCase()} in ${definition.label}.`);
    }
  }

  const completionPercent = Math.round((completedFieldCount / fields.length) * 100);
  const status = completionPercent === 0 ? 'NOT_STARTED' : completionPercent >= 80 && missingFields.length === 0 ? 'READY' : 'IN_PROGRESS';

  return {
    completionPercent,
    status,
    completedFieldCount,
    fieldCount: fields.length,
    missingFields,
    missingPrompts,
    dataJson: Object.keys(data).length > 0 ? data : null,
  };
}

function getMissingCategoryFromSourceKey(key: string): MissingInformationCategory {
  switch (key) {
    case 'front_matter':
      return 'document_control';
    case 'project_metadata':
      return 'project_context';
    case 'customer_contract':
    case 'program_context':
    case 'references':
    case 'documents':
      return 'customer_alignment';
    case 'compliance':
      return 'compliance';
    case 'architecture':
    case 'requirements':
    case 'technical_baseline':
    case 'methods_and_tools':
      return 'technical_baseline';
    case 'verification':
    case 'verification_and_validation':
    case 'reviews':
      return 'verification';
    case 'risks':
    case 'risk_and_opportunity':
    case 'problem_resolution':
    case 'technology_transition':
      return 'risk';
    case 'lifecycle':
    case 'deployment_and_support':
    case 'schedule_and_resources':
      return 'lifecycle';
    case 'organization_basics':
    case 'organization':
    case 'communications':
    case 'stakeholders':
      return 'organization';
    case 'processes':
    case 'cost_and_value':
      return 'process';
    case 'configuration_management':
      return 'configuration';
    case 'training_and_staffing':
      return 'staffing';
    case 'metrics':
      return 'content';
    default:
      return 'content';
  }
}

function getMissingCategoryFromProfileSlug(slug: string): MissingInformationCategory {
  switch (slug) {
    case 'front_matter':
      return 'document_control';
    case 'customer_contract':
    case 'program_context':
    case 'references':
      return 'customer_alignment';
    case 'technical_baseline':
    case 'methods_and_tools':
      return 'technical_baseline';
    case 'verification_and_validation':
    case 'reviews':
      return 'verification';
    case 'risk_and_opportunity':
    case 'problem_resolution':
      return 'risk';
    case 'lifecycle':
    case 'deployment_and_support':
    case 'schedule_and_resources':
      return 'lifecycle';
    case 'organization_basics':
    case 'organization':
    case 'communications':
    case 'stakeholders':
      return 'organization';
    case 'processes':
      return 'process';
    case 'configuration_management':
      return 'configuration';
    case 'training_and_staffing':
      return 'staffing';
    case 'compliance':
      return 'compliance';
    default:
      return 'content';
  }
}

function buildSectionQuestion(sectionTitle: string, label: string, category: MissingInformationCategory) {
  switch (category) {
    case 'document_control':
      return `What document-control details are still missing for ${sectionTitle}, especially ${label.toLowerCase()}?`;
    case 'project_context':
      return `What project context should ${sectionTitle} state about ${label.toLowerCase()}?`;
    case 'customer_alignment':
      return `Which customer, contract, or governing-plan details should ${sectionTitle} cite from ${label.toLowerCase()}?`;
    case 'technical_baseline':
      return `What technical baseline evidence from ${label.toLowerCase()} should be referenced in ${sectionTitle}?`;
    case 'verification':
      return `What verification or review details from ${label.toLowerCase()} are needed before ${sectionTitle} is credible?`;
    case 'risk':
      return `What risks, issues, or resolution details from ${label.toLowerCase()} should ${sectionTitle} capture?`;
    case 'lifecycle':
      return `What lifecycle, deployment, or schedule details from ${label.toLowerCase()} are still needed for ${sectionTitle}?`;
    case 'organization':
      return `Who owns the work described in ${sectionTitle}, and what team structure from ${label.toLowerCase()} is missing?`;
    case 'process':
      return `Which process steps, tailoring decisions, or review gates still need to be defined for ${sectionTitle}?`;
    case 'configuration':
      return `What baselines, CCB rules, or technical data controls are still missing for ${sectionTitle}?`;
    case 'staffing':
      return `What staffing, training, or resource details are still needed before ${sectionTitle} can be completed?`;
    case 'compliance':
      return `Which compliance obligations or matrix entries are still missing for ${sectionTitle}?`;
    default:
      return `What specific information is still needed to complete ${sectionTitle}?`;
  }
}

function getSectionEvidenceKeys(sectionKey: string) {
  switch (sectionKey) {
    case 'front.cover':
      return ['project_metadata', 'front_matter', 'program_context'];
    case 'front.approvals':
      return ['front_matter', 'stakeholders'];
    case 'front.revision_history':
      return ['front_matter'];
    case 'front.toc':
      return ['project_metadata'];
    case '1':
      return ['project_metadata', 'program_context'];
    case '2':
      return ['customer_contract', 'references', 'documents'];
    case '3':
      return ['project_metadata', 'architecture', 'technical_baseline', 'program_context', 'documents'];
    case '4':
      return ['organization', 'communications'];
    case '5':
    case 'appendix.a':
      return ['requirements', 'processes', 'reviews'];
    case '6':
      return ['requirements', 'risks', 'cost_and_value'];
    case '7':
    case 'appendix.d':
      return ['architecture', 'methods_and_tools'];
    case '8':
      return ['architecture', 'configuration_management'];
    case '9':
      return ['architecture', 'technology_transition', 'risks'];
    case '10':
    case 'artifact.vcrm_summary':
      return ['requirements', 'verification', 'verification_and_validation'];
    case '11':
      return ['risks', 'problem_resolution'];
    case '12':
      return ['requirements', 'risks', 'risk_and_opportunity'];
    case '13':
      return ['requirements', 'verification', 'risks', 'metrics'];
    case '14':
      return ['deployment_and_support', 'lifecycle'];
    case '15':
    case 'appendix.g':
      return ['training_and_staffing', 'organization'];
    case '16':
    case 'appendix.h':
      return ['schedule_and_resources', 'lifecycle'];
    case '17':
    case 'appendix.e':
    case 'appendix.f':
      return ['compliance', 'references', 'requirements', 'verification', 'documents'];
    case '18':
      return ['project_metadata', 'references', 'documents'];
    case 'appendix.b':
      return ['reviews', 'verification_and_validation'];
    case 'appendix.c':
      return ['architecture', 'technical_baseline'];
    default:
      return ['project_metadata'];
  }
}

async function buildWorkspaceAnalysis(input: {
  projectId: string;
  sections: Array<{
    sectionKey: string;
    title: string;
    generationPolicy: string;
    contentMarkdown: string | null;
    generatedMarkdown: string | null;
  }>;
  inputProfiles: Array<{
    slug: string;
    dataJson: unknown;
  }>;
}) : Promise<WorkspaceAnalysis> {
  const inputProfileAnalyses = new Map(
    input.inputProfiles.map((profile) => [profile.slug, analyzeInputProfile(profile.slug, profile.dataJson)]),
  );

  const [
    project,
    requirementCount,
    approvedRequirementCount,
    tracedVerificationRequirementCount,
    tracedRiskRequirementCount,
    architectureLinkedRequirementCount,
    architectureCount,
    latestArchitecture,
    testCaseCount,
    readyTestCaseCount,
    executedTestCaseCount,
    riskCount,
    openRiskCount,
    mitigatedRiskCount,
    documentCount,
    indexedDocumentCount,
    documentChunkCount,
    recentDocuments,
  ] = await Promise.all([
    prisma.project.findUnique({
      where: { id: input.projectId },
      select: {
        id: true,
        name: true,
        goals: true,
        objectives: true,
        industryDomain: true,
        systemType: true,
        applicableStandards: true,
        status: true,
      },
    }),
    prisma.requirement.count({ where: { projectId: input.projectId } }),
    prisma.requirement.count({ where: { projectId: input.projectId, status: 'APPROVED' } }),
    prisma.requirement.count({ where: { projectId: input.projectId, requirementTestLinks: { some: {} } } }),
    prisma.requirement.count({ where: { projectId: input.projectId, requirementRiskLinks: { some: {} } } }),
    prisma.requirement.count({ where: { projectId: input.projectId, architectureLinks: { some: {} } } }),
    prisma.architecture.count({ where: { projectId: input.projectId } }),
    prisma.architecture.findFirst({
      where: { projectId: input.projectId },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        status: true,
        version: true,
        decisionOverview: true,
        diagramMermaid: true,
        currentVersionId: true,
      },
    }),
    prisma.testCase.count({ where: { projectId: input.projectId } }),
    prisma.testCase.count({ where: { projectId: input.projectId, status: { in: ['READY', 'EXECUTED', 'PASSED'] } } }),
    prisma.testCase.count({ where: { projectId: input.projectId, status: { in: ['EXECUTED', 'PASSED'] } } }),
    prisma.risk.count({ where: { projectId: input.projectId } }),
    prisma.risk.count({ where: { projectId: input.projectId, status: 'OPEN' } }),
    prisma.risk.count({ where: { projectId: input.projectId, status: 'MITIGATED' } }),
    prisma.document.count({ where: { projectId: input.projectId } }),
    prisma.document.count({ where: { projectId: input.projectId, indexed: true } }),
    prisma.documentChunk.count({ where: { projectId: input.projectId } }),
    prisma.document.findMany({
      where: { projectId: input.projectId },
      orderBy: [{ createdAt: 'desc' }],
      take: 5,
      select: {
        filename: true,
        moduleScope: true,
        indexed: true,
        _count: {
          select: {
            chunks: true,
          },
        },
      },
    }),
  ]);

  const projectFields = [
    { label: 'project name', present: asString(project?.name).length > 0 },
    { label: 'goals', present: asString(project?.goals).length > 0 },
    { label: 'objectives', present: asString(project?.objectives).length > 0 },
    { label: 'industry domain', present: asString(project?.industryDomain).length > 0 },
    { label: 'system type', present: asString(project?.systemType).length > 0 },
    { label: 'applicable standards', present: asString(project?.applicableStandards).length > 0 },
  ];

  const presentProjectFieldCount = projectFields.filter((field) => field.present).length;
  const projectMetadataStatus: EvidenceSourceStatus =
    presentProjectFieldCount >= 4 ? 'available' : presentProjectFieldCount > 0 ? 'partial' : 'missing';

  const projectMetadataSource: EvidenceSource = {
    key: 'project_metadata',
    label: 'Project metadata',
    status: projectMetadataStatus,
    count: presentProjectFieldCount,
    summary: `${presentProjectFieldCount}/${projectFields.length} core metadata fields are populated.`,
    details: projectFields.filter((field) => field.present).map((field) => field.label),
    missingPrompts: projectFields
      .filter((field) => !field.present)
      .map((field) => `Add ${field.label} to the project record so SEMP sections can reference it.`),
  };

  const latestArchitectureHasDiagram = asString(latestArchitecture?.diagramMermaid).length > 0;
  const latestArchitectureHasNarrative = asString(latestArchitecture?.decisionOverview).length > 0;
  const architectureStatus: EvidenceSourceStatus =
    architectureCount === 0 ? 'missing' : latestArchitectureHasDiagram || latestArchitectureHasNarrative ? 'available' : 'partial';

  const architectureSource: EvidenceSource = {
    key: 'architecture',
    label: 'Architecture workspace',
    status: architectureStatus,
    count: architectureCount,
    summary:
      architectureCount === 0
        ? 'No architecture workspace exists yet.'
        : `${architectureCount} workspace(s), latest ${latestArchitecture?.title ?? 'architecture'} is ${latestArchitecture?.status?.toLowerCase() ?? 'draft'} with version ${latestArchitecture?.version ?? 1}.`,
    details: [
      latestArchitectureHasDiagram ? 'diagram available' : 'diagram missing',
      latestArchitectureHasNarrative ? 'decision overview available' : 'decision overview missing',
    ],
    missingPrompts:
      architectureCount === 0
        ? ['Create an architecture workspace to support technical summary, methods, and transition sections.']
        : !latestArchitectureHasDiagram && !latestArchitectureHasNarrative
          ? ['Add an architecture diagram or decision overview to provide technical evidence.']
          : [],
  };

  const requirementsStatus: EvidenceSourceStatus =
    requirementCount === 0 ? 'missing' : approvedRequirementCount > 0 ? 'available' : 'partial';

  const requirementsSource: EvidenceSource = {
    key: 'requirements',
    label: 'Requirements baseline',
    status: requirementsStatus,
    count: requirementCount,
    summary:
      requirementCount === 0
        ? 'No requirements captured yet.'
        : `${requirementCount} requirement(s), ${approvedRequirementCount} approved, ${architectureLinkedRequirementCount} architecture-linked.`,
    details: [
      `${tracedVerificationRequirementCount} requirement(s) linked to verification`,
      `${tracedRiskRequirementCount} requirement(s) linked to risk`,
    ],
    missingPrompts:
      requirementCount === 0
        ? ['Capture the project requirements baseline before drafting process, compliance, or V&V sections.']
        : approvedRequirementCount === 0
          ? ['Approve or review at least part of the requirement set to strengthen SEMP evidence.']
          : [],
  };

  const verificationStatus: EvidenceSourceStatus =
    testCaseCount === 0 ? 'missing' : readyTestCaseCount > 0 ? 'available' : 'partial';

  const verificationSource: EvidenceSource = {
    key: 'verification',
    label: 'Verification / test cases',
    status: verificationStatus,
    count: testCaseCount,
    summary:
      testCaseCount === 0
        ? 'No test cases or verification cases captured yet.'
        : `${testCaseCount} test case(s), ${readyTestCaseCount} ready or better, ${executedTestCaseCount} executed or passed.`,
    missingPrompts:
      testCaseCount === 0
        ? ['Add test cases or verification methods so Section 10 and the VCRM summary have usable evidence.']
        : readyTestCaseCount === 0
          ? ['Move at least one verification case into READY state to establish the verification approach.']
          : [],
  };

  const risksStatus: EvidenceSourceStatus = riskCount === 0 ? 'missing' : openRiskCount + mitigatedRiskCount > 0 ? 'available' : 'partial';

  const risksSource: EvidenceSource = {
    key: 'risks',
    label: 'Risks / issues',
    status: risksStatus,
    count: riskCount,
    summary:
      riskCount === 0
        ? 'No risk records captured yet.'
        : `${riskCount} risk(s), ${openRiskCount} open, ${mitigatedRiskCount} mitigated.`,
    missingPrompts: riskCount === 0 ? ['Add risks or issues to support risk, affordability, and problem resolution sections.'] : [],
  };

  const documentsStatus: EvidenceSourceStatus =
    documentCount === 0 ? 'missing' : indexedDocumentCount > 0 ? 'available' : 'partial';

  const documentsSource: EvidenceSource = {
    key: 'documents',
    label: 'Project documents',
    status: documentsStatus,
    count: documentCount,
    summary:
      documentCount === 0
        ? 'No uploaded project documents are available yet.'
        : `${documentCount} document(s) uploaded, ${indexedDocumentCount} indexed, ${documentChunkCount} chunk(s) available for SEMP evidence.`,
    details:
      recentDocuments.length > 0
        ? recentDocuments.map((document) => {
            const scope = document.moduleScope.toLowerCase();
            const indexingLabel = document.indexed ? `${document._count.chunks} chunk(s)` : 'not indexed';
            return `${document.filename} (${scope}, ${indexingLabel})`;
          })
        : undefined,
    missingPrompts:
      documentCount === 0
        ? ['Upload governing references such as the SEP, SOW, ConOps, or interface documents to strengthen reference-backed sections.']
        : indexedDocumentCount === 0
          ? ['Index the uploaded project documents so SEMP evidence can cite and summarize them.']
          : [],
  };

  function getProfileSource(slug: string, labelFallback: string): EvidenceSource {
    const definition = getGuidedSempInputProfileDefinition(slug);
    const analysis = inputProfileAnalyses.get(slug) ?? analyzeInputProfile(slug, null);
    const label = definition?.label ?? labelFallback;

    return {
      key: slug,
      label,
      status: analysis.status === 'READY' ? 'available' : analysis.status === 'IN_PROGRESS' ? 'partial' : 'missing',
      count: analysis.completedFieldCount,
      summary:
        analysis.fieldCount > 0
          ? `${analysis.completedFieldCount}/${analysis.fieldCount} guided field(s) completed.`
          : analysis.dataJson
            ? 'Profile has saved data.'
            : 'No guided input saved yet.',
      details: analysis.missingFields.length > 0 ? analysis.missingFields.map((field) => `missing: ${field}`) : undefined,
      missingPrompts: analysis.missingPrompts,
    };
  }

  function resolveEvidenceSource(key: string): EvidenceSource {
    switch (key) {
      case 'project_metadata':
        return projectMetadataSource;
      case 'front_matter':
        return getProfileSource('front_matter', 'Front Matter');
      case 'customer_contract':
        return getProfileSource('customer_contract', 'Customer / Contract');
      case 'lifecycle':
        return getProfileSource('lifecycle', 'Lifecycle');
      case 'organization_basics':
        return getProfileSource('organization_basics', 'Organization Basics');
      case 'program_context':
      case 'references':
      case 'organization':
      case 'communications':
      case 'technical_baseline':
      case 'processes':
      case 'reviews':
      case 'cost_and_value':
      case 'methods_and_tools':
      case 'configuration_management':
      case 'technology_transition':
      case 'verification_and_validation':
      case 'problem_resolution':
      case 'risk_and_opportunity':
      case 'metrics':
      case 'deployment_and_support':
      case 'training_and_staffing':
      case 'schedule_and_resources':
      case 'compliance':
      case 'stakeholders':
        return getProfileSource(key, key);
      case 'architecture':
        return architectureSource;
      case 'documents':
        return documentsSource;
      case 'requirements':
        return requirementsSource;
      case 'verification':
        return verificationSource;
      case 'risks':
        return risksSource;
      default:
        return {
          key,
          label: key,
          status: 'missing',
          summary: 'No evidence mapping has been defined yet.',
          missingPrompts: [`Define evidence mapping for ${key}.`],
        };
    }
  }

  function buildSectionAnalysis(section: {
    sectionKey: string;
    title: string;
    generationPolicy: string;
    contentMarkdown: string | null;
    generatedMarkdown: string | null;
  }): SectionAnalysis {
    const definition = sempSectionDefinitions.find((item) => item.key === section.sectionKey);
    const sourceKeys = getSectionEvidenceKeys(section.sectionKey);
    const sources = sourceKeys.map(resolveEvidenceSource);
    const contentAvailable = isMeaningfulText(section.contentMarkdown) || isMeaningfulText(section.generatedMarkdown);
    const coverage =
      sources.length === 0
        ? 1
        : sources.reduce((sum, source) => sum + (source.status === 'available' ? 1 : source.status === 'partial' ? 0.5 : 0), 0) /
          sources.length;
    const contentFactor = contentAvailable || section.generationPolicy === 'auto' ? 1 : 0;
    const readinessScore = Math.round((coverage * 0.75 + contentFactor * 0.25) * 100);

    let readinessState: SectionReadinessState;
    if (coverage >= 0.99 && contentFactor === 1) {
      readinessState = 'ready';
    } else if (coverage <= 0.34 && !contentAvailable && section.generationPolicy !== 'auto') {
      readinessState = 'blocked';
    } else {
      readinessState = 'partial';
    }

    const recommendedProfileSlugs = Array.from(new Set(definition?.inputProfiles ?? []));
    const profileGaps: SectionGap[] = recommendedProfileSlugs.flatMap((slug) => {
      const analysis = inputProfileAnalyses.get(slug);
      if (!analysis || analysis.status === 'READY') {
        return [];
      }

      const profileDefinition = getGuidedSempInputProfileDefinition(slug);
      const severity: GapSeverity = analysis.status === 'NOT_STARTED' ? 'blocking' : 'partial';
      return [
        {
          id: `profile:${section.sectionKey}:${slug}`,
          category: getMissingCategoryFromProfileSlug(slug),
          severity,
          title: `${profileDefinition?.label ?? slug} guided inputs ${analysis.status === 'NOT_STARTED' ? 'not started' : 'incomplete'}`,
          detail:
            analysis.fieldCount > 0
              ? `${analysis.completedFieldCount}/${analysis.fieldCount} fields are complete for this profile.`
              : 'This section expects guided input that has not been captured yet.',
          recommendedProfileSlug: slug,
          recommendedProfileLabel: profileDefinition?.label ?? slug,
          questions:
            analysis.missingPrompts.length > 0
              ? analysis.missingPrompts.slice(0, 3).map((prompt) => prompt.replace(/^Add\s+/i, 'What is ').replace(/\.$/, '?'))
              : [buildSectionQuestion(section.title, profileDefinition?.label ?? slug, getMissingCategoryFromProfileSlug(slug))],
        },
      ];
    });

    const sourceGaps: SectionGap[] = sources
      .filter((source) => source.status !== 'available')
      .map((source) => {
        const matchingProfileSlug = recommendedProfileSlugs.find((slug) => slug === source.key);
        const category = getMissingCategoryFromSourceKey(source.key);
        const severity: GapSeverity = source.status === 'missing' ? 'blocking' : 'partial';
        return {
          id: `source:${section.sectionKey}:${source.key}`,
          category,
          severity,
          title: `${source.label} evidence ${source.status === 'missing' ? 'missing' : 'partial'}`,
          detail: source.summary,
          sourceKey: source.key,
          sourceLabel: source.label,
          recommendedProfileSlug: matchingProfileSlug ?? null,
          recommendedProfileLabel: matchingProfileSlug
            ? getGuidedSempInputProfileDefinition(matchingProfileSlug)?.label ?? matchingProfileSlug
            : null,
          questions:
            source.missingPrompts && source.missingPrompts.length > 0
              ? source.missingPrompts.slice(0, 2).map((prompt) => prompt.replace(/^Add\s+/i, 'What ').replace(/^Create\s+/i, 'What ').replace(/^Capture\s+/i, 'What ').replace(/^Approve\s+/i, 'What ').replace(/^Move\s+/i, 'What ').replace(/\.$/, '?'))
              : [buildSectionQuestion(section.title, source.label, category)],
        };
      });

    const contentGap: SectionGap[] =
      contentAvailable || section.generationPolicy === 'auto'
        ? []
        : [
            {
              id: `content:${section.sectionKey}`,
              category: 'content',
              severity: coverage >= 0.5 ? 'partial' : 'blocking',
              title: 'Section narrative has not been authored yet',
              detail:
                coverage >= 0.5
                  ? 'There is enough baseline evidence to draft part of the section, but the authored narrative is still thin.'
                  : 'This section still needs both source evidence and authored content before drafting will be useful.',
              questions: [
                section.generationPolicy === 'input_required'
                  ? `What management-plan narrative should be written directly for ${section.title}?`
                  : `Should ${section.title} be drafted now from current evidence, or wait for more inputs?`,
              ],
            },
          ];

    const gaps = [...sourceGaps, ...profileGaps, ...contentGap].sort((a, b) => {
      const severityRank = { blocking: 0, partial: 1, advisory: 2 };
      return severityRank[a.severity] - severityRank[b.severity];
    });

    const blockingReasons = gaps.filter((gap) => gap.severity === 'blocking').map((gap) => gap.title);
    const missingInputPrompts = Array.from(new Set(gaps.flatMap((gap) => gap.questions)));
    const nextQuestions = missingInputPrompts.slice(0, 6);
    const readinessChecklist = [
      ...sources.map((source) => `${source.label}: ${source.status === 'available' ? 'available' : source.status === 'partial' ? 'partial' : 'missing'}.`),
      contentAvailable ? 'Section content has been drafted.' : 'Section content still needs authored plan text.',
      ...gaps.slice(0, 3).map((gap) => `${gap.severity === 'blocking' ? 'Blocking' : 'Follow-up'}: ${gap.title}.`),
    ];

    const readinessLabel =
      section.generationPolicy === 'auto' && sources.length === 0
        ? 'not_applicable'
        : readinessState === 'ready'
          ? 'can_generate_now'
          : readinessState === 'blocked'
            ? 'blocked'
            : 'partial_generation';
    const readinessReason =
      readinessState === 'ready'
        ? 'The section has enough evidence and authored content for a solid first-pass draft.'
        : readinessState === 'blocked'
          ? blockingReasons[0] ?? 'Key evidence and guided inputs are still missing.'
          : gaps.length > 0
            ? `${gaps[0].title}. Resolve the missing guided input or evidence to improve the next draft.`
            : 'The section has mixed evidence coverage and needs a tighter input pass.';

    return {
      readinessState,
      readinessLabel,
      readinessReason,
      readinessScore,
      confidenceScore: clamp(Number((0.45 + coverage * 0.45 + contentFactor * 0.1).toFixed(2)), 0, 1),
      blockingReasons,
      missingInputPrompts,
      nextQuestions,
      recommendedProfileSlugs,
      readinessChecklist,
      gaps,
      evidence: {
        summary:
          readinessState === 'ready'
            ? 'Evidence sources and section content are in good shape for a first-pass SEMP section.'
            : readinessState === 'blocked'
              ? 'Section is blocked by missing project evidence, missing guided inputs, or absent authored content.'
              : 'Section has partial evidence coverage. Resolve the highlighted gaps to strengthen the next draft.',
        sources,
        contentStatus: contentAvailable ? 'available' : 'missing',
      },
    };
  }

  const sectionAnalyses = new Map<string, SectionAnalysis>();

  for (const section of input.sections) {
    sectionAnalyses.set(section.sectionKey, buildSectionAnalysis(section));
  }

  const sectionAnalysisValues = Array.from(sectionAnalyses.values());
  const documentReadinessScore =
    sectionAnalysisValues.length > 0
      ? Math.round(sectionAnalysisValues.reduce((sum, analysis) => sum + analysis.readinessScore, 0) / sectionAnalysisValues.length)
      : 0;

  return {
    inputProfileAnalyses,
    sectionAnalyses,
    documentReadinessScore,
    summary: {
      readySections: sectionAnalysisValues.filter((analysis) => analysis.readinessState === 'ready').length,
      partialSections: sectionAnalysisValues.filter((analysis) => analysis.readinessState === 'partial').length,
      blockedSections: sectionAnalysisValues.filter((analysis) => analysis.readinessState === 'blocked').length,
      missingInputPrompts: Array.from(
        new Set(sectionAnalysisValues.flatMap((analysis) => analysis.missingInputPrompts)),
      ).slice(0, 8),
    },
  };
}

function serializeInputProfile(
  profile: {
    id: string;
    slug: string;
    label: string;
    status: string;
    completionPercent: number;
    notes: string | null;
    dataJson: unknown;
    createdAt: Date;
    updatedAt: Date;
  },
  analysis: InputProfileAnalysis | undefined,
) {
  const definition = getGuidedSempInputProfileDefinition(profile.slug);

  return {
    id: profile.id,
    slug: profile.slug,
    label: profile.label,
    status: analysis?.status ?? profile.status,
    completionPercent: analysis?.completionPercent ?? profile.completionPercent,
    notes: profile.notes,
    dataJson: (profile.dataJson as Record<string, unknown> | null) ?? null,
    schema: definition,
    fieldCount: analysis?.fieldCount ?? 0,
    completedFieldCount: analysis?.completedFieldCount ?? 0,
    missingFields: analysis?.missingFields ?? [],
    createdAt: toIsoString(profile.createdAt),
    updatedAt: toIsoString(profile.updatedAt),
  };
}

function serializeSection(
  section: {
    id: string;
    documentId: string;
    projectId: string;
    sectionKey: string;
    title: string;
    ordinal: number;
    kind: string;
    generationPolicy: string;
    status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY_FOR_REVIEW' | 'REVIEWED' | 'APPROVED' | 'BLOCKED';
    contentMarkdown: string | null;
    generatedMarkdown: string | null;
    guidanceMarkdown: string | null;
    isLocked: boolean;
    requiredInputsJson: unknown;
    evidenceJson: unknown;
    warningsJson: unknown;
    metadataJson: unknown;
    confidenceScore: number | null;
    createdAt: Date;
    updatedAt: Date;
    lastAnalyzedAt: Date | null;
    lastEditedAt: Date | null;
  },
  analysis: SectionAnalysis | undefined,
) {
  const definition = sempSectionDefinitions.find((item) => item.key === section.sectionKey);
  const inputProfiles = Array.isArray(section.requiredInputsJson)
    ? section.requiredInputsJson.filter((value): value is string => typeof value === 'string')
    : definition?.inputProfiles ?? [];
  const metadata = (section.metadataJson as Record<string, unknown> | null) ?? null;
  const drafting = metadata && typeof metadata.drafting === 'object' && metadata.drafting ? (metadata.drafting as Record<string, unknown>) : null;
  const storedEvidence = (section.evidenceJson as {
    summary: string;
    sources: EvidenceSource[];
    contentStatus: 'available' | 'missing';
  } | null) ?? null;
  const storedWarnings = Array.isArray(section.warningsJson)
    ? section.warningsJson.filter((value): value is string => typeof value === 'string')
    : [];
  const draftMissingInputs = drafting && Array.isArray(drafting.missingInputs)
    ? drafting.missingInputs.filter((value): value is string => typeof value === 'string')
    : [];

  return {
    id: section.id,
    documentId: section.documentId,
    projectId: section.projectId,
    sectionKey: section.sectionKey,
    title: section.title,
    ordinal: section.ordinal,
    kind: section.kind as 'front_matter' | 'section' | 'appendix',
    generationPolicy: section.generationPolicy as 'auto' | 'assisted' | 'input_required',
    status: section.status,
    contentMarkdown: section.contentMarkdown,
    generatedMarkdown: section.generatedMarkdown,
    guidanceMarkdown: section.guidanceMarkdown,
    readinessScore: analysis?.readinessScore ?? null,
    readinessState: analysis?.readinessState ?? 'blocked',
    readinessLabel: analysis?.readinessLabel ?? 'blocked',
    readinessReason: analysis?.readinessReason ?? 'No readiness analysis available yet.',
    blockingReasons: analysis?.blockingReasons ?? [],
    nextQuestions: analysis?.nextQuestions ?? [],
    gaps: analysis?.gaps ?? [],
    confidenceScore:
      typeof section.confidenceScore === 'number'
        ? section.confidenceScore
        : typeof drafting?.confidence === 'number'
          ? (drafting.confidence as number)
          : analysis?.confidenceScore ?? null,
    isLocked: section.isLocked,
    requiredInputs: inputProfiles,
    inputProfiles,
    evidence: storedEvidence ?? analysis?.evidence ?? null,
    drafting:
      drafting && typeof drafting.generatedAt === 'string' && typeof drafting.confidence === 'number'
        ? {
            mode: 'deterministic-v1' as const,
            generatedAt: drafting.generatedAt as string,
            confidence: drafting.confidence as number,
            missingInputs: draftMissingInputs,
            warnings: Array.isArray(drafting.warnings)
              ? drafting.warnings.filter((value): value is string => typeof value === 'string')
              : [],
            evidenceUsed: Array.isArray(drafting.evidenceUsed)
              ? drafting.evidenceUsed.filter((value): value is EvidenceSource => !!value && typeof value === 'object')
              : [],
          }
        : null,
    warnings: Array.from(new Set([...storedWarnings, ...(analysis?.readinessChecklist ?? [])])),
    missingInputPrompts: Array.from(new Set([...(analysis?.missingInputPrompts ?? []), ...draftMissingInputs])),
    recommendedProfileSlugs: analysis?.recommendedProfileSlugs ?? inputProfiles,
    metadata,
    description: definition?.description ?? section.guidanceMarkdown ?? '',
    createdAt: toIsoString(section.createdAt),
    updatedAt: toIsoString(section.updatedAt),
    lastAnalyzedAt: section.lastAnalyzedAt ? toIsoString(section.lastAnalyzedAt) : null,
    lastEditedAt: section.lastEditedAt ? toIsoString(section.lastEditedAt) : null,
  };
}

export async function loadSempWorkspace(projectId: string) {
  const documentId = await ensureSempWorkspace(projectId);

  const document = await prisma.sempDocument.findUnique({
    where: { id: documentId },
    include: {
      sections: {
        orderBy: [{ ordinal: 'asc' }, { createdAt: 'asc' }],
      },
      inputProfiles: {
        orderBy: [{ slug: 'asc' }],
      },
      reviewFindings: {
        orderBy: [{ createdAt: 'desc' }],
        take: 25,
      },
    },
  });

  if (!document) {
    throw new Error('SEMP workspace could not be loaded');
  }

  const analysis = await buildWorkspaceAnalysis({
    projectId,
    sections: document.sections.map((section) => ({
      sectionKey: section.sectionKey,
      title: section.title,
      generationPolicy: section.generationPolicy,
      contentMarkdown: section.contentMarkdown,
      generatedMarkdown: section.generatedMarkdown,
    })),
    inputProfiles: document.inputProfiles.map((profile) => ({ slug: profile.slug, dataJson: profile.dataJson })),
  });

  const sections = document.sections.map((section) => serializeSection(section, analysis.sectionAnalyses.get(section.sectionKey)));
  const artifacts = await loadSempArtifacts(projectId);

  return {
    document: {
      id: document.id,
      projectId: document.projectId,
      title: document.title,
      versionLabel: document.versionLabel,
      summary: document.summary,
      templateVersion: document.templateVersion,
      status: document.status,
      readinessScore: analysis.documentReadinessScore,
      createdAt: toIsoString(document.createdAt),
      updatedAt: toIsoString(document.updatedAt),
    },
    sections,
    artifacts,
    inputProfiles: document.inputProfiles.map((profile) => serializeInputProfile(profile, analysis.inputProfileAnalyses.get(profile.slug))),
    reviewFindings: document.reviewFindings.map((finding) => ({
      id: finding.id,
      severity: finding.severity,
      status: finding.status,
      category: finding.category,
      title: finding.title,
      detail: finding.detail,
      recommendation: finding.recommendation,
      sectionId: finding.sectionId,
      analysisRunId: finding.analysisRunId,
      createdAt: toIsoString(finding.createdAt),
      updatedAt: toIsoString(finding.updatedAt),
      resolvedAt: finding.resolvedAt ? toIsoString(finding.resolvedAt) : null,
    })),
    summary: {
      totalSections: sections.length,
      completedSections: sections.filter((section) => section.status === 'APPROVED').length,
      blockedSections: sections.filter((section) => section.status === 'BLOCKED').length,
      readyForReviewSections: sections.filter((section) => section.status === 'READY_FOR_REVIEW').length,
      appendixCount: sections.filter((section) => section.kind === 'appendix').length,
      readySections: analysis.summary.readySections,
      partialSections: analysis.summary.partialSections,
      blockedReadinessSections: analysis.summary.blockedSections,
      artifactCount: artifacts.length,
      missingInputPrompts: analysis.summary.missingInputPrompts,
    },
  };
}

export async function updateSempWorkspace(
  projectId: string,
  input: {
    title?: string;
    versionLabel?: string;
    summary?: string;
    status?: 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'ARCHIVED';
    metadataJson?: Record<string, unknown>;
  },
) {
  const documentId = await ensureSempWorkspace(projectId);

  await prisma.sempDocument.update({
    where: { id: documentId },
    data: {
      title: input.title,
      versionLabel: input.versionLabel,
      summary: input.summary,
      status: input.status,
      metadataJson: toPrismaJson(input.metadataJson),
    },
  });

  return loadSempWorkspace(projectId);
}

export async function loadSempSection(projectId: string, sectionKey: string) {
  const workspace = await loadSempWorkspace(projectId);
  return workspace.sections.find((section) => section.sectionKey === sectionKey) ?? null;
}

export async function updateSempSection(
  projectId: string,
  sectionKey: string,
  input: {
    status?: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY_FOR_REVIEW' | 'REVIEWED' | 'APPROVED' | 'BLOCKED';
    contentMarkdown?: string | null;
    generatedMarkdown?: string | null;
    isLocked?: boolean;
    metadataJson?: Record<string, unknown> | null;
  },
) {
  await ensureSempWorkspace(projectId);

  const existing = await prisma.sempSection.findFirstOrThrow({
    where: { projectId, sectionKey },
    select: { documentId: true },
  });

  await prisma.sempSection.update({
    where: {
      documentId_sectionKey: {
        documentId: existing.documentId,
        sectionKey,
      },
    },
    data: {
      status: input.status,
      contentMarkdown: input.contentMarkdown,
      generatedMarkdown: input.generatedMarkdown,
      isLocked: input.isLocked,
      metadataJson: toPrismaJson(input.metadataJson),
      lastEditedAt: new Date(),
    },
  });

  const workspace = await loadSempWorkspace(projectId);
  const updatedSection = workspace.sections.find((section) => section.sectionKey === sectionKey);
  if (!updatedSection) {
    throw new Error('SEMP section not found after update');
  }

  return updatedSection;
}

export async function updateSempInputProfile(
  projectId: string,
  slug: string,
  input: {
    dataJson?: Record<string, unknown> | null;
    notes?: string | null;
  },
) {
  await ensureSempWorkspace(projectId);

  const existing = await prisma.sempInputProfile.findFirstOrThrow({
    where: { projectId, slug },
    select: { id: true },
  });

  const analysis = analyzeInputProfile(slug, input.dataJson ?? null);

  await prisma.sempInputProfile.update({
    where: { id: existing.id },
    data: {
      dataJson: toPrismaJson(input.dataJson ?? null),
      notes: input.notes ?? undefined,
      completionPercent: analysis.completionPercent,
      status: analysis.status,
    },
  });

  return loadSempWorkspace(projectId);
}
