import { prisma } from '@se-platform/database';
import { loadSempWorkspace } from '@/lib/server/semp';
import {
  buildArtifactHtml,
  buildArtifactMarkdown,
  buildSectionIndex,
  classifyExportStatus,
  formatDateLabel,
  getSempExportFileName,
  pickSectionContent,
  renderSempExportHtml,
  renderSempExportMarkdown,
  type SempExportArtifact,
  type SempExportFormat,
  type SempExportPayload,
  type SempExportSection,
} from './semp-export-core';

export type { SempExportArtifact, SempExportFormat, SempExportPayload, SempExportSection } from './semp-export-core';
export { getSempExportFileName, renderSempExportHtml, renderSempExportMarkdown } from './semp-export-core';

type Workspace = Awaited<ReturnType<typeof loadSempWorkspace>>;
type ArtifactRecord = Workspace['artifacts'][number];

export async function buildSempExportPayload(projectId: string): Promise<SempExportPayload> {
  const [workspace, project] = await Promise.all([
    loadSempWorkspace(projectId),
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        goals: true,
        objectives: true,
        applicableStandards: true,
      },
    }),
  ]);

  const sectionById = new Map(workspace.sections.map((section) => [section.id, section] as const));
  const exportedAt = new Date().toISOString();
  const sections: SempExportSection[] = workspace.sections.map((section) => {
    const selected = pickSectionContent(section.contentMarkdown, section.generatedMarkdown);
    return {
      sectionKey: section.sectionKey,
      ordinal: section.ordinal,
      kind: section.kind,
      title: section.title,
      status: section.status,
      readinessState: section.readinessState,
      readinessScore: section.readinessScore,
      contentSource: selected.source,
      contentMarkdown: selected.content,
      evidenceSummary: section.evidence?.summary ?? null,
      warnings: section.warnings,
      missingInputPrompts: section.missingInputPrompts,
    };
  });
  const artifacts: SempExportArtifact[] = workspace.artifacts.map((artifact: ArtifactRecord) => ({
    artifactKey: artifact.artifactKey,
    name: artifact.name,
    type: artifact.type,
    status: artifact.status,
    description: artifact.description,
    contentMarkdown: buildArtifactMarkdown(artifact),
    contentHtml: buildArtifactHtml(artifact),
  }));

  const payload: SempExportPayload = {
    document: {
      title: workspace.document.title,
      projectId: workspace.document.projectId,
      versionLabel: workspace.document.versionLabel,
      templateVersion: workspace.document.templateVersion,
      status: workspace.document.status,
      readinessScore: workspace.document.readinessScore,
      summary: workspace.document.summary,
      exportedAt,
      exportedDateLabel: formatDateLabel(exportedAt),
      exportClassification: classifyExportStatus(workspace.document.status, workspace.document.readinessScore),
    },
    project: {
      name: project?.name ?? workspace.document.title.replace(/\s+SEMP$/i, ''),
      goals: project?.goals ?? null,
      objectives: project?.objectives ?? null,
      applicableStandards: project?.applicableStandards ?? null,
    },
    summary: {
      totalSections: workspace.summary.totalSections,
      readySections: workspace.summary.readySections,
      partialSections: workspace.summary.partialSections,
      blockedSections: workspace.summary.blockedReadinessSections,
      artifactCount: workspace.summary.artifactCount,
      openReviewFindings: workspace.reviewFindings.filter((finding) => finding.status === 'OPEN').length,
      missingInputPrompts: workspace.summary.missingInputPrompts,
    },
    review: {
      total: workspace.reviewFindings.length,
      errors: workspace.reviewFindings.filter((finding) => finding.severity === 'ERROR').length,
      warnings: workspace.reviewFindings.filter((finding) => finding.severity === 'WARNING').length,
      infos: workspace.reviewFindings.filter((finding) => finding.severity === 'INFO').length,
      open: workspace.reviewFindings.filter((finding) => finding.status === 'OPEN').length,
      findings: workspace.reviewFindings.map((finding) => ({
        severity: finding.severity,
        status: finding.status,
        title: finding.title,
        detail: finding.detail,
        recommendation: finding.recommendation,
        sectionTitle: finding.sectionId ? sectionById.get(finding.sectionId)?.title ?? null : null,
      })),
    },
    sectionIndex: [],
    sections,
    artifacts,
  };

  payload.sectionIndex = buildSectionIndex(payload);

  return payload;
}
