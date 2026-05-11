import { prisma } from '@se-platform/database';
import {
  createGoogleAuthorizationUrl,
  decodeGoogleState,
  disconnectGoogleProvider,
  exchangeGoogleCodeForToken,
  extractGoogleCodeAndStateFromRedirectUrl,
  getGoogleProviderCredentialDiagnostics,
  getGoogleProviderCredentialState,
  storeGoogleOAuthCredential,
} from '../providers/google/oauth';
import {
  createOpenAIAuthorizationUrl,
  decodeState,
  disconnectOpenAIProvider,
  exchangeOpenAICodeForToken,
  extractCodeAndStateFromRedirectUrl,
  getOpenAIProviderCredentialDiagnostics,
  getOpenAIProviderCredentialState,
  storeOpenAIOAuthCredential,
} from '../providers/openai/oauth';

export type ProviderName = 'openai' | 'google';

type RouteableProviderName = ProviderName;

function getRouteableProviderNames(input: {
  openAiDiagnostics: Awaited<ReturnType<typeof getOpenAIProviderCredentialDiagnostics>>;
  googleDiagnostics: Awaited<ReturnType<typeof getGoogleProviderCredentialDiagnostics>>;
}) {
  const routeable = new Set<RouteableProviderName>();

  if (input.openAiDiagnostics?.status === 'ready' || input.openAiDiagnostics?.status === 'refreshable') {
    routeable.add('openai');
  }

  if (input.googleDiagnostics?.status === 'ready' || input.googleDiagnostics?.status === 'refreshable') {
    routeable.add('google');
  }

  return routeable;
}

const providerNameToTypeMap = {
  openai: 'OPENAI',
  google: 'GOOGLE',
} as const;

const providerTypeToNameMap = {
  OPENAI: 'openai',
  GOOGLE: 'google',
} as const;

function providerNameToType(providerName: ProviderName) {
  return providerNameToTypeMap[providerName];
}

function providerTypeToName(providerType: keyof typeof providerTypeToNameMap): ProviderName {
  return providerTypeToNameMap[providerType];
}

export async function ensureProviderActorUser(userId: string) {
  return prisma.user.upsert({
    where: { id: userId },
    update: {},
    create: {
      id: userId,
      email: userId === '00000000-0000-0000-0000-000000000001' ? 'dev-user@se-platform.local' : `user-${userId}@se-platform.local`,
      name: userId === '00000000-0000-0000-0000-000000000001' ? 'Development User' : `Workspace User ${userId.slice(0, 8)}`,
    },
    select: {
      id: true,
      primaryProvider: true,
      fallbackProvider: true,
    },
  });
}

export async function listProviderSettings(input: { userId: string; workspaceId: string }) {
  const [user, credentials, openAiState, googleState, openAiDiagnostics, googleDiagnostics] = await Promise.all([
    ensureProviderActorUser(input.userId),
    prisma.providerCredential.findMany({
      where: { userId: input.userId },
      orderBy: [{ provider: 'asc' }, { expiresAt: 'asc' }],
    }),
    getOpenAIProviderCredentialState(input.userId),
    getGoogleProviderCredentialState(input.userId),
    getOpenAIProviderCredentialDiagnostics(input.userId),
    getGoogleProviderCredentialDiagnostics(input.userId),
  ]);

  const routeableProviders = getRouteableProviderNames({ openAiDiagnostics, googleDiagnostics });

  const providers = ['openai', 'google'].map((provider) => {
    const credential = credentials.find((candidate) => providerTypeToName(candidate.provider as 'OPENAI' | 'GOOGLE') === provider);

    return {
      provider,
      label: provider === 'google' ? 'Gemini' : 'OpenAI',
      connected: Boolean(credential?.oauthAccessToken),
      expiresAt: credential?.expiresAt?.toISOString() ?? null,
      hasRefreshToken: Boolean(credential?.oauthRefreshToken),
      updatedAt: null,
      routingEligible: routeableProviders.has(provider as ProviderName),
      accountId: provider === 'openai' ? openAiState?.accountId ?? null : googleState?.accountId ?? null,
      diagnostics: provider === 'openai' ? openAiDiagnostics : googleDiagnostics,
    };
  });

  return {
    workspaceId: input.workspaceId,
    providers,
    primaryProvider: providerTypeToName(user.primaryProvider as 'OPENAI' | 'GOOGLE'),
    fallbackProvider: user.fallbackProvider ? providerTypeToName(user.fallbackProvider as 'OPENAI' | 'GOOGLE') : null,
  };
}

export async function createProviderAuthorization(input: { userId: string; provider: ProviderName; redirectTo?: string }) {
  await ensureProviderActorUser(input.userId);
  const authorizationUrl =
    input.provider === 'openai'
      ? createOpenAIAuthorizationUrl({ userId: input.userId, redirectTo: input.redirectTo })
      : createGoogleAuthorizationUrl({ userId: input.userId, redirectTo: input.redirectTo });

  return { authorizationUrl };
}

export async function updateProviderPreferences(input: {
  userId: string;
  primaryProvider: ProviderName;
  fallbackProvider: ProviderName | null;
}) {
  await ensureProviderActorUser(input.userId);
  const [openAiDiagnostics, googleDiagnostics] = await Promise.all([
    getOpenAIProviderCredentialDiagnostics(input.userId),
    getGoogleProviderCredentialDiagnostics(input.userId),
  ]);
  const routeableProviders = getRouteableProviderNames({ openAiDiagnostics, googleDiagnostics });

  if (!routeableProviders.has(input.primaryProvider)) {
    throw new Error('Primary provider must be runtime-ready before it can be selected');
  }

  if (input.fallbackProvider && !routeableProviders.has(input.fallbackProvider)) {
    throw new Error('Fallback provider must be runtime-ready before it can be selected');
  }

  const user = await prisma.user.update({
    where: { id: input.userId },
    data: {
      primaryProvider: providerNameToType(input.primaryProvider),
      fallbackProvider: input.fallbackProvider ? providerNameToType(input.fallbackProvider) : null,
    },
    select: {
      primaryProvider: true,
      fallbackProvider: true,
    },
  });

  return {
    primaryProvider: providerTypeToName(user.primaryProvider as 'OPENAI' | 'GOOGLE'),
    fallbackProvider: user.fallbackProvider ? providerTypeToName(user.fallbackProvider as 'OPENAI' | 'GOOGLE') : null,
  };
}

export async function disconnectProvider(input: { userId: string; provider: ProviderName }) {
  await (input.provider === 'openai' ? disconnectOpenAIProvider(input.userId) : disconnectGoogleProvider(input.userId));

  const user = await ensureProviderActorUser(input.userId);
  const disconnectedType = providerNameToType(input.provider);
  if (user.primaryProvider === disconnectedType || user.fallbackProvider === disconnectedType) {
    const nextPrimary =
      user.primaryProvider === disconnectedType
        ? user.fallbackProvider && user.fallbackProvider !== disconnectedType
          ? user.fallbackProvider
          : 'OPENAI'
        : user.primaryProvider;

    await prisma.user.update({
      where: { id: input.userId },
      data: {
        primaryProvider: nextPrimary,
        fallbackProvider: user.fallbackProvider === disconnectedType ? null : user.fallbackProvider,
      },
    });
  }

  return { provider: input.provider, connected: false };
}

export async function completeProviderOAuth(input: { provider: ProviderName; redirectUrl: string }) {
  if (input.provider === 'openai') {
    const { code, state } = extractCodeAndStateFromRedirectUrl(input.redirectUrl);
    const statePayload = decodeState(state);
    const tokens = await exchangeOpenAICodeForToken(code, statePayload.codeVerifier);

    await storeOpenAIOAuthCredential({
      userId: statePayload.userId,
      tokens,
    });

    return {
      provider: 'openai' as const,
      connected: true,
      redirectTo: statePayload.redirectTo ?? '/settings/providers',
    };
  }

  const { code, state } = extractGoogleCodeAndStateFromRedirectUrl(input.redirectUrl);
  const statePayload = decodeGoogleState(state);
  const tokens = await exchangeGoogleCodeForToken(code, statePayload.codeVerifier);

  await storeGoogleOAuthCredential({
    userId: statePayload.userId,
    tokens,
  });

  return {
    provider: 'google' as const,
    connected: true,
    redirectTo: statePayload.redirectTo ?? '/settings/providers',
  };
}
