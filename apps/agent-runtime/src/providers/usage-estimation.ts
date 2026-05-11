import { TokenUsageTracker } from './usage-tracker';
import type { BillableModelId } from './usage-tracker';

function estimateTokensFromText(text: string) {
  const normalized = text.trim();
  if (!normalized) {
    return 0;
  }

  return Math.max(1, Math.ceil(normalized.length / 4));
}

export function estimateUsageSnapshot(input: {
  model: BillableModelId;
  systemPrompt?: string | null;
  userMessage: string;
  outputText?: string | null;
}) {
  const tracker = new TokenUsageTracker();
  tracker.record({
    input:
      estimateTokensFromText(input.systemPrompt ?? '') +
      estimateTokensFromText(input.userMessage),
    output: estimateTokensFromText(input.outputText ?? ''),
  });

  return tracker.snapshot(input.model);
}
