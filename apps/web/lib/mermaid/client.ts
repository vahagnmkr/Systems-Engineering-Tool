import type { MermaidConfig, ParseResult, RenderResult } from 'mermaid';

const MERMAID_CONFIG: MermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  suppressErrorRendering: true,
  deterministicIds: false,
  theme: 'dark',
  fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
  flowchart: { useMaxWidth: false, htmlLabels: true },
};

let mermaidModulePromise: Promise<typeof import('mermaid')> | null = null;
let mermaidReadyPromise: Promise<(typeof import('mermaid'))['default']> | null = null;

async function loadMermaidModule() {
  mermaidModulePromise ??= import('mermaid');
  return mermaidModulePromise;
}

async function getMermaid() {
  mermaidReadyPromise ??= loadMermaidModule().then((module) => {
    const mermaid = module.default;
    mermaid.initialize(MERMAID_CONFIG);
    return mermaid;
  });

  return mermaidReadyPromise;
}

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export async function renderMermaidDiagram(id: string, source: string): Promise<RenderResult> {
  const mermaid = await getMermaid();
  return mermaid.render(id, source);
}

export type MermaidValidationResult =
  | { ok: true; result: ParseResult }
  | { ok: false; error: string };

export async function validateMermaidDiagram(source: string): Promise<MermaidValidationResult> {
  try {
    const mermaid = await getMermaid();
    const result = await mermaid.parse(source, { suppressErrors: true });

    if (!result) {
      return { ok: false, error: 'Mermaid could not parse this diagram.' };
    }

    return { ok: true, result };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error, 'Mermaid could not parse this diagram.') };
  }
}

export type MermaidDetectTypeResult =
  | { ok: true; diagramType: string }
  | { ok: false; error: string };

export async function detectMermaidDiagramType(source: string): Promise<MermaidDetectTypeResult> {
  try {
    const mermaid = await getMermaid();
    return { ok: true, diagramType: mermaid.detectType(source) };
  } catch (error) {
    return { ok: false, error: getErrorMessage(error, 'Mermaid could not detect a diagram type.') };
  }
}
