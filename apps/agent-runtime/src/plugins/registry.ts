import type { RuntimePluginDefinition } from './types';

const builtinPlugins: RuntimePluginDefinition[] = [
  {
    id: 'project-diagnostics-local',
    label: 'Project diagnostics',
    description: 'Built-in local diagnostics enrichment for requirements, traceability, and runtime health.',
    capabilities: ['diagnostics.project', 'context.enrichment'],
    enabled: true,
    transport: {
      kind: 'local-stdio',
      command: 'internal:project-diagnostics',
    },
  },
  {
    id: 'mcp-http-adapter-placeholder',
    label: 'MCP/HTTP adapter placeholder',
    description: 'Reserved adapter slot for future remote plugin or MCP-compatible integrations.',
    capabilities: ['transport.mcp', 'transport.http-sse'],
    enabled: false,
    transport: {
      kind: 'remote-http',
      baseUrl: 'http://127.0.0.1:0',
      eventStreamPath: '/events',
    },
  },
];

export function listRuntimePlugins() {
  return builtinPlugins;
}
