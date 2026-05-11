'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ApiError, PaginatedApiSuccess } from '@se-platform/shared-types';
import { appPath, getJson } from '@/lib/api/client';
import type { TestCaseRecord } from '@/lib/api/modules';

type RequirementVerificationSnapshot = {
  id: string;
  text: string;
  score: number | null;
  analysis?: {
    verificationIntent?: {
      method: 'test' | 'analysis' | 'inspection' | 'demonstration' | 'undetermined';
      verificationReadinessScore: number;
      missingVerificationInformation: string[];
    };
  } | null;
  latestAnalysis?: {
    analysis?: RequirementVerificationSnapshot['analysis'];
  } | null;
};

const statusStyles: Record<TestCaseRecord['status'], string> = {
  DRAFT: 'border-white/10 bg-white/5 text-slate-200',
  READY: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-100',
  EXECUTED: 'border-amber-400/20 bg-amber-400/10 text-amber-100',
  PASSED: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100',
  FAILED: 'border-rose-400/20 bg-rose-400/10 text-rose-100',
};

const statusOptions: TestCaseRecord['status'][] = ['DRAFT', 'READY', 'EXECUTED', 'PASSED', 'FAILED'];

function buildVerificationDraft(requirement: RequirementVerificationSnapshot) {
  const analysis = requirement.latestAnalysis?.analysis ?? requirement.analysis ?? null;
  const intent = analysis?.verificationIntent;
  const methodLabel = intent?.method && intent.method !== 'undetermined' ? intent.method : 'verification';
  const requirementLabel = requirement.text.length > 64 ? `${requirement.text.slice(0, 61)}…` : requirement.text;
  const missing = intent?.missingVerificationInformation ?? [];

  return {
    title: `${methodLabel[0].toUpperCase()}${methodLabel.slice(1)}: ${requirementLabel}`,
    procedure:
      intent?.method === 'inspection'
        ? `Inspect the implementation against requirement ${requirement.id.slice(0, 8)} and confirm all stated constraints are present.`
        : intent?.method === 'analysis'
          ? `Perform engineering analysis for requirement ${requirement.id.slice(0, 8)} and record the evidence package needed for acceptance.`
          : intent?.method === 'demonstration'
            ? `Demonstrate the required behavior for requirement ${requirement.id.slice(0, 8)} under representative operating conditions.`
            : `Execute a verification activity for requirement ${requirement.id.slice(0, 8)} and capture pass/fail evidence.`,
    verificationCriteria:
      missing.length > 0
        ? `Close missing verification inputs before execution: ${missing.join(', ')}.`
        : `Requirement passes when objective evidence confirms the expected behavior described in: ${requirement.text}`,
  };
}

export function VerificationShell({ projectId }: { projectId: string }) {
  const [testCases, setTestCases] = useState<TestCaseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [procedure, setProcedure] = useState('');
  const [verificationCriteria, setVerificationCriteria] = useState('');
  const [selectedTestCaseId, setSelectedTestCaseId] = useState<string | null>(null);
  const [requirements, setRequirements] = useState<RequirementVerificationSnapshot[]>([]);
  const [editorTitle, setEditorTitle] = useState('');
  const [editorProcedure, setEditorProcedure] = useState('');
  const [editorVerificationCriteria, setEditorVerificationCriteria] = useState('');
  const [editorResultNotes, setEditorResultNotes] = useState('');
  const [editorStatus, setEditorStatus] = useState<TestCaseRecord['status']>('DRAFT');
  const [updating, setUpdating] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const loadTestCases = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [testCaseResponse, requirementResponse] = await Promise.all([
        getJson<PaginatedApiSuccess<TestCaseRecord> | ApiError>(`/api/v1/projects/${projectId}/testcases`),
        getJson<PaginatedApiSuccess<RequirementVerificationSnapshot> | ApiError>(`/api/v1/projects/${projectId}/requirements`),
      ]);
      if ('error' in testCaseResponse && testCaseResponse.error) {
        throw new Error(testCaseResponse.error.message);
      }
      if ('error' in requirementResponse && requirementResponse.error) {
        throw new Error(requirementResponse.error.message);
      }
      setTestCases(testCaseResponse.data);
      setRequirements(requirementResponse.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load test cases');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadTestCases();
  }, [loadTestCases]);

  useEffect(() => {
    if (testCases.length === 0) {
      setSelectedTestCaseId(null);
      return;
    }

    if (!selectedTestCaseId || !testCases.some((testCase) => testCase.id === selectedTestCaseId)) {
      setSelectedTestCaseId(testCases[0].id);
    }
  }, [selectedTestCaseId, testCases]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/testcases`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, procedure, verificationCriteria }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to create test case');
      }
      setTitle('');
      setProcedure('');
      setVerificationCriteria('');
      await loadTestCases();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create test case');
    } finally {
      setSaving(false);
    }
  }

  const stats = useMemo(
    () => ({
      total: testCases.length,
      passed: testCases.filter((testCase) => testCase.status === 'PASSED').length,
      ready: testCases.filter((testCase) => testCase.status === 'READY').length,
      failed: testCases.filter((testCase) => testCase.status === 'FAILED').length,
    }),
    [testCases],
  );

  const verificationInsights = useMemo(() => {
    const methodCounts = {
      test: 0,
      analysis: 0,
      inspection: 0,
      demonstration: 0,
      undetermined: 0,
    };
    const lowReadiness = [] as RequirementVerificationSnapshot[];

    for (const requirement of requirements) {
      const analysis = requirement.latestAnalysis?.analysis ?? requirement.analysis ?? null;
      const intent = analysis?.verificationIntent;
      if (!intent) {
        methodCounts.undetermined += 1;
        lowReadiness.push(requirement);
        continue;
      }

      methodCounts[intent.method] += 1;
      if (intent.verificationReadinessScore < 60 || intent.missingVerificationInformation.length > 0) {
        lowReadiness.push(requirement);
      }
    }

    return {
      ...methodCounts,
      lowReadiness,
    };
  }, [requirements]);

  const selectedTestCase = testCases.find((testCase) => testCase.id === selectedTestCaseId) ?? null;

  useEffect(() => {
    if (!selectedTestCase) {
      setEditorTitle('');
      setEditorProcedure('');
      setEditorVerificationCriteria('');
      setEditorResultNotes('');
      setEditorStatus('DRAFT');
      return;
    }

    setEditorTitle(selectedTestCase.title);
    setEditorProcedure(selectedTestCase.procedure);
    setEditorVerificationCriteria(selectedTestCase.verificationCriteria);
    setEditorResultNotes(selectedTestCase.resultNotes ?? '');
    setEditorStatus(selectedTestCase.status);
  }, [selectedTestCase]);

  async function handleUpdateSelectedTestCase() {
    if (!selectedTestCase) {
      return;
    }

    setUpdating(true);
    setError(null);
    setSaveMessage(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/testcases`), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: selectedTestCase.id,
          title: editorTitle,
          procedure: editorProcedure,
          verificationCriteria: editorVerificationCriteria,
          status: editorStatus,
          resultNotes: editorResultNotes,
        }),
      });
      const payload = (await response.json()) as ApiError | { error: null };
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to update test case');
      }
      setSaveMessage('Saved test case changes.');
      await loadTestCases();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Failed to update test case');
    } finally {
      setUpdating(false);
    }
  }

  function handleDraftFromRequirement(requirement: RequirementVerificationSnapshot) {
    const draft = buildVerificationDraft(requirement);
    setTitle(draft.title);
    setProcedure(draft.procedure);
    setVerificationCriteria(draft.verificationCriteria);
    setSaveMessage('Drafted a test case from requirement verification signals.');
  }

  return (
    <div className="space-y-6 text-slate-100">
      <section className="surface-panel overflow-hidden">
        <div className="flex flex-col gap-6 px-6 py-7 xl:flex-row xl:items-end xl:justify-between xl:px-8">
          <div className="max-w-3xl space-y-3">
            <p className="surface-label">Verification workspace</p>
            <h1 className="surface-title">Verification</h1>
            <p className="surface-subtitle max-w-2xl">
              Review coverage, add test cases, and work through the current verification queue in a real desktop workspace instead of a form plus card list.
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
          <p className="surface-label">Ready</p>
          <p className="mt-2 text-3xl font-semibold text-cyan-200">{loading ? '—' : stats.ready}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Passed</p>
          <p className="mt-2 text-3xl font-semibold text-emerald-200">{loading ? '—' : stats.passed}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Failed</p>
          <p className="mt-2 text-3xl font-semibold text-rose-200">{loading ? '—' : stats.failed}</p>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-5">
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Reqs for test</p>
          <p className="mt-2 text-2xl font-semibold text-white">{loading ? '—' : verificationInsights.test}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Reqs for analysis</p>
          <p className="mt-2 text-2xl font-semibold text-white">{loading ? '—' : verificationInsights.analysis}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Reqs for inspection</p>
          <p className="mt-2 text-2xl font-semibold text-white">{loading ? '—' : verificationInsights.inspection}</p>
        </div>
        <div className="surface-panel-soft px-4 py-4">
          <p className="surface-label">Reqs for demo</p>
          <p className="mt-2 text-2xl font-semibold text-white">{loading ? '—' : verificationInsights.demonstration}</p>
        </div>
        <div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-4">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200">Low readiness</p>
          <p className="mt-2 text-2xl font-semibold text-amber-50">{loading ? '—' : verificationInsights.lowReadiness.length}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm text-amber-100">
        Verification is now partially informed by requirement-analysis output. Coverage-gap generation is still lightweight, but the module no longer ignores requirement verification posture.
      </div>

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1.2fr)_320px]">
        <section className="surface-panel overflow-hidden">
          <div className="border-b border-white/10 px-5 py-4">
            <p className="surface-label">Queue</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Test cases</h2>
          </div>
          <div className="max-h-[70vh] space-y-2 overflow-y-auto p-3">
            {testCases.map((testCase) => {
              const active = testCase.id === selectedTestCaseId;
              return (
                <button
                  key={testCase.id}
                  type="button"
                  onClick={() => setSelectedTestCaseId(testCase.id)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    active
                      ? 'border-cyan-400/30 bg-cyan-400/10 shadow-[inset_0_0_0_1px_rgba(103,232,249,0.12)]'
                      : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-white">{testCase.title}</span>
                    <span className={`rounded-full border px-3 py-1 text-[11px] ${statusStyles[testCase.status]}`}>{testCase.status}</span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-300">{testCase.procedure}</p>
                </button>
              );
            })}
            {testCases.length === 0 ? <div className="p-3 text-sm text-slate-400">No test cases yet.</div> : null}
          </div>
        </section>

        <section className="space-y-4">
          <form onSubmit={handleSubmit} className="surface-panel px-6 py-6">
            <p className="surface-label">Create</p>
            <h2 className="mt-2 text-xl font-semibold text-white">Add test case</h2>
            <div className="mt-5 grid gap-4">
              <input value={title} onChange={(event) => setTitle(event.target.value)} required placeholder="Test case title" className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40 placeholder:text-slate-500" />
              <input value={procedure} onChange={(event) => setProcedure(event.target.value)} required placeholder="Procedure summary" className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40 placeholder:text-slate-500" />
              <input value={verificationCriteria} onChange={(event) => setVerificationCriteria(event.target.value)} required placeholder="Verification criteria" className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40 placeholder:text-slate-500" />
            </div>
            <div className="mt-4 flex justify-end">
              <button type="submit" disabled={saving} className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Saving…' : 'Add test case'}</button>
            </div>
          </form>

          <section className="surface-panel overflow-hidden">
            <div className="border-b border-white/10 px-6 py-4">
              <p className="surface-label">Selected test case</p>
              <h2 className="mt-2 text-xl font-semibold text-white">Current review</h2>
            </div>
            {selectedTestCase ? (
              <div className="space-y-4 px-6 py-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-semibold text-white">Edit verification package</h3>
                    <p className="mt-2 text-sm text-slate-300">Update status, tighten the procedure, and capture execution evidence in one place.</p>
                  </div>
                  <span className={`rounded-full border px-3 py-1.5 text-xs ${statusStyles[editorStatus]}`}>{editorStatus}</span>
                </div>
                <div className="grid gap-4">
                  <input value={editorTitle} onChange={(event) => setEditorTitle(event.target.value)} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40" />
                  <textarea value={editorProcedure} onChange={(event) => setEditorProcedure(event.target.value)} rows={5} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40" />
                  <textarea value={editorVerificationCriteria} onChange={(event) => setEditorVerificationCriteria(event.target.value)} rows={4} className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40" />
                  <textarea value={editorResultNotes} onChange={(event) => setEditorResultNotes(event.target.value)} rows={4} placeholder="Execution evidence, notes, or blockers" className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition focus:border-cyan-300/40 placeholder:text-slate-500" />
                </div>
                <div className="space-y-3">
                  <p className="surface-label">Status</p>
                  <div className="flex flex-wrap gap-2">
                    {statusOptions.map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setEditorStatus(status)}
                        className={`rounded-full border px-3 py-1.5 text-xs transition ${status === editorStatus ? statusStyles[status] : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'}`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="button" onClick={() => void handleUpdateSelectedTestCase()} disabled={updating} className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60">{updating ? 'Saving…' : 'Save changes'}</button>
                </div>
              </div>
            ) : (
              <div className="px-6 py-12 text-sm text-slate-400">Select a test case from the queue.</div>
            )}
          </section>
        </section>

        <aside className="space-y-4">
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Review rail</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Coverage posture</h2>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              <div>Total cases: {stats.total}</div>
              <div>Ready: {stats.ready}</div>
              <div>Passed: {stats.passed}</div>
              <div>Failed: {stats.failed}</div>
            </div>
          </section>
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Requirement signals</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Needs verification definition</h2>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              {verificationInsights.lowReadiness.slice(0, 4).map((requirement) => (
                <div key={requirement.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  <div className="text-white">{requirement.text}</div>
                  <div className="mt-2 text-xs text-amber-200">
                    {(requirement.latestAnalysis?.analysis ?? requirement.analysis)?.verificationIntent?.missingVerificationInformation?.join(', ') || 'Verification method undetermined'}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDraftFromRequirement(requirement)}
                    className="mt-3 rounded-full border border-amber-300/30 bg-amber-300/10 px-3 py-1 text-[11px] font-medium text-amber-100 transition hover:bg-amber-300/20"
                  >
                    Draft test case
                  </button>
                </div>
              ))}
              {verificationInsights.lowReadiness.length === 0 ? <div className="text-slate-400">No obvious low-readiness requirements.</div> : null}
            </div>
          </section>
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Next actions</p>
            <p className="mt-4 text-sm leading-7 text-slate-300">
              Add missing cases, move draft procedures into ready state, and attach execution evidence once the verification pipeline is live.
            </p>
          </section>
        </aside>
      </div>

      {error ? <div className="rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</div> : null}
      {saveMessage ? <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-4 text-sm text-emerald-100">{saveMessage}</div> : null}
      {loading ? <div className="surface-panel px-6 py-6 text-sm text-slate-300">Loading test cases…</div> : null}
    </div>
  );
}
