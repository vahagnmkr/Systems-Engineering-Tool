'use client';

import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { ApiError, ApiSuccess } from '@se-platform/shared-types';
import { appPath, getJson } from '@/lib/api/client';
import type { KnowledgeDocumentRecord, KnowledgeSourceSetRecord, KnowledgeWorkspaceRecord } from '@/lib/api/modules';

type SaveStatus = {
  tone: 'success' | 'error';
  message: string;
} | null;

function formatRelativeDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown date';
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function buildKnowledgeSignals(selectedDocuments: KnowledgeDocumentRecord[]) {
  if (selectedDocuments.length === 0) {
    return [] as Array<{ title: string; detail: string }>;
  }

  const indexedCount = selectedDocuments.filter((document) => document.indexed).length;
  const pendingExtractionCount = selectedDocuments.length - indexedCount;

  return [
    {
      title: 'Analysis grounding',
      detail:
        indexedCount > 0
          ? `${indexedCount} selected document${indexedCount === 1 ? '' : 's'} already provide extracted text that can be used during requirement analysis.`
          : 'No selected document currently has extracted text, so requirement analysis will have less document grounding until extraction is available.',
    },
    {
      title: 'Scope and terminology',
      detail:
        selectedDocuments.length > 1
          ? `The selected documents help keep requirement analysis aligned with the project’s terminology, assumptions, and boundaries across ${selectedDocuments.length} references.`
          : 'The selected document helps keep requirement analysis aligned with the project’s terminology, assumptions, and boundaries.',
    },
    {
      title: 'Coverage honesty',
      detail:
        pendingExtractionCount > 0
          ? `${pendingExtractionCount} selected document${pendingExtractionCount === 1 ? '' : 's'} are stored but do not yet contribute extracted text.`
          : 'All selected documents currently contribute extracted text.',
    },
  ];
}

function buildSourceSetPayload(input: {
  activeSourceSet: KnowledgeSourceSetRecord | null;
  sourceSetName: string;
  selectedDocumentIds: string[];
}) {
  return {
    sourceSetId: input.activeSourceSet?.id,
    name: input.sourceSetName.trim(),
    draftGoal: '',
    focusArea: '',
    documentIds: input.selectedDocumentIds,
  };
}

const secondaryButtonClass =
  'rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-slate-100 transition hover:border-cyan-300/30 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50';
const fieldClass =
  'w-full rounded-2xl border border-white/10 bg-slate-950/80 px-5 py-4 text-[15px] leading-7 text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-300/40 focus:bg-slate-950';
const sectionClass = 'surface-panel overflow-hidden';

function summarizeDocument(document: KnowledgeDocumentRecord) {
  return document.extractionSummary;
}

export function KnowledgeShell({ projectId }: { projectId: string }) {
  const [workspace, setWorkspace] = useState<KnowledgeWorkspaceRecord | null>(null);
  const [activeSourceSetId, setActiveSourceSetId] = useState<string | null>(null);
  const [editingNewSourceSet, setEditingNewSourceSet] = useState(false);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [sourceSetName, setSourceSetName] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingSourceSet, setSavingSourceSet] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>(null);

  const loadWorkspace = useCallback(
    async (sourceSetId?: string | null) => {
      setLoading(true);
      setError(null);

      try {
        const query = sourceSetId ? `?sourceSetId=${encodeURIComponent(sourceSetId)}` : '';
        const response = await getJson<ApiSuccess<KnowledgeWorkspaceRecord> | ApiError>(
          `/api/v1/projects/${projectId}/knowledge${query}`,
        );

        if ('error' in response && response.error) {
          throw new Error(response.error.message);
        }

        const nextWorkspace = response.data;
        const nextActiveSourceSet = nextWorkspace.activeSourceSet;
        setWorkspace(nextWorkspace);
        setEditingNewSourceSet(false);
        setActiveSourceSetId(nextActiveSourceSet?.id ?? null);
        setSelectedDocumentIds(nextActiveSourceSet?.documentIds ?? []);
        setSourceSetName(nextActiveSourceSet?.name ?? '');
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Failed to load knowledge workspace');
      } finally {
        setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeSourceSet = useMemo(() => {
    if (editingNewSourceSet) {
      return null;
    }

    return workspace?.sourceSets.find((sourceSet) => sourceSet.id === activeSourceSetId) ?? workspace?.activeSourceSet ?? null;
  }, [activeSourceSetId, editingNewSourceSet, workspace]);

  const selectedDocuments = useMemo(() => {
    const documents = workspace?.documents ?? [];
    return selectedDocumentIds
      .map((documentId) => documents.find((document) => document.id === documentId) ?? null)
      .filter((document): document is KnowledgeDocumentRecord => Boolean(document));
  }, [selectedDocumentIds, workspace?.documents]);

  const knowledgeSignals = useMemo(() => buildKnowledgeSignals(selectedDocuments), [selectedDocuments]);
  const canSaveSourceSet = sourceSetName.trim().length > 0;

  async function saveSourceSet() {
    if (!canSaveSourceSet) {
      setError('Name the knowledge set before saving it.');
      return;
    }

    setSavingSourceSet(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/knowledge/source-sets`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          buildSourceSetPayload({
            activeSourceSet,
            sourceSetName,
            selectedDocumentIds,
          }),
        ),
      });

      const payload = (await response.json()) as ApiSuccess<KnowledgeSourceSetRecord> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to save knowledge set');
      }

      await loadWorkspace(payload.data.id);
      setStatus({ tone: 'success', message: `Knowledge set “${payload.data.name}” saved.` });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save knowledge set');
      setStatus({ tone: 'error', message: 'Knowledge set could not be saved.' });
    } finally {
      setSavingSourceSet(false);
    }
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    setUploading(true);
    setError(null);

    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);

        const response = await fetch(appPath(`/api/v1/projects/${projectId}/knowledge/documents`), {
          method: 'POST',
          body: formData,
        });

        const payload = (await response.json()) as ApiSuccess<KnowledgeDocumentRecord> | ApiError;
        if (!response.ok || ('error' in payload && payload.error)) {
          throw new Error(payload.error?.message ?? `Failed to upload ${file.name}`);
        }
      }

      await loadWorkspace(activeSourceSetId);
      setStatus({ tone: 'success', message: 'Documents uploaded to project knowledge.' });
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Failed to upload documents');
      setStatus({ tone: 'error', message: 'One or more documents failed to upload.' });
    } finally {
      setUploading(false);
      event.target.value = '';
    }
  }

  function handleSourceSetChange(value: string) {
    if (value === '__new__') {
      setEditingNewSourceSet(true);
      setActiveSourceSetId(null);
      setSourceSetName('');
      setSelectedDocumentIds([]);
      return;
    }

    setEditingNewSourceSet(false);
    setActiveSourceSetId(value);
    void loadWorkspace(value);
  }

  function handleDocumentToggle(documentId: string) {
    setSelectedDocumentIds((current) =>
      current.includes(documentId) ? current.filter((id) => id !== documentId) : [...current, documentId],
    );
  }

  const indexedDocumentCount = workspace?.documents.filter((document) => document.indexed).length ?? 0;
  const storedOnlyDocumentCount = (workspace?.documents.length ?? 0) - indexedDocumentCount;

  if (loading) {
    return <div className="surface-panel px-6 py-6 text-sm text-slate-300">Loading knowledge workspace…</div>;
  }

  if (!workspace) {
    return <div className="surface-panel px-6 py-6 text-sm text-rose-200">Knowledge workspace is unavailable.</div>;
  }

  return (
    <div className="flex min-h-[calc(100vh-2rem)] flex-col gap-4 text-slate-100">
      <section className={`${sectionClass} border-white/5 bg-slate-950/85`}>
        <div className="flex flex-col gap-5 px-5 py-5 md:px-6 xl:flex-row xl:items-end xl:justify-between xl:px-7">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-3 py-1 font-semibold text-cyan-100">Knowledge</span>
              <span className="text-slate-500">Project {projectId}</span>
            </div>
            <div className="space-y-2">
              <h1 className="text-3xl font-semibold tracking-tight text-white md:text-4xl">Reference documents for requirement analysis</h1>
              <p className="max-w-4xl text-base leading-7 text-slate-300">
                Upload and organize project documents here. This page does not generate requirements. It defines the knowledge base used when you analyze requirements in the Requirements module.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Documents</div>
                <div className="mt-2 text-2xl font-semibold text-white">{workspace.documentSummary.total}</div>
              </div>
              <div className="rounded-2xl border border-cyan-300/15 bg-cyan-400/10 px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-cyan-100/70">Selected</div>
                <div className="mt-2 text-2xl font-semibold text-cyan-100">{selectedDocumentIds.length}</div>
              </div>
              <div className="rounded-2xl border border-emerald-300/15 bg-emerald-400/10 px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-100/70">Indexed</div>
                <div className="mt-2 text-2xl font-semibold text-emerald-100">{indexedDocumentCount}</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 xl:max-w-[420px] xl:justify-end">
            <label className="inline-flex cursor-pointer items-center rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-slate-100 transition hover:border-cyan-300/30 hover:bg-white/[0.08]">
              <span>{uploading ? 'Uploading…' : 'Upload documents'}</span>
              <input type="file" multiple onChange={handleUpload} className="hidden" disabled={uploading} />
            </label>
            <button type="button" onClick={() => void saveSourceSet()} disabled={!canSaveSourceSet || savingSourceSet} className={secondaryButtonClass}>
              {savingSourceSet ? 'Saving…' : activeSourceSet ? 'Save knowledge set' : 'Create knowledge set'}
            </button>
          </div>
        </div>
      </section>

      {error ? <div className="rounded-[1.25rem] border border-rose-400/25 bg-rose-500/10 px-4 py-3 text-sm font-medium text-rose-100">{error}</div> : null}
      {status ? (
        <div
          className={`rounded-[1.25rem] border px-4 py-3 text-sm font-medium ${
            status.tone === 'success'
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100'
              : 'border-rose-400/25 bg-rose-500/10 text-rose-100'
          }`}
        >
          {status.message}
        </div>
      ) : null}

      <section className="surface-panel min-h-[calc(100vh-14rem)] overflow-hidden border-white/5 bg-slate-950/90">
        <div className="grid min-h-[calc(100vh-14rem)] xl:grid-cols-[340px_minmax(0,1.2fr)_360px]">
          <aside className="flex min-h-0 flex-col border-b border-white/10 xl:border-b-0 xl:border-r">
            <div className="border-b border-white/10 px-5 py-5 md:px-6">
              <p className="surface-label">Knowledge sets</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">Choose the reference set</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">Save reusable document selections that should ground requirement analysis.</p>
            </div>

            <div className="space-y-5 border-b border-white/10 px-5 py-5 md:px-6">
              <label className="grid gap-2 text-sm font-medium text-slate-200">
                <span>Saved knowledge sets</span>
                <select value={editingNewSourceSet ? '__new__' : (activeSourceSetId ?? '__new__')} onChange={(event) => handleSourceSetChange(event.target.value)} className={fieldClass}>
                  <option value="__new__">New knowledge set</option>
                  {workspace.sourceSets.map((sourceSet) => (
                    <option key={sourceSet.id} value={sourceSet.id}>
                      {sourceSet.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-2 text-sm font-medium text-slate-200">
                <span>Knowledge set name</span>
                <input value={sourceSetName} onChange={(event) => setSourceSetName(event.target.value)} className={fieldClass} placeholder="Name this knowledge set" />
              </label>

              <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Indexed</div>
                  <div className="mt-2 text-lg font-semibold text-white">{indexedDocumentCount}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Stored only</div>
                  <div className="mt-2 text-lg font-semibold text-white">{storedOnlyDocumentCount}</div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Selected now</div>
                  <div className="mt-2 text-lg font-semibold text-white">{selectedDocumentIds.length}</div>
                </div>
              </div>

              {activeSourceSet ? <p className="text-sm text-slate-400">Last saved {formatRelativeDate(activeSourceSet.updatedAt)}</p> : <p className="text-sm text-slate-500">New knowledge sets become reusable once saved.</p>}
            </div>

            <div className="min-h-0 flex-1 px-5 py-5 md:px-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">Project documents</div>
                  <div className="text-sm text-slate-500">Tap to add or remove references.</div>
                </div>
              </div>

              {workspace.documents.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-8 text-sm leading-6 text-slate-300">
                  No project documents yet. Upload source material to build the knowledge base for requirement analysis.
                </div>
              ) : (
                <div className="space-y-3 xl:max-h-[calc(100vh-30rem)] xl:overflow-auto xl:pr-1">
                  {workspace.documents.map((document) => {
                    const selected = selectedDocumentIds.includes(document.id);
                    return (
                      <button
                        key={document.id}
                        type="button"
                        onClick={() => handleDocumentToggle(document.id)}
                        className={`w-full rounded-2xl border px-4 py-4 text-left transition ${
                          selected
                            ? 'border-cyan-300/35 bg-cyan-400/12 text-white shadow-[inset_0_0_0_1px_rgba(103,232,249,0.12)]'
                            : 'border-white/10 bg-white/[0.04] text-slate-100 hover:border-white/15 hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="text-base font-semibold leading-6 text-white">{document.filename}</div>
                            <div className={`mt-2 text-sm leading-6 ${selected ? 'text-cyan-50' : 'text-slate-300'}`}>{summarizeDocument(document)}</div>
                            <div className={`mt-3 text-sm ${selected ? 'text-cyan-100/80' : 'text-slate-500'}`}>
                              {document.moduleScope} • added {formatRelativeDate(document.createdAt)}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                              selected
                                ? 'border border-cyan-200/20 bg-white/10 text-white'
                                : document.indexed
                                  ? 'border border-emerald-300/20 bg-emerald-400/10 text-emerald-100'
                                  : 'border border-amber-300/20 bg-amber-400/10 text-amber-100'
                            }`}
                          >
                            {selected ? 'Selected' : document.indexed ? 'Indexed' : 'Stored only'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>

          <div className="flex min-h-0 flex-col border-b border-white/10 xl:border-b-0 xl:border-r">
            <div className="border-b border-white/10 px-5 py-5 md:px-6">
              <p className="surface-label">How this is used</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">Requirement analysis reads from this knowledge</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
                When you create or analyze requirements in the Requirements section, the analyzer should use the uploaded and indexed documents here as project reference material.
              </p>
            </div>

            <div className="space-y-5 px-5 py-5 md:px-6">
              <div className="rounded-2xl border border-cyan-300/15 bg-cyan-400/10 px-4 py-4 text-sm leading-7 text-cyan-50">
                This page is for knowledge management only. It does not generate or draft requirements.
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-4 text-sm leading-7 text-slate-300">
                Recommended flow:
                <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-300">
                  <li>Upload project documents.</li>
                  <li>Create a knowledge set with the documents you want used as references.</li>
                  <li>Go to Requirements and run analysis there.</li>
                  <li>The analyzer should use this document context while evaluating and rewriting requirements.</li>
                </ol>
              </div>
            </div>
          </div>

          <aside className="flex min-h-0 flex-col">
            <div className="border-b border-white/10 px-5 py-5 md:px-6">
              <p className="surface-label">Selected context</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">What the documents contribute</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">Preview how the selected knowledge set can support grounded requirement analysis.</p>
            </div>

            <div className="min-h-0 flex-1 space-y-5 px-5 py-5 md:px-6 xl:overflow-auto">
              {knowledgeSignals.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/15 bg-white/[0.03] px-4 py-4 text-sm leading-6 text-slate-300">
                  Select documents to preview the analysis context.
                </div>
              ) : (
                <ul className="space-y-3 text-sm leading-6 text-slate-300">
                  {knowledgeSignals.map((signal) => (
                    <li key={signal.title} className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-4">
                      <div className="font-semibold text-white">{signal.title}</div>
                      <div className="mt-2 text-slate-300">{signal.detail}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
