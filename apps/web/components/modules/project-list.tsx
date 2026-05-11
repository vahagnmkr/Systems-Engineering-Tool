'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useEffect, useMemo, useState } from 'react';
import { appPath, getJson } from '@/lib/api/client';
import type { ApiError, PaginatedApiSuccess } from '@se-platform/shared-types';
import { updateProjectSchema, type ProjectRecord } from '@/lib/api/projects';

export function ProjectList() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    goals: '',
    objectives: '',
    industryDomain: '',
    systemType: '',
    applicableStandards: '',
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadProjects() {
      try {
        const response = await getJson<PaginatedApiSuccess<ProjectRecord> | ApiError>('/api/v1/projects?limit=100');

        if ('error' in response && response.error) {
          throw new Error(response.error.message);
        }

        if (!cancelled) {
          setProjects(response.data);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Failed to load projects');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadProjects();

    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(() => {
    return {
      total: projects.length,
      active: projects.filter((project) => project.status === 'ACTIVE').length,
      archived: projects.filter((project) => project.status === 'ARCHIVED').length,
    };
  }, [projects]);

  async function handleDeleteProject(project: ProjectRecord) {
    const confirmed = window.confirm(
      `Delete project "${project.name}"? This will also delete every requirement, analysis, architecture item, verification item, risk, document, event, and other project-scoped record attached to it.`,
    );

    if (!confirmed) {
      return;
    }

    setDeletingId(project.id);
    setError(null);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${project.id}`), {
        method: 'DELETE',
      });
      const payload = (await response.json()) as ApiError | { error: null };

      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to delete project');
      }

      setProjects((current) => current.filter((entry) => entry.id !== project.id));
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to delete project');
    } finally {
      setDeletingId(null);
    }
  }

  function openEditProject(project: ProjectRecord) {
    setEditingProject(project);
    setEditError(null);
    setEditForm({
      name: project.name,
      goals: project.goals ?? '',
      objectives: project.objectives ?? '',
      industryDomain: project.industryDomain ?? '',
      systemType: project.systemType ?? '',
      applicableStandards: project.applicableStandards ?? '',
    });
  }

  async function handleSaveProjectSetup() {
    if (!editingProject) return;

    setEditError(null);
    const parsed = updateProjectSchema.safeParse({
      name: editForm.name,
      goals: editForm.goals || undefined,
      objectives: editForm.objectives || undefined,
      industryDomain: editForm.industryDomain,
      systemType: editForm.systemType,
      applicableStandards: editForm.applicableStandards,
    });

    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Invalid project setup');
      return;
    }

    setSavingEdit(true);

    try {
      const response = await fetch(appPath(`/api/v1/projects/${editingProject.id}`), {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(parsed.data),
      });

      const payload = (await response.json()) as ApiError | { data?: ProjectRecord; error?: { message?: string } | null };
      if (!response.ok || ('error' in payload && payload.error)) {
        throw new Error(payload.error?.message ?? 'Failed to update project setup');
      }

      const updatedProject = (payload as { data: ProjectRecord }).data;
      setProjects((current) => current.map((project) => (project.id === updatedProject.id ? updatedProject : project)));
      setEditingProject(null);
    } catch (saveError) {
      setEditError(saveError instanceof Error ? saveError.message : 'Failed to update project setup');
    } finally {
      setSavingEdit(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="surface-panel overflow-hidden">
        <div className="grid gap-8 px-6 py-7 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)] lg:px-8">
          <div>
            <p className="surface-label">Projects</p>
            <h1 className="surface-title mt-3">Project workspaces</h1>
            <p className="surface-subtitle mt-4 max-w-2xl">
              Track active systems work, move straight into requirements review, and keep architecture, verification, and
              risk attached to the same operating context.
            </p>

            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href={'/projects/new' as Route}
                className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200"
              >
                New project
              </Link>
              <span className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-slate-300">
                Keep modules project-scoped, not floating around
              </span>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
            <div className="surface-panel-soft px-4 py-4">
              <p className="surface-label">Total</p>
              <p className="mt-3 text-3xl font-semibold text-white">{loading ? '—' : stats.total}</p>
            </div>
            <div className="surface-panel-soft px-4 py-4">
              <p className="surface-label">Active</p>
              <p className="mt-3 text-3xl font-semibold text-cyan-200">{loading ? '—' : stats.active}</p>
            </div>
            <div className="surface-panel-soft px-4 py-4">
              <p className="surface-label">Archived</p>
              <p className="mt-3 text-3xl font-semibold text-slate-300">{loading ? '—' : stats.archived}</p>
            </div>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="surface-panel px-6 py-6 text-sm text-slate-300">Loading projects…</div>
      ) : null}

      {!loading && error ? <div className="rounded-[1.25rem] border border-rose-400/25 bg-rose-500/10 p-5 text-sm text-rose-100">{error}</div> : null}

      {!loading && !error && projects.length === 0 ? (
        <section className="surface-panel px-6 py-12 text-center">
          <p className="surface-label">Empty</p>
          <h2 className="mt-3 text-2xl font-semibold text-white">No projects yet</h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-300">
            Start one clean workspace, then let requirements, architecture, verification, and risk build on top of it.
          </p>
          <Link
            href={'/projects/new' as Route}
            className="mt-6 inline-flex rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200"
          >
            Create project
          </Link>
        </section>
      ) : null}

      {!loading && !error && projects.length > 0 ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {projects.map((project) => (
            <article key={project.id} className="surface-panel overflow-hidden">
              <div className="flex h-full flex-col gap-5 px-6 py-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="text-2xl font-semibold text-white">{project.name}</h2>
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-300">
                        {project.status}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">Created {new Date(project.createdAt).toLocaleString()}</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="surface-panel-soft px-4 py-4">
                    <p className="surface-label">Project setup</p>
                    <dl className="mt-3 space-y-3 text-sm leading-6">
                      <div>
                        <dt className="text-slate-500">Industry / Domain</dt>
                        <dd className="text-slate-200">{project.industryDomain ?? 'Not captured.'}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">System Type</dt>
                        <dd className="text-slate-200">{project.systemType ?? 'Not captured.'}</dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Applicable Standards / Regulations</dt>
                        <dd className="whitespace-pre-wrap text-slate-300">{project.applicableStandards ?? 'Not captured.'}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="surface-panel-soft px-4 py-4">
                    <p className="surface-label">Goal</p>
                    <p className="mt-3 text-sm leading-7 text-slate-200">{project.goals ?? 'No goals captured yet.'}</p>
                  </div>

                  <div className="surface-panel-soft px-4 py-4">
                    <p className="surface-label">Objective</p>
                    <p className="mt-3 text-sm leading-7 text-slate-300">{project.objectives ?? 'No objectives captured yet.'}</p>
                  </div>
                </div>

                <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                  <p className="text-xs text-slate-500">Open the project to work through the module stack.</p>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openEditProject(project)}
                      className="rounded-2xl border border-white/10 bg-white/8 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/14"
                    >
                      Edit setup
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProject(project)}
                      disabled={deletingId === project.id}
                      className="rounded-2xl border border-rose-300/50 bg-rose-500/10 px-4 py-2.5 text-sm font-medium text-rose-100 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {deletingId === project.id ? 'Deleting…' : 'Delete'}
                    </button>
                    <Link
                      href={`/${project.id}/requirements` as Route}
                      className="rounded-2xl border border-white/10 bg-white/8 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/14"
                    >
                      Open project
                    </Link>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {editingProject ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 px-4 py-8">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-[1.5rem] border border-slate-800 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="surface-label">Project setup</p>
                <h2 className="mt-3 text-2xl font-semibold text-white">Edit project profile</h2>
                <p className="mt-2 text-sm text-slate-400">
                  This saved profile is used automatically by the requirement analyzer on every requirement in the project.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-white/10"
              >
                Close
              </button>
            </div>

            <div className="mt-6 grid gap-5">
              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Project Name</span>
                <input
                  value={editForm.name}
                  onChange={(event) => setEditForm((current) => ({ ...current, name: event.target.value }))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Industry / Domain</span>
                <span className="text-xs text-slate-500">What industry or domain does this project belong to?</span>
                <input
                  value={editForm.industryDomain}
                  onChange={(event) => setEditForm((current) => ({ ...current, industryDomain: event.target.value }))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">System Type</span>
                <span className="text-xs text-slate-500">What system, product, or solution is this project for?</span>
                <input
                  value={editForm.systemType}
                  onChange={(event) => setEditForm((current) => ({ ...current, systemType: event.target.value }))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Applicable Standards / Regulations</span>
                <span className="text-xs text-slate-500">What standards, regulations, or compliance frameworks should this project follow?</span>
                <textarea
                  value={editForm.applicableStandards}
                  onChange={(event) => setEditForm((current) => ({ ...current, applicableStandards: event.target.value }))}
                  className="min-h-28 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Goal</span>
                <textarea
                  value={editForm.goals}
                  onChange={(event) => setEditForm((current) => ({ ...current, goals: event.target.value }))}
                  className="min-h-28 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                />
              </label>

              <label className="grid gap-2 text-sm text-slate-200">
                <span className="font-medium">Objective</span>
                <textarea
                  value={editForm.objectives}
                  onChange={(event) => setEditForm((current) => ({ ...current, objectives: event.target.value }))}
                  className="min-h-28 rounded-lg border border-slate-700 bg-slate-950 px-4 py-3 text-white outline-none transition focus:border-blue-500"
                />
              </label>
            </div>

            {editError ? <div className="mt-5 rounded-[1rem] border border-rose-400/25 bg-rose-500/10 p-4 text-sm text-rose-100">{editError}</div> : null}

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveProjectSetup()}
                disabled={savingEdit}
                className="rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {savingEdit ? 'Saving…' : 'Save project setup'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
