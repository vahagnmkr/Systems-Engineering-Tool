import { prisma } from '@se-platform/database';
import { toIsoString } from '@/lib/api/serializers';
import { formatInputProfileLabel } from '@/lib/semp/section-definitions';
import { getGuidedSempInputProfileDefinition, getGuidedSempInputProfileFields } from '@/lib/semp/input-profiles';
import { ensureSempWorkspace, loadSempSection } from '@/lib/server/semp';

type DraftMode = 'generate' | 'regenerate';
type EvidenceSourceRecord = {
  key: string;
  label: string;
  status: 'available' | 'partial' | 'missing';
  summary: string;
  count?: number | null;
  details?: string[];
};

type DraftResult = {
  generatedMarkdown: string;
  confidence: number;
  evidenceUsed: EvidenceSourceRecord[];
  missingInputs: string[];
  warnings: string[];
};

function asRecord(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean) : [];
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

  return normalized.length > 0 && !normalized.includes('foundation scaffold. replace with authored or generated content.');
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function sentence(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function bulletList(items: Array<string | null | undefined>) {
  return items
    .map((item) => asString(item))
    .filter(Boolean)
    .map((item) => `- ${item}`)
    .join('\n');
}

function toPhraseList(items: Array<string | null | undefined>) {
  const filtered = items.map((item) => asString(item)).filter(Boolean);
  if (filtered.length === 0) {
    return '';
  }
  if (filtered.length === 1) {
    return filtered[0];
  }
  if (filtered.length === 2) {
    return `${filtered[0]} and ${filtered[1]}`;
  }
  return `${filtered.slice(0, -1).join(', ')}, and ${filtered.at(-1)}`;
}

function uniqueStrings(items: Array<string | null | undefined>) {
  return Array.from(new Set(items.map((item) => asString(item)).filter(Boolean)));
}

function splitListText(value: unknown) {
  return asString(value)
    .split(/\r?\n|[;,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function summarizeProfileSource(slug: string, dataJson: unknown): EvidenceSourceRecord {
  const data = asRecord(dataJson);
  const definition = getGuidedSempInputProfileDefinition(slug);
  const fields = getGuidedSempInputProfileFields(slug);
  const label = definition?.label ?? formatInputProfileLabel(slug);
  const populatedEntries = Object.entries(data).filter(([, value]) => asString(value).length > 0);

  if (fields.length > 0) {
    const missingRequired = fields.filter((field) => field.required && asString(data[field.key]).length === 0);
    return {
      key: slug,
      label,
      status:
        populatedEntries.length === 0 ? 'missing' : missingRequired.length > 0 ? 'partial' : 'available',
      summary: `${populatedEntries.length}/${fields.length} guided field(s) populated.`,
      details: missingRequired.slice(0, 4).map((field) => `missing: ${field.label}`),
      count: populatedEntries.length,
    };
  }

  return {
    key: slug,
    label,
    status: populatedEntries.length > 0 ? 'available' : 'missing',
    summary: populatedEntries.length > 0 ? `${populatedEntries.length} saved value(s) available.` : 'No saved values yet.',
    count: populatedEntries.length,
  };
}

function profileMissingPrompts(slug: string, dataJson: unknown) {
  const definition = getGuidedSempInputProfileDefinition(slug);
  const data = asRecord(dataJson);
  const fields = getGuidedSempInputProfileFields(slug);

  if (fields.length === 0) {
    return Object.keys(data).length > 0 ? [] : [`Add ${formatInputProfileLabel(slug).toLowerCase()} inputs to improve this draft.`];
  }

  return fields
    .filter((field) => field.required && asString(data[field.key]).length === 0)
    .map((field) => `Add ${field.label.toLowerCase()} in ${definition?.label ?? formatInputProfileLabel(slug)}.`);
}

function buildConfidence(evidenceUsed: EvidenceSourceRecord[], missingInputs: string[], warnings: string[]) {
  const evidenceScore = evidenceUsed.reduce((sum, source) => {
    if (source.status === 'available') return sum + 1;
    if (source.status === 'partial') return sum + 0.6;
    return sum + 0.2;
  }, 0);
  const normalizedEvidence = evidenceUsed.length > 0 ? evidenceScore / evidenceUsed.length : 0.5;
  return clamp(Number((0.48 + normalizedEvidence * 0.34 - missingInputs.length * 0.025 - warnings.length * 0.015).toFixed(2)), 0.35, 0.92);
}

export async function generateSempSectionDraft(projectId: string, sectionKey: string, _mode: DraftMode = 'generate') {
  await ensureSempWorkspace(projectId);

  const [
    section,
    project,
    inputProfiles,
    architecture,
    requirements,
    testCases,
    risks,
    requirementsWithVerification,
    requirementsWithRisk,
    requirementsWithArchitecture,
    documentCount,
    indexedDocumentCount,
    projectDocuments,
  ] = await Promise.all([
    prisma.sempSection.findFirst({
      where: { projectId, sectionKey },
      select: {
        id: true,
        documentId: true,
        sectionKey: true,
        title: true,
        contentMarkdown: true,
        generatedMarkdown: true,
        metadataJson: true,
      },
    }),
    prisma.project.findUnique({
      where: { id: projectId },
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
    prisma.sempInputProfile.findMany({
      where: { projectId },
      select: { slug: true, dataJson: true },
    }),
    prisma.architecture.findFirst({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        title: true,
        status: true,
        version: true,
        decisionOverview: true,
        diagramMermaid: true,
      },
    }),
    prisma.requirement.findMany({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }],
      take: 6,
      select: {
        id: true,
        text: true,
        status: true,
        sequenceNumber: true,
        category: {
          select: {
            number: true,
          },
        },
      },
    }),
    prisma.testCase.findMany({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }],
      take: 6,
      select: {
        id: true,
        title: true,
        status: true,
        verificationCriteria: true,
      },
    }),
    prisma.risk.findMany({
      where: { projectId },
      take: 6,
      select: {
        id: true,
        riskLevel: true,
        riskCategory: true,
        status: true,
        mitigations: true,
        sourceRequirementId: true,
      },
    }),
    prisma.requirement.count({ where: { projectId, requirementTestLinks: { some: {} } } }),
    prisma.requirement.count({ where: { projectId, requirementRiskLinks: { some: {} } } }),
    prisma.requirement.count({ where: { projectId, architectureLinks: { some: {} } } }),
    prisma.document.count({ where: { projectId } }),
    prisma.document.count({ where: { projectId, indexed: true } }),
    prisma.document.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'desc' }],
      take: 6,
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

  if (!section) {
    throw new Error('SEMP section not found');
  }

  const inputProfileMap = new Map(inputProfiles.map((profile) => [profile.slug, asRecord(profile.dataJson)]));
  const frontMatter = inputProfileMap.get('front_matter') ?? {};
  const customerContract = inputProfileMap.get('customer_contract') ?? {};
  const lifecycle = inputProfileMap.get('lifecycle') ?? {};
  const organizationBasics = inputProfileMap.get('organization_basics') ?? {};
  const programContext = inputProfileMap.get('program_context') ?? {};
  const technicalBaseline = inputProfileMap.get('technical_baseline') ?? {};
  const verificationAndValidation = inputProfileMap.get('verification_and_validation') ?? {};
  const riskAndOpportunity = inputProfileMap.get('risk_and_opportunity') ?? {};
  const metrics = inputProfileMap.get('metrics') ?? {};
  const references = inputProfileMap.get('references') ?? {};
  const stakeholders = inputProfileMap.get('stakeholders') ?? {};

  const applicableDocumentEntries = uniqueStrings([
    ...splitListText(references.applicableDocuments),
    asString(customerContract.statementOfWork),
    asString(customerContract.customerSepReference),
    asString(project?.applicableStandards),
  ]);
  const referenceDocumentEntries = uniqueStrings([
    ...splitListText(references.referenceDocuments),
    ...projectDocuments.map((document) => document.filename),
  ]);
  const indexedDocumentReferences = projectDocuments
    .filter((document) => document.indexed)
    .map((document) => `${document.filename} (${document.moduleScope.toLowerCase()}, ${document._count.chunks} chunk(s))`);

  const readyTests = testCases.filter((item) => ['READY', 'EXECUTED', 'PASSED'].includes(item.status)).length;
  const executedTests = testCases.filter((item) => ['EXECUTED', 'PASSED'].includes(item.status)).length;
  const openRisks = risks.filter((item) => item.status === 'OPEN').length;
  const mitigatedRisks = risks.filter((item) => item.status === 'MITIGATED').length;

  const evidenceUsed = uniqueStrings(
    [
      'project_metadata',
      asString(frontMatter.documentTitle) ? 'front_matter' : null,
      Object.keys(customerContract).length > 0 ? 'customer_contract' : null,
      Object.keys(lifecycle).length > 0 ? 'lifecycle' : null,
      Object.keys(organizationBasics).length > 0 ? 'organization_basics' : null,
      Object.keys(programContext).length > 0 ? 'program_context' : null,
      Object.keys(technicalBaseline).length > 0 ? 'technical_baseline' : null,
      Object.keys(verificationAndValidation).length > 0 ? 'verification_and_validation' : null,
      Object.keys(riskAndOpportunity).length > 0 ? 'risk_and_opportunity' : null,
      Object.keys(metrics).length > 0 ? 'metrics' : null,
      Object.keys(references).length > 0 ? 'references' : null,
      Object.keys(stakeholders).length > 0 ? 'stakeholders' : null,
      architecture ? 'architecture' : null,
      requirements.length > 0 ? 'requirements' : null,
      testCases.length > 0 ? 'verification' : null,
      risks.length > 0 ? 'risks' : null,
      documentCount > 0 ? 'documents' : null,
    ].filter(Boolean),
  ).map((key) => {
    switch (key) {
      case 'project_metadata':
        return {
          key,
          label: 'Project metadata',
          status: project?.name ? 'available' : 'missing',
          summary: project?.name ? `Project ${project.name} with ${toPhraseList([project.systemType, project.industryDomain]) || 'captured metadata'} available.` : 'Project metadata is sparse.',
          details: uniqueStrings([project?.goals, project?.objectives]).slice(0, 2),
        } satisfies EvidenceSourceRecord;
      case 'architecture':
        return {
          key,
          label: 'Architecture workspace',
          status: architecture ? (asString(architecture.decisionOverview) || asString(architecture.diagramMermaid) ? 'available' : 'partial') : 'missing',
          summary: architecture
            ? `${architecture.title} v${architecture.version} is ${architecture.status.toLowerCase()}${asString(architecture.decisionOverview) ? ' with decision narrative.' : '.'}`
            : 'No architecture evidence yet.',
        } satisfies EvidenceSourceRecord;
      case 'requirements':
        return {
          key,
          label: 'Requirements baseline',
          status: requirements.length > 0 ? 'available' : 'missing',
          summary: requirements.length > 0 ? `${requirements.length} recent requirement(s) sampled for the draft.` : 'No requirements captured yet.',
          count: requirements.length,
        } satisfies EvidenceSourceRecord;
      case 'verification':
        return {
          key,
          label: 'Verification cases',
          status: testCases.length > 0 ? 'available' : 'missing',
          summary: testCases.length > 0 ? `${testCases.length} test case(s) sampled, ${readyTests} are READY or beyond.` : 'No verification evidence yet.',
          count: testCases.length,
        } satisfies EvidenceSourceRecord;
      case 'risks':
        return {
          key,
          label: 'Risk register',
          status: risks.length > 0 ? 'available' : 'missing',
          summary: risks.length > 0 ? `${risks.length} risk(s) sampled, ${openRisks} open and ${mitigatedRisks} mitigated.` : 'No risk evidence yet.',
          count: risks.length,
        } satisfies EvidenceSourceRecord;
      case 'documents':
        return {
          key,
          label: 'Project documents',
          status: documentCount === 0 ? 'missing' : indexedDocumentCount > 0 ? 'available' : 'partial',
          summary:
            documentCount === 0
              ? 'No uploaded project documents are available yet.'
              : `${documentCount} uploaded document(s) available, ${indexedDocumentCount} indexed for evidence use.`,
          details: projectDocuments.slice(0, 4).map((document) => {
            const scope = document.moduleScope.toLowerCase();
            const indexingLabel = document.indexed ? `${document._count.chunks} chunk(s)` : 'not indexed';
            return `${document.filename} (${scope}, ${indexingLabel})`;
          }),
          count: documentCount,
        } satisfies EvidenceSourceRecord;
      default:
        return summarizeProfileSource(key, inputProfileMap.get(key));
    }
  });

  let generatedMarkdown = '';
  const warnings: string[] = [];
  const missingInputs: string[] = [];

  switch (sectionKey) {
    case 'front.cover': {
      missingInputs.push(...profileMissingPrompts('front_matter', frontMatter));
      const documentTitle = asString(frontMatter.documentTitle) || `${project?.name ?? 'Project'} Systems Engineering Management Plan`;
      const versionLabel = asString(frontMatter.versionLabel) || 'Draft';
      const documentId = asString(frontMatter.documentId) || 'TBD';
      const releaseDate = asString(frontMatter.releaseDate) || 'TBD';
      const preparedBy = asString(frontMatter.preparedBy) || asString(organizationBasics.leadOrganization) || 'TBD';
      const releaseAuthority = asString(frontMatter.releaseAuthority) || asString(organizationBasics.chiefEngineer) || 'TBD';
      generatedMarkdown = [
        `# ${documentTitle}`,
        '',
        `**Document ID:** ${documentId}  `,
        `**Version:** ${versionLabel}  `,
        `**Release date:** ${releaseDate}`,
        '',
        '## Program metadata',
        '',
        bulletList([
          `Project: ${project?.name ?? 'TBD'}`,
          `Program: ${asString(customerContract.programName) || project?.name || 'TBD'}`,
          `Customer: ${asString(customerContract.customerName) || 'TBD'}`,
          `Contract: ${asString(customerContract.contractNumber) || 'TBD'}`,
          `Prepared by: ${preparedBy}`,
          `Release authority: ${releaseAuthority}`,
        ]),
        '',
        '## Document purpose',
        '',
        sentence(
          `${documentTitle} establishes the systems engineering management approach for ${project?.name ?? 'the project'}, defining how technical planning, baseline control, verification, risk management, and project integration will be executed and governed.`,
        ),
      ].join('\n');
      break;
    }
    case 'front.approvals': {
      missingInputs.push(...profileMissingPrompts('front_matter', frontMatter));
      if (Object.keys(stakeholders).length === 0 && !asString(organizationBasics.chiefEngineer)) {
        warnings.push('Approval chain is thin; add stakeholder or signatory details before final release.');
      }
      generatedMarkdown = [
        '# Document Approval',
        '',
        '| Role | Name / Organization | Authority | Status |',
        '| --- | --- | --- | --- |',
        `| Preparer | ${asString(frontMatter.preparedBy) || asString(organizationBasics.systemsEngineeringLead) || 'TBD'} | Drafting authority | Draft |`,
        `| Systems Engineering Lead | ${asString(organizationBasics.systemsEngineeringLead) || 'TBD'} | Technical content owner | Pending approval |`,
        `| Chief Engineer | ${asString(organizationBasics.chiefEngineer) || asString(frontMatter.releaseAuthority) || 'TBD'} | Release approval | Pending approval |`,
        `| Lead Organization | ${asString(organizationBasics.leadOrganization) || 'TBD'} | Accountable organization | Pending acknowledgement |`,
        '',
        '## Approval basis',
        '',
        sentence(
          `Approval of this SEMP confirms that the program leadership accepts the defined systems engineering approach, review rhythm, verification posture, and risk management responsibilities for ${project?.name ?? 'the project'}.`,
        ),
      ].join('\n');
      break;
    }
    case 'front.revision_history': {
      missingInputs.push(...profileMissingPrompts('front_matter', frontMatter));
      generatedMarkdown = [
        '# Revision History',
        '',
        '| Revision | Date | Author | Description |',
        '| --- | --- | --- | --- |',
        `| ${asString(frontMatter.versionLabel) || 'Draft'} | ${asString(frontMatter.releaseDate) || 'TBD'} | ${asString(frontMatter.preparedBy) || 'TBD'} | Initial SEMP baseline generated from current project evidence and guided inputs. |`,
        '',
        '## Change control note',
        '',
        sentence('Subsequent revisions should record the reason for change, affected sections, approval authority, and any impacts to technical baselines or verification commitments.'),
      ].join('\n');
      break;
    }
    case '1': {
      missingInputs.push(...profileMissingPrompts('customer_contract', customerContract));
      missingInputs.push(...profileMissingPrompts('lifecycle', lifecycle));
      const scopeSentence = sentence(
        `${project?.name ?? 'This project'} operates in the ${toPhraseList([project?.industryDomain, project?.systemType]) || 'target mission'} context and is being executed for ${asString(customerContract.customerName) || 'the customer'} under ${asString(customerContract.contractNumber) || 'the governing contract'}.`,
      );
      generatedMarkdown = [
        '# 1. Purpose and Scope',
        '',
        '## 1.1 Purpose',
        '',
        sentence(
          `This SEMP defines the technical management approach for ${project?.name ?? 'the project'}, including how requirements, architecture, verification, risk, and technical decision-making are planned, coordinated, reviewed, and matured across the program lifecycle.`,
        ),
        '',
        '## 1.2 Program and customer relationship',
        '',
        scopeSentence,
        asString(customerContract.statementOfWork)
          ? sentence(`The plan aligns to ${customerContract.statementOfWork} and uses ${asString(customerContract.customerSepReference) || 'customer direction and contract references'} as external governing context.`)
          : '',
        '',
        '## 1.3 Scope',
        '',
        sentence(
          `${project?.goals || project?.objectives || 'The current scope covers the project technical baseline, integration planning, verification strategy, and supporting risk posture needed to govern execution.'}`,
        ),
        asString(lifecycle.currentPhase)
          ? sentence(`This initial issue is framed around the ${lifecycle.currentPhase} phase and will be updated as the program progresses through major technical reviews.`)
          : '',
        '',
        '## 1.4 Intended audience and maintenance',
        '',
        bulletList([
          `Primary audience: ${toPhraseList([asString(organizationBasics.systemsEngineeringLead), asString(organizationBasics.chiefEngineer), asString(customerContract.customerName)]) || 'program leadership and technical stakeholders'}`,
          `Document steward: ${asString(frontMatter.preparedBy) || asString(organizationBasics.systemsEngineeringLead) || 'TBD'}`,
          `Update trigger: ${asString(lifecycle.nextMajorReview) || 'major technical review, baseline change, or contract direction update'}`,
        ]),
      ].filter(Boolean).join('\n');
      break;
    }
    case '2': {
      missingInputs.push(...profileMissingPrompts('references', references));
      missingInputs.push(...profileMissingPrompts('customer_contract', customerContract));
      if (applicableDocumentEntries.length === 0 && documentCount === 0) {
        warnings.push('Section 2 is relying on generic placeholders because no governing references or uploaded documents are available yet.');
      }
      generatedMarkdown = [
        '# 2. Applicable and Reference Documents',
        '',
        '## 2.1 Applicable documents',
        '',
        applicableDocumentEntries.length > 0
          ? bulletList(applicableDocumentEntries)
          : '- Capture the governing contract, standards, and customer plan references that formally apply to this effort.',
        '',
        '## 2.2 Reference documents',
        '',
        referenceDocumentEntries.length > 0
          ? bulletList(referenceDocumentEntries.slice(0, 10))
          : '- Add supporting plans, prior baselines, interface documents, and technical references used by the team.',
        '',
        '## 2.3 Uploaded project-document evidence',
        '',
        indexedDocumentReferences.length > 0
          ? bulletList(indexedDocumentReferences.slice(0, 6))
          : documentCount > 0
            ? bulletList(projectDocuments.slice(0, 6).map((document) => `${document.filename} (${document.moduleScope.toLowerCase()}, not indexed yet)`))
            : '- No uploaded project documents are currently available in the workspace.',
        '',
        '## 2.4 Usage note',
        '',
        sentence(
          `${project?.name ?? 'The project'} should treat the applicable-document set as binding technical and program direction, while the reference-document set captures supporting context used to draft, review, and update the SEMP.`,
        ),
        documentCount > 0
          ? sentence(`${indexedDocumentCount}/${documentCount} uploaded project document(s) are already indexed and available for evidence-backed drafting and review.`)
          : '',
      ].filter(Boolean).join('\n');
      break;
    }
    case '3': {
      missingInputs.push(...profileMissingPrompts('lifecycle', lifecycle));
      if (!architecture) {
        warnings.push('Technical summary is weaker without an architecture workspace or technical baseline narrative.');
      }
      generatedMarkdown = [
        '# 3. Technical Summary',
        '',
        '## 3.1 Project / system overview',
        '',
        sentence(
          `${project?.name ?? 'The project'} is a ${toPhraseList([project?.systemType, project?.industryDomain]) || 'technical system'} effort intended to satisfy the program objectives captured in the current project baseline.`,
        ),
        project?.objectives ? sentence(project.objectives) : '',
        '',
        '## 3.2 Key technical objectives',
        '',
        bulletList(
          requirements.slice(0, 4).map((requirement) => `${requirement.category?.number ?? 'REQ'}.${requirement.sequenceNumber ?? '?'}: ${requirement.text}`),
        ) || '- Establish and maintain a credible technical baseline.',
        '',
        '## 3.3 Technical baseline posture',
        '',
        architecture
          ? sentence(
              `${architecture.title} v${architecture.version} is the latest architecture workspace and is currently ${architecture.status.toLowerCase()}. ${asString(architecture.decisionOverview) || 'It should continue to mature into the primary system-level technical narrative and decomposition reference.'}`,
            )
          : sentence('No architecture workspace has been established yet; technical summary content is currently driven mainly by project metadata and the requirement set.'),
        sentence(
          `${requirementsWithArchitecture}/${requirements.length || 1} sampled requirements are already linked to architecture evidence, indicating ${requirements.length > 0 ? 'partial' : 'minimal'} technical traceability coverage in the current baseline.`,
        ),
        '',
        '## 3.4 Constraints, assumptions, and lifecycle framing',
        '',
        bulletList([
          project?.applicableStandards ? `Applicable standards: ${project.applicableStandards}` : null,
          asString(customerContract.statementOfWork) ? `Contract framing: ${customerContract.statementOfWork}` : null,
          asString(lifecycle.lifecycleModel) ? `Lifecycle model: ${lifecycle.lifecycleModel}` : null,
          asString(lifecycle.currentPhase) ? `Current phase: ${lifecycle.currentPhase}` : null,
          asString(lifecycle.nextMajorReview) ? `Next major review: ${lifecycle.nextMajorReview}` : null,
        ]),
      ].filter(Boolean).join('\n');
      break;
    }
    case '10': {
      missingInputs.push(...profileMissingPrompts('lifecycle', lifecycle));
      if (requirements.length === 0 || testCases.length === 0) {
        warnings.push('Verification narrative is first-pass only until requirements and test cases are both populated.');
      }
      generatedMarkdown = [
        '# 10. Verification and Validation',
        '',
        '## 10.1 Strategy',
        '',
        sentence(
          `${project?.name ?? 'The project'} will verify technical compliance by maintaining traceability from requirements to verification evidence, using planned test cases, technical reviews, and baseline updates as the primary control mechanism.`,
        ),
        asString(lifecycle.nextMajorReview)
          ? sentence(`Verification maturity will be reviewed at ${lifecycle.nextMajorReview} and updated as additional verification cases move from draft to ready or executed states.`)
          : '',
        '',
        '## 10.2 Current coverage posture',
        '',
        bulletList([
          `${requirements.length} sampled requirement(s) in the current baseline`,
          `${requirementsWithVerification} sampled requirement(s) already linked to verification evidence`,
          `${testCases.length} sampled test case(s), ${readyTests} READY or beyond, ${executedTests} EXECUTED or PASSED`,
        ]),
        '',
        '## 10.3 VCRM seed',
        '',
        '| Measure | Current posture |',
        '| --- | --- |',
        `| Requirement-to-test linkage | ${requirementsWithVerification}/${requirements.length || 1} sampled requirements |`,
        `| Verification readiness | ${readyTests}/${testCases.length || 1} sampled test cases READY or beyond |`,
        `| Execution maturity | ${executedTests}/${testCases.length || 1} sampled test cases executed or passed |`,
        '',
        '## 10.4 Near-term actions',
        '',
        bulletList([
          'Continue linking requirements to explicit verification methods and cases.',
          'Promote draft test cases to READY before the next major technical review.',
          'Record executed results and residual gaps to support SEMP review readiness.',
        ]),
      ].filter(Boolean).join('\n');
      break;
    }
    case '12': {
      if (risks.length === 0) {
        warnings.push('Risk section is seeded from generic governance language because the risk register is empty.');
      }
      generatedMarkdown = [
        '# 12. Risk, Opportunity, and Issue Management',
        '',
        '## 12.1 Risk posture',
        '',
        sentence(
          `${project?.name ?? 'The project'} manages technical risk through an actively maintained risk register tied back to requirement and verification impacts where possible, with emphasis on early identification, owner assignment, mitigation tracking, and review at the program technical cadence.`,
        ),
        '',
        '## 12.2 Current register snapshot',
        '',
        bulletList([
          `${risks.length} sampled risk record(s) available`,
          `${openRisks} open risk(s) require active mitigation or watch-list management`,
          `${mitigatedRisks} risk(s) have moved to mitigated state`,
          `${requirementsWithRisk}/${requirements.length || 1} sampled requirements currently show a linked risk`,
        ]),
        '',
        '## 12.3 Management approach',
        '',
        risks.length > 0
          ? bulletList(
              risks.slice(0, 4).map((risk, index) => {
                const mitigations = asStringArray(risk.mitigations);
                return `Risk ${index + 1}: ${risk.riskCategory} / ${risk.riskLevel} (${risk.status.toLowerCase()})${mitigations[0] ? ` — lead mitigation: ${mitigations[0]}` : ''}`;
              }),
            )
          : '- Seed the risk register with technical, integration, and verification risks before baseline review.',
        '',
        '## 12.4 Opportunities and issues',
        '',
        sentence(
          `${asString(riskAndOpportunity.opportunityApproach) || 'Opportunity handling'} should be reviewed alongside risks so favorable technical options, schedule pull-ins, and design simplifications are not lost while addressing open issues.`,
        ),
      ].filter(Boolean).join('\n');
      break;
    }
    case '13': {
      if (!asString(organizationBasics.reviewCadence)) {
        warnings.push('Metrics review cadence is inferred; add organization review rhythm for a stronger governance section.');
      }
      generatedMarkdown = [
        '# 13. Metrics and Technical Performance Measurement',
        '',
        '## 13.1 Management intent',
        '',
        sentence(
          `Technical performance metrics for ${project?.name ?? 'the project'} should show whether the requirements baseline is stabilizing, architecture and verification traceability are improving, and technical risk is trending in the right direction before each major review.`,
        ),
        '',
        '## 13.2 Seed metric set',
        '',
        '| Metric | Current signal | Management use |',
        '| --- | --- | --- |',
        `| Requirement approval maturity | ${requirements.filter((item) => item.status === 'APPROVED').length}/${requirements.length || 1} sampled requirements approved | Measures baseline stability |`,
        `| Requirement-to-architecture linkage | ${requirementsWithArchitecture}/${requirements.length || 1} sampled requirements linked | Measures technical decomposition coverage |`,
        `| Requirement-to-verification linkage | ${requirementsWithVerification}/${requirements.length || 1} sampled requirements linked | Measures verification planning completeness |`,
        `| Verification readiness | ${readyTests}/${testCases.length || 1} sampled test cases READY or better | Measures execution preparedness |`,
        `| Open risk count | ${openRisks}/${risks.length || 1} sampled risk(s) open | Measures residual technical exposure |`,
        '',
        '## 13.3 Review and action cadence',
        '',
        bulletList([
          `Review cadence: ${asString(organizationBasics.reviewCadence) || 'weekly technical review with escalation at major program reviews'}`,
          `Next major review anchor: ${asString(lifecycle.nextMajorReview) || 'TBD'}`,
          'Escalate adverse trends when metric movement suggests baseline instability, inadequate verification closure, or risk accumulation.',
        ]),
      ].filter(Boolean).join('\n');
      break;
    }
    case '18': {
      const glossaryEntries = uniqueStrings([
        'SEMP — Systems Engineering Management Plan; the governing technical management plan for the program.',
        'V&V — Verification and Validation; the activities used to confirm the system meets requirements and intended use.',
        'IPT — Integrated Product Team; the cross-functional team responsible for coordinated technical execution.',
        'CCB — Configuration Control Board; the body that adjudicates baseline changes.',
        architecture ? `${architecture.title} — Current named architecture workspace for the project.` : null,
        asString(customerContract.customerSepReference) ? `${customerContract.customerSepReference} — Customer systems engineering governing reference identified for this program.` : null,
        asString(customerContract.programName) ? `${customerContract.programName} — Program name used in the SEMP front matter and contract framing.` : null,
      ]);
      if (glossaryEntries.length < 4) {
        warnings.push('Glossary seed is thin; add project-specific acronyms, external references, and domain terms.');
      }
      generatedMarkdown = [
        '# 18. Acronyms and Glossary',
        '',
        '## 18.1 Acronym and term seed',
        '',
        bulletList(glossaryEntries),
        '',
        '## 18.2 Expansion guidance',
        '',
        sentence(
          `${asString(references.referenceApproach) || 'Add project-specific terms, customer document acronyms, interface names, and verification shorthand'} as the technical baseline and external references mature.`,
        ),
      ].join('\n');
      break;
    }
    default:
      throw new Error('Draft generation is not implemented for this section yet');
  }

  const dedupedMissingInputs = uniqueStrings(missingInputs);
  const dedupedWarnings = uniqueStrings(warnings);
  const confidence = buildConfidence(evidenceUsed, dedupedMissingInputs, dedupedWarnings);

  const metadata = asRecord(section.metadataJson);
  const shouldReplaceContent = !isMeaningfulText(section.contentMarkdown) || section.contentMarkdown === section.generatedMarkdown;
  const now = new Date();

  await prisma.sempSection.update({
    where: {
      documentId_sectionKey: {
        documentId: section.documentId,
        sectionKey,
      },
    },
    data: {
      generatedMarkdown,
      contentMarkdown: shouldReplaceContent ? generatedMarkdown : undefined,
      status: 'READY_FOR_REVIEW',
      confidenceScore: confidence,
      evidenceJson: {
        summary: `Draft generated from ${evidenceUsed.filter((source) => source.status !== 'missing').length} evidence source(s).`,
        sources: evidenceUsed,
        contentStatus: 'available',
      },
      warningsJson: dedupedWarnings,
      metadataJson: {
        ...metadata,
        drafting: {
          mode: 'deterministic-v1',
          generatedAt: toIsoString(now),
          confidence,
          missingInputs: dedupedMissingInputs,
          warnings: dedupedWarnings,
          evidenceUsed,
        },
      },
      lastAnalyzedAt: now,
      lastEditedAt: shouldReplaceContent ? now : undefined,
    },
  });

  const updated = await loadSempSection(projectId, sectionKey);
  if (!updated) {
    throw new Error('SEMP section not found after draft generation');
  }

  return updated;
}
