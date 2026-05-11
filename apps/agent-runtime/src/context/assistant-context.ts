import { buildProjectDiagnostics } from '../diagnostics/project-diagnostics';
import { buildProjectContext } from './project-context';

function deriveRequirementsPosture(projectContext: NonNullable<Awaited<ReturnType<typeof buildProjectContext>>>) {
  const total = projectContext.requirements.total;
  const analyzedCount = projectContext.requirements.analyzedCount;
  const lowScoreCount = projectContext.requirements.lowScoreCount;
  const unanalyzedCount = Math.max(total - analyzedCount, 0);

  const status = total === 0 ? 'empty' : lowScoreCount > 0 || unanalyzedCount > 0 ? 'needs-attention' : 'healthy';

  return {
    status,
    summary:
      total === 0
        ? 'No requirements exist yet.'
        : `${analyzedCount}/${total} analyzed, ${lowScoreCount} below quality threshold, ${projectContext.requirements.readyForReviewCount} ready for review.`,
    metrics: {
      total,
      analyzedCount,
      unanalyzedCount,
      lowScoreCount,
      readyForReviewCount: projectContext.requirements.readyForReviewCount,
    },
  };
}

function deriveVerificationPosture(projectContext: NonNullable<Awaited<ReturnType<typeof buildProjectContext>>>, diagnostics: Awaited<ReturnType<typeof buildProjectDiagnostics>>) {
  const verificationGapCount = projectContext.setAnalysis?.verificationGapCount ?? 0;
  const missingLinkCount = diagnostics.find((diagnostic) => diagnostic.id === 'traceability-verification-gaps')?.entityIds?.length ?? 0;
  const status =
    projectContext.artifacts.testCaseCount === 0 || verificationGapCount > 0 || missingLinkCount > 0 ? 'needs-attention' : 'healthy';

  return {
    status,
    summary:
      projectContext.artifacts.testCaseCount === 0
        ? 'No verification records exist yet.'
        : `${projectContext.artifacts.testCaseCount} test cases, ${verificationGapCount} set-level verification gaps, ${missingLinkCount} recent missing links highlighted by diagnostics.`,
    metrics: {
      testCaseCount: projectContext.artifacts.testCaseCount,
      verificationGapCount,
      missingLinkCount,
    },
  };
}

function deriveRiskPosture(projectContext: NonNullable<Awaited<ReturnType<typeof buildProjectContext>>>, diagnostics: Awaited<ReturnType<typeof buildProjectDiagnostics>>) {
  const unlinkedCount = diagnostics.find((diagnostic) => diagnostic.id === 'traceability-empty')?.entityIds?.length ?? 0;
  const status = projectContext.artifacts.riskCount === 0 || unlinkedCount > 0 ? 'needs-attention' : 'healthy';

  return {
    status,
    summary:
      projectContext.artifacts.riskCount === 0
        ? 'No risk records exist yet.'
        : `${projectContext.artifacts.riskCount} risks recorded, ${unlinkedCount} recently surfaced requirements without engineering links.`,
    metrics: {
      riskCount: projectContext.artifacts.riskCount,
      unlinkedCount,
    },
  };
}

function deriveDiagnosticsPosture(diagnostics: Awaited<ReturnType<typeof buildProjectDiagnostics>>) {
  const warningCount = diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length;
  const errorCount = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;

  return {
    status: errorCount > 0 || warningCount > 0 ? 'needs-attention' : 'healthy',
    summary:
      diagnostics.length === 0
        ? 'No active diagnostics.'
        : `${errorCount} errors, ${warningCount} warnings, ${diagnostics.length} total diagnostics.`,
    metrics: {
      total: diagnostics.length,
      warningCount,
      errorCount,
    },
  };
}

function buildStarterPrompts(projectContext: NonNullable<Awaited<ReturnType<typeof buildProjectContext>>>, diagnostics: Awaited<ReturnType<typeof buildProjectDiagnostics>>) {
  const prompts = [
    'Summarize the current project posture across requirements, verification, risk, and diagnostics.',
  ];

  if (projectContext.requirements.total === 0 || projectContext.requirements.lowScoreCount > 0) {
    prompts.push('Tell me which requirements need attention first and why.');
  }

  if ((projectContext.setAnalysis?.verificationGapCount ?? 0) > 0 || projectContext.artifacts.testCaseCount === 0) {
    prompts.push('Turn the verification gaps into a prioritized test strategy.');
  }

  if (projectContext.artifacts.riskCount === 0) {
    prompts.push('Recommend the first risks we should capture for this project.');
  }

  if (diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    prompts.push('Explain the highest-severity diagnostics and the fastest fixes.');
  }

  if (projectContext.runtimeState?.currentObjective) {
    prompts.push(`Given the current objective, what should we do next?`);
  }

  return prompts.slice(0, 5);
}

export async function buildAssistantProjectContext(projectId: string) {
  const [projectContext, diagnostics] = await Promise.all([buildProjectContext({ projectId }), buildProjectDiagnostics(projectId)]);

  if (!projectContext) {
    return null;
  }

  return {
    ...projectContext,
    posture: {
      requirements: deriveRequirementsPosture(projectContext),
      verification: deriveVerificationPosture(projectContext, diagnostics),
      risk: deriveRiskPosture(projectContext, diagnostics),
      diagnostics: deriveDiagnosticsPosture(diagnostics),
    },
    diagnostics: diagnostics.slice(0, 8).map((diagnostic) => ({
      id: diagnostic.id,
      severity: diagnostic.severity,
      category: diagnostic.category,
      title: diagnostic.title,
      message: diagnostic.message,
      entityIds: diagnostic.entityIds ?? [],
    })),
    starterPrompts: buildStarterPrompts(projectContext, diagnostics),
  };
}
