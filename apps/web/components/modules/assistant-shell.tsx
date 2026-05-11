'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useEffect, useMemo, useState } from 'react';
import { appPath } from '@/lib/api/client';
import type { ApiError, ApiSuccess } from '@se-platform/shared-types';
import type { AssistantMessageRecord, ProjectDiagnosticRecord } from '@/lib/api/modules';

function formatModel(provider?: string, model?: string) {
  if (provider && model) {
    return `${provider}:${model}`;
  }

  if (model) {
    return model;
  }

  return null;
}

function formatUsd(value?: number | null) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'n/a';
  }

  return `$${value.toFixed(value >= 0.01 ? 4 : 6)}`;
}

function normalizeAssistantError(message: string) {
  const lower = message.toLowerCase();

  if (lower.includes('usage limit')) {
    return 'OpenAI Codex usage limit reached for this account. Refill or wait for quota reset, then retry.';
  }

  if (lower.includes('not connected')) {
    return 'OpenAI Codex OAuth is not connected. Reconnect the provider in Settings and retry.';
  }

  if (lower.includes('token data is unavailable')) {
    return 'OpenAI Codex OAuth token data is unavailable. Reconnect the provider in Settings and retry.';
  }

  if (lower.includes('runtime binary is not available')) {
    return 'The Codex runtime binary is unavailable on the server. Fix runtime setup and retry.';
  }

  return message;
}

type AssistantProjectContext = {
  projectId: string;
  project: {
    id: string;
    name: string;
    status: string;
    goals: string | null;
    objectives: string | null;
  };
  requirements: {
    total: number;
    analyzedCount: number;
    lowScoreCount: number;
    readyForReviewCount: number;
  };
  artifacts: {
    architectureCount: number;
    testCaseCount: number;
    riskCount: number;
    documentCount: number;
  };
  setAnalysis: {
    duplicateSignalCount: number;
    contradictionSignalCount: number;
    verificationGapCount: number;
  } | null;
};

type AssistantRuntimeState = {
  currentObjective: string | null;
  blockers: string[];
  nextMoves: string[];
} | null;

type AssistantCompactionSummary = {
  pendingWork: string[];
  blockers: string[];
  keyEntities: string[];
} | null;

type AssistantJobRecord = {
  id: string;
  status: string;
  provider: string | null;
  model: string | null;
  errorMessage: string | null;
  createdAt: string;
};

type AssistantWorkspacePayload = {
  projectContext: AssistantProjectContext | null;
  diagnostics: ProjectDiagnosticRecord[];
  runtimeState: AssistantRuntimeState;
  compactionSummary: AssistantCompactionSummary;
  recentJobs: AssistantJobRecord[];
};

type AssistantShortcut = {
  label: string;
  detail: string;
  href: Route;
  cta: string;
  tone: 'healthy' | 'watch' | 'needs-attention';
};

function projectModuleHref(projectId: string, moduleSegment: 'requirements' | 'verification' | 'risk' | 'architecture' | 'semp', focus?: string) {
  const pathname = `/${projectId}/${moduleSegment}`;
  const href = focus ? `${pathname}?focus=${encodeURIComponent(focus)}` : pathname;
  return href as Route;
}

function postureTone(status: 'healthy' | 'watch' | 'needs-attention') {
  if (status === 'healthy') {
    return 'border-emerald-400/20 bg-emerald-500/10 text-emerald-100';
  }

  if (status === 'watch') {
    return 'border-amber-400/20 bg-amber-500/10 text-amber-100';
  }

  return 'border-rose-400/20 bg-rose-500/10 text-rose-100';
}

function diagnosticTone(severity: ProjectDiagnosticRecord['severity']) {
  if (severity === 'error') {
    return 'text-rose-200';
  }

  if (severity === 'warning') {
    return 'text-amber-200';
  }

  return 'text-slate-300';
}

export function AssistantShell({ projectId }: { projectId: string }) {
  const [messages, setMessages] = useState<AssistantMessageRecord[]>([
    {
      id: 'assistant-seed',
      role: 'assistant',
      content: 'Project assistant is live. I will answer against current requirements, verification, risk, and diagnostic posture.',
      createdAt: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<AssistantWorkspacePayload | null>(null);

  useEffect(() => {
    void fetch(appPath(`/api/v1/projects/${projectId}/diagnostics`), { cache: 'no-store' })
      .then((response) => response.json())
      .then((payload: { data?: AssistantWorkspacePayload | null }) => {
        setWorkspace(payload.data ?? null);
      })
      .catch(() => {
        setWorkspace(null);
      });
  }, [projectId]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input.trim()) {
      return;
    }

    const userMessage: AssistantMessageRecord = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: input,
      createdAt: new Date().toISOString(),
    };

    setMessages((current) => [...current, userMessage]);
    setSending(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/assistant`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: input }),
      });
      const payload = (await response.json()) as ApiSuccess<Omit<AssistantMessageRecord, 'id'>> | ApiError;
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to send message');
      }

      setMessages((current) => [
        ...current,
        {
          id: `assistant-${Date.now()}`,
          role: payload.data.role,
          content: payload.data.content,
          createdAt: payload.data.createdAt,
          model: payload.data.model,
          provider: payload.data.provider,
          usage: payload.data.usage,
          estimatedCostUsd: payload.data.estimatedCostUsd,
        },
      ]);
      setInput('');
    } catch (submitError) {
      setError(normalizeAssistantError(submitError instanceof Error ? submitError.message : 'Failed to send message'));
    } finally {
      setSending(false);
    }
  }

  const stats = useMemo(
    () => ({
      totalMessages: messages.length,
      assistantMessages: messages.filter((message) => message.role === 'assistant').length,
      userMessages: messages.filter((message) => message.role === 'user').length,
      latestAssistantMessage: [...messages].reverse().find((message) => message.role === 'assistant') ?? null,
    }),
    [messages],
  );

  const diagnostics = useMemo(() => workspace?.diagnostics ?? [], [workspace?.diagnostics]);
  const projectContext = workspace?.projectContext ?? null;
  const runtimeState = workspace?.runtimeState ?? null;
  const compactionSummary = workspace?.compactionSummary ?? null;
  const recentJobs = workspace?.recentJobs ?? [];

  const openDiagnostics = diagnostics.filter((item) => item.severity !== 'info');
  const errorDiagnostics = diagnostics.filter((item) => item.severity === 'error');
  const warningDiagnostics = diagnostics.filter((item) => item.severity === 'warning');
  const failedJobs = recentJobs.filter((job) => job.status === 'FAILED');

  const postureCards = useMemo(() => {
    if (!projectContext) {
      return [];
    }

    const unanalyzedCount = Math.max(projectContext.requirements.total - projectContext.requirements.analyzedCount, 0);
    const verificationGapCount = projectContext.setAnalysis?.verificationGapCount ?? 0;
    const requirementsStatus: 'healthy' | 'watch' | 'needs-attention' =
      projectContext.requirements.total === 0 || projectContext.requirements.lowScoreCount > 0 || unanalyzedCount > 0
        ? 'needs-attention'
        : projectContext.requirements.readyForReviewCount > 0
          ? 'watch'
          : 'healthy';
    const verificationStatus: 'healthy' | 'watch' | 'needs-attention' =
      projectContext.artifacts.testCaseCount === 0 || verificationGapCount > 0
        ? 'needs-attention'
        : diagnostics.some((diagnostic) => diagnostic.id === 'traceability-verification-gaps')
          ? 'watch'
          : 'healthy';
    const riskStatus: 'healthy' | 'watch' | 'needs-attention' =
      projectContext.artifacts.riskCount === 0
        ? 'needs-attention'
        : diagnostics.some((diagnostic) => diagnostic.id === 'traceability-empty')
          ? 'watch'
          : 'healthy';
    const runtimeStatus: 'healthy' | 'watch' | 'needs-attention' =
      failedJobs.length > 0 || errorDiagnostics.length > 0
        ? 'needs-attention'
        : warningDiagnostics.length > 0 || (runtimeState?.blockers.length ?? 0) > 0
          ? 'watch'
          : 'healthy';

    return [
      {
        label: 'Requirements',
        status: requirementsStatus,
        headline: `${projectContext.requirements.analyzedCount}/${projectContext.requirements.total} analyzed`,
        detail: `${projectContext.requirements.lowScoreCount} low score · ${unanalyzedCount} unanalyzed · ${projectContext.requirements.readyForReviewCount} ready`,
        href: projectModuleHref(projectId, 'requirements', 'requirements-attention'),
        cta: requirementsStatus === 'healthy' ? 'Open workbench' : 'Review requirements',
      },
      {
        label: 'Verification',
        status: verificationStatus,
        headline: `${projectContext.artifacts.testCaseCount} test cases`,
        detail: `${verificationGapCount} verification gaps · ${projectContext.artifacts.architectureCount} architecture items`,
        href: projectModuleHref(projectId, 'verification', 'verification-gaps'),
        cta: verificationStatus === 'healthy' ? 'Open verification' : 'Close gaps',
      },
      {
        label: 'Risk',
        status: riskStatus,
        headline: `${projectContext.artifacts.riskCount} risks tracked`,
        detail: `${projectContext.setAnalysis?.duplicateSignalCount ?? 0} duplicate signals · ${projectContext.setAnalysis?.contradictionSignalCount ?? 0} contradictions`,
        href: projectModuleHref(projectId, 'risk', 'risk-posture'),
        cta: riskStatus === 'healthy' ? 'Open risk register' : 'Capture risks',
      },
      {
        label: 'Diagnostics',
        status: runtimeStatus,
        headline: `${errorDiagnostics.length} errors · ${warningDiagnostics.length} warnings`,
        detail: `${failedJobs.length} failed jobs · ${(runtimeState?.blockers.length ?? 0)} blockers`,
        href: projectModuleHref(projectId, 'semp', 'runtime-diagnostics'),
        cta: runtimeStatus === 'healthy' ? 'Open SEMP' : 'Review runtime plan',
      },
    ];
  }, [diagnostics, errorDiagnostics.length, failedJobs.length, projectContext, projectId, runtimeState?.blockers.length, warningDiagnostics.length]);

  const actionShortcuts = useMemo<AssistantShortcut[]>(() => {
    if (!projectContext) {
      return [];
    }

    const actions: AssistantShortcut[] = [];
    const unanalyzedCount = Math.max(projectContext.requirements.total - projectContext.requirements.analyzedCount, 0);
    const verificationGapCount = projectContext.setAnalysis?.verificationGapCount ?? 0;
    const missingObjective = !runtimeState?.currentObjective && !projectContext.project.objectives;

    if (projectContext.requirements.lowScoreCount > 0 || unanalyzedCount > 0) {
      actions.push({
        label: 'Requirements attention queue',
        detail: `${projectContext.requirements.lowScoreCount} low-score requirements and ${unanalyzedCount} unanalyzed items are holding posture down.`,
        href: projectModuleHref(projectId, 'requirements', 'requirements-attention'),
        cta: 'Open requirements',
        tone: 'needs-attention',
      });
    }

    if (verificationGapCount > 0 || projectContext.artifacts.testCaseCount === 0) {
      actions.push({
        label: 'Verification gap review',
        detail: `${verificationGapCount} known verification gaps with ${projectContext.artifacts.testCaseCount} test cases on record.`,
        href: projectModuleHref(projectId, 'verification', 'verification-gaps'),
        cta: 'Open verification',
        tone: verificationGapCount > 0 ? 'needs-attention' : 'watch',
      });
    }

    if (projectContext.artifacts.riskCount === 0 || diagnostics.some((diagnostic) => diagnostic.id === 'traceability-empty')) {
      actions.push({
        label: 'Risk capture',
        detail:
          projectContext.artifacts.riskCount === 0
            ? 'No risks are logged yet. Capture the initial hazards and mitigations before posture drifts.'
            : 'Traceability is incomplete. Close the loop between requirements and mitigations in the risk register.',
        href: projectModuleHref(projectId, 'risk', 'risk-posture'),
        cta: 'Open risk register',
        tone: projectContext.artifacts.riskCount === 0 ? 'needs-attention' : 'watch',
      });
    }

    if (projectContext.artifacts.architectureCount === 0 && projectContext.requirements.total > 0) {
      actions.push({
        label: 'Architecture baseline',
        detail: 'Requirements exist without architecture artifacts. Create the first structure before verification coverage sprawls.',
        href: projectModuleHref(projectId, 'architecture', 'baseline'),
        cta: 'Open architecture',
        tone: 'watch',
      });
    }

    if (missingObjective) {
      actions.push({
        label: 'Execution plan',
        detail: 'No current objective is recorded. Set the plan and decision framing in SEMP so the assistant has a stronger operating context.',
        href: projectModuleHref(projectId, 'semp', 'planning'),
        cta: 'Open SEMP',
        tone: 'watch',
      });
    }

    return actions.slice(0, 4);
  }, [diagnostics, projectContext, projectId, runtimeState?.currentObjective]);

  const quickActions = useMemo(() => {
    if (!projectContext) {
      return ['Summarize the current project posture.'];
    }

    const prompts = [
      'Summarize the current project posture across requirements, verification, risk, and diagnostics.',
    ];

    if (projectContext.requirements.lowScoreCount > 0 || projectContext.requirements.analyzedCount < projectContext.requirements.total) {
      prompts.push('Tell me which requirements need attention first and why.');
    }

    if ((projectContext.setAnalysis?.verificationGapCount ?? 0) > 0 || projectContext.artifacts.testCaseCount === 0) {
      prompts.push('Turn the current verification gaps into a prioritized test strategy.');
    }

    if (projectContext.artifacts.riskCount === 0) {
      prompts.push('Recommend the first risks we should capture for this project.');
    }

    if (openDiagnostics.length > 0) {
      prompts.push('Explain the top diagnostics, likely root causes, and the next 3 fixes.');
    }

    if (runtimeState?.currentObjective) {
      prompts.push(`Given the current objective, what should we do next?`);
    }

    return prompts.slice(0, 5);
  }, [openDiagnostics.length, projectContext, runtimeState?.currentObjective]);

  return (
    <div className="space-y-6 text-slate-100">
      <section className="surface-panel overflow-hidden">
        <div className="flex flex-col gap-6 px-6 py-7 xl:flex-row xl:items-end xl:justify-between xl:px-8">
          <div className="max-w-3xl space-y-3">
            <p className="surface-label">Assistant workspace</p>
            <h1 className="surface-title">Project assistant</h1>
            <p className="surface-subtitle max-w-2xl">
              Use the live project posture instead of a blank chat. Requirements, verification, risk, diagnostics, and runtime state stay visible while you work.
            </p>
          </div>
          <div className="rounded-3xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-300">
            <div>Project {projectContext?.project.name ?? `${projectId.slice(0, 8)}…`}</div>
            <div>Status {projectContext?.project.status ?? 'unknown'}</div>
            <div>Objective {runtimeState?.currentObjective ?? 'not set'}</div>
          </div>
        </div>
      </section>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {postureCards.map((card) => (
          <div key={card.label} className={`rounded-[1.5rem] border px-4 py-4 ${postureTone(card.status)}`}>
            <p className="text-xs uppercase tracking-[0.18em] opacity-80">{card.label}</p>
            <p className="mt-2 text-2xl font-semibold text-white">{card.headline}</p>
            <p className="mt-2 text-sm leading-6 opacity-90">{card.detail}</p>
            <Link
              href={card.href}
              className="mt-4 inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium uppercase tracking-[0.16em] text-white transition hover:border-cyan-300/40 hover:bg-cyan-400/15"
            >
              {card.cta}
            </Link>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1.1fr)_340px]">
        <aside className="space-y-4">
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Jump into work</p>
            <div className="mt-4 space-y-3">
              {actionShortcuts.length === 0 ? <p className="text-sm text-slate-400">No urgent module handoffs right now.</p> : null}
              {actionShortcuts.map((action) => (
                <div key={action.label} className={`rounded-[1.25rem] border p-4 ${postureTone(action.tone)}`}>
                  <p className="text-sm font-semibold text-white">{action.label}</p>
                  <p className="mt-2 text-sm leading-6 opacity-90">{action.detail}</p>
                  <Link
                    href={action.href}
                    className="mt-4 inline-flex items-center rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium uppercase tracking-[0.16em] text-white transition hover:border-cyan-300/40 hover:bg-cyan-400/15"
                  >
                    {action.cta}
                  </Link>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Quick actions</p>
            <div className="mt-4 flex flex-col gap-2">
              {quickActions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => setInput(prompt)}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-3 text-left text-sm leading-6 text-slate-200 transition hover:border-cyan-300/30 hover:bg-cyan-400/10"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </section>

          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Operational state</p>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Current objective</p>
                <p className="mt-2 text-white">{runtimeState?.currentObjective ?? 'No active objective recorded.'}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Blockers</p>
                <ul className="mt-2 space-y-2">
                  {(runtimeState?.blockers?.length ? runtimeState.blockers : compactionSummary?.blockers?.length ? compactionSummary.blockers : ['No blockers recorded.']).map((item) => (
                    <li key={item} className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">{item}</li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">Next moves</p>
                <ul className="mt-2 space-y-2">
                  {(runtimeState?.nextMoves?.length ? runtimeState.nextMoves : compactionSummary?.pendingWork?.length ? compactionSummary.pendingWork : ['No next moves recorded.']).slice(0, 4).map((item) => (
                    <li key={item} className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </aside>

        <section className="surface-panel overflow-hidden">
          <div className="border-b border-white/10 px-6 py-4">
            <p className="surface-label">Conversation</p>
            <h2 className="mt-2 text-xl font-semibold text-white">Project thread</h2>
          </div>
          <div className="space-y-4 px-6 py-6">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`rounded-[1.25rem] border p-4 ${
                  message.role === 'assistant'
                    ? 'border-white/10 bg-white/[0.04] text-slate-200'
                    : 'border-cyan-400/20 bg-cyan-400/10 text-cyan-50'
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.18em] text-slate-400">
                  <span>{message.role}</span>
                  {message.role === 'assistant' && formatModel(message.provider, message.model) ? (
                    <span className="rounded-full border border-white/10 px-2 py-1 normal-case tracking-normal text-slate-300">
                      {formatModel(message.provider, message.model)}
                    </span>
                  ) : null}
                </div>
                <p className="whitespace-pre-wrap text-sm leading-7">{message.content}</p>
                {message.role === 'assistant' && (message.usage || typeof message.estimatedCostUsd === 'number') ? (
                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-400">
                    <span className="rounded-full border border-white/10 px-2 py-1">Cost {formatUsd(message.estimatedCostUsd)}</span>
                    <span className="rounded-full border border-white/10 px-2 py-1">In {message.usage?.input ?? 'n/a'}</span>
                    <span className="rounded-full border border-white/10 px-2 py-1">Out {message.usage?.output ?? 'n/a'}</span>
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          {error ? <div className="mx-6 mb-0 rounded-2xl border border-rose-400/20 bg-rose-500/10 p-4 text-sm text-rose-100">{error}</div> : null}

          <form onSubmit={handleSubmit} className="border-t border-white/10 px-6 py-5">
            <div className="flex flex-col gap-3 md:flex-row">
              <input
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Ask about project posture, next steps, diagnostics, or implementation priorities"
                className="flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-300/40"
              />
              <button
                type="submit"
                disabled={sending}
                className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </form>
        </section>

        <aside className="space-y-4">
          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Project context</p>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              <div>Total messages: {stats.totalMessages}</div>
              <div>Open diagnostics: {openDiagnostics.length}</div>
              <div>Documents: {projectContext?.artifacts.documentCount ?? 0}</div>
              <div>Runtime model: {formatModel(stats.latestAssistantMessage?.provider, stats.latestAssistantMessage?.model) ?? 'pending'}</div>
              <div>Estimated cost: {formatUsd(stats.latestAssistantMessage?.estimatedCostUsd)}</div>
            </div>
          </section>

          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Top diagnostics</p>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              {diagnostics.length === 0 ? <p>No diagnostics loaded.</p> : null}
              {diagnostics.slice(0, 5).map((diagnostic) => (
                <div key={diagnostic.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs uppercase tracking-[0.18em] text-slate-400">{diagnostic.category}</span>
                    <span className={`text-xs ${diagnosticTone(diagnostic.severity)}`}>{diagnostic.severity}</span>
                  </div>
                  <p className="mt-2 font-medium text-white">{diagnostic.title}</p>
                  <p className="mt-2 leading-6 text-slate-300">{diagnostic.message}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="surface-panel px-5 py-5">
            <p className="surface-label">Recent runtime jobs</p>
            <div className="mt-4 space-y-3 text-sm text-slate-300">
              {recentJobs.length === 0 ? <p>No recent jobs.</p> : null}
              {recentJobs.slice(0, 4).map((job) => (
                <div key={job.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-white">{job.status}</span>
                    <span className="text-xs text-slate-500">{formatModel(job.provider ?? undefined, job.model ?? undefined) ?? 'n/a'}</span>
                  </div>
                  {job.errorMessage ? <p className="mt-2 leading-6 text-rose-100">{job.errorMessage}</p> : null}
                </div>
              ))}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
