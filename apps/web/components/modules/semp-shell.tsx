'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApiError, ApiSuccess } from '@se-platform/shared-types';
import { appPath } from '@/lib/api/client';
import type {
  SempArtifactRecord,
  SempEvidenceSourceRecord,
  SempInputProfileRecord,
  SempReviewFindingRecord,
  SempSectionRecord,
  SempWorkspaceRecord,
} from '@/lib/api/modules';

const statusOptions = ['NOT_STARTED', 'IN_PROGRESS', 'READY_FOR_REVIEW', 'REVIEWED', 'APPROVED', 'BLOCKED'] as const;
const workspaceTabs = ['overview', 'inputs', 'sections', 'artifacts', 'review', 'export'] as const;
type WorkspaceTab = (typeof workspaceTabs)[number];

const guidedProfileOrder = [
  'front_matter',
  'stakeholders',
  'customer_contract',
  'program_context',
  'references',
  'lifecycle',
  'organization_basics',
  'organization',
  'communications',
  'technical_baseline',
  'processes',
  'reviews',
  'cost_and_value',
  'methods_and_tools',
  'configuration_management',
  'technology_transition',
  'verification_and_validation',
  'problem_resolution',
  'risk_and_opportunity',
  'metrics',
  'deployment_and_support',
  'training_and_staffing',
  'schedule_and_resources',
  'compliance',
] as const;

const guidedProfileOrderMap = new Map<string, number>(guidedProfileOrder.map((slug, index) => [slug, index]));

type ExportPostureTone = 'ready' | 'warning' | 'risky';

type ExportPosture = {
  label: string;
  detail: string;
  tone: ExportPostureTone;
  blockers: string[];
  warnings: string[];
};

function getStatusTone(status: SempSectionRecord['status']) {
  switch (status) {
    case 'APPROVED':
      return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100';
    case 'READY_FOR_REVIEW':
      return 'border-blue-400/20 bg-blue-500/10 text-blue-100';
    case 'BLOCKED':
      return 'border-rose-400/20 bg-rose-500/10 text-rose-100';
    case 'IN_PROGRESS':
      return 'border-amber-400/20 bg-amber-500/10 text-amber-100';
    default:
      return 'border-white/10 bg-white/[0.04] text-slate-200';
  }
}

function getReadinessTone(state: SempSectionRecord['readinessState'] | ExportPostureTone) {
  switch (state) {
    case 'ready':
      return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100';
    case 'partial':
    case 'warning':
      return 'border-amber-400/20 bg-amber-500/10 text-amber-100';
    default:
      return 'border-rose-400/20 bg-rose-500/10 text-rose-100';
  }
}

function getGapTone(severity: 'blocking' | 'partial' | 'advisory') {
  switch (severity) {
    case 'blocking':
      return 'border-rose-400/20 bg-rose-500/10 text-rose-100';
    case 'partial':
      return 'border-amber-400/20 bg-amber-500/10 text-amber-100';
    default:
      return 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100';
  }
}

function getFindingTone(severity: SempReviewFindingRecord['severity']) {
  switch (severity) {
    case 'ERROR':
      return 'border-rose-400/20 bg-rose-500/10 text-rose-100';
    case 'WARNING':
      return 'border-amber-400/20 bg-amber-500/10 text-amber-100';
    default:
      return 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100';
  }
}

function getEvidenceTone(status: SempEvidenceSourceRecord['status']) {
  switch (status) {
    case 'available':
      return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100';
    case 'partial':
      return 'border-amber-400/20 bg-amber-500/10 text-amber-100';
    default:
      return 'border-rose-400/20 bg-rose-500/10 text-rose-100';
  }
}

function formatScore(value: number | null | undefined, scale = 100) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'n/a';
  }

  return scale === 1 ? `${Math.round(value * 100)}%` : `${Math.round(value)}%`;
}

function formatReadinessLabel(label: SempSectionRecord['readinessLabel']) {
  switch (label) {
    case 'can_generate_now':
      return 'Can generate now';
    case 'partial_generation':
      return 'Partial generation';
    case 'not_applicable':
      return 'Not applicable';
    default:
      return 'Blocked';
  }
}

function formatDocumentStatus(status: SempWorkspaceRecord['document']['status']) {
  return status.replace(/_/g, ' ');
}

function formatProfileStatusLabel(status: SempInputProfileRecord['status']) {
  switch (status) {
    case 'READY':
      return 'Ready';
    case 'IN_PROGRESS':
      return 'Needs a little more info';
    default:
      return 'Needs more info';
  }
}

function formatSectionStatusLabel(status: SempSectionRecord['status']) {
  switch (status) {
    case 'NOT_STARTED':
      return 'Not started';
    case 'IN_PROGRESS':
      return 'In progress';
    case 'READY_FOR_REVIEW':
      return 'Ready for review';
    default:
      return status.replace(/_/g, ' ');
  }
}

function formatTimestamp(value: string | null | undefined) {
  if (!value) {
    return 'Not analyzed yet';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Not analyzed yet';
  }

  return date.toLocaleString();
}

function buildProfileDrafts(profiles: SempInputProfileRecord[]) {
  return Object.fromEntries(
    profiles.map((profile) => [
      profile.slug,
      Object.fromEntries(
        Object.entries(profile.dataJson ?? {}).map(([key, value]) => [key, typeof value === 'string' ? value : '']),
      ),
    ]),
  );
}

function buildArtifactDrafts(artifacts: SempArtifactRecord[]) {
  return Object.fromEntries(
    artifacts.map((artifact) => [
      artifact.artifactKey,
      {
        artifactKey: artifact.contentJson?.artifactKey ?? artifact.artifactKey,
        kind: artifact.contentJson?.kind ?? 'table',
        columns: artifact.contentJson?.columns ?? [],
        rows: (artifact.contentJson?.rows ?? []).map((row) => ({ ...row })),
        notes: artifact.contentJson?.notes ?? [],
        summary: artifact.contentJson?.summary,
      },
    ]),
  );
}

function MetricCard({ label, value, accent = 'text-white', helper }: { label: string; value: string | number; accent?: string; helper?: string }) {
  return (
    <div className="surface-panel-soft px-4 py-4">
      <p className="surface-label">{label}</p>
      <p className={`mt-2 text-3xl font-semibold ${accent}`}>{value}</p>
      {helper ? <p className="mt-2 text-xs text-slate-400">{helper}</p> : null}
    </div>
  );
}

function WorkspaceTabButton({
  active,
  label,
  onClick,
  badge,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  badge?: string | number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-sm transition ${
        active ? 'border-cyan-300/40 bg-cyan-400/10 text-white' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.05]'
      }`}
    >
      <span>{label}</span>
      {badge !== undefined ? (
        <span className="rounded-full border border-current/20 px-2 py-0.5 text-[10px] uppercase tracking-[0.16em]">{badge}</span>
      ) : null}
    </button>
  );
}

function EvidenceCard({ source }: { source: SempEvidenceSourceRecord }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#07111f] p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-medium text-white">{source.label}</div>
          <p className="mt-1 text-sm leading-6 text-slate-300">{source.summary}</p>
        </div>
        <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getEvidenceTone(source.status)}`}>
          {source.status}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-400">
        {typeof source.count === 'number' ? <span>{source.count} item(s)</span> : null}
        {source.details?.length ? <span>{source.details.length} detail point(s)</span> : null}
      </div>
      {source.details?.length ? (
        <div className="mt-3 space-y-2">
          {source.details.slice(0, 4).map((detail) => (
            <div key={detail} className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">
              {detail}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ChecklistItem({ tone, children }: { tone: ExportPostureTone; children: React.ReactNode }) {
  return <div className={`rounded-2xl border px-3 py-3 text-sm ${getReadinessTone(tone)}`}>{children}</div>;
}

function SummaryList({ items, emptyMessage }: { items: string[]; emptyMessage: string }) {
  if (items.length === 0) {
    return <p className="text-sm text-slate-400">{emptyMessage}</p>;
  }

  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item} className="rounded-2xl border border-white/10 bg-[#07111f]/70 px-3 py-3 text-sm text-slate-200">
          {item}
        </div>
      ))}
    </div>
  );
}

export function SempShell({ projectId }: { projectId: string }) {
  const [workspace, setWorkspace] = useState<SempWorkspaceRecord | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [sectionQuery, setSectionQuery] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftStatus, setDraftStatus] = useState<(typeof statusOptions)[number]>('NOT_STARTED');
  const [profileDrafts, setProfileDrafts] = useState<Record<string, Record<string, string>>>({});
  const [selectedProfileSlug, setSelectedProfileSlug] = useState<string | null>(null);
  const [selectedArtifactKey, setSelectedArtifactKey] = useState<string | null>(null);
  const [artifactDrafts, setArtifactDrafts] = useState<Record<string, NonNullable<SempArtifactRecord['contentJson']>>>({});
  const [savingSection, setSavingSection] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [savingArtifactKey, setSavingArtifactKey] = useState<string | null>(null);
  const [regeneratingArtifactKey, setRegeneratingArtifactKey] = useState<string | null>(null);
  const [savingProfileSlug, setSavingProfileSlug] = useState<string | null>(null);
  const [runningReview, setRunningReview] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'markdown' | 'html' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const hydrateWorkspace = useCallback((nextWorkspace: SempWorkspaceRecord, preferredSectionKey?: string | null) => {
    setWorkspace(nextWorkspace);
    setProfileDrafts(buildProfileDrafts(nextWorkspace.inputProfiles));
    setArtifactDrafts(buildArtifactDrafts(nextWorkspace.artifacts));

    const nextSelectedKey =
      preferredSectionKey && nextWorkspace.sections.some((section) => section.sectionKey === preferredSectionKey)
        ? preferredSectionKey
        : nextWorkspace.sections[0]?.sectionKey ?? null;

    setSelectedKey(nextSelectedKey);
    setSelectedProfileSlug((current) => {
      if (current && nextWorkspace.inputProfiles.some((profile) => profile.slug === current)) {
        return current;
      }
      return nextWorkspace.inputProfiles[0]?.slug ?? null;
    });
    setSelectedArtifactKey((current) => {
      if (current && nextWorkspace.artifacts.some((artifact) => artifact.artifactKey === current)) {
        return current;
      }
      return nextWorkspace.artifacts[0]?.artifactKey ?? null;
    });

    const nextSection = nextWorkspace.sections.find((section) => section.sectionKey === nextSelectedKey) ?? null;
    setDraftContent(nextSection?.contentMarkdown ?? nextSection?.generatedMarkdown ?? '');
    setDraftStatus(nextSection?.status ?? 'NOT_STARTED');
  }, []);

  const loadWorkspace = useCallback(
    async (preferredSectionKey?: string | null) => {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp`), { cache: 'no-store' });
        const payload = (await response.json()) as ApiSuccess<SempWorkspaceRecord> | ApiError;
        if (!response.ok || ('error' in payload && payload.error)) {
          throw new Error(payload.error?.message ?? 'Failed to load SEMP workspace');
        }

        hydrateWorkspace(payload.data, preferredSectionKey);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Failed to load SEMP workspace');
      } finally {
        setLoading(false);
      }
    },
    [hydrateWorkspace, projectId],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const selectedSection = useMemo(
    () => workspace?.sections.find((section) => section.sectionKey === selectedKey) ?? null,
    [selectedKey, workspace],
  );

  const selectedProfile = useMemo(
    () => workspace?.inputProfiles.find((profile) => profile.slug === selectedProfileSlug) ?? null,
    [selectedProfileSlug, workspace],
  );

  const selectedArtifact = useMemo(
    () => workspace?.artifacts.find((artifact) => artifact.artifactKey === selectedArtifactKey) ?? null,
    [selectedArtifactKey, workspace],
  );

  const guidedProfiles = useMemo(
    () =>
      [...(workspace?.inputProfiles.filter((profile) => profile.schema?.groups?.length) ?? [])].sort(
        (a, b) =>
          (guidedProfileOrderMap.get(a.slug) ?? Number.MAX_SAFE_INTEGER) -
            (guidedProfileOrderMap.get(b.slug) ?? Number.MAX_SAFE_INTEGER) ||
          a.label.localeCompare(b.label),
      ),
    [workspace],
  );

  const inputProfileBySlug = useMemo(
    () => new Map((workspace?.inputProfiles ?? []).map((profile) => [profile.slug, profile] as const)),
    [workspace],
  );

  const sectionById = useMemo(
    () => new Map((workspace?.sections ?? []).map((section) => [section.id, section] as const)),
    [workspace],
  );

  const openFindings = useMemo(
    () => (workspace?.reviewFindings ?? []).filter((finding) => finding.status === 'OPEN'),
    [workspace],
  );

  const reviewSummary = useMemo(() => ({
    total: workspace?.reviewFindings.length ?? 0,
    errors: openFindings.filter((finding) => finding.severity === 'ERROR').length,
    warnings: openFindings.filter((finding) => finding.severity === 'WARNING').length,
    info: openFindings.filter((finding) => finding.severity === 'INFO').length,
    open: openFindings.length,
  }), [openFindings, workspace]);

  const findingsBySectionId = useMemo(() => {
    const map = new Map<string, SempReviewFindingRecord[]>();
    for (const finding of workspace?.reviewFindings ?? []) {
      if (!finding.sectionId) {
        continue;
      }
      const current = map.get(finding.sectionId) ?? [];
      current.push(finding);
      map.set(finding.sectionId, current);
    }
    return map;
  }, [workspace]);

  const openFindingsBySectionId = useMemo(() => {
    const map = new Map<string, { total: number; errors: number; warnings: number }>();

    for (const finding of openFindings) {
      if (!finding.sectionId) {
        continue;
      }

      const current = map.get(finding.sectionId) ?? { total: 0, errors: 0, warnings: 0 };
      current.total += 1;
      if (finding.severity === 'ERROR') {
        current.errors += 1;
      }
      if (finding.severity === 'WARNING') {
        current.warnings += 1;
      }
      map.set(finding.sectionId, current);
    }

    return map;
  }, [openFindings]);

  const profileImpact = useMemo(() => {
    const map = new Map<string, { blocked: number; strengthened: number }>();

    for (const section of workspace?.sections ?? []) {
      for (const slug of section.recommendedProfileSlugs) {
        const current = map.get(slug) ?? { blocked: 0, strengthened: 0 };
        if (section.readinessState === 'blocked') {
          current.blocked += 1;
        } else {
          current.strengthened += 1;
        }
        map.set(slug, current);
      }
    }

    return map;
  }, [workspace]);

  const filteredSections = useMemo(() => {
    const query = sectionQuery.trim().toLowerCase();
    if (!query) {
      return workspace?.sections ?? [];
    }

    return (workspace?.sections ?? []).filter((section) => {
      const haystack = [section.sectionKey, section.title, section.description, section.readinessReason].join(' ').toLowerCase();
      return haystack.includes(query);
    });
  }, [sectionQuery, workspace]);

  const relatedArtifacts = useMemo(() => {
    if (!selectedSection) {
      return [];
    }

    return (workspace?.artifacts ?? []).filter(
      (artifact) => artifact.sectionId === selectedSection.id || artifact.artifactKey === selectedSection.sectionKey,
    );
  }, [selectedSection, workspace]);

  const sectionsUsingSelectedArtifact = useMemo(() => {
    if (!selectedArtifact) {
      return [];
    }

    return (workspace?.sections ?? []).filter(
      (section) => section.id === selectedArtifact.sectionId || section.sectionKey === selectedArtifact.artifactKey,
    );
  }, [selectedArtifact, workspace]);

  const artifactInsights = useMemo(
    () =>
      (workspace?.artifacts ?? []).map((artifact) => {
        const draft = artifactDrafts[artifact.artifactKey] ?? artifact.contentJson;
        const rows = draft?.rows ?? [];
        const columns = draft?.columns ?? [];
        const emptyCells = rows.reduce(
          (sum, row) =>
            sum + columns.filter((column) => !String(row[column.key] ?? '').trim()).length,
          0,
        );
        const linkedSections = (workspace?.sections ?? []).filter(
          (section) => section.id === artifact.sectionId || section.sectionKey === artifact.artifactKey,
        );
        const dependentFindings = linkedSections.reduce(
          (sum, section) => sum + (openFindingsBySectionId.get(section.id)?.total ?? 0),
          0,
        );

        return {
          artifact,
          rowCount: rows.length,
          emptyCells,
          linkedSections,
          dependentFindings,
        };
      }),
    [artifactDrafts, openFindingsBySectionId, workspace],
  );

  const selectedArtifactInsight = useMemo(
    () => artifactInsights.find((entry) => entry.artifact.artifactKey === selectedArtifactKey) ?? null,
    [artifactInsights, selectedArtifactKey],
  );

  const blockedProfiles = useMemo(
    () => guidedProfiles.filter((profile) => profile.status !== 'READY').slice(0, 6),
    [guidedProfiles],
  );

  const prioritySections = useMemo(
    () =>
      [...(workspace?.sections ?? [])]
        .sort((a, b) => {
          const aBlocked = a.readinessState === 'blocked' ? 0 : a.readinessState === 'partial' ? 1 : 2;
          const bBlocked = b.readinessState === 'blocked' ? 0 : b.readinessState === 'partial' ? 1 : 2;
          return aBlocked - bBlocked || (a.readinessScore ?? 0) - (b.readinessScore ?? 0);
        })
        .slice(0, 6),
    [workspace],
  );

  const lowConfidenceSections = useMemo(
    () => (workspace?.sections ?? []).filter((section) => typeof section.confidenceScore === 'number' && section.confidenceScore < 0.6),
    [workspace],
  );

  const selectedSectionFindings = useMemo(
    () => (selectedSection ? findingsBySectionId.get(selectedSection.id) ?? [] : []),
    [findingsBySectionId, selectedSection],
  );

  const selectedSectionOpenFindings = useMemo(
    () => selectedSectionFindings.filter((finding) => finding.status === 'OPEN'),
    [selectedSectionFindings],
  );

  const selectedSectionEvidenceVerdict = useMemo(() => {
    if (!selectedSection?.evidence?.sources.length) {
      return {
        tone: 'risky' as ExportPostureTone,
        label: 'Evidence insufficient for credible draft',
        detail: 'No evidence stack is available yet for this section.',
      };
    }

    const missing = selectedSection.evidence.sources.filter((source) => source.status === 'missing').length;
    const partial = selectedSection.evidence.sources.filter((source) => source.status === 'partial').length;

    if (missing === 0 && partial === 0) {
      return {
        tone: 'ready' as ExportPostureTone,
        label: 'Evidence strong enough for draft',
        detail: selectedSection.evidence.summary,
      };
    }

    if (missing === 0) {
      return {
        tone: 'warning' as ExportPostureTone,
        label: 'Draft possible but weak evidence remains',
        detail: selectedSection.evidence.summary,
      };
    }

    return {
      tone: 'risky' as ExportPostureTone,
      label: 'Evidence insufficient for credible draft',
      detail: selectedSection.evidence.summary,
    };
  }, [selectedSection]);

  const lastAnalyzedAt = useMemo(() => {
    const timestamps = (workspace?.sections ?? []).map((section) => section.lastAnalyzedAt).filter(Boolean) as string[];
    if (!timestamps.length) {
      return null;
    }
    return timestamps.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];
  }, [workspace]);

  const exportPosture = useMemo<ExportPosture>(() => {
    const sections = workspace?.sections ?? [];
    const artifacts = artifactInsights;
    const blockedSectionCount = sections.filter((section) => section.readinessState === 'blocked').length;
    const incompleteSectionCount = sections.filter((section) => ['NOT_STARTED', 'IN_PROGRESS'].includes(section.status)).length;
    const openErrors = reviewSummary.errors;
    const openWarnings = reviewSummary.warnings;
    const artifactGaps = artifacts.filter((entry) => entry.emptyCells > 0);
    const blockers: string[] = [];
    const warnings: string[] = [];

    if (blockedSectionCount > 0) {
      blockers.push(`${blockedSectionCount} section(s) are still blocked by missing inputs or evidence.`);
    }
    if (openErrors > 0) {
      blockers.push(`${openErrors} open error finding(s) still need resolution.`);
    }
    if (openWarnings > 0) {
      warnings.push(`${openWarnings} warning finding(s) remain open.`);
    }
    if (incompleteSectionCount > 0) {
      warnings.push(`${incompleteSectionCount} section(s) are still not started or in progress.`);
    }
    if (artifactGaps.length > 0) {
      warnings.push(`${artifactGaps.length} artifact(s) still have obvious empty evidence cells.`);
    }
    if (lowConfidenceSections.length > 0) {
      warnings.push(`${lowConfidenceSections.length} drafted section(s) are still low confidence.`);
    }

    if (blockers.length > 0) {
      return {
        tone: 'risky',
        label: 'Export risky: blocking gaps remain',
        detail: 'The document can export, but downstream packaging will carry material readiness gaps.',
        blockers,
        warnings,
      };
    }

    if (warnings.length > 0) {
      return {
        tone: 'warning',
        label: 'Export allowed with open review warnings',
        detail: 'The workspace is draftable, but reviewers still have meaningful cleanup work.',
        blockers,
        warnings,
      };
    }

    return {
      tone: 'ready',
      label: 'Ready for working draft export',
      detail: 'No obvious blockers remain in section readiness, review, or artifact completeness.',
      blockers,
      warnings,
    };
  }, [artifactInsights, lowConfidenceSections.length, reviewSummary.errors, reviewSummary.warnings, workspace]);

  const nextStepActions = useMemo(() => {
    const actions: { title: string; detail: string; run: () => void }[] = [];

    if (blockedProfiles[0]) {
      actions.push({
        title: `Fill in ${blockedProfiles[0].label}`,
        detail: blockedProfiles[0].missingFields.length
          ? `Missing: ${blockedProfiles[0].missingFields.slice(0, 3).join(', ')}`
          : 'This input is still blocking downstream sections.',
        run: () => {
          setSelectedProfileSlug(blockedProfiles[0]?.slug ?? null);
          setActiveTab('inputs');
        },
      });
    }

    const blockedSection = prioritySections.find((section) => section.readinessState === 'blocked') ?? prioritySections[0];
    if (blockedSection) {
      actions.push({
        title: `Unblock ${blockedSection.title}`,
        detail: blockedSection.readinessReason,
        run: () => {
          setSelectedKey(blockedSection.sectionKey);
          setActiveTab('sections');
        },
      });
    }

    if (reviewSummary.open > 0) {
      actions.push({
        title: 'Fix open issues',
        detail: `${reviewSummary.errors} errors and ${reviewSummary.warnings} warnings are still open.`,
        run: () => setActiveTab('review'),
      });
    } else {
      actions.push({
        title: 'Check export readiness',
        detail: exportPosture.detail,
        run: () => setActiveTab('export'),
      });
    }

    return actions.slice(0, 3);
  }, [blockedProfiles, exportPosture.detail, prioritySections, reviewSummary.errors, reviewSummary.open, reviewSummary.warnings]);

  const topBlockers = useMemo(() => {
    const items = [...exportPosture.blockers];

    if (items.length < 3) {
      for (const profile of blockedProfiles) {
        const missing = profile.missingFields.slice(0, 2).join(', ');
        items.push(`${profile.label}: ${missing || 'needs more info before drafting can continue.'}`);
        if (items.length >= 3) {
          break;
        }
      }
    }

    return items.slice(0, 3);
  }, [blockedProfiles, exportPosture.blockers]);

  const sectionIsDirty = useMemo(() => {
    if (!selectedSection) {
      return false;
    }

    const savedContent = selectedSection.contentMarkdown ?? selectedSection.generatedMarkdown ?? '';
    return savedContent !== draftContent || selectedSection.status !== draftStatus;
  }, [draftContent, draftStatus, selectedSection]);

  useEffect(() => {
    setDraftContent(selectedSection?.contentMarkdown ?? selectedSection?.generatedMarkdown ?? '');
    setDraftStatus(selectedSection?.status ?? 'NOT_STARTED');
  }, [selectedSection]);

  async function handleSaveSection() {
    if (!selectedSection) {
      return;
    }

    setSavingSection(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/sections/${encodeURIComponent(selectedSection.sectionKey)}`), {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          contentMarkdown: draftContent,
          status: draftStatus,
        }),
      });
      const payload = (await response.json()) as ApiSuccess<SempSectionRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to save SEMP section');
      }

      mergeSection(payload.data);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save SEMP section');
    } finally {
      setSavingSection(false);
    }
  }

  function mergeSection(sectionRecord: SempSectionRecord) {
    setWorkspace((current) => {
      if (!current) {
        return current;
      }

      const sections = current.sections.map((section) =>
        section.sectionKey === sectionRecord.sectionKey ? sectionRecord : section,
      );

      return {
        ...current,
        document: {
          ...current.document,
          readinessScore:
            sections.length > 0
              ? Math.round(sections.reduce((sum, section) => sum + (section.readinessScore ?? 0), 0) / sections.length)
              : current.document.readinessScore,
        },
        sections,
        summary: {
          ...current.summary,
          completedSections: sections.filter((section) => section.status === 'APPROVED').length,
          blockedSections: sections.filter((section) => section.status === 'BLOCKED').length,
          readyForReviewSections: sections.filter((section) => section.status === 'READY_FOR_REVIEW').length,
          readySections: sections.filter((section) => section.readinessState === 'ready').length,
          partialSections: sections.filter((section) => section.readinessState === 'partial').length,
          blockedReadinessSections: sections.filter((section) => section.readinessState === 'blocked').length,
          missingInputPrompts: Array.from(new Set(sections.flatMap((section) => section.missingInputPrompts))).slice(0, 8),
        },
      };
    });
  }

  async function handleGenerateDraft() {
    if (!selectedSection) {
      return;
    }

    setIsDrafting(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/sections/${encodeURIComponent(selectedSection.sectionKey)}`), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          mode: selectedSection.generatedMarkdown ? 'regenerate' : 'generate',
        }),
      });
      const payload = (await response.json()) as ApiSuccess<SempSectionRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to generate SEMP draft');
      }

      mergeSection(payload.data);
      setDraftStatus(payload.data.status);
      setDraftContent(payload.data.contentMarkdown ?? payload.data.generatedMarkdown ?? '');
    } catch (draftError) {
      setError(draftError instanceof Error ? draftError.message : 'Failed to generate SEMP draft');
    } finally {
      setIsDrafting(false);
    }
  }

  function mergeArtifact(artifactRecord: SempArtifactRecord) {
    setWorkspace((current) => {
      if (!current) {
        return current;
      }

      const artifacts = current.artifacts.map((artifact) =>
        artifact.artifactKey === artifactRecord.artifactKey ? artifactRecord : artifact,
      );

      return {
        ...current,
        artifacts,
        summary: {
          ...current.summary,
          artifactCount: artifacts.length,
        },
      };
    });

    setArtifactDrafts((current) => ({
      ...current,
      [artifactRecord.artifactKey]: {
        artifactKey: artifactRecord.contentJson?.artifactKey ?? artifactRecord.artifactKey,
        kind: artifactRecord.contentJson?.kind ?? 'table',
        columns: artifactRecord.contentJson?.columns ?? [],
        rows: (artifactRecord.contentJson?.rows ?? []).map((row) => ({ ...row })),
        notes: artifactRecord.contentJson?.notes ?? [],
        summary: artifactRecord.contentJson?.summary,
      },
    }));
  }

  async function handleSaveArtifact() {
    if (!selectedArtifact) {
      return;
    }

    setSavingArtifactKey(selectedArtifact.artifactKey);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/artifacts/${encodeURIComponent(selectedArtifact.artifactKey)}`), {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          status: 'EDITED',
          contentJson: artifactDrafts[selectedArtifact.artifactKey],
        }),
      });
      const payload = (await response.json()) as ApiSuccess<SempArtifactRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to save SEMP artifact');
      }

      mergeArtifact(payload.data);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save SEMP artifact');
    } finally {
      setSavingArtifactKey(null);
    }
  }

  async function handleRegenerateArtifact() {
    if (!selectedArtifact) {
      return;
    }

    setRegeneratingArtifactKey(selectedArtifact.artifactKey);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/artifacts/${encodeURIComponent(selectedArtifact.artifactKey)}`), {
        method: 'POST',
      });
      const payload = (await response.json()) as ApiSuccess<SempArtifactRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to regenerate SEMP artifact');
      }

      mergeArtifact(payload.data);
    } catch (regenError) {
      setError(regenError instanceof Error ? regenError.message : 'Failed to regenerate SEMP artifact');
    } finally {
      setRegeneratingArtifactKey(null);
    }
  }

  async function handleSaveProfile(profile: SempInputProfileRecord) {
    setSavingProfileSlug(profile.slug);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/input-profiles/${encodeURIComponent(profile.slug)}`), {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          dataJson: profileDrafts[profile.slug] ?? {},
          notes: profile.notes,
        }),
      });
      const payload = (await response.json()) as ApiSuccess<SempWorkspaceRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to save SEMP input profile');
      }

      hydrateWorkspace(payload.data, selectedKey);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save SEMP input profile');
    } finally {
      setSavingProfileSlug(null);
    }
  }

  async function handleRunReview() {
    setRunningReview(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/review`), {
        method: 'POST',
      });
      const payload = (await response.json()) as ApiSuccess<SempWorkspaceRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to run SEMP review');
      }

      hydrateWorkspace(payload.data, selectedKey);
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Failed to run SEMP review');
    } finally {
      setRunningReview(false);
    }
  }

  async function handleExport(format: 'markdown' | 'html') {
    setExportingFormat(format);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/semp/export?format=${format}`), {
        method: 'GET',
      });

      if (!response.ok) {
        let message = `Failed to export SEMP as ${format}`;
        try {
          const payload = (await response.json()) as ApiError;
          message = payload.error?.message ?? message;
        } catch {
          // noop
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const disposition = response.headers.get('content-disposition') ?? '';
      const filenameMatch = disposition.match(/filename="?([^\"]+)"?/i);
      const fallbackName = `${(workspace?.document.title || 'semp').trim().replace(/\s+/g, '-').toLowerCase()}.${format === 'markdown' ? 'md' : 'html'}`;
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filenameMatch?.[1] ?? fallbackName;
      anchor.click();
      window.URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : `Failed to export SEMP as ${format}`);
    } finally {
      setExportingFormat(null);
    }
  }

  const primarySectionAction = !selectedSection
    ? null
    : selectedSection.readinessState === 'blocked' && selectedSection.recommendedProfileSlugs.length > 0
      ? {
          label: 'Open linked inputs',
          onClick: () => {
            setSelectedProfileSlug(selectedSection.recommendedProfileSlugs[0] ?? null);
            setActiveTab('inputs');
          },
        }
      : sectionIsDirty
        ? {
            label: savingSection ? 'Saving…' : 'Save section',
            onClick: () => void handleSaveSection(),
          }
        : {
            label: isDrafting ? 'Drafting…' : selectedSection.generatedMarkdown ? 'Regenerate draft' : 'Generate draft',
            onClick: () => void handleGenerateDraft(),
          };

  const sectionTrustLabel = (section: SempSectionRecord) => {
    if (section.readinessState === 'blocked') {
      return {
        label: 'Blocked',
        detail: section.readinessReason,
        tone: 'border-rose-400/20 bg-rose-500/10 text-rose-100',
      };
    }

    if (section.contentMarkdown?.trim()) {
      return {
        label: 'Reviewed by you',
        detail: 'This section has saved authored content.',
        tone: 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100',
      };
    }

    if (section.generatedMarkdown?.trim()) {
      return {
        label: 'AI drafted — review needed',
        detail: section.evidence?.summary ?? 'A draft exists, but it still needs a human pass.',
        tone: 'border-blue-400/20 bg-blue-500/10 text-blue-100',
      };
    }

    if (section.recommendedProfileSlugs.length > 0 || section.requiredInputs.length > 0) {
      return {
        label: 'You need to provide this',
        detail: section.readinessReason,
        tone: 'border-amber-400/20 bg-amber-500/10 text-amber-100',
      };
    }

    return {
      label: 'AI filled from project',
      detail: section.evidence?.summary ?? 'Project evidence is already available for this section.',
      tone: 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100',
    };
  };

  const selectedSectionTrust = selectedSection ? sectionTrustLabel(selectedSection) : null;

  const workflowStages = [
    {
      key: 'overview' as const,
      title: '1. Get oriented',
      helper: 'Understand readiness, trust, and the next move.',
      badge: formatScore(workspace?.document.readinessScore ?? null),
      status: activeTab === 'overview',
    },
    {
      key: 'inputs' as const,
      title: '2. Fill missing info',
      helper: blockedProfiles.length ? `${blockedProfiles.length} input profile(s) still need attention.` : 'No major input blockers right now.',
      badge: blockedProfiles.length,
      status: activeTab === 'inputs',
    },
    {
      key: 'sections' as const,
      title: '3. Review AI draft',
      helper: selectedSectionTrust?.label ?? `${workspace?.summary.totalSections ?? 0} section(s) available to work through.`,
      badge: workspace?.summary.totalSections ?? 0,
      status: activeTab === 'sections' || activeTab === 'artifacts',
    },
    {
      key: 'review' as const,
      title: '4. Fix issues',
      helper: reviewSummary.open ? `${reviewSummary.open} open finding(s) remain.` : 'No open findings right now.',
      badge: reviewSummary.open,
      status: activeTab === 'review',
    },
    {
      key: 'export' as const,
      title: '5. Export',
      helper: exportPosture.detail,
      badge: exportPosture.blockers.length + exportPosture.warnings.length,
      status: activeTab === 'export',
    },
  ];

  const activeStage = workflowStages.find((stage) => stage.status) ?? workflowStages[0];
  const highlightedKnownSections = prioritySections.filter((section) => section.readinessState === 'ready').slice(0, 4);
  const sortedProfiles = guidedProfiles.slice().sort((a, b) => {
    const aImpact = profileImpact.get(a.slug) ?? { blocked: 0, strengthened: 0 };
    const bImpact = profileImpact.get(b.slug) ?? { blocked: 0, strengthened: 0 };
    return bImpact.blocked - aImpact.blocked || bImpact.strengthened - aImpact.strengthened || a.label.localeCompare(b.label);
  });

  return (
    <div className="space-y-6 text-slate-100">
      <section className="surface-panel overflow-hidden px-6 py-7 xl:px-8">
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_360px]">
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3">
              <p className="surface-label">SEMP builder</p>
              <span className={`rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] ${getStatusTone(workspace?.document.status === 'APPROVED' ? 'APPROVED' : workspace?.document.status === 'IN_REVIEW' ? 'READY_FOR_REVIEW' : 'IN_PROGRESS')}`}>
                {workspace ? formatDocumentStatus(workspace.document.status) : 'Loading'}
              </span>
              <span className={`rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] ${getReadinessTone(exportPosture.tone)}`}>
                {exportPosture.label}
              </span>
            </div>

            <div>
              <h1 className="surface-title">{workspace?.document.title ?? 'Systems Engineering Management Plan'}</h1>
              <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-300">
                Guided builder for producing a trustworthy SEMP. It makes it explicit what AI already knows, what it drafted, what is still missing, what you must provide, and what to do next.
              </p>
            </div>

            <div className="grid gap-3 lg:grid-cols-4">
              <div className="rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4">
                <div className="text-xs uppercase tracking-[0.16em] text-cyan-100/80">AI filled from project</div>
                <div className="mt-2 text-sm text-cyan-50">Evidence and project context already support drafting.</div>
              </div>
              <div className="rounded-3xl border border-blue-400/20 bg-blue-500/10 p-4">
                <div className="text-xs uppercase tracking-[0.16em] text-blue-100/80">AI drafted — review needed</div>
                <div className="mt-2 text-sm text-blue-50">A draft exists, but it still needs your approval or edits.</div>
              </div>
              <div className="rounded-3xl border border-amber-400/20 bg-amber-500/10 p-4">
                <div className="text-xs uppercase tracking-[0.16em] text-amber-100/80">You need to provide this</div>
                <div className="mt-2 text-sm text-amber-50">Missing program inputs are blocking or weakening sections.</div>
              </div>
              <div className="rounded-3xl border border-rose-400/20 bg-rose-500/10 p-4">
                <div className="text-xs uppercase tracking-[0.16em] text-rose-100/80">Blocked</div>
                <div className="mt-2 text-sm text-rose-50">The current evidence is too weak to produce a trustworthy section.</div>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Ready to draft" value={workspace?.summary.readySections ?? '—'} accent="text-emerald-200" helper="AI has enough project context" />
              <MetricCard label="Missing inputs" value={blockedProfiles.length} accent="text-amber-200" helper="What you still need to provide" />
              <MetricCard label="Open issues" value={reviewSummary.open} accent={reviewSummary.errors > 0 ? 'text-rose-200' : 'text-amber-200'} helper={`${reviewSummary.errors} errors · ${reviewSummary.warnings} warnings`} />
              <MetricCard label="Low confidence" value={lowConfidenceSections.length} accent="text-amber-200" helper="Drafts that likely need a careful review" />
            </div>
          </div>

          <aside className="space-y-4">
            <section className="rounded-[1.75rem] border border-cyan-400/20 bg-cyan-500/10 p-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.18em] text-cyan-200/80">Primary current task</p>
                  <h2 className="mt-2 text-xl font-semibold text-white">{nextStepActions[0]?.title ?? 'Review workspace state'}</h2>
                </div>
                <div className="rounded-2xl border border-cyan-300/20 px-3 py-2 text-xs text-cyan-100">Now</div>
              </div>
              <p className="mt-3 text-sm leading-6 text-cyan-50/90">{nextStepActions[0]?.detail ?? 'No immediate blocker detected.'}</p>
              {nextStepActions[0] ? (
                <button
                  type="button"
                  onClick={nextStepActions[0].run}
                  className="mt-4 rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200"
                >
                  Go to current task
                </button>
              ) : null}
            </section>

            <section className="surface-panel px-5 py-5">
              <p className="surface-label">What matters now</p>
              <div className="mt-4 space-y-3">
                <SummaryList items={topBlockers} emptyMessage="No blocking gaps are standing out right now." />
              </div>
            </section>

            <section className="surface-panel px-5 py-5">
              <p className="surface-label">Workspace controls</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void loadWorkspace(selectedKey)}
                  disabled={loading}
                  className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? 'Refreshing…' : 'Refresh analysis'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunReview()}
                  disabled={runningReview || loading}
                  className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {runningReview ? 'Running review…' : 'Check for issues'}
                </button>
              </div>
              <div className="mt-3 text-xs text-slate-500">Last analyzed {formatTimestamp(lastAnalyzedAt)}</div>
            </section>
          </aside>
        </div>
      </section>

      {error ? <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{error}</div> : null}

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)] xl:items-start">
        <aside className="space-y-4 xl:sticky xl:top-6">
          <section className="surface-panel px-4 py-4">
            <p className="surface-label">Workflow</p>
            <div className="mt-4 space-y-3">
              {workflowStages.map((stage) => (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => setActiveTab(stage.key)}
                  className={`w-full rounded-3xl border p-4 text-left transition ${stage.status ? 'border-cyan-300/40 bg-cyan-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.05]'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium text-white">{stage.title}</div>
                      <p className="mt-1 text-sm leading-6 text-slate-400">{stage.helper}</p>
                    </div>
                    <span className="rounded-full border border-white/10 px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-300">{stage.badge}</span>
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="surface-panel px-4 py-4">
            <div className="flex items-center justify-between gap-3">
              <p className="surface-label">Supporting tables</p>
              <button type="button" onClick={() => setActiveTab('artifacts')} className="text-xs text-cyan-200 transition hover:text-cyan-100">
                Open
              </button>
            </div>
            <p className="mt-3 text-sm leading-6 text-slate-400">Keep this secondary by default. Use it when evidence matrices or registers need cleanup.</p>
          </section>
        </aside>

        <div className="space-y-4">
          <section className="surface-panel px-6 py-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="surface-label">Current stage</p>
                <h2 className="mt-2 text-2xl font-semibold text-white">{activeStage.title}</h2>
                <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-400">{activeStage.helper}</p>
              </div>
              <div className="rounded-3xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-300">
                <div className="text-xs uppercase tracking-[0.16em] text-slate-500">Next best action</div>
                <div className="mt-2 font-medium text-white">{nextStepActions[0]?.title ?? 'No immediate action queued'}</div>
              </div>
            </div>
          </section>

          {activeTab === 'overview' ? (
            <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
              <section className="surface-panel px-6 py-5">
                <p className="surface-label">How this builder works</p>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {nextStepActions.map((action, index) => (
                    <button
                      key={`${action.title}-${index}`}
                      type="button"
                      onClick={action.run}
                      className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 text-left transition hover:bg-white/[0.05]"
                    >
                      <div className="text-xs uppercase tracking-[0.16em] text-slate-500">Step {index + 1}</div>
                      <div className="mt-2 font-medium text-white">{action.title}</div>
                      <div className="mt-2 text-sm leading-6 text-slate-300">{action.detail}</div>
                    </button>
                  ))}
                </div>

                <div className="mt-5 rounded-3xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="text-sm font-medium text-white">Sections that need attention first</div>
                  <div className="mt-4 space-y-3">
                    {prioritySections.map((section, index) => {
                      const trust = sectionTrustLabel(section);
                      const findings = openFindingsBySectionId.get(section.id);
                      return (
                        <button
                          key={section.sectionKey}
                          type="button"
                          onClick={() => {
                            setSelectedKey(section.sectionKey);
                            setActiveTab('sections');
                          }}
                          className="w-full rounded-2xl border border-white/10 bg-[#07111f]/70 p-4 text-left transition hover:bg-[#07111f]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="text-xs uppercase tracking-[0.16em] text-slate-500">Priority {index + 1}</div>
                              <div className="mt-1 font-medium text-white">{section.title}</div>
                              <div className="mt-1 text-xs text-slate-500">{section.sectionKey}</div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${trust.tone}`}>{trust.label}</span>
                              <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getStatusTone(section.status)}`}>{formatSectionStatusLabel(section.status)}</span>
                            </div>
                          </div>
                          <p className="mt-3 text-sm leading-6 text-slate-300">{trust.detail}</p>
                          <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-400">
                            <span>Readiness {formatScore(section.readinessScore)}</span>
                            <span>Confidence {formatScore(section.confidenceScore, 1)}</span>
                            <span>{findings?.total ?? 0} open finding(s)</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <div className="space-y-4">
                <section className={`surface-panel px-5 py-5 ${getReadinessTone(exportPosture.tone)}`}>
                  <p className="surface-label opacity-80">Export posture</p>
                  <h3 className="mt-2 text-xl font-semibold text-white">{exportPosture.label}</h3>
                  <p className="mt-2 text-sm text-current/90">{exportPosture.detail}</p>
                  <div className="mt-4 space-y-3">
                    {exportPosture.blockers.map((item) => (
                      <ChecklistItem key={item} tone="risky">{item}</ChecklistItem>
                    ))}
                    {exportPosture.warnings.map((item) => (
                      <ChecklistItem key={item} tone="warning">{item}</ChecklistItem>
                    ))}
                    {exportPosture.blockers.length === 0 && exportPosture.warnings.length === 0 ? <ChecklistItem tone="ready">No obvious blockers remain.</ChecklistItem> : null}
                  </div>
                </section>

                <section className="surface-panel px-5 py-5">
                  <p className="surface-label">What AI already knows</p>
                  <div className="mt-4 space-y-3">
                    {highlightedKnownSections.map((section) => (
                      <div key={section.id} className="rounded-2xl border border-cyan-400/20 bg-cyan-500/10 px-3 py-3 text-sm text-cyan-50">
                        <div className="font-medium text-white">{section.title}</div>
                        <div className="mt-2 text-cyan-100/90">{section.evidence?.summary ?? section.readinessReason}</div>
                      </div>
                    ))}
                    {highlightedKnownSections.length === 0 ? <p className="text-sm text-slate-400">No section is fully supported yet.</p> : null}
                  </div>
                </section>
              </div>
            </div>
          ) : null}

          {activeTab === 'inputs' ? (
            <div className="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
              <section className="surface-panel px-5 py-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="surface-label">Most important missing info first</p>
                  <div className="text-xs text-slate-500">Blocks the most sections</div>
                </div>
                <div className="mt-4 space-y-3">
                  {sortedProfiles.map((profile) => {
                    const impact = profileImpact.get(profile.slug) ?? { blocked: 0, strengthened: 0 };
                    const tone = profile.status === 'READY' ? 'ready' : profile.status === 'IN_PROGRESS' ? 'partial' : 'blocked';
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => setSelectedProfileSlug(profile.slug)}
                        className={`w-full rounded-3xl border p-4 text-left transition ${selectedProfileSlug === profile.slug ? 'border-cyan-300/40 bg-cyan-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.05]'}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-medium text-white">{profile.label}</div>
                            <p className="mt-1 text-sm leading-6 text-slate-400">{profile.schema?.description}</p>
                          </div>
                          <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getReadinessTone(tone)}`}>
                            {profile.status === 'READY' ? 'AI can use this' : 'You need to provide this'}
                          </span>
                        </div>
                        <div className="mt-3 text-xs text-slate-400">
                          Missing {profile.missingFields.length} field(s) · blocks {impact.blocked} section(s) · unlocks {impact.strengthened} more
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="surface-panel px-5 py-5">
                {selectedProfile ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <p className="surface-label">Input details</p>
                        <h3 className="mt-2 text-xl font-semibold text-white">{selectedProfile.label}</h3>
                        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-400">{selectedProfile.schema?.description}</p>
                      </div>
                      <div className={`rounded-2xl border px-3 py-2 text-xs uppercase tracking-[0.16em] ${getReadinessTone(selectedProfile.status === 'READY' ? 'ready' : selectedProfile.status === 'IN_PROGRESS' ? 'partial' : 'blocked')}`}>
                        {formatProfileStatusLabel(selectedProfile.status)}
                      </div>
                    </div>

                    <div className="mt-4 grid gap-3 lg:grid-cols-3">
                      <div className="rounded-3xl border border-amber-400/20 bg-amber-500/10 p-4 text-sm text-amber-100">
                        <div className="text-xs uppercase tracking-[0.16em] text-amber-100/80">What you need to provide</div>
                        <div className="mt-2">{selectedProfile.missingFields.length ? selectedProfile.missingFields.join(', ') : 'No required fields missing.'}</div>
                      </div>
                      <div className="rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4 text-sm text-cyan-50">
                        <div className="text-xs uppercase tracking-[0.16em] text-cyan-100/80">Why it matters</div>
                        <div className="mt-2">This profile strengthens or unblocks downstream sections that rely on the same program context.</div>
                      </div>
                      <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
                        <div className="text-xs uppercase tracking-[0.16em] text-slate-500">What it unlocks</div>
                        <div className="mt-2">{(workspace?.sections ?? []).filter((section) => section.recommendedProfileSlugs.includes(selectedProfile.slug)).length} section(s)</div>
                      </div>
                    </div>

                    <div className="mt-5 grid gap-4 2xl:grid-cols-[minmax(0,1fr)_320px]">
                      <div className="space-y-4">
                        {selectedProfile.schema?.groups.map((group) => (
                          <div key={group.key} className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
                            <div>
                              <div className="text-sm font-medium text-white">{group.title}</div>
                              {group.description ? <div className="text-xs text-slate-500">{group.description}</div> : null}
                            </div>
                            <div className="mt-4 space-y-3">
                              {group.fields.map((field) => {
                                const value = profileDrafts[selectedProfile.slug]?.[field.key] ?? '';
                                return (
                                  <label key={field.key} className={`block rounded-2xl border p-3 text-sm text-slate-300 ${field.required ? 'border-amber-400/20 bg-amber-500/5' : 'border-white/10 bg-white/[0.02]'}`}>
                                    <span className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-slate-500">
                                      <span>{field.label}</span>
                                      {field.required ? <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-100">Required</span> : null}
                                    </span>
                                    {field.kind === 'textarea' ? (
                                      <textarea
                                        value={value}
                                        onChange={(event) =>
                                          setProfileDrafts((current) => ({
                                            ...current,
                                            [selectedProfile.slug]: {
                                              ...(current[selectedProfile.slug] ?? {}),
                                              [field.key]: event.target.value,
                                            },
                                          }))
                                        }
                                        rows={3}
                                        placeholder={field.placeholder}
                                        className="w-full rounded-2xl border border-white/10 bg-[#07111f] px-3 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/40"
                                      />
                                    ) : (
                                      <input
                                        value={value}
                                        onChange={(event) =>
                                          setProfileDrafts((current) => ({
                                            ...current,
                                            [selectedProfile.slug]: {
                                              ...(current[selectedProfile.slug] ?? {}),
                                              [field.key]: event.target.value,
                                            },
                                          }))
                                        }
                                        placeholder={field.placeholder}
                                        className="w-full rounded-2xl border border-white/10 bg-[#07111f] px-3 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/40"
                                      />
                                    )}
                                    {field.helpText ? <div className="mt-2 text-xs text-slate-500">{field.helpText}</div> : null}
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>

                      <aside className="space-y-4">
                        <section className="surface-panel px-5 py-5">
                          <p className="surface-label">Unlocked sections</p>
                          <div className="mt-4 space-y-3">
                            {(workspace?.sections ?? [])
                              .filter((section) => section.recommendedProfileSlugs.includes(selectedProfile.slug))
                              .map((section) => (
                                <button
                                  key={section.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedKey(section.sectionKey);
                                    setActiveTab('sections');
                                  }}
                                  className="w-full rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-left transition hover:bg-white/[0.05]"
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <div className="font-medium text-white">{section.title}</div>
                                    <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getReadinessTone(section.readinessState)}`}>{section.readinessState}</span>
                                  </div>
                                  <div className="mt-2 text-xs text-slate-400">{section.readinessReason}</div>
                                </button>
                              ))}
                          </div>
                        </section>
                      </aside>
                    </div>

                    <div className="mt-5 flex items-center justify-between gap-3">
                      <div className="text-xs text-slate-500">{selectedProfile.completedFieldCount}/{selectedProfile.fieldCount} fields complete</div>
                      <button
                        type="button"
                        onClick={() => void handleSaveProfile(selectedProfile)}
                        disabled={savingProfileSlug === selectedProfile.slug}
                        className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingProfileSlug === selectedProfile.slug ? 'Saving…' : 'Save inputs'}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="text-sm text-slate-400">Select an input profile to edit downstream unlock fields.</div>
                )}
              </section>
            </div>
          ) : null}

          {(activeTab === 'sections' || activeTab === 'artifacts') ? (
            <div className="grid gap-4 xl:grid-cols-[340px_minmax(0,1fr)]">
              <section className="surface-panel overflow-hidden">
                <div className="border-b border-white/10 px-5 py-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="surface-label">Sections</p>
                      <h3 className="mt-2 text-lg font-semibold text-white">Pick one section to work on</h3>
                      <p className="mt-1 text-sm text-slate-400">Each row tells you whether AI already knows enough, drafted something, needs your input, or is blocked.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('artifacts')}
                      className={`rounded-2xl border px-3 py-2 text-xs transition ${activeTab === 'artifacts' ? 'border-cyan-300/40 bg-cyan-400/10 text-white' : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.05]'}`}
                    >
                      Supporting tables
                    </button>
                  </div>
                  <input
                    value={sectionQuery}
                    onChange={(event) => setSectionQuery(event.target.value)}
                    placeholder="Filter sections"
                    className="mt-4 w-full rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3 text-sm text-white outline-none"
                  />
                </div>
                <div className="max-h-[78vh] space-y-2 overflow-y-auto px-3 py-3">
                  {filteredSections.map((section) => {
                    const trust = sectionTrustLabel(section);
                    const findings = openFindingsBySectionId.get(section.id);
                    return (
                      <button
                        key={section.sectionKey}
                        type="button"
                        onClick={() => {
                          setSelectedKey(section.sectionKey);
                          setActiveTab('sections');
                        }}
                        className={`w-full rounded-2xl border px-4 py-4 text-left transition ${selectedKey === section.sectionKey && activeTab === 'sections' ? 'border-cyan-300/40 bg-cyan-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.05]'}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-medium text-white">{section.title}</div>
                            <div className="mt-1 text-xs text-slate-500">{section.sectionKey}</div>
                          </div>
                          <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${trust.tone}`}>{trust.label}</span>
                        </div>
                        <p className="mt-3 text-sm leading-6 text-slate-300">{trust.detail}</p>
                        <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-400">
                          <span>{formatSectionStatusLabel(section.status)}</span>
                          <span>Readiness {formatScore(section.readinessScore)}</span>
                          <span>Confidence {formatScore(section.confidenceScore, 1)}</span>
                          <span>{findings?.total ?? 0} issue(s)</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {activeTab === 'sections' ? (
                <section className="surface-panel overflow-hidden">
                  {selectedSection ? (
                    <div className="space-y-5 px-6 py-5">
                      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
                        <div>
                          <p className="surface-label">Current section</p>
                          <h3 className="mt-2 text-2xl font-semibold text-white">{selectedSection.title}</h3>
                          <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-400">{selectedSection.description}</p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <span className={`rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] ${selectedSectionTrust?.tone}`}>{selectedSectionTrust?.label}</span>
                          <span className={`rounded-full border px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] ${getStatusTone(selectedSection.status)}`}>{formatSectionStatusLabel(selectedSection.status)}</span>
                          {sectionIsDirty ? <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-3 py-1.5 text-[10px] uppercase tracking-[0.16em] text-amber-100">Unsaved</span> : null}
                        </div>
                      </div>

                      <div className="grid gap-3 lg:grid-cols-4">
                        <div className={`rounded-3xl border p-4 text-sm ${selectedSectionTrust?.tone}`}>
                          <div className="text-xs uppercase tracking-[0.16em] opacity-80">Trust status</div>
                          <div className="mt-2 font-medium text-white">{selectedSectionTrust?.label}</div>
                          <div className="mt-2 text-white/90">{selectedSectionTrust?.detail}</div>
                        </div>
                        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
                          <div className="text-xs uppercase tracking-[0.16em] text-slate-500">What AI believes</div>
                          <div className="mt-2 text-white">{selectedSection.evidence?.summary ?? selectedSection.readinessReason}</div>
                        </div>
                        <div className="rounded-3xl border border-amber-400/20 bg-amber-500/10 p-4 text-sm text-amber-100">
                          <div className="text-xs uppercase tracking-[0.16em] text-amber-100/80">What is weak or missing</div>
                          <div className="mt-2">{selectedSection.gaps[0]?.detail ?? selectedSection.requiredInputs[0] ?? 'No obvious gap surfaced in the current pass.'}</div>
                        </div>
                        <div className="rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4 text-sm text-cyan-50">
                          <div className="text-xs uppercase tracking-[0.16em] text-cyan-100/80">What you should do</div>
                          <div className="mt-2">{selectedSection.readinessState === 'blocked' ? 'Provide the missing inputs first.' : selectedSection.generatedMarkdown ? 'Review and edit the AI draft.' : 'Generate the first draft, then review it.'}</div>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-3">
                        {primarySectionAction ? (
                          <button
                            type="button"
                            onClick={primarySectionAction.onClick}
                            disabled={savingSection || isDrafting}
                            className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {primarySectionAction.label}
                          </button>
                        ) : null}
                        {selectedSection.generatedMarkdown && selectedSection.generatedMarkdown !== draftContent ? (
                          <button
                            type="button"
                            onClick={() => setDraftContent(selectedSection.generatedMarkdown ?? '')}
                            className="rounded-2xl border border-white/10 px-4 py-2.5 text-sm text-slate-200 transition hover:bg-white/[0.05]"
                          >
                            Use AI draft
                          </button>
                        ) : null}
                        {selectedSection.recommendedProfileSlugs.length ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedProfileSlug(selectedSection.recommendedProfileSlugs[0] ?? null);
                              setActiveTab('inputs');
                            }}
                            className="rounded-2xl border border-white/10 px-4 py-2.5 text-sm text-slate-200 transition hover:bg-white/[0.05]"
                          >
                            Open missing inputs
                          </button>
                        ) : null}
                        {relatedArtifacts.length ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedArtifactKey(relatedArtifacts[0]?.artifactKey ?? null);
                              setActiveTab('artifacts');
                            }}
                            className="rounded-2xl border border-white/10 px-4 py-2.5 text-sm text-slate-200 transition hover:bg-white/[0.05]"
                          >
                            Open supporting table
                          </button>
                        ) : null}
                      </div>

                      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
                        <div className="space-y-4">
                          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div>
                                <div className="text-xs uppercase tracking-[0.16em] text-slate-500">Draft editor</div>
                                <div className="mt-1 text-sm text-slate-400">{draftContent.trim().split(/\s+/).filter(Boolean).length} words</div>
                              </div>
                              <label className="text-sm text-slate-300">
                                <span className="mr-2 text-xs uppercase tracking-[0.16em] text-slate-500">Status</span>
                                <select
                                  value={draftStatus}
                                  onChange={(event) => setDraftStatus(event.target.value as (typeof statusOptions)[number])}
                                  className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 text-white outline-none"
                                >
                                  {statusOptions.map((status) => (
                                    <option key={status} value={status} className="bg-slate-950 text-white">
                                      {formatSectionStatusLabel(status)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <textarea
                              value={draftContent}
                              onChange={(event) => setDraftContent(event.target.value)}
                              rows={22}
                              className="mt-4 w-full rounded-[1.5rem] border border-white/10 bg-[#07111f] px-4 py-4 text-sm leading-7 text-slate-100 outline-none transition focus:border-cyan-300/40"
                            />
                          </div>

                          <details className="rounded-3xl border border-cyan-400/20 bg-cyan-500/10 p-4 text-sm text-cyan-50" open>
                            <summary className="cursor-pointer list-none">
                              <div className="flex items-center justify-between gap-3">
                                <div>
                                  <div className="text-xs uppercase tracking-[0.16em] text-cyan-200/80">AI draft and rationale</div>
                                  <div className="mt-1 font-medium text-white">{selectedSection.generatedMarkdown ? 'AI drafted content is available' : 'No AI draft yet'}</div>
                                </div>
                                {selectedSection.drafting ? <div className="text-xs text-cyan-100/80">Confidence {formatScore(selectedSection.drafting.confidence, 1)}</div> : null}
                              </div>
                            </summary>
                            {selectedSection.drafting?.warnings.length ? (
                              <div className="mt-3 space-y-2 text-xs text-cyan-100/90">
                                {selectedSection.drafting.warnings.map((warning) => (
                                  <div key={warning} className="rounded-2xl border border-cyan-300/20 bg-[#07111f]/60 px-3 py-2">{warning}</div>
                                ))}
                              </div>
                            ) : null}
                            {selectedSection.generatedMarkdown ? <pre className="mt-4 max-h-72 overflow-auto whitespace-pre-wrap rounded-2xl border border-cyan-300/20 bg-[#07111f]/70 p-3 text-xs leading-6 text-slate-200">{selectedSection.generatedMarkdown}</pre> : null}
                          </details>
                        </div>

                        <div className="space-y-4">
                          <section className="surface-panel px-5 py-5">
                            <p className="surface-label">Issues to fix</p>
                            <div className="mt-4 space-y-3">
                              {selectedSectionOpenFindings.length === 0 ? <p className="text-sm text-slate-400">No open findings for this section.</p> : null}
                              {selectedSectionOpenFindings.map((finding) => (
                                <div key={finding.id} className="rounded-2xl border border-white/10 bg-[#07111f] px-3 py-3">
                                  <div className="flex items-start justify-between gap-3">
                                    <div className="font-medium text-white">{finding.title}</div>
                                    <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getFindingTone(finding.severity)}`}>{finding.severity}</span>
                                  </div>
                                  <p className="mt-2 text-sm leading-6 text-slate-300">{finding.detail}</p>
                                  {finding.recommendation ? <div className="mt-2 text-xs text-cyan-100">{finding.recommendation}</div> : null}
                                </div>
                              ))}
                            </div>
                          </section>

                          <section className="surface-panel px-5 py-5">
                            <p className="surface-label">Missing info and blockers</p>
                            <div className="mt-4 space-y-3 text-sm text-slate-300">
                              {selectedSection.requiredInputs.length ? (
                                <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 px-3 py-3 text-amber-100">
                                  Required inputs: {selectedSection.requiredInputs.join(', ')}
                                </div>
                              ) : null}
                              {selectedSection.gaps.map((gap) => (
                                <div key={gap.id} className="rounded-2xl border border-white/10 bg-[#07111f] px-3 py-3">
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="font-medium text-white">{gap.title}</div>
                                    <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getGapTone(gap.severity)}`}>{gap.severity}</span>
                                  </div>
                                  <p className="mt-2 leading-6 text-slate-300">{gap.detail}</p>
                                  {gap.questions.length ? (
                                    <div className="mt-3 space-y-2">
                                      {gap.questions.map((question) => (
                                        <div key={question} className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-300">{question}</div>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                              {selectedSection.gaps.length === 0 && selectedSection.requiredInputs.length === 0 ? <p className="text-sm text-slate-400">No obvious blocker is currently attached to this section.</p> : null}
                            </div>
                          </section>

                          <details className="surface-panel px-5 py-5">
                            <summary className="cursor-pointer list-none">
                              <p className="surface-label">Evidence behind this section</p>
                              <p className="mt-2 text-sm text-slate-400">Open when you want to inspect what AI is using.</p>
                            </summary>
                            <div className="mt-4 space-y-3">
                              {selectedSection.evidence?.sources.length ? selectedSection.evidence.sources.map((source) => <EvidenceCard key={source.key} source={source} />) : <p className="text-sm text-slate-400">No evidence sources attached yet.</p>}
                            </div>
                          </details>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="px-6 py-8 text-sm text-slate-400">Select a section to review the draft, evidence, and missing inputs.</div>
                  )}
                </section>
              ) : null}

              {activeTab === 'artifacts' ? (
                <section className="surface-panel px-5 py-5">
                  <p className="surface-label">Supporting table editor</p>
                  {selectedArtifact ? (
                    <>
                      <h3 className="mt-2 text-xl font-semibold text-white">{selectedArtifact.name}</h3>
                      <p className="mt-2 text-sm leading-7 text-slate-400">{selectedArtifact.description}</p>
                      {selectedArtifactInsight ? (
                        <div className={`mt-4 rounded-3xl border p-4 text-sm ${getReadinessTone(selectedArtifactInsight.emptyCells > 0 ? 'warning' : 'ready')}`}>
                          <div className="font-medium text-white">Table health</div>
                          <div className="mt-2 text-white/90">{selectedArtifactInsight.rowCount} row(s) · {selectedArtifactInsight.emptyCells} empty cell(s) · {selectedArtifactInsight.dependentFindings} dependent finding(s)</div>
                        </div>
                      ) : null}
                      <div className="mt-5 space-y-4">
                        {artifactInsights.map(({ artifact, rowCount, emptyCells, dependentFindings }) => (
                          <button
                            key={artifact.id}
                            type="button"
                            onClick={() => setSelectedArtifactKey(artifact.artifactKey)}
                            className={`w-full rounded-3xl border p-4 text-left transition ${selectedArtifactKey === artifact.artifactKey ? 'border-cyan-300/40 bg-cyan-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.05]'}`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="font-medium text-white">{artifact.name}</div>
                                <p className="mt-1 text-sm text-slate-400">{artifact.description}</p>
                              </div>
                              <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getReadinessTone(emptyCells > 0 ? 'warning' : 'ready')}`}>{emptyCells > 0 ? 'Needs evidence' : 'Healthy'}</span>
                            </div>
                            <div className="mt-3 text-xs text-slate-500">{rowCount} row(s) · {emptyCells} empty cell(s) · {dependentFindings} linked finding(s)</div>
                          </button>
                        ))}
                      </div>
                      <div className="mt-5 space-y-4">
                        {artifactDrafts[selectedArtifact.artifactKey]?.rows.map((row, rowIndex) => (
                          <div key={`${selectedArtifact.artifactKey}-${rowIndex}`} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                            <div className="mb-3 text-xs uppercase tracking-[0.16em] text-slate-500">Row {rowIndex + 1}</div>
                            <div className="space-y-3">
                              {artifactDrafts[selectedArtifact.artifactKey]?.columns.map((column) => (
                                <label key={column.key} className="block text-sm text-slate-300">
                                  <span className="mb-2 block text-xs uppercase tracking-[0.16em] text-slate-500">{column.label}</span>
                                  <textarea
                                    value={row[column.key] ?? ''}
                                    onChange={(event) =>
                                      setArtifactDrafts((current) => ({
                                        ...current,
                                        [selectedArtifact.artifactKey]: {
                                          artifactKey: current[selectedArtifact.artifactKey]?.artifactKey ?? selectedArtifact.contentJson?.artifactKey ?? selectedArtifact.artifactKey,
                                          kind: current[selectedArtifact.artifactKey]?.kind ?? selectedArtifact.contentJson?.kind ?? 'table',
                                          columns: current[selectedArtifact.artifactKey]?.columns ?? selectedArtifact.contentJson?.columns ?? [],
                                          notes: current[selectedArtifact.artifactKey]?.notes ?? selectedArtifact.contentJson?.notes ?? [],
                                          summary: current[selectedArtifact.artifactKey]?.summary ?? selectedArtifact.contentJson?.summary,
                                          rows: (current[selectedArtifact.artifactKey]?.rows ?? []).map((currentRow, currentIndex) =>
                                            currentIndex === rowIndex ? { ...currentRow, [column.key]: event.target.value } : currentRow,
                                          ),
                                        },
                                      }))
                                    }
                                    rows={2}
                                    className="w-full rounded-2xl border border-white/10 bg-[#07111f] px-3 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/40"
                                  />
                                </label>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="mt-5 flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => void handleRegenerateArtifact()}
                          disabled={regeneratingArtifactKey === selectedArtifact.artifactKey}
                          className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {regeneratingArtifactKey === selectedArtifact.artifactKey ? 'Regenerating…' : 'Regenerate artifact'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveArtifact()}
                          disabled={savingArtifactKey === selectedArtifact.artifactKey}
                          className="rounded-2xl border border-white/10 px-4 py-2.5 text-sm text-slate-200 transition hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {savingArtifactKey === selectedArtifact.artifactKey ? 'Saving…' : 'Save artifact'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="text-sm text-slate-400">Select a supporting table to edit its evidence rows.</div>
                  )}
                </section>
              ) : null}
            </div>
          ) : null}

          {activeTab === 'review' ? (
            <div className="grid gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
              <section className="surface-panel px-5 py-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="surface-label">Issue summary</p>
                  <button
                    type="button"
                    onClick={() => void handleRunReview()}
                    disabled={runningReview}
                    className="rounded-2xl border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium uppercase tracking-[0.16em] text-cyan-50 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {runningReview ? 'Running…' : 'Run review'}
                  </button>
                </div>
                <div className="mt-4 space-y-3 text-sm text-slate-300">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">Open findings: {reviewSummary.open}</div>
                  <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 p-3 text-rose-100">Errors: {reviewSummary.errors}</div>
                  <div className="rounded-2xl border border-amber-400/20 bg-amber-500/10 p-3 text-amber-100">Warnings: {reviewSummary.warnings}</div>
                  <div className="rounded-2xl border border-cyan-400/20 bg-cyan-500/10 p-3 text-cyan-100">Info: {reviewSummary.info}</div>
                </div>
              </section>

              <section className="surface-panel px-5 py-5">
                <p className="surface-label">Issues to fix</p>
                <div className="mt-4 space-y-4">
                  {workspace?.reviewFindings.length ? null : <p className="text-sm text-slate-400">No review findings yet. Run the review pass to populate compliance and quality issues.</p>}
                  {[...(workspace?.reviewFindings ?? [])]
                    .sort((a, b) => {
                      const sectionA = a.sectionId ? sectionById.get(a.sectionId)?.ordinal ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
                      const sectionB = b.sectionId ? sectionById.get(b.sectionId)?.ordinal ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
                      const severityScore = { ERROR: 0, WARNING: 1, INFO: 2 } as const;
                      return sectionA - sectionB || severityScore[a.severity] - severityScore[b.severity];
                    })
                    .map((finding) => {
                      const section = finding.sectionId ? sectionById.get(finding.sectionId) : null;
                      return (
                        <div key={finding.id} className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="font-medium text-white">{finding.title}</div>
                              <div className="mt-1 text-xs text-slate-500">{section ? `${section.sectionKey} · ${section.title}` : finding.category}</div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <span className={`rounded-full border px-2 py-1 text-[10px] uppercase tracking-[0.16em] ${getFindingTone(finding.severity)}`}>{finding.severity}</span>
                              <span className="rounded-full border border-white/10 px-2 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-400">{finding.status}</span>
                            </div>
                          </div>
                          <p className="mt-3 text-sm leading-6 text-slate-300">{finding.detail}</p>
                          {finding.recommendation ? <div className="mt-3 rounded-2xl border border-cyan-400/20 bg-cyan-500/10 px-3 py-3 text-sm text-cyan-50">{finding.recommendation}</div> : null}
                          {section ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedKey(section.sectionKey);
                                setActiveTab('sections');
                              }}
                              className="mt-3 rounded-2xl border border-white/10 px-3 py-2 text-xs text-slate-200 transition hover:bg-white/[0.05]"
                            >
                              Open section
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                </div>
              </section>
            </div>
          ) : null}

          {activeTab === 'export' ? (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
              <section className="surface-panel px-5 py-5">
                <p className="surface-label">Export readiness</p>
                <h3 className="mt-2 text-xl font-semibold text-white">{exportPosture.label}</h3>
                <p className="mt-2 text-sm text-slate-400">{exportPosture.detail}</p>
                <div className="mt-4 space-y-3">
                  {exportPosture.blockers.map((item) => <ChecklistItem key={item} tone="risky">{item}</ChecklistItem>)}
                  {exportPosture.warnings.map((item) => <ChecklistItem key={item} tone="warning">{item}</ChecklistItem>)}
                  {exportPosture.blockers.length === 0 && exportPosture.warnings.length === 0 ? <ChecklistItem tone="ready">No obvious blockers remain. This looks ready for a working draft export.</ChecklistItem> : null}
                </div>
                <div className="mt-5 grid gap-3 md:grid-cols-2">
                  <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
                    <div className="text-xs uppercase tracking-[0.16em] text-slate-500">What export includes</div>
                    <div className="mt-2">All current section markdown and supporting artifact snapshots.</div>
                  </div>
                  <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
                    <div className="text-xs uppercase tracking-[0.16em] text-slate-500">Before sending this on</div>
                    <div className="mt-2">Close errors first. Then clean up warnings and evidence gaps.</div>
                  </div>
                </div>
              </section>

              <aside className="space-y-4">
                <section className="surface-panel px-5 py-5">
                  <p className="surface-label">Export actions</p>
                  <div className="mt-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => void handleExport('markdown')}
                      disabled={exportingFormat !== null || loading}
                      className="w-full rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {exportingFormat === 'markdown' ? 'Exporting markdown…' : 'Export markdown'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('html')}
                      disabled={exportingFormat !== null || loading}
                      className="w-full rounded-2xl border border-white/10 px-4 py-2.5 text-sm text-slate-200 transition hover:bg-white/[0.05] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {exportingFormat === 'html' ? 'Exporting HTML…' : 'Export HTML'}
                    </button>
                  </div>
                </section>
              </aside>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
