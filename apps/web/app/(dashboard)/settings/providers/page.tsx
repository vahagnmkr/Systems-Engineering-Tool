'use client';

import { useEffect, useMemo, useState } from 'react';
import { appPath } from '@/lib/api/client';

type ProviderId = 'openai' | 'google';
type ProviderAuthMode = 'connect' | 'reconnect' | 'switch';

type ConnectedProvider = {
  provider: ProviderId;
  label: string;
  connected: boolean;
  routingEligible: boolean;
  expiresAt: string | null;
  hasRefreshToken: boolean;
  updatedAt: string | null;
  accountId: string | null;
  diagnostics?: {
    connected: boolean;
    refreshed: boolean;
    expiresAt: string | null;
    expired: boolean;
    expiresSoon: boolean;
    hasRefreshToken: boolean;
    accountId: string | null;
    mode: 'codex-oauth' | 'vertex-oauth';
    status: 'ready' | 'refreshable' | 'expired' | 'missing' | 'misconfigured' | 'unsupported';
    reason?: string | null;
    runtimeEligible?: boolean;
    projectIdConfigured?: boolean;
    clientConfigured?: boolean;
  } | null;
};

type OpenAiDiagnosticsStatus = NonNullable<ConnectedProvider['diagnostics']>['status'];

type ProvidersPayload = {
  providers: ConnectedProvider[];
  primaryProvider: ProviderId;
  fallbackProvider: ProviderId | null;
};

type HealthPayload = {
  status: 'ok';
  service: 'web';
  timestamp: string;
  runtime:
    | {
        available: true;
        status: 'ok';
        service: string;
        timestamp: string;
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
};

const providerUi = {
  openai: {
    label: 'OpenAI',
    description: 'Connect ChatGPT OAuth for the Codex-backed OpenAI path.',
  },
  google: {
    label: 'Gemini',
    description: 'Connect your Google account for Gemini OAuth access.',
  },
} as const;

function formatDiagnosticStatus(status?: OpenAiDiagnosticsStatus) {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'refreshable':
      return 'Refreshable';
    case 'expired':
      return 'Expired';
    case 'misconfigured':
      return 'Misconfigured';
    case 'unsupported':
      return 'Unsupported';
    case 'missing':
      return 'Missing';
    default:
      return 'Unknown';
  }
}

function diagnosticTone(status?: string) {
  switch (status) {
    case 'ready':
      return 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200';
    case 'refreshable':
      return 'border-amber-400/20 bg-amber-400/10 text-amber-100';
    case 'expired':
      return 'border-rose-400/20 bg-rose-400/10 text-rose-100';
    case 'misconfigured':
    case 'unsupported':
      return 'border-amber-400/20 bg-amber-400/10 text-amber-100';
    case 'missing':
    default:
      return 'border-white/10 bg-white/5 text-slate-300';
  }
}

export default function ProviderSettingsPage() {
  const [providers, setProviders] = useState<ConnectedProvider[]>([]);
  const [primaryProvider, setPrimaryProvider] = useState<ProviderId>('openai');
  const [fallbackProvider, setFallbackProvider] = useState<ProviderId | null>(null);
  const [activeProvider, setActiveProvider] = useState<ProviderId>('openai');
  const [authMode, setAuthMode] = useState<ProviderAuthMode>('connect');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const [authorizationUrl, setAuthorizationUrl] = useState('');
  const [redirectUrlInput, setRedirectUrlInput] = useState('');
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const connectedProviders = useMemo(
    () => providers.filter((provider) => provider.routingEligible).map((provider) => provider.provider),
    [providers],
  );

  async function loadProviders() {
    const [providerResponse, healthResponse] = await Promise.all([
      fetch(appPath('/api/v1/settings/providers'), { cache: 'no-store' }),
      fetch(appPath('/api/v1/health'), { cache: 'no-store' }),
    ]);
    const payload = (await providerResponse.json()) as {
      data: ProvidersPayload | null;
      error: { message: string; code: string } | null;
    };
    const healthPayload = (await healthResponse.json()) as {
      data: HealthPayload | null;
      error: { message: string; code: string } | null;
    };

    if (!providerResponse.ok || !payload.data) {
      throw new Error(payload.error?.message ?? 'Failed to load provider settings');
    }

    setProviders(payload.data.providers);
    setPrimaryProvider(payload.data.primaryProvider);
    setFallbackProvider(payload.data.fallbackProvider);
    setHealth(healthPayload.data ?? null);
  }

  useEffect(() => {
    let cancelled = false;

    async function initialize() {
      try {
        await loadProviders();
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Failed to load provider settings');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void initialize();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (connectedProviders.length === 0) {
      return;
    }

    if (!connectedProviders.includes(primaryProvider)) {
      setPrimaryProvider(connectedProviders[0]);
    }

    if (fallbackProvider && (!connectedProviders.includes(fallbackProvider) || fallbackProvider === primaryProvider)) {
      setFallbackProvider(null);
    }
  }, [connectedProviders, fallbackProvider, primaryProvider]);

  const activeProviderState = providers.find((provider) => provider.provider === activeProvider) ?? null;

  const authFlowContent = useMemo(() => {
    const label = providerUi[activeProvider].label;

    switch (authMode) {
      case 'switch':
        return {
          actionLabel: `Open ${label} switch URL`,
          stepOneDescription: `Open the switch flow, sign into the other ${label} account, then copy the final redirect URL.`,
          stepTwoDescription: 'Paste the complete http://localhost:1455/auth/callback?... URL here.',
          submitSuccessMessage: `${label} account switched.`,
        };
      case 'reconnect':
        return {
          actionLabel: `Open ${label} reconnect URL`,
          stepOneDescription: `Open the reconnect flow, finish sign-in, then copy the final redirect URL.`,
          stepTwoDescription: 'Paste the complete http://localhost:1455/auth/callback?... URL here.',
          submitSuccessMessage: `${label} reconnected.`,
        };
      case 'connect':
      default:
        return {
          actionLabel: `Open ${label} authorization URL`,
          stepOneDescription: `Open the authorization flow, sign in with ${label}, then copy the final redirect URL.`,
          stepTwoDescription: 'Paste the complete http://localhost:1455/auth/callback?... URL here.',
          submitSuccessMessage: `${label} connected.`,
        };
    }
  }, [activeProvider, authMode]);

  async function handleGenerateAuthorizationUrl(provider: ProviderId, mode: ProviderAuthMode) {
    try {
      setBusy(true);
      setActiveProvider(provider);
      setAuthMode(mode);
      setError(null);
      setSuccess(null);
      setAuthorizationUrl('');
      setRedirectUrlInput('');

      const response = await fetch(appPath('/api/v1/settings/providers'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          redirectTo: '/settings/providers',
        }),
      });

      const payload = (await response.json()) as {
        data: { authorizationUrl?: string } | null;
        error: { message: string; code: string } | null;
      };

      if (!response.ok || !payload.data?.authorizationUrl) {
        throw new Error(payload.error?.message ?? `Failed to generate ${providerUi[provider].label} authorization URL`);
      }

      setAuthorizationUrl(payload.data.authorizationUrl);
      window.open(payload.data.authorizationUrl, '_blank', 'noopener,noreferrer');
      setSuccess(`${providerUi[provider].label} flow opened.`);
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : 'Failed to start provider OAuth flow');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect(provider: ProviderId) {
    try {
      setBusy(true);
      setError(null);
      setSuccess(null);
      setAuthorizationUrl('');
      setRedirectUrlInput('');

      const response = await fetch(appPath('/api/v1/settings/providers'), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });

      const payload = (await response.json()) as {
        data: { connected?: boolean } | null;
        error: { message: string; code: string } | null;
      };

      if (!response.ok || payload.error) {
        throw new Error(payload.error?.message ?? `Failed to disconnect ${providerUi[provider].label}`);
      }

      await loadProviders();
      setSuccess(`${providerUi[provider].label} disconnected.`);
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : 'Failed to disconnect provider');
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitRedirectUrl() {
    try {
      setBusy(true);
      setError(null);
      setSuccess(null);

      const response = await fetch(appPath('/api/v1/settings/providers/callback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: activeProvider,
          redirectUrl: redirectUrlInput,
        }),
      });

      const payload = (await response.json()) as {
        data: { connected?: boolean } | null;
        error: { message: string; code: string } | null;
      };

      if (!response.ok || !payload.data?.connected) {
        throw new Error(payload.error?.message ?? `Failed to connect ${providerUi[activeProvider].label}`);
      }

      await loadProviders();
      setAuthorizationUrl('');
      setRedirectUrlInput('');
      setSuccess(authFlowContent.submitSuccessMessage);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to submit redirect URL');
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePreferences() {
    try {
      setSavingPreferences(true);
      setError(null);
      setSuccess(null);

      const response = await fetch(appPath('/api/v1/settings/providers'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          primaryProvider,
          fallbackProvider,
        }),
      });

      const payload = (await response.json()) as {
        data: { primaryProvider: ProviderId; fallbackProvider: ProviderId | null } | null;
        error: { message: string; code: string } | null;
      };

      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? 'Failed to save provider routing');
      }

      setPrimaryProvider(payload.data.primaryProvider);
      setFallbackProvider(payload.data.fallbackProvider);
      setSuccess('Provider routing saved.');
      await loadProviders();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Failed to save provider routing');
    } finally {
      setSavingPreferences(false);
    }
  }

  return (
    <main className="space-y-6 px-1 pb-8 text-slate-100">
      <section className="surface-panel overflow-hidden">
        <div className="grid gap-8 px-6 py-7 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)] lg:px-8">
          <div>
            <p className="surface-label">Settings</p>
            <h1 className="surface-title mt-3">Provider routing</h1>
            <p className="surface-subtitle mt-4 max-w-2xl">
              Connect OpenAI, Gemini, or both. Pick who runs first, who takes over on failure, and keep the auth handoff
              explicit instead of hiding it behind magic.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
            <div className="surface-panel-soft px-4 py-4">
              <p className="surface-label">Connected</p>
              <p className="mt-3 text-3xl font-semibold text-white">{connectedProviders.length}</p>
            </div>
            <div className="surface-panel-soft px-4 py-4">
              <p className="surface-label">Primary</p>
              <p className="mt-3 text-xl font-semibold text-cyan-200">{providerUi[primaryProvider].label}</p>
            </div>
            <div className="surface-panel-soft px-4 py-4">
              <p className="surface-label">Fallback</p>
              <p className="mt-3 text-xl font-semibold text-slate-200">{fallbackProvider ? providerUi[fallbackProvider].label : 'None'}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        {(['openai', 'google'] as const).map((provider) => {
          const state = providers.find((item) => item.provider === provider);
          const connected = Boolean(state?.connected);

          return (
            <article key={provider} className="surface-panel overflow-hidden px-6 py-6">
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="surface-label">Provider</p>
                    <h2 className="mt-2 text-2xl font-semibold text-white">{providerUi[provider].label}</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-300">{providerUi[provider].description}</p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      state?.routingEligible
                        ? 'border border-emerald-400/20 bg-emerald-400/10 text-emerald-200'
                        : connected
                          ? 'border border-amber-400/20 bg-amber-400/10 text-amber-100'
                        : 'border border-white/10 bg-white/5 text-slate-300'
                    }`}
                  >
                    {loading ? 'Checking' : state?.routingEligible ? 'Runtime ready' : connected ? 'Credential stored' : 'Not connected'}
                  </span>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="surface-panel-soft px-4 py-4">
                    <p className="surface-label">Account</p>
                    <p className="mt-3 break-all text-sm text-slate-200">{state?.accountId ?? 'Not available'}</p>
                  </div>
                  <div className="surface-panel-soft px-4 py-4">
                    <p className="surface-label">Expires</p>
                    <p className="mt-3 text-sm text-slate-200">{state?.expiresAt ? new Date(state.expiresAt).toLocaleString() : 'Unknown'}</p>
                  </div>
                  <div className="surface-panel-soft px-4 py-4">
                    <p className="surface-label">Refresh token</p>
                    <p className="mt-3 text-sm text-slate-200">{state?.hasRefreshToken ? 'Stored' : 'Missing'}</p>
                  </div>
                </div>

                {state?.diagnostics ? (
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-3 py-1 text-xs font-medium ${diagnosticTone(state.diagnostics.status)}`}>
                        {provider === 'openai' ? 'Codex OAuth' : 'Gemini runtime'} {formatDiagnosticStatus(state.diagnostics.status)}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-slate-300">
                        Mode {state.diagnostics.mode}
                      </span>
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${
                          state.routingEligible
                            ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-200'
                            : 'border-amber-400/20 bg-amber-400/10 text-amber-100'
                        }`}
                      >
                        {state.routingEligible ? 'Eligible for routing' : 'Blocked from routing'}
                      </span>
                      {state.diagnostics.refreshed ? (
                        <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1 text-xs font-medium text-cyan-100">
                          Refreshed this check
                        </span>
                      ) : null}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="surface-panel-soft px-4 py-4">
                        <p className="surface-label">Credential status</p>
                        <p className="mt-3 text-sm text-slate-200">{formatDiagnosticStatus(state.diagnostics.status)}</p>
                      </div>
                      <div className="surface-panel-soft px-4 py-4">
                        <p className="surface-label">Expiry state</p>
                        <p className="mt-3 text-sm text-slate-200">
                          {state.diagnostics.expired ? 'Expired' : state.diagnostics.expiresSoon ? 'Expires soon' : 'Healthy'}
                        </p>
                      </div>
                      <div className="surface-panel-soft px-4 py-4">
                        <p className="surface-label">Refresh token</p>
                        <p className="mt-3 text-sm text-slate-200">{state.diagnostics.hasRefreshToken ? 'Available' : 'Missing'}</p>
                      </div>
                      <div className="surface-panel-soft px-4 py-4">
                        <p className="surface-label">Account ID</p>
                        <p className="mt-3 break-all text-sm text-slate-200">{state.diagnostics.accountId ?? 'Not available'}</p>
                      </div>
                    </div>

                    {provider === 'google' ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="surface-panel-soft px-4 py-4">
                          <p className="surface-label">Project config</p>
                          <p className="mt-3 text-sm text-slate-200">{state.diagnostics.projectIdConfigured ? 'Configured' : 'Missing'}</p>
                        </div>
                        <div className="surface-panel-soft px-4 py-4">
                          <p className="surface-label">OAuth app config</p>
                          <p className="mt-3 text-sm text-slate-200">{state.diagnostics.clientConfigured ? 'Configured' : 'Missing'}</p>
                        </div>
                      </div>
                    ) : null}

                    {state.diagnostics.reason ? (
                      <div className="rounded-2xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
                        {state.diagnostics.reason}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleGenerateAuthorizationUrl(provider, connected ? 'reconnect' : 'connect')}
                    disabled={busy}
                    className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy && activeProvider === provider ? 'Opening…' : connected ? 'Reconnect' : 'Connect'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGenerateAuthorizationUrl(provider, 'switch')}
                    disabled={busy}
                    className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Switch account
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDisconnect(provider)}
                    disabled={busy || !connected}
                    className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-2.5 text-sm font-medium text-rose-100 transition hover:bg-rose-400/15 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {health?.runtime?.available ? (
        <section className="surface-panel px-6 py-6">
          <div className="space-y-4">
            <div>
              <p className="surface-label">Runtime readiness</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">Assistant path diagnostics</h2>
              <p className="mt-2 text-sm text-slate-300">
                Provider {health.runtime.assistant?.provider ?? 'unknown'} · model {health.runtime.assistant?.model ?? 'unknown'} · mode {health.runtime.assistant?.mode ?? 'unknown'}
              </p>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className="surface-panel-soft px-4 py-4">
                <p className="surface-label">Runtime</p>
                <p className="mt-3 text-sm text-slate-200">{health.runtime.service}</p>
              </div>
              <div className="surface-panel-soft px-4 py-4">
                <p className="surface-label">Assistant available</p>
                <p className="mt-3 text-sm text-slate-200">{health.runtime.assistant?.available ? 'Yes' : 'No'}</p>
              </div>
              <div className="surface-panel-soft px-4 py-4">
                <p className="surface-label">Codex binary</p>
                <p className="mt-3 text-sm text-slate-200">{health.runtime.assistant?.binaryAvailable ? 'Available' : 'Missing'}</p>
              </div>
            </div>

            {health.runtime.assistant?.binaryPath ? (
              <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 text-xs leading-6 text-slate-300 break-all">
                {health.runtime.assistant.binaryPath}
              </div>
            ) : null}
          </div>
        </section>
      ) : health?.runtime && health.runtime.available === false ? (
        <section className="rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          Runtime unavailable: {health.runtime.reason}
        </section>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)]">
        <section className="surface-panel px-6 py-6">
          <div className="space-y-5">
            <div>
              <p className="surface-label">Routing</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">Primary and fallback</h2>
              <p className="mt-2 text-sm text-slate-300">Primary runs first. Fallback is used only if the primary path fails.</p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-2 text-sm text-slate-200">
                <span className="font-medium">Primary provider</span>
                <select
                  value={primaryProvider}
                  onChange={(event) => setPrimaryProvider(event.target.value as ProviderId)}
                  className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/40"
                >
                  {connectedProviders.map((provider) => (
                    <option key={provider} value={provider} className="bg-slate-900 text-white">
                      {providerUi[provider].label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-2 text-sm text-slate-200">
                <span className="font-medium">Fallback provider</span>
                <select
                  value={fallbackProvider ?? ''}
                  onChange={(event) => setFallbackProvider((event.target.value as ProviderId) || null)}
                  className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-slate-100 outline-none focus:border-cyan-300/40"
                >
                  <option value="" className="bg-slate-900 text-white">None</option>
                  {connectedProviders
                    .filter((provider) => provider !== primaryProvider)
                    .map((provider) => (
                      <option key={provider} value={provider} className="bg-slate-900 text-white">
                        {providerUi[provider].label}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void handleSavePreferences()}
              disabled={savingPreferences || connectedProviders.length === 0}
              className="rounded-2xl bg-cyan-300 px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {savingPreferences ? 'Saving…' : 'Save routing'}
            </button>
          </div>
        </section>

        <section className="surface-panel px-6 py-6">
          <div className="space-y-4">
            <div>
              <p className="surface-label">Manual callback</p>
              <h2 className="mt-2 text-2xl font-semibold text-white">Explicit OAuth handoff</h2>
              <p className="mt-2 text-sm text-slate-300">Active provider: {providerUi[activeProvider].label}</p>
            </div>

            <div className="surface-panel-soft px-4 py-4">
              <p className="text-sm leading-6 text-slate-300">{authFlowContent.stepOneDescription}</p>
              <button
                type="button"
                onClick={() => void handleGenerateAuthorizationUrl(activeProvider, authMode)}
                disabled={busy}
                className="mt-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? 'Working…' : authFlowContent.actionLabel}
              </button>
            </div>

            {authorizationUrl ? (
              <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 text-xs leading-6 text-slate-300 break-all">
                {authorizationUrl}
              </div>
            ) : null}

            <div className="space-y-3">
              <p className="text-sm text-slate-300">{authFlowContent.stepTwoDescription}</p>
              <textarea
                value={redirectUrlInput}
                onChange={(event) => setRedirectUrlInput(event.target.value)}
                rows={5}
                placeholder="Paste the full redirect URL here"
                className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-cyan-300/40"
              />
              <button
                type="button"
                onClick={() => void handleSubmitRedirectUrl()}
                disabled={busy || !redirectUrlInput.trim()}
                className="rounded-2xl bg-emerald-300 px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-emerald-200 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? 'Submitting…' : `Submit ${providerUi[activeProvider].label} redirect URL`}
              </button>
            </div>
          </div>
        </section>
      </section>

      {error ? <p className="rounded-2xl border border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">{error}</p> : null}
      {success ? <p className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">{success}</p> : null}
    </main>
  );
}
