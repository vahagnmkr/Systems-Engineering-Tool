'use client';

import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiError, PaginatedApiSuccess } from '@se-platform/shared-types';
import { appPath } from '@/lib/api/client';

type StructuredRequirementAnalysis = {
  overallScore?: number;
  confidence: 'high' | 'medium' | 'low';
  quality_metrics?: {
    clear: number;
    unambiguous: number;
    complete: number;
    verifiable: number;
    correct_structure: number;
  };
  top_issues?: Array<{
    code: string;
    severity: 'low' | 'medium' | 'high';
    quote: string;
    message: string;
    metric: 'clear' | 'unambiguous' | 'complete' | 'verifiable' | 'correct_structure';
  }>;
  rewrite_type?: 'final_rewrite' | 'template_with_placeholders';
  suggested_rewrite?: string;
  needs_user_inputs?: string[];
  scopeNote?: string;
};

type RequirementRecord = {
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
  suggestedRewrite?: string | null;
  analysis?: StructuredRequirementAnalysis | null;
  explanation: string | null;
  status: 'DRAFT' | 'REVIEWED' | 'APPROVED';
  latestJob?: {
    id: string;
    status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
    classification: 'queued' | 'running' | 'failed' | 'terminal_failure' | 'provider_error' | 'serialized_wait' | 'duplicate' | 'superseded' | 'succeeded';
    provider: string | null;
    model: string | null;
    errorMessage: string | null;
    createdAt: string;
    startedAt: string | null;
    completedAt: string | null;
    isActive: boolean;
    progress?: {
      percent: number;
      stage: 'queued' | 'waiting' | 'starting' | 'analyzing' | 'completed' | 'failed';
      label: string;
      detail: string;
    };
    usage?: {
      input: number;
      output: number;
      reasoning: number;
      cacheCreation: number;
      cacheRead: number;
      total: number;
    } | null;
    estimatedCostUsd?: number | null;
  } | null;
  latestAnalysis: {
    id: string;
    score: number;
    analysis?: StructuredRequirementAnalysis | null;
    explanation: string;
    suggestedRewrite?: string | null;
    analyzedAt: string;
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
  } | null;
};

function deriveVisibleQualityMetrics(analysis: StructuredRequirementAnalysis | null | undefined) {
  return analysis?.quality_metrics ?? null;
}

type CategoryRecord = {
  id: string;
  name: string;
  number: number;
  createdAt: string;
};

const dividerStorageKey = 'se-platform:requirements-split';

const statusOptions = ['ALL', 'DRAFT', 'REVIEWED', 'APPROVED'] as const;

function getScoreTone(score: number | null) {
  if (score === null) {
    return 'border-slate-300 bg-slate-100 text-slate-600';
  }
  if (score <= 49) {
    return 'border-rose-300 bg-rose-100 text-rose-800';
  }
  if (score <= 74) {
    return 'border-amber-300 bg-amber-100 text-amber-800';
  }
  return 'border-emerald-300 bg-emerald-100 text-emerald-800';
}

function getStatusTone(status: RequirementRecord['status']) {
  switch (status) {
    case 'APPROVED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'REVIEWED':
      return 'border-blue-200 bg-blue-50 text-blue-700';
    default:
      return 'border-slate-300 bg-slate-100 text-slate-600';
  }
}

function truncate(text: string, length = 120) {
  return text.length <= length ? text : `${text.slice(0, length - 1)}…`;
}

function formatCharacteristicLabel(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

function formatAnalysisModel(provider: string | null | undefined, model: string | null | undefined) {
  if (provider && model) {
    return `${provider}:${model}`;
  }

  if (model) {
    return model;
  }

  if (provider) {
    return provider;
  }

  return null;
}

function formatUsd(value: number | null | undefined) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'n/a';
  }

  return `$${value.toFixed(value >= 0.01 ? 4 : 6)}`;
}

function getAnalysisProgress(requirement: RequirementRecord) {
  const job = requirement.latestJob;

  if (!job?.progress) {
    return null;
  }

  const tone =
    job.progress.stage === 'completed'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : job.progress.stage === 'failed'
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : job.progress.stage === 'analyzing' || job.progress.stage === 'starting'
          ? 'border-blue-200 bg-blue-50 text-blue-700'
          : 'border-amber-200 bg-amber-50 text-amber-700';
  const barTone =
    job.progress.stage === 'completed'
      ? 'bg-emerald-500'
      : job.progress.stage === 'failed'
        ? 'bg-rose-500'
        : job.progress.stage === 'analyzing' || job.progress.stage === 'starting'
          ? 'bg-blue-500'
          : 'bg-amber-500';

  return {
    ...job.progress,
    detail:
      job.progress.stage === 'completed'
        ? formatAnalysisModel(job.provider, job.model)
          ?? formatAnalysisModel(requirement.latestAnalysis?.provider, requirement.latestAnalysis?.model)
          ?? job.progress.detail
        : job.progress.detail,
    tone,
    barTone,
  };
}

export default function RequirementsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const [requirements, setRequirements] = useState<RequirementRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<(typeof statusOptions)[number]>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showCreateRequirement, setShowCreateRequirement] = useState(false);
  const [showImportRequirements, setShowImportRequirements] = useState(false);
  const [showCreateCategory, setShowCreateCategory] = useState(false);
  const [newRequirementText, setNewRequirementText] = useState('');
  const [newRequirementCategoryId, setNewRequirementCategoryId] = useState<string>('');
  const [importRequirementsText, setImportRequirementsText] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [savingRequirement, setSavingRequirement] = useState(false);
  const [savingImport, setSavingImport] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [requirementSubmitMode, setRequirementSubmitMode] = useState<'save' | 'analyze'>('analyze');
  const [importSubmitMode, setImportSubmitMode] = useState<'save' | 'analyze'>('analyze');
  const [deleting, setDeleting] = useState(false);
  const [jobsStreamHealthy, setJobsStreamHealthy] = useState(true);
  const [warmingAnalyzer, setWarmingAnalyzer] = useState(false);
  const [analyzingRequirementId, setAnalyzingRequirementId] = useState<string | null>(null);
  const [rewriteActionKey, setRewriteActionKey] = useState<string | null>(null);
  const [leftPaneWidth, setLeftPaneWidth] = useState(58);
  const [resizing, setResizing] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadRequirements = useCallback(async () => {
    const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements`), { cache: 'no-store' });
    const payload = (await response.json()) as PaginatedApiSuccess<RequirementRecord> | ApiError;
    if (!response.ok || ('error' in payload && payload.error)) {
      throw new Error(payload.error?.message ?? 'Failed to load requirements');
    }
    return payload.data;
  }, [projectId]);

  const loadCategories = useCallback(async () => {
    const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements/categories`), { cache: 'no-store' });
    const payload = (await response.json()) as { data?: { categories?: CategoryRecord[] }; error?: { message?: string } | null };
    if (!response.ok || payload.error) {
      throw new Error(payload.error?.message ?? 'Failed to load categories');
    }
    return payload.data?.categories ?? [];
  }, [projectId]);

  const refreshAll = useCallback(async (options?: { background?: boolean }) => {
    if (!options?.background) {
      setLoading(true);
      setError(null);
    }

    try {
      const [requirementsResult, categoriesResult] = await Promise.all([loadRequirements(), loadCategories()]);
      setRequirements(requirementsResult);
      setCategories(categoriesResult);
      setNewRequirementCategoryId((current) => current ?? categoriesResult[0]?.id ?? null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load requirements');
    } finally {
      if (!options?.background) {
        setLoading(false);
      }
    }
  }, [loadCategories, loadRequirements]);

  useEffect(() => {
    const storedWidth = window.localStorage.getItem(dividerStorageKey);
    if (storedWidth) {
      const parsed = Number(storedWidth);
      if (Number.isFinite(parsed)) {
        setLeftPaneWidth(Math.min(60, Math.max(24, parsed)));
      }
    }
    void refreshAll();
  }, [projectId, refreshAll]);

  useEffect(() => {
    let cancelled = false;

    async function warmAnalyzer() {
      setWarmingAnalyzer(true);
      try {
        const response = await fetch(appPath('/api/v1/requirement-analyzer/warm'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
        });
        const payload = (await response.json()) as { error?: { message?: string } | null };
        if (!response.ok || payload.error) {
          throw new Error(payload.error?.message ?? 'Failed to warm analyzer');
        }
      } catch (warmError) {
        if (!cancelled) {
          setError(warmError instanceof Error ? warmError.message : 'Failed to warm analyzer');
        }
      } finally {
        if (!cancelled) {
          setWarmingAnalyzer(false);
        }
      }
    }

    void warmAnalyzer();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    const eventSource = new EventSource(appPath(`/api/v1/projects/${projectId}/jobs/stream`));

    const handleStreamUpdate = () => {
      setJobsStreamHealthy(true);
      void refreshAll({ background: true });
    };

    eventSource.addEventListener('snapshot', handleStreamUpdate);
    eventSource.addEventListener('job.started', handleStreamUpdate);
    eventSource.addEventListener('job.model_selected', handleStreamUpdate);
    eventSource.addEventListener('job.progress', handleStreamUpdate);
    eventSource.addEventListener('job.warning', handleStreamUpdate);
    eventSource.addEventListener('job.failed', handleStreamUpdate);
    eventSource.addEventListener('job.completed', handleStreamUpdate);
    eventSource.onerror = () => {
      setJobsStreamHealthy(false);
    };

    return () => {
      eventSource.close();
    };
  }, [projectId, refreshAll]);

  useEffect(() => {
    const hasActiveAnalysis = requirements.some((requirement) => requirement.latestJob?.isActive) || analyzingRequirementId !== null;
    if (!hasActiveAnalysis) {
      return;
    }

    const timer = window.setInterval(() => {
      void refreshAll({ background: true });
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [analyzingRequirementId, refreshAll, requirements]);

  useEffect(() => {
    if (requirements.length === 0) {
      setSelectedId(null);
      return;
    }

    if (!selectedId || !requirements.some((requirement) => requirement.id === selectedId)) {
      setSelectedId(null);
    }
  }, [requirements, selectedId]);

  useEffect(() => {
    if (!resizing) {
      return;
    }

    function onMouseMove(event: MouseEvent) {
      if (!containerRef.current) {
        return;
      }

      const bounds = containerRef.current.getBoundingClientRect();
      const nextWidth = ((event.clientX - bounds.left) / bounds.width) * 100;
      const clamped = Math.min(60, Math.max(24, Number(nextWidth.toFixed(2))));
      setLeftPaneWidth(clamped);
      window.localStorage.setItem(dividerStorageKey, String(clamped));
    }

    function onMouseUp() {
      setResizing(false);
    }

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [resizing]);

  const filteredRequirements = useMemo(() => {
    return requirements.filter((requirement) => {
      const matchesSearch =
        search.trim().length === 0 ||
        requirement.text.toLowerCase().includes(search.toLowerCase()) ||
        (requirement.displayId ?? '').toLowerCase().includes(search.toLowerCase()) ||
        (requirement.category?.name ?? '').toLowerCase().includes(search.toLowerCase());

      const matchesStatus = statusFilter === 'ALL' || requirement.status === statusFilter;
      const matchesCategory = categoryFilter === 'ALL' || requirement.category?.id === categoryFilter;
      return matchesSearch && matchesStatus && matchesCategory;
    });
  }, [categoryFilter, requirements, search, statusFilter]);

  const selectedRequirement = filteredRequirements.find((requirement) => requirement.id === selectedId)
    ?? requirements.find((requirement) => requirement.id === selectedId)
    ?? null;

  const allVisibleSelected =
    filteredRequirements.length > 0 && filteredRequirements.every((requirement) => selectedIds.includes(requirement.id));

  async function handleCreateRequirement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingRequirement(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: newRequirementText,
          categoryId: newRequirementCategoryId || undefined,
          runAnalysis: requirementSubmitMode === 'analyze',
        }),
      });
      const payload = (await response.json()) as {
        data?: { requirement?: RequirementRecord };
        error?: { message?: string } | null;
      };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to create requirement');
      }

      setShowCreateRequirement(false);
      setNewRequirementText('');
      await refreshAll();
      if (payload.data?.requirement?.id) {
        setSelectedId(payload.data.requirement.id);
      }
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Failed to create requirement');
    } finally {
      setSavingRequirement(false);
    }
  }

  function parseImportedRequirements(input: string) {
    const trimmed = input.trim();
    if (!trimmed) {
      return [] as Array<string | { text: string }>;
    }

    if (trimmed.startsWith('[')) {
      const parsed = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        throw new Error('JSON import must be an array of strings or { text } objects');
      }

      return parsed as Array<string | { text: string }>;
    }

    return trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  async function handleImportRequirements(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingImport(true);
    setError(null);

    try {
      const requirements = parseImportedRequirements(importRequirementsText);
      if (requirements.length === 0) {
        throw new Error('Add at least one requirement to import');
      }

      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements/import`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          requirements,
          runAnalysis: importSubmitMode === 'analyze',
        }),
      });
      const payload = (await response.json()) as {
        error?: { message?: string } | null;
      };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to import requirements');
      }

      setShowImportRequirements(false);
      setImportRequirementsText('');
      await refreshAll();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Failed to import requirements');
    } finally {
      setSavingImport(false);
    }
  }

  async function handleImportFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const contents = await file.text();
      setImportRequirementsText(contents);
    } catch {
      setError('Failed to read import file');
    } finally {
      event.target.value = '';
    }
  }

  async function handleRunAnalysis(requirementId: string) {
    setError(null);
    setAnalyzingRequirementId(requirementId);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements/${requirementId}/analyze`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as { error?: { message?: string } | null };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to run AI analysis');
      }

      await refreshAll();
      setSelectedId(requirementId);
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : 'Failed to run AI analysis');
    } finally {
      setAnalyzingRequirementId((current) => (current === requirementId ? null : current));
    }
  }

  async function handleCreateCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingCategory(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements/categories`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: newCategoryName }),
      });
      const payload = (await response.json()) as { data?: CategoryRecord; error?: { message?: string } | null };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to create category');
      }

      setShowCreateCategory(false);
      setNewCategoryName('');
      await refreshAll();
      if (payload.data?.id) {
        setNewRequirementCategoryId(payload.data.id);
      }
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Failed to create category');
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleAcceptFinalRewrite(requirementId: string) {
    setError(null);
    setRewriteActionKey(`accept-final:${requirementId}`);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements/${requirementId}/accept`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      const payload = (await response.json()) as {
        data?: { id?: string };
        error?: { message?: string } | null;
      };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to accept final rewrite');
      }

      await refreshAll();
      setSelectedId(payload.data?.id ?? requirementId);
    } catch (rewriteError) {
      setError(rewriteError instanceof Error ? rewriteError.message : 'Failed to accept final rewrite');
    } finally {
      setRewriteActionKey((current) => (current === `accept-final:${requirementId}` ? null : current));
    }
  }

  async function handleUseTemplateAsDraft(requirementId: string, rewrite: string) {
    const confirmed = window.confirm('This rewrite still contains placeholders or missing fields. Replace the current requirement text with this draft template anyway?');
    if (!confirmed) {
      return;
    }

    setError(null);
    setRewriteActionKey(`use-template:${requirementId}`);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements`), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: requirementId,
          text: rewrite,
          status: 'DRAFT',
          lifecycleState: 'DRAFT',
          changeReason: 'Applied AI template rewrite draft',
        }),
      });
      const payload = (await response.json()) as {
        data?: { id?: string };
        error?: { message?: string } | null;
      };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to apply template draft');
      }

      await refreshAll();
      setSelectedId(payload.data?.id ?? requirementId);
    } catch (rewriteError) {
      setError(rewriteError instanceof Error ? rewriteError.message : 'Failed to apply template draft');
    } finally {
      setRewriteActionKey((current) => (current === `use-template:${requirementId}` ? null : current));
    }
  }

  async function handleCategoryChange(requirementId: string, categoryId: string) {
    setError(null);
    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements`), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: requirementId, categoryId }),
      });
      const payload = (await response.json()) as { error?: { message?: string } | null };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to recategorize requirement');
      }
      await refreshAll();
      setSelectedId(requirementId);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Failed to recategorize requirement');
    }
  }

  async function handleDelete(deleteAll: boolean) {
    const hasSelection = selectedIds.length > 0;
    if (!deleteAll && !hasSelection) {
      return;
    }

    const confirmed = window.confirm(
      deleteAll
        ? 'Delete all requirements in this project?'
        : `Delete ${selectedIds.length} selected requirement${selectedIds.length === 1 ? '' : 's'}?`,
    );

    if (!confirmed) {
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements/bulk`), {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(deleteAll ? { deleteAll: true } : { requirementIds: selectedIds }),
      });
      const payload = (await response.json()) as { error?: { message?: string } | null };
      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? 'Failed to delete requirements');
      }
      setSelectedIds([]);
      setSelectedId(null);
      await refreshAll();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to delete requirements');
    } finally {
      setDeleting(false);
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  }

  function toggleSelectVisible() {
    if (allVisibleSelected) {
      setSelectedIds((current) => current.filter((id) => !filteredRequirements.some((requirement) => requirement.id === id)));
      return;
    }

    setSelectedIds((current) => {
      const next = new Set(current);
      filteredRequirements.forEach((requirement) => next.add(requirement.id));
      return [...next];
    });
  }

  const selectedAnalysis = selectedRequirement?.latestAnalysis?.analysis ?? selectedRequirement?.analysis ?? null;
  const qualityBreakdown = Object.entries(deriveVisibleQualityMetrics(selectedAnalysis) ?? {});
  const hasVisibleQualityMetrics = qualityBreakdown.length > 0;
  const compactTopIssues = selectedAnalysis?.top_issues ?? [];
  const compactNeedsInputs = selectedAnalysis?.needs_user_inputs ?? [];
  const selectedRequirementProgress = selectedRequirement ? getAnalysisProgress(selectedRequirement) : null;
  const rewriteType = selectedAnalysis?.rewrite_type === 'final_rewrite' ? 'final_rewrite' : selectedAnalysis?.rewrite_type === 'template_with_placeholders' ? 'template_with_placeholders' : null;
  const rewriteSuggestion = typeof selectedAnalysis?.suggested_rewrite === 'string' && selectedAnalysis.suggested_rewrite.trim().length > 0
    ? selectedAnalysis.suggested_rewrite.trim()
    : selectedRequirement?.latestAnalysis?.suggestedRewrite && selectedRequirement.latestAnalysis.suggestedRewrite.trim().length > 0
      ? selectedRequirement.latestAnalysis.suggestedRewrite.trim().split('\n')[0]?.trim() ?? ''
      : selectedRequirement?.suggestedRewrite && selectedRequirement.suggestedRewrite.trim().length > 0
        ? selectedRequirement.suggestedRewrite.trim().split('\n')[0]?.trim() ?? ''
        : '';
  const showReviewWorkspace = Boolean(selectedRequirement);
  const selectedRequirementBusy = Boolean(
    selectedRequirement && (warmingAnalyzer || analyzingRequirementId === selectedRequirement.id || selectedRequirement.latestJob?.isActive),
  );
  const rewriteActionBusy = rewriteActionKey !== null;

  return (
    <div className="space-y-4">
      <section className="surface-panel p-3 md:p-4">
        <div className="flex flex-col gap-6">
          <div className="border-b border-slate-200 pb-5">
            <div className="grid gap-3 xl:grid-cols-[minmax(260px,1.15fr)_170px_170px_auto] xl:items-center">
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by requirement text, number, or category"
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-[15px] text-slate-900 outline-none transition focus:border-slate-400"
              />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as (typeof statusOptions)[number])}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-[15px] text-slate-900 outline-none transition focus:border-slate-400"
              >
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {status === 'ALL' ? 'All statuses' : status}
                  </option>
                ))}
              </select>
              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-[15px] text-slate-900 outline-none transition focus:border-slate-400"
              >
                <option value="ALL">All categories</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.number}. {category.name}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap justify-end gap-3">
                <button
                  type="button"
                  onClick={toggleSelectVisible}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  {allVisibleSelected ? 'Clear visible' : 'Select visible'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(false)}
                  disabled={selectedIds.length === 0 || deleting}
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[15px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Delete selected
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(true)}
                  disabled={requirements.length === 0 || deleting}
                  className="rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-[15px] font-semibold text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Delete all
                </button>
              </div>
            </div>
          </div>

          <div className="pt-1">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setShowImportRequirements(true)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Upload requirements
              </button>
              <button
                type="button"
                onClick={() => setShowCreateCategory(true)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Create category
              </button>
              <button
                type="button"
                onClick={() => setShowCreateRequirement(true)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-[15px] font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Add requirement
              </button>
            </div>
          </div>
        </div>
      </section>

      {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}

      <div ref={containerRef} className="requirements-split-shell surface-panel overflow-hidden">
        <section className="requirements-list-pane" style={{ width: showReviewWorkspace ? `${leftPaneWidth}%` : '100%' }}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Requirement list</p>
              <p className="mt-1 text-[15px] text-slate-500">{filteredRequirements.length} visible</p>
            </div>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-sm font-semibold text-slate-600">
              {selectedIds.length} selected
            </span>
          </div>

          {loading ? (
            <div className="p-5 text-sm text-slate-500">Loading requirements…</div>
          ) : filteredRequirements.length === 0 ? (
            <div className="p-8 text-sm text-slate-500">No requirements match the current filters.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredRequirements.map((requirement) => {
                const isSelected = selectedId === requirement.id;
                const score = requirement.score ?? requirement.latestAnalysis?.score ?? null;
                const analysisProgress = getAnalysisProgress(requirement);
                return (
                  <button
                    type="button"
                    key={requirement.id}
                    onClick={() => setSelectedId(requirement.id)}
                    className={`w-full px-6 py-4 text-left transition ${
                      isSelected ? 'bg-slate-100 ring-1 ring-inset ring-slate-300' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_280px] sm:items-start">
                      <div className="flex min-w-0 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(requirement.id)}
                          onChange={() => toggleSelect(requirement.id)}
                          onClick={(event) => event.stopPropagation()}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="text-base font-semibold text-slate-900">
                              {requirement.displayId ?? 'Unnumbered'}
                            </span>
                            {requirement.category ? (
                              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-sm font-medium text-slate-600">
                                {requirement.category.number}. {requirement.category.name}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-2 max-w-[48rem] text-[15px] leading-6 text-slate-700">{truncate(requirement.text, 140)}</p>
                        </div>
                      </div>
                      <div className="flex min-h-[92px] shrink-0 items-start justify-end gap-4 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3">
                        <div className="min-w-0 max-w-[170px] space-y-2 text-right text-xs">
                          {analysisProgress ? (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`rounded-full border px-2.5 py-1 font-semibold uppercase tracking-[0.12em] ${analysisProgress.tone}`}>
                                  {analysisProgress.label}
                                </span>
                                <span className="font-semibold text-slate-500">{analysisProgress.percent}%</span>
                              </div>
                              <div className="h-1.5 w-full max-w-[170px] overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full transition-all ${analysisProgress.barTone}`}
                                  style={{ width: `${analysisProgress.percent}%` }}
                                />
                              </div>
                              <div className="truncate text-slate-500">{analysisProgress.detail}</div>
                            </>
                          ) : requirement.latestAnalysis ? (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold uppercase tracking-[0.12em] text-emerald-700">
                                  Analysis complete
                                </span>
                                <span className="font-semibold text-slate-500">100%</span>
                              </div>
                              <div className="truncate text-slate-500">{formatAnalysisModel(requirement.latestAnalysis.provider, requirement.latestAnalysis.model) ?? 'Model unavailable'}</div>
                            </>
                          ) : (
                            <div className="text-slate-400">Not analyzed</div>
                          )}
                        </div>
                        <span className={`min-w-[4.5rem] rounded-2xl border px-3 py-2 text-center text-[24px] font-bold leading-7 tabular-nums shadow-sm ${getScoreTone(score)}`}>
                          {score ?? '—'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {selectedRequirement ? (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize requirements review panels"
              className="requirements-splitter"
              onMouseDown={() => setResizing(true)}
            >
              <span className="requirements-splitter-handle" />
            </div>

            <section className="requirements-review-pane">
              <div className="min-h-[640px] p-5 md:p-6">
              <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 xl:flex-row xl:items-start xl:justify-between">
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="inline-flex w-fit items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    ← Back to requirement list
                  </button>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Requirement {selectedRequirement.displayId ?? 'Unnumbered'}
                    </span>
                    <span className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold tracking-[0.04em] ${getStatusTone(selectedRequirement.status)}`}>
                      {selectedRequirement.status}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-600">
                      {formatAnalysisModel(selectedRequirement.latestJob?.provider, selectedRequirement.latestJob?.model) ?? formatAnalysisModel(selectedRequirement.latestAnalysis?.provider, selectedRequirement.latestAnalysis?.model) ?? 'Model unavailable'}
                    </span>
                  </div>
                  <h2 className="max-w-4xl text-[24px] font-semibold leading-[1.3] text-slate-950 md:text-[28px]">
                    {selectedRequirement.text}
                  </h2>
                </div>
                <div className="flex flex-col gap-3 xl:min-w-[200px]">
                  <div className={`rounded-3xl border px-4 py-3 shadow-sm ${getScoreTone(selectedRequirement.score ?? selectedRequirement.latestAnalysis?.score ?? null)}`}>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] opacity-70">Quality score</p>
                    <p className="mt-1 text-[36px] font-bold leading-none tabular-nums">
                      {selectedRequirement.score ?? selectedRequirement.latestAnalysis?.score ?? '—'}
                    </p>
                  </div>
                  <label className="grid gap-2 text-sm text-slate-600">
                    <span className="font-semibold text-[15px] text-slate-700">Category</span>
                    <select
                      value={selectedRequirement.category?.id ?? ''}
                      onChange={(event) => void handleCategoryChange(selectedRequirement.id, event.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-[15px] text-slate-900 outline-none transition focus:border-slate-400"
                    >
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.number}. {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div className="mt-4 space-y-4">
                <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Analysis status</p>
                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <span className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold tracking-[0.04em] ${selectedRequirementProgress?.tone ?? 'border-slate-200 bg-slate-50 text-slate-600'}`}>
                          {selectedRequirementProgress?.label ?? (selectedRequirement.latestAnalysis ? 'Analysis complete' : 'Not analyzed yet')}
                        </span>
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] font-semibold tracking-[0.04em] text-slate-600">
                          Model {selectedRequirementProgress ? (formatAnalysisModel(selectedRequirement.latestJob?.provider, selectedRequirement.latestJob?.model) ?? 'pending') : (formatAnalysisModel(selectedRequirement.latestAnalysis?.provider, selectedRequirement.latestAnalysis?.model) ?? 'not available')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRunAnalysis(selectedRequirement.id)}
                      disabled={selectedRequirementBusy}
                      className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {analyzingRequirementId === selectedRequirement.id || selectedRequirement.latestJob?.isActive
                        ? 'Analyzing…'
                        : warmingAnalyzer
                          ? 'Warming analyzer…'
                          : 'Analyze requirement'}
                    </button>
                  </div>

                  {selectedRequirementProgress ? (
                    <div className="mt-4 space-y-2">
                      <div className="flex items-center justify-between gap-3 text-sm font-medium text-slate-600">
                        <span>{selectedRequirementProgress.detail}</span>
                        <span>Estimated {selectedRequirementProgress.percent}%</span>
                      </div>
                      <div className="h-3 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${selectedRequirementProgress.barTone}`}
                          style={{ width: `${selectedRequirementProgress.percent}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="mt-5 text-sm text-slate-500">Run analysis to generate the requirement review, score breakdown, rewrite guidance, and use uploaded project knowledge when available.</p>
                  )}

                  {selectedRequirement.latestJob?.errorMessage ? (
                    <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-4 text-sm text-rose-700">
                      <p className="font-semibold">Error details</p>
                      <p className="mt-2 whitespace-pre-wrap break-words">{selectedRequirement.latestJob.errorMessage}</p>
                    </div>
                  ) : null}

                  {selectedRequirement.latestAnalysis?.usage || selectedRequirement.latestAnalysis?.estimatedCostUsd || selectedRequirement.latestJob?.usage || selectedRequirement.latestJob?.estimatedCostUsd ? (
                    <div className="mt-4 grid gap-3 md:grid-cols-3">
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                        <p className="font-semibold text-slate-900">Estimated cost</p>
                        <p className="mt-2">{formatUsd(selectedRequirement.latestAnalysis?.estimatedCostUsd ?? selectedRequirement.latestJob?.estimatedCostUsd)}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                        <p className="font-semibold text-slate-900">Input tokens</p>
                        <p className="mt-2 tabular-nums">{selectedRequirement.latestAnalysis?.usage?.input ?? selectedRequirement.latestJob?.usage?.input ?? 'n/a'}</p>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-700">
                        <p className="font-semibold text-slate-900">Output tokens</p>
                        <p className="mt-2 tabular-nums">{selectedRequirement.latestAnalysis?.usage?.output ?? selectedRequirement.latestJob?.usage?.output ?? 'n/a'}</p>
                      </div>
                    </div>
                  ) : null}
                </section>

                {compactTopIssues.length > 0 ? (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Top issues</p>
                    <div className="mt-5 grid gap-3">
                      {compactTopIssues.map((issue, index) => (
                        <article key={`${issue.code}-${index}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">
                              {formatCharacteristicLabel(issue.metric)}
                            </span>
                            <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.12em] ${issue.severity === 'high' ? 'border-rose-200 bg-rose-50 text-rose-700' : issue.severity === 'medium' ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-slate-200 bg-slate-100 text-slate-700'}`}>
                              {issue.severity}
                            </span>
                          </div>
                          <p className="mt-3 text-[15px] font-medium leading-7 text-slate-900">{issue.message}</p>
                          {issue.quote ? <p className="mt-2 text-sm text-slate-500">Quote: “{issue.quote}”</p> : null}
                        </article>
                      ))}
                    </div>
                  </section>
                ) : null}

                {rewriteSuggestion ? (
                  <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Rewrite suggestion</p>
                      {rewriteType ? (
                        <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${rewriteType === 'final_rewrite' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
                          {rewriteType === 'final_rewrite' ? 'Final rewrite' : 'Template with placeholders'}
                        </span>
                      ) : null}
                    </div>

                    {rewriteType === 'template_with_placeholders' ? (
                      <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-800">
                        Missing fields still remain. This rewrite is a template, not a fully complete accepted requirement yet.
                      </div>
                    ) : null}

                    <div className="mt-5 grid gap-3">
                      <article className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                        <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[15px] leading-7 text-slate-800">{rewriteSuggestion}</pre>

                        <div className="mt-4 flex flex-wrap gap-3">
                          {rewriteType === 'final_rewrite' && selectedRequirement ? (
                            <button
                              type="button"
                              onClick={() => void handleAcceptFinalRewrite(selectedRequirement.id)}
                              disabled={rewriteActionBusy}
                              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {rewriteActionKey === `accept-final:${selectedRequirement.id}` ? 'Applying…' : 'Accept and replace requirement'}
                            </button>
                          ) : null}

                          {rewriteType === 'template_with_placeholders' && selectedRequirement ? (
                            <button
                              type="button"
                              onClick={() => void handleUseTemplateAsDraft(selectedRequirement.id, rewriteSuggestion)}
                              disabled={rewriteActionBusy}
                              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {rewriteActionKey === `use-template:${selectedRequirement.id}` ? 'Applying draft…' : 'Use template as draft'}
                            </button>
                          ) : null}
                        </div>
                      </article>
                    </div>
                  </section>
                ) : null}

                {compactNeedsInputs.length > 0 ? (
                  <section className="max-w-[48rem] rounded-2xl border border-slate-200 bg-slate-50 p-5 shadow-sm">
                    <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Needs user inputs</p>
                    <ul className="mt-4 space-y-3 text-[15px] leading-7 text-slate-700">
                      {compactNeedsInputs.map((item, index) => (
                        <li key={`${item}-${index}`} className="flex gap-3">
                          <span className="mt-1 text-slate-400">•</span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : selectedAnalysis?.scopeNote ? (
                  <section className="max-w-[34rem] rounded-2xl border border-slate-200 bg-slate-50 p-5 shadow-sm">
                    <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Scope</p>
                    <p className="mt-4 max-w-[52ch] text-[15px] leading-8 text-slate-700 md:text-base">
                      {selectedAnalysis.scopeNote}
                    </p>
                  </section>
                ) : null}
              </div>

              <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-semibold uppercase tracking-[0.18em] text-slate-500">Quality breakdown</p>
                    <p className="mt-2 text-[15px] text-slate-500">{hasVisibleQualityMetrics ? 'The analyzer exposes exactly five visible metrics and no hidden score layers.' : 'Quality scoring will appear after analysis completes.'}</p>
                  </div>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-sm font-semibold text-slate-600">
                    {qualityBreakdown.length} metrics
                  </span>
                </div>

                {qualityBreakdown.length === 0 ? (
                  <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm text-slate-500">
                    Quality breakdown will appear here once analysis is available.
                  </div>
                ) : (
                  <div className="mt-6 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                    {qualityBreakdown.map(([characteristic, detail]) => {
                      const score = detail;
                      const confidence = selectedAnalysis?.confidence;
                      const rationale = compactTopIssues.filter((issue) => issue.metric === characteristic).map((issue) => issue.message).join(' ');

                      return (
                        <article key={characteristic} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                          <div className="flex items-center justify-between gap-3">
                            <h3 className="text-[15px] font-semibold text-slate-900 md:text-base">
                              {formatCharacteristicLabel(characteristic)}
                            </h3>
                            <span className={`rounded-xl border px-3 py-1 text-base font-bold tabular-nums ${getScoreTone(score)}`}>
                              {score}
                            </span>
                          </div>
                          {confidence ? (
                            <p className="mt-3 text-[13px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                              Confidence {confidence}
                            </p>
                          ) : null}
                          <p className="mt-3 text-[15px] leading-7 text-slate-700 md:text-base">
                            {rationale || 'This metric contributes directly to the overall score.'}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
              </div>
            </section>
          </>
        ) : null}
      </div>

      {showCreateRequirement ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <form onSubmit={handleCreateRequirement} className="w-full max-w-2xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">New requirement</p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-900">Add requirement</h2>
              </div>
              <button type="button" onClick={() => setShowCreateRequirement(false)} className="text-sm font-semibold text-slate-500">
                Close
              </button>
            </div>
            <div className="mt-6 grid gap-4">
              <label className="grid gap-2 text-sm text-slate-700">
                <span className="font-semibold">Category</span>
                <select
                  value={newRequirementCategoryId}
                  onChange={(event) => setNewRequirementCategoryId(event.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400"
                >
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.number}. {category.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-2 text-sm text-slate-700">
                <span className="font-semibold">Requirement text</span>
                <textarea
                  value={newRequirementText}
                  onChange={(event) => setNewRequirementText(event.target.value)}
                  required
                  className="min-h-40 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400"
                  placeholder="The system shall ..."
                />
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setShowCreateRequirement(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
                Cancel
              </button>
              <button
                type="submit"
                onClick={() => setRequirementSubmitMode('save')}
                disabled={savingRequirement}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                {savingRequirement && requirementSubmitMode === 'save' ? 'Saving…' : 'Create only'}
              </button>
              <button
                type="submit"
                onClick={() => setRequirementSubmitMode('analyze')}
                disabled={savingRequirement}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {savingRequirement && requirementSubmitMode === 'analyze' ? 'Saving…' : 'Create + analyze'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {showImportRequirements ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <form onSubmit={handleImportRequirements} className="w-full max-w-3xl rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Import requirements</p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-900">Upload requirements</h2>
                <p className="mt-2 text-sm text-slate-500">
                  Paste one requirement per line, or paste a JSON array of strings or objects with a text field.
                </p>
              </div>
              <button type="button" onClick={() => setShowImportRequirements(false)} className="text-sm font-semibold text-slate-500">
                Close
              </button>
            </div>

            <div className="mt-6 grid gap-4">
              <label className="grid gap-2 text-sm text-slate-700">
                <span className="font-semibold">Text or JSON</span>
                <textarea
                  value={importRequirementsText}
                  onChange={(event) => setImportRequirementsText(event.target.value)}
                  required
                  className="min-h-56 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400"
                  placeholder={'The system shall ...\nThe software shall ...\n\nOr paste JSON: ["The system shall ..."]'}
                />
              </label>

              <label className="inline-flex w-fit cursor-pointer items-center gap-3 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
                <span>Load from file</span>
                <input type="file" accept=".txt,.json,.csv" onChange={handleImportFile} className="hidden" />
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setShowImportRequirements(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
                Cancel
              </button>
              <button
                type="submit"
                onClick={() => setImportSubmitMode('save')}
                disabled={savingImport}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                {savingImport && importSubmitMode === 'save' ? 'Importing…' : 'Import only'}
              </button>
              <button
                type="submit"
                onClick={() => setImportSubmitMode('analyze')}
                disabled={savingImport}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {savingImport && importSubmitMode === 'analyze' ? 'Importing…' : 'Import + analyze'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {showCreateCategory ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <form onSubmit={handleCreateCategory} className="w-full max-w-lg rounded-[2rem] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Category</p>
                <h2 className="mt-2 text-2xl font-semibold text-slate-900">Create requirement category</h2>
              </div>
              <button type="button" onClick={() => setShowCreateCategory(false)} className="text-sm font-semibold text-slate-500">
                Close
              </button>
            </div>
            <label className="mt-6 grid gap-2 text-sm text-slate-700">
              <span className="font-semibold">Category name</span>
              <input
                value={newCategoryName}
                onChange={(event) => setNewCategoryName(event.target.value)}
                required
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-slate-400"
                placeholder="Detection"
              />
            </label>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setShowCreateCategory(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
                Cancel
              </button>
              <button type="submit" disabled={savingCategory} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {savingCategory ? 'Creating…' : 'Create category'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
