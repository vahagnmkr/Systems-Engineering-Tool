import { prisma } from '@se-platform/database';
import { ensureSempWorkspace, loadSempWorkspace } from '@/lib/server/semp';
import { buildSempReviewFindings, summarizeSempReviewFindings } from './semp-review-core';

export async function runSempReview(projectId: string) {
  const documentId = await ensureSempWorkspace(projectId);
  const workspace = await loadSempWorkspace(projectId);

  const [
    project,
    requirementCount,
    approvedRequirementCount,
    requirementsWithTests,
    requirementsWithRisks,
    testCaseCount,
    readyTestCaseCount,
    executedTestCaseCount,
    riskCount,
    openRiskCount,
    documentCount,
    indexedDocumentCount,
  ] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        applicableStandards: true,
        goals: true,
        objectives: true,
      },
    }),
    prisma.requirement.count({ where: { projectId } }),
    prisma.requirement.count({ where: { projectId, status: 'APPROVED' } }),
    prisma.requirement.count({ where: { projectId, requirementTestLinks: { some: {} } } }),
    prisma.requirement.count({ where: { projectId, requirementRiskLinks: { some: {} } } }),
    prisma.testCase.count({ where: { projectId } }),
    prisma.testCase.count({ where: { projectId, status: { in: ['READY', 'EXECUTED', 'PASSED'] } } }),
    prisma.testCase.count({ where: { projectId, status: { in: ['EXECUTED', 'PASSED'] } } }),
    prisma.risk.count({ where: { projectId } }),
    prisma.risk.count({ where: { projectId, status: 'OPEN' } }),
    prisma.document.count({ where: { projectId } }),
    prisma.document.count({ where: { projectId, indexed: true } }),
  ]);

  const findings = buildSempReviewFindings(workspace, {
    project,
    requirementCount,
    approvedRequirementCount,
    requirementsWithTests,
    requirementsWithRisks,
    testCaseCount,
    readyTestCaseCount,
    executedTestCaseCount,
    riskCount,
    openRiskCount,
    documentCount,
    indexedDocumentCount,
  });

  const summary = summarizeSempReviewFindings(findings);

  const analysisRun = await prisma.sempAnalysisRun.create({
    data: {
      documentId,
      projectId,
      runType: 'REVIEW',
      status: 'RUNNING',
      summary: 'Running deterministic SEMP review.',
      provider: 'deterministic',
      model: 'semp-review-v1',
      startedAt: new Date(),
      inputJson: {
        requirementCount,
        approvedRequirementCount,
        testCaseCount,
        readyTestCaseCount,
        riskCount,
        openRiskCount,
      } as any,
    },
    select: { id: true },
  });

  try {
    await prisma.$transaction([
      prisma.sempReviewFinding.deleteMany({ where: { documentId, projectId } }),
      prisma.sempReviewFinding.createMany({
        data: findings.map((finding) => ({
          documentId,
          projectId,
          sectionId: finding.sectionId,
          analysisRunId: analysisRun.id,
          severity: finding.severity,
          status: 'OPEN',
          category: finding.category,
          title: finding.title,
          detail: finding.detail,
          recommendation: finding.recommendation ?? null,
          evidenceJson: (finding.evidenceJson ?? null) as any,
        })),
      }),
      prisma.sempAnalysisRun.update({
        where: { id: analysisRun.id },
        data: {
          status: 'SUCCEEDED',
          summary:
            findings.length > 0
              ? `Deterministic SEMP review produced ${summary.totalFindings} finding(s): ${summary.errors} error(s), ${summary.warnings} warning(s).`
              : 'Deterministic SEMP review found no material issues.',
          resultJson: summary as any,
          completedAt: new Date(),
        },
      }),
    ]);
  } catch (error) {
    await prisma.sempAnalysisRun.update({
      where: { id: analysisRun.id },
      data: {
        status: 'FAILED',
        errorMessage: error instanceof Error ? error.message : 'SEMP review failed',
        completedAt: new Date(),
      },
    });
    throw error;
  }

  return loadSempWorkspace(projectId);
}
