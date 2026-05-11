type ReviewSeverity = 'INFO' | 'WARNING' | 'ERROR';

export type DraftFinding = {
  sectionId: string | null;
  severity: ReviewSeverity;
  category: string;
  title: string;
  detail: string;
  recommendation?: string | null;
  evidenceJson?: Record<string, unknown> | null;
};

export type ReviewSection = {
  id: string;
  sectionKey: string;
  title: string;
  kind: 'front_matter' | 'section' | 'appendix';
  ordinal: number;
  status: string;
  readinessState: 'ready' | 'partial' | 'blocked';
  readinessScore: number | null;
  generationPolicy: 'auto' | 'manual' | 'assisted' | 'input_required';
  contentMarkdown: string | null;
  generatedMarkdown: string | null;
  missingInputPrompts: string[];
  warnings: string[];
  evidence?: {
    summary?: string | null;
    sources?: Array<{
      key: string;
      label: string;
      status: 'ready' | 'available' | 'missing' | 'partial';
      summary?: string;
    }>;
  } | null;
};

export type ReviewInputProfile = {
  slug: string;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY' | string;
  completionPercent: number;
  dataJson?: Record<string, any> | null;
};

export type ReviewArtifact = {
  artifactKey: string;
  contentJson?: {
    rows?: unknown[];
  } | null;
};

export type SempReviewWorkspaceInput = {
  sections: ReviewSection[];
  inputProfiles: ReviewInputProfile[];
  artifacts: ReviewArtifact[];
};

export type SempReviewContext = {
  project: {
    applicableStandards: string | null;
  } | null;
  requirementCount: number;
  approvedRequirementCount: number;
  requirementsWithTests: number;
  requirementsWithRisks: number;
  testCaseCount: number;
  readyTestCaseCount: number;
  executedTestCaseCount: number;
  riskCount: number;
  openRiskCount: number;
  documentCount: number;
  indexedDocumentCount: number;
};

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function isMeaningfulText(value: string | null | undefined) {
  if (!value) return false;

  const normalized = value
    .replace(/[#_*`>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!normalized) return false;

  return !normalized.includes('foundation scaffold. replace with authored or generated content.');
}

function includesAnyToken(value: string | null | undefined, tokens: string[]) {
  const normalized = (value ?? '').toLowerCase();
  return tokens.some((token) => normalized.includes(token));
}

function pushFinding(store: Map<string, DraftFinding>, finding: DraftFinding) {
  const key = [finding.sectionId ?? 'global', finding.category, finding.title].join('::');
  if (!store.has(key)) {
    store.set(key, finding);
  }
}

export function buildSempReviewFindings(workspace: SempReviewWorkspaceInput, context: SempReviewContext) {
  const findings = new Map<string, DraftFinding>();
  const sectionByKey = new Map(workspace.sections.map((section) => [section.sectionKey, section] as const));
  const profileBySlug = new Map(workspace.inputProfiles.map((profile) => [profile.slug, profile] as const));
  const artifactByKey = new Map(workspace.artifacts.map((artifact) => [artifact.artifactKey, artifact] as const));

  const complianceProfile = profileBySlug.get('compliance');
  const referencesProfile = profileBySlug.get('references');
  const processProfile = profileBySlug.get('processes');
  const reviewProfile = profileBySlug.get('reviews');
  const verificationProfile = profileBySlug.get('verification_and_validation');
  const riskProfile = profileBySlug.get('risk_and_opportunity');

  const vcrmArtifact = artifactByKey.get('artifact.vcrm_summary');
  const complianceArtifact = artifactByKey.get('appendix.e');
  const processArtifact = artifactByKey.get('appendix.a');
  const vcrmRowCount = vcrmArtifact?.contentJson?.rows?.length ?? 0;
  const complianceRowCount = complianceArtifact?.contentJson?.rows?.length ?? 0;
  const processRowCount = processArtifact?.contentJson?.rows?.length ?? 0;
  const standardsText = [
    asString(context.project?.applicableStandards),
    asString(complianceProfile?.dataJson?.governingStandards),
    asString(referencesProfile?.dataJson?.applicableDocuments),
  ]
    .filter(Boolean)
    .join(' | ');

  for (const section of workspace.sections) {
    const sectionText = section.contentMarkdown ?? section.generatedMarkdown ?? '';
    const contentPresent = isMeaningfulText(sectionText);
    const missingSources = (section.evidence?.sources ?? []).filter((source) => source.status === 'missing');
    const partialSources = (section.evidence?.sources ?? []).filter((source) => source.status === 'partial');

    if (!contentPresent && section.generationPolicy !== 'auto') {
      pushFinding(findings, {
        sectionId: section.id,
        severity: section.readinessState === 'blocked' ? 'ERROR' : 'WARNING',
        category: 'missing_section_content',
        title: `${section.title} has no substantive authored content`,
        detail:
          section.readinessState === 'blocked'
            ? `${section.title} is still missing both narrative content and enough upstream evidence to support a credible draft.`
            : `${section.title} has baseline inputs, but the working narrative is still empty or scaffold-only.`,
        recommendation: section.missingInputPrompts[0] ?? `Draft ${section.title} from the current evidence and guided inputs.`,
        evidenceJson: {
          sectionKey: section.sectionKey,
          readinessState: section.readinessState,
          readinessScore: section.readinessScore,
        },
      });
    }

    if (missingSources.length > 0 || partialSources.length > 0) {
      const weakestSources = [...missingSources, ...partialSources].slice(0, 3);
      pushFinding(findings, {
        sectionId: section.id,
        severity: missingSources.length > 0 ? 'ERROR' : 'WARNING',
        category: 'weak_evidence',
        title: `${section.title} is supported by incomplete evidence`,
        detail: `Current evidence gaps for ${section.title}: ${weakestSources.map((source) => `${source.label} (${source.status})`).join(', ')}.`,
        recommendation:
          section.missingInputPrompts[0] ??
          weakestSources[0]?.summary ??
          'Close the highest-impact evidence gap before treating this section as review-ready.',
        evidenceJson: {
          sectionKey: section.sectionKey,
          missingSources: missingSources.map((source) => source.key),
          partialSources: partialSources.map((source) => source.key),
        },
      });
    }
  }

  const referencesSection = sectionByKey.get('2');
  if (referencesSection) {
    const referencesMissing = referencesProfile?.status !== 'READY';
    if (context.documentCount === 0 && referencesMissing) {
      pushFinding(findings, {
        sectionId: referencesSection.id,
        severity: 'ERROR',
        category: 'reference_gap',
        title: 'Applicable/reference documents section has no grounded source set',
        detail: 'Section 2 depends on governing references, but neither the References guided input nor uploaded project documents currently provide a usable source set.',
        recommendation: 'Populate the References profile and upload the core governing documents (SEP, SOW, standards, interface docs) before baselining Section 2.',
        evidenceJson: {
          referencesProfileStatus: referencesProfile?.status ?? null,
          documentCount: context.documentCount,
          indexedDocumentCount: context.indexedDocumentCount,
        },
      });
    } else if (context.documentCount > 0 && context.indexedDocumentCount === 0) {
      pushFinding(findings, {
        sectionId: referencesSection.id,
        severity: 'WARNING',
        category: 'reference_gap',
        title: 'Uploaded documents exist but are not indexed for evidence-backed reference use',
        detail: `${context.documentCount} project document(s) are uploaded, but none are indexed yet. Section 2 can list them, but deeper evidence-backed drafting and review remain weak.`,
        recommendation: 'Index the uploaded project documents so Section 2 and downstream sections can cite them as evidence.',
        evidenceJson: {
          documentCount: context.documentCount,
          indexedDocumentCount: context.indexedDocumentCount,
        },
      });
    }
  }

  const verificationSection = sectionByKey.get('10');
  if (verificationSection) {
    if (context.testCaseCount === 0 || context.readyTestCaseCount === 0) {
      pushFinding(findings, {
        sectionId: verificationSection.id,
        severity: 'ERROR',
        category: 'verification_gap',
        title: 'Verification strategy is not backed by ready verification evidence',
        detail:
          context.testCaseCount === 0
            ? 'Section 10 describes verification and validation, but no test / verification cases exist in the project workspace.'
            : `Section 10 has ${context.testCaseCount} test case(s), but none are READY, EXECUTED, or PASSED yet.`,
        recommendation:
          verificationSection.missingInputPrompts[0] ??
          'Add verification cases and move at least one case to READY so the SEMP verification posture is reviewable.',
        evidenceJson: {
          testCaseCount: context.testCaseCount,
          readyTestCaseCount: context.readyTestCaseCount,
          executedTestCaseCount: context.executedTestCaseCount,
        },
      });
    }

    if (context.requirementCount > 0 && context.requirementsWithTests === 0) {
      pushFinding(findings, {
        sectionId: verificationSection.id,
        severity: 'ERROR',
        category: 'traceability_gap',
        title: 'Requirements have no verification traceability',
        detail: `${context.requirementCount} requirement(s) exist, but none are linked to verification evidence. Verification claims in the SEMP are therefore ungrounded.`,
        recommendation: 'Link requirements to verification cases and regenerate the VCRM summary before formal review.',
        evidenceJson: {
          requirementCount: context.requirementCount,
          requirementsWithTests: context.requirementsWithTests,
        },
      });
    } else if (context.requirementCount >= 3 && context.requirementsWithTests / context.requirementCount < 0.5) {
      pushFinding(findings, {
        sectionId: verificationSection.id,
        severity: 'WARNING',
        category: 'traceability_gap',
        title: 'Verification traceability coverage is still thin',
        detail: `${context.requirementsWithTests} of ${context.requirementCount} requirement(s) are currently linked to verification evidence.`,
        recommendation: 'Expand requirement-to-test linkage so Section 10 and the VCRM reflect the real verification posture.',
        evidenceJson: {
          requirementCount: context.requirementCount,
          requirementsWithTests: context.requirementsWithTests,
        },
      });
    }

    if (vcrmRowCount === 0) {
      pushFinding(findings, {
        sectionId: verificationSection.id,
        severity: 'ERROR',
        category: 'artifact_gap',
        title: 'VCRM summary artifact is empty',
        detail: 'The verification cross-reference summary has no rows, so Section 10 has no structured verification matrix support.',
        recommendation: 'Generate or repair the VCRM summary after linking requirements and verification cases.',
        evidenceJson: {
          artifactKey: 'artifact.vcrm_summary',
          rowCount: vcrmRowCount,
        },
      });
    }

    if (
      context.executedTestCaseCount === 0 &&
      includesAnyToken(verificationSection.contentMarkdown ?? verificationSection.generatedMarkdown, ['executed', 'passed', 'completed verification', 'qualification complete'])
    ) {
      pushFinding(findings, {
        sectionId: verificationSection.id,
        severity: 'WARNING',
        category: 'consistency_gap',
        title: 'Verification narrative appears ahead of recorded evidence',
        detail: 'Section 10 reads as if verification execution has already occurred, but no executed or passed test cases are recorded in the workspace.',
        recommendation: 'Either soften the verification narrative to planned posture or record the executed verification evidence.',
        evidenceJson: {
          executedTestCaseCount: context.executedTestCaseCount,
        },
      });
    }
  }

  const riskSection = sectionByKey.get('12');
  if (riskSection) {
    if (context.riskCount === 0) {
      pushFinding(findings, {
        sectionId: riskSection.id,
        severity: 'ERROR',
        category: 'risk_gap',
        title: 'Risk management section has no project risk evidence',
        detail: 'Section 12 depends on an active risk / opportunity register, but no risks are recorded in the project workspace.',
        recommendation: riskSection.missingInputPrompts[0] ?? 'Seed the project risk register before presenting Section 12 as review-ready.',
        evidenceJson: {
          riskCount: context.riskCount,
          openRiskCount: context.openRiskCount,
        },
      });
    } else if (context.requirementCount > 0 && context.requirementsWithRisks === 0) {
      pushFinding(findings, {
        sectionId: riskSection.id,
        severity: 'WARNING',
        category: 'risk_traceability_gap',
        title: 'Risks are not tied back to requirements or technical baseline items',
        detail: `${context.riskCount} risk record(s) exist, but none are linked to requirements. Section 12 is therefore weak on technical traceability.`,
        recommendation: 'Link major technical risks to affected requirements or baseline elements so mitigation decisions remain reviewable.',
        evidenceJson: {
          riskCount: context.riskCount,
          requirementsWithRisks: context.requirementsWithRisks,
        },
      });
    }

    if (
      context.riskCount === 0 &&
      includesAnyToken(riskSection.contentMarkdown ?? riskSection.generatedMarkdown, ['risk register', 'open risks', 'mitigation'])
    ) {
      pushFinding(findings, {
        sectionId: riskSection.id,
        severity: 'WARNING',
        category: 'consistency_gap',
        title: 'Risk narrative cites a register that does not exist in project data',
        detail: 'Section 12 references active risk handling, but the workspace currently contains no risk records.',
        recommendation: 'Create the risk records referenced by the narrative or revise the text to state that the register is not yet established.',
        evidenceJson: {
          riskCount: context.riskCount,
        },
      });
    }
  }

  const processSection = sectionByKey.get('5');
  if (processSection && ((processProfile && processProfile.status !== 'READY') || (reviewProfile && reviewProfile.status !== 'READY'))) {
    pushFinding(findings, {
      sectionId: processSection.id,
      severity: processProfile?.status === 'NOT_STARTED' || reviewProfile?.status === 'NOT_STARTED' ? 'ERROR' : 'WARNING',
      category: 'process_gap',
      title: 'Process implementation narrative is missing approved tailoring detail',
      detail: `Process support inputs are incomplete: technical processes ${processProfile?.completionPercent ?? 0}% complete, reviews ${reviewProfile?.completionPercent ?? 0}% complete.`,
      recommendation: 'Complete the process tailoring and review-control guided inputs before treating Section 5 as baseline-ready.',
      evidenceJson: {
        processProfileStatus: processProfile?.status ?? null,
        reviewProfileStatus: reviewProfile?.status ?? null,
        processArtifactRows: processRowCount,
      },
    });
  }

  const complianceSections = ['17', 'appendix.e', 'appendix.f']
    .map((key) => sectionByKey.get(key))
    .filter((section): section is ReviewSection => Boolean(section));

  const complianceInputsWeak = !standardsText || complianceProfile?.status !== 'READY' || referencesProfile?.status !== 'READY';
  for (const section of complianceSections) {
    if (complianceInputsWeak) {
      pushFinding(findings, {
        sectionId: section.id,
        severity: !standardsText ? 'ERROR' : 'WARNING',
        category: 'compliance_gap',
        title: `${section.title} is missing grounded compliance references`,
        detail: !standardsText
          ? 'No governing standards, obligation references, or applicable documents are captured strongly enough to support compliance claims.'
          : `Compliance support inputs remain incomplete: compliance profile ${complianceProfile?.completionPercent ?? 0}% complete, references profile ${referencesProfile?.completionPercent ?? 0}% complete.`,
        recommendation: 'Capture governing standards, tailoring references, and applicable documents before relying on compliance narratives or matrices.',
        evidenceJson: {
          applicableStandards: asString(context.project?.applicableStandards),
          complianceProfileStatus: complianceProfile?.status ?? null,
          referencesProfileStatus: referencesProfile?.status ?? null,
          documentCount: context.documentCount,
          indexedDocumentCount: context.indexedDocumentCount,
        },
      });
    }

    if (section.sectionKey === 'appendix.e' && complianceRowCount === 0) {
      pushFinding(findings, {
        sectionId: section.id,
        severity: 'ERROR',
        category: 'artifact_gap',
        title: 'Compliance matrix artifact is empty',
        detail: 'Appendix E exists, but the compliance matrix has no rows to show clause coverage, evidence, or gaps.',
        recommendation: 'Populate the compliance profile and regenerate Appendix E so the matrix contains clause-level entries.',
        evidenceJson: {
          artifactKey: 'appendix.e',
          rowCount: complianceRowCount,
        },
      });
    }

    if (
      !standardsText &&
      includesAnyToken(section.contentMarkdown ?? section.generatedMarkdown, ['iso/iec/ieee 24748-4', 'compliance matrix', 'sep'])
    ) {
      pushFinding(findings, {
        sectionId: section.id,
        severity: 'WARNING',
        category: 'consistency_gap',
        title: 'Compliance text cites standards not backed by stored source references',
        detail: `${section.title} makes compliance-oriented claims, but the project and guided inputs do not yet capture the governing references those claims depend on.`,
        recommendation: 'Add the cited standards / SEP references to project metadata or guided inputs, then rerun review.',
        evidenceJson: {
          standardsText,
        },
      });
    }
  }

  if (context.approvedRequirementCount === 0 && context.requirementCount > 0) {
    const overviewSection = sectionByKey.get('3');
    if (overviewSection) {
      pushFinding(findings, {
        sectionId: overviewSection.id,
        severity: 'WARNING',
        category: 'baseline_gap',
        title: 'Technical baseline is described without any approved requirements',
        detail: `${context.requirementCount} requirement(s) exist, but none are in APPROVED status. Core SEMP sections remain vulnerable to churn until the baseline is at least partly approved.`,
        recommendation: 'Approve or review a subset of the requirement baseline before formal SEMP review.',
        evidenceJson: {
          requirementCount: context.requirementCount,
          approvedRequirementCount: context.approvedRequirementCount,
        },
      });
    }
  }

  if ((riskProfile && riskProfile.status !== 'READY') || (verificationProfile && verificationProfile.status !== 'READY')) {
    const metricsSection = sectionByKey.get('13');
    if (metricsSection) {
      pushFinding(findings, {
        sectionId: metricsSection.id,
        severity: 'WARNING',
        category: 'dependency_gap',
        title: 'Metrics section depends on upstream risk and verification definitions that are still incomplete',
        detail: `Metrics and TPM reporting is more credible once verification (${verificationProfile?.completionPercent ?? 0}%) and risk (${riskProfile?.completionPercent ?? 0}%) controls are more fully defined.`,
        recommendation: 'Tighten the verification and risk guidance so Section 13 can anchor to real thresholds, trend sources, and review triggers.',
        evidenceJson: {
          verificationProfileStatus: verificationProfile?.status ?? null,
          riskProfileStatus: riskProfile?.status ?? null,
        },
      });
    }
  }

  return Array.from(findings.values());
}

export function summarizeSempReviewFindings(findings: DraftFinding[]) {
  return {
    totalFindings: findings.length,
    errors: findings.filter((finding) => finding.severity === 'ERROR').length,
    warnings: findings.filter((finding) => finding.severity === 'WARNING').length,
    infos: findings.filter((finding) => finding.severity === 'INFO').length,
  };
}
