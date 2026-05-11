import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { prisma } from '@se-platform/database';
import type {
  KnowledgeDocumentRecord,
  KnowledgeDraftCitationRecord,
  KnowledgeDraftRecord,
  KnowledgeSourceSetRecord,
  KnowledgeWorkspaceRecord,
} from '@/lib/api/modules';
import { toIsoString } from '@/lib/api/serializers';
import { buildRequirementDisplayId, assignNextRequirementSequence, getOrCreateDefaultRequirementCategory } from '@/lib/server/requirement-categories';
import { createProjectEvent, createRequirementRevision } from '@/lib/server/request-context';
import { fetchRuntimeJsonResponse, getRuntimeBaseUrl } from '@/lib/server/runtime-client';
import { requestRequirementReanalysisViaRuntime } from '@/lib/server/requirement-analysis-runtime';
import { refreshRequirementSetAnalysis } from '@/lib/server/requirement-set-analysis-client';

type SourceSetInput = {
  sourceSetId?: string;
  name: string;
  draftGoal?: string;
  focusArea?: string;
  documentIds: string[];
};

type DraftRequestInput = {
  sourceSetId: string;
  brief: string;
  focusArea?: string;
  candidateCount?: number;
};

type DraftCandidate = {
  title: string;
  text: string;
  rationale: string;
  citations: KnowledgeDraftCitationRecord[];
};

type AcceptDraftInput = {
  text?: string;
  categoryId?: string;
  actorUserId: string;
  workspaceId?: string | null;
};

const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.yaml', '.yml', '.xml', '.html']);
const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF_MIME_TYPE = 'application/pdf';
const EXTRACTION_SCRIPT_PATH = path.join(process.cwd(), 'lib/server/knowledge-extract.py');
const PYTHON_VENDOR_PATH = path.join(process.cwd(), '..', '..', '.vendor');
const KEYWORD_GROUPS: Array<{ title: string; tokens: string[] }> = [
  { title: 'Interfaces and exchanges', tokens: ['interface', 'external', 'exchange', 'input', 'output', 'message', 'protocol', 'api'] },
  { title: 'Operational behavior', tokens: ['operate', 'operation', 'mission', 'workflow', 'mode', 'user', 'operator', 'sequence'] },
  { title: 'Constraints and limits', tokens: ['constraint', 'limit', 'latency', 'timing', 'schedule', 'safety', 'security', 'availability'] },
  { title: 'Verification readiness', tokens: ['verify', 'validation', 'test', 'inspection', 'demonstration', 'analysis'] },
];

function basenameExtension(filename: string) {
  const index = filename.lastIndexOf('.');
  return index >= 0 ? filename.slice(index).toLowerCase() : '';
}

function normalizeWhitespace(value: string) {
  return value.replace(/\r/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]+/g, ' ').trim();
}

function splitTextIntoChunks(text: string, targetSize = 1200) {
  const normalized = normalizeWhitespace(text);
  if (!normalized) {
    return [] as string[];
  }

  const paragraphs = normalized.split(/\n\n+/).map((entry) => entry.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const paragraph of paragraphs) {
    if (!current) {
      current = paragraph;
      continue;
    }

    if (`${current}\n\n${paragraph}`.length <= targetSize) {
      current = `${current}\n\n${paragraph}`;
      continue;
    }

    chunks.push(current);
    current = paragraph;
  }

  if (current) {
    chunks.push(current);
  }

  return chunks.flatMap((chunk) => {
    if (chunk.length <= targetSize * 1.4) {
      return [chunk];
    }

    const sentences = chunk.split(/(?<=[.!?])\s+/).map((entry) => entry.trim()).filter(Boolean);
    const sentenceChunks: string[] = [];
    let sentenceBuffer = '';
    for (const sentence of sentences) {
      const next = sentenceBuffer ? `${sentenceBuffer} ${sentence}` : sentence;
      if (next.length > targetSize && sentenceBuffer) {
        sentenceChunks.push(sentenceBuffer);
        sentenceBuffer = sentence;
      } else {
        sentenceBuffer = next;
      }
    }
    if (sentenceBuffer) {
      sentenceChunks.push(sentenceBuffer);
    }
    return sentenceChunks;
  });
}

function serializeDocument(document: {
  id: string;
  projectId: string;
  filename: string;
  moduleScope: 'PROJECT' | 'REQUIREMENTS' | 'ARCHITECTURE' | 'VERIFICATION' | 'RISK';
  indexed: boolean;
  createdAt: Date;
  _count?: { chunks: number };
}): KnowledgeDocumentRecord {
  return {
    id: document.id,
    projectId: document.projectId,
    filename: document.filename,
    moduleScope: document.moduleScope,
    indexed: document.indexed,
    chunkCount: document._count?.chunks ?? 0,
    extractionSummary: summarizeExtraction(document.filename, document.indexed, document._count?.chunks ?? 0),
    createdAt: toIsoString(document.createdAt),
  };
}

function serializeSourceSet(sourceSet: {
  id: string;
  projectId: string;
  name: string;
  draftGoal: string | null;
  focusArea: string | null;
  createdAt: Date;
  updatedAt: Date;
  documents?: Array<{ documentId: string }>;
}): KnowledgeSourceSetRecord {
  const documentIds = sourceSet.documents?.map((entry) => entry.documentId) ?? [];
  return {
    id: sourceSet.id,
    projectId: sourceSet.projectId,
    name: sourceSet.name,
    draftGoal: sourceSet.draftGoal ?? '',
    focusArea: sourceSet.focusArea ?? '',
    documentIds,
    documentCount: documentIds.length,
    createdAt: toIsoString(sourceSet.createdAt),
    updatedAt: toIsoString(sourceSet.updatedAt),
  };
}

function summarizeExtraction(filename: string, indexed: boolean, chunkCount: number) {
  const extension = basenameExtension(filename);
  if (indexed) {
    return chunkCount === 1 ? '1 indexed text chunk ready for drafting context.' : `${chunkCount} indexed text chunks ready for drafting context.`;
  }

  if (extension === '.pdf') {
    return 'Stored in the project, but no extractable PDF text was found yet (common with scanned or image-only PDFs).';
  }

  if (extension === '.docx') {
    return 'Stored in the project, but no usable DOCX body text was extracted.';
  }

  return 'Stored in the project, but no text chunks were extracted yet.';
}

function parseDraftCitations(value: unknown): KnowledgeDraftCitationRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }

      const record = entry as Record<string, unknown>;
      if (
        typeof record.documentId !== 'string' ||
        typeof record.filename !== 'string' ||
        typeof record.chunkId !== 'string' ||
        typeof record.chunkIndex !== 'number' ||
        typeof record.excerpt !== 'string'
      ) {
        return null;
      }

      return {
        documentId: record.documentId,
        filename: record.filename,
        chunkId: record.chunkId,
        chunkIndex: record.chunkIndex,
        excerpt: record.excerpt,
      } satisfies KnowledgeDraftCitationRecord;
    })
    .filter((entry): entry is KnowledgeDraftCitationRecord => Boolean(entry));
}

function serializeDraft(draft: {
  id: string;
  projectId: string;
  sourceSetId: string;
  title: string;
  text: string;
  rationale: string;
  provenanceJson: unknown;
  ordinal: number;
  acceptedRequirementId: string | null;
  createdAt: Date;
  updatedAt: Date;
}): KnowledgeDraftRecord {
  return {
    id: draft.id,
    projectId: draft.projectId,
    sourceSetId: draft.sourceSetId,
    title: draft.title,
    text: draft.text,
    rationale: draft.rationale,
    citations: parseDraftCitations(draft.provenanceJson),
    ordinal: draft.ordinal,
    acceptedRequirementId: draft.acceptedRequirementId,
    createdAt: toIsoString(draft.createdAt),
    updatedAt: toIsoString(draft.updatedAt),
  };
}

async function ensureProjectDocuments(projectId: string, documentIds: string[]) {
  if (documentIds.length === 0) {
    return [] as Array<{ id: string }>;
  }

  const documents = await prisma.document.findMany({
    where: {
      projectId,
      id: { in: documentIds },
    },
    select: { id: true },
  });

  if (documents.length !== documentIds.length) {
    throw new Error('One or more selected documents no longer exist in this project');
  }

  return documents;
}

async function extractTextWithPython(format: 'pdf' | 'docx', buffer: Buffer) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn('python3', [EXTRACTION_SCRIPT_PATH, format], {
      env: {
        ...process.env,
        PYTHONPATH: process.env.PYTHONPATH ? `${PYTHON_VENDOR_PATH}:${process.env.PYTHONPATH}` : PYTHON_VENDOR_PATH,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];

    child.stdout.on('data', (chunk) => stdout.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    child.stderr.on('data', (chunk) => stderr.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve(Buffer.concat(stdout).toString('utf8'));
        return;
      }

      reject(new Error(Buffer.concat(stderr).toString('utf8').trim() || `Failed to extract ${format.toUpperCase()} text`));
    });

    child.stdin.end(buffer);
  });
}

async function extractTextFromBuffer(filename: string, mimeType: string, buffer: Buffer) {
  const extension = basenameExtension(filename);
  const isTextLike = mimeType.startsWith('text/') || mimeType.includes('json') || mimeType.includes('xml') || TEXT_EXTENSIONS.has(extension);
  if (isTextLike) {
    return normalizeWhitespace(buffer.toString('utf8'));
  }

  if (mimeType === DOCX_MIME_TYPE || extension === '.docx') {
    return normalizeWhitespace(await extractTextWithPython('docx', buffer).catch(() => ''));
  }

  if (mimeType === PDF_MIME_TYPE || extension === '.pdf') {
    return normalizeWhitespace(await extractTextWithPython('pdf', buffer).catch(() => ''));
  }

  return '';
}

function buildPseudoStorageKey(projectId: string, documentId: string, filename: string) {
  return `projects/${projectId}/knowledge/${documentId}/${filename}`;
}

function scoreSentence(sentence: string) {
  const normalized = sentence.toLowerCase();
  let score = 0;
  if (normalized.includes(' shall ')) score += 8;
  if (normalized.includes(' must ')) score += 7;
  if (normalized.includes(' should ')) score += 4;
  if (normalized.includes(' interface')) score += 4;
  if (normalized.includes(' constraint')) score += 4;
  if (normalized.includes(' requirement')) score += 3;
  if (normalized.includes(' verify') || normalized.includes(' test')) score += 2;
  score += Math.min(sentence.length / 120, 3);
  return score;
}

function titleFromText(text: string, fallbackIndex: number) {
  const normalized = text.toLowerCase();
  const match = KEYWORD_GROUPS.find((group) => group.tokens.some((token) => normalized.includes(token)));
  return match?.title ?? `Draft candidate ${fallbackIndex + 1}`;
}

function ensureRequirementTone(text: string, brief: string, focusArea: string, sourceNames: string[]) {
  const normalized = text.trim();
  if (/\bshall\b/i.test(normalized)) {
    return normalized;
  }

  const focus = focusArea.trim() || brief.trim() || 'the documented project context';
  const sourceLabel = sourceNames.length > 0 ? sourceNames.slice(0, 3).join(', ') : 'the selected project documents';
  return `The system shall ${normalized.replace(/^[Tt]he system shall\s+/, '').replace(/^[Tt]he system\s+/, '').replace(/[.]?$/, '')} as documented in ${sourceLabel} and focused on ${focus}.`;
}

type SourceChunk = {
  documentId: string;
  filename: string;
  chunkId: string;
  chunkIndex: number;
  content: string;
};

type SourceSentence = {
  sentence: string;
  score: number;
  source: SourceChunk;
};

function normalizeForMatch(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function buildCitation(source: SourceChunk, excerpt: string): KnowledgeDraftCitationRecord {
  return {
    documentId: source.documentId,
    filename: source.filename,
    chunkId: source.chunkId,
    chunkIndex: source.chunkIndex,
    excerpt: excerpt.slice(0, 320).trim(),
  };
}

function uniqueCitations(citations: KnowledgeDraftCitationRecord[]) {
  const seen = new Set<string>();
  return citations.filter((citation) => {
    const key = `${citation.chunkId}:${citation.excerpt}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function tokenOverlapScore(left: string, right: string) {
  const leftTokens = new Set(normalizeForMatch(left).split(' ').filter((token) => token.length >= 3));
  const rightTokens = new Set(normalizeForMatch(right).split(' ').filter((token) => token.length >= 3));
  if (leftTokens.size === 0 || rightTokens.size === 0) {
    return 0;
  }

  let shared = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      shared += 1;
    }
  }

  return shared / Math.max(Math.min(leftTokens.size, rightTokens.size), 1);
}

function buildDraftCitationsFromText(text: string, sourceChunks: SourceChunk[], limit = 3) {
  return uniqueCitations(
    sourceChunks
      .map((chunk) => ({
        chunk,
        score: tokenOverlapScore(text, chunk.content),
      }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, limit)
      .map((entry) => buildCitation(entry.chunk, entry.chunk.content)),
  );
}

function buildDeterministicDrafts(input: {
  brief: string;
  focusArea: string;
  sourceNames: string[];
  sourceChunks: SourceChunk[];
  candidateCount: number;
}): DraftCandidate[] {
  const candidateCount = Math.max(1, Math.min(input.candidateCount, 8));
  const sentences = input.sourceChunks
    .flatMap((source) =>
      source.content
        .split(/(?<=[.!?])\s+/)
        .map((sentence) => sentence.trim())
        .filter((sentence) => sentence.length >= 30)
        .map((sentence) => ({
          sentence,
          score: scoreSentence(` ${sentence.toLowerCase()} `),
          source,
        } satisfies SourceSentence)),
    )
    .sort((left, right) => right.score - left.score);

  const seen = new Set<string>();
  const drafts: DraftCandidate[] = [];

  for (const entry of sentences) {
    if (drafts.length >= candidateCount) {
      break;
    }

    const normalized = entry.sentence.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);

    const text = ensureRequirementTone(entry.sentence, input.brief, input.focusArea, input.sourceNames);
    drafts.push({
      title: titleFromText(text, drafts.length),
      text,
      rationale: `Derived from selected document language and constraints instead of a blank template.`,
      citations: [buildCitation(entry.source, entry.sentence)],
    });
  }

  while (drafts.length < candidateCount) {
    const index = drafts.length + 1;
    const focus = input.focusArea.trim() || input.brief.trim() || 'the selected project context';
    const sourceLabel = input.sourceNames.length > 0 ? input.sourceNames.slice(0, 3).join(', ') : 'the selected project documents';
    drafts.push({
      title: titleFromText(focus, drafts.length),
      text: `The system shall satisfy ${focus.replace(/[.]?$/, '')} while remaining consistent with terminology, assumptions, and constraints found in ${sourceLabel}.`,
      rationale: 'Fallback draft created from the brief plus the selected source set when direct requirement-like language was sparse.',
      citations: buildDraftCitationsFromText(focus, input.sourceChunks, 2),
    });
    if (index > candidateCount) {
      break;
    }
  }

  return drafts.slice(0, candidateCount);
}

function tryParseDraftResponse(content: string): DraftCandidate[] | null {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? content;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start < 0 || end <= start) {
    return null;
  }

  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as Array<Record<string, unknown>>;
    const drafts = parsed
      .map((entry) => ({
        title: typeof entry.title === 'string' ? entry.title.trim() : '',
        text: typeof entry.text === 'string' ? entry.text.trim() : '',
        rationale: typeof entry.rationale === 'string' ? entry.rationale.trim() : '',
        citations: [] as KnowledgeDraftCitationRecord[],
      }))
      .filter((entry) => entry.title && entry.text && entry.rationale);

    return drafts.length > 0 ? drafts : null;
  } catch {
    return null;
  }
}

async function generateRuntimeDrafts(input: {
  projectId: string;
  actorUserId: string;
  brief: string;
  focusArea: string;
  sourceNames: string[];
  sourceChunks: SourceChunk[];
  candidateCount: number;
}) {
  if (!getRuntimeBaseUrl()) {
    return null;
  }

  const excerptText = input.sourceChunks
    .slice(0, 8)
    .map((excerpt, index) => `Source ${index + 1}: ${excerpt.filename} [chunk ${excerpt.chunkIndex + 1}]\n${excerpt.content.slice(0, 1800)}`)
    .join('\n\n');

  if (!excerptText.trim()) {
    return null;
  }

  const prompt = [
    'You are drafting candidate system requirements from selected project documents.',
    'This is document-guided drafting mode, not compliance auditing mode.',
    `Return a JSON array with exactly ${input.candidateCount} objects. Each object must contain title, text, and rationale.`,
    'Each requirement text should be a single requirement statement using plain engineering language.',
    `Drafting brief: ${input.brief}`,
    `Focus area: ${input.focusArea || 'Use the most important operational and interface themes from the excerpts.'}`,
    `Selected sources: ${input.sourceNames.join(', ') || 'selected project documents'}`,
    'Ground the drafts in the excerpts below. Avoid inventing detailed numeric limits unless the excerpts imply them.',
    excerptText,
  ].join('\n\n');

  const runtimeResponse = await fetchRuntimeJsonResponse<{
    role: 'assistant';
    content: string;
    model: string;
    provider: string;
  }>('/assistant/respond', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      userId: input.actorUserId,
      projectId: input.projectId,
      message: prompt,
    }),
  }).catch(() => null);

  const content = runtimeResponse?.body && 'data' in runtimeResponse.body ? runtimeResponse.body.data?.content : null;
  if (!content) {
    return null;
  }

  const drafts = tryParseDraftResponse(content);
  if (!drafts) {
    return null;
  }

  return drafts.map((draft) => ({
    ...draft,
    citations: buildDraftCitationsFromText(draft.text, input.sourceChunks),
  }));
}

async function loadSourceDocuments(projectId: string, sourceSetId: string) {
  return prisma.document.findMany({
    where: {
      projectId,
      sourceSets: {
        some: {
          sourceSetId,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
    include: {
      chunks: {
        orderBy: { chunkIndex: 'asc' },
      },
      _count: {
        select: { chunks: true },
      },
    },
  });
}

export async function loadKnowledgeWorkspace(projectId: string, selectedSourceSetId?: string | null): Promise<KnowledgeWorkspaceRecord> {
  const [documents, sourceSets, drafts] = await Promise.all([
    prisma.document.findMany({
      where: { projectId },
      orderBy: [{ createdAt: 'desc' }],
      include: { _count: { select: { chunks: true } } },
    }),
    prisma.requirementBuilderSourceSet.findMany({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }],
      include: {
        documents: {
          select: { documentId: true },
        },
      },
    }),
    prisma.requirementBuilderDraft.findMany({
      where: { projectId },
      orderBy: [{ sourceSet: { updatedAt: 'desc' } }, { ordinal: 'asc' }, { createdAt: 'asc' }],
    }),
  ]);

  const serializedDocuments = documents.map(serializeDocument);
  const serializedSourceSets = sourceSets.map(serializeSourceSet);
  const serializedDrafts = drafts.map(serializeDraft);
  const activeSourceSet =
    (selectedSourceSetId ? serializedSourceSets.find((sourceSet) => sourceSet.id === selectedSourceSetId) : null) ??
    serializedSourceSets[0] ??
    null;
  const activeDrafts = activeSourceSet
    ? serializedDrafts.filter((draft) => draft.sourceSetId === activeSourceSet.id)
    : [];

  return {
    projectId,
    documents: serializedDocuments,
    sourceSets: serializedSourceSets,
    activeSourceSet,
    drafts: activeDrafts.filter((draft) => draft.acceptedRequirementId === null),
    acceptedDrafts: activeDrafts.filter((draft) => draft.acceptedRequirementId !== null),
    documentSummary: {
      total: serializedDocuments.length,
      indexed: serializedDocuments.filter((document) => document.indexed).length,
    },
  };
}

export async function upsertKnowledgeSourceSet(projectId: string, input: SourceSetInput) {
  await ensureProjectDocuments(projectId, input.documentIds);

  const sourceSet = input.sourceSetId
    ? await prisma.requirementBuilderSourceSet.findFirst({
        where: { id: input.sourceSetId, projectId },
        select: { id: true },
      })
    : null;

  const saved = sourceSet
    ? await prisma.requirementBuilderSourceSet.update({
        where: { id: sourceSet.id },
        data: {
          name: input.name,
          draftGoal: input.draftGoal?.trim() || null,
          focusArea: input.focusArea?.trim() || null,
          documents: {
            deleteMany: {},
            create: input.documentIds.map((documentId) => ({ documentId })),
          },
        },
        include: {
          documents: { select: { documentId: true } },
        },
      })
    : await prisma.requirementBuilderSourceSet.create({
        data: {
          projectId,
          name: input.name,
          draftGoal: input.draftGoal?.trim() || null,
          focusArea: input.focusArea?.trim() || null,
          documents: {
            create: input.documentIds.map((documentId) => ({ documentId })),
          },
        },
        include: {
          documents: { select: { documentId: true } },
        },
      });

  return serializeSourceSet(saved);
}

export async function createKnowledgeDocumentFromUpload(projectId: string, file: File) {
  const documentId = randomUUID();
  const buffer = Buffer.from(await file.arrayBuffer());
  const extractedText = await extractTextFromBuffer(file.name, file.type, buffer);
  const chunks = splitTextIntoChunks(extractedText);

  const created = await prisma.document.create({
    data: {
      id: documentId,
      projectId,
      moduleScope: 'PROJECT',
      filename: file.name,
      s3Key: buildPseudoStorageKey(projectId, documentId, file.name),
      indexed: chunks.length > 0,
      chunks: chunks.length > 0
        ? {
            create: chunks.map((content, chunkIndex) => ({
              content,
              projectId,
              chunkIndex,
            })),
          }
        : undefined,
    },
    include: {
      _count: { select: { chunks: true } },
    },
  });

  return serializeDocument(created);
}

export async function updateKnowledgeDraft(projectId: string, draftId: string, text: string) {
  const updated = await prisma.requirementBuilderDraft.updateMany({
    where: {
      id: draftId,
      projectId,
    },
    data: {
      text,
    },
  });

  if (updated.count === 0) {
    throw new Error('Draft not found');
  }

  const draft = await prisma.requirementBuilderDraft.findUniqueOrThrow({ where: { id: draftId } });
  return serializeDraft(draft);
}

export async function generateKnowledgeDrafts(projectId: string, input: DraftRequestInput, actorUserId: string) {
  const sourceSet = await prisma.requirementBuilderSourceSet.findFirst({
    where: {
      id: input.sourceSetId,
      projectId,
    },
    include: {
      documents: {
        select: { documentId: true },
      },
    },
  });

  if (!sourceSet) {
    throw new Error('Source set not found');
  }

  const documents = await loadSourceDocuments(projectId, sourceSet.id);
  const sourceChunks = documents
    .flatMap((document) =>
      document.chunks.map((chunk) => ({
        documentId: document.id,
        filename: document.filename,
        chunkId: chunk.id,
        chunkIndex: chunk.chunkIndex,
        content: chunk.content,
      } satisfies SourceChunk)),
    )
    .filter((chunk) => chunk.content.trim().length > 0);

  const sourceNames = documents.map((document) => document.filename);
  const candidateCount = Math.max(1, Math.min(input.candidateCount ?? 4, 8));
  const runtimeDrafts = await generateRuntimeDrafts({
    projectId,
    actorUserId,
    brief: input.brief,
    focusArea: input.focusArea ?? '',
    sourceNames,
    sourceChunks,
    candidateCount,
  });

  const drafts = (runtimeDrafts && runtimeDrafts.length > 0 ? runtimeDrafts : buildDeterministicDrafts({
    brief: input.brief,
    focusArea: input.focusArea ?? '',
    sourceNames,
    sourceChunks,
    candidateCount,
  }))
    .slice(0, candidateCount)
    .map((draft, index) => ({
      ...draft,
      ordinal: index,
    }));

  await prisma.$transaction([
    prisma.requirementBuilderSourceSet.update({
      where: { id: sourceSet.id },
      data: {
        draftGoal: input.brief,
        focusArea: input.focusArea?.trim() || null,
      },
    }),
    prisma.requirementBuilderDraft.deleteMany({
      where: {
        projectId,
        sourceSetId: sourceSet.id,
        acceptedRequirementId: null,
      },
    }),
    prisma.requirementBuilderDraft.createMany({
      data: drafts.map((draft) => ({
        id: randomUUID(),
        projectId,
        sourceSetId: sourceSet.id,
        title: draft.title,
        text: draft.text,
        rationale: draft.rationale,
        provenanceJson: draft.citations,
        ordinal: draft.ordinal,
      })),
    }),
  ]);

  const persistedDrafts = await prisma.requirementBuilderDraft.findMany({
    where: {
      projectId,
      sourceSetId: sourceSet.id,
      acceptedRequirementId: null,
    },
    orderBy: [{ ordinal: 'asc' }, { createdAt: 'asc' }],
  });

  return persistedDrafts.map(serializeDraft);
}

export async function acceptKnowledgeDraft(projectId: string, draftId: string, input: AcceptDraftInput) {
  const draft = await prisma.requirementBuilderDraft.findFirst({
    where: { id: draftId, projectId },
    include: {
      sourceSet: true,
    },
  });

  if (!draft) {
    throw new Error('Draft not found');
  }

  if (draft.acceptedRequirementId) {
    const existingRequirement = await prisma.requirement.findUnique({ where: { id: draft.acceptedRequirementId } });
    return {
      draft: serializeDraft(draft),
      requirement: existingRequirement
        ? {
            id: existingRequirement.id,
            text: existingRequirement.text,
            status: existingRequirement.status,
          }
        : null,
      analysisJobId: null,
    };
  }

  const category = input.categoryId
    ? await prisma.requirementCategory.findFirst({ where: { id: input.categoryId, projectId } })
    : await getOrCreateDefaultRequirementCategory(projectId);

  if (!category) {
    throw new Error('Requirement category not found');
  }

  const sequenceNumber = await assignNextRequirementSequence(projectId, category.id);
  const requirementText = input.text?.trim() || draft.text;

  const requirement = await prisma.requirement.create({
    data: {
      projectId,
      categoryId: category.id,
      sequenceNumber,
      text: requirementText,
      ownerId: input.actorUserId,
      lifecycleState: 'DRAFT',
    },
  });

  await createRequirementRevision({
    requirementId: requirement.id,
    projectId,
    revisionNumber: 1,
    text: requirement.text,
    status: requirement.status,
    lifecycleState: 'DRAFT',
    score: requirement.score,
    suggestedRewrite: requirement.suggestedRewrite,
    changeReason: `Accepted from Requirement Builder source set \"${draft.sourceSet.name}\"`,
    snapshotJson: {
      text: requirement.text,
      sourceDraftId: draft.id,
      sourceSetId: draft.sourceSetId,
    },
    createdByUserId: input.actorUserId,
  });

  await prisma.requirementBuilderDraft.update({
    where: { id: draft.id },
    data: {
      text: requirementText,
      acceptedRequirementId: requirement.id,
    },
  });

  await createProjectEvent({
    workspaceId: input.workspaceId ?? null,
    projectId,
    requirementId: requirement.id,
    entityType: 'requirement',
    entityId: requirement.id,
    eventType: 'REQUIREMENT_CREATED',
    summary: 'Requirement accepted from Requirement Builder',
    detailJson: {
      sourceDraftId: draft.id,
      sourceSetId: draft.sourceSetId,
      sourceSetName: draft.sourceSet.name,
    },
    actorUserId: input.actorUserId,
  });

  const queuedJob = await requestRequirementReanalysisViaRuntime({
    projectId,
    requirementId: requirement.id,
    userId: input.actorUserId,
  }).catch(() => null);

  void refreshRequirementSetAnalysis(projectId).catch((error) => {
    console.error('Failed to refresh requirement set analysis after knowledge accept', { projectId, error });
  });

  const refreshedDraft = await prisma.requirementBuilderDraft.findUniqueOrThrow({ where: { id: draft.id } });

  return {
    draft: serializeDraft(refreshedDraft),
    requirement: {
      id: requirement.id,
      text: requirement.text,
      status: requirement.status,
      displayId: buildRequirementDisplayId(category.number, sequenceNumber),
    },
    analysisJobId: queuedJob?.jobId ?? null,
  };
}
