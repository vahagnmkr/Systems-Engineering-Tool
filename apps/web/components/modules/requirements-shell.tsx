'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ApiError, PaginatedApiSuccess } from '@se-platform/shared-types';
import { appPath, getJson } from '@/lib/api/client';
import type { RequirementRecord } from '@/lib/api/modules';

export function RequirementsShell({ projectId }: { projectId: string }) {
  const [requirements, setRequirements] = useState<RequirementRecord[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRequirements = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await getJson<PaginatedApiSuccess<RequirementRecord> | ApiError>(
        `/api/v1/projects/${projectId}/requirements`,
      );

      if ('error' in response && response.error) {
        throw new Error(response.error.message);
      }

      setRequirements(response.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load requirements');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadRequirements();
  }, [loadRequirements]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${projectId}/requirements`), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const payload = (await response.json()) as ApiError | { error: null };

      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to create requirement');
      }

      setText('');
      await loadRequirements();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create requirement');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-6">
        <h1 className="text-3xl font-semibold text-white">Requirements</h1>
        <p className="mt-2 text-sm text-slate-400">
          Add and review project requirements. AI scoring is scaffolded only for now.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-800 bg-slate-900 p-6">
        <label className="grid gap-2 text-sm text-slate-200">
          <span className="font-medium">Add requirement</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            required
            className="min-h-32 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
            placeholder="Enter a requirement statement"
          />
        </label>
        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-blue-800"
          >
            {saving ? 'Saving...' : 'Add requirement'}
          </button>
        </div>
      </form>

      {error ? <div className="rounded-xl border border-red-900 bg-red-950/40 p-4 text-red-200">{error}</div> : null}
      {loading ? <div className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-slate-400">Loading requirements...</div> : null}

      {!loading ? (
        <div className="grid gap-4">
          {requirements.map((requirement) => (
            <article key={requirement.id} className="rounded-xl border border-slate-800 bg-slate-900 p-6">
              <div className="flex items-start justify-between gap-4">
                <p className="text-sm leading-6 text-slate-200">{requirement.text}</p>
                <span className="rounded-full border border-slate-700 px-3 py-1 text-xs font-medium text-slate-200">
                  Score: {requirement.score ?? 0}
                </span>
              </div>
              <div className="mt-4 flex items-center gap-3 text-xs text-slate-400">
                <span className="rounded-full border border-slate-700 px-2 py-1">{requirement.status}</span>
                <span>{requirement.suggestedRewrite ?? 'Pending AI analysis'}</span>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </div>
  );
}
