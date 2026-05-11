export type ProviderName = 'openai' | 'google';

export type SubagentType =
  | 'orchestrator'
  | 'document'
  | 'requirements'
  | 'architecture'
  | 'verification'
  | 'risk'
  | 'conflict';

export type OpenAIModelId = 'gpt-5.4' | 'gpt-5' | 'gpt-5-mini' | 'gpt-5-nano' | 'o3' | 'o4-mini';
export type GoogleModelId = 'gemini-2.5-pro' | 'gemini-2.5-flash';

export type TokenRate = {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  reasoningPerMillionUsd: number;
  cacheCreationPerMillionUsd: number;
  cacheReadPerMillionUsd: number;
};

export const openAiSubagentModels: Record<SubagentType, OpenAIModelId> = {
  orchestrator: 'gpt-5.4',
  document: 'gpt-5.4',
  requirements: 'gpt-5.4',
  architecture: 'gpt-5.4',
  verification: 'gpt-5.4',
  risk: 'gpt-5.4',
  conflict: 'gpt-5.4',
};

export const providerDefaults: Record<ProviderName, Record<SubagentType, string>> = {
  openai: openAiSubagentModels,
  google: {
    orchestrator: 'gemini-2.5-pro',
    document: 'gemini-2.5-pro',
    requirements: 'gemini-2.5-pro',
    architecture: 'gemini-2.5-pro',
    verification: 'gemini-2.5-pro',
    risk: 'gemini-2.5-pro',
    conflict: 'gemini-2.5-pro',
  },
};

export const openAiTokenRates: Record<OpenAIModelId, TokenRate> = {
  'gpt-5.4': {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
    reasoningPerMillionUsd: 10,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0.125,
  },
  'gpt-5': {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
    reasoningPerMillionUsd: 10,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0.125,
  },
  'gpt-5-mini': {
    inputPerMillionUsd: 0.25,
    outputPerMillionUsd: 2,
    reasoningPerMillionUsd: 2,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0.025,
  },
  'gpt-5-nano': {
    inputPerMillionUsd: 0.05,
    outputPerMillionUsd: 0.4,
    reasoningPerMillionUsd: 0.4,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0.005,
  },
  o3: {
    inputPerMillionUsd: 2,
    outputPerMillionUsd: 8,
    reasoningPerMillionUsd: 8,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0.5,
  },
  'o4-mini': {
    inputPerMillionUsd: 1.1,
    outputPerMillionUsd: 4.4,
    reasoningPerMillionUsd: 4.4,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0.275,
  },
};

export const googleTokenRates: Record<GoogleModelId, TokenRate> = {
  'gemini-2.5-pro': {
    inputPerMillionUsd: 1.25,
    outputPerMillionUsd: 10,
    reasoningPerMillionUsd: 10,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0,
  },
  'gemini-2.5-flash': {
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
    reasoningPerMillionUsd: 2.5,
    cacheCreationPerMillionUsd: 0,
    cacheReadPerMillionUsd: 0,
  },
};
