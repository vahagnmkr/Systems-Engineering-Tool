'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { ApiError, ApiSuccess, PaginatedApiSuccess } from '@se-platform/shared-types';
import { appPath, getJson } from '@/lib/api/client';
import { detectMermaidDiagramType, renderMermaidDiagram, validateMermaidDiagram } from '@/lib/mermaid/client';
import type {
  ArchitectureAnalysisRecord,
  ArchitectureGraphRecord,
  ArchitectureRecord,
  ArchitectureWorkspaceSummaryRecord,
  ArchitectureVersionRecord,
} from '@/lib/api/modules';

type RequirementArchitectureSnapshot = {
  id: string;
  text: string;
  analysis?: {
    setAnalysis?: {
      scopeAlignment: 'aligned' | 'possibly_out_of_scope' | 'insufficient_context';
      allocationLevel: 'appropriate' | 'possibly_misaligned' | 'insufficient_context';
      duplicationRisk: 'low' | 'medium' | 'high';
      notes: string[];
    };
  } | null;
  latestAnalysis?: {
    analysis?: RequirementArchitectureSnapshot['analysis'];
  } | null;
};

type DraftSyncState = 'clean' | 'dirty' | 'saving';
type SidebarTab = 'inspector' | 'findings' | 'traceability' | 'candidates';

type MermaidLintStatus = {
  tone: 'ready' | 'warning' | 'error';
  label: string;
  detail: string;
};

type CandidateDraftState = Record<
  string,
  {
    selected: boolean;
    text: string;
  }
>;

function MermaidRenderedCanvas({
  source,
  zoom,
  onRenderErrorChange,
}: {
  source: string;
  zoom: number;
  onRenderErrorChange?: (message: string | null) => void;
}) {
  const [svg, setSvg] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const renderNonceRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    async function renderDiagram() {
      const trimmed = source.trim();
      if (!trimmed) {
        setSvg(null);
        setRenderError(null);
        onRenderErrorChange?.(null);
        return;
      }

      try {
        renderNonceRef.current += 1;
        const renderId = `se-platform-mermaid-${renderNonceRef.current}`;
        const result = await renderMermaidDiagram(renderId, trimmed);
        if (cancelled) return;

        setSvg(result.svg);
        setRenderError(null);
        onRenderErrorChange?.(null);

        window.requestAnimationFrame(() => {
          if (cancelled || !containerRef.current) return;
          result.bindFunctions?.(containerRef.current);
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to render Mermaid diagram.';
        if (cancelled) return;
        setSvg(null);
        setRenderError(message);
        onRenderErrorChange?.(message);
      }
    }

    void renderDiagram();

    return () => {
      cancelled = true;
    };
  }, [onRenderErrorChange, source]);

  if (renderError) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-rose-400/20 bg-rose-500/10 p-6 text-sm text-rose-100">
        <div className="max-w-2xl space-y-2 text-center">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-rose-200">Mermaid render error</div>
          <div>{renderError}</div>
        </div>
      </div>
    );
  }

  if (!source.trim()) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#050814] p-6 text-sm text-slate-400">
        <div className="max-w-xl space-y-2 text-center">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Blank workspace</div>
          <div>Start typing Mermaid syntax in the editor to render this architecture canvas.</div>
        </div>
      </div>
    );
  }

  if (!svg) {
    return <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#050814] p-6 text-sm text-slate-400">Rendering Mermaid diagram…</div>;
  }

  return (
    <div className="min-w-max origin-top-left transition-transform" style={{ transform: `scale(${zoom})` }}>
      <div
        ref={containerRef}
        className="min-h-[480px] min-w-full rounded-2xl bg-[#050814] p-4 [&_svg]:h-auto [&_svg]:max-w-none [&_svg]:overflow-visible"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}

const DIAGRAM_TYPE_LABELS: Record<string, string> = {
  system: 'System',
  context: 'Context',
  logical: 'Logical',
  physical: 'Physical',
  interface: 'Interface',
  sequence: 'Sequence',
  verification: 'Verification',
};

function cx(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(' ');
}

function getToneClasses(tone: MermaidLintStatus['tone']) {
  switch (tone) {
    case 'ready':
      return 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100';
    case 'warning':
      return 'border-amber-400/25 bg-amber-500/10 text-amber-100';
    case 'error':
      return 'border-rose-400/25 bg-rose-500/10 text-rose-100';
    default:
      return 'border-white/10 bg-white/[0.04] text-slate-100';
  }
}

export function ArchitectureShell({ projectId, initialArchitectureId = null }: { projectId: string; initialArchitectureId?: string | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const [clientSelectionReady, setClientSelectionReady] = useState(false);
  const [workspaces, setWorkspaces] = useState<ArchitectureWorkspaceSummaryRecord[]>([]);
  const [openedArchitectureId, setOpenedArchitectureId] = useState<string | null>(null);
  const [architecture, setArchitecture] = useState<ArchitectureRecord | null>(null);
  const [versions, setVersions] = useState<ArchitectureVersionRecord[]>([]);
  const [graph, setGraph] = useState<ArchitectureGraphRecord | null>(null);
  const [analyses, setAnalyses] = useState<ArchitectureAnalysisRecord[]>([]);
  const [requirements, setRequirements] = useState<RequirementArchitectureSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [runningAnalysis, setRunningAnalysis] = useState(false);
  const [acceptingCandidateId, setAcceptingCandidateId] = useState<string | null>(null);
  const [bulkAccepting, setBulkAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [draftMermaid, setDraftMermaid] = useState('');
  const [draftOverview, setDraftOverview] = useState('');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDiagramType, setDraftDiagramType] = useState('system');
  const [draftSyncState, setDraftSyncState] = useState<DraftSyncState>('clean');
  const [lastSyncedVersion, setLastSyncedVersion] = useState<number | null>(null);
  const [candidateDrafts, setCandidateDrafts] = useState<CandidateDraftState>({});
  const draftSyncStateRef = useRef<DraftSyncState>('clean');
  const [newWorkspaceTitle, setNewWorkspaceTitle] = useState('');
  const [newWorkspaceType, setNewWorkspaceType] = useState('system');
  const [newWorkspaceSeed, setNewWorkspaceSeed] = useState<'blank' | 'starter'>('blank');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [deletingWorkspaceId, setDeletingWorkspaceId] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('inspector');
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [graphZoom, setGraphZoom] = useState(1);
  const [editorPaneWidth, setEditorPaneWidth] = useState(42);
  const [resizingCanvasPane, setResizingCanvasPane] = useState(false);
  const [mermaidRenderError, setMermaidRenderError] = useState<string | null>(null);
  const [mermaidLintStatuses, setMermaidLintStatuses] = useState<MermaidLintStatus[]>([
    { tone: 'warning', label: 'Blank workspace', detail: 'Add Mermaid syntax to start rendering this canvas.' },
  ]);
  const workspaceLayoutRef = useRef<HTMLDivElement | null>(null);

  const currentArchitectureQuery = openedArchitectureId ? `architectureId=${encodeURIComponent(openedArchitectureId)}` : '';
  const withArchitectureQuery = (path: string) => (currentArchitectureQuery ? `${path}${path.includes('?') ? '&' : '?'}${currentArchitectureQuery}` : path);

  const syncArchitectureQuery = useCallback(
    (architectureId: string | null) => {
      const nextParams = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
      if (architectureId) nextParams.set('architectureId', architectureId);
      else nextParams.delete('architectureId');
      const nextQuery = nextParams.toString();
      setOpenedArchitectureId(architectureId);
      router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  useEffect(() => {
    draftSyncStateRef.current = draftSyncState;
  }, [draftSyncState]);

  useEffect(() => {
    const syncFromLocation = () => {
      const nextArchitectureId = new URLSearchParams(window.location.search).get('architectureId');
      setOpenedArchitectureId((current) => (current === nextArchitectureId ? current : nextArchitectureId));
      setClientSelectionReady(true);
    };

    syncFromLocation();
    window.addEventListener('popstate', syncFromLocation);
    return () => window.removeEventListener('popstate', syncFromLocation);
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!clientSelectionReady) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [workspaceResponse, requirementResponse] = await Promise.all([
        getJson<ApiSuccess<ArchitectureWorkspaceSummaryRecord[]> | ApiError>(`/api/v1/projects/${projectId}/architecture/workspaces`),
        getJson<PaginatedApiSuccess<RequirementArchitectureSnapshot> | ApiError>(`/api/v1/projects/${projectId}/requirements`),
      ]);

      if ('error' in workspaceResponse && workspaceResponse.error) throw new Error(workspaceResponse.error.message);
      if ('error' in requirementResponse && requirementResponse.error) throw new Error(requirementResponse.error.message);

      const incomingWorkspaces = workspaceResponse.data;
      setWorkspaces(incomingWorkspaces);
      setRequirements(requirementResponse.data);

      const urlArchitectureId = typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('architectureId')
        : null;
      const preferredArchitectureId = urlArchitectureId ?? openedArchitectureId;
      const activeArchitectureId =
        preferredArchitectureId && incomingWorkspaces.some((workspace) => workspace.id === preferredArchitectureId)
          ? preferredArchitectureId
          : null;

      if (!activeArchitectureId) {
        if (preferredArchitectureId) {
          syncArchitectureQuery(null);
        }
        setOpenedArchitectureId(null);
        setArchitecture(null);
        setVersions([]);
        setGraph(null);
        setAnalyses([]);
        setSelectedVersionId(null);
        setSelectedElementId(null);
        return;
      }

      if (openedArchitectureId !== activeArchitectureId) {
        setOpenedArchitectureId(activeArchitectureId);
      }

      const architectureQuery = `architectureId=${encodeURIComponent(activeArchitectureId)}`;
      const [architectureResponse, versionResponse, graphResponse, analysisResponse] = await Promise.all([
        getJson<ApiSuccess<ArchitectureRecord> | ApiError>(`/api/v1/projects/${projectId}/architecture?${architectureQuery}`),
        getJson<ApiSuccess<ArchitectureVersionRecord[]> | ApiError>(`/api/v1/projects/${projectId}/architecture/versions?${architectureQuery}`),
        getJson<ApiSuccess<ArchitectureGraphRecord> | ApiError>(`/api/v1/projects/${projectId}/architecture/graph?${architectureQuery}`),
        getJson<ApiSuccess<ArchitectureAnalysisRecord[]> | ApiError>(`/api/v1/projects/${projectId}/architecture/analyses?${architectureQuery}`),
      ]);

      if ('error' in architectureResponse && architectureResponse.error) throw new Error(architectureResponse.error.message);
      if ('error' in versionResponse && versionResponse.error) throw new Error(versionResponse.error.message);
      if ('error' in graphResponse && graphResponse.error) throw new Error(graphResponse.error.message);
      if ('error' in analysisResponse && analysisResponse.error) throw new Error(analysisResponse.error.message);

      const incomingArchitecture = architectureResponse.data;
      setArchitecture((current) => {
        const shouldHydrateDraft =
          draftSyncStateRef.current !== 'dirty' ||
          current?.id !== incomingArchitecture.id ||
          current?.version !== incomingArchitecture.version;
        if (shouldHydrateDraft) {
          setDraftTitle(incomingArchitecture.title);
          setDraftDiagramType(incomingArchitecture.diagramType);
          setDraftMermaid(incomingArchitecture.diagramMermaid);
          setDraftOverview(incomingArchitecture.decisionOverview ?? '');
          setDraftSyncState('clean');
          setLastSyncedVersion(incomingArchitecture.version);
        }
        return incomingArchitecture;
      });

      setVersions(versionResponse.data);
      setGraph(graphResponse.data);
      setAnalyses(analysisResponse.data);
      setSelectedVersionId(graphResponse.data.version.id);
      setSelectedElementId(graphResponse.data.graph.elements[0]?.id ?? null);
      setCandidateDrafts((current) => {
        const latestCandidates = analysisResponse.data[0]?.requirementCandidates ?? [];
        const next: CandidateDraftState = {};
        for (const candidate of latestCandidates) {
          next[candidate.id] = {
            selected: current[candidate.id]?.selected ?? false,
            text: current[candidate.id]?.text ?? candidate.description ?? candidate.name,
          };
        }
        return next;
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load architecture workspace');
    } finally {
      setLoading(false);
    }
  }, [clientSelectionReady, openedArchitectureId, projectId, syncArchitectureQuery]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (selectedElementId) {
      setSidebarTab('inspector');
    }
  }, [selectedElementId]);

  useEffect(() => {
    if (!resizingCanvasPane) return;

    const handleMouseMove = (event: MouseEvent) => {
      if (!workspaceLayoutRef.current) return;
      const bounds = workspaceLayoutRef.current.getBoundingClientRect();
      const nextWidth = ((event.clientX - bounds.left) / bounds.width) * 100;
      setEditorPaneWidth(Math.max(32, Math.min(68, nextWidth)));
    };

    const handleMouseUp = () => setResizingCanvasPane(false);

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizingCanvasPane]);

  const hasUnsavedChanges = useMemo(() => {
    if (!architecture) return false;
    return (
      draftTitle !== architecture.title ||
      draftDiagramType !== architecture.diagramType ||
      draftMermaid !== architecture.diagramMermaid ||
      draftOverview !== (architecture.decisionOverview ?? '')
    );
  }, [architecture, draftDiagramType, draftMermaid, draftOverview, draftTitle]);

  useEffect(() => {
    if (updating) {
      setDraftSyncState('saving');
      return;
    }
    setDraftSyncState(hasUnsavedChanges ? 'dirty' : 'clean');
  }, [hasUnsavedChanges, updating]);

  async function handleCreateWorkspace() {
    if (!newWorkspaceTitle.trim()) return;
    setCreatingWorkspace(true);
    setError(null);
    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/architecture/workspaces`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: newWorkspaceTitle.trim(),
          diagramType: newWorkspaceType,
          starterTemplate: newWorkspaceSeed,
          decisionOverview: newWorkspaceSeed === 'starter' ? `${newWorkspaceTitle.trim()} starter workspace` : `${newWorkspaceTitle.trim()} blank workspace`,
        }),
      });
      const payload = (await response.json()) as ApiError | { error: null; data?: { architecture?: { id?: string } } };
      if (!response.ok || ('error' in payload && payload.error)) throw new Error(payload.error?.message ?? 'Failed to create architecture workspace');
      const createdId = (payload as { data?: { architecture?: { id?: string } } }).data?.architecture?.id;
      if (createdId) {
            syncArchitectureQuery(createdId);
      }
      setNewWorkspaceTitle('');
      setNewWorkspaceSeed('blank');
      await loadWorkspace();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Failed to create architecture workspace');
    } finally {
      setCreatingWorkspace(false);
    }
  }

  async function handleOpenWorkspace(workspaceId: string) {
    syncArchitectureQuery(workspaceId);
    setError(null);
    setSelectedElementId(null);
    setGraphZoom(1);
  }

  async function handleSave() {
    if (!architecture) return;
    setUpdating(true);
    setError(null);
    try {
      const response = await fetch(appPath(withArchitectureQuery(`/api/v1/projects/${projectId}/architecture`)), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          title: draftTitle.trim() || architecture.title,
          diagramType: draftDiagramType,
          diagramMermaid: draftMermaid,
          decisionOverview: draftOverview.trim() || null,
          changeSummary: 'Architecture workspace saved from editor',
        }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) throw new Error(payload.error?.message ?? 'Failed to save architecture draft');
      await loadWorkspace();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Failed to save architecture draft');
    } finally {
      setUpdating(false);
    }
  }

  function handleResetToServer() {
    if (!architecture) return;
    setDraftTitle(architecture.title);
    setDraftDiagramType(architecture.diagramType);
    setDraftMermaid(architecture.diagramMermaid);
    setDraftOverview(architecture.decisionOverview ?? '');
    setDraftSyncState('clean');
    setError(null);
  }

  function handleExportMermaid() {
    if (!draftMermaid.trim()) return;
    const blob = new Blob([draftMermaid], { type: 'text/plain;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(draftTitle || architecture?.title || 'architecture-workspace').trim().replace(/\s+/g, '-').toLowerCase()}.mmd`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
  }

  async function handleDeleteWorkspace(workspaceId: string) {
    const workspace = workspaces.find((item) => item.id === workspaceId);
    if (!workspace) return;
    const confirmed = window.confirm(`Delete architecture workspace "${workspace.title}"? This removes its versions, analyses, and traceable artifacts tied to this workspace.`);
    if (!confirmed) return;

    setDeletingWorkspaceId(workspaceId);
    setError(null);
    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/architecture/workspaces/${workspaceId}`), { method: 'DELETE' });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) throw new Error(payload.error?.message ?? 'Failed to delete architecture workspace');
      if (openedArchitectureId === workspaceId) {
        syncArchitectureQuery(null);
      }
      await loadWorkspace();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to delete architecture workspace');
    } finally {
      setDeletingWorkspaceId(null);
    }
  }

  function handleExitWorkspace() {
    syncArchitectureQuery(null);
    setArchitecture(null);
    setVersions([]);
    setGraph(null);
    setAnalyses([]);
    setSelectedVersionId(null);
    setSelectedElementId(null);
  }

  async function handleRunArchitectureAnalysis() {
    if (!architecture?.currentVersionId) return;
    setRunningAnalysis(true);
    setError(null);
    try {
      const response = await fetch(appPath(withArchitectureQuery(`/api/v1/projects/${projectId}/architecture/analyses`)), { method: 'POST' });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) throw new Error(payload.error?.message ?? 'Failed to run architecture analysis');
      await loadWorkspace();
      setSidebarTab('findings');
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : 'Failed to run architecture analysis');
    } finally {
      setRunningAnalysis(false);
    }
  }

  async function handleLoadVersion(versionId: string) {
    if (!openedArchitectureId) return;
    setError(null);
    try {
      const response = await getJson<ApiSuccess<ArchitectureGraphRecord> | ApiError>(
        `/api/v1/projects/${projectId}/architecture/graph?versionId=${encodeURIComponent(versionId)}&architectureId=${encodeURIComponent(openedArchitectureId)}`,
      );
      if ('error' in response && response.error) throw new Error(response.error.message);
      setGraph(response.data);
      setSelectedVersionId(response.data.version.id);
      setSelectedElementId(response.data.graph.elements[0]?.id ?? null);
      setDraftMermaid(response.data.version.diagramMermaid);
      setDraftOverview(response.data.version.decisionOverview ?? '');
      setDraftSyncState('clean');
    } catch (versionError) {
      setError(versionError instanceof Error ? versionError.message : 'Failed to load architecture graph version');
    }
  }

  async function handleAcceptRequirementCandidate(candidateId: string, candidateText?: string | null) {
    setAcceptingCandidateId(candidateId);
    setError(null);
    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/architecture/candidates/${candidateId}/accept`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: candidateText ?? undefined, runAnalysis: true }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) throw new Error(payload.error?.message ?? 'Failed to accept candidate');
      await loadWorkspace();
    } catch (acceptError) {
      setError(acceptError instanceof Error ? acceptError.message : 'Failed to accept candidate');
    } finally {
      setAcceptingCandidateId(null);
    }
  }

  async function handleBulkAcceptCandidates() {
    const candidates = (analyses[0]?.requirementCandidates ?? [])
      .filter((candidate) => !candidate.requirementId && candidateDrafts[candidate.id]?.selected)
      .map((candidate) => ({ candidateId: candidate.id, text: candidateDrafts[candidate.id]?.text ?? candidate.description ?? candidate.name, runAnalysis: true }));

    if (candidates.length === 0) return;

    setBulkAccepting(true);
    setError(null);
    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/architecture/candidates/bulk-accept`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ candidates }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) throw new Error(payload.error?.message ?? 'Failed to bulk accept candidates');
      await loadWorkspace();
    } catch (bulkError) {
      setError(bulkError instanceof Error ? bulkError.message : 'Failed to bulk accept candidates');
    } finally {
      setBulkAccepting(false);
    }
  }

  const summary = useMemo(() => ({
    status: architecture?.status ?? 'No workspace selected',
    version: architecture?.version ?? 0,
  }), [architecture]);

  const requirementArchitectureInsights = useMemo(() => {
    const outOfScope = requirements.filter((requirement) => (requirement.latestAnalysis?.analysis ?? requirement.analysis)?.setAnalysis?.scopeAlignment === 'possibly_out_of_scope');
    const misallocated = requirements.filter((requirement) => (requirement.latestAnalysis?.analysis ?? requirement.analysis)?.setAnalysis?.allocationLevel === 'possibly_misaligned');
    const duplicateRisk = requirements.filter((requirement) => (requirement.latestAnalysis?.analysis ?? requirement.analysis)?.setAnalysis?.duplicationRisk === 'high');
    return { outOfScope, misallocated, duplicateRisk };
  }, [requirements]);

  useEffect(() => {
    let cancelled = false;

    async function validateDraftMermaid() {
      const trimmed = draftMermaid.trim();
      if (!trimmed) {
        setMermaidLintStatuses([{ tone: 'warning', label: 'Blank workspace', detail: 'Add Mermaid syntax to start rendering this canvas.' }]);
        return;
      }

      const statuses: MermaidLintStatus[] = [];
      const detectedType = await detectMermaidDiagramType(trimmed);
      if (cancelled) return;

      if (detectedType.ok) {
        statuses.push({
          tone: 'ready',
          label: 'Mermaid type detected',
          detail: `Mermaid classified this draft as \`${detectedType.diagramType}\`.`,
        });
      } else {
        statuses.push({
          tone: 'warning',
          label: 'Diagram type not detected',
          detail: detectedType.error,
        });
      }

      const validation = await validateMermaidDiagram(trimmed);
      if (cancelled) return;

      if (validation.ok) {
        statuses.push({
          tone: 'ready',
          label: 'Mermaid parse passed',
          detail: `Mermaid parsed this draft successfully as \`${validation.result.diagramType}\`.`,
        });
      } else {
        statuses.push({
          tone: 'error',
          label: 'Mermaid parse failed',
          detail: validation.error,
        });
      }

      setMermaidLintStatuses(statuses);
    }

    void validateDraftMermaid();

    return () => {
      cancelled = true;
    };
  }, [draftMermaid]);

  const lintStatuses = useMemo(() => {
    if (!mermaidRenderError) return mermaidLintStatuses;
    return [...mermaidLintStatuses, { tone: 'error' as const, label: 'Mermaid renderer failed', detail: mermaidRenderError }];
  }, [mermaidLintStatuses, mermaidRenderError]);
  const errorCount = lintStatuses.filter((status) => status.tone === 'error').length;
  const warningCount = lintStatuses.filter((status) => status.tone === 'warning').length;
  const readyCount = lintStatuses.filter((status) => status.tone === 'ready').length;
  const renderReadiness = errorCount > 0 ? 'Blocked' : warningCount > 0 ? 'Review needed' : 'Ready';
  const remoteVersionChanged = architecture ? lastSyncedVersion !== null && architecture.version !== lastSyncedVersion : false;
  const selectedElement = useMemo(() => graph?.graph.elements.find((element) => element.id === selectedElementId) ?? null, [graph, selectedElementId]);
  const selectedElementRelationships = useMemo(() => {
    if (!graph || !selectedElement) return [];
    return graph.graph.relationships.filter((relationship) => relationship.sourceElementId === selectedElement.id || relationship.targetElementId === selectedElement.id);
  }, [graph, selectedElement]);
  const latestAnalysis = analyses[0] ?? null;
  const selectableCandidateCount = useMemo(() => (latestAnalysis?.requirementCandidates ?? []).filter((candidate) => !candidate.requirementId).length, [latestAnalysis]);
  const selectedCandidateCount = useMemo(() => (latestAnalysis?.requirementCandidates ?? []).filter((candidate) => !candidate.requirementId && candidateDrafts[candidate.id]?.selected).length, [candidateDrafts, latestAnalysis]);
  const workspacesByType = useMemo(() => {
    const groups = new Map<string, ArchitectureWorkspaceSummaryRecord[]>();
    for (const workspace of workspaces) {
      const key = workspace.diagramType || 'other';
      groups.set(key, [...(groups.get(key) ?? []), workspace]);
    }

    return Array.from(groups.entries())
      .sort((a, b) => (DIAGRAM_TYPE_LABELS[a[0]] ?? a[0]).localeCompare(DIAGRAM_TYPE_LABELS[b[0]] ?? b[0]))
      .map(([diagramType, items]) => ({ diagramType, items }));
  }, [workspaces]);
  const mermaidLines = useMemo(() => draftMermaid.split('\n'), [draftMermaid]);

  return (
    <div className="space-y-4 text-slate-100">
      <section className="surface-panel overflow-hidden px-5 py-4 md:px-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <div className="surface-label">Architecture organizer</div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-slate-300">
              <span>{workspaces.length} workspace{workspaces.length === 1 ? '' : 's'}</span>
              <span className="text-slate-500">•</span>
              <span>{openedArchitectureId ? 'Active workspace open' : 'Open a workspace to design'}</span>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(180px,1fr)_160px_170px_auto]">
            <input value={newWorkspaceTitle} onChange={(event) => setNewWorkspaceTitle(event.target.value)} placeholder="New workspace title" className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500" />
            <select value={newWorkspaceType} onChange={(event) => setNewWorkspaceType(event.target.value)} className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 outline-none">
              <option value="system">System</option>
              <option value="context">Context</option>
              <option value="logical">Logical</option>
              <option value="physical">Physical</option>
              <option value="interface">Interface</option>
              <option value="sequence">Sequence</option>
              <option value="verification">Verification</option>
            </select>
            <select value={newWorkspaceSeed} onChange={(event) => setNewWorkspaceSeed(event.target.value as 'blank' | 'starter')} className="rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-2.5 text-sm text-slate-100 outline-none">
              <option value="blank">Blank canvas</option>
              <option value="starter">Starter template</option>
            </select>
            <button type="button" onClick={handleCreateWorkspace} disabled={creatingWorkspace || !newWorkspaceTitle.trim()} className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">
              {creatingWorkspace ? 'Creating…' : 'Add workspace'}
            </button>
          </div>
        </div>
      </section>

      {error ? <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</div> : null}
      {loading ? <div className="surface-panel px-6 py-6 text-sm text-slate-300">Loading architecture workspaces…</div> : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start">
        <section className="surface-panel overflow-hidden border-white/5 bg-slate-950/90">
          <div className="border-b border-white/10 px-4 py-4 md:px-5">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                  <span>{architecture?.title ?? 'No workspace selected'}</span>
                  <span className="text-slate-700">•</span>
                  <span>{DIAGRAM_TYPE_LABELS[draftDiagramType] ?? draftDiagramType}</span>
                  <span className="text-slate-700">•</span>
                  <span>{summary.status}</span>
                  <span className="text-slate-700">•</span>
                  <span>v{summary.version}</span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-300">
                  <span className={cx('rounded-full border px-3 py-1', renderReadiness === 'Ready' ? 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100' : renderReadiness === 'Blocked' ? 'border-rose-400/20 bg-rose-500/10 text-rose-100' : 'border-amber-400/20 bg-amber-500/10 text-amber-100')}>{renderReadiness}</span>
                  <span>Draft {draftSyncState}</span>
                  <span>{readyCount} ready</span>
                  <span>{warningCount} warnings</span>
                  <span>{errorCount} errors</span>
                  <span>{latestAnalysis ? `${latestAnalysis.provider ?? 'unknown'} / ${latestAnalysis.model ?? 'unknown model'}` : 'AI analysis not run yet'}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={handleExitWorkspace} disabled={!openedArchitectureId || updating} className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50">Exit</button>
                <button type="button" onClick={handleResetToServer} disabled={updating || !hasUnsavedChanges || !architecture} className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50">Revert</button>
                <button type="button" onClick={handleSave} disabled={updating || !hasUnsavedChanges || !architecture} className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">{updating ? 'Saving…' : 'Save draft'}</button>
                <button type="button" onClick={handleRunArchitectureAnalysis} disabled={runningAnalysis || updating || !architecture?.currentVersionId} className="rounded-2xl border border-cyan-300/30 bg-cyan-400/10 px-4 py-2.5 text-sm font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-60">{runningAnalysis ? 'Analyzing…' : 'Run AI analysis'}</button>
                <button type="button" onClick={handleExportMermaid} disabled={!draftMermaid.trim()} className="rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50">Export</button>
              </div>
            </div>
          </div>

          {architecture ? (
            <div ref={workspaceLayoutRef} className="flex min-h-[calc(100vh-15rem)] flex-col xl:flex-row xl:items-stretch">
              <div className="flex min-h-0 w-full flex-col xl:shrink-0" style={{ width: `clamp(22rem, ${editorPaneWidth}%, 60rem)` }}>
                {remoteVersionChanged ? <div className="border-b border-amber-400/20 bg-amber-500/10 px-5 py-3 text-sm text-amber-100">The server version changed while this workspace was open. Refresh or save carefully.</div> : null}
                <div className="grid gap-3 border-b border-white/10 px-4 py-4 md:grid-cols-[minmax(0,1fr)_180px] md:px-5">
                  <input id="architecture-title" value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} placeholder="Architecture workspace title" className="rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/20" />
                  <select id="architecture-diagram-type" value={draftDiagramType} onChange={(event) => setDraftDiagramType(event.target.value)} className="rounded-2xl border border-white/10 bg-slate-900/90 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/20">
                    <option value="system">System</option>
                    <option value="context">Context</option>
                    <option value="logical">Logical</option>
                    <option value="physical">Physical</option>
                    <option value="interface">Interface</option>
                    <option value="sequence">Sequence</option>
                    <option value="verification">Verification</option>
                  </select>
                </div>
                <div className="border-b border-white/10 px-4 py-3 md:px-5">
                  <textarea id="architecture-overview" value={draftOverview} onChange={(event) => setDraftOverview(event.target.value)} placeholder="Summarize the current architecture intent, key boundaries, and active design concerns." className="min-h-[82px] w-full resize-none rounded-2xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm leading-6 text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/20" />
                </div>
                <div className="grid min-h-0 flex-1 grid-cols-[56px_minmax(0,1fr)] bg-[#0b1020]">
                  <div className="overflow-hidden border-r border-white/10 bg-[#0a0f1d] px-2 py-4 font-mono text-xs leading-6 text-slate-500">
                    {mermaidLines.map((_, index) => <div key={`line-${index + 1}`} className="text-right tabular-nums">{index + 1}</div>)}
                  </div>
                  <textarea id="architecture-mermaid" value={draftMermaid} onChange={(event) => setDraftMermaid(event.target.value)} spellCheck={false} className="min-h-[540px] w-full resize-none bg-[#0b1020] px-4 py-4 font-mono text-sm leading-6 text-emerald-300 outline-none placeholder:text-slate-600" />
                </div>
              </div>

              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize editor and interactive canvas"
                className="hidden w-3 cursor-col-resize bg-white/[0.04] transition hover:bg-cyan-400/20 xl:block"
                onMouseDown={() => setResizingCanvasPane(true)}
              >
                <span className="mx-auto mt-[calc(50%-2rem)] block h-16 w-1 rounded-full bg-slate-500" />
              </div>

              <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-950/70">
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-4 md:px-5">
                  <div>
                    <p className="surface-label">Interactive canvas</p>
                    <h3 className="mt-2 text-lg font-semibold text-white">Rendered architecture graph</h3>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <button type="button" onClick={() => setGraphZoom((value) => Math.max(0.6, Number((value - 0.1).toFixed(2))))} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 hover:bg-white/[0.08]">−</button>
                    <span className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">{Math.round(graphZoom * 100)}%</span>
                    <button type="button" onClick={() => setGraphZoom((value) => Math.min(1.8, Number((value + 0.1).toFixed(2))))} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 hover:bg-white/[0.08]">+</button>
                    <button type="button" onClick={() => setGraphZoom(1)} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 hover:bg-white/[0.08]">Reset</button>
                  </div>
                </div>
                <div className="border-b border-white/10 px-4 py-3 md:px-5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    {versions.map((version) => (
                      <button key={version.id} type="button" onClick={() => void handleLoadVersion(version.id)} className={cx('rounded-xl px-3 py-2 transition', selectedVersionId === version.id ? 'bg-white text-slate-950' : 'border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]')}>
                        v{version.versionNumber}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-5">
                  <MermaidRenderedCanvas source={draftMermaid} zoom={graphZoom} onRenderErrorChange={setMermaidRenderError} />
                </div>
                <div className="border-t border-white/10 bg-slate-950/90">
                  <button type="button" onClick={() => setConsoleOpen((value) => !value)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-slate-200 transition hover:bg-white/[0.03] md:px-5">
                    <span>Console / Output</span>
                    <span className="text-xs text-slate-500">{consoleOpen ? 'Hide' : 'Show'} • {errorCount} errors • {warningCount} warnings</span>
                  </button>
                  {consoleOpen ? (
                    <div className="max-h-[220px] space-y-2 overflow-auto border-t border-white/10 px-4 py-3 md:px-5">
                      {lintStatuses.map((status) => (
                        <div key={`${status.label}-${status.detail}`} className={cx('rounded-2xl border px-3 py-3 text-sm', getToneClasses(status.tone))}>
                          <div className="font-semibold">{status.label}</div>
                          <div className="mt-1 leading-6 opacity-90">{status.detail}</div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : <div className="px-6 py-6 text-sm text-slate-400">Select or create an architecture workspace from the browser, then open it to design, save, and exit later.</div>}
        </section>

        <div className="space-y-4 xl:sticky xl:top-3">
          <section className="surface-panel overflow-hidden border-white/5 bg-slate-950/85">
            <div className="border-b border-white/10 px-4 py-4">
              <p className="surface-label">Workspace browser</p>
              <p className="mt-2 text-sm text-slate-400">Create, open, save, and exit architecture spaces per project.</p>
            </div>
            <div className="max-h-[420px] space-y-4 overflow-auto p-4">
              {workspaces.length === 0 ? <div className="text-sm text-slate-400">No architecture workspaces yet.</div> : null}
              {workspacesByType.map((group) => (
                <div key={group.diagramType} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                    <span>{DIAGRAM_TYPE_LABELS[group.diagramType] ?? group.diagramType}</span>
                    <span>{group.items.length}</span>
                  </div>
                  {group.items.map((workspace) => (
                    <div key={workspace.id} className={cx('rounded-2xl border px-3 py-3 transition', openedArchitectureId === workspace.id ? 'border-cyan-300/35 bg-cyan-400/10' : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]')}>
                      <button type="button" onClick={() => handleOpenWorkspace(workspace.id)} className="w-full text-left">
                        <div className="flex items-center justify-between gap-2">
                          <div className="truncate text-sm font-semibold text-white">{workspace.title}</div>
                          <div className="text-[11px] uppercase tracking-[0.18em] text-slate-500">v{workspace.version}</div>
                        </div>
                        <div className="mt-2 text-[12px] text-slate-400">{workspace.status}</div>
                        <div className="mt-2 line-clamp-2 text-xs leading-5 text-slate-400">{workspace.decisionOverview || workspace.diagramPreview || 'No summary yet.'}</div>
                      </button>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <button type="button" onClick={() => handleOpenWorkspace(workspace.id)} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]">
                          {openedArchitectureId === workspace.id ? 'Opened' : 'Open'}
                        </button>
                        <button type="button" onClick={() => void handleDeleteWorkspace(workspace.id)} disabled={deletingWorkspaceId === workspace.id || (openedArchitectureId === workspace.id && hasUnsavedChanges)} className="rounded-xl border border-rose-400/20 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-100 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50">
                          {deletingWorkspaceId === workspace.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>

          <aside className="surface-panel overflow-hidden border-white/5 bg-slate-950/85">
            <div className="border-b border-white/10 px-4 py-4">
              <div className="flex flex-wrap gap-2">
                {([
                  ['inspector', 'Inspector'],
                  ['findings', 'AI findings'],
                  ['traceability', 'Traceability'],
                  ['candidates', 'Candidates'],
                ] as const).map(([tab, label]) => (
                  <button key={tab} type="button" onClick={() => setSidebarTab(tab)} className={cx('rounded-xl px-3 py-2 text-sm font-medium transition', sidebarTab === tab ? 'bg-white text-slate-950' : 'border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]')}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="max-h-[calc(100vh-12rem)] overflow-auto px-4 py-4">
            {sidebarTab === 'inspector' ? (
              <div className="space-y-4 text-sm text-slate-300">
                {selectedElement ? (
                  <>
                    <div>
                      <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Element</div>
                      <div className="mt-2 text-lg font-semibold text-white">{selectedElement.name}</div>
                      <div className="mt-1 text-xs text-slate-400">{selectedElement.key} • {selectedElement.kind}</div>
                    </div>
                    <div className="border-t border-white/10 pt-4 leading-6 text-slate-300">{selectedElement.description || 'No description extracted for this element yet.'}</div>
                    <div className="border-t border-white/10 pt-4">
                      <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Connected relationships</div>
                      <div className="mt-3 space-y-2">
                        {selectedElementRelationships.length > 0 ? selectedElementRelationships.map((relationship) => <div key={relationship.id} className="rounded-xl bg-white/[0.04] px-3 py-3 text-xs text-slate-300">{relationship.kind}: {relationship.description || 'link'}</div>) : <div className="text-slate-400">No relationships linked to this element.</div>}
                      </div>
                    </div>
                  </>
                ) : <div className="text-sm text-slate-400">Select a node in the graph to inspect it.</div>}
              </div>
            ) : null}

            {sidebarTab === 'findings' ? (
              <div className="space-y-3 text-sm text-slate-300">
                {latestAnalysis?.findings?.length ? latestAnalysis.findings.slice(0, 6).map((finding, index) => (
                  <div key={`${finding.title}-${index}`} className="rounded-2xl bg-white/[0.04] px-3 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="font-medium text-white">{finding.title}</div>
                      <div className="text-xs uppercase tracking-[0.2em] text-slate-500">{finding.severity}</div>
                    </div>
                    <div className="mt-2 leading-6 text-slate-300">{finding.detail}</div>
                  </div>
                )) : <div className="text-slate-400">No analysis findings yet.</div>}
              </div>
            ) : null}

            {sidebarTab === 'traceability' ? (
              <div className="space-y-4 text-sm text-slate-300">
                <div className="rounded-2xl bg-white/[0.04] px-4 py-4">
                  <div className="text-xs uppercase tracking-[0.2em] text-slate-500">Requirement structure signals</div>
                  <div className="mt-3 space-y-2">
                    <div>Out of scope: {requirementArchitectureInsights.outOfScope.length}</div>
                    <div>Misallocated: {requirementArchitectureInsights.misallocated.length}</div>
                    <div>Duplication risk: {requirementArchitectureInsights.duplicateRisk.length}</div>
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.04] px-4 py-4 text-xs leading-6 text-slate-400">
                  Traceability stays contextual here instead of as a separate rail, so the workspace can stay focused on the editor and graph.
                </div>
              </div>
            ) : null}

            {sidebarTab === 'candidates' ? (
              <div className="space-y-3 text-sm text-slate-300">
                <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
                  <span>{selectedCandidateCount} selected / {selectableCandidateCount} available</span>
                  <button type="button" onClick={() => void handleBulkAcceptCandidates()} disabled={bulkAccepting || selectedCandidateCount === 0} className="rounded-xl border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-medium text-cyan-100 transition hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50">{bulkAccepting ? 'Bulk accepting…' : `Accept selected (${selectedCandidateCount})`}</button>
                </div>
                {latestAnalysis?.requirementCandidates?.length ? latestAnalysis.requirementCandidates.slice(0, 8).map((candidate) => (
                  <div key={candidate.id} className="rounded-2xl bg-white/[0.04] px-3 py-3">
                    <div className="flex items-start gap-3">
                      <input type="checkbox" checked={candidate.requirementId ? true : (candidateDrafts[candidate.id]?.selected ?? false)} onChange={(event) => setCandidateDrafts((current) => ({ ...current, [candidate.id]: { selected: event.target.checked, text: current[candidate.id]?.text ?? candidate.description ?? candidate.name } }))} disabled={Boolean(candidate.requirementId)} className="mt-1 h-4 w-4 rounded border-white/20 bg-slate-950 text-cyan-300" />
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-white">{candidate.name}</div>
                        <div className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-500">{candidate.kind}</div>
                      </div>
                    </div>
                    <textarea value={candidateDrafts[candidate.id]?.text ?? candidate.description ?? candidate.name} onChange={(event) => setCandidateDrafts((current) => ({ ...current, [candidate.id]: { selected: current[candidate.id]?.selected ?? false, text: event.target.value } }))} disabled={Boolean(candidate.requirementId)} className="mt-3 min-h-[92px] w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-3 text-sm leading-6 text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-cyan-300/50 focus:ring-2 focus:ring-cyan-300/20 disabled:opacity-60" />
                    <div className="mt-3 text-xs text-slate-500">{candidate.requirementId ? `Accepted as requirement ${candidate.requirementId.slice(0, 8)}…` : candidate.rationale || 'Ready to convert into a real requirement.'}</div>
                    <div className="mt-3 flex items-center gap-2">
                      <button type="button" onClick={() => void handleAcceptRequirementCandidate(candidate.id, candidateDrafts[candidate.id]?.text ?? candidate.description ?? candidate.name)} disabled={Boolean(candidate.requirementId) || acceptingCandidateId === candidate.id} className="rounded-xl border border-emerald-300/30 bg-emerald-400/10 px-3 py-2 text-xs font-medium text-emerald-100 transition hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-50">{candidate.requirementId ? 'Accepted' : acceptingCandidateId === candidate.id ? 'Accepting…' : 'Accept into Requirements'}</button>
                    </div>
                  </div>
                )) : <div className="text-slate-400">No architecture-derived requirement candidates yet.</div>}
              </div>
            ) : null}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
