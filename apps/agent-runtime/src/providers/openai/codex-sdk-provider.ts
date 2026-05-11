import { promises as fs } from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { getOpenAIProviderCredentialState } from './oauth';
import { estimateUsageSnapshot } from '../usage-estimation';
import type { BillableModelId } from '../usage-tracker';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const executablePath = path.resolve(
  currentDir,
  '../../../node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/codex/codex',
);

export async function getCodexRuntimeDiagnostics() {
  try {
    await fs.access(executablePath);
    return {
      binaryPath: executablePath,
      binaryAvailable: true,
    };
  } catch {
    return {
      binaryPath: executablePath,
      binaryAvailable: false,
    };
  }
}

type JsonRpcMessage = {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: {
    code?: number;
    message?: string;
  };
};

type ThreadItem = {
  type?: string;
  text?: string;
  [key: string]: unknown;
};

function extractTextFromUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }

  if (Array.isArray(value)) {
    return value
      .map((item) => extractTextFromUnknown(item))
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  if (!value || typeof value !== 'object') {
    return '';
  }

  const record = value as Record<string, unknown>;
  const directKeys = ['outputText', 'result', 'text', 'content'];
  for (const key of directKeys) {
    const extracted = extractTextFromUnknown(record[key]);
    if (extracted) {
      return extracted;
    }
  }

  const nestedKeys = ['structuredOutput', 'output', 'turn', 'agentMessage', 'message', 'item'];
  for (const key of nestedKeys) {
    const extracted = extractTextFromUnknown(record[key]);
    if (extracted) {
      return extracted;
    }
  }

  return '';
}

async function createIsolatedCodexHome(params: { accessToken: string; accountId: string | null }) {
  const temporaryHome = await fs.mkdtemp(path.join(os.tmpdir(), 'se-platform-codex-'));
  const codexHome = path.join(temporaryHome, '.codex');

  await fs.mkdir(codexHome, { recursive: true });
  await fs.writeFile(
    path.join(codexHome, 'auth.json'),
    JSON.stringify(
      {
        auth_mode: 'chatgptAuthTokens',
        access_token: params.accessToken,
        refresh_token: null,
        expires_at: null,
        token_type: 'Bearer',
        chatgpt_account_id: params.accountId,
        chatgpt_plan_type: null,
      },
      null,
      2,
    ),
    { encoding: 'utf8', mode: 0o600 },
  );

  return {
    temporaryHome,
    env: {
      ...process.env,
      HOME: temporaryHome,
      CODEX_HOME: codexHome,
      OPENAI_API_KEY: '',
      CODEX_API_KEY: '',
    },
  };
}

type CodexTurnState = {
  finalResponse: string;
  completed: boolean;
  resolve: (value: string) => void;
  reject: (reason?: unknown) => void;
};

class CodexAppServerSession {
  private child: ReturnType<typeof spawn> | null = null;
  private lineReader: readline.Interface | null = null;
  private pending = new Map<number, { resolve: (message: JsonRpcMessage) => void; reject: (error: Error) => void }>();
  private nextRequestId = 1;
  private stderrChunks: string[] = [];
  private failedError: Error | null = null;
  private activeTurn: CodexTurnState | null = null;
  private initialized = false;
  private isolatedHome: Awaited<ReturnType<typeof createIsolatedCodexHome>> | null = null;
  private operationQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly accessToken: string,
    private readonly accountId: string | null,
    private readonly model: BillableModelId = 'gpt-5.4',
  ) {}

  private handleSessionFailure(error: Error) {
    this.failedError = error;
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
    this.activeTurn?.reject(error);
    this.activeTurn = null;
  }

  private handleLine(line: string) {
    let message: JsonRpcMessage;

    try {
      message = JSON.parse(line) as JsonRpcMessage;
    } catch (error) {
      this.handleSessionFailure(
        new Error(`Failed to parse Codex app-server message: ${line}`, {
          cause: error instanceof Error ? error : undefined,
        }),
      );
      return;
    }

    if (typeof message.id === 'number' && this.pending.has(message.id)) {
      const resolver = this.pending.get(message.id);
      this.pending.delete(message.id);
      resolver?.resolve(message);
      return;
    }

    if ((message.method === 'item/updated' || message.method === 'item/completed') && message.params?.item && this.activeTurn) {
      const item = message.params.item as ThreadItem;
      const itemType = typeof item?.type === 'string' ? item.type : null;
      if (itemType === 'agent_message' || itemType === 'agentMessage') {
        const extractedText = extractTextFromUnknown(item);
        if (extractedText) {
          this.activeTurn.finalResponse = extractedText;
        }
      }
    }

    if (message.method === 'turn/failed' && this.activeTurn) {
      const errorMessage =
        typeof message.params?.turn === 'object' && message.params?.turn && 'error' in message.params.turn
          ? ((message.params.turn as { error?: { message?: string } }).error?.message ?? 'Codex turn failed')
          : 'Codex turn failed';
      this.activeTurn.reject(new Error(errorMessage));
      this.activeTurn = null;
      return;
    }

    if (message.method === 'turn/completed' && this.activeTurn) {
      const turn = message.params?.turn as
        | {
            status?: string;
            error?: { message?: string };
          }
        | undefined;

      this.activeTurn.completed = true;

      if (turn?.status === 'failed') {
        this.activeTurn.reject(new Error(turn.error?.message ?? 'Codex turn failed'));
        this.activeTurn = null;
        return;
      }

      if (!this.activeTurn.finalResponse.trim()) {
        this.activeTurn.reject(
          new Error(`Codex app-server completed without a final response. Raw params: ${JSON.stringify(message.params ?? {})}`),
        );
        this.activeTurn = null;
        return;
      }

      this.activeTurn.resolve(this.activeTurn.finalResponse.trim());
      this.activeTurn = null;
    }
  }

  private async sendRequest(method: string, requestParams: Record<string, unknown>) {
    if (!this.child) {
      throw new Error('Codex app-server session is not running');
    }

    const id = this.nextRequestId;
    this.nextRequestId += 1;

    return new Promise<JsonRpcMessage>((resolve, reject) => {
      this.pending.set(id, {
        resolve,
        reject,
      });
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params: requestParams });
      const child = this.child;
      if (!child?.stdin) {
        this.pending.delete(id);
        reject(new Error('Codex app-server session stdin is not available'));
        return;
      }
      child.stdin.write(`${payload}\n`, (error) => {
        if (error) {
          this.pending.delete(id);
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    });
  }

  async ensureReady() {
    if (this.initialized && this.child && !this.child.killed) {
      return;
    }

    this.isolatedHome = await createIsolatedCodexHome({
      accessToken: this.accessToken,
      accountId: this.accountId,
    });

    this.child = spawn(executablePath, ['app-server', '--listen', 'stdio://'], {
      cwd: process.cwd(),
      env: this.isolatedHome.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const child = this.child;
    if (!child.stdout) {
      throw new Error('Codex app-server session stdout is not available');
    }
    this.lineReader = readline.createInterface({ input: child.stdout });
    this.pending.clear();
    this.stderrChunks = [];
    this.failedError = null;
    this.nextRequestId = 1;

    this.child.stderr?.on('data', (chunk: Buffer | string) => {
      this.stderrChunks.push(String(chunk));
    });

    this.lineReader.on('line', (line) => this.handleLine(line));

    this.child.once('error', (error) => {
      this.handleSessionFailure(error instanceof Error ? error : new Error(String(error)));
    });

    this.child.once('exit', (code, signal) => {
      if (this.activeTurn?.completed) {
        return;
      }

      const stderr = this.stderrChunks.join('').trim();
      this.handleSessionFailure(
        this.failedError ??
          new Error(
            stderr ||
              `Codex app-server exited before turn completion${code !== null ? ` (code ${code})` : ''}${signal ? ` (signal ${signal})` : ''}`,
          ),
      );
    });

    const initialize = await this.sendRequest('initialize', {
      clientInfo: {
        name: 'se-platform',
        title: 'SE Platform',
        version: '0.0.0',
      },
      capabilities: {
        experimentalApi: true,
        optOutNotificationMethods: [],
      },
    });

    if (initialize.error) {
      throw new Error(initialize.error.message ?? 'Failed to initialize Codex app-server');
    }

    const login = await this.sendRequest('account/login/start', {
      type: 'chatgptAuthTokens',
      accessToken: this.accessToken,
      chatgptAccountId: this.accountId,
      chatgptPlanType: null,
    });

    if (login.error) {
      throw new Error(login.error.message ?? 'Failed to authenticate Codex app-server');
    }

    this.initialized = true;
  }

  async analyze(params: { systemPrompt: string; userMessage: string; responseSchema?: object | null }) {
    await this.ensureReady();

    const run = async () => {
      const thread = await this.sendRequest('thread/start', {
        model: this.model,
        modelProvider: null,
        serviceTier: null,
        cwd: process.cwd(),
        approvalPolicy: 'never',
        approvalsReviewer: null,
        sandbox: 'workspace-write',
        config: null,
        serviceName: null,
        baseInstructions: null,
        developerInstructions: params.systemPrompt,
        personality: null,
        ephemeral: true,
        dynamicTools: null,
        mockExperimentalField: null,
        experimentalRawEvents: false,
        persistExtendedHistory: false,
      });

      if (thread.error) {
        throw new Error(thread.error.message ?? 'Failed to start Codex thread');
      }

      const threadId = (thread.result?.thread as { id?: string } | undefined)?.id;
      if (!threadId) {
        throw new Error('Codex app-server did not return a thread id');
      }

      const completion = new Promise<string>((resolve, reject) => {
        this.activeTurn = {
          finalResponse: '',
          completed: false,
          resolve,
          reject,
        };
      });

      const turn = await this.sendRequest('turn/start', {
        threadId,
        input: [{ type: 'text', text: params.userMessage, text_elements: [] }],
        cwd: null,
        approvalPolicy: null,
        approvalsReviewer: null,
        sandboxPolicy: null,
        model: this.model,
        serviceTier: null,
        effort: null,
        summary: null,
        personality: null,
        outputSchema: params.responseSchema ?? null,
        collaborationMode: null,
      });

      if (turn.error) {
        this.activeTurn = null;
        throw new Error(turn.error.message ?? 'Failed to start Codex turn');
      }

      return completion;
    };

    const queued = this.operationQueue.then(run, run);
    this.operationQueue = queued.then(
      () => undefined,
      () => undefined,
    );
    return queued;
  }

  async close() {
    this.lineReader?.close();
    this.lineReader = null;

    if (this.child && !this.child.killed) {
      this.child.kill('SIGTERM');
    }
    this.child = null;
    this.initialized = false;
    this.activeTurn = null;

    if (this.isolatedHome) {
      await fs.rm(this.isolatedHome.temporaryHome, { recursive: true, force: true });
      this.isolatedHome = null;
    }
  }
}

const REQUIREMENT_ANALYZER_WARM_TTL_MS = 5 * 60 * 1000;
const requirementAnalyzerSessions = new Map<
  string,
  {
    session: CodexAppServerSession;
    expiresAt: number;
    lastWarmedAt: string;
  }
>();

async function getRequirementAnalyzerSession(userId: string) {
  return getRequirementAnalyzerSessionForModel(userId, 'gpt-5.4');
}

async function getRequirementAnalyzerSessionForModel(userId: string, model: BillableModelId) {
  const credentialState = await getOpenAIProviderCredentialState(userId);

  if (!credentialState?.accessToken) {
    throw new Error('No stored OpenAI OAuth access token found for user');
  }

  const codexRuntime = await getCodexRuntimeDiagnostics();
  if (!codexRuntime.binaryAvailable) {
    throw new Error(`Codex runtime binary is not available at ${codexRuntime.binaryPath}`);
  }

  const now = Date.now();
  const sessionKey = `${userId}:${model}`;
  const existing = requirementAnalyzerSessions.get(sessionKey);
  if (existing && existing.expiresAt > now) {
    existing.expiresAt = now + REQUIREMENT_ANALYZER_WARM_TTL_MS;
    existing.lastWarmedAt = new Date(now).toISOString();
    return existing;
  }

  if (existing) {
    await existing.session.close();
    requirementAnalyzerSessions.delete(sessionKey);
  }

  const session = new CodexAppServerSession(credentialState.accessToken, credentialState.accountId, model);
  await session.ensureReady();

  const created = {
    session,
    expiresAt: now + REQUIREMENT_ANALYZER_WARM_TTL_MS,
    lastWarmedAt: new Date(now).toISOString(),
  };
  requirementAnalyzerSessions.set(sessionKey, created);
  return created;
}

async function runCodexAppServerAnalysis(params: {
  accessToken: string;
  accountId: string | null;
  systemPrompt: string;
  userMessage: string;
  responseSchema?: object | null;
}) {
  const session = new CodexAppServerSession(params.accessToken, params.accountId);

  try {
    return await session.analyze(params);
  } finally {
    await session.close();
  }
}

export async function analyzeWithCodex(params: {
  systemPrompt: string;
  userMessage: string;
  userId: string;
  responseSchema?: object | null;
}): Promise<{ responseText: string; usage: ReturnType<typeof estimateUsageSnapshot> }> {
  const credentialState = await getOpenAIProviderCredentialState(params.userId);

  if (!credentialState?.accessToken) {
    throw new Error('No stored OpenAI OAuth access token found for user');
  }

  const codexRuntime = await getCodexRuntimeDiagnostics();
  if (!codexRuntime.binaryAvailable) {
    throw new Error(`Codex runtime binary is not available at ${codexRuntime.binaryPath}`);
  }

  console.info('[codex] analyzeWithCodex', { hasResponseSchema: Boolean(params.responseSchema) });
  const responseText = await runCodexAppServerAnalysis({
    accessToken: credentialState.accessToken,
    accountId: credentialState.accountId,
    systemPrompt: params.systemPrompt,
    userMessage: params.userMessage,
    responseSchema: params.responseSchema,
  });

  return {
    responseText,
    usage: estimateUsageSnapshot({
      model: 'gpt-5.4',
      systemPrompt: params.systemPrompt,
      userMessage: params.userMessage,
      outputText: responseText,
    }),
  };
}

export async function warmRequirementAnalyzerRuntime(params: { userId: string; model?: BillableModelId }) {
  const codexRuntime = await getCodexRuntimeDiagnostics();
  const state = await getRequirementAnalyzerSessionForModel(params.userId, params.model ?? 'gpt-5.4');

  return {
    available: codexRuntime.binaryAvailable,
    provider: 'openai' as const,
    model: params.model ?? 'gpt-5.4',
    lastWarmedAt: state.lastWarmedAt,
    expiresAt: new Date(state.expiresAt).toISOString(),
  };
}

export async function getRequirementAnalyzerRuntimeReadiness() {
  const codexRuntime = await getCodexRuntimeDiagnostics();
  const sessions = [...requirementAnalyzerSessions.values()];
  const latestWarm = sessions.length > 0 ? sessions.map((entry) => entry.lastWarmedAt).sort().at(-1) ?? null : null;

  return {
    available: codexRuntime.binaryAvailable,
    provider: 'openai' as const,
    model: 'gpt-5.4',
    warmSessionCount: sessions.length,
    lastWarmedAt: latestWarm,
    binaryAvailable: codexRuntime.binaryAvailable,
    binaryPath: codexRuntime.binaryPath,
  };
}

export async function analyzeRequirementWithWarmCodex(params: {
  systemPrompt: string;
  userMessage: string;
  userId: string;
  model?: BillableModelId;
  responseSchema?: object | null;
}): Promise<{ responseText: string; usage: ReturnType<typeof estimateUsageSnapshot> }> {
  const model = params.model ?? 'gpt-5.4';
  const state = await getRequirementAnalyzerSessionForModel(params.userId, model);
  const responseText = await state.session.analyze({
    systemPrompt: params.systemPrompt,
    userMessage: params.userMessage,
    responseSchema: params.responseSchema,
  });

  return {
    responseText,
    usage: estimateUsageSnapshot({
      model,
      systemPrompt: params.systemPrompt,
      userMessage: params.userMessage,
      outputText: responseText,
    }),
  };
}

export async function completeWithCodex(params: {
  systemPrompt: string;
  userMessage: string;
  userId: string;
}): Promise<{ responseText: string; usage: ReturnType<typeof estimateUsageSnapshot> }> {
  const credentialState = await getOpenAIProviderCredentialState(params.userId);

  if (!credentialState?.accessToken) {
    throw new Error('No stored OpenAI OAuth access token found for user');
  }

  const codexRuntime = await getCodexRuntimeDiagnostics();
  if (!codexRuntime.binaryAvailable) {
    throw new Error(`Codex runtime binary is not available at ${codexRuntime.binaryPath}`);
  }

  const rawResponseText = await runCodexAppServerAnalysis({
    accessToken: credentialState.accessToken,
    accountId: credentialState.accountId,
    systemPrompt: params.systemPrompt,
    userMessage: params.userMessage,
    responseSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        answer: {
          type: 'string',
          description: 'Final assistant answer for the user.',
        },
      },
      required: ['answer'],
    },
  });

  let responseText = rawResponseText.trim();
  try {
    const parsed = JSON.parse(rawResponseText) as { answer?: unknown };
    if (typeof parsed.answer === 'string' && parsed.answer.trim()) {
      responseText = parsed.answer.trim();
    }
  } catch {
    // fall back to raw text when Codex already returned plain text
  }

  return {
    responseText,
    usage: estimateUsageSnapshot({
      model: 'gpt-5.4',
      systemPrompt: params.systemPrompt,
      userMessage: params.userMessage,
      outputText: responseText,
    }),
  };
}
