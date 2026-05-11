import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildArtifactHtml,
  buildArtifactMarkdown,
  buildSectionIndex,
  classifyExportStatus,
  formatDateLabel,
  getSempExportFileName,
  pickSectionContent,
  renderSempExportHtml,
  renderSempExportMarkdown,
  type SempExportPayload,
} from '../lib/server/semp-export-core';
import { buildSempReviewFindings, summarizeSempReviewFindings } from '../lib/server/semp-review-core';

function makePayload(): SempExportPayload {
  const payload: SempExportPayload = {
    document: {
      title: 'Mission Avionics SEMP',
      projectId: 'proj-42',
      versionLabel: 'Rev A',
      templateVersion: 'v1',
      status: 'DRAFT',
      readinessScore: 82,
      summary: 'Program summary with <unsafe> text.',
      exportedAt: '2026-04-25T00:00:00.000Z',
      exportedDateLabel: formatDateLabel('2026-04-25T00:00:00.000Z'),
      exportClassification: 'working',
    },
    project: {
      name: 'Mission Avionics',
      goals: 'Demonstrate upgrade path',
      objectives: 'Qualify safely',
      applicableStandards: 'MIL-STD-881',
    },
    summary: {
      totalSections: 2,
      readySections: 1,
      partialSections: 1,
      blockedSections: 0,
      artifactCount: 1,
      openReviewFindings: 1,
      missingInputPrompts: ['Add verification matrix'],
    },
    review: {
      total: 1,
      errors: 1,
      warnings: 0,
      infos: 0,
      open: 1,
      findings: [
        {
          severity: 'ERROR',
          status: 'OPEN',
          title: 'Traceability gap',
          detail: 'Requirements are not linked.',
          recommendation: 'Link requirements to tests.',
          sectionTitle: 'Verification',
        },
      ],
    },
    sectionIndex: [],
    sections: [
      {
        sectionKey: '1',
        ordinal: 1,
        kind: 'front_matter',
        title: 'Purpose',
        status: 'DRAFT',
        readinessState: 'ready',
        readinessScore: 100,
        contentSource: 'authored',
        contentMarkdown: '# Intro\n\n- Bullet one',
        evidenceSummary: 'Authored by chief engineer',
        warnings: [],
        missingInputPrompts: [],
      },
      {
        sectionKey: '10',
        ordinal: 10,
        kind: 'section',
        title: 'Verification',
        status: 'DRAFT',
        readinessState: 'partial',
        readinessScore: 55,
        contentSource: 'generated',
        contentMarkdown: 'The system shall be **verified**.',
        evidenceSummary: null,
        warnings: ['Needs stronger evidence'],
        missingInputPrompts: ['Link requirements'],
      },
    ],
    artifacts: [
      {
        artifactKey: 'artifact.vcrm_summary',
        name: 'VCRM Summary',
        type: 'table',
        status: 'DRAFT',
        description: 'Cross reference',
        contentMarkdown: '# Artifact body',
        contentHtml: '<p>Artifact body</p>',
      },
    ],
  };

  payload.sectionIndex = buildSectionIndex(payload);
  return payload;
}

test('SEMP export core renders stable markdown/html output and filenames', () => {
  const payload = makePayload();
  const markdown = renderSempExportMarkdown(payload);
  const html = renderSempExportHtml(payload);

  assert.match(markdown, /## Review Summary Appendix/);
  assert.match(markdown, /### \[ERROR\] Traceability gap — Verification/);
  assert.match(markdown, /## Structured Artifacts/);
  assert.match(html, /Mission Avionics SEMP/);
  assert.match(html, /Program summary with &lt;unsafe&gt; text\./);
  assert.match(html, /status-partial/);
  assert.equal(getSempExportFileName(payload, 'html'), 'mission-avionics-semp-2026-04-25.html');
  assert.equal(classifyExportStatus('APPROVED', 10), 'finalizing');
  assert.equal(classifyExportStatus('draft', 82), 'working');
  assert.deepEqual(pickSectionContent(' Authored ', 'Generated'), { source: 'authored', content: 'Authored' });
});

test('SEMP export core builds structured artifact tables when markdown is absent', () => {
  const markdown = buildArtifactMarkdown({
    artifactKey: 'appendix.e',
    name: 'Compliance Matrix',
    type: 'matrix',
    status: 'READY',
    description: 'Compliance clauses',
    contentMarkdown: null,
    contentJson: {
      summary: {
        headline: '2 clauses mapped',
        stats: [{ label: 'Rows', value: '2' }],
      },
      columns: [
        { key: 'clause', label: 'Clause' },
        { key: 'status', label: 'Status' },
      ],
      rows: [
        { clause: '1.1', status: 'covered' },
        { clause: '1.2', status: 'gap | review' },
      ],
      notes: ['Review open items.'],
    },
  });
  const html = buildArtifactHtml({
    artifactKey: 'appendix.e',
    name: 'Compliance Matrix',
    type: 'matrix',
    status: 'READY',
    description: 'Compliance clauses',
    contentMarkdown: null,
    contentJson: {
      columns: [{ key: 'clause', label: 'Clause' }],
      rows: [{ clause: '<1.1>' }],
    },
  });

  assert.match(markdown, /\| Clause \| Status \|/);
  assert.match(markdown, /gap \\\| review/);
  assert.match(html, /&lt;1\.1&gt;/);
});

test('SEMP review core produces verification, compliance, and baseline findings from real gaps', () => {
  const findings = buildSempReviewFindings(
    {
      sections: [
        {
          id: 'sec-2',
          sectionKey: '2',
          title: 'Applicable Documents',
          kind: 'section',
          ordinal: 2,
          status: 'DRAFT',
          readinessState: 'blocked',
          readinessScore: 10,
          generationPolicy: 'manual',
          contentMarkdown: null,
          generatedMarkdown: null,
          missingInputPrompts: ['Add governing docs'],
          warnings: [],
          evidence: { sources: [{ key: 'refs', label: 'References profile', status: 'missing', summary: 'Populate references' }] },
        },
        {
          id: 'sec-3',
          sectionKey: '3',
          title: 'Technical Baseline',
          kind: 'section',
          ordinal: 3,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 40,
          generationPolicy: 'manual',
          contentMarkdown: 'Baseline narrative.',
          generatedMarkdown: null,
          missingInputPrompts: [],
          warnings: [],
          evidence: null,
        },
        {
          id: 'sec-5',
          sectionKey: '5',
          title: 'Process Implementation',
          kind: 'section',
          ordinal: 5,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 50,
          generationPolicy: 'manual',
          contentMarkdown: 'Process content.',
          generatedMarkdown: null,
          missingInputPrompts: [],
          warnings: [],
          evidence: null,
        },
        {
          id: 'sec-10',
          sectionKey: '10',
          title: 'Verification',
          kind: 'section',
          ordinal: 10,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 45,
          generationPolicy: 'manual',
          contentMarkdown: 'Completed verification and qualification complete.',
          generatedMarkdown: null,
          missingInputPrompts: ['Create test cases'],
          warnings: [],
          evidence: null,
        },
        {
          id: 'sec-12',
          sectionKey: '12',
          title: 'Risk Management',
          kind: 'section',
          ordinal: 12,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 40,
          generationPolicy: 'manual',
          contentMarkdown: 'Risk register and mitigation are active.',
          generatedMarkdown: null,
          missingInputPrompts: ['Seed risk register'],
          warnings: [],
          evidence: null,
        },
        {
          id: 'sec-13',
          sectionKey: '13',
          title: 'Metrics',
          kind: 'section',
          ordinal: 13,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 50,
          generationPolicy: 'manual',
          contentMarkdown: 'Metrics content.',
          generatedMarkdown: null,
          missingInputPrompts: [],
          warnings: [],
          evidence: null,
        },
        {
          id: 'sec-17',
          sectionKey: '17',
          title: 'Compliance',
          kind: 'appendix',
          ordinal: 17,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 50,
          generationPolicy: 'manual',
          contentMarkdown: 'ISO/IEC/IEEE 24748-4 compliance matrix.',
          generatedMarkdown: null,
          missingInputPrompts: [],
          warnings: [],
          evidence: null,
        },
        {
          id: 'sec-app-e',
          sectionKey: 'appendix.e',
          title: 'Compliance Matrix',
          kind: 'appendix',
          ordinal: 18,
          status: 'DRAFT',
          readinessState: 'partial',
          readinessScore: 30,
          generationPolicy: 'manual',
          contentMarkdown: null,
          generatedMarkdown: null,
          missingInputPrompts: [],
          warnings: [],
          evidence: null,
        },
      ],
      inputProfiles: [
        { slug: 'references', status: 'NOT_STARTED', completionPercent: 0, dataJson: {} },
        { slug: 'compliance', status: 'IN_PROGRESS', completionPercent: 20, dataJson: {} },
        { slug: 'processes', status: 'NOT_STARTED', completionPercent: 0, dataJson: {} },
        { slug: 'reviews', status: 'IN_PROGRESS', completionPercent: 50, dataJson: {} },
        { slug: 'verification_and_validation', status: 'IN_PROGRESS', completionPercent: 25, dataJson: {} },
        { slug: 'risk_and_opportunity', status: 'IN_PROGRESS', completionPercent: 30, dataJson: {} },
      ],
      artifacts: [
        { artifactKey: 'artifact.vcrm_summary', contentJson: { rows: [] } },
        { artifactKey: 'appendix.e', contentJson: { rows: [] } },
        { artifactKey: 'appendix.a', contentJson: { rows: [] } },
      ],
    },
    {
      project: { applicableStandards: null },
      requirementCount: 4,
      approvedRequirementCount: 0,
      requirementsWithTests: 1,
      requirementsWithRisks: 0,
      testCaseCount: 0,
      readyTestCaseCount: 0,
      executedTestCaseCount: 0,
      riskCount: 0,
      openRiskCount: 0,
      documentCount: 0,
      indexedDocumentCount: 0,
    },
  );

  const titles = findings.map((finding) => finding.title);
  assert.ok(titles.includes('Verification strategy is not backed by ready verification evidence'));
  assert.ok(titles.includes('VCRM summary artifact is empty'));
  assert.ok(titles.includes('Verification narrative appears ahead of recorded evidence'));
  assert.ok(titles.includes('Risk management section has no project risk evidence'));
  assert.ok(titles.includes('Compliance Matrix is missing grounded compliance references'));
  assert.ok(titles.includes('Compliance matrix artifact is empty'));
  assert.ok(titles.includes('Technical baseline is described without any approved requirements'));

  const summary = summarizeSempReviewFindings(findings);
  assert.equal(summary.totalFindings, findings.length);
  assert.ok(summary.errors >= 5);
  assert.ok(summary.warnings >= 3);
});
