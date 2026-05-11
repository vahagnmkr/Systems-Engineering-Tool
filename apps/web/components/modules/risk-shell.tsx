'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApiError, PaginatedApiSuccess } from '@se-platform/shared-types';
import { appPath, getJson } from '@/lib/api/client';
import type { RiskRecord } from '@/lib/api/modules';

type RequirementRiskSnapshot = {
  id: string;
  text: string;
  score: number | null;
  riskFlagged: boolean;
  analysis?: {
    findings?: Array<{ severity: 'low' | 'medium' | 'high'; issue?: string }>;
    missingInformation?: Array<{ field: string }>;
    overallScore?: number | null;
  } | null;
  latestAnalysis?: {
    analysis?: RequirementRiskSnapshot['analysis'];
  } | null;
};

const matrixLabels = ['1', '2', '3', '4'];
const riskCategoryOptions: RiskRecord['riskCategory'][] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const riskStatusOptions: RiskRecord['status'][] = ['OPEN', 'MITIGATED', 'CLOSED'];

const riskCategoryStyles: Record<RiskRecord['riskCategory'], string> = {
  LOW: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100',
  MEDIUM: 'border-amber-400/20 bg-amber-400/10 text-amber-100',
  HIGH: 'border-orange-400/20 bg-orange-400/10 text-orange-100',
  CRITICAL: 'border-rose-400/20 bg-rose-400/10 text-rose-100',
};

const riskStatusStyles: Record<RiskRecord['status'], string> = {
  OPEN: 'border-amber-400/20 bg-amber-400/10 text-amber-100',
  MITIGATED: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-100',
  CLOSED: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100',
};

function getRequirementAnalysis(requirement: RequirementRiskSnapshot) {
  return requirement.latestAnalysis?.analysis ?? requirement.analysis ?? null;
}

function inferRiskCategory(likelihood: number, consequence: number): RiskRecord['riskCategory'] {
  const score = likelihood * consequence;
  if (score >= 12) return 'CRITICAL';
  if (score >= 8) return 'HIGH';
  if (score >= 4) return 'MEDIUM';
  return 'LOW';
}

function buildRiskDraft(requirement: RequirementRiskSnapshot) {
  const analysis = getRequirementAnalysis(requirement);
  const highFindings = (analysis?.findings ?? [])
    .filter((finding) => finding.severity === 'high')
    .map((finding) => finding.issue)
    .filter((issue): issue is string => typeof issue === 'string' && issue.length > 0);
  const missingInformation = (analysis?.missingInformation ?? [])
    .map((item) => item.field)
    .filter((field): field is string => typeof field === 'string' && field.length > 0);

  const likelihood = highFindings.length > 1 || requirement.riskFlagged ? 3 : 2;
  const consequence = typeof analysis?.overallScore === 'number' && analysis.overallScore < 50 ? 3 : 2;

  return {
    sourceRequirementId: requirement.id,
    likelihood,
    consequence,
    riskCategory: inferRiskCategory(likelihood, consequence),
    riskLevel:
      highFindings.length > 0
        ? `Requirement quality risk: ${highFindings.join(', ')}`
        : `Requirement ambiguity risk for: ${requirement.text.slice(0, 72)}`,
    mitigations:
      missingInformation.length > 0
        ? [`Clarify: ${missingInformation.join(', ')}`, 'Re-run requirement analysis after clarification']
        : ['Review requirement wording', 'Re-run requirement analysis after revision'],
  };
}

function parseMitigationsInput(value: string) {
  return value
    .split('\n')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function RiskShell({ projectId }: { projectId: string }) {
  const [risks, setRisks] = useState<RiskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(null);
  const [requirements, setRequirements] = useState<RequirementRiskSnapshot[]>([]);

  const [sourceRequirementId, setSourceRequirementId] = useState<string>('');
  const [riskLevel, setRiskLevel] = useState('');
  const [likelihood, setLikelihood] = useState(2);
  const [consequence, setConsequence] = useState(2);
  const [riskCategory, setRiskCategory] = useState<RiskRecord['riskCategory']>('MEDIUM');
  const [mitigationsInput, setMitigationsInput] = useState('');

  const [editorRiskLevel, setEditorRiskLevel] = useState('');
  const [editorLikelihood, setEditorLikelihood] = useState(1);
  const [editorConsequence, setEditorConsequence] = useState(1);
  const [editorRiskCategory, setEditorRiskCategory] = useState<RiskRecord['riskCategory']>('LOW');
  const [editorStatus, setEditorStatus] = useState<RiskRecord['status']>('OPEN');
  const [editorMitigationsInput, setEditorMitigationsInput] = useState('');

  const loadRisks = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [riskResponse, requirementResponse] = await Promise.all([
        getJson<PaginatedApiSuccess<RiskRecord> | ApiError>(`/api/v1/projects/${projectId}/risks`),
        getJson<PaginatedApiSuccess<RequirementRiskSnapshot> | ApiError>(`/api/v1/projects/${projectId}/requirements`),
      ]);
      if ('error' in riskResponse && riskResponse.error) {
        throw new Error(riskResponse.error.message);
      }
      if ('error' in requirementResponse && requirementResponse.error) {
        throw new Error(requirementResponse.error.message);
      }
      setRisks(riskResponse.data);
      setRequirements(requirementResponse.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load risks');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadRisks();
  }, [loadRisks]);

  useEffect(() => {
    if (risks.length === 0) {
      setSelectedRiskId(null);
      return;
    }

    if (!selectedRiskId || !risks.some((risk) => risk.id === selectedRiskId)) {
      setSelectedRiskId(risks[0].id);
    }
  }, [risks, selectedRiskId]);

  const stats = useMemo(
    () => ({
      total: risks.length,
      open: risks.filter((risk) => risk.status === 'OPEN').length,
      critical: risks.filter((risk) => risk.riskCategory === 'CRITICAL').length,
      mitigated: risks.filter((risk) => risk.status !== 'OPEN').length,
    }),
    [risks],
  );

  const requirementRiskInsights = useMemo(() => {
    const elevated = requirements.filter((requirement) => {
      const analysis = getRequirementAnalysis(requirement);
      const highSeverityCount = analysis?.findings?.filter((finding) => finding.severity === 'high').length ?? 0;
      return requirement.riskFlagged || (requirement.score !== null && requirement.score < 50) || highSeverityCount > 0;
    });

    const missingCriticalInfo = requirements.filter(
      (requirement) => (getRequirementAnalysis(requirement)?.missingInformation?.length ?? 0) > 0,
    );

    return {
      elevated,
      missingCriticalInfo,
    };
  }, [requirements]);

  const selectedRisk = risks.find((risk) => risk.id === selectedRiskId) ?? null;
  const sourceRequirement = selectedRisk?.sourceRequirementId
    ? requirements.find((requirement) => requirement.id === selectedRisk.sourceRequirementId) ?? null
    : null;

  useEffect(() => {
    if (!selectedRisk) {
      setEditorRiskLevel('');
      setEditorLikelihood(1);
      setEditorConsequence(1);
      setEditorRiskCategory('LOW');
      setEditorStatus('OPEN');
      setEditorMitigationsInput('');
      return;
    }

    setEditorRiskLevel(selectedRisk.riskLevel);
    setEditorLikelihood(selectedRisk.likelihood);
    setEditorConsequence(selectedRisk.consequence);
    setEditorRiskCategory(selectedRisk.riskCategory);
    setEditorStatus(selectedRisk.status);
    setEditorMitigationsInput(selectedRisk.mitigations.join('\n'));
  }, [selectedRisk]);

  async function handleCreateRisk(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaveMessage(null);

    try {
      const mitigations = parseMitigationsInput(mitigationsInput);
      if (mitigations.length === 0) {
        throw new Error('Add at least one mitigation.');
      }

      const response = await fetch(appPath(`/api/v1/projects/${projectId}/risks`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sourceRequirementId: sourceRequirementId || null,
          likelihood,
          consequence,
          riskLevel,
          riskCategory,
          mitigations,
        }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to create risk');
      }

      setSourceRequirementId('');
      setRiskLevel('');
      setLikelihood(2);
      setConsequence(2);
      setRiskCategory('MEDIUM');
      setMitigationsInput('');
      setSaveMessage('Created risk entry.');
      await loadRisks();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create risk');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateSelectedRisk() {
    if (!selectedRisk) {
      return;
    }

    setUpdating(true);
    setError(null);
    setSaveMessage(null);

    try {
      const mitigations = parseMitigationsInput(editorMitigationsInput);
      if (mitigations.length === 0) {
        throw new Error('Add at least one mitigation.');
      }

      const response = await fetch(appPath(`/api/v1/projects/${projectId}/risks`), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: selectedRisk.id,
          riskLevel: editorRiskLevel,
          likelihood: editorLikelihood,
          consequence: editorConsequence,
          riskCategory: editorRiskCategory,
          status: editorStatus,
          mitigations,
        }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to update risk');
      }
      setSaveMessage('Saved risk changes.');
      await loadRisks();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Failed to update risk');
    } finally {
      setUpdating(false);
    }
  }

  function handleDraftFromRequirement(requirement: RequirementRiskSnapshot) {
    const draft = buildRiskDraft(requirement);
    setSourceRequirementId(draft.sourceRequirementId);
    setRiskLevel(draft.riskLevel);
    setLikelihood(draft.likelihood);
    setConsequence(draft.consequence);
    setRiskCategory(draft.riskCategory);
    setMitigationsInput(draft.mitigations.join('\n'));
    setSaveMessage('Drafted a risk from requirement signals.');
  }

  return (
    <div className="space-y-6 text-slate-100">
      <section className="surface-panel overflow-hidden">
        <div className="flex flex-col gap-6 px-6 py-7 xl:flex-row xl:items-end xl:justify-between xl:px-8">
          <div className="max-w-3xl space-y-3">
            <p className="surface-label">Risk workspace</p>
            <h1 className="surface-title">Risk and mitigations</h1>
            <p className="surface-subtitle max-w-2xl">
              Work the actual risk queue, create new exposure records, and tune mitigations in one place instead of a placeholder matrix.
            </p>
          </div>
        </div>
      </section>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Total</p>
          <p className="mt-2 text-3xl font-semibold text-white">{loading ? '—' : stats.total}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Open</p>
          <p className="mt-2 text-3xl font-semibold text-amber-200">{loading ? '—' : stats.open}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Critical</p>
          <p className="mt-2 text-3xl font-semibold text-rose-200">{loading ? '—' : stats.critical}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Mitigated / closed</p>
          <p className="mt-2 text-3xl font-semibold text-emerald-200">{loading ? '—' : stats.mitigated}</p>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-rose-200">Requirement-driven exposure</p>
          <p className="mt-2 text-2xl font-semibold text-rose-50">{loading ? '—' : requirementRiskInsights.elevated.length}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Requirements missing risk-defining data</p>
          <p className="mt-2 text-2xl font-semibold text-white">{loading ? '—' : requirementRiskInsights.missingCriticalInfo.length}</p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1.2fr)_320px]">
        <section className="surface-panel overflow-hidden">
          <div className="border-b border-white/10 px-5 py-4">
            <p className="surface-label">Queue</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Risks</h2>
          </div>
          <div className="max-h-[70vh] space-y-2 overflow-y-auto p-3">
            {risks.map((risk) => {
              const active = risk.id === selectedRiskId;
              return (
                <button
                  key={risk.id}
                  type="button"
                  onClick={() => setSelectedRiskId(risk.id)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-cyan-400/30 bg-cyan-400/10 shadow-[inset_0_0_0_1px_rgba(103,232,249,0.12)]'
                      : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-white">{risk.riskLevel}</span>
                    <span className={`rounded-full border px-3 py-1 text-[11px] ${riskCategoryStyles[risk.riskCategory]}`}>{risk.riskCategory}</span>
                  </div>
                  <p className="mt-3 text-xs uppercase tracking-[0.2em] text-slate-400">
                    L{risk.likelihood} × C{risk.consequence}
                  </p>
                  <p className="mt-3 text-sm leading-6 text-slate-300">{risk.mitigations.join(', ')}</p>
                </button>
              );
            })}
            {risks.length === 0 ? <div className="p-3 text-sm text-slate-400">No risks yet. Create one from requirement signals or add it manually.</div> : null}
          </div>
        </section>

        <section className="space-y-4">
          <form onSubmit={handleCreateRisk} className="surface-panel px-6 py-6">
            <p className="surface-label">Create</p>
            <h2 className="mt-2 text-xl font-semibold text-white">Add risk</h2>
            <div className="mt-5 grid gap-4">
              <select
                value={sourceRequirementId}
                onChange={(event) => setSourceRequirementId(event.target.value)}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40"
              >
                <option value="">No source requirement</option>
                {requirements.map((requirement) => (
                  <option key={requirement.id} value={requirement.id}>
                    {requirement.text.slice(0, 96)}
                  </option>
                ))}
              </select>
              <input
                value={riskLevel}
                onChange={(event) => setRiskLevel(event.target.value)}
                required
                placeholder="Risk title / level summary"
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40 placeholder:text-slate-500"
              />
              <div className="grid gap-4 md:grid-cols-2">
                <label className="space-y-2 text-sm text-slate-300">
                  <span>Likelihood</span>
                  <select
                    value={likelihood}
                    onChange={(event) => {
                      const nextLikelihood = Number(event.target.value);
                      setLikelihood(nextLikelihood);
                      setRiskCategory(inferRiskCategory(nextLikelihood, consequence));
                    }}
                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40"
                  >
                    {matrixLabels.map((label) => (
                      <option key={label} value={label}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-2 text-sm text-slate-300">
                  <span>Consequence</span>
                  <select
                    value={consequence}
                    onChange={(event) => {
                      const nextConsequence = Number(event.target.value);
                      setConsequence(nextConsequence);
                      setRiskCategory(inferRiskCategory(likelihood, nextConsequence));
                    }}
                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40"
                  >
                    {matrixLabels.map((label) => (
                      <option key={label} value={label}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="space-y-3">
                <p className="surface-label">Category</p>
                <div className="flex flex-wrap gap-2">
                  {riskCategoryOptions.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setRiskCategory(category)}
                      className={`rounded-full border px-3 py-1.5 text-xs transition ${category === riskCategory ? riskCategoryStyles[category] : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'}`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                value={mitigationsInput}
                onChange={(event) => setMitigationsInput(event.target.value)}
                rows={4}
                required
                placeholder="One mitigation per line"
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40 placeholder:text-slate-500"
              />
            </div>
            <div className="mt-4 flex justify-end">
              <button type="submit" disabled={saving} className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Saving…' : 'Add risk'}</button>
            </div>
          </form>

          <section className="surface-panel px-6 py-6">
            <p className="surface-label">Risk matrix</p>
            <h2 className="mt-2 text-xl font-semibold text-white">Likelihood × consequence</h2>
            <div className="mt-5 grid grid-cols-4 gap-2">
              {matrixLabels.flatMap((row) =>
                matrixLabels.map((column) => {
                  const cellCategory = inferRiskCategory(Number(column), Number(row));
                  const isSelected = selectedRisk ? selectedRisk.likelihood === Number(column) && selectedRisk.consequence === Number(row) : false;
                  return (
                    <div
                      key={`${row}-${column}`}
                      className={`flex aspect-square flex-col items-center justify-center rounded-2xl border text-xs font-medium ${isSelected ? riskCategoryStyles[cellCategory] : 'border-white/10 bg-white/[0.04] text-slate-300'}`}
                    >
                      <span>{column}×{row}</span>
                      <span className="mt-1 text-[10px] opacity-80">{cellCategory}</span>
                    </div>
                  );
                }),
              )}
            </div>
          </section>

          <section className="surface-panel overflow-hidden">
            <div className="border-b border-white/10 px-6 py-4">
              <p className="surface-label">Selected risk</p>
              <h2 className="mt-2 text-xl font-semibold text-white">Current review</h2>
            </div>
            {selectedRisk ? (
              <div className="space-y-4 px-6 py-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-semibold text-white">Edit mitigation package</h3>
                    <p className="mt-2 text-sm text-slate-300">Tighten the statement, update matrix placement, and change disposition without leaving the workspace.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className={`rounded-full border px-3 py-1.5 text-xs ${riskCategoryStyles[editorRiskCategory]}`}>{editorRiskCategory}</span>
                    <span className={`rounded-full border px-3 py-1.5 text-xs ${riskStatusStyles[editorStatus]}`}>{editorStatus}</span>
                  </div>
                </div>
                {sourceRequirement ? (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-slate-200">
                    <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Source requirement</div>
                    <div className="mt-2">{sourceRequirement.text}</div>
                  </div>
                ) : null}
                <div className="grid gap-4">
                  <input value={editorRiskLevel} onChange={(event) => setEditorRiskLevel(event.target.value)} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40" />
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="space-y-2 text-sm text-slate-300">
                      <span>Likelihood</span>
                      <select
                        value={editorLikelihood}
                        onChange={(event) => {
                          const nextLikelihood = Number(event.target.value);
                          setEditorLikelihood(nextLikelihood);
                          setEditorRiskCategory(inferRiskCategory(nextLikelihood, editorConsequence));
                        }}
                        className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40"
                      >
                        {matrixLabels.map((label) => (
                          <option key={label} value={label}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-2 text-sm text-slate-300">
                      <span>Consequence</span>
                      <select
                        value={editorConsequence}
                        onChange={(event) => {
                          const nextConsequence = Number(event.target.value);
                          setEditorConsequence(nextConsequence);
                          setEditorRiskCategory(inferRiskCategory(editorLikelihood, nextConsequence));
                        }}
                        className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40"
                      >
                        {matrixLabels.map((label) => (
                          <option key={label} value={label}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <textarea value={editorMitigationsInput} onChange={(event) => setEditorMitigationsInput(event.target.value)} rows={5} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40" />
                </div>
                <div className="space-y-3">
                  <p className="surface-label">Category</p>
                  <div className="flex flex-wrap gap-2">
                    {riskCategoryOptions.map((category) => (
                      <button
                        key={category}
                        type="button"
                        onClick={() => setEditorRiskCategory(category)}
                        className={`rounded-full border px-3 py-1.5 text-xs transition ${category === editorRiskCategory ? riskCategoryStyles[category] : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'}`}
                      >
                        {category}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-3">
                  <p className="surface-label">Status</p>
                  <div className="flex flex-wrap gap-2">
                    {riskStatusOptions.map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setEditorStatus(status)}
                        className={`rounded-full border px-3 py-1.5 text-xs transition ${status === editorStatus ? riskStatusStyles[status] : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'}`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="button" onClick={() => void handleUpdateSelectedRisk()} disabled={updating} className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">{updating ? 'Saving…' : 'Save changes'}</button>
                </div>
              </div>
            ) : (
              <div className="px-6 py-12 text-sm text-slate-400">Select a risk from the queue.</div>
            )}
          </section>
        </section>

        <aside className="space-y-4">
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Review rail</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Current posture</h2>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              <div>Open risks: {stats.open}</div>
              <div>Critical risks: {stats.critical}</div>
              <div>Mitigated / closed: {stats.mitigated}</div>
            </div>
          </section>
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Requirement signals</p>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              {requirementRiskInsights.elevated.slice(0, 4).map((requirement) => {
                const analysis = getRequirementAnalysis(requirement);
                const highFindings = analysis?.findings?.filter((finding) => finding.severity === 'high').length ?? 0;
                return (
                  <div key={requirement.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-slate-200">
                    <div>{requirement.text}</div>
                    <div className="mt-2 text-xs text-rose-200">
                      {requirement.riskFlagged
                        ? 'Explicitly risk flagged'
                        : highFindings > 0
                          ? `${highFindings} high-severity findings`
                          : requirement.score !== null
                            ? `Requirement score ${Math.round(requirement.score)}`
                            : 'Elevated risk signal'}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDraftFromRequirement(requirement)}
                      className="mt-3 rounded-full border border-rose-300/30 bg-rose-300/10 px-3 py-1 text-[11px] font-medium text-rose-100 transition hover:bg-rose-300/20"
                    >
                      Draft risk
                    </button>
                  </div>
                );
              })}
              {requirementRiskInsights.elevated.length === 0 ? <div className="text-slate-400">No elevated requirement-derived risk signals.</div> : null}
            </div>
          </section>
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Next actions</p>
            <p className="mt-4 text-sm leading-7 text-slate-300">
              Draft risks from flagged requirements, assign mitigations, then move resolved items to mitigated or closed so the queue reflects real posture.
            </p>
          </section>
        </aside>
      </div>

      {error ? <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</div> : null}
      {saveMessage ? <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-sm text-emerald-100">{saveMessage}</div> : null}
      {loading ? <div className="surface-panel px-6 py-6 text-sm text-slate-300">Loading risks…</div> : null}
    </div>
  );
}
