import {
  googleTokenRates,
  openAiTokenRates,
  type GoogleModelId,
  type OpenAIModelId,
  type TokenRate,
} from './models';
import type { TokenUsage } from './types';

export type UsageSnapshot = {
  usage: TokenUsage;
  estimatedCostUsd: number;
};

export type BillableModelId = OpenAIModelId | GoogleModelId;

function emptyUsage(): TokenUsage {
  return {
    input: 0,
    output: 0,
    reasoning: 0,
    cacheCreation: 0,
    cacheRead: 0,
    total: 0,
  };
}

function getDefaultRates(model: BillableModelId): TokenRate {
  if (model in openAiTokenRates) {
    return openAiTokenRates[model as OpenAIModelId];
  }

  return googleTokenRates[model as GoogleModelId];
}

export class TokenUsageTracker {
  private readonly totals: TokenUsage = emptyUsage();

  record(usage: Partial<TokenUsage>) {
    this.totals.input += usage.input ?? 0;
    this.totals.output += usage.output ?? 0;
    this.totals.reasoning += usage.reasoning ?? 0;
    this.totals.cacheCreation += usage.cacheCreation ?? 0;
    this.totals.cacheRead += usage.cacheRead ?? 0;
    this.totals.total =
      this.totals.input +
      this.totals.output +
      this.totals.reasoning +
      this.totals.cacheCreation +
      this.totals.cacheRead;
  }

  getTotals(): TokenUsage {
    return { ...this.totals };
  }

  getEstimatedCost(model: BillableModelId, rates?: Partial<TokenRate>) {
    const selectedRates = {
      ...getDefaultRates(model),
      ...rates,
    };

    return (
      (this.totals.input / 1_000_000) * selectedRates.inputPerMillionUsd +
      (this.totals.output / 1_000_000) * selectedRates.outputPerMillionUsd +
      (this.totals.reasoning / 1_000_000) * selectedRates.reasoningPerMillionUsd +
      (this.totals.cacheCreation / 1_000_000) * selectedRates.cacheCreationPerMillionUsd +
      (this.totals.cacheRead / 1_000_000) * selectedRates.cacheReadPerMillionUsd
    );
  }

  snapshot(model: BillableModelId): UsageSnapshot {
    return {
      usage: this.getTotals(),
      estimatedCostUsd: this.getEstimatedCost(model),
    };
  }

  reset() {
    const cleared = emptyUsage();
    this.totals.input = cleared.input;
    this.totals.output = cleared.output;
    this.totals.reasoning = cleared.reasoning;
    this.totals.cacheCreation = cleared.cacheCreation;
    this.totals.cacheRead = cleared.cacheRead;
    this.totals.total = cleared.total;
  }
}

export function snapshotUsage(model: BillableModelId, usage: Partial<TokenUsage>) {
  const tracker = new TokenUsageTracker();
  tracker.record(usage);
  return tracker.snapshot(model);
}
