import { createServer } from 'node:http';
import { once } from 'node:events';
import { env } from './config/env';
import { startAnalysisJobWorker } from './orchestrator/analysis-jobs';
import { generateAssistantResponse } from './orchestrator/assistant';
import { createHealthResponse } from './orchestrator/health';
import { loadProjectContextPayload, loadProjectDiagnosticsPayload } from './orchestrator/project-diagnostics';
import { loadRequirementSetAnalysisPayload, refreshRequirementSetAnalysisPayload } from './orchestrator/requirement-set-analysis';
import { completeProviderOAuth, createProviderAuthorization, disconnectProvider, listProviderSettings, updateProviderPreferences } from './orchestrator/provider-settings';
import { listArchitectureAnalyses, runArchitectureAnalysis } from './orchestrator/architecture-analysis';
import { analyzeRequirementCompact, getRequirementAnalyzerWarmState, warmRequirementAnalyzer } from './orchestrator/requirement-analyzer';
import { requestRequirementReanalysis, requestRequirementReanalysisBatch } from './orchestrator/requirement-analysis-requests';
import { listRuntimeActionDefinitions } from './actions/registry';
import { subscribeToRuntimeEvents } from './events/bus';
import { listRuntimePlugins } from './plugins';

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function writeJsonError(
  response: import('node:http').ServerResponse,
  status: number,
  message: string,
  code: string,
) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ data: null, error: { message, code } }));
}

function clampRequirementAnalyzerResultShape(result: Record<string, unknown>) {
  const suggestedRewriteRaw = result.suggested_rewrite;
  const suggestedRewrite = Array.isArray(suggestedRewriteRaw)
    ? suggestedRewriteRaw.find((item): item is string => typeof item === 'string' && item.trim().length > 0)?.trim() ?? ''
    : typeof suggestedRewriteRaw === 'string'
      ? suggestedRewriteRaw.split(/\r?\n+/).map((line) => line.trim()).filter(Boolean)[0] ?? ''
      : '';

  return {
    ...result,
    rewrite_type: result.rewrite_type === 'final_rewrite' ? 'final_rewrite' : 'template_with_placeholders',
    suggested_rewrite: suggestedRewrite,
  };
}

function classifyAssistantError(error: unknown) {
  const message = error instanceof Error ? error.message : 'Failed to generate assistant response';

  if (message === 'Project not found') {
    return { status: 404, code: 'NOT_FOUND', message };
  }

  if (
    message.includes('usageLimitExceeded') ||
    message.toLowerCase().includes('usage limit') ||
    message.toLowerCase().includes('purchase more credits')
  ) {
    return {
      status: 429,
      code: 'PROVIDER_USAGE_LIMIT',
      message,
    };
  }

  if (message.includes('No stored OpenAI OAuth access token found for user') || message.includes('not connected for this user')) {
    return {
      status: 412,
      code: 'PROVIDER_NOT_CONNECTED',
      message: 'OpenAI Codex OAuth is not connected for this user.',
    };
  }

  if (message.includes('Token data is not available')) {
    return {
      status: 502,
      code: 'PROVIDER_TOKEN_UNAVAILABLE',
      message: 'OpenAI Codex OAuth token data is unavailable. Reconnect the provider and try again.',
    };
  }

  if (message.includes('Codex runtime binary is not available')) {
    return {
      status: 503,
      code: 'PROVIDER_RUNTIME_UNAVAILABLE',
      message,
    };
  }

  return {
    status: 500,
    code: 'ASSISTANT_RUNTIME_ERROR',
    message,
  };
}

async function readJsonBody(request: import('node:http').IncomingMessage) {
  const chunks: Buffer[] = [];
  request.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
  await once(request, 'end');
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function matchProjectPath(pathname: string, suffix: string) {
  const match = pathname.match(new RegExp(`^/projects/([^/]+)${suffix}$`));
  return match?.[1] ?? null;
}

function isAuthorizedRuntimeRequest(request: import('node:http').IncomingMessage) {
  if (!env.agentRuntimeSecret) {
    return true;
  }

  return request.headers.authorization === `Bearer ${env.agentRuntimeSecret}`;
}

const server = createServer((request, response) => {
  const requestUrl = new URL(request.url ?? '/', `http://127.0.0.1:${env.port}`);

  if (requestUrl.pathname !== '/health' && !isAuthorizedRuntimeRequest(request)) {
    writeJsonError(response, 401, 'Unauthorized runtime request', 'UNAUTHORIZED');
    return;
  }

  if (requestUrl.pathname === '/health' && request.method === 'GET') {
    void createHealthResponse()
      .then((health) => {
        const body = JSON.stringify(health);
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(body);
      })
      .catch((error) => {
        console.error('Failed to build health response', error);
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: null, error: { message: 'Failed to build health response', code: 'HEALTH_ERROR' } }));
      });
    return;
  }

  if (requestUrl.pathname === '/actions' && request.method === 'GET') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: listRuntimeActionDefinitions(), error: null }));
    return;
  }

  if (requestUrl.pathname === '/plugins' && request.method === 'GET') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: listRuntimePlugins(), error: null }));
    return;
  }

  if (requestUrl.pathname === '/providers' && request.method === 'GET') {
    const userId = requestUrl.searchParams.get('userId');
    const workspaceId = requestUrl.searchParams.get('workspaceId');

    if (!userId || !workspaceId) {
      writeJsonError(response, 400, 'userId and workspaceId are required', 'VALIDATION_ERROR');
      return;
    }

    void listProviderSettings({ userId, workspaceId })
      .then((payload) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: payload, error: null }));
      })
      .catch((error) => writeJsonError(response, 500, error instanceof Error ? error.message : 'Failed to list provider settings', 'PROVIDER_SETTINGS_ERROR'));
    return;
  }

  if (requestUrl.pathname === '/providers' && ['POST', 'PATCH', 'DELETE'].includes(request.method ?? '')) {
    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as {
          userId?: string;
          provider?: 'openai' | 'google';
          redirectTo?: string;
          primaryProvider?: 'openai' | 'google';
          fallbackProvider?: 'openai' | 'google' | null;
        };

        if (!payload.userId) {
          writeJsonError(response, 400, 'userId is required', 'VALIDATION_ERROR');
          return;
        }

        if (request.method === 'POST') {
          if (payload.provider !== 'openai' && payload.provider !== 'google') {
            writeJsonError(response, 400, 'Unsupported provider', 'UNSUPPORTED_PROVIDER');
            return;
          }

          const result = await createProviderAuthorization({
            userId: payload.userId,
            provider: payload.provider,
            redirectTo: payload.redirectTo,
          });
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: result, error: null }));
          return;
        }

        if (request.method === 'PATCH') {
          if (payload.primaryProvider !== 'openai' && payload.primaryProvider !== 'google') {
            writeJsonError(response, 400, 'Primary provider is required', 'INVALID_PROVIDER_SELECTION');
            return;
          }

          if (payload.fallbackProvider !== null && payload.fallbackProvider !== undefined && payload.fallbackProvider !== 'openai' && payload.fallbackProvider !== 'google') {
            writeJsonError(response, 400, 'Fallback provider is invalid', 'INVALID_PROVIDER_SELECTION');
            return;
          }

          if (payload.fallbackProvider && payload.fallbackProvider === payload.primaryProvider) {
            writeJsonError(response, 400, 'Fallback provider must differ from the primary provider', 'INVALID_PROVIDER_SELECTION');
            return;
          }

          const result = await updateProviderPreferences({
            userId: payload.userId,
            primaryProvider: payload.primaryProvider,
            fallbackProvider: payload.fallbackProvider ?? null,
          });
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: result, error: null }));
          return;
        }

        if (payload.provider !== 'openai' && payload.provider !== 'google') {
          writeJsonError(response, 400, 'Unsupported provider', 'UNSUPPORTED_PROVIDER');
          return;
        }

        const result = await disconnectProvider({
          userId: payload.userId,
          provider: payload.provider,
        });
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: clampRequirementAnalyzerResultShape(result as Record<string, unknown>), error: null }));
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to update provider settings';
        const code = message.includes('must be connected') ? 'PROVIDER_NOT_CONNECTED' : 'PROVIDER_SETTINGS_ERROR';
        const status = code === 'PROVIDER_NOT_CONNECTED' ? 400 : 500;
        writeJsonError(response, status, message, code);
      }
    })();
    return;
  }

  if (requestUrl.pathname === '/providers/callback' && request.method === 'POST') {
    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as {
          provider?: 'openai' | 'google';
          redirectUrl?: string;
        };

        if (!payload.redirectUrl) {
          writeJsonError(response, 400, 'Missing redirect URL', 'INVALID_OAUTH_CALLBACK');
          return;
        }

        if (payload.provider !== 'openai' && payload.provider !== 'google') {
          writeJsonError(response, 400, 'Unsupported provider', 'UNSUPPORTED_PROVIDER');
          return;
        }

        const result = await completeProviderOAuth({
          provider: payload.provider,
          redirectUrl: payload.redirectUrl,
        });

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: result, error: null }));
      } catch (error) {
        writeJsonError(response, 400, error instanceof Error ? error.message : 'Failed to complete provider OAuth callback', 'OAUTH_CALLBACK_FAILED');
      }
    })();
    return;
  }

  const projectDiagnosticsProjectId = matchProjectPath(requestUrl.pathname, '/diagnostics');
  if (projectDiagnosticsProjectId && request.method === 'GET') {
    if (!isUuid(projectDiagnosticsProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void loadProjectDiagnosticsPayload(projectDiagnosticsProjectId)
      .then((payload) => {
        if (!payload.projectContext) {
          response.writeHead(404, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: null, error: { message: 'Project not found', code: 'NOT_FOUND' } }));
          return;
        }

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: payload, error: null }));
      })
      .catch((error) => {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: null, error: { message: error instanceof Error ? error.message : 'Failed to load project diagnostics', code: 'PROJECT_DIAGNOSTICS_ERROR' } }));
      });
    return;
  }

  const architectureAnalysesProjectId = matchProjectPath(requestUrl.pathname, '/architecture/analyses');
  if (architectureAnalysesProjectId && request.method === 'GET') {
    if (!isUuid(architectureAnalysesProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    const architectureId = requestUrl.searchParams.get('architectureId');

    void listArchitectureAnalyses(architectureAnalysesProjectId, architectureId)
      .then((payload) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: payload, error: null }));
      })
      .catch((error) => {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: null, error: { message: error instanceof Error ? error.message : 'Failed to load architecture analyses', code: 'ARCHITECTURE_ANALYSIS_ERROR' } }));
      });
    return;
  }

  if (architectureAnalysesProjectId && request.method === 'POST') {
    if (!isUuid(architectureAnalysesProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as { userId?: string; architectureId?: string };
        if (!payload.userId || !isUuid(payload.userId)) {
          writeJsonError(response, 400, 'Valid userId is required', 'VALIDATION_ERROR');
          return;
        }

        if (payload.architectureId && !isUuid(payload.architectureId)) {
          writeJsonError(response, 400, 'Invalid architectureId', 'VALIDATION_ERROR');
          return;
        }

        const result = await runArchitectureAnalysis({
          projectId: architectureAnalysesProjectId,
          userId: payload.userId,
          architectureId: payload.architectureId ?? null,
        });

        response.writeHead(201, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: result, error: null }));
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  const projectContextProjectId = matchProjectPath(requestUrl.pathname, '/context');
  if (projectContextProjectId && request.method === 'GET') {
    if (!isUuid(projectContextProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void loadProjectContextPayload(projectContextProjectId)
      .then((payload) => {
        if (!payload) {
          response.writeHead(404, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: null, error: { message: 'Project not found', code: 'NOT_FOUND' } }));
          return;
        }

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: payload, error: null }));
      })
      .catch((error) => {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: null, error: { message: error instanceof Error ? error.message : 'Failed to load project context', code: 'PROJECT_CONTEXT_ERROR' } }));
      });
    return;
  }

  const requirementSetAnalysisProjectId = matchProjectPath(requestUrl.pathname, '/requirements/set-analysis');
  if (requirementSetAnalysisProjectId && request.method === 'GET') {
    if (!isUuid(requirementSetAnalysisProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void loadRequirementSetAnalysisPayload(requirementSetAnalysisProjectId)
      .then((payload) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: payload, error: null }));
      })
      .catch((error) => {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: null, error: { message: error instanceof Error ? error.message : 'Failed to load requirement set analysis', code: 'REQUIREMENT_SET_ANALYSIS_ERROR' } }));
      });
    return;
  }

  const requirementSetRefreshProjectId = matchProjectPath(requestUrl.pathname, '/requirements/set-analysis/refresh');
  if (requirementSetRefreshProjectId && request.method === 'POST') {
    if (!isUuid(requirementSetRefreshProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void refreshRequirementSetAnalysisPayload(requirementSetRefreshProjectId)
      .then((payload) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: payload, error: null }));
      })
      .catch((error) => {
        response.writeHead(500, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: null, error: { message: error instanceof Error ? error.message : 'Failed to refresh requirement set analysis', code: 'REQUIREMENT_SET_ANALYSIS_REFRESH_ERROR' } }));
      });
    return;
  }

  const requirementReanalyzeMatch = requestUrl.pathname.match(/^\/projects\/([^/]+)\/requirements\/([^/]+)\/reanalyze$/);
  if (requirementReanalyzeMatch && request.method === 'POST') {
    const [, projectId, requirementId] = requirementReanalyzeMatch;
    if (!isUuid(projectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    if (!isUuid(requirementId)) {
      writeJsonError(response, 400, 'Invalid requirement id', 'INVALID_REQUIREMENT_ID');
      return;
    }

    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as { userId?: string };
        if (!payload.userId || !isUuid(payload.userId)) {
          writeJsonError(response, 400, 'Valid userId is required', 'VALIDATION_ERROR');
          return;
        }

        const result = await requestRequirementReanalysis({
          projectId,
          requirementId,
          requestedByUserId: payload.userId,
        });

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: result, error: null }));
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  const requirementReanalyzeBatchMatch = requestUrl.pathname.match(/^\/projects\/([^/]+)\/requirements\/reanalyze-batch$/);
  if (requirementReanalyzeBatchMatch && request.method === 'POST') {
    const [, projectId] = requirementReanalyzeBatchMatch;
    if (!isUuid(projectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as { userId?: string; requirementIds?: string[] };
        if (!payload.userId || !isUuid(payload.userId)) {
          writeJsonError(response, 400, 'Valid userId is required', 'VALIDATION_ERROR');
          return;
        }

        if (!Array.isArray(payload.requirementIds) || payload.requirementIds.some((id) => !isUuid(id))) {
          writeJsonError(response, 400, 'Valid requirementIds are required', 'VALIDATION_ERROR');
          return;
        }

        const result = await requestRequirementReanalysisBatch({
          projectId,
          requirementIds: payload.requirementIds,
          requestedByUserId: payload.userId,
        });

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: result, error: null }));
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  const requirementAnalyzeProjectId = matchProjectPath(requestUrl.pathname, '/requirements/analyze');
  if (requirementAnalyzeProjectId && request.method === 'POST') {
    if (!isUuid(requirementAnalyzeProjectId)) {
      writeJsonError(response, 400, 'Invalid project id', 'INVALID_PROJECT_ID');
      return;
    }

    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as { userId?: string; requirementId?: string };
        if (!payload.userId || !isUuid(payload.userId) || !payload.requirementId || !isUuid(payload.requirementId)) {
          writeJsonError(response, 400, 'Valid userId and requirementId are required', 'VALIDATION_ERROR');
          return;
        }

        const result = await analyzeRequirementCompact({
          projectId: requirementAnalyzeProjectId,
          requirementId: payload.requirementId,
          userId: payload.userId,
        });

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: result, error: null }));
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  if (requestUrl.pathname === '/requirement-analyzer/warm' && request.method === 'GET') {
    void (async () => {
      try {
        const state = await getRequirementAnalyzerWarmState();
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: state, error: null }));
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  if (requestUrl.pathname === '/requirement-analyzer/warm' && request.method === 'POST') {
    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as { userId?: string };
        if (!payload.userId || !isUuid(payload.userId)) {
          writeJsonError(response, 400, 'Valid userId is required', 'VALIDATION_ERROR');
          return;
        }

        const result = await warmRequirementAnalyzer(payload.userId);
        response.writeHead(result.available ? 200 : 412, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ data: result, error: null }));
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  if (requestUrl.pathname === '/assistant/respond' && request.method === 'POST') {
    void (async () => {
      try {
        const payload = (await readJsonBody(request)) as {
          userId?: string;
          projectId?: string;
          message?: string;
        };

        if (!payload.userId || !payload.projectId || !payload.message) {
          response.writeHead(400, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ data: null, error: { message: 'userId, projectId, and message are required', code: 'VALIDATION_ERROR' } }));
          return;
        }

        const assistantResponse = await generateAssistantResponse({
          userId: payload.userId,
          projectId: payload.projectId,
          message: payload.message,
        });

        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(
          JSON.stringify({
            data: assistantResponse,
            error: null,
          }),
        );
      } catch (error) {
        const classified = classifyAssistantError(error);
        writeJsonError(response, classified.status, classified.message, classified.code);
      }
    })();
    return;
  }

  if (requestUrl.pathname === '/events' && request.method === 'GET') {
    const projectId = requestUrl.searchParams.get('projectId');

    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });

    response.write(`event: ready\ndata: ${JSON.stringify({ ok: true, projectId })}\n\n`);

    const unsubscribe = subscribeToRuntimeEvents((event) => {
      if (projectId && event.projectId !== projectId) {
        return;
      }

      response.write(`event: ${event.kind}\ndata: ${JSON.stringify(event)}\n\n`);
    });

    const heartbeatTimer = setInterval(() => {
      response.write(`event: job.heartbeat\ndata: ${JSON.stringify({ timestamp: new Date().toISOString(), projectId })}\n\n`);
    }, 15000);

    request.on('close', () => {
      clearInterval(heartbeatTimer);
      unsubscribe();
      response.end();
    });
    return;
  }

  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ data: null, error: { message: 'Not found', code: 'NOT_FOUND' } }));
});

const stopAnalysisWorker = startAnalysisJobWorker();

server.listen(env.port, () => {
  console.log(`agent-runtime listening on ${env.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopAnalysisWorker();
    server.close(() => process.exit(0));
  });
}
