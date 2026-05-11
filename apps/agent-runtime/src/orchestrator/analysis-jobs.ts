import { prisma } from '@se-platform/database';
import { analyzeRequirementCompact, getRequirementAnalyzerWarmState } from './requirement-analyzer';
import { scheduleLatestRequirementSetAnalysis } from '../agents/requirements/set-intelligence-persistence';
import { getRuntimeActionDefinition } from '../actions/registry';
import { publishRuntimeEvent } from '../events/bus';
import type { RuntimeProgressSnapshot } from '../events/types';
import { runPostExecutionHooks, runPreExecutionHooks } from '../hooks';
import type { TokenUsage } from '../providers';

const ANALYSIS_JOB_STALE_MS = 5 * 60 * 1000;
const ANALYSIS_JOB_MAX_ATTEMPTS = 3;
const ANALYSIS_JOB_POLL_MS = (() => {
  const configured = Number.parseInt(process.env.ANALYSIS_JOB_POLL_MS ?? '250', 10);
  return Number.isFinite(configured) && configured >= 100 ? configured : 250;
})();
const ANALYSIS_JOB_MIN_CONCURRENCY = (() => {
  const configured = Number.parseInt(process.env.ANALYSIS_JOB_MIN_CONCURRENCY ?? '4', 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 4;
})();
const ANALYSIS_JOB_MAX_CONCURRENCY = (() => {
  const configured = Number.parseInt(process.env.ANALYSIS_JOB_CONCURRENCY ?? process.env.ANALYSIS_JOB_MAX_CONCURRENCY ?? '8', 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 8;
})();
const ANALYSIS_JOB_TARGET_RUN_MS = (() => {
  const configured = Number.parseInt(process.env.ANALYSIS_JOB_TARGET_RUN_MS ?? '4000', 10);
  return Number.isFinite(configured) && configured >= 1000 ? configured : 4000;
})();
const ANALYSIS_JOB_BACKOFF_RUN_MS = (() => {
  const configured = Number.parseInt(process.env.ANALYSIS_JOB_BACKOFF_RUN_MS ?? '7000', 10);
  return Number.isFinite(configured) && configured >= ANALYSIS_JOB_TARGET_RUN_MS
    ? configured
    : 7000;
})();
const ANALYSIS_JOB_ADAPTIVE_WINDOW = (() => {
  const configured = Number.parseInt(process.env.ANALYSIS_JOB_ADAPTIVE_WINDOW ?? '12', 10);
  return Number.isFinite(configured) && configured >= 4 ? configured : 12;
})();

const normalizedMinConcurrency = Math.max(1, Math.min(ANALYSIS_JOB_MIN_CONCURRENCY, ANALYSIS_JOB_MAX_CONCURRENCY));
const normalizedMaxConcurrency = Math.max(normalizedMinConcurrency, ANALYSIS_JOB_MAX_CONCURRENCY);
const REQUIREMENT_ANALYSIS_ACTION = getRuntimeActionDefinition('requirement.analysis');

let currentAnalysisConcurrency = normalizedMaxConcurrency;
const recentJobOutcomes: Array<{ runMs: number | null; success: boolean }> = [];
let currentInFlightJobs = 0;

let workerTimer: NodeJS.Timeout | null = null;
let workerTickInFlight = false;

function emitJobEvent(input: {
  kind: 'job.queued' | 'job.started' | 'job.model_selected' | 'job.progress' | 'job.warning' | 'job.failed' | 'job.completed';
  projectId: string;
  jobId: string;
  requirementId?: string | null;
  provider?: string | null;
  model?: string | null;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  progress?: RuntimeProgressSnapshot;
  message?: string | null;
  error?: string | null;
  usage?: TokenUsage | null;
  estimatedCostUsd?: number | null;
}) {
  publishRuntimeEvent({
    kind: input.kind,
    actionType: REQUIREMENT_ANALYSIS_ACTION.id,
    projectId: input.projectId,
    jobId: input.jobId,
    requirementId: input.requirementId ?? null,
    provider: input.provider ?? null,
    model: input.model ?? null,
    status: input.status,
    progress: input.progress,
    message: input.message ?? null,
    error: input.error ?? null,
    usage: input.usage ?? null,
    estimatedCostUsd: input.estimatedCostUsd ?? null,
  });
}

function recordJobOutcome(runMs: number | null, success: boolean) {
  recentJobOutcomes.push({ runMs, success });
  if (recentJobOutcomes.length > ANALYSIS_JOB_ADAPTIVE_WINDOW) {
    recentJobOutcomes.splice(0, recentJobOutcomes.length - ANALYSIS_JOB_ADAPTIVE_WINDOW);
  }

  const recentFailures = recentJobOutcomes.filter((outcome) => !outcome.success).length;
  const successfulRuns = recentJobOutcomes
    .filter((outcome) => outcome.success && typeof outcome.runMs === 'number')
    .map((outcome) => outcome.runMs as number);
  const averageRunMs =
    successfulRuns.length > 0
      ? successfulRuns.reduce((sum, value) => sum + value, 0) / successfulRuns.length
      : null;
  const slowSpike = successfulRuns.some((value) => value >= ANALYSIS_JOB_BACKOFF_RUN_MS);

  const previousConcurrency = currentAnalysisConcurrency;

  if (recentFailures > 0 || slowSpike || (averageRunMs !== null && averageRunMs > ANALYSIS_JOB_BACKOFF_RUN_MS)) {
    currentAnalysisConcurrency = Math.max(normalizedMinConcurrency, currentAnalysisConcurrency - 1);
  } else if (
    recentJobOutcomes.length >= Math.min(4, ANALYSIS_JOB_ADAPTIVE_WINDOW) &&
    averageRunMs !== null &&
    averageRunMs <= ANALYSIS_JOB_TARGET_RUN_MS
  ) {
    currentAnalysisConcurrency = Math.min(normalizedMaxConcurrency, currentAnalysisConcurrency + 1);
  }

  if (currentAnalysisConcurrency !== previousConcurrency) {
    console.info('[requirements-analysis] adaptive-concurrency', {
      previousConcurrency,
      currentAnalysisConcurrency,
      recentFailures,
      averageRunMs,
      windowSize: recentJobOutcomes.length,
    });
  }
}

function getRecentJobOutcomeSummary() {
  const successfulRuns = recentJobOutcomes
    .filter((outcome) => outcome.success && typeof outcome.runMs === 'number')
    .map((outcome) => outcome.runMs as number);

  return {
    windowSize: recentJobOutcomes.length,
    successCount: recentJobOutcomes.filter((outcome) => outcome.success).length,
    failureCount: recentJobOutcomes.filter((outcome) => !outcome.success).length,
    averageRunMs:
      successfulRuns.length > 0
        ? Math.round(successfulRuns.reduce((sum, value) => sum + value, 0) / successfulRuns.length)
        : null,
    maxRunMs: successfulRuns.length > 0 ? Math.max(...successfulRuns) : null,
  };
}

export async function getAnalysisJobWorkerState() {
  const [queuedCount, runningCount, failedCount] = await Promise.all([
    prisma.analysisJob.count({
      where: {
        jobType: 'REQUIREMENT_ANALYSIS',
        status: 'QUEUED',
      },
    }),
    prisma.analysisJob.count({
      where: {
        jobType: 'REQUIREMENT_ANALYSIS',
        status: 'RUNNING',
      },
    }),
    prisma.analysisJob.count({
      where: {
        jobType: 'REQUIREMENT_ANALYSIS',
        status: 'FAILED',
      },
    }),
  ]);

  return {
    pollMs: ANALYSIS_JOB_POLL_MS,
    currentConcurrency: currentAnalysisConcurrency,
    minConcurrency: normalizedMinConcurrency,
    maxConcurrency: normalizedMaxConcurrency,
    targetRunMs: ANALYSIS_JOB_TARGET_RUN_MS,
    backoffRunMs: ANALYSIS_JOB_BACKOFF_RUN_MS,
    adaptiveWindow: ANALYSIS_JOB_ADAPTIVE_WINDOW,
    tickInFlight: workerTickInFlight,
    inFlightJobs: currentInFlightJobs,
    queue: {
      queuedCount,
      runningCount,
      failedCount,
    },
    recent: getRecentJobOutcomeSummary(),
  };
}

async function claimRequirementAnalysisJobs(limit: number) {
  if (limit <= 0) {
    return [];
  }

  const staleCutoff = new Date(Date.now() - ANALYSIS_JOB_STALE_MS);
  const claimedRows = await prisma.$queryRaw<Array<{ id: string }>>`
    WITH picked AS (
      SELECT job.id
      FROM "analysis_jobs" AS job
      WHERE job."jobType" = 'REQUIREMENT_ANALYSIS'
        AND job.attempts < ${ANALYSIS_JOB_MAX_ATTEMPTS}
        AND (
          job.status = 'QUEUED'
          OR (job.status = 'RUNNING' AND job."startedAt" < ${staleCutoff})
        )
        AND NOT EXISTS (
          SELECT 1
          FROM "analysis_jobs" AS blocker
          WHERE blocker."jobType" = 'REQUIREMENT_ANALYSIS'
            AND blocker.id <> job.id
            AND blocker."requirementId" IS NOT DISTINCT FROM job."requirementId"
            AND (
              (blocker.status = 'RUNNING' AND blocker."startedAt" >= ${staleCutoff})
              OR (
                (
                  blocker.status = 'QUEUED'
                  OR (blocker.status = 'RUNNING' AND blocker."startedAt" < ${staleCutoff})
                )
                AND (
                  blocker."createdAt" < job."createdAt"
                  OR (blocker."createdAt" = job."createdAt" AND blocker.id < job.id)
                )
              )
            )
        )
      ORDER BY job."createdAt" ASC, job.id ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "analysis_jobs" AS job
    SET status = 'RUNNING',
        attempts = job.attempts + 1,
        "startedAt" = NOW(),
        "completedAt" = NULL,
        "errorMessage" = NULL
    FROM picked
    WHERE job.id = picked.id
    RETURNING job.id
  `;

  if (claimedRows.length === 0) {
    return [];
  }

  const claimedJobs = await prisma.analysisJob.findMany({
    where: {
      id: {
        in: claimedRows.map((row) => row.id),
      },
    },
  });

  const claimedById = new Map(claimedJobs.map((job) => [job.id, job]));
  return claimedRows
    .map((row) => claimedById.get(row.id))
    .filter((job): job is NonNullable<typeof job> => Boolean(job));
}

async function markJobFailed(jobId: string, message: string) {
  await prisma.analysisJob.update({
    where: { id: jobId },
    data: {
      status: 'FAILED',
      errorMessage: message,
      completedAt: new Date(),
    },
  });
}

async function rescheduleJob(jobId: string, message: string) {
  await prisma.analysisJob.update({
    where: { id: jobId },
    data: {
      status: 'QUEUED',
      errorMessage: message,
      startedAt: null,
      completedAt: null,
    },
  });
}

async function processRequirementAnalysisJob(jobId: string) {
  const staleCutoff = new Date(Date.now() - ANALYSIS_JOB_STALE_MS);
  const job = await prisma.analysisJob.findUnique({ where: { id: jobId } });
  if (!job) {
    return;
  }

  const runStartedAtMs = Date.now();

  if (!job.requirementId) {
    await markJobFailed(job.id, 'Requirement analysis job is missing requirementId');
    emitJobEvent({
      kind: 'job.failed',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: null,
      status: 'FAILED',
      progress: {
        percent: 100,
        stage: 'failed',
        label: 'Analysis failed',
        detail: 'Requirement analysis job is missing requirementId',
      },
      error: 'Requirement analysis job is missing requirementId',
    });
    return;
  }

  const requirement = await prisma.requirement.findUnique({
    where: { id: job.requirementId },
    include: {
      project: {
        select: {
          id: true,
          workspaceId: true,
          goals: true,
          objectives: true,
        },
      },
    },
  });

  if (!requirement) {
    await markJobFailed(job.id, 'Requirement not found for queued analysis job');
    emitJobEvent({
      kind: 'job.failed',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: job.requirementId,
      status: 'FAILED',
      progress: {
        percent: 100,
        stage: 'failed',
        label: 'Analysis failed',
        detail: 'Requirement not found for queued analysis job',
      },
      error: 'Requirement not found for queued analysis job',
    });
    return;
  }

  const analysisUserId = job.requestedByUserId ?? requirement.ownerId;
  if (!analysisUserId) {
    await markJobFailed(job.id, 'Requirement analysis job is missing an owning/requesting user');
    emitJobEvent({
      kind: 'job.failed',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      status: 'FAILED',
      progress: {
        percent: 100,
        stage: 'failed',
        label: 'Analysis failed',
        detail: 'Requirement analysis job is missing an owning/requesting user',
      },
      error: 'Requirement analysis job is missing an owning/requesting user',
    });
    return;
  }

  await runPreExecutionHooks({
    actionType: REQUIREMENT_ANALYSIS_ACTION.id,
    projectId: job.projectId,
    jobId: job.id,
    requirementId: job.requirementId,
    requestedByUserId: analysisUserId,
    metadata: {
      attempts: job.attempts,
    },
  });

  const queuedRequirementVersion =
    job.resultJson && typeof job.resultJson === 'object' && 'requirementVersion' in job.resultJson
      ? Number((job.resultJson as { requirementVersion?: unknown }).requirementVersion)
      : null;

  if (
    queuedRequirementVersion !== null &&
    Number.isFinite(queuedRequirementVersion) &&
    requirement.version !== queuedRequirementVersion
  ) {
    await markJobFailed(
      job.id,
      `Superseded by requirement version ${requirement.version} before analysis started`,
    );
    emitJobEvent({
      kind: 'job.failed',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      status: 'FAILED',
      progress: {
        percent: 100,
        stage: 'failed',
        label: 'Analysis superseded',
        detail: `Superseded by requirement version ${requirement.version} before analysis started`,
      },
      error: `Superseded by requirement version ${requirement.version} before analysis started`,
    });
    return;
  }

  if (queuedRequirementVersion !== null && Number.isFinite(queuedRequirementVersion)) {
    const alreadySucceeded = await prisma.analysisJob.findFirst({
      where: {
        id: { not: job.id },
        jobType: 'REQUIREMENT_ANALYSIS',
        requirementId: requirement.id,
        status: 'SUCCEEDED',
        resultJson: {
          equals: { requirementVersion: queuedRequirementVersion },
        },
      },
      select: { id: true },
    });

    if (alreadySucceeded) {
      await markJobFailed(
        job.id,
        `Duplicate analysis job for requirement version ${queuedRequirementVersion}`,
      );
      return;
    }

    const blockingJob = await prisma.analysisJob.findFirst({
      where: {
        id: { not: job.id },
        jobType: 'REQUIREMENT_ANALYSIS',
        requirementId: requirement.id,
        OR: [
          { status: 'QUEUED' },
          {
            status: 'RUNNING',
            startedAt: {
              gte: staleCutoff,
            },
          },
        ],
        createdAt: {
          lt: job.createdAt,
        },
      },
      select: { id: true },
    });

    if (blockingJob) {
      await rescheduleJob(job.id, 'Waiting for earlier analysis job for this requirement');
      emitJobEvent({
        kind: 'job.warning',
        projectId: job.projectId,
        jobId: job.id,
        requirementId: requirement.id,
        status: 'QUEUED',
        progress: {
          percent: 3,
          stage: 'waiting',
          label: 'Waiting for earlier analysis job',
          detail: 'Queued behind an earlier analysis job for this requirement.',
        },
        message: 'Waiting for earlier analysis job for this requirement',
      });
      return;
    }
  }

  emitJobEvent({
    kind: 'job.started',
    projectId: job.projectId,
    jobId: job.id,
    requirementId: requirement.id,
    status: 'RUNNING',
    progress: {
      percent: 15,
      stage: 'starting',
      label: 'Starting analysis',
      detail: 'Preparing requirement context and provider selection.',
    },
    message: 'Requirement analysis started',
  });

  try {
    const analyzerReadiness = await getRequirementAnalyzerWarmState();
    const selectedProvider = analyzerReadiness.provider ?? 'openai';
    const selectedModel = analyzerReadiness.model ?? 'gpt-5.4';

    await prisma.analysisJob.update({
      where: { id: job.id },
      data: {
        provider: selectedProvider,
        model: selectedModel,
      },
    });

    emitJobEvent({
      kind: 'job.model_selected',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      provider: selectedProvider,
      model: selectedModel,
      status: 'RUNNING',
      progress: {
        percent: 35,
        stage: 'analyzing',
        label: 'Analyzing requirement',
        detail: `${selectedProvider}:${selectedModel}`,
      },
      message: `Using ${selectedProvider}:${selectedModel}`,
    });

    const analysis = await analyzeRequirementCompact({
      projectId: requirement.projectId,
      requirementId: requirement.id,
      userId: analysisUserId,
    });

    emitJobEvent({
      kind: 'job.progress',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      provider: analysis.provider,
      model: analysis.model,
      status: 'RUNNING',
      progress: {
        percent: 85,
        stage: 'analyzing',
        label: 'Persisting analysis results',
        detail: 'Saving requirement analysis, score, and project events.',
      },
      message: 'Persisting analysis results',
    });

    const latestRequirement = await prisma.requirement.findUnique({
      where: { id: requirement.id },
      select: { version: true },
    });

    if (!latestRequirement) {
      await markJobFailed(job.id, 'Requirement disappeared during analysis');
      return;
    }

    if (
      queuedRequirementVersion !== null &&
      Number.isFinite(queuedRequirementVersion) &&
      latestRequirement.version !== queuedRequirementVersion
    ) {
      await markJobFailed(
        job.id,
        `Superseded by requirement version ${latestRequirement.version} during analysis`,
      );
      recordJobOutcome(Date.now() - runStartedAtMs, false);
      return;
    }

    const latestAnalysisNumber = await prisma.requirementAnalysis.count({
      where: { requirementId: requirement.id },
    });

    await prisma.requirementAnalysis.create({
      data: {
        requirementId: requirement.id,
        projectId: requirement.projectId,
        score: analysis.overall_score,
        scoreBreakdown: analysis,
        explanation: '',
        suggestedRewrite: analysis.suggested_rewrite ?? '',
        model: analysis.model,
        provider: analysis.provider,
        analysisNumber: latestAnalysisNumber + 1,
      },
    });

    await prisma.requirement.update({
      where: { id: requirement.id },
      data: {
        score: analysis.overall_score,
        scoreBreakdown: analysis,
        suggestedRewrite: analysis.suggested_rewrite,
        lifecycleState: 'READY_FOR_REVIEW',
        analysisCount: {
          increment: 1,
        },
      },
    });

    await prisma.analysisJob.update({
      where: { id: job.id },
      data: {
        workspaceId: requirement.project.workspaceId,
        projectId: requirement.projectId,
        requirementId: requirement.id,
        status: 'SUCCEEDED',
        provider: analysis.provider,
        model: analysis.model,
        resultJson: analysis,
        completedAt: new Date(),
      },
    });

    await runPostExecutionHooks({
      actionType: REQUIREMENT_ANALYSIS_ACTION.id,
      projectId: requirement.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      requestedByUserId: job.requestedByUserId,
      status: 'SUCCEEDED',
      provider: analysis.provider,
      model: analysis.model,
      metadata: {
        analysisNumber: latestAnalysisNumber + 1,
      },
    });

    emitJobEvent({
      kind: 'job.completed',
      projectId: requirement.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      provider: analysis.provider,
      model: analysis.model,
      status: 'SUCCEEDED',
      progress: {
        percent: 100,
        stage: 'completed',
        label: 'Analysis complete',
        detail: `${analysis.provider}:${analysis.model}`,
      },
      message: 'Requirement analysis completed',
      usage: analysis.usage ?? null,
      estimatedCostUsd: analysis.estimatedCostUsd ?? null,
    });

    void scheduleLatestRequirementSetAnalysis(requirement.projectId).catch((error) => {
      console.error('Failed to refresh requirement set analysis after job completion', {
        projectId: requirement.projectId,
        requirementId: requirement.id,
        jobId: job.id,
        error,
      });
    });

    await prisma.projectEvent.create({
      data: {
        workspaceId: requirement.project.workspaceId,
        projectId: requirement.projectId,
        requirementId: requirement.id,
        entityType: 'requirement',
        entityId: requirement.id,
        eventType: 'REQUIREMENT_ANALYZED',
        summary: `Requirement analyzed via ${analysis.provider}:${analysis.model}`,
        detailJson: {
          overallScore: analysis.overall_score,
          lifecycleState: 'READY_FOR_REVIEW',
          analysisNumber: latestAnalysisNumber + 1,
        },
        actorUserId: job.requestedByUserId,
      },
    });

    recordJobOutcome(Date.now() - runStartedAtMs, true);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Requirement analysis failed';
    console.error('Requirement analysis job failed', {
      jobId: job.id,
      requirementId: requirement.id,
      error,
    });

    if (job.attempts >= ANALYSIS_JOB_MAX_ATTEMPTS) {
      await markJobFailed(job.id, message);
      await runPostExecutionHooks({
        actionType: REQUIREMENT_ANALYSIS_ACTION.id,
        projectId: job.projectId,
        jobId: job.id,
        requirementId: requirement.id,
        requestedByUserId: job.requestedByUserId,
        status: 'FAILED',
        provider: job.provider,
        model: job.model,
        error: message,
      });
      emitJobEvent({
        kind: 'job.failed',
        projectId: job.projectId,
        jobId: job.id,
        requirementId: requirement.id,
        provider: job.provider,
        model: job.model,
        status: 'FAILED',
        progress: {
          percent: 100,
          stage: 'failed',
          label: 'Analysis failed',
          detail: message,
        },
        error: message,
        usage: null,
        estimatedCostUsd: null,
      });
      recordJobOutcome(Date.now() - runStartedAtMs, false);
      return;
    }

    await rescheduleJob(job.id, message);
    emitJobEvent({
      kind: 'job.warning',
      projectId: job.projectId,
      jobId: job.id,
      requirementId: requirement.id,
      provider: job.provider,
      model: job.model,
      status: 'QUEUED',
      progress: {
        percent: 8,
        stage: 'queued',
        label: 'Queued for retry',
        detail: message,
      },
      message,
    });
    recordJobOutcome(Date.now() - runStartedAtMs, false);
  }
}

async function tickAnalysisJobs() {
  if (workerTickInFlight) {
    return;
  }

  workerTickInFlight = true;

  try {
    const inFlight = new Set<Promise<void>>();

    const launchJob = (jobId: string) => {
      currentInFlightJobs += 1;
      const task = processRequirementAnalysisJob(jobId)
        .catch((error) => {
          console.error('Requirement analysis job task failed', { jobId, error });
        })
        .finally(() => {
          currentInFlightJobs = Math.max(0, currentInFlightJobs - 1);
          inFlight.delete(task);
        });

      inFlight.add(task);
    };

    while (true) {
      const availableSlots = currentAnalysisConcurrency - inFlight.size;
      if (availableSlots > 0) {
        const claimedJobs = await claimRequirementAnalysisJobs(availableSlots);
        for (const job of claimedJobs) {
          launchJob(job.id);
        }
      }

      if (inFlight.size === 0) {
        break;
      }

      if (inFlight.size >= currentAnalysisConcurrency) {
        await Promise.race(inFlight);
        continue;
      }

      const claimedJobs = await claimRequirementAnalysisJobs(1);
      if (claimedJobs.length === 0) {
        break;
      }

      launchJob(claimedJobs[0].id);
    }

    if (inFlight.size > 0) {
      await Promise.allSettled(inFlight);
    }
  } catch (error) {
    console.error('Requirement analysis worker tick failed', error);
  } finally {
    workerTickInFlight = false;
  }
}

export function startAnalysisJobWorker() {
  if (workerTimer) {
    return () => undefined;
  }

  void tickAnalysisJobs();
  workerTimer = setInterval(() => {
    void tickAnalysisJobs();
  }, ANALYSIS_JOB_POLL_MS);

  return () => {
    if (workerTimer) {
      clearInterval(workerTimer);
      workerTimer = null;
    }
  };
}
