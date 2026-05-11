import type { TokenUsage } from '../providers';

export type RuntimeActionType =
  | 'requirement.analysis'
  | 'requirement.reanalysis'
  | 'requirement.import.analysis'
  | 'architecture.generation'
  | 'verification.generation'
  | 'risk.generation';

export type RuntimeEventStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED';

export type RuntimeEventKind =
  | 'job.queued'
  | 'job.started'
  | 'job.model_selected'
  | 'job.progress'
  | 'job.warning'
  | 'job.failed'
  | 'job.completed'
  | 'job.heartbeat';

export type RuntimeProgressStage =
  | 'queued'
  | 'waiting'
  | 'starting'
  | 'analyzing'
  | 'completed'
  | 'failed';

export type RuntimeProgressSnapshot = {
  percent: number;
  stage: RuntimeProgressStage;
  label: string;
  detail: string;
};

export type RuntimeEvent = {
  eventId: string;
  timestamp: string;
  kind: RuntimeEventKind;
  actionType: RuntimeActionType;
  projectId: string;
  jobId: string;
  requirementId?: string | null;
  provider?: string | null;
  model?: string | null;
  status: RuntimeEventStatus | 'HEARTBEAT';
  progress?: RuntimeProgressSnapshot;
  message?: string | null;
  error?: string | null;
  usage?: TokenUsage | null;
  estimatedCostUsd?: number | null;
};
