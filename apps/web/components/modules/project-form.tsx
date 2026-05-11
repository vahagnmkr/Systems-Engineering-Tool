'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { appPath } from '@/lib/api/client';
import { createProjectSchema } from '@/lib/api/projects';
import type { ApiError, ApiSuccess } from '@se-platform/shared-types';
import type { ProjectRecord } from '@/lib/api/projects';

export function ProjectForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [goals, setGoals] = useState('');
  const [objectives, setObjectives] = useState('');
  const [industryDomain, setIndustryDomain] = useState('');
  const [systemType, setSystemType] = useState('');
  const [applicableStandards, setApplicableStandards] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedInput = createProjectSchema.safeParse({
      name,
      goals: goals || undefined,
      objectives: objectives || undefined,
      industryDomain,
      systemType,
      applicableStandards,
    });

    if (!parsedInput.success) {
      setError(parsedInput.error.issues[0]?.message ?? 'Invalid project input');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch(appPath('/api/v1/projects'), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(parsedInput.data),
      });

      const payload = (await response.json()) as ApiSuccess<ProjectRecord> | ApiError;

      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to create project');
      }

      router.push('/projects');
      router.refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to create project');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold text-white">Create project</h1>
            <p className="mt-2 text-sm text-slate-400">
              Start a new project hub and capture the setup profile the analyzer will use automatically.
            </p>
          </div>
          <Link
            href="/projects"
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
          >
            Back to projects
          </Link>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-800 bg-slate-900 p-6">
        <div className="grid gap-6">
          <label className="grid gap-2 text-sm text-slate-200">
            <span className="font-medium">Name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
              placeholder="Mars Orbiter Avionics"
              required
            />
          </label>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Project setup</p>
            <p className="mt-2 text-sm text-slate-500">
              This saved project profile is used on every requirement analysis.
            </p>

            <div className="mt-4 grid gap-6">
              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Industry / Domain</span>
                <span className="text-xs text-slate-500">What industry or domain does this project belong to?</span>
                <input
                  value={industryDomain}
                  onChange={(event) => setIndustryDomain(event.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                  placeholder="Aerospace, medical devices, automotive, fintech"
                  required
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">System Type</span>
                <span className="text-xs text-slate-500">What system, product, or solution is this project for?</span>
                <input
                  value={systemType}
                  onChange={(event) => setSystemType(event.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                  placeholder="Flight control software, infusion pump, ground station"
                  required
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Applicable Standards / Regulations</span>
                <span className="text-xs text-slate-500">What standards, regulations, or compliance frameworks should this project follow?</span>
                <textarea
                  value={applicableStandards}
                  onChange={(event) => setApplicableStandards(event.target.value)}
                  className="min-h-28 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                  placeholder="DO-178C, ARP4754A, ISO 13485, FDA 21 CFR Part 820"
                  required
                />
              </label>
            </div>
          </div>

          <label className="grid gap-2 text-sm text-slate-200">
            <span className="font-medium">Goal</span>
            <textarea
              value={goals}
              onChange={(event) => setGoals(event.target.value)}
              className="min-h-32 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
              placeholder="What is this project trying to achieve?"
            />
          </label>

          <label className="grid gap-2 text-sm text-slate-200">
            <span className="font-medium">Objective</span>
            <textarea
              value={objectives}
              onChange={(event) => setObjectives(event.target.value)}
              className="min-h-32 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
              placeholder="Key objectives, constraints, or success criteria"
            />
          </label>
        </div>

        {error ? (
          <div className="mt-6 rounded-lg border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        ) : null}

        <div className="mt-6 flex items-center justify-end gap-3">
          <Link
            href="/projects"
            className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-blue-800"
          >
            {isSubmitting ? 'Creating...' : 'Create project'}
          </button>
        </div>
      </form>
    </div>
  );
}
