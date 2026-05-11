import { prisma } from '@se-platform/database';
import { getGoogleProviderCredentialState } from './google/oauth';
import { GoogleProvider } from './google/index';
import { providerDefaults, type ProviderName, type SubagentType } from './models';
import { getOpenAIProviderCredentialState } from './openai/oauth';
import { OpenAIProvider } from './openai/index';
import type { AIProvider } from './types';

export * from './types';
export * from './models';
export * from './usage-tracker';

export type { ProviderName } from './models';

export type ProviderFactoryOptions = {
  apiKey?: string;
  accessToken?: string;
};

const providerTypeToNameMap = {
  OPENAI: 'openai',
  GOOGLE: 'google',
} as const;

const providerNameToTypeMap = {
  openai: 'OPENAI',
  google: 'GOOGLE',
} as const;

export function getDefaultProviderName(): ProviderName {
  return 'openai';
}

export function providerTypeToName(providerType: keyof typeof providerTypeToNameMap): ProviderName {
  return providerTypeToNameMap[providerType];
}

export function providerNameToType(providerName: ProviderName) {
  return providerNameToTypeMap[providerName];
}

export function getDefaultModelForSubagent(
  subagentType: SubagentType,
  providerName: ProviderName = 'openai',
) {
  return providerDefaults[providerName][subagentType];
}

export function createProvider(name: ProviderName, options: ProviderFactoryOptions = {}): AIProvider {
  switch (name) {
    case 'openai':
      return new OpenAIProvider({
        apiKey: options.apiKey,
        accessToken: options.accessToken,
      });
    case 'google':
      return new GoogleProvider({
        accessToken: options.accessToken,
      });
    default: {
      const unreachable: never = name;
      throw new Error(`Unsupported provider: ${String(unreachable)}`);
    }
  }
}

export async function createProviderForUser(
  userId: string,
  name: ProviderName = 'openai',
  options: ProviderFactoryOptions = {},
): Promise<AIProvider> {
  if (name === 'openai') {
    const credentialState = await getOpenAIProviderCredentialState(userId);

    if (!options.accessToken && !credentialState?.accessToken) {
      throw new Error('OpenAI Codex OAuth is not connected for this user');
    }

    return new OpenAIProvider({
      apiKey: options.apiKey,
      accessToken: options.accessToken ?? credentialState?.accessToken ?? undefined,
    });
  }

  const credentialState = await getGoogleProviderCredentialState(userId);
  return new GoogleProvider({
    accessToken: options.accessToken ?? credentialState?.accessToken ?? undefined,
  });
}

export async function userHasProviderAccess(userId: string, name: ProviderName = 'openai') {
  if (name === 'openai') {
    const credentialState = await getOpenAIProviderCredentialState(userId);
    return Boolean(credentialState?.accessToken);
  }

  const credentialState = await getGoogleProviderCredentialState(userId);
  return Boolean(credentialState?.accessToken);
}

export async function getProviderExecutionOrderForUser(userId: string): Promise<ProviderName[]> {
  const [user, credentials] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        primaryProvider: true,
        fallbackProvider: true,
      },
    }),
    prisma.providerCredential.findMany({
      where: { userId },
      select: {
        provider: true,
        oauthAccessToken: true,
      },
    }),
  ]);

  const connected = new Set<ProviderName>(
    credentials
      .filter((credential) => Boolean(credential.oauthAccessToken) && credential.provider in providerTypeToNameMap)
      .map((credential) => providerTypeToName(credential.provider as keyof typeof providerTypeToNameMap)),
  );

  const orderedCandidates: ProviderName[] = [
    user?.primaryProvider && user.primaryProvider in providerTypeToNameMap
      ? providerTypeToName(user.primaryProvider as keyof typeof providerTypeToNameMap)
      : getDefaultProviderName(),
    user?.fallbackProvider && user.fallbackProvider in providerTypeToNameMap
      ? providerTypeToName(user.fallbackProvider as keyof typeof providerTypeToNameMap)
      : undefined,
    getDefaultProviderName(),
    ...Array.from(connected),
  ].filter((provider): provider is ProviderName => Boolean(provider));

  const uniqueOrdered = orderedCandidates.filter((provider, index) => orderedCandidates.indexOf(provider) === index);

  return uniqueOrdered.filter((provider) => connected.has(provider));
}
