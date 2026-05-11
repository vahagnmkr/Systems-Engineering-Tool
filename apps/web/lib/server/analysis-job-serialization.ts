const ANALYSIS_JOB_MAX_ATTEMPTS = 3;

type SerializableJob = {
  id: string;
  projectId: string;
  requirementId: string | null;
  architectureId?: string | null;
  architectureVersionId?: string | null;
  jobType: string;
  status: string;
  provider: string | null;
  model: string | null;
  attempts: number;
  errorMessage: string | null;
  resultJson?: unknown;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
};

function toIsoString(value: Date) {
  return value.toISOString();
}

function toDurationSeconds(start: Date | null, end: Date | null) {
  if (!start || !end) {
    return null;
  }

  return Number(((end.getTime() - start.getTime()) / 1000).toFixed(3));
}

function buildAnalysisProgress(job: SerializableJob, classification: ReturnType<typeof classifyAnalysisJobOutcome>) {
  if (job.status === 'SUCCEEDED') {
    return {
      percent: 100,
      stage: 'completed',
      label: 'Analysis complete',
      detail: job.provider && job.model ? `${job.provider}:${job.model}` : 'Analysis completed successfully',
    };
  }

  if (job.status === 'FAILED') {
    return {
      percent: 100,
      stage: 'failed',
      label:
        classification === 'provider_error'
          ? 'Analysis failed at provider stage'
          : classification === 'serialized_wait'
            ? 'Analysis delayed'
            : 'Analysis failed',
      detail: job.errorMessage ?? 'The analysis worker returned an error.',
    };
  }

  if (job.status === 'RUNNING') {
    const elapsedMs = job.startedAt ? Math.max(0, Date.now() - job.startedAt.getTime()) : 0;
    const percent = Math.min(95, Math.max(job.model ? 30 : 15, Math.round((elapsedMs / 15000) * 75) + 20));

    return {
      percent,
      stage: job.model ? 'analyzing' : 'starting',
      label: job.model ? 'Analyzing requirement' : 'Starting analysis',
      detail: job.provider && job.model ? `${job.provider}:${job.model}` : 'Selecting AI model…',
    };
  }

  return {
    percent: classification === 'serialized_wait' ? 3 : 8,
    stage: classification === 'serialized_wait' ? 'waiting' : 'queued',
    label: classification === 'serialized_wait' ? 'Waiting for earlier analysis job' : 'Queued for analysis',
    detail:
      classification === 'serialized_wait'
        ? job.errorMessage ?? 'Queued behind an earlier analysis job for this requirement.'
        : 'Waiting for the analysis worker to start.',
  };
}

export function classifyAnalysisJobOutcome(job: {
  status: string;
  errorMessage: string | null;
  attempts: number;
}) {
  if (job.status === 'SUCCEEDED') {
    return 'succeeded';
  }

  const message = (job.errorMessage ?? '').toLowerCase();

  if (message.includes('superseded by requirement version')) {
    return 'superseded';
  }

  if (message.includes('duplicate analysis job')) {
    return 'duplicate';
  }

  if (message.includes('waiting for earlier analysis job')) {
    return 'serialized_wait';
  }

  if (message.includes('no connected ai providers found') || message.includes('provider')) {
    return 'provider_error';
  }

  if (job.status === 'FAILED' && job.attempts >= ANALYSIS_JOB_MAX_ATTEMPTS) {
    return 'terminal_failure';
  }

  if (job.status === 'FAILED') {
    return 'failed';
  }

  if (job.status === 'RUNNING') {
    return 'running';
  }

  return 'queued';
}

export function serializeAnalysisJob(job: SerializableJob) {
  const queueSeconds = toDurationSeconds(job.createdAt, job.startedAt);
  const runSeconds = toDurationSeconds(job.startedAt, job.completedAt);
  const totalSeconds = toDurationSeconds(job.createdAt, job.completedAt);
  const classification = classifyAnalysisJobOutcome(job);
  const progress = buildAnalysisProgress(job, classification);
  const usage =
    job.resultJson && typeof job.resultJson === 'object' && 'usage' in (job.resultJson as Record<string, unknown>)
      ? ((job.resultJson as Record<string, unknown>).usage ?? null)
      : null;
  const estimatedCostUsd =
    job.resultJson && typeof job.resultJson === 'object' && 'estimatedCostUsd' in (job.resultJson as Record<string, unknown>)
      ? Number((job.resultJson as Record<string, unknown>).estimatedCostUsd ?? null)
      : null;

  return {
    id: job.id,
    projectId: job.projectId,
    requirementId: job.requirementId,
    architectureId: job.architectureId ?? null,
    architectureVersionId: job.architectureVersionId ?? null,
    jobType: job.jobType,
    status: job.status,
    classification,
    provider: job.provider,
    model: job.model,
    attempts: job.attempts,
    attemptsRemaining: Math.max(0, ANALYSIS_JOB_MAX_ATTEMPTS - job.attempts),
    retryEligible: job.status !== 'SUCCEEDED' && job.attempts < ANALYSIS_JOB_MAX_ATTEMPTS,
    isActive: job.status === 'QUEUED' || job.status === 'RUNNING',
    errorMessage: job.errorMessage,
    progress,
    usage,
    estimatedCostUsd: Number.isFinite(estimatedCostUsd) ? estimatedCostUsd : null,
    createdAt: toIsoString(job.createdAt),
    startedAt: job.startedAt ? toIsoString(job.startedAt) : null,
    completedAt: job.completedAt ? toIsoString(job.completedAt) : null,
    queueSeconds,
    runSeconds,
    totalSeconds,
  };
}

export function summarizeSerializedJobs(
  jobs: Array<ReturnType<typeof serializeAnalysisJob>>,
) {
  return {
    activeCount: jobs.filter((job) => job.isActive).length,
    failedCount: jobs.filter((job) => job.status === 'FAILED').length,
    succeededCount: jobs.filter((job) => job.status === 'SUCCEEDED').length,
  };
}
