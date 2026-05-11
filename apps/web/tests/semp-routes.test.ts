import assert from 'node:assert/strict';
import test from 'node:test';

import { createArtifactsRouteHandlers } from '../app/api/v1/projects/[projectId]/semp/artifacts/route';
import { createExportRouteHandlers } from '../app/api/v1/projects/[projectId]/semp/export/route';
import { createReviewRouteHandlers } from '../app/api/v1/projects/[projectId]/semp/review/route';
import { createSectionsRouteHandlers } from '../app/api/v1/projects/[projectId]/semp/sections/route';
import { createSempRouteHandlers } from '../app/api/v1/projects/[projectId]/semp/route';

const projectId = 'proj-123';
const request = (url = 'https://example.test/api') => new Request(url, { headers: { 'content-type': 'application/json' } });
const context = { params: Promise.resolve({ projectId }) };
const scopedProject = { actor: { userId: 'user-1', workspaceId: 'ws-1' }, project: { id: projectId } } as const;

async function readJson(response: Response) {
  return response.json();
}

async function silenceConsoleError<T>(run: () => Promise<T>) {
  const original = console.error;
  console.error = () => {};
  try {
    return await run();
  } finally {
    console.error = original;
  }
}

test('SEMP route GET returns not found when project scope is unavailable', async () => {
  const handlers = createSempRouteHandlers({
    getProjectScopeForCurrentActor: async () => null,
    loadSempWorkspace: async () => ({ id: 'unused' }) as never,
    updateSempWorkspace: async () => ({ id: 'unused' }) as never,
  });

  const response = await handlers.GET(request(), context);

  assert.equal(response.status, 404);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Project not found', code: 'NOT_FOUND' },
  });
});

test('SEMP route GET returns workspace payload on success', async () => {
  const workspace = { id: 'semp-1', title: 'Mission SEMP' };
  const handlers = createSempRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => workspace as never,
    updateSempWorkspace: async () => ({ id: 'unused' }) as never,
  });

  const response = await handlers.GET(request(), context);

  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { data: workspace, error: null });
});

test('SEMP route POST rejects invalid JSON bodies', async () => {
  const handlers = createSempRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => ({ id: 'unused' }) as never,
    updateSempWorkspace: async () => ({ id: 'unused' }) as never,
  });

  const badRequest = { json: async () => { throw new Error('bad json'); } } as unknown as Request;
  const response = await handlers.POST(badRequest, context);

  assert.equal(response.status, 400);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Invalid JSON body', code: 'INVALID_JSON' },
  });
});

test('SEMP route POST returns validation errors from schema parsing', async () => {
  const handlers = createSempRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => ({ id: 'unused' }) as never,
    updateSempWorkspace: async () => ({ id: 'unused' }) as never,
  });

  const response = await handlers.POST(new Request('https://example.test/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '' }),
  }), context);

  assert.equal(response.status, 400);
  const body = await readJson(response);
  assert.equal(body.data, null);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
  assert.match(body.error.message, /title/i);
});

test('SEMP route POST persists validated payloads and returns 201', async () => {
  let seenProjectId = '';
  let seenPayload: unknown;
  const workspace = { id: 'semp-2', versionLabel: 'Rev B' };
  const handlers = createSempRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => ({ id: 'unused' }) as never,
    updateSempWorkspace: async (nextProjectId, payload) => {
      seenProjectId = nextProjectId;
      seenPayload = payload;
      return workspace as never;
    },
  });

  const response = await handlers.POST(new Request('https://example.test/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Mission SEMP', status: 'IN_REVIEW' }),
  }), context);

  assert.equal(response.status, 201);
  assert.equal(seenProjectId, projectId);
  assert.deepEqual(seenPayload, { title: 'Mission SEMP', status: 'IN_REVIEW' });
  assert.deepEqual(await readJson(response), { data: workspace, error: null });
});

test('SEMP route POST returns internal error when update fails', async () => {
  const handlers = createSempRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => ({ id: 'unused' }) as never,
    updateSempWorkspace: async () => {
      throw new Error('boom');
    },
  });

  const response = await silenceConsoleError(() =>
    handlers.POST(new Request('https://example.test/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Mission SEMP' }),
    }), context),
  );

  assert.equal(response.status, 500);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Failed to update SEMP workspace', code: 'INTERNAL_SERVER_ERROR' },
  });
});

test('SEMP review route runs review and returns workspace', async () => {
  let seenProjectId = '';
  const reviewed = { id: 'semp-review-1', reviewFindings: [] };
  const handlers = createReviewRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    runSempReview: async (nextProjectId) => {
      seenProjectId = nextProjectId;
      return reviewed as never;
    },
  });

  const response = await handlers.POST(request(), context);

  assert.equal(seenProjectId, projectId);
  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { data: reviewed, error: null });
});

test('SEMP review route returns internal error on review failure', async () => {
  const handlers = createReviewRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    runSempReview: async () => {
      throw new Error('review failed');
    },
  });

  const response = await silenceConsoleError(() => handlers.POST(request(), context));

  assert.equal(response.status, 500);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Failed to run SEMP review', code: 'INTERNAL_SERVER_ERROR' },
  });
});

test('SEMP export route returns JSON payload when requested', async () => {
  const payload = { document: { title: 'Mission SEMP' } };
  const handlers = createExportRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    buildSempExportPayload: async () => payload as never,
    getSempExportFileName: () => 'ignored.json',
    renderSempExportHtml: () => 'ignored html',
    renderSempExportMarkdown: () => 'ignored markdown',
  });

  const response = await handlers.GET(request('https://example.test/api?format=json'), context);

  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { data: payload, error: null });
});

test('SEMP export route returns HTML download with stable headers', async () => {
  const payload = { document: { title: 'Mission SEMP' } };
  const handlers = createExportRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    buildSempExportPayload: async () => payload as never,
    getSempExportFileName: () => 'mission-semp.html',
    renderSempExportHtml: () => '<h1>Mission</h1>',
    renderSempExportMarkdown: () => '# Mission',
  });

  const response = await handlers.GET(request('https://example.test/api?format=html'), context);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(response.headers.get('Content-Disposition'), 'attachment; filename="mission-semp.html"');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(await response.text(), '<h1>Mission</h1>');
});

test('SEMP export route defaults to markdown for unsupported formats', async () => {
  const payload = { document: { title: 'Mission SEMP' } };
  const handlers = createExportRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    buildSempExportPayload: async () => payload as never,
    getSempExportFileName: (_payload, format) => `mission-semp.${format === 'markdown' ? 'md' : format}`,
    renderSempExportHtml: () => '<h1>Mission</h1>',
    renderSempExportMarkdown: () => '# Mission',
  });

  const response = await handlers.GET(request('https://example.test/api?format=docx'), context);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(response.headers.get('Content-Disposition'), 'attachment; filename="mission-semp.md"');
  assert.equal(await response.text(), '# Mission');
});

test('SEMP export route returns internal error when export build fails', async () => {
  const handlers = createExportRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    buildSempExportPayload: async () => {
      throw new Error('export failed');
    },
    getSempExportFileName: () => 'unused.md',
    renderSempExportHtml: () => 'unused',
    renderSempExportMarkdown: () => 'unused',
  });

  const response = await silenceConsoleError(() => handlers.GET(request(), context));

  assert.equal(response.status, 500);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Failed to export SEMP workspace', code: 'INTERNAL_SERVER_ERROR' },
  });
});

test('SEMP sections route returns workspace sections', async () => {
  const sections = [{ id: 'sec-1', title: 'Purpose' }];
  const handlers = createSectionsRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => ({ sections }) as never,
  });

  const response = await handlers.GET(request(), context);

  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { data: sections, error: null });
});

test('SEMP sections route returns internal error on load failure', async () => {
  const handlers = createSectionsRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    loadSempWorkspace: async () => {
      throw new Error('load failed');
    },
  });

  const response = await silenceConsoleError(() => handlers.GET(request(), context));

  assert.equal(response.status, 500);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Failed to load SEMP sections', code: 'INTERNAL_SERVER_ERROR' },
  });
});

test('SEMP artifacts route ensures workspace before loading artifacts', async () => {
  const steps: string[] = [];
  const artifacts = [{ id: 'artifact-1', name: 'VCRM Summary' }];
  const handlers = createArtifactsRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    ensureSempWorkspace: async (nextProjectId) => {
      steps.push(`ensure:${nextProjectId}`);
      return 'doc-1';
    },
    loadSempArtifacts: async (nextProjectId) => {
      steps.push(`load:${nextProjectId}`);
      return artifacts as never;
    },
  });

  const response = await handlers.GET(request(), context);

  assert.deepEqual(steps, [`ensure:${projectId}`, `load:${projectId}`]);
  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { data: artifacts, error: null });
});

test('SEMP artifacts route returns internal error on artifact failure', async () => {
  const handlers = createArtifactsRouteHandlers({
    getProjectScopeForCurrentActor: async () => scopedProject as never,
    ensureSempWorkspace: async () => 'doc-1',
    loadSempArtifacts: async () => {
      throw new Error('artifact load failed');
    },
  });

  const response = await silenceConsoleError(() => handlers.GET(request(), context));

  assert.equal(response.status, 500);
  assert.deepEqual(await readJson(response), {
    data: null,
    error: { message: 'Failed to load SEMP artifacts', code: 'INTERNAL_SERVER_ERROR' },
  });
});
