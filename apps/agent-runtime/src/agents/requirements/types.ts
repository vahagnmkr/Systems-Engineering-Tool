import type { ProviderName, TokenUsage } from '@se-platform/agent-runtime/providers';

export type RequirementAnalysisConfidence = 'high' | 'medium' | 'low';
export type Severity = 'low' | 'medium' | 'high';
export type VisibleQualityMetric = 'clear' | 'unambiguous' | 'complete' | 'verifiable' | 'correct_structure';

export type CharacteristicKey =
  | 'necessary'
  | 'appropriate'
  | 'unambiguous'
  | 'complete'
  | 'singular'
  | 'feasible'
  | 'verifiable'
  | 'correct'
  | 'conforming';

export type DeterministicFlag = {
  code: string;
  label: string;
  severity: Severity;
  matchedText: string;
  explanation: string;
};

export type RequirementFinding = {
  characteristic: CharacteristicKey | 'scope' | 'traceability' | 'set';
  severity: Severity;
  issue: string;
  quotedText: string;
  rationale: string;
  sourceType: 'deterministic' | 'llm' | 'context';
};

export type MissingInformationItem = {
  field: string;
  whyNeeded: string;
  examplePlaceholder: string;
};

export type CompactQualityMetrics = Record<VisibleQualityMetric, number>;

export type RequirementTopIssue = {
  code: string;
  severity: Severity;
  quote: string;
  message: string;
  metric: VisibleQualityMetric;
};

export type RequirementRewriteType = 'final_rewrite' | 'template_with_placeholders';

export type CompactRequirementAnalysisResult = {
  analysis_version: string;
  overall_score: number;
  confidence: RequirementAnalysisConfidence;
  quality_metrics: CompactQualityMetrics;
  top_issues: RequirementTopIssue[];
  rewrite_type: RequirementRewriteType;
  suggested_rewrite: string;
  needs_user_inputs: string[];
  model: string;
  provider: ProviderName;
  usage?: TokenUsage | null;
  estimatedCostUsd?: number | null;
};
