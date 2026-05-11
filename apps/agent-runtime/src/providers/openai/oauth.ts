import crypto from 'node:crypto';
import { prisma } from '@se-platform/database';

const OPENAI_PROVIDER = 'OPENAI' as never;
const OPENAI_CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const OPENAI_CODEX_AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
const OPENAI_CODEX_TOKEN_URL = 'https://auth.openai.com/oauth/token';
const OPENAI_CODEX_SCOPE = 'openid profile email offline_access';
const OPENAI_CODEX_REDIRECT_URI = 'http://localhost:1455/auth/callback';
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

type OAuthStatePayload = {
  provider: 'openai';
  userId: string;
  redirectTo?: string;
  nonce: string;
  codeVerifier: string;
  issuedAt: number;
};

export type OpenAIOAuthTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date | null;
  accountId: string | null;
};

export type ConnectedProvider = {
  provider: 'openai';
  connected: boolean;
  expiresAt: string | null;
  hasRefreshToken: boolean;
  updatedAt: string | null;
  accountId: string | null;
};

export type OpenAIProviderCredentialDiagnostics = {
  connected: boolean;
  refreshed: boolean;
  expiresAt: string | null;
  expired: boolean;
  expiresSoon: boolean;
  hasRefreshToken: boolean;
  accountId: string | null;
  mode: 'codex-oauth';
  status: 'ready' | 'refreshable' | 'expired' | 'missing';
};

const EXPIRING_SOON_WINDOW_MS = 10 * 60 * 1000;

function getRequiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function getEncryptionKey(): Buffer {
  const raw = getRequiredEnv('OPENAI_CODEX_ENCRYPTION_KEY');

  if (/^[a-f0-9]{64}$/i.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  const base64 = Buffer.from(raw, 'base64');
  if (base64.length === 32) {
    return base64;
  }

  const utf8 = Buffer.from(raw, 'utf8');
  if (utf8.length === 32) {
    return utf8;
  }

  throw new Error('OPENAI_CODEX_ENCRYPTION_KEY must resolve to exactly 32 bytes');
}

function base64UrlEncode(input: Buffer | string) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function signStatePayload(payload: string) {
  return base64UrlEncode(crypto.createHmac('sha256', getEncryptionKey()).update(payload).digest());
}

function randomPkceVerifier() {
  return base64UrlEncode(crypto.randomBytes(64));
}

function createCodeChallenge(codeVerifier: string) {
  return base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
}

function encryptValue(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join('.');
}

export function decryptValue(value: string): string {
  const [iv, tag, payload] = value.split('.');

  if (!iv || !tag || !payload) {
    throw new Error('Invalid encrypted payload');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(iv, 'base64'),
  );

  decipher.setAuthTag(Buffer.from(tag, 'base64'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload, 'base64')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

function encodeState(payload: OAuthStatePayload): string {
  const serialized = JSON.stringify(payload);
  return base64UrlEncode(JSON.stringify({ payload: serialized, sig: signStatePayload(serialized) }));
}

export function decodeState(state: string): OAuthStatePayload {
  const wrapped = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as {
    payload?: string;
    sig?: string;
  };

  if (!wrapped.payload || !wrapped.sig) {
    throw new Error('Invalid OAuth state');
  }

  const expectedSig = signStatePayload(wrapped.payload);
  const actualSigBuffer = Buffer.from(wrapped.sig);
  const expectedSigBuffer = Buffer.from(expectedSig);
  if (actualSigBuffer.length !== expectedSigBuffer.length || !crypto.timingSafeEqual(actualSigBuffer, expectedSigBuffer)) {
    throw new Error('Invalid OAuth state signature');
  }

  const decoded = JSON.parse(wrapped.payload) as OAuthStatePayload;

  if (decoded.provider !== 'openai' || !decoded.userId || !decoded.nonce || !decoded.codeVerifier) {
    throw new Error('Invalid OAuth state');
  }

  if (!Number.isFinite(decoded.issuedAt) || Date.now() - decoded.issuedAt > OAUTH_STATE_TTL_MS) {
    throw new Error('Expired OAuth state');
  }

  return decoded;
}

export function extractCodeAndStateFromRedirectUrl(redirectUrl: string) {
  let parsedUrl: URL;

  try {
    parsedUrl = new URL(redirectUrl);
  } catch {
    throw new Error('Invalid redirect URL');
  }

  const code = parsedUrl.searchParams.get('code');
  const state = parsedUrl.searchParams.get('state');
  const error = parsedUrl.searchParams.get('error');
  const errorDescription = parsedUrl.searchParams.get('error_description');

  if (error) {
    throw new Error(
      errorDescription ? `OAuth authorization failed: ${error} (${errorDescription})` : `OAuth authorization failed: ${error}`,
    );
  }

  if (!code || !state) {
    throw new Error('Redirect URL must include both code and state');
  }

  return { code, state };
}

function extractAccountIdFromJwt(accessToken: string): string | null {
  const parts = accessToken.split('.');

  if (parts.length < 2) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    const accountId = payload.account_id ?? payload.accountId ?? payload.sub;
    return typeof accountId === 'string' && accountId.length > 0 ? accountId : null;
  } catch {
    return null;
  }
}

export function createOpenAIAuthorizationUrl(input: { userId: string; redirectTo?: string }) {
  const codeVerifier = randomPkceVerifier();
  const codeChallenge = createCodeChallenge(codeVerifier);
  const state = encodeState({
    provider: 'openai',
    userId: input.userId,
    redirectTo: input.redirectTo,
    nonce: crypto.randomUUID(),
    codeVerifier,
    issuedAt: Date.now(),
  });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: OPENAI_CODEX_CLIENT_ID,
    redirect_uri: OPENAI_CODEX_REDIRECT_URI,
    scope: OPENAI_CODEX_SCOPE,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
    id_token_add_organizations: 'true',
    codex_cli_simplified_flow: 'true',
  });

  return `${OPENAI_CODEX_AUTHORIZE_URL}?${params.toString()}`;
}

async function exchangeTokenRequest(params: Record<string, string>) {
  const response = await fetch(OPENAI_CODEX_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      client_id: OPENAI_CODEX_CLIENT_ID,
      ...params,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI Codex OAuth token exchange failed: ${response.status} ${errorText}`);
  }

  return (await response.json()) as Record<string, unknown>;
}

function normalizeTokens(payload: Record<string, unknown>): OpenAIOAuthTokens {
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : null;
  const accessToken = String(payload.access_token ?? '');

  if (!accessToken) {
    throw new Error('OpenAI Codex OAuth response did not include an access token');
  }

  return {
    accessToken,
    refreshToken:
      typeof payload.refresh_token === 'string' && payload.refresh_token.length > 0
        ? payload.refresh_token
        : undefined,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
    accountId: extractAccountIdFromJwt(accessToken),
  };
}

export async function exchangeOpenAICodeForToken(code: string, codeVerifier: string): Promise<OpenAIOAuthTokens> {
  const payload = await exchangeTokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: OPENAI_CODEX_REDIRECT_URI,
    code_verifier: codeVerifier,
  });

  return normalizeTokens(payload);
}

export async function refreshOpenAIToken(refreshToken: string): Promise<OpenAIOAuthTokens> {
  const payload = await exchangeTokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  return normalizeTokens(payload);
}

export async function storeOpenAIOAuthCredential(input: {
  userId: string;
  tokens: OpenAIOAuthTokens;
}) {
  const existing = await prisma.providerCredential.findFirst({
    where: {
      userId: input.userId,
      provider: OPENAI_PROVIDER,
    },
    select: {
      id: true,
    },
  });

  const data = {
    userId: input.userId,
    provider: OPENAI_PROVIDER,
    encryptedApiKey: input.tokens.accountId ? encryptValue(input.tokens.accountId) : null,
    oauthAccessToken: encryptValue(input.tokens.accessToken),
    oauthRefreshToken: input.tokens.refreshToken ? encryptValue(input.tokens.refreshToken) : null,
    expiresAt: input.tokens.expiresAt,
  };

  const result = existing
    ? await prisma.providerCredential.update({
        where: { id: existing.id },
        data,
      })
    : await prisma.providerCredential.create({ data });

  return result;
}

export async function getConnectedProviders(userId: string): Promise<ConnectedProvider[]> {
  const credentials = await prisma.providerCredential.findMany({
    where: { userId },
    orderBy: { expiresAt: 'asc' },
  });

  return credentials.map((credential) => ({
    provider: credential.provider.toLowerCase() as 'openai',
    connected: Boolean(credential.oauthAccessToken),
    expiresAt: credential.expiresAt?.toISOString() ?? null,
    hasRefreshToken: Boolean(credential.oauthRefreshToken),
    updatedAt: credential.expiresAt?.toISOString() ?? null,
    accountId: credential.encryptedApiKey ? decryptValue(credential.encryptedApiKey) : null,
  }));
}

export async function getOpenAIProviderCredentialState(userId: string) {
  const credential = await prisma.providerCredential.findFirst({
    where: {
      userId,
      provider: OPENAI_PROVIDER,
    },
  });

  if (!credential?.oauthAccessToken) {
    return null;
  }

  if (credential.expiresAt && credential.oauthRefreshToken && credential.expiresAt.getTime() <= Date.now()) {
    const refreshed = await refreshOpenAIToken(decryptValue(credential.oauthRefreshToken));
    await storeOpenAIOAuthCredential({ userId, tokens: refreshed });

    return {
      accessToken: refreshed.accessToken,
      expiresAt: refreshed.expiresAt,
      accountId: refreshed.accountId,
      refreshed: true,
    };
  }

  return {
    accessToken: decryptValue(credential.oauthAccessToken),
    expiresAt: credential.expiresAt,
    accountId: credential.encryptedApiKey ? decryptValue(credential.encryptedApiKey) : null,
    refreshed: false,
  };
}

export async function getOpenAIProviderCredentialDiagnostics(userId: string): Promise<OpenAIProviderCredentialDiagnostics> {
  const credential = await prisma.providerCredential.findFirst({
    where: {
      userId,
      provider: OPENAI_PROVIDER,
    },
    select: {
      oauthAccessToken: true,
      oauthRefreshToken: true,
      expiresAt: true,
      encryptedApiKey: true,
    },
  });

  if (!credential?.oauthAccessToken) {
    return {
      connected: false,
      refreshed: false,
      expiresAt: null,
      expired: false,
      expiresSoon: false,
      hasRefreshToken: false,
      accountId: null,
      mode: 'codex-oauth',
      status: 'missing',
    };
  }

  const expiresAtMs = credential.expiresAt?.getTime() ?? null;
  const expired = typeof expiresAtMs === 'number' ? expiresAtMs <= Date.now() : false;
  const expiresSoon = typeof expiresAtMs === 'number' ? expiresAtMs - Date.now() <= EXPIRING_SOON_WINDOW_MS && !expired : false;
  const hasRefreshToken = Boolean(credential.oauthRefreshToken);

  if (expired && hasRefreshToken) {
    const refreshed = await getOpenAIProviderCredentialState(userId);

    return {
      connected: Boolean(refreshed?.accessToken),
      refreshed: Boolean(refreshed?.refreshed),
      expiresAt: refreshed?.expiresAt?.toISOString() ?? null,
      expired: false,
      expiresSoon:
        refreshed?.expiresAt ? refreshed.expiresAt.getTime() - Date.now() <= EXPIRING_SOON_WINDOW_MS : false,
      hasRefreshToken,
      accountId: refreshed?.accountId ?? null,
      mode: 'codex-oauth',
      status: refreshed?.accessToken ? 'ready' : 'refreshable',
    };
  }

  return {
    connected: true,
    refreshed: false,
    expiresAt: credential.expiresAt?.toISOString() ?? null,
    expired,
    expiresSoon,
    hasRefreshToken,
    accountId: credential.encryptedApiKey ? decryptValue(credential.encryptedApiKey) : null,
    mode: 'codex-oauth',
    status: expired ? (hasRefreshToken ? 'refreshable' : 'expired') : hasRefreshToken ? 'refreshable' : 'ready',
  };
}

export async function getDecryptedOpenAIAccessToken(userId: string) {
  const credentialState = await getOpenAIProviderCredentialState(userId);
  return credentialState?.accessToken ?? null;
}

export async function disconnectOpenAIProvider(userId: string) {
  return prisma.providerCredential.deleteMany({
    where: {
      userId,
      provider: OPENAI_PROVIDER,
    },
  });
}
