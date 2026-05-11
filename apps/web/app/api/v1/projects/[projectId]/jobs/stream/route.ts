import { prisma } from '@se-platform/database';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import { serializeAnalysisJob } from '@/lib/server/analysis-job-serialization';
import { createRuntimeUrl, getRuntimeBaseUrl } from '@/lib/server/runtime-client';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

function createSseHeaders() {
  return {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  };
}

function encodeSse(event: string, data: unknown) {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

async function streamProjectJobSnapshots(projectId: string, signal?: AbortSignal) {
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let interval: ReturnType<typeof setInterval> | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;

      const cleanup = () => {
        closed = true;
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
      };

      signal?.addEventListener('abort', cleanup, { once: true });

      const writeSnapshot = async () => {
        if (closed) {
          return;
        }

        const jobs = await prisma.analysisJob.findMany({
          where: { projectId },
          orderBy: { createdAt: 'desc' },
          take: 25,
        });

        const serializedJobs = jobs.map(serializeAnalysisJob);
        const hasActiveJobs = serializedJobs.some((job) => job.isActive);
        if (!hasActiveJobs) {
          return;
        }

        controller.enqueue(
          encoder.encode(
            encodeSse('snapshot', {
              projectId,
              jobs: serializedJobs,
            }),
          ),
        );
      };

      void writeSnapshot();
      interval = setInterval(() => {
        void writeSnapshot();
      }, 2500);
      heartbeat = setInterval(() => {
        if (!closed) {
          controller.enqueue(encoder.encode(encodeSse('job.heartbeat', { projectId, timestamp: new Date().toISOString() })));
        }
      }, 15000);
    },
    cancel() {
      return;
    },
  });
}

export async function GET(request: Request, context: RouteContext) {
  const { projectId } = await context.params;
  const scoped = await getProjectScopeForCurrentActor(projectId, request);

  if (!scoped) {
    return new Response(JSON.stringify({ data: null, error: { message: 'Project not found', code: 'NOT_FOUND' } }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }

  if (!getRuntimeBaseUrl()) {
    return new Response(await streamProjectJobSnapshots(projectId, request.signal), {
      headers: createSseHeaders(),
    });
  }

  try {
    const upstream = await fetch(new URL(`/events?projectId=${projectId}`, createRuntimeUrl('/')), {
      headers: {
        accept: 'text/event-stream',
      },
      cache: 'no-store',
    });

    if (!upstream.ok || !upstream.body) {
      return new Response(await streamProjectJobSnapshots(projectId, request.signal), {
        headers: createSseHeaders(),
      });
    }

    return new Response(upstream.body, {
      headers: createSseHeaders(),
    });
  } catch {
    return new Response(await streamProjectJobSnapshots(projectId, request.signal), {
      headers: createSseHeaders(),
    });
  }
}
