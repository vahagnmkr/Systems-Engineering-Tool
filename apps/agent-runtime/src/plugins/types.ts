export type RuntimePluginTransport =
  | {
      kind: 'local-stdio';
      command: string;
      args?: string[];
    }
  | {
      kind: 'remote-http';
      baseUrl: string;
      eventStreamPath?: string;
    };

export type RuntimePluginDefinition = {
  id: string;
  label: string;
  description: string;
  capabilities: string[];
  enabled: boolean;
  transport: RuntimePluginTransport;
};
