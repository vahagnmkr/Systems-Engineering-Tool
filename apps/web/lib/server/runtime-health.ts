import { fetchRuntimeJson, getRuntimeBaseUrl } from './runtime-client';

type RuntimeWorkerHealth = {
  pollMs: number;
  currentConcurrency: number;
  minConcurrency: number;
  maxConcurrency: number;
  targetRunMs: number;
  backoffRunMs: number;
  adaptiveWindow: number;
  tickInFlight: boolean;
  inFlightJobs: number;
  queue: {
    queuedCount: number;
    runningCount: number;
    failedCount: number;
  };
  recent: {
    windowSize: number;
    successCount: number;
    failureCount: number;
    averageRunMs: number | null;
    maxRunMs: number | null;
  };
};

export type RuntimeHealthState =
  | {
      available: true;
      status: 'ok';
      service: string;
      timestamp: string;
      worker: RuntimeWorkerHealth;
      assistant?: {
        available: boolean;
        provider: string;
        model: string;
        mode: string;
        binaryAvailable?: boolean;
        binaryPath?: string;
      };
    }
  | {
      available: false;
      reason: string;
    };

export async function loadRuntimeHealthState(): Promise<RuntimeHealthState> {
  if (!getRuntimeBaseUrl()) {
    return {
      available: false,
      reason: 'AGENT_RUNTIME_URL is not configured',
    };
  }

  try {
    const payload = (await fetchRuntimeJson<{
      status?: 'ok';
      service?: string;
      timestamp?: string;
      worker?: RuntimeWorkerHealth;
      assistant?: {
        available?: boolean;
        provider?: string;
        model?: string;
        mode?: string;
        binaryAvailable?: boolean;
        binaryPath?: string;
      };
      plugins?: Array<{
        id: string;
        label: string;
        description: string;
        capabilities: string[];
        enabled: boolean;
        transport: {
          kind: string;
        };
      }>;
    }>('/health')) as {
      data?: {
        status?: 'ok';
        service?: string;
        timestamp?: string;
        worker?: RuntimeWorkerHealth;
        assistant?: {
          available?: boolean;
          provider?: string;
          model?: string;
          mode?: string;
          binaryAvailable?: boolean;
          binaryPath?: string;
        };
      };
      error?: { message?: string } | null;
    };

    if (payload.error) {
      return {
        available: false,
        reason: payload.error.message ?? 'Runtime health request failed',
      };
    }

    if (
      payload?.data?.status !== 'ok' ||
      !payload.data.service ||
      !payload.data.timestamp ||
      !payload.data.worker
    ) {
      return {
        available: false,
        reason: 'Runtime health response was missing expected fields',
      };
    }

    return {
      available: true,
      status: payload.data.status,
      service: payload.data.service,
      timestamp: payload.data.timestamp,
      worker: payload.data.worker,
      assistant:
        payload.data.assistant &&
        typeof payload.data.assistant.available === 'boolean' &&
        typeof payload.data.assistant.provider === 'string' &&
        typeof payload.data.assistant.model === 'string' &&
        typeof payload.data.assistant.mode === 'string'
          ? {
              available: payload.data.assistant.available,
              provider: payload.data.assistant.provider,
              model: payload.data.assistant.model,
              mode: payload.data.assistant.mode,
              binaryAvailable:
                typeof payload.data.assistant.binaryAvailable === 'boolean'
                  ? payload.data.assistant.binaryAvailable
                  : undefined,
              binaryPath:
                typeof payload.data.assistant.binaryPath === 'string'
                  ? payload.data.assistant.binaryPath
                  : undefined,
            }
          : undefined,
    };
  } catch (error) {
    return {
      available: false,
      reason: error instanceof Error ? error.message : 'Unknown runtime health error',
    };
  }
}
