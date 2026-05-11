import { prisma } from '@se-platform/database';
import { toIsoString } from '@/lib/api/serializers';

function asRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function asStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean) : [];
}

function splitStructuredText(value: unknown, fallback: string[] = []) {
  const text = asString(value);
  if (!text) {
    return fallback;
  }

  return text
    .split(/\n|;|•|\u2022/)
    .flatMap((part) => part.split(/,(?=\s*[A-Z0-9-]{2,}|\s*(SRR|PDR|CDR|TRR|PRR|SVR|FCA|PCA|ORR|QR|TRB|MRR)\b)/i))
    .map((part) => part.replace(/^[-*\d.)\s]+/, '').trim())
    .filter(Boolean);
}

function sentenceCase(value: string) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function truncateText(value: string, max = 140) {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

function buildProfileMap(profiles: Array<{ slug: string; dataJson: unknown }>) {
  return new Map(profiles.map((profile) => [profile.slug, asRecord(profile.dataJson)] as const));
}

function getProfileText(profile: Record<string, unknown>, keys: string[], fallback: string) {
  for (const key of keys) {
    const text = asString(profile[key]);
    if (text) {
      return text;
    }
  }

  return fallback;
}

function inferProcessTailoringDecision(processName: string, tailoredProcesses: string) {
  const normalized = tailoredProcesses.toLowerCase();
  const tokenMap: Record<string, string[]> = {
    'Requirements management': ['requirement'],
    'Architecture and design': ['architecture', 'design', 'mbse'],
    'Integration and interfaces': ['integration', 'interface'],
    'Verification and validation': ['verification', 'validation', 'test'],
    'Decision management / trade studies': ['decision', 'trade'],
    'Risk and opportunity management': ['risk', 'opportunity'],
    'Configuration and technical data': ['configuration', 'ccb', 'data'],
    'Technical reviews and audits': ['review', 'audit'],
  };

  const matches = (tokenMap[processName] ?? []).some((token) => normalized.includes(token));
  return matches ? 'Tailored and active in current plan' : 'Default process coverage needs explicit tailoring';
}

function buildReviewList(plannedReviews: string) {
  const parsed = splitStructuredText(plannedReviews);
  return parsed.length > 0 ? parsed.slice(0, 6) : ['SRR', 'PDR', 'CDR', 'TRR'];
}

function includesAnyToken(value: string, tokens: string[]) {
  const normalized = value.toLowerCase();
  return tokens.some((token) => normalized.includes(token));
}

function firstMatchingItem(items: string[], tokens: string[]) {
  return items.find((item) => includesAnyToken(item, tokens)) ?? '';
}

function buildSnippet(value: string, fallback: string, max = 140) {
  return truncateText(value || fallback, max);
}

function getOwnershipSource(items: string[], primaryTokens: string[], secondaryTokens: string[] = []) {
  return firstMatchingItem(items, primaryTokens) || firstMatchingItem(items, secondaryTokens);
}

type ArtifactColumn = {
  key: string;
  label: string;
};

type ArtifactRow = Record<string, string>;

type ArtifactContent = {
  artifactKey: ArtifactDefinition['key'];
  kind: 'matrix' | 'register' | 'table';
  columns: ArtifactColumn[];
  rows: ArtifactRow[];
  notes?: string[];
  summary?: {
    headline: string;
    stats: Array<{ label: string; value: string }>;
  };
};

type ArtifactDefinition = {
  key: 'artifact.vcrm_summary' | 'appendix.a' | 'appendix.b' | 'appendix.c' | 'appendix.e' | 'appendix.g' | 'appendix.h';
  name: string;
  type: 'TABLE' | 'REGISTER' | 'MATRIX';
  sectionKey: string;
  description: string;
};

const artifactDefinitions: ArtifactDefinition[] = [
  {
    key: 'artifact.vcrm_summary',
    name: 'VCRM Summary',
    type: 'TABLE',
    sectionKey: 'artifact.vcrm_summary',
    description: 'Editable verification cross-reference matrix summary seeded from requirements and linked verification evidence.',
  },
  {
    key: 'appendix.a',
    name: 'Appendix A – Process Tailoring Matrix',
    type: 'MATRIX',
    sectionKey: 'appendix.a',
    description: 'Editable process tailoring matrix seeded from technical process, review, and compliance guided inputs.',
  },
  {
    key: 'appendix.b',
    name: 'Appendix B – Technical Review Entry and Exit Criteria',
    type: 'TABLE',
    sectionKey: 'appendix.b',
    description: 'Editable review criteria table seeded from planned reviews, readiness controls, and schedule inputs.',
  },
  {
    key: 'appendix.c',
    name: 'Appendix C – Trade Study Register',
    type: 'REGISTER',
    sectionKey: 'appendix.c',
    description: 'Editable decision / trade-study register shell seeded from the current architecture and baseline posture.',
  },
  {
    key: 'appendix.e',
    name: 'Appendix E – ISO/IEC/IEEE 24748-4 Compliance Matrix',
    type: 'MATRIX',
    sectionKey: 'appendix.e',
    description: 'Editable compliance matrix shell seeded from current project evidence and guided inputs.',
  },
  {
    key: 'appendix.g',
    name: 'Appendix G – SE Staffing Profile',
    type: 'TABLE',
    sectionKey: 'appendix.g',
    description: 'Editable SE staffing profile seeded from staffing, organization, communications, and review guided inputs.',
  },
  {
    key: 'appendix.h',
    name: 'Appendix H – Systems Engineering Master Schedule (SEMS)',
    type: 'TABLE',
    sectionKey: 'appendix.h',
    description: 'Editable SEMS support artifact seeded from schedule, review, lifecycle, and staffing guided inputs.',
  },
];

const artifactDefinitionMap = new Map<string, ArtifactDefinition>(artifactDefinitions.map((definition) => [definition.key, definition]));

export function getSempArtifactDefinitions() {
  return artifactDefinitions;
}

export function getSempArtifactDefinition(key: string) {
  return artifactDefinitionMap.get(key) ?? null;
}

function contentToMarkdown(content: ArtifactContent) {
  const header = `# ${artifactDefinitionMap.get(content.artifactKey)?.name ?? content.artifactKey}`;
  const summary = content.summary
    ? [
        '## Summary',
        '',
        content.summary.headline,
        '',
        ...content.summary.stats.map((item) => `- ${item.label}: ${item.value}`),
      ]
    : [];

  const tableHeader = `| ${content.columns.map((column) => column.label).join(' | ')} |`;
  const tableDivider = `| ${content.columns.map(() => '---').join(' | ')} |`;
  const tableRows = content.rows.map((row) => `| ${content.columns.map((column) => (row[column.key] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`);
  const notes = content.notes && content.notes.length > 0 ? ['## Notes', '', ...content.notes.map((note) => `- ${note}`)] : [];

  return [header, '', ...summary, ...(summary.length ? [''] : []), '## Data', '', tableHeader, tableDivider, ...tableRows, '', ...notes]
    .filter(Boolean)
    .join('\n');
}

async function buildVcrmArtifact(projectId: string): Promise<ArtifactContent> {
  const [requirements, testCases, profiles] = await Promise.all([
    prisma.requirement.findMany({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }],
      take: 12,
      select: {
        id: true,
        text: true,
        status: true,
        sequenceNumber: true,
        category: { select: { number: true } },
        requirementTestLinks: {
          select: {
            notes: true,
            testCase: {
              select: { title: true, status: true },
            },
          },
          take: 3,
        },
        requirementRiskLinks: {
          select: { riskId: true },
        },
      },
    }),
    prisma.testCase.count({ where: { projectId } }),
    prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } }),
  ]);

  const profileMap = buildProfileMap(profiles);
  const vv = profileMap.get('verification_and_validation') ?? {};
  const baseline = profileMap.get('technical_baseline') ?? {};
  const verificationStrategy = getProfileText(vv, ['verificationStrategy'], 'Verification strategy not captured yet.');
  const verificationReadiness = getProfileText(vv, ['verificationReadinessApproach'], 'Verification readiness approach still needs guided input.');
  const verificationArtifacts = getProfileText(vv, ['verificationArtifacts'], 'Verification records and procedures still need to be defined.');
  const keyInterfaces = getProfileText(baseline, ['keyInterfaces'], 'Key external interfaces are not captured yet.');

  const columns: ArtifactColumn[] = [
    { key: 'requirementId', label: 'Requirement' },
    { key: 'requirement', label: 'Requirement summary' },
    { key: 'verificationMethod', label: 'Verification method / case' },
    { key: 'coverageStatus', label: 'Coverage status' },
    { key: 'linkedRisks', label: 'Linked risks' },
    { key: 'notes', label: 'Notes' },
  ];

  const rows = requirements.length
    ? requirements.map((requirement) => {
        const displayId = `${requirement.category?.number ?? 'REQ'}.${requirement.sequenceNumber ?? '?'}`;
        const linkedTests = requirement.requirementTestLinks;
        const primaryTest = linkedTests[0]?.testCase;
        const readyLinkCount = linkedTests.filter((link) => ['READY', 'EXECUTED', 'PASSED'].includes(link.testCase.status)).length;
        const coverageStatus = linkedTests.length === 0 ? 'No linked verification case' : readyLinkCount > 0 ? 'Linked and at least one case READY+' : 'Linked but cases still draft';

        return {
          requirementId: displayId,
          requirement: requirement.text.slice(0, 140),
          verificationMethod: primaryTest ? `${primaryTest.title} (${primaryTest.status})` : 'TBD',
          coverageStatus,
          linkedRisks: requirement.requirementRiskLinks.length > 0 ? `${requirement.requirementRiskLinks.length}` : '0',
          notes:
            linkedTests[0]?.notes?.trim() ||
            (linkedTests.length === 0
              ? truncateText(`Add verification method and success criteria. Strategy: ${verificationStrategy}`)
              : truncateText(`Promote linked case to executable evidence. Readiness: ${verificationReadiness}`)),
        };
      })
    : [
        {
          requirementId: 'REQ.TBD',
          requirement: 'No requirements captured yet.',
          verificationMethod: 'TBD',
          coverageStatus: 'Blocked',
          linkedRisks: '0',
          notes: 'Create requirements and verification cases to seed the VCRM summary.',
        },
      ];

  const linkedRequirements = rows.filter((row) => row.verificationMethod !== 'TBD').length;

  return {
    artifactKey: 'artifact.vcrm_summary',
    kind: 'table',
    columns,
    rows,
    notes: [
      'This MVP artifact is deterministic and remains editable as structured rows.',
      'Use it as the seed for the fuller Appendix / export-grade VCRM later.',
      `Verification artifacts baseline: ${truncateText(verificationArtifacts, 180)}`,
      `Interface context affecting verification: ${truncateText(keyInterfaces, 180)}`,
    ],
    summary: {
      headline: truncateText(`Verification coverage seed generated from the current requirement baseline, linked test cases, and guided V&V inputs. ${sentenceCase(verificationStrategy)}`, 220),
      stats: [
        { label: 'Rows', value: String(rows.length) },
        { label: 'Requirements with linked verification', value: `${linkedRequirements}/${requirements.length || 0}` },
        { label: 'Project test cases on record', value: String(testCases) },
      ],
    },
  };
}

async function buildTailoringArtifact(projectId: string): Promise<ArtifactContent> {
  const profiles = await prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } });
  const profileMap = buildProfileMap(profiles);
  const processes = profileMap.get('processes') ?? {};
  const reviews = profileMap.get('reviews') ?? {};
  const compliance = profileMap.get('compliance') ?? {};
  const baseline = profileMap.get('technical_baseline') ?? {};

  const tailoredProcesses = getProfileText(processes, ['tailoredProcesses'], 'No tailored process set captured yet.');
  const tailoringRationale = getProfileText(processes, ['tailoringRationale'], 'Tailoring rationale still needs to be captured.');
  const processArtifacts = getProfileText(processes, ['processArtifacts'], 'Expected process artifacts not captured yet.');
  const entryExitGates = getProfileText(processes, ['entryExitGates'], 'Entry and exit gates not captured yet.');
  const plannedReviews = getProfileText(reviews, ['plannedReviews'], 'Planned technical reviews not captured yet.');
  const tailoringReferences = getProfileText(compliance, ['tailoringReferences'], 'No compliance tailoring reference captured yet.');
  const criticalDecisions = getProfileText(baseline, ['criticalDecisions'], 'Critical technical decisions still need to be identified.');

  const processAreas = [
    'Requirements management',
    'Architecture and design',
    'Integration and interfaces',
    'Verification and validation',
    'Decision management / trade studies',
    'Risk and opportunity management',
    'Configuration and technical data',
    'Technical reviews and audits',
  ];

  const rows = processAreas.map((processName) => ({
    processArea: processName,
    baselineApproach:
      processName === 'Decision management / trade studies'
        ? truncateText(criticalDecisions)
        : truncateText(tailoredProcesses),
    tailoringDecision: inferProcessTailoringDecision(processName, tailoredProcesses),
    rationale:
      processName === 'Technical reviews and audits'
        ? truncateText(`${tailoringRationale} Review cadence: ${plannedReviews}`)
        : truncateText(tailoringRationale),
    governingEvidence:
      processName === 'Verification and validation'
        ? truncateText(`${entryExitGates} Artifacts: ${processArtifacts}`)
        : truncateText(processArtifacts),
    reviewHook:
      processName === 'Technical reviews and audits'
        ? truncateText(plannedReviews)
        : truncateText(tailoringReferences),
  }));

  return {
    artifactKey: 'appendix.a',
    kind: 'matrix',
    columns: [
      { key: 'processArea', label: 'Process area' },
      { key: 'baselineApproach', label: 'Current baseline approach' },
      { key: 'tailoringDecision', label: 'Tailoring decision' },
      { key: 'rationale', label: 'Rationale' },
      { key: 'governingEvidence', label: 'Governing evidence / artifacts' },
      { key: 'reviewHook', label: 'Review / approval hook' },
    ],
    rows,
    notes: [
      'This matrix is intentionally deterministic: it converts guided process inputs into editable tailoring rows without inventing waiver authority.',
      `Compliance/tailoring reference seed: ${truncateText(tailoringReferences, 180)}`,
    ],
    summary: {
      headline: 'Process tailoring matrix seeded from the new guided process, review, and compliance inputs.',
      stats: [
        { label: 'Rows', value: String(rows.length) },
        { label: 'Planned reviews referenced', value: String(buildReviewList(plannedReviews).length) },
        { label: 'Tailoring rationale captured', value: tailoringRationale.includes('still needs') ? 'No' : 'Yes' },
      ],
    },
  };
}

async function buildReviewCriteriaArtifact(projectId: string): Promise<ArtifactContent> {
  const profiles = await prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } });
  const profileMap = buildProfileMap(profiles);
  const reviews = profileMap.get('reviews') ?? {};
  const vv = profileMap.get('verification_and_validation') ?? {};
  const schedule = profileMap.get('schedule_and_resources') ?? {};
  const config = profileMap.get('configuration_management') ?? {};

  const plannedReviews = getProfileText(reviews, ['plannedReviews'], 'SRR; PDR; CDR; TRR');
  const reviewObjectives = getProfileText(reviews, ['reviewObjectives'], 'Review objectives still need to be captured.');
  const entryCriteriaApproach = getProfileText(reviews, ['entryCriteriaApproach'], 'Entry criteria approach still needs guided input.');
  const exitCriteriaApproach = getProfileText(reviews, ['exitCriteriaApproach'], 'Exit criteria approach still needs guided input.');
  const verificationArtifacts = getProfileText(vv, ['verificationArtifacts'], 'Verification evidence artifacts are not captured yet.');
  const readinessApproach = getProfileText(vv, ['verificationReadinessApproach'], 'Verification readiness approach is not captured yet.');
  const milestones = getProfileText(schedule, ['majorMilestones'], 'Major milestones not captured yet.');
  const dependencies = getProfileText(schedule, ['criticalDependencies'], 'Critical dependencies not captured yet.');
  const managedBaselines = getProfileText(config, ['managedBaselines'], 'Managed baselines not captured yet.');

  const rows = buildReviewList(plannedReviews).map((reviewName, index) => ({
    review: reviewName,
    objective: index === 0 ? truncateText(reviewObjectives) : truncateText(`${reviewObjectives} Milestone context: ${milestones}`),
    entryCriteria: truncateText(`${entryCriteriaApproach} Baselines: ${managedBaselines}`),
    exitCriteria: truncateText(`${exitCriteriaApproach} Dependencies/action closure: ${dependencies}`),
    evidence: truncateText(`${verificationArtifacts} Readiness: ${readinessApproach}`),
    followUp: 'Confirm review package ownership, action closure authority, and approval record.',
  }));

  return {
    artifactKey: 'appendix.b',
    kind: 'table',
    columns: [
      { key: 'review', label: 'Review / audit event' },
      { key: 'objective', label: 'Primary objective' },
      { key: 'entryCriteria', label: 'Entry criteria' },
      { key: 'exitCriteria', label: 'Exit criteria' },
      { key: 'evidence', label: 'Required evidence package' },
      { key: 'followUp', label: 'Follow-up / owner note' },
    ],
    rows,
    notes: [
      'Seeded from guided review controls rather than inferred review doctrine; users can now edit each event line directly.',
      `Schedule anchor context: ${truncateText(milestones, 180)}`,
    ],
    summary: {
      headline: 'Technical review criteria table seeded from planned review events, V&V readiness logic, and schedule inputs.',
      stats: [
        { label: 'Rows', value: String(rows.length) },
        { label: 'Review events with explicit seed', value: String(buildReviewList(plannedReviews).length) },
        { label: 'Baseline control captured', value: managedBaselines.includes('not captured yet') ? 'No' : 'Yes' },
      ],
    },
  };
}

async function buildTradeStudyArtifact(projectId: string): Promise<ArtifactContent> {
  const [project, architecture, requirements, risks, profiles] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, goals: true, objectives: true },
    }),
    prisma.architecture.findFirst({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: { title: true, status: true, version: true, decisionOverview: true },
    }),
    prisma.requirement.findMany({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }],
      take: 3,
      select: { text: true, status: true },
    }),
    prisma.risk.findMany({
      where: { projectId, status: 'OPEN' },
      take: 3,
      select: { riskCategory: true, riskLevel: true },
    }),
    prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } }),
  ]);

  const profileMap = buildProfileMap(profiles);
  const baseline = profileMap.get('technical_baseline') ?? {};
  const cost = profileMap.get('cost_and_value') ?? {};
  const risksProfile = profileMap.get('risk_and_opportunity') ?? {};
  const schedule = profileMap.get('schedule_and_resources') ?? {};

  const requirementDriver = requirements[0]?.text ? requirements[0].text.slice(0, 120) : getProfileText(cost, ['costTradeStudyPlan', 'majorCostDrivers'], 'Key performance and mission requirements still need to be captured.');
  const riskDriver = risks[0]
    ? `${risks[0].riskCategory} / ${risks[0].riskLevel} open risk posture`
    : getProfileText(risksProfile, ['riskMethod', 'escalationThresholds'], 'No explicit open risk driver recorded yet');
  const architectureDriver =
    architecture?.decisionOverview?.slice(0, 120) ||
    getProfileText(baseline, ['criticalDecisions', 'baselineDescription'], `${architecture?.title ?? 'Architecture baseline'} needs explicit decision capture.`);
  const tradePlan = getProfileText(cost, ['costTradeStudyPlan', 'valueEngineeringApproach'], 'Trade-study plan still needs guided input.');
  const scheduleDriver = getProfileText(schedule, ['majorMilestones', 'scheduleRiskAreas'], 'Schedule driver still needs guided input.');

  const rows: ArtifactRow[] = [
    {
      decisionId: 'TS-001',
      topic: 'System architecture baseline',
      driver: architectureDriver,
      options: architecture ? 'Mature current baseline; restructure allocation; hold architecture review' : 'Create baseline; decompose candidate architectures; hold architecture kickoff',
      selectedOption: architecture ? 'Current baseline retained pending next review' : 'TBD',
      rationale: architecture ? `Latest workspace ${architecture.title} v${architecture.version} exists and should be used as the decision anchor.` : 'Architecture workspace is not mature enough to support a selected option.',
      status: architecture ? 'Open – baseline exists' : 'Open – seed only',
      followUp: truncateText(`Record alternatives, evaluation criteria, and selected rationale after the next technical review. Schedule context: ${scheduleDriver}`),
    },
    {
      decisionId: 'TS-002',
      topic: 'Requirement / verification strategy',
      driver: requirementDriver,
      options: 'Tighten requirement allocation; add verification-first planning; defer to subsystem teams',
      selectedOption: 'Verification-first planning seed',
      rationale: truncateText(`Current SEMP evidence already includes requirement and verification artifacts, so the register should track the coverage decisions explicitly. Trade-study plan: ${tradePlan}`),
      status: requirements.length > 0 ? 'In work' : 'Blocked',
      followUp: 'Capture method trades and link them to the VCRM summary rows.',
    },
    {
      decisionId: 'TS-003',
      topic: 'Risk-driven technical trades',
      driver: riskDriver,
      options: 'Mitigate by design; mitigate by verification; accept residual risk with review gate',
      selectedOption: risks[0] ? 'TBD' : 'No risk candidate yet',
      rationale: truncateText(`Open risks should produce explicit trade records so mitigation decisions are reviewable. Guided risk method: ${getProfileText(risksProfile, ['riskMethod'], 'not captured')}`),
      status: risks[0] ? 'Open' : 'Seed only',
      followUp: 'Add owners, evaluation criteria, and final decisions once a trade is run.',
    },
  ];

  return {
    artifactKey: 'appendix.c',
    kind: 'register',
    columns: [
      { key: 'decisionId', label: 'Decision ID' },
      { key: 'topic', label: 'Topic' },
      { key: 'driver', label: 'Decision driver' },
      { key: 'options', label: 'Options / alternatives' },
      { key: 'selectedOption', label: 'Selected option' },
      { key: 'rationale', label: 'Rationale' },
      { key: 'status', label: 'Status' },
      { key: 'followUp', label: 'Follow-up' },
    ],
    rows,
    notes: [
      `Seeded for ${project?.name ?? 'the project'} from architecture, requirement, and risk posture.`,
      `Trade / value plan input: ${truncateText(tradePlan, 180)}`,
      'This is intentionally a shell: real trade criteria and decision authority still need manual completion.',
    ],
    summary: {
      headline: 'Trade-study register shell seeded from current technical baseline signals.',
      stats: [
        { label: 'Rows', value: String(rows.length) },
        { label: 'Architecture workspace present', value: architecture ? 'Yes' : 'No' },
        { label: 'Open risks sampled', value: String(risks.length) },
      ],
    },
  };
}

async function buildComplianceArtifact(projectId: string): Promise<ArtifactContent> {
  const [project, requirementCount, testCaseCount, riskCount, profiles] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: { applicableStandards: true },
    }),
    prisma.requirement.count({ where: { projectId } }),
    prisma.testCase.count({ where: { projectId } }),
    prisma.risk.count({ where: { projectId } }),
    prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } }),
  ]);

  const profileMap = buildProfileMap(profiles);
  const compliance = profileMap.get('compliance') ?? {};
  const references = profileMap.get('references') ?? {};
  const config = profileMap.get('configuration_management') ?? {};
  const reviews = profileMap.get('reviews') ?? {};

  const governingStandards = getProfileText(compliance, ['governingStandards'], 'No governing standard set captured yet.');
  const tailoringReferences = getProfileText(compliance, ['tailoringReferences'], 'No tailoring references captured yet.');
  const complianceMethod = getProfileText(compliance, ['complianceMethod'], 'Compliance method still needs guided input.');
  const complianceOwners = getProfileText(compliance, ['complianceOwners'], 'Compliance owner not captured yet.');
  const referenceSet = getProfileText(references, ['referenceDocuments', 'externalReferences', 'referenceRepository'], 'Reference document set not captured yet.');
  const managedBaselines = getProfileText(config, ['managedBaselines'], 'Managed baselines not captured yet.');
  const changeAuthority = getProfileText(config, ['changeControlBoard'], 'Change authority not captured yet.');
  const plannedReviews = getProfileText(reviews, ['plannedReviews'], 'Planned reviews not captured yet.');

  const clauses = [
    {
      clause: 'Technical planning and control',
      obligation: 'Define how the technical effort is planned, governed, and updated.',
      status: governingStandards.includes('No governing') ? 'Seed only' : 'Partial evidence',
      evidence: truncateText(`${governingStandards} Method: ${complianceMethod}`),
      gap: 'Add the governing planning basis, explicit clause mapping, and program approval record.',
    },
    {
      clause: 'Requirements and technical baseline',
      obligation: 'Maintain the requirement baseline and technical traceability.',
      status: requirementCount > 0 ? 'Evidence present' : 'Blocked',
      evidence: requirementCount > 0 ? truncateText(`${requirementCount} requirement(s) in project baseline. Baseline control: ${managedBaselines}`) : 'No requirements captured',
      gap: requirementCount > 0 ? 'Expand clause-specific rationale, trace references, and approval hooks.' : 'Populate the requirement baseline first.',
    },
    {
      clause: 'Verification and validation',
      obligation: 'Define the V&V approach, responsibilities, and closure evidence.',
      status: testCaseCount > 0 ? 'Evidence present' : 'Blocked',
      evidence: testCaseCount > 0 ? truncateText(`${testCaseCount} verification case(s). Planned reviews: ${plannedReviews}`) : 'No verification cases captured',
      gap: 'Add standards references, acceptance authority mapping, and review closure criteria.',
    },
    {
      clause: 'Risk and issue management',
      obligation: 'Show how technical risk and issues are identified, managed, and closed.',
      status: riskCount > 0 ? 'Evidence present' : 'Partial evidence',
      evidence: riskCount > 0 ? `${riskCount} risk record(s)` : 'Narrative only; no risk register evidence yet',
      gap: 'Tie clause coverage to risk review criteria and escalation thresholds.',
    },
    {
      clause: 'Configuration and data management',
      obligation: 'Describe baselines, change control, and technical data products.',
      status: changeAuthority.includes('not captured') ? 'Seed only' : 'Partial evidence',
      evidence: truncateText(`${changeAuthority} Baselines: ${managedBaselines}`),
      gap: 'Capture CCB / data control authority, technical data products, and governing process references.',
    },
    {
      clause: 'Tailoring and review governance',
      obligation: 'Document approved tailoring decisions, review authorities, and compliance ownership.',
      status: tailoringReferences.includes('No tailoring') && complianceOwners.includes('not captured yet') ? 'Seed only' : 'Partial evidence',
      evidence: truncateText(`${tailoringReferences} Owners: ${complianceOwners}`),
      gap: 'Add approval authority, dated tailoring source, and review sign-off path.',
    },
  ];

  return {
    artifactKey: 'appendix.e',
    kind: 'matrix',
    columns: [
      { key: 'clause', label: '24748-4 expectation area' },
      { key: 'obligation', label: 'Program obligation' },
      { key: 'status', label: 'Current status' },
      { key: 'evidence', label: 'Current evidence' },
      { key: 'gap', label: 'Gap / next action' },
    ],
    rows: clauses,
    notes: [
      project?.applicableStandards ? `Project standards context: ${project.applicableStandards}` : 'Add standards context in project metadata for stronger clause mapping.',
      `Reference set seed: ${truncateText(referenceSet, 180)}`,
      'This MVP matrix is a clause-area shell, not a full line-by-line standard interpretation.',
    ],
    summary: {
      headline: 'Compliance matrix shell generated from current project evidence and SEMP guided inputs.',
      stats: [
        { label: 'Rows', value: String(clauses.length) },
        { label: 'Requirement evidence', value: String(requirementCount) },
        { label: 'Verification evidence', value: String(testCaseCount) },
        { label: 'Compliance owners captured', value: complianceOwners.includes('not captured yet') ? 'No' : 'Yes' },
      ],
    },
  };
}


async function buildStaffingArtifact(projectId: string): Promise<ArtifactContent> {
  const [profiles, requirementCount, architectureCount, verificationCount, riskCount] = await Promise.all([
    prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } }),
    prisma.requirement.count({ where: { projectId } }),
    prisma.architecture.count({ where: { projectId } }),
    prisma.testCase.count({ where: { projectId } }),
    prisma.risk.count({ where: { projectId } }),
  ]);

  const profileMap = buildProfileMap(profiles);
  const staffing = profileMap.get('training_and_staffing') ?? {};
  const organization = profileMap.get('organization') ?? {};
  const communications = profileMap.get('communications') ?? {};
  const reviews = profileMap.get('reviews') ?? {};
  const schedule = profileMap.get('schedule_and_resources') ?? {};

  const staffingProfile = getProfileText(staffing, ['staffingProfile'], 'No staffing profile captured yet.');
  const criticalSkills = getProfileText(staffing, ['criticalSkills'], 'Critical skills and resource gaps still need guided input.');
  const trainingNeeds = getProfileText(staffing, ['trainingNeeds'], 'Training needs still need guided input.');
  const resourceSupportPlan = getProfileText(staffing, ['resourceSupportPlan'], 'Gap mitigation plan still needs guided input.');
  const roleAssignments = getProfileText(organization, ['roleAssignments'], 'Role assignments and RACI summary still need guided input.');
  const decisionAuthorities = getProfileText(organization, ['decisionAuthorities'], 'Decision authorities still need guided input.');
  const technicalForums = getProfileText(communications, ['technicalForums'], 'Technical forums still need guided input.');
  const communicationCadence = getProfileText(communications, ['communicationCadence'], 'Communication cadence still needs guided input.');
  const plannedReviews = getProfileText(reviews, ['plannedReviews'], 'SRR; PDR; CDR; TRR');
  const majorMilestones = getProfileText(schedule, ['majorMilestones'], 'Major milestones not captured yet.');

  const staffingItems = splitStructuredText(staffingProfile);
  const roleItems = splitStructuredText(roleAssignments);
  const skillsItems = splitStructuredText(criticalSkills);
  const trainingItems = splitStructuredText(trainingNeeds);
  const reviewList = buildReviewList(plannedReviews);
  const milestoneItems = splitStructuredText(majorMilestones);

  const roleSeeds = [
    {
      role: 'SE leadership / governance',
      ownership: getOwnershipSource(roleItems, ['systems engineering', 'se lead', 'chief engineer'], ['lead', 'chief']),
      demandSignal: firstMatchingItem(staffingItems, ['lead', 'systems engineering', 'se']) || staffingItems[0] || '',
      criticalSkill: firstMatchingItem(skillsItems, ['lead', 'systems', 'decision', 'authority']),
      training: firstMatchingItem(trainingItems, ['lead', 'governance', 'process', 'review']),
      phase: reviewList[0] || milestoneItems[0] || 'Program start',
    },
    {
      role: 'Requirements / MBSE',
      ownership: getOwnershipSource(roleItems, ['requirement', 'mbse'], ['architecture']),
      demandSignal: firstMatchingItem(staffingItems, ['requirement', 'mbse', 'model']) || staffingItems[1] || '',
      criticalSkill: firstMatchingItem(skillsItems, ['requirement', 'mbse', 'model']),
      training: firstMatchingItem(trainingItems, ['requirement', 'mbse', 'model']),
      phase: milestoneItems[0] || reviewList[0] || 'Requirements baseline',
    },
    {
      role: 'Architecture / integration',
      ownership: getOwnershipSource(roleItems, ['architecture', 'integration', 'interface'], ['design']),
      demandSignal: firstMatchingItem(staffingItems, ['architecture', 'integration', 'interface']) || staffingItems[2] || '',
      criticalSkill: firstMatchingItem(skillsItems, ['architecture', 'integration', 'interface']),
      training: firstMatchingItem(trainingItems, ['architecture', 'integration', 'tool']),
      phase: reviewList[1] || milestoneItems[1] || 'Architecture maturation',
    },
    {
      role: 'Verification / validation',
      ownership: getOwnershipSource(roleItems, ['verification', 'validation', 'test'], ['vv']),
      demandSignal: firstMatchingItem(staffingItems, ['verification', 'validation', 'test']) || staffingItems[3] || '',
      criticalSkill: firstMatchingItem(skillsItems, ['verification', 'validation', 'test']),
      training: firstMatchingItem(trainingItems, ['verification', 'validation', 'test']),
      phase: reviewList[2] || milestoneItems[2] || 'Verification readiness',
    },
    {
      role: 'Configuration / technical data',
      ownership: getOwnershipSource(roleItems, ['configuration', 'data', 'ccb'], ['control']),
      demandSignal: firstMatchingItem(staffingItems, ['configuration', 'data', 'ccb']) || staffingItems[4] || '',
      criticalSkill: firstMatchingItem(skillsItems, ['configuration', 'data', 'baseline']),
      training: firstMatchingItem(trainingItems, ['configuration', 'data', 'baseline']),
      phase: reviewList[3] || milestoneItems[3] || 'Baseline control',
    },
    {
      role: 'Specialty engineering / surge support',
      ownership: getOwnershipSource(roleItems, ['safety', 'quality', 'manufacturing', 'supplier', 'specialty'], ['support']),
      demandSignal: firstMatchingItem(staffingItems, ['surge', 'specialty', 'support', 'safety', 'quality']) || staffingItems[5] || '',
      criticalSkill: firstMatchingItem(skillsItems, ['safety', 'quality', 'supplier', 'specialty', 'backup']) || skillsItems[0] || '',
      training: firstMatchingItem(trainingItems, ['operator', 'certification', 'user', 'special']) || trainingItems[0] || '',
      phase: milestoneItems[4] || reviewList[reviewList.length - 1] || 'Late integration / delivery',
    },
  ];

  const rows = roleSeeds.map((seed) => ({
    role: seed.role,
    ownership: buildSnippet(seed.ownership, roleAssignments),
    staffingNeed: buildSnippet(seed.demandSignal, staffingProfile),
    criticalSkill: buildSnippet(seed.criticalSkill, criticalSkills),
    trainingEnablement: buildSnippet(seed.training, trainingNeeds),
    phaseFocus: buildSnippet(seed.phase, majorMilestones),
    governanceHook: buildSnippet(`${technicalForums} Cadence: ${communicationCadence}. Authority: ${decisionAuthorities}`, 'Define governance forums and decision authority.'),
  }));

  return {
    artifactKey: 'appendix.g',
    kind: 'table',
    columns: [
      { key: 'role', label: 'SE role / lane' },
      { key: 'ownership', label: 'Primary owner / authority' },
      { key: 'staffingNeed', label: 'Demand / loading signal' },
      { key: 'criticalSkill', label: 'Critical skill / gap' },
      { key: 'trainingEnablement', label: 'Training / enablement' },
      { key: 'phaseFocus', label: 'Phase / milestone focus' },
      { key: 'governanceHook', label: 'Governance / review hook' },
    ],
    rows,
    notes: [
      `Gap closure / support plan: ${truncateText(resourceSupportPlan, 180)}`,
      'This artifact stays deterministic by mapping guided staffing, organization, and communication inputs into a fixed editable role table.',
      `Project evidence context — requirements: ${requirementCount}, architectures: ${architectureCount}, verification cases: ${verificationCount}, risks: ${riskCount}.`,
    ],
    summary: {
      headline: 'SE staffing profile seeded from staffing, governance, communication, and review inputs so Appendix G starts as an editable role-loading baseline.',
      stats: [
        { label: 'Rows', value: String(rows.length) },
        { label: 'Planned reviews referenced', value: String(reviewList.length) },
        { label: 'Critical skill items captured', value: String(skillsItems.length) },
        { label: 'Training items captured', value: String(trainingItems.length) },
      ],
    },
  };
}

async function buildMasterScheduleArtifact(projectId: string): Promise<ArtifactContent> {
  const [profiles, requirementCount, verificationCount, riskCount] = await Promise.all([
    prisma.sempInputProfile.findMany({ where: { projectId }, select: { slug: true, dataJson: true } }),
    prisma.requirement.count({ where: { projectId } }),
    prisma.testCase.count({ where: { projectId } }),
    prisma.risk.count({ where: { projectId } }),
  ]);

  const profileMap = buildProfileMap(profiles);
  const schedule = profileMap.get('schedule_and_resources') ?? {};
  const reviews = profileMap.get('reviews') ?? {};
  const lifecycle = profileMap.get('lifecycle') ?? {};
  const staffing = profileMap.get('training_and_staffing') ?? {};
  const organization = profileMap.get('organization') ?? {};

  const majorMilestones = getProfileText(schedule, ['majorMilestones'], 'Major milestones not captured yet.');
  const criticalDependencies = getProfileText(schedule, ['criticalDependencies'], 'Critical dependencies not captured yet.');
  const resourceAllocation = getProfileText(schedule, ['resourceAllocation'], 'Resource allocation summary not captured yet.');
  const scheduleRiskAreas = getProfileText(schedule, ['scheduleRiskAreas'], 'Schedule / resource risk areas not captured yet.');
  const plannedReviews = getProfileText(reviews, ['plannedReviews'], 'SRR; PDR; CDR; TRR');
  const reviewObjectives = getProfileText(reviews, ['reviewObjectives'], 'Review objectives still need to be captured.');
  const lifecycleModel = getProfileText(lifecycle, ['lifecycleModel'], 'Lifecycle model still needs guided input.');
  const lifecyclePhase = getProfileText(lifecycle, ['currentPhase'], 'Current phase still needs guided input.');
  const staffingProfile = getProfileText(staffing, ['staffingProfile'], 'Staffing profile not captured yet.');
  const resourceSupportPlan = getProfileText(staffing, ['resourceSupportPlan'], 'Staffing support plan not captured yet.');
  const decisionAuthorities = getProfileText(organization, ['decisionAuthorities'], 'Decision authorities not captured yet.');

  const milestoneItems = splitStructuredText(majorMilestones);
  const dependencyItems = splitStructuredText(criticalDependencies);
  const riskItems = splitStructuredText(scheduleRiskAreas);
  const reviewList = buildReviewList(plannedReviews);
  const scheduleRows = [
    {
      workstream: 'SE planning and baseline setup',
      anchor: milestoneItems[0] || reviewList[0] || 'Initial SEMP / baseline kickoff',
      timingWindow: lifecyclePhase || 'Current phase needs guided input',
      dependencies: dependencyItems[0] || criticalDependencies,
      resourceAlignment: resourceAllocation,
      riskWatch: riskItems[0] || scheduleRiskAreas,
      reviewGate: reviewList[0] || 'Initial governance review',
    },
    {
      workstream: 'Requirements and architecture maturation',
      anchor: milestoneItems[1] || reviewList[1] || 'Requirements / architecture baseline',
      timingWindow: buildSnippet(`${lifecycleModel}. ${reviewObjectives}`, lifecycleModel, 120),
      dependencies: dependencyItems[1] || dependencyItems[0] || criticalDependencies,
      resourceAlignment: staffingProfile,
      riskWatch: riskItems[1] || riskItems[0] || scheduleRiskAreas,
      reviewGate: reviewList[1] || reviewList[0] || 'Architecture review',
    },
    {
      workstream: 'Technical review campaign',
      anchor: reviewList.join(', '),
      timingWindow: buildSnippet(reviewObjectives, 'Review objectives need guided input.'),
      dependencies: dependencyItems[2] || criticalDependencies,
      resourceAlignment: buildSnippet(`${resourceAllocation} Staffing support: ${resourceSupportPlan}`, resourceAllocation),
      riskWatch: buildSnippet(`${scheduleRiskAreas} Open risks in register: ${riskCount}.`, scheduleRiskAreas),
      reviewGate: buildSnippet(decisionAuthorities, 'Review authority chain needs guided input.'),
    },
    {
      workstream: 'Integration and verification readiness',
      anchor: milestoneItems[2] || reviewList[2] || 'Integration / test readiness',
      timingWindow: verificationCount > 0 ? `${verificationCount} verification case(s) currently available.` : 'Verification evidence still needs to mature.',
      dependencies: dependencyItems[3] || dependencyItems[1] || criticalDependencies,
      resourceAlignment: buildSnippet(staffingProfile, 'Add staffing profile for integration and verification support.'),
      riskWatch: buildSnippet(riskItems[2] || '', scheduleRiskAreas),
      reviewGate: reviewList[2] || 'TRR / verification gate',
    },
    {
      workstream: 'Delivery, transition, and closeout',
      anchor: milestoneItems[3] || milestoneItems[milestoneItems.length - 1] || 'Release / delivery milestone',
      timingWindow: buildSnippet(`Lifecycle model: ${lifecycleModel}`, lifecycleModel),
      dependencies: dependencyItems[4] || dependencyItems[dependencyItems.length - 1] || criticalDependencies,
      resourceAlignment: buildSnippet(resourceSupportPlan, 'Capture delivery support / closeout plan.'),
      riskWatch: buildSnippet(`${scheduleRiskAreas} Requirements baseline size: ${requirementCount}.`, scheduleRiskAreas),
      reviewGate: reviewList[reviewList.length - 1] || 'Final acceptance / closeout review',
    },
  ].map((row) => ({
    workstream: row.workstream,
    anchor: buildSnippet(row.anchor, majorMilestones),
    timingWindow: buildSnippet(row.timingWindow, lifecycleModel),
    dependencies: buildSnippet(row.dependencies, criticalDependencies),
    resourceAlignment: buildSnippet(row.resourceAlignment, resourceAllocation),
    riskWatch: buildSnippet(row.riskWatch, scheduleRiskAreas),
    reviewGate: buildSnippet(row.reviewGate, plannedReviews),
  }));

  return {
    artifactKey: 'appendix.h',
    kind: 'table',
    columns: [
      { key: 'workstream', label: 'SEMS workstream' },
      { key: 'anchor', label: 'Milestone / anchor event' },
      { key: 'timingWindow', label: 'Phase / timing window' },
      { key: 'dependencies', label: 'Critical dependencies' },
      { key: 'resourceAlignment', label: 'Resource / staffing alignment' },
      { key: 'riskWatch', label: 'Schedule / path watch item' },
      { key: 'reviewGate', label: 'Review / decision gate' },
    ],
    rows: scheduleRows,
    notes: [
      'This is an SEMS support artifact, not a replacement for a date-driven IMS export; it gives the author an editable deterministic seed aligned to the guided schedule inputs.',
      `Resource support overlay: ${truncateText(resourceSupportPlan, 180)}`,
      `Project evidence context — requirements: ${requirementCount}, verification cases: ${verificationCount}, risks: ${riskCount}.`,
    ],
    summary: {
      headline: 'SE master schedule support artifact seeded from milestones, dependencies, review gates, lifecycle posture, and staffing/resource inputs.',
      stats: [
        { label: 'Rows', value: String(scheduleRows.length) },
        { label: 'Milestone items captured', value: String(milestoneItems.length) },
        { label: 'Dependency items captured', value: String(dependencyItems.length) },
        { label: 'Risk watch items captured', value: String(riskItems.length) },
      ],
    },
  };
}

async function generateArtifactContent(projectId: string, artifactKey: ArtifactDefinition['key']) {
  switch (artifactKey) {
    case 'artifact.vcrm_summary':
      return buildVcrmArtifact(projectId);
    case 'appendix.a':
      return buildTailoringArtifact(projectId);
    case 'appendix.b':
      return buildReviewCriteriaArtifact(projectId);
    case 'appendix.c':
      return buildTradeStudyArtifact(projectId);
    case 'appendix.e':
      return buildComplianceArtifact(projectId);
    case 'appendix.g':
      return buildStaffingArtifact(projectId);
    case 'appendix.h':
      return buildMasterScheduleArtifact(projectId);
  }
}

function serializeArtifact(artifact: {
  id: string;
  projectId: string;
  documentId: string;
  sectionId: string | null;
  type: 'MATRIX' | 'REGISTER' | 'TABLE' | 'APPENDIX' | 'NOTE';
  name: string;
  status: string;
  contentJson: unknown;
  contentMarkdown: string | null;
  metadataJson: unknown;
  createdAt: Date;
  updatedAt: Date;
}) {
  const metadata = asRecord(artifact.metadataJson);
  const artifactKey = asString(metadata.artifactKey);
  const content = asRecord(artifact.contentJson) as ArtifactContent;

  return {
    id: artifact.id,
    projectId: artifact.projectId,
    documentId: artifact.documentId,
    sectionId: artifact.sectionId,
    artifactKey,
    name: artifact.name,
    type: artifact.type,
    status: artifact.status,
    description: asString(metadata.description),
    contentJson: content,
    contentMarkdown: artifact.contentMarkdown,
    generatedAt: asString(metadata.generatedAt) || null,
    createdAt: toIsoString(artifact.createdAt),
    updatedAt: toIsoString(artifact.updatedAt),
  };
}

export async function ensureSempArtifacts(documentId: string, projectId: string) {
  const sections = await prisma.sempSection.findMany({
    where: { documentId, sectionKey: { in: artifactDefinitions.map((definition) => definition.sectionKey) } },
    select: { id: true, sectionKey: true },
  });
  const sectionByKey = new Map(sections.map((section) => [section.sectionKey, section.id] as const));

  for (const definition of artifactDefinitions) {
    const existing = await prisma.sempArtifact.findFirst({
      where: { documentId, name: definition.name },
      select: { id: true },
    });

    if (existing) {
      continue;
    }

    const content = await generateArtifactContent(projectId, definition.key);
    const now = new Date();

    await prisma.sempArtifact.create({
      data: {
        documentId,
        projectId,
        sectionId: sectionByKey.get(definition.sectionKey) ?? null,
        type: definition.type,
        name: definition.name,
        status: 'GENERATED',
        contentJson: content as any,
        contentMarkdown: contentToMarkdown(content),
        metadataJson: {
          artifactKey: definition.key,
          description: definition.description,
          generatedAt: toIsoString(now),
          mode: 'deterministic-v1',
        } as any,
      },
    });
  }
}

export async function loadSempArtifacts(projectId: string) {
  const artifacts = await prisma.sempArtifact.findMany({
    where: { projectId },
    orderBy: [{ createdAt: 'asc' }],
  });

  return artifacts.map(serializeArtifact);
}

export async function loadSempArtifact(projectId: string, artifactKey: string) {
  const definition = getSempArtifactDefinition(artifactKey);
  if (!definition) {
    return null;
  }

  const artifact = await prisma.sempArtifact.findFirst({
    where: { projectId, name: definition.name },
  });

  return artifact ? serializeArtifact(artifact) : null;
}

export async function regenerateSempArtifact(projectId: string, artifactKey: string) {
  const definition = getSempArtifactDefinition(artifactKey);
  if (!definition) {
    throw new Error('SEMP artifact not found');
  }

  const existing = await prisma.sempArtifact.findFirstOrThrow({
    where: { projectId, name: definition.name },
    select: { id: true },
  });

  const content = await generateArtifactContent(projectId, definition.key);
  const now = new Date();

  await prisma.sempArtifact.update({
    where: { id: existing.id },
    data: {
      status: 'GENERATED',
      contentJson: content as any,
      contentMarkdown: contentToMarkdown(content),
      metadataJson: {
        artifactKey: definition.key,
        description: definition.description,
        generatedAt: toIsoString(now),
        mode: 'deterministic-v1',
      } as any,
    },
  });

  const updated = await loadSempArtifact(projectId, artifactKey);
  if (!updated) {
    throw new Error('SEMP artifact not found after regeneration');
  }

  return updated;
}

export async function updateSempArtifact(
  projectId: string,
  artifactKey: string,
  input: {
    status?: string;
    contentJson?: Record<string, unknown> | null;
    contentMarkdown?: string | null;
  },
) {
  const definition = getSempArtifactDefinition(artifactKey);
  if (!definition) {
    throw new Error('SEMP artifact not found');
  }

  const existing = await prisma.sempArtifact.findFirstOrThrow({
    where: { projectId, name: definition.name },
    select: { id: true, contentJson: true, metadataJson: true },
  });

  const nextContent = (input.contentJson ?? existing.contentJson ?? null) as ArtifactContent | null;
  const metadata = asRecord(existing.metadataJson);
  const generatedAt = asString(metadata.generatedAt);
  const rows = Array.isArray(nextContent?.rows) ? nextContent.rows.length : 0;

  await prisma.sempArtifact.update({
    where: { id: existing.id },
    data: {
      status: input.status ?? 'EDITED',
      contentJson: (nextContent as any) ?? undefined,
      contentMarkdown: input.contentMarkdown ?? (nextContent ? contentToMarkdown(nextContent) : undefined),
      metadataJson: {
        ...metadata,
        artifactKey: definition.key,
        description: definition.description,
        generatedAt: generatedAt || null,
        rowCount: rows,
      } as any,
    },
  });

  const updated = await loadSempArtifact(projectId, artifactKey);
  if (!updated) {
    throw new Error('SEMP artifact not found after update');
  }

  return updated;
}
