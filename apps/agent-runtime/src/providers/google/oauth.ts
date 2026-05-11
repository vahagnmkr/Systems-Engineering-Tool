import crypto from 'node:crypto';
import { prisma } from '@se-platform/database';

const GOOGLE_PROVIDER = 'GOOGLE' as never;
const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REDIRECT_URI = 'http://localhost:1455/auth/callback';
const GOOGLE_SCOPE = 'openid email profile https://www.googleapis.com/auth/cloud-platform';
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

type OAuthStatePayload = {
  provider: 'google';
  userId: string;
  redirectTo?: string;
  nonce: string;
  codeVerifier: string;
  issuedAt: number;
};

export type GoogleProviderCredentialDiagnostics = {
  connected: boolean;
  refreshed: boolean;
  expiresAt: string | null;
  expired: boolean;
  expiresSoon: boolean;
  hasRefreshToken: boolean;
  accountId: string | null;
  mode: 'vertex-oauth';
  status: 'ready' | 'refreshable' | 'expired' | 'missing' | 'misconfigured' | 'unsupported';
  projectIdConfigured: boolean;
  clientConfigured: boolean;
  runtimeEligible: boolean;
  reason: string | null;
};

export type GoogleOAuthTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date | null;
  accountId: string | null;
};

function getRequiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function getEncryptionKey(): Buffer {
  const raw = process.env.PROVIDER_CREDENTIAL_ENCRYPTION_KEY ?? getRequiredEnv('OPENAI_CODEX_ENCRYPTION_KEY');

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

  throw new Error('Provider credential encryption key must resolve to exactly 32 bytes');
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

function encryptValue(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join('.');
}

function decryptValue(value: string): string {
  const [iv, tag, payload] = value.split('.');

  if (!iv || !tag || !payload) {
    throw new Error('Invalid encrypted payload');
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));

  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload, 'base64')),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

function randomPkceVerifier() {
  return base64UrlEncode(crypto.randomBytes(64));
}

function createCodeChallenge(codeVerifier: string) {
  return base64UrlEncode(crypto.createHash('sha256').update(codeVerifier).digest());
}

function encodeState(payload: OAuthStatePayload): string {
  const serialized = JSON.stringify(payload);
  return base64UrlEncode(JSON.stringify({ payload: serialized, sig: signStatePayload(serialized) }));
}

export function decodeGoogleState(state: string): OAuthStatePayload {
  const wrapped = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as {
    payload?: string;
    sig?: string;
  };

  if (!wrapped.payload || !wrapped.sig) {
    throw new Error('Invalid Google OAuth state');
  }

  const expectedSig = signStatePayload(wrapped.payload);
  const actualSigBuffer = Buffer.from(wrapped.sig);
  const expectedSigBuffer = Buffer.from(expectedSig);
  if (actualSigBuffer.length !== expectedSigBuffer.length || !crypto.timingSafeEqual(actualSigBuffer, expectedSigBuffer)) {
    throw new Error('Invalid Google OAuth state signature');
  }

  const decoded = JSON.parse(wrapped.payload) as OAuthStatePayload;

  if (decoded.provider !== 'google' || !decoded.userId || !decoded.nonce || !decoded.codeVerifier) {
    throw new Error('Invalid Google OAuth state');
  }

  if (!Number.isFinite(decoded.issuedAt) || Date.now() - decoded.issuedAt > OAUTH_STATE_TTL_MS) {
    throw new Error('Expired Google OAuth state');
  }

  return decoded;
}

export function extractGoogleCodeAndStateFromRedirectUrl(redirectUrl: string) {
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
      errorDescription ? `Google OAuth authorization failed: ${error} (${errorDescription})` : `Google OAuth authorization failed: ${error}`,
    );
  }

  if (!code || !state) {
    throw new Error('Redirect URL must include both code and state');
  }

  return { code, state };
}

function getGoogleClientId() {
  return getRequiredEnv('GOOGLE_GEMINI_CLIENT_ID');
}

function getGoogleClientSecret() {
  return getRequiredEnv('GOOGLE_GEMINI_CLIENT_SECRET');
}

function extractAccountIdFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) {
    return null;
  }

  const parts = idToken.split('.');

  if (parts.length < 2) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<string, unknown>;
    const email = payload.email;
    if (typeof email === 'string' && email.length > 0) {
      return email;
    }

    const subject = payload.sub;
    return typeof subject === 'string' && subject.length > 0 ? subject : null;
  } catch {
    return null;
  }
}

export function createGoogleAuthorizationUrl(input: { userId: string; redirectTo?: string }) {
  const codeVerifier = randomPkceVerifier();
  const codeChallenge = createCodeChallenge(codeVerifier);
  const state = encodeState({
    provider: 'google',
    userId: input.userId,
    redirectTo: input.redirectTo,
    nonce: crypto.randomUUID(),
    codeVerifier,
    issuedAt: Date.now(),
  });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: getGoogleClientId(),
    redirect_uri: GOOGLE_REDIRECT_URI,
    scope: GOOGLE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });

  return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
}

async function exchangeTokenRequest(params: Record<string, string>) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      client_id: getGoogleClientId(),
      client_secret: getGoogleClientSecret(),
      ...params,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Google OAuth token exchange failed: ${response.status} ${errorText}`);
  }

  return (await response.json()) as Record<string, unknown>;
}

function normalizeTokens(payload: Record<string, unknown>): GoogleOAuthTokens {
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : null;
  const accessToken = String(payload.access_token ?? '');

  if (!accessToken) {
    throw new Error('Google OAuth response did not include an access token');
  }

  return {
    accessToken,
    refreshToken:
      typeof payload.refresh_token === 'string' && payload.refresh_token.length > 0
        ? payload.refresh_token
        : undefined,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null,
    accountId: extractAccountIdFromIdToken(typeof payload.id_token === 'string' ? payload.id_token : undefined),
  };
}

export async function exchangeGoogleCodeForToken(code: string, codeVerifier: string): Promise<GoogleOAuthTokens> {
  const payload = await exchangeTokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: GOOGLE_REDIRECT_URI,
    code_verifier: codeVerifier,
  });

  return normalizeTokens(payload);
}

export async function refreshGoogleToken(refreshToken: string): Promise<GoogleOAuthTokens> {
  const current = await exchangeTokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  return normalizeTokens(current);
}

export async function storeGoogleOAuthCredential(input: { userId: string; tokens: GoogleOAuthTokens }) {
  const existing = await prisma.providerCredential.findFirst({
    where: {
      userId: input.userId,
      provider: GOOGLE_PROVIDER,
    },
    select: { id: true },
  });

  const data = {
    userId: input.userId,
    provider: GOOGLE_PROVIDER,
    encryptedApiKey: input.tokens.accountId ? encryptValue(input.tokens.accountId) : null,
    oauthAccessToken: encryptValue(input.tokens.accessToken),
    oauthRefreshToken: input.tokens.refreshToken ? encryptValue(input.tokens.refreshToken) : null,
    expiresAt: input.tokens.expiresAt,
  };

  return existing
    ? prisma.providerCredential.update({ where: { id: existing.id }, data })
    : prisma.providerCredential.create({ data });
}

export async function disconnectGoogleProvider(userId: string) {
  await prisma.providerCredential.deleteMany({
    where: {
      userId,
      provider: GOOGLE_PROVIDER,
    },
  });
}

export async function getGoogleProviderCredentialState(userId: string) {
  const credential = await prisma.providerCredential.findFirst({
    where: {
      userId,
      provider: GOOGLE_PROVIDER,
    },
  });

  if (!credential?.oauthAccessToken) {
    return null;
  }

  if (credential.expiresAt && credential.oauthRefreshToken && credential.expiresAt.getTime() <= Date.now()) {
    const refreshed = await refreshGoogleToken(decryptValue(credential.oauthRefreshToken));
    await storeGoogleOAuthCredential({ userId, tokens: refreshed });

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

export async function getGoogleProviderCredentialDiagnostics(userId: string): Promise<GoogleProviderCredentialDiagnostics> {
  const credential = await prisma.providerCredential.findFirst({
    where: {
      userId,
      provider: GOOGLE_PROVIDER,
    },
  });

  const hasAccessToken = Boolean(credential?.oauthAccessToken);
  const hasRefreshToken = Boolean(credential?.oauthRefreshToken);
  const expiresAt = credential?.expiresAt ?? null;
  const expired = Boolean(expiresAt && expiresAt.getTime() <= Date.now());
  const expiresSoon = Boolean(expiresAt && expiresAt.getTime() - Date.now() <= 10 * 60 * 1000 && !expired);
  const projectIdConfigured = Boolean(process.env.GOOGLE_GEMINI_PROJECT_ID);
  const clientConfigured = Boolean(process.env.GOOGLE_GEMINI_CLIENT_ID && process.env.GOOGLE_GEMINI_CLIENT_SECRET);

  if (!hasAccessToken) {
    return {
      connected: false,
      refreshed: false,
      expiresAt: expiresAt?.toISOString() ?? null,
      expired,
      expiresSoon,
      hasRefreshToken,
      accountId: null,
      mode: 'vertex-oauth',
      status: 'missing',
      projectIdConfigured,
      clientConfigured,
      runtimeEligible: false,
      reason: 'No Google OAuth credential is stored.',
    };
  }

  const accountId = credential?.encryptedApiKey ? decryptValue(credential.encryptedApiKey) : null;

  if (!projectIdConfigured || !clientConfigured) {
    return {
      connected: true,
      refreshed: false,
      expiresAt: expiresAt?.toISOString() ?? null,
      expired,
      expiresSoon,
      hasRefreshToken,
      accountId,
      mode: 'vertex-oauth',
      status: 'misconfigured',
      projectIdConfigured,
      clientConfigured,
      runtimeEligible: false,
      reason: 'Google Gemini runtime is not fully configured for Vertex execution.',
    };
  }

  if (expired && !hasRefreshToken) {
    return {
      connected: true,
      refreshed: false,
      expiresAt: expiresAt?.toISOString() ?? null,
      expired: true,
      expiresSoon: false,
      hasRefreshToken: false,
      accountId,
      mode: 'vertex-oauth',
      status: 'expired',
      projectIdConfigured,
      clientConfigured,
      runtimeEligible: false,
      reason: 'Google OAuth credential is expired and cannot refresh.',
    };
  }

  return {
    connected: true,
    refreshed: false,
    expiresAt: expiresAt?.toISOString() ?? null,
    expired,
    expiresSoon,
    hasRefreshToken,
    accountId,
    mode: 'vertex-oauth',
    status: 'unsupported',
    projectIdConfigured,
    clientConfigured,
    runtimeEligible: false,
    reason: 'Stored Google OAuth credentials are present, but this runtime path is not currently trusted for Gemini execution in this environment.',
  };
}
