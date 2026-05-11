export type SempExportFormat = 'json' | 'markdown' | 'html';

export type SempExportSection = {
  sectionKey: string;
  ordinal: number;
  kind: 'front_matter' | 'section' | 'appendix';
  title: string;
  status: string;
  readinessState: 'ready' | 'partial' | 'blocked';
  readinessScore: number | null;
  contentSource: 'authored' | 'generated' | 'placeholder';
  contentMarkdown: string;
  evidenceSummary: string | null;
  warnings: string[];
  missingInputPrompts: string[];
};

export type SempExportArtifact = {
  artifactKey: string;
  name: string;
  type: string;
  status: string;
  description: string;
  contentMarkdown: string;
  contentHtml: string;
};

export type SempExportPayload = {
  document: {
    title: string;
    projectId: string;
    versionLabel: string | null;
    templateVersion: string;
    status: string;
    readinessScore: number | null;
    summary: string | null;
    exportedAt: string;
    exportedDateLabel: string;
    exportClassification: 'draft' | 'working' | 'finalizing';
  };
  project: {
    name: string;
    goals: string | null;
    objectives: string | null;
    applicableStandards: string | null;
  };
  summary: {
    totalSections: number;
    readySections: number;
    partialSections: number;
    blockedSections: number;
    artifactCount: number;
    openReviewFindings: number;
    missingInputPrompts: string[];
  };
  review: {
    total: number;
    errors: number;
    warnings: number;
    infos: number;
    open: number;
    findings: Array<{
      severity: 'INFO' | 'WARNING' | 'ERROR';
      status: 'OPEN' | 'RESOLVED' | 'ACCEPTED';
      title: string;
      detail: string;
      recommendation: string | null;
      sectionTitle: string | null;
    }>;
  };
  sectionIndex: Array<{
    id: string;
    label: string;
    kind: 'front_matter' | 'section' | 'appendix' | 'artifact' | 'review_summary';
  }>;
  sections: SempExportSection[];
  artifacts: SempExportArtifact[];
};

export type StructuredArtifactContent = {
  summary?: {
    headline: string;
    stats: Array<{ label: string; value: string }>;
  };
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string>>;
  notes?: string[];
};

export type ArtifactRecordLike = {
  artifactKey: string;
  name: string;
  type: string;
  status: string;
  description: string;
  contentMarkdown: string | null;
  contentJson: StructuredArtifactContent | null;
};

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeFilenamePart(value: string) {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'semp-export'
  );
}

export function slugify(value: string) {
  return sanitizeFilenamePart(value);
}

export function formatDateLabel(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'long',
    day: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function formatDateTimeLabel(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(new Date(value));
}

export function classifyExportStatus(status: string, readinessScore: number | null): 'draft' | 'working' | 'finalizing' {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'approved' || normalized === 'baseline') {
    return 'finalizing';
  }
  if ((readinessScore ?? 0) >= 80) {
    return 'working';
  }
  return 'draft';
}

function readinessLabel(readinessState: 'ready' | 'partial' | 'blocked', readinessScore: number | null) {
  const label = readinessState.charAt(0).toUpperCase() + readinessState.slice(1);
  return readinessScore === null ? label : `${label} (${readinessScore}%)`;
}

function renderInlineMarkdown(value: string) {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function renderMarkdownishToHtml(markdown: string) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];
  let paragraph: string[] = [];
  let listItems: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let inCodeBlock = false;
  let codeLines: string[] = [];

  const flushParagraph = () => {
    if (!paragraph.length) {
      return;
    }
    blocks.push(`<p>${renderInlineMarkdown(paragraph.join(' '))}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!listItems.length || !listType) {
      return;
    }
    blocks.push(`<${listType}>${listItems.join('')}</${listType}>`);
    listItems = [];
    listType = null;
  };

  const flushCode = () => {
    if (!codeLines.length) {
      return;
    }
    blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
    codeLines = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flushParagraph();
      flushList();
      if (inCodeBlock) {
        flushCode();
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const tableStart = trimmed.includes('|') && lines[index + 1]?.trim().match(/^\|?\s*:?[-]+/);
    if (tableStart) {
      flushParagraph();
      flushList();

      const tableLines = [trimmed];
      let cursor = index + 1;
      while (cursor < lines.length && lines[cursor]?.trim().includes('|')) {
        tableLines.push(lines[cursor]!.trim());
        cursor += 1;
      }
      index = cursor - 1;

      const header = tableLines[0]
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean);
      const bodyRows = tableLines.slice(2).map((row) =>
        row
          .split('|')
          .map((cell) => cell.trim())
          .filter((_, cellIndex, cells) => !(cellIndex === 0 && cells.length === 0)),
      );

      blocks.push(`
        <table>
          <thead><tr>${header.map((cell) => `<th>${renderInlineMarkdown(cell)}</th>`).join('')}</tr></thead>
          <tbody>
            ${bodyRows
              .map((row) => `<tr>${row.map((cell) => `<td>${renderInlineMarkdown(cell)}</td>`).join('')}</tr>`)
              .join('')}
          </tbody>
        </table>
      `);
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      flushList();
      const level = Math.min(headingMatch[1].length + 1, 6);
      blocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    const unorderedMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (unorderedMatch) {
      flushParagraph();
      if (listType && listType !== 'ul') {
        flushList();
      }
      listType = 'ul';
      listItems.push(`<li>${renderInlineMarkdown(unorderedMatch[1])}</li>`);
      continue;
    }

    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (orderedMatch) {
      flushParagraph();
      if (listType && listType !== 'ol') {
        flushList();
      }
      listType = 'ol';
      listItems.push(`<li>${renderInlineMarkdown(orderedMatch[1])}</li>`);
      continue;
    }

    paragraph.push(trimmed);
  }

  flushParagraph();
  flushList();
  flushCode();

  return blocks.join('\n');
}

export function pickSectionContent(contentMarkdown: string | null, generatedMarkdown: string | null) {
  if (asString(contentMarkdown)) {
    return { source: 'authored' as const, content: contentMarkdown!.trim() };
  }

  if (asString(generatedMarkdown)) {
    return { source: 'generated' as const, content: generatedMarkdown!.trim() };
  }

  return {
    source: 'placeholder' as const,
    content: '_No authored or generated content is available for this section yet._',
  };
}

export function buildArtifactMarkdown(artifact: ArtifactRecordLike) {
  if (asString(artifact.contentMarkdown)) {
    return artifact.contentMarkdown!.trim();
  }

  const content = artifact.contentJson;
  if (!content) {
    return '_No structured artifact content is available yet._';
  }

  const lines: string[] = [`# ${artifact.name}`];

  if (content.summary) {
    lines.push('', '## Summary', '', content.summary.headline, '');
    for (const stat of content.summary.stats) {
      lines.push(`- ${stat.label}: ${stat.value}`);
    }
  }

  lines.push('', '## Data', '');
  lines.push(`| ${content.columns.map((column) => column.label).join(' | ')} |`);
  lines.push(`| ${content.columns.map(() => '---').join(' | ')} |`);
  for (const row of content.rows) {
    lines.push(`| ${content.columns.map((column) => (row[column.key] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`);
  }

  if (content.notes?.length) {
    lines.push('', '## Notes', '');
    for (const note of content.notes) {
      lines.push(`- ${note}`);
    }
  }

  return lines.join('\n');
}

export function buildArtifactHtml(artifact: ArtifactRecordLike) {
  const content = artifact.contentJson;
  if (!content) {
    return renderMarkdownishToHtml(buildArtifactMarkdown(artifact));
  }

  const summary = content.summary
    ? `
      <section>
        <h3>Summary</h3>
        <p>${escapeHtml(content.summary.headline)}</p>
        <ul>
          ${content.summary.stats.map((stat) => `<li>${escapeHtml(stat.label)}: ${escapeHtml(stat.value)}</li>`).join('')}
        </ul>
      </section>`
    : '';

  const notes = content.notes?.length
    ? `
      <section>
        <h3>Notes</h3>
        <ul>
          ${content.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join('')}
        </ul>
      </section>`
    : '';

  return `
    ${summary}
    <section>
      <h3>Data</h3>
      <table>
        <thead>
          <tr>${content.columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${content.rows
            .map(
              (row) =>
                `<tr>${content.columns.map((column) => `<td>${escapeHtml(row[column.key] ?? '')}</td>`).join('')}</tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </section>
    ${notes}`;
}

export function buildSectionIndex(payload: SempExportPayload) {
  return [
    ...payload.sections.map((section) => ({
      id: slugify(`${section.sectionKey}-${section.title}`),
      label: `${section.sectionKey} ${section.title}`,
      kind: section.kind,
    })),
    ...(payload.review.total
      ? [
          {
            id: 'review-summary',
            label: 'Review Summary Appendix',
            kind: 'review_summary' as const,
          },
        ]
      : []),
    ...payload.artifacts.map((artifact) => ({
      id: slugify(`artifact-${artifact.artifactKey}-${artifact.name}`),
      label: artifact.name,
      kind: 'artifact' as const,
    })),
  ];
}

export function renderSempExportMarkdown(payload: SempExportPayload) {
  const frontMatterSections = payload.sections.filter((section) => section.kind === 'front_matter');
  const mainSections = payload.sections.filter((section) => section.kind === 'section');
  const appendixSections = payload.sections.filter((section) => section.kind === 'appendix');

  const lines: string[] = [
    '---',
    `title: ${payload.document.title}`,
    `project: ${payload.project.name}`,
    `projectId: ${payload.document.projectId}`,
    `versionLabel: ${payload.document.versionLabel ?? 'unversioned'}`,
    `templateVersion: ${payload.document.templateVersion}`,
    `status: ${payload.document.status}`,
    `classification: ${payload.document.exportClassification}`,
    `readinessScore: ${payload.document.readinessScore ?? 'n/a'}`,
    `exportedAt: ${payload.document.exportedAt}`,
    '---',
    '',
    `# ${payload.document.title}`,
    '',
    `**Project:** ${payload.project.name}  `,
    `**Version:** ${payload.document.versionLabel ?? 'Unversioned draft'}  `,
    `**Document status:** ${payload.document.status}  `,
    `**Readiness:** ${readinessLabel(
      payload.document.readinessScore !== null && payload.document.readinessScore >= 80
        ? 'ready'
        : payload.document.readinessScore !== null && payload.document.readinessScore > 0
          ? 'partial'
          : 'blocked',
      payload.document.readinessScore,
    )}  `,
    `**Template version:** ${payload.document.templateVersion}  `,
    `**Exported:** ${payload.document.exportedDateLabel} (${payload.document.exportedAt})  `,
    `**Release posture:** ${payload.document.exportClassification}`,
    '',
    '---',
    '',
    '## Cover Summary',
    '',
    payload.document.summary ?? '_No document summary captured._',
    '',
    '## Table of Contents',
    '',
  ];

  for (const entry of payload.sectionIndex) {
    lines.push(`- ${entry.label}`);
  }

  lines.push(
    '',
    '## Export Metadata',
    '',
    `- Ready sections: ${payload.summary.readySections} / ${payload.summary.totalSections}`,
    `- Partial sections: ${payload.summary.partialSections}`,
    `- Blocked sections: ${payload.summary.blockedSections}`,
    `- Structured artifacts: ${payload.summary.artifactCount}`,
    `- Open review findings: ${payload.summary.openReviewFindings}`,
    `- Applicable standards: ${payload.project.applicableStandards ?? 'Not captured'}`,
    '',
    '## Readiness and Review Snapshot',
    '',
    `- Errors: ${payload.review.errors}`,
    `- Warnings: ${payload.review.warnings}`,
    `- Info: ${payload.review.infos}`,
    `- Open findings: ${payload.review.open}`,
    `- Goals: ${payload.project.goals ?? 'Not captured'}`,
    `- Objectives: ${payload.project.objectives ?? 'Not captured'}`,
    '',
  );

  if (payload.summary.missingInputPrompts.length) {
    lines.push('### Priority Missing Inputs', '');
    for (const prompt of payload.summary.missingInputPrompts) {
      lines.push(`- ${prompt}`);
    }
    lines.push('');
  }

  if (frontMatterSections.length) {
    lines.push('## Front Matter', '');
    for (const section of frontMatterSections) {
      lines.push(renderMarkdownSection(section, 3));
    }
  }

  if (mainSections.length) {
    lines.push('## Main Body', '');
    for (const section of mainSections) {
      lines.push(renderMarkdownSection(section, 3));
    }
  }

  if (appendixSections.length) {
    lines.push('## Appendices', '');
    for (const section of appendixSections) {
      lines.push(renderMarkdownSection(section, 3));
    }
  }

  lines.push('## Review Summary Appendix', '');
  if (payload.review.findings.length) {
    lines.push(
      `This export includes ${payload.review.total} review finding(s), with ${payload.review.open} still open.`,
      '',
    );
    for (const finding of payload.review.findings) {
      const scopedTitle = finding.sectionTitle ? `${finding.title} — ${finding.sectionTitle}` : finding.title;
      lines.push(`### [${finding.severity}] ${scopedTitle}`, '');
      lines.push(`- Status: ${finding.status}`);
      lines.push(`- Detail: ${finding.detail}`);
      if (finding.recommendation) {
        lines.push(`- Recommendation: ${finding.recommendation}`);
      }
      lines.push('');
    }
  } else {
    lines.push('No review findings recorded.', '');
  }

  if (payload.artifacts.length) {
    lines.push('## Structured Artifacts', '');
    for (const artifact of payload.artifacts) {
      lines.push(
        `### ${artifact.name}`,
        '',
        `- Artifact key: ${artifact.artifactKey}`,
        `- Type: ${artifact.type}`,
        `- Status: ${artifact.status}`,
        `- Description: ${artifact.description}`,
        '',
        artifact.contentMarkdown,
        '',
      );
    }
  }

  return lines.join('\n');
}

function renderMarkdownSection(section: SempExportSection, headingLevel: number) {
  const hashes = '#'.repeat(Math.max(headingLevel, 1));
  const lines = [
    `${hashes} ${section.sectionKey} ${section.title}`,
    '',
    `- Kind: ${section.kind}`,
    `- Status: ${section.status}`,
    `- Readiness: ${readinessLabel(section.readinessState, section.readinessScore)}`,
    `- Content source: ${section.contentSource}`,
  ];

  if (section.evidenceSummary) {
    lines.push(`- Evidence basis: ${section.evidenceSummary}`);
  }
  if (section.missingInputPrompts.length) {
    lines.push(`- Missing inputs: ${section.missingInputPrompts.join(' | ')}`);
  }
  if (section.warnings.length) {
    lines.push(`- Warnings: ${section.warnings.join(' | ')}`);
  }

  lines.push('', section.contentMarkdown, '', '---', '');
  return lines.join('\n');
}

function renderSummaryCards(payload: SempExportPayload) {
  return `
    <div class="summary-grid">
      <article class="summary-card">
        <span class="eyebrow">Readiness</span>
        <strong>${payload.document.readinessScore ?? 'n/a'}${payload.document.readinessScore !== null ? '%' : ''}</strong>
        <span>${payload.summary.readySections} ready / ${payload.summary.totalSections} sections</span>
      </article>
      <article class="summary-card">
        <span class="eyebrow">Review</span>
        <strong>${payload.review.open}</strong>
        <span>open findings (${payload.review.errors} errors / ${payload.review.warnings} warnings)</span>
      </article>
      <article class="summary-card">
        <span class="eyebrow">Artifacts</span>
        <strong>${payload.summary.artifactCount}</strong>
        <span>structured appendices and support outputs</span>
      </article>
    </div>`;
}

function renderHtmlSection(section: SempExportSection) {
  const metadata = [
    `Status: ${section.status}`,
    `Readiness: ${readinessLabel(section.readinessState, section.readinessScore)}`,
    `Source: ${section.contentSource}`,
  ];
  if (section.evidenceSummary) {
    metadata.push(`Evidence: ${section.evidenceSummary}`);
  }

  return `
    <section class="doc-section" id="${slugify(`${section.sectionKey}-${section.title}`)}">
      <div class="section-header">
        <div>
          <div class="section-kicker">${escapeHtml(section.kind.replace('_', ' '))}</div>
          <h2>${escapeHtml(`${section.sectionKey} ${section.title}`)}</h2>
        </div>
        <span class="status-pill status-${escapeHtml(section.readinessState)}">${escapeHtml(readinessLabel(
          section.readinessState,
          section.readinessScore,
        ))}</span>
      </div>
      <div class="meta">${metadata.map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div>
      ${section.missingInputPrompts.length ? `<p><strong>Missing inputs:</strong> ${escapeHtml(section.missingInputPrompts.join(' | '))}</p>` : ''}
      ${section.warnings.length ? `<p><strong>Warnings:</strong> ${escapeHtml(section.warnings.join(' | '))}</p>` : ''}
      <div class="rich-content">${renderMarkdownishToHtml(section.contentMarkdown)}</div>
    </section>`;
}

export function renderSempExportHtml(payload: SempExportPayload) {
  const frontMatterSections = payload.sections.filter((section) => section.kind === 'front_matter');
  const mainSections = payload.sections.filter((section) => section.kind === 'section');
  const appendixSections = payload.sections.filter((section) => section.kind === 'appendix');

  const tocItems = payload.sectionIndex
    .map((entry) => `<li><a href="#${escapeHtml(entry.id)}">${escapeHtml(entry.label)}</a></li>`)
    .join('');

  const reviewItems = payload.review.findings
    .map((finding) => {
      const recommendation = finding.recommendation
        ? `<p><strong>Recommended action:</strong> ${escapeHtml(finding.recommendation)}</p>`
        : '';
      const sectionTitle = finding.sectionTitle ? `<span class="muted">${escapeHtml(finding.sectionTitle)}</span>` : '';
      return `
        <li class="finding finding-${finding.severity.toLowerCase()}">
          <div class="finding-header">
            <strong>${escapeHtml(finding.severity)}</strong>
            <span>${escapeHtml(finding.status)}</span>
          </div>
          <div>${escapeHtml(finding.title)} ${sectionTitle}</div>
          <p>${escapeHtml(finding.detail)}</p>
          ${recommendation}
        </li>`;
    })
    .join('');

  const artifactBlocks = payload.artifacts
    .map(
      (artifact) => `
      <section class="doc-section artifact-section" id="${slugify(`artifact-${artifact.artifactKey}-${artifact.name}`)}">
        <div class="section-header">
          <div>
            <div class="section-kicker">structured artifact</div>
            <h2>${escapeHtml(artifact.name)}</h2>
          </div>
          <span class="status-pill">${escapeHtml(artifact.status)}</span>
        </div>
        <div class="meta">
          <span>${escapeHtml(artifact.artifactKey)}</span>
          <span>${escapeHtml(artifact.type)}</span>
        </div>
        <p>${escapeHtml(artifact.description)}</p>
        <div class="rich-content">${artifact.contentHtml}</div>
      </section>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(payload.document.title)}</title>
    <style>
      @page { margin: 0.75in; }
      :root {
        color-scheme: light;
        --ink: #0f172a;
        --muted: #475569;
        --line: #cbd5e1;
        --panel: #f8fafc;
        --accent: #1d4ed8;
        --ready: #166534;
        --partial: #92400e;
        --blocked: #991b1b;
      }
      * { box-sizing: border-box; }
      html { background: #fff; }
      body {
        font-family: Inter, Arial, sans-serif;
        margin: 0;
        color: var(--ink);
        line-height: 1.55;
        font-size: 14px;
      }
      h1, h2, h3, h4 { color: #020617; margin: 0 0 0.5rem; }
      p, ul, ol { margin: 0 0 0.9rem; }
      a { color: inherit; text-decoration: none; }
      code { background: #e2e8f0; padding: 0.1rem 0.3rem; border-radius: 4px; }
      pre { white-space: pre-wrap; background: var(--panel); border: 1px solid #e2e8f0; padding: 14px; border-radius: 10px; overflow-wrap: anywhere; }
      table { width: 100%; border-collapse: collapse; margin: 0.75rem 0 1rem; }
      table, th, td { border: 1px solid var(--line); }
      th, td { padding: 8px 10px; text-align: left; vertical-align: top; }
      th { background: #eef2ff; }
      .document {
        max-width: 980px;
        margin: 0 auto;
        padding: 40px 40px 64px;
      }
      .cover {
        min-height: 88vh;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding-bottom: 24px;
        page-break-after: always;
      }
      .cover h1 { font-size: 2.4rem; line-height: 1.1; margin-bottom: 1rem; }
      .cover-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        margin: 1.5rem 0;
      }
      .cover-card, .summary-card, .toc, .doc-section {
        border: 1px solid var(--line);
        border-radius: 14px;
        background: #fff;
      }
      .cover-card, .toc, .doc-section { padding: 18px 20px; }
      .summary-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
        margin: 0 0 1.25rem;
      }
      .summary-card {
        padding: 16px 18px;
        background: var(--panel);
      }
      .summary-card strong { display: block; font-size: 1.6rem; margin: 0.25rem 0; }
      .eyebrow, .section-kicker {
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--muted);
        font-size: 0.75rem;
      }
      .meta {
        display: flex;
        gap: 10px 14px;
        flex-wrap: wrap;
        font-size: 0.78rem;
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.06em;
        margin: 0 0 1rem;
      }
      .doc-section {
        margin: 0 0 18px;
        page-break-inside: avoid;
      }
      .section-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        margin: 0 0 0.5rem;
      }
      .status-pill {
        border: 1px solid var(--line);
        border-radius: 999px;
        padding: 6px 10px;
        font-size: 0.75rem;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        white-space: nowrap;
      }
      .status-ready { color: var(--ready); border-color: #86efac; background: #f0fdf4; }
      .status-partial { color: var(--partial); border-color: #fcd34d; background: #fffbeb; }
      .status-blocked { color: var(--blocked); border-color: #fca5a5; background: #fef2f2; }
      .toc { page-break-after: always; }
      .toc ol, .toc ul { margin: 0; padding-left: 1.2rem; columns: 2; }
      .muted { color: var(--muted); }
      .finding { list-style: none; border: 1px solid var(--line); border-left-width: 4px; border-radius: 12px; padding: 12px 14px; margin-bottom: 10px; }
      .finding-error { border-left-color: #dc2626; }
      .finding-warning { border-left-color: #d97706; }
      .finding-info { border-left-color: #2563eb; }
      .finding-header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 0.35rem;
      }
      .rich-content > :first-child { margin-top: 0; }
      .rich-content > :last-child { margin-bottom: 0; }
      .page-break { page-break-before: always; }
      @media print {
        .document { padding: 0; max-width: none; }
        .toc ol, .toc ul { columns: 1; }
        a { text-decoration: none; }
      }
      @media (max-width: 900px) {
        .document { padding: 20px; }
        .cover-grid, .summary-grid { grid-template-columns: 1fr; }
        .toc ol, .toc ul { columns: 1; }
      }
    </style>
  </head>
  <body>
    <main class="document">
      <section class="cover">
        <div>
          <div class="eyebrow">Systems Engineering Management Plan</div>
          <h1>${escapeHtml(payload.document.title)}</h1>
          <p>${escapeHtml(payload.document.summary ?? 'No document summary captured.')}</p>
          <div class="cover-grid">
            <article class="cover-card">
              <div class="eyebrow">Project</div>
              <strong>${escapeHtml(payload.project.name)}</strong>
              <p class="muted">Project ID: ${escapeHtml(payload.document.projectId)}</p>
            </article>
            <article class="cover-card">
              <div class="eyebrow">Document control</div>
              <strong>${escapeHtml(payload.document.versionLabel ?? 'Unversioned draft')}</strong>
              <p class="muted">Status: ${escapeHtml(payload.document.status)} · Template ${escapeHtml(
                payload.document.templateVersion,
              )}</p>
            </article>
            <article class="cover-card">
              <div class="eyebrow">Readiness</div>
              <strong>${escapeHtml(
                readinessLabel(
                  payload.document.readinessScore !== null && payload.document.readinessScore >= 80
                    ? 'ready'
                    : payload.document.readinessScore !== null && payload.document.readinessScore > 0
                      ? 'partial'
                      : 'blocked',
                  payload.document.readinessScore,
                ),
              )}</strong>
              <p class="muted">${payload.summary.readySections} ready / ${payload.summary.totalSections} total sections</p>
            </article>
            <article class="cover-card">
              <div class="eyebrow">Exported</div>
              <strong>${escapeHtml(payload.document.exportedDateLabel)}</strong>
              <p class="muted">${escapeHtml(formatDateTimeLabel(payload.document.exportedAt))} · ${escapeHtml(
                payload.document.exportClassification,
              )}</p>
            </article>
          </div>
        </div>
        <div class="meta">
          <span>Goals: ${escapeHtml(payload.project.goals ?? 'Not captured')}</span>
          <span>Objectives: ${escapeHtml(payload.project.objectives ?? 'Not captured')}</span>
          <span>Standards: ${escapeHtml(payload.project.applicableStandards ?? 'Not captured')}</span>
        </div>
      </section>

      <section class="toc" id="table-of-contents">
        <div class="section-kicker">Section index</div>
        <h2>Table of Contents</h2>
        ${renderSummaryCards(payload)}
        <ol>${tocItems}</ol>
      </section>

      ${frontMatterSections.length ? `<section class="page-break"></section>${frontMatterSections.map(renderHtmlSection).join('')}` : ''}
      ${mainSections.length ? `<section class="page-break"></section>${mainSections.map(renderHtmlSection).join('')}` : ''}
      ${appendixSections.length ? `<section class="page-break"></section>${appendixSections.map(renderHtmlSection).join('')}` : ''}

      <section class="doc-section page-break" id="review-summary">
        <div class="section-header">
          <div>
            <div class="section-kicker">appendix</div>
            <h2>Review Summary Appendix</h2>
          </div>
          <span class="status-pill">${payload.review.open} open</span>
        </div>
        <div class="meta">
          <span>Total findings: ${payload.review.total}</span>
          <span>Errors: ${payload.review.errors}</span>
          <span>Warnings: ${payload.review.warnings}</span>
          <span>Info: ${payload.review.infos}</span>
        </div>
        ${payload.summary.missingInputPrompts.length ? `<p><strong>Priority missing inputs:</strong> ${escapeHtml(payload.summary.missingInputPrompts.join(' | '))}</p>` : ''}
        ${reviewItems ? `<ul>${reviewItems}</ul>` : '<p>No review findings recorded.</p>'}
      </section>

      ${artifactBlocks ? `<section class="page-break"></section>${artifactBlocks}` : ''}
    </main>
  </body>
</html>`;
}

export function getSempExportFileName(payload: SempExportPayload, format: Exclude<SempExportFormat, 'json'>) {
  return `${sanitizeFilenamePart(payload.document.title)}-${payload.document.exportedAt.slice(0, 10)}.${format === 'markdown' ? 'md' : 'html'}`;
}
