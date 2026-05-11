import crypto from 'node:crypto';
import type {
  AIProvider,
  CompletionRequest,
  CompletionResponse,
  ContentBlock,
  StreamEvent,
  TokenUsage,
} from '../types';
import { getGoogleProviderCredentialState } from './oauth';

type GoogleProviderOptions = {
  accessToken?: string;
  projectId?: string;
  location?: string;
};

type GeminiPart = { text: string };
type GeminiContent = {
  role: 'user' | 'model';
  parts: GeminiPart[];
};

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

function flattenContent(content: string | ContentBlock[]): string {
  if (typeof content === 'string') {
    return content;
  }

  return content
    .map((block) => {
      switch (block.type) {
        case 'text':
          return block.text;
        case 'thinking':
          return block.thinking;
        case 'redacted_thinking':
          return '[redacted thinking]';
        case 'tool_use':
          return `Tool ${block.name} called with ${JSON.stringify(block.input)}`;
        case 'tool_result':
          return typeof block.content === 'string' ? block.content : flattenContent(block.content);
      }
    })
    .join('\n');
}

function mapContents(request: CompletionRequest): GeminiContent[] {
  return request.messages.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: flattenContent(message.content) }],
  }));
}

function toUsage(payload: any): TokenUsage {
  const input = payload?.promptTokenCount ?? 0;
  const output = payload?.candidatesTokenCount ?? 0;
  const total = payload?.totalTokenCount ?? input + output;

  return {
    input,
    output,
    reasoning: 0,
    cacheCreation: payload?.cachedContentTokenCount ?? 0,
    cacheRead: 0,
    total,
  };
}

function extractText(response: any): string {
  const parts = response?.candidates?.[0]?.content?.parts;

  if (!Array.isArray(parts)) {
    return '';
  }

  return parts
    .map((part: { text?: unknown }) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('');
}

export class GoogleProvider implements AIProvider {
  private readonly accessToken?: string;
  private readonly projectId?: string;
  private readonly location: string;

  constructor(options: GoogleProviderOptions = {}) {
    this.accessToken = options.accessToken;
    this.projectId = options.projectId ?? process.env.GOOGLE_GEMINI_PROJECT_ID;
    this.location = options.location ?? process.env.GOOGLE_GEMINI_LOCATION ?? 'us-central1';
  }

  private async generate(request: CompletionRequest) {
    if (!this.accessToken) {
      throw new Error('No Google OAuth access token configured');
    }

    if (!this.projectId) {
      throw new Error('No Google project id configured for Gemini/Vertex execution');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
      'x-goog-user-project': this.projectId,
    };

    const response = await fetch(
      `https://${this.location}-aiplatform.googleapis.com/v1/projects/${this.projectId}/locations/${this.location}/publishers/google/models/${request.model}:generateContent`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          systemInstruction: request.system
            ? {
                parts: [{ text: flattenContent(request.system) }],
              }
            : undefined,
          contents: mapContents(request),
          generationConfig: {
            temperature: request.temperature,
            topP: request.topP,
            maxOutputTokens: request.maxTokens,
            stopSequences: request.stopSequences,
          },
        }),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Gemini request failed: ${response.status} ${errorText}`);
    }

    return (await response.json()) as any;
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const response: any = await this.generate(request);
    const text = extractText(response);

    return {
      id: crypto.randomUUID(),
      model: request.model,
      role: 'assistant',
      content: text ? [{ type: 'text', text }] : [],
      stopReason: response?.candidates?.[0]?.finishReason ?? null,
      usage: toUsage(response?.usageMetadata),
    };
  }

  async *stream(request: CompletionRequest): AsyncIterable<StreamEvent> {
    const messageId = crypto.randomUUID();
    yield { type: 'message_start', messageId, model: request.model };

    const response = await this.complete(request);
    const text = response.content[0]?.type === 'text' ? response.content[0].text : '';

    yield {
      type: 'content_block_start',
      index: 0,
      block: { type: 'text', text: '' },
    };
    yield {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    };
    yield { type: 'content_block_stop', index: 0 };
    yield { type: 'message_delta', stopReason: response.stopReason, usage: response.usage };
    yield { type: 'message_stop', usage: response.usage };
  }
}

export async function analyzeWithGemini(params: {
  systemPrompt: string;
  userMessage: string;
  userId: string;
}): Promise<string> {
  const credentialState = await getGoogleProviderCredentialState(params.userId);

  if (!credentialState?.accessToken) {
    throw new Error('No stored Google OAuth access token found for user');
  }

  const provider = new GoogleProvider({ accessToken: credentialState.accessToken });
  const response = await provider.complete({
    model: 'gemini-2.5-pro',
    system: params.systemPrompt,
    messages: [{ role: 'user', content: params.userMessage }],
    maxTokens: 1600,
    temperature: 0.2,
  });

  const text = response.content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('')
    .trim();

  if (!text) {
    throw new Error('Gemini returned an empty response');
  }

  return text;
}
