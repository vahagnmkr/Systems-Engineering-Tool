import { buildAssistantProjectContext } from '../context/assistant-context';
import { loadProjectRuntimeConfig } from '../config/runtime';
import { getDefaultModelForSubagent, snapshotUsage } from '../providers';
import { completeWithCodex, getCodexRuntimeDiagnostics } from '../providers/openai/codex-sdk-provider';
import type { BillableModelId } from '../providers/usage-tracker';

export type AssistantRuntimeRequest = {
  userId: string;
  projectId: string;
  message: string;
};

export type AssistantRuntimeResponse = {
  role: 'assistant';
  content: string;
  model: string;
  provider: 'openai';
  usage: ReturnType<typeof snapshotUsage>['usage'];
  estimatedCostUsd: number | null;
  createdAt: string;
};

export function getAssistantRuntimeCapabilities() {
  const model = getDefaultModelForSubagent('orchestrator', 'openai');
  return {
    available: true,
    provider: 'openai' as const,
    model,
    mode: 'codex-oauth' as const,
  };
}

export async function getAssistantRuntimeReadiness() {
  const codexRuntime = await getCodexRuntimeDiagnostics();

  return {
    available: codexRuntime.binaryAvailable,
    provider: 'openai' as const,
    model: getDefaultModelForSubagent('orchestrator', 'openai'),
    mode: 'codex-oauth' as const,
    binaryAvailable: codexRuntime.binaryAvailable,
    binaryPath: codexRuntime.binaryPath,
  };
}

export async function generateAssistantResponse(input: AssistantRuntimeRequest): Promise<AssistantRuntimeResponse> {
  const [projectContext, runtimeConfig] = await Promise.all([
    buildAssistantProjectContext(input.projectId),
    loadProjectRuntimeConfig(input.projectId),
  ]);
  if (!projectContext) {
    throw new Error('Project not found');
  }

  const model = (runtimeConfig.assistant.model || getDefaultModelForSubagent('orchestrator', 'openai')) as BillableModelId;
  const systemPrompt = [
    'You are the SE Platform engineering copilot.',
    'Use OpenAI GPT through Codex OAuth behavior.',
    'Be concrete, project-aware, phase-aware, and concise.',
    'Ground every answer in the provided project context. Do not invent project facts.',
    'Treat requirements posture, verification posture, risk posture, runtime state, compaction pending work, and diagnostics as the primary sources of truth.',
    'When the user asks what to do next, prioritize unresolved gaps and blockers before generic advice.',
    'If diagnostics or posture show problems, name the specific problem and the practical next move.',
    'Prefer short sections with clear labels when useful: Posture, Recommendation, Next moves.',
    'Never claim work is complete if the supplied context still shows gaps or blockers.',
    `Target max tokens: ${runtimeConfig.assistant.maxTokens}.`,
    `Thinking budget tokens: ${runtimeConfig.assistant.thinkingBudgetTokens}.`,
  ].join('\n');

  const completion = await completeWithCodex({
    userId: input.userId,
    systemPrompt,
    userMessage: [
      'Assistant context package:',
      JSON.stringify(projectContext, null, 2),
      '',
      'User message:',
      input.message,
    ].join('\n'),
  });

  const usageSnapshot = snapshotUsage(model, completion.usage.usage);

  return {
    role: 'assistant',
    content: completion.responseText.trim(),
    model,
    provider: 'openai',
    usage: usageSnapshot.usage,
    estimatedCostUsd: usageSnapshot.estimatedCostUsd,
    createdAt: new Date().toISOString(),
  };
}
