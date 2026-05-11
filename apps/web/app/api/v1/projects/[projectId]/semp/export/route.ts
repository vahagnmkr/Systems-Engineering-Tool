import { jsonError, jsonSuccess } from '@/lib/api/response';
import { getProjectScopeForCurrentActor } from '@/lib/server/current-actor';
import {
  buildSempExportPayload,
  getSempExportFileName,
  renderSempExportHtml,
  renderSempExportMarkdown,
  type SempExportFormat,
} from '@/lib/server/semp-export';

type RouteContext = {
  params: Promise<{
    projectId: string;
  }>;
};

type ExportRouteDependencies = {
  getProjectScopeForCurrentActor: typeof getProjectScopeForCurrentActor;
  buildSempExportPayload: typeof buildSempExportPayload;
  getSempExportFileName: typeof getSempExportFileName;
  renderSempExportHtml: typeof renderSempExportHtml;
  renderSempExportMarkdown: typeof renderSempExportMarkdown;
};

function parseFormat(value: string | null): SempExportFormat {
  return value === 'json' || value === 'html' || value === 'markdown' ? value : 'markdown';
}

export function createExportRouteHandlers(deps: ExportRouteDependencies = {
  getProjectScopeForCurrentActor,
  buildSempExportPayload,
  getSempExportFileName,
  renderSempExportHtml,
  renderSempExportMarkdown,
}) {
  return {
    async GET(request: Request, context: RouteContext) {
      const { projectId } = await context.params;
      const scoped = await deps.getProjectScopeForCurrentActor(projectId, request);

      if (!scoped) {
        return jsonError('Project not found', 'NOT_FOUND', 404);
      }

      try {
        const url = new URL(request.url);
        const format = parseFormat(url.searchParams.get('format'));
        const payload = await deps.buildSempExportPayload(projectId);

        if (format === 'json') {
          return jsonSuccess(payload);
        }

        const body = format === 'html' ? deps.renderSempExportHtml(payload) : deps.renderSempExportMarkdown(payload);
        const contentType = format === 'html' ? 'text/html; charset=utf-8' : 'text/markdown; charset=utf-8';
        const filename = deps.getSempExportFileName(payload, format);

        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': contentType,
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Cache-Control': 'no-store',
          },
        });
      } catch (error) {
        console.error('Failed to export SEMP workspace', error);
        return jsonError('Failed to export SEMP workspace', 'INTERNAL_SERVER_ERROR', 500);
      }
    },
  };
}

export const { GET } = createExportRouteHandlers();
