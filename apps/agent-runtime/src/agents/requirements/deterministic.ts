import type {
  CharacteristicKey,
  DeterministicFlag,
  MissingInformationItem,
  RequirementAnalysisConfidence,
  RequirementFinding,
  Severity,
} from './types';

const vagueTermExamples = [
  'fast',
  'slow',
  'user-friendly',
  'easy',
  'simple',
  'intuitive',
  'flexible',
  'robust',
  'reliable',
  'adequate',
  'sufficient',
  'appropriate',
  'acceptable',
  'good',
  'better',
  'best',
  'efficient',
  'effectively',
  'very high',
  'high',
  'low',
  'quickly',
];

const vaguePhrasePatterns: Array<{ regex: RegExp; label: string }> = [
  { regex: /\b(?:very|extremely|highly|sufficiently|adequately)\s+[a-z-]+\b/gi, label: 'degree-modified vague phrase' },
  { regex: /\b(?:fast|slow|easy|simple|intuitive|robust|reliable|adequate|sufficient|appropriate|acceptable|efficient|effective|flexible)\b/gi, label: 'subjective quality term' },
  { regex: /\b(?:high|low|minimal|maximal|optimum|optimal)\b(?!\s*(?:\d|percent|%|ft|m|km|ms|s|sec|min|hours|hz|kg|g|nm|db))/gi, label: 'unbounded magnitude term' },
];

const escapeClauses = ['where possible', 'if necessary', 'as appropriate', 'as required', 'to the extent possible'];
const openEndedClauses = ['and so on', 'etc.', 'etc', 'but not limited to'];
const implementationBiasTerms = ['database', 'postgres', 'mysql', 'react', 'next.js', 'algorithm', 'protocol', 'vendor', 'api gateway', 'kubernetes', 'redis', 's3'];
const pronounTerms = ['it', 'they', 'them', 'this', 'that', 'these', 'those'];
const modeMarkers = ['during', 'while', 'when', 'under', 'in', 'at'];
const measurableVerbs = ['be', 'remain', 'maintain', 'complete', 'respond', 'operate', 'transmit', 'detect', 'withstand'];
const actionVerbHints = ['authenticate', 'log', 'encrypt', 'store', 'record', 'display', 'remove', 'maintain', 'transmit', 'receive', 'compute', 'calculate', 'generate', 'provide', 'support', 'detect', 'complete', 'respond'];
const conditionTailHints = ['mode', 'state', 'condition', 'conditions', 'operation', 'operations', 'phase', 'environment'];

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMatches(text: string, phrases: string[]) {
  const matches: string[] = [];
  for (const phrase of phrases) {
    const regex = new RegExp(`\\b${escapeRegExp(phrase)}\\b`, 'gi');
    const result = text.match(regex);
    if (result) {
      matches.push(...result);
    }
  }
  return [...new Set(matches.map((item) => item.trim()))];
}

function findPatternMatches(text: string, patterns: Array<{ regex: RegExp; label: string }>) {
  const matches: Array<{ text: string; label: string }> = [];
  for (const pattern of patterns) {
    const result = text.match(pattern.regex);
    if (result) {
      matches.push(...result.map((item) => ({ text: item.trim(), label: pattern.label })));
    }
  }
  const seen = new Set<string>();
  return matches.filter((match) => {
    const key = `${match.label}:${match.text.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function createFlag(code: string, label: string, severity: Severity, matchedText: string, explanation: string): DeterministicFlag {
  return { code, label, severity, matchedText, explanation };
}

function looksLikeMultipleObligations(text: string) {
  const normalized = text.toLowerCase();
  const modalMatch = normalized.match(/\bshall\b\s+(.*)$/i);
  if (!modalMatch?.[1]) {
    return false;
  }

  const afterShall = modalMatch[1];
  const andIndex = afterShall.indexOf(' and ');
  if (andIndex < 0) {
    return false;
  }

  const before = afterShall.slice(0, andIndex);
  const after = afterShall.slice(andIndex + 5).trim();
  const afterWords = after.split(/\s+/).filter(Boolean);
  const firstWord = afterWords[0] ?? '';
  const firstTwoWords = afterWords.slice(0, 2).join(' ');
  const beforeHasVerbHint = actionVerbHints.some((verb) => before.includes(verb));
  const afterStartsLikeAction = actionVerbHints.includes(firstWord) || /^\w+ed$/.test(firstWord);
  const afterLooksLikeConditionTail = conditionTailHints.some((hint) => firstTwoWords.includes(hint) || firstWord === hint);

  return beforeHasVerbHint && afterStartsLikeAction && !afterLooksLikeConditionTail;
}

export function lintRequirementText(text: string): DeterministicFlag[] {
  const flags: DeterministicFlag[] = [];
  const normalized = text.trim();
  const lower = normalized.toLowerCase();

  if (/\bshould\b/i.test(normalized)) {
    flags.push(createFlag('modal-should', 'Modal verb misuse', 'high', 'should', 'Use shall for mandatory requirement statements. “Should” reads as a recommendation or goal, not a binding requirement.'));
  }
  if (/\bmay\b/i.test(normalized)) {
    flags.push(createFlag('modal-may', 'Permissive modal verb', 'medium', 'may', '“May” expresses permission rather than a required obligation.'));
  }
  if (/\bwill\b/i.test(normalized)) {
    flags.push(createFlag('modal-will', 'Future-tense wording', 'medium', 'will', '“Will” often describes an expected future state rather than a normative requirement statement.'));
  }

  for (const match of findMatches(lower, vagueTermExamples)) {
    flags.push(createFlag('vague-term', 'Vague term', 'high', match, 'This term is subjective or underspecified and weakens verification and interpretation.'));
  }
  for (const match of findPatternMatches(normalized, vaguePhrasePatterns)) {
    flags.push(createFlag('vague-pattern', `Vague phrase pattern (${match.label})`, 'high', match.text, 'This phrase matches a broader vague or underspecified pattern and should be replaced with measurable, bounded language.'));
  }
  for (const match of findMatches(lower, escapeClauses)) {
    flags.push(createFlag('escape-clause', 'Escape clause', 'high', match, 'This clause weakens commitment because compliance becomes optional or situational.'));
  }
  for (const match of findMatches(lower, openEndedClauses)) {
    flags.push(createFlag('open-ended', 'Open-ended clause', 'medium', match, 'This phrase leaves the requirement boundary open and makes verification unclear.'));
  }
  if (/\band\/or\b/i.test(normalized)) {
    flags.push(createFlag('and-or', 'Combinator ambiguity', 'high', 'and/or', '“and/or” creates multiple valid interpretations and should be replaced with explicit logic.'));
  }
  if (looksLikeMultipleObligations(normalized)) {
    flags.push(createFlag('possible-multi-obligation', 'Possible multiple obligations', 'medium', 'and', 'This sentence appears to combine more than one independently verifiable action and likely should be split.'));
  }
  if (/\d/.test(normalized) && !/(?:%|\bms\b|\bsec\b|\bsecond(?:s)?\b|\bmin\b|\bminute(?:s)?\b|\bhour(?:s)?\b|\bhz\b|\bkhz\b|\bmhz\b|\bghz\b|\bv\b|\ba\b|\bw\b|\bkw\b|\bmw\b|\bcm\b|\bmm\b|\bkm\b|\bft\b|\bnm\b|\bkg\b|\bg\b|°c|°f|\bdb\b|\bpsi\b|\bpa\b|\bkpa\b|\bmpa\b|\bbar\b|\bmbar\b|\brpm\b|\bmb\b|\bgb\b|\btb\b)/i.test(normalized)) {
    flags.push(createFlag('missing-units', 'Possible missing units', 'high', normalized.match(/\d+(?:\.\d+)?/)?.[0] ?? 'number', 'A numeric value appears without an obvious unit of measure.'));
  }
  if (findMatches(lower, ['high', 'low', 'fast', 'slow']).length > 0 && !/\d/.test(normalized)) {
    flags.push(createFlag('missing-measure', 'Missing measurable quantity', 'high', 'qualitative magnitude term', 'The statement implies a magnitude or performance level without a measurable threshold.'));
  }
  if (!modeMarkers.some((marker) => lower.includes(`${marker} `))) {
    flags.push(createFlag('missing-condition', 'Missing operating condition or mode', 'medium', normalized, 'No explicit operating condition, mode, or applicability qualifier is visible in the statement.'));
  }
  if (/\bnot\b/i.test(normalized)) {
    flags.push(createFlag('negative-phrasing', 'Negative phrasing', 'low', 'not', 'Negative phrasing can complicate verification and may hide the intended positive behavior.'));
  }
  for (const match of findMatches(lower, implementationBiasTerms)) {
    flags.push(createFlag('implementation-bias', 'Possible implementation bias', 'medium', match, 'This term may describe a design choice or implementation solution rather than a requirement need.'));
  }
  for (const match of findMatches(lower, pronounTerms)) {
    flags.push(createFlag('pronoun-reference', 'Possible incomplete reference', 'medium', match, 'This pronoun may not have a sufficiently precise antecedent in a standalone requirement statement.'));
  }
  if (!/^the system shall\b/i.test(normalized)) {
    flags.push(createFlag('canonical-system-shall', 'Canonical requirement form missing', 'medium', normalized, 'Requirement statements should conform to the canonical “The system shall ...” form for consistency and reviewability.'));
  }
  if (!/\bshall\b/i.test(normalized) && measurableVerbs.some((verb) => new RegExp(`\\b${verb}\\b`, 'i').test(normalized))) {
    flags.push(createFlag('statement-form', 'Possible non-requirement wording', 'medium', normalized, 'The statement may read more like an operational description or goal than a formal requirement sentence.'));
  }

  return flags;
}

export function inferCharacteristicFromFlag(code: string): CharacteristicKey {
  if (code.includes('modal') || code === 'statement-form' || code === 'canonical-system-shall') return 'conforming';
  if (code.includes('vague') || code === 'and-or' || code === 'pronoun-reference') return 'unambiguous';
  if (code.includes('measure') || code === 'missing-units') return 'verifiable';
  if (code.includes('condition')) return 'complete';
  if (code.includes('multi-obligation')) return 'singular';
  if (code.includes('implementation')) return 'appropriate';
  return 'correct';
}

export function buildDeterministicFindings(flags: DeterministicFlag[]): RequirementFinding[] {
  return flags.map((flag) => ({
    characteristic: inferCharacteristicFromFlag(flag.code),
    severity: flag.severity,
    issue: flag.label,
    quotedText: flag.matchedText,
    rationale: flag.explanation,
    sourceType: 'deterministic',
  }));
}

export function buildFallbackMissingInformation(text: string, flags: DeterministicFlag[]): MissingInformationItem[] {
  const items: MissingInformationItem[] = [];
  const hasMeasureGap = flags.some((flag) => flag.code === 'missing-measure' || flag.code === 'vague-term');
  const hasUnitsGap = flags.some((flag) => flag.code === 'missing-units');
  const hasConditionGap = flags.some((flag) => flag.code === 'missing-condition');
  const hasModalGap = flags.some((flag) => flag.code === 'modal-should' || flag.code === 'modal-may' || flag.code === 'modal-will');

  if (hasMeasureGap) {
    items.push({
      field: 'measurable threshold',
      whyNeeded: 'A verifiable requirement needs a numeric or otherwise objective success criterion.',
      examplePlaceholder: '[THRESHOLD_VALUE] [UNITS]',
    });
  }

  if (hasUnitsGap) {
    items.push({
      field: 'units of measure',
      whyNeeded: 'A numeric threshold is not verifiable unless its units are explicit.',
      examplePlaceholder: '[UNITS]',
    });
  }

  if (hasConditionGap) {
    items.push({
      field: 'operating condition or mode',
      whyNeeded: 'The statement needs to say when or under what circumstances compliance applies.',
      examplePlaceholder: '[OPERATING_CONDITIONS] / [OPERATING_MODE]',
    });
  }

  if (hasModalGap) {
    items.push({
      field: 'normative verb',
      whyNeeded: 'Requirement statements should use mandatory wording rather than recommendation language.',
      examplePlaceholder: 'shall',
    });
  }

  return items;
}

export function computeConfidence(
  flags: DeterministicFlag[],
  missingInformation: MissingInformationItem[],
  findings: RequirementFinding[],
): RequirementAnalysisConfidence {
  const highSeverityFlags = flags.filter((flag) => flag.severity === 'high').length;
  const lowConfidenceFindings = findings.filter((finding) => finding.rationale.toLowerCase().includes('insufficient context')).length;
  if (highSeverityFlags >= 4 || missingInformation.length >= 4 || lowConfidenceFindings >= 2) {
    return 'low';
  }
  if (highSeverityFlags >= 2 || missingInformation.length >= 2) {
    return 'medium';
  }
  return 'high';
}
