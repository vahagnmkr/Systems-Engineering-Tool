import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildProjectRequirementSetAnalysis,
  sanitizeCompactAnalysis,
} from '../lib/server/requirement-analysis-shared';

test('sanitizeCompactAnalysis normalizes compact requirement analysis payloads', () => {
  const sanitized = sanitizeCompactAnalysis({
    quality_metrics: {
      clear: 91,
      unambiguous: 88,
      complete: 77,
      verifiable: 55,
      correct_structure: 92,
    },
    top_issues: [
      { code: 'A', severity: 'high', quote: 'q1', message: 'm1', metric: 'verifiable' },
      { code: 'B', severity: 'medium', quote: 'q2', message: 'm2', metric: 'clear' },
      { code: 'C', severity: 'low', quote: 'q3', message: 'm3', metric: 'complete' },
      { code: 'D', severity: 'low', quote: 'q4', message: 'm4', metric: 'unambiguous' },
    ],
    suggested_rewrite: ['  ', 'First rewrite line', 'Second rewrite line'] as any,
    needs_user_inputs: ['Need threshold', 42, 'Need unit', 'Need owner'] as any,
  });

  assert.ok(sanitized);
  assert.equal(sanitized.analysis_version, 'requirement-compact-v1');
  assert.equal(sanitized.confidence, 'medium');
  assert.equal(sanitized.rewrite_type, 'template_with_placeholders');
  assert.equal(sanitized.suggested_rewrite, 'First rewrite line');
  assert.deepEqual(
    sanitized.top_issues?.map((issue) => issue.code),
    ['A', 'B', 'C'],
  );
  assert.deepEqual(sanitized.needs_user_inputs, ['Need threshold', 'Need unit']);
});

test('buildProjectRequirementSetAnalysis flags duplicates, contradictions, and verification gaps', () => {
  const analysis = buildProjectRequirementSetAnalysis('proj-1', [
    {
      id: 'REQ-1',
      text: 'The system shall encrypt telemetry messages.',
      scoreBreakdown: {
        quality_metrics: {
          clear: 90,
          unambiguous: 90,
          complete: 90,
          verifiable: 92,
          correct_structure: 90,
        },
      },
    },
    {
      id: 'REQ-2',
      text: 'The system shall encrypt telemetry messages',
      scoreBreakdown: {
        quality_metrics: {
          clear: 80,
          unambiguous: 80,
          complete: 80,
          verifiable: 82,
          correct_structure: 80,
        },
      },
    },
    {
      id: 'REQ-3',
      text: 'The payload controller shall enable autonomous calibration.',
      scoreBreakdown: {
        quality_metrics: {
          clear: 78,
          unambiguous: 77,
          complete: 70,
          verifiable: 45,
          correct_structure: 85,
        },
        top_issues: [{ code: 'V1', severity: 'high', quote: 'autonomous', message: 'missing measurable criteria', metric: 'verifiable' }],
      },
    },
    {
      id: 'REQ-4',
      text: 'The payload controller shall not enable autonomous calibration.',
      scoreBreakdown: {},
    },
  ]);

  assert.equal(analysis.requirementCount, 4);
  assert.deepEqual(analysis.signalsByRequirementId['REQ-1'].duplicateCandidateIds, ['REQ-2']);
  assert.deepEqual(analysis.signalsByRequirementId['REQ-2'].duplicateCandidateIds, ['REQ-1']);
  assert.deepEqual(analysis.signalsByRequirementId['REQ-3'].contradictionCandidateIds, ['REQ-4']);
  assert.deepEqual(analysis.signalsByRequirementId['REQ-4'].contradictionCandidateIds, ['REQ-3']);
  assert.equal(analysis.signalsByRequirementId['REQ-3'].verificationGap, true);
  assert.equal(analysis.signalsByRequirementId['REQ-4'].verificationGap, false);
  assert.equal(analysis.summary.duplicateRequirementCount, 2);
  assert.equal(analysis.summary.contradictionRequirementCount, 2);
  assert.equal(analysis.summary.verificationGapCount, 1);
});
