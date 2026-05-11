import OpenAI from 'openai';
import type {
  AIProvider,
  CompletionRequest,
  CompletionResponse,
  ContentBlock,
  StreamEvent,
  TokenUsage,
  ToolChoice,
  ToolDefinition,
} from '../types';

type OpenAIProviderOptions = {
  apiKey?: string;
  accessToken?: string;
  baseURL?: string;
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

function toTokenUsage(usage: any): TokenUsage {
  const input = usage?.input_tokens ?? 0;
  const output = usage?.output_tokens ?? 0;
  const reasoning = usage?.output_tokens_details?.reasoning_tokens ?? 0;
  const cacheRead = usage?.input_tokens_details?.cached_tokens ?? 0;
  const total = usage?.total_tokens ?? input + output + reasoning + cacheRead;

  return {
    input,
    output,
    reasoning,
    cacheCreation: 0,
    cacheRead,
    total,
  };
}

function mapToolChoice(toolChoice: ToolChoice | undefined): any {
  if (!toolChoice || toolChoice.type === 'auto') {
    return 'auto';
  }

  if (toolChoice.type === 'none') {
    return 'none';
  }

  if (toolChoice.type === 'any') {
    return 'required';
  }

  return {
    type: 'function',
    name: toolChoice.name,
  };
}

function mapTools(tools: ToolDefinition[] | undefined) {
  if (!tools || tools.length === 0) {
    return undefined;
  }

  return tools.map((tool) => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    strict: tool.strict ?? true,
    parameters: tool.inputSchema,
  }));
}

function mapReasoning(request: CompletionRequest) {
  if (!request.thinking?.enabled) {
    return undefined;
  }

  const budgetTokens = request.thinking.budgetTokens ?? 0;

  return {
    effort: budgetTokens >= 8000 ? 'high' : budgetTokens >= 3000 ? 'medium' : 'low',
    summary: 'detailed',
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

function mapInputMessages(request: CompletionRequest) {
  const systemBlocks = request.system
    ? [
        {
          role: 'system',
          content: flattenContent(request.system),
        },
      ]
    : [];

  return [
    ...systemBlocks,
    ...request.messages.map((message) => ({
      role: message.role === 'tool' ? 'user' : message.role,
      content: flattenContent(message.content),
    })),
  ];
}

function mapResponseOutput(output: any[] | undefined): ContentBlock[] {
  if (!output || output.length === 0) {
    return [];
  }

  const blocks: ContentBlock[] = [];

  for (const item of output) {
    if (item.type === 'message') {
      for (const contentItem of item.content ?? []) {
        if (contentItem.type === 'output_text') {
          blocks.push({
            type: 'text',
            text: contentItem.text,
          });
        }
      }
      continue;
    }

    if (item.type === 'reasoning') {
      const summaryText = Array.isArray(item.summary)
        ? item.summary
            .map((summaryItem: any) => (summaryItem.type === 'summary_text' ? summaryItem.text : ''))
            .filter(Boolean)
            .join('\n')
        : '';

      blocks.push({
        type: 'thinking',
        thinking: summaryText,
        encryptedContent: item.encrypted_content ?? null,
        status: item.status,
      });
      continue;
    }

    if (item.type === 'function_call') {
      let parsedArguments: Record<string, unknown> = {};

      try {
        parsedArguments = item.arguments ? JSON.parse(item.arguments) : {};
      } catch {
        parsedArguments = {};
      }

      blocks.push({
        type: 'tool_use',
        id: item.call_id ?? item.id,
        name: item.name,
        input: parsedArguments,
      });
    }
  }

  return blocks;
}

function createParams(request: CompletionRequest) {
  return {
    model: request.model,
    input: mapInputMessages(request),
    max_output_tokens: request.maxTokens,
    temperature: request.temperature,
    top_p: request.topP,
    stop: request.stopSequences,
    metadata: request.metadata,
    tools: mapTools(request.tools),
    tool_choice: mapToolChoice(request.toolChoice),
    reasoning: mapReasoning(request),
  };
}

export class OpenAIProvider implements AIProvider {
  private readonly client: OpenAI;
  private readonly usesCodexBackend: boolean;

  constructor(options: OpenAIProviderOptions = {}) {
    this.usesCodexBackend = Boolean(options.accessToken);

    if (options.accessToken) {
      this.client = new OpenAI({
        apiKey: options.accessToken,
        baseURL: options.baseURL ?? 'http://localhost:10531/v1',
      });
      return;
    }

    this.client = new OpenAI({
      apiKey: options.apiKey ?? process.env.OPENAI_API_KEY,
      baseURL: options.baseURL,
    });
  }

  async complete(request: CompletionRequest): Promise<CompletionResponse> {
    const response = await this.client.responses.create(
      createParams({
        ...request,
        model: this.usesCodexBackend ? 'gpt-5.4' : request.model,
      }) as any,
    );

    return {
      id: response.id,
      model: response.model,
      role: 'assistant',
      content: mapResponseOutput((response as any).output),
      stopReason: (response as any).status ?? null,
      usage: toTokenUsage((response as any).usage),
    };
  }

  async *stream(request: CompletionRequest): AsyncIterable<StreamEvent> {
    const stream = (await this.client.responses.create({
      ...(createParams({
        ...request,
        model: this.usesCodexBackend ? 'gpt-5.4' : request.model,
      }) as any),
      stream: true,
    })) as unknown as AsyncIterable<any>;

    let messageId = '';
    let model = request.model;
    let usage = emptyUsage();
    let textBlockStarted = false;
    let reasoningBlockStarted = false;
    let toolBlockStarted = false;

    for await (const event of stream) {
      switch (event.type) {
        case 'response.created': {
          messageId = event.response?.id ?? '';
          model = event.response?.model ?? model;
          yield {
            type: 'message_start',
            messageId,
            model,
          };
          break;
        }
        case 'response.output_text.delta': {
          if (!textBlockStarted) {
            textBlockStarted = true;
            yield {
              type: 'content_block_start',
              index: 0,
              block: { type: 'text', text: '' },
            };
          }

          yield {
            type: 'content_block_delta',
            index: 0,
            delta: {
              type: 'text_delta',
              text: event.delta ?? '',
            },
          };
          break;
        }
        case 'response.output_text.done': {
          if (textBlockStarted) {
            yield {
              type: 'content_block_stop',
              index: 0,
            };
          }
          break;
        }
        case 'response.reasoning_summary_text.delta':
        case 'response.reasoning_text.delta': {
          if (!reasoningBlockStarted) {
            reasoningBlockStarted = true;
            yield {
              type: 'content_block_start',
              index: 1,
              block: { type: 'thinking', thinking: '' },
            };
          }

          yield {
            type: 'content_block_delta',
            index: 1,
            delta: {
              type: 'thinking_delta',
              thinking: event.delta ?? '',
            },
          };
          break;
        }
        case 'response.reasoning_summary_text.done':
        case 'response.reasoning_text.done': {
          if (reasoningBlockStarted) {
            yield {
              type: 'content_block_stop',
              index: 1,
            };
          }
          break;
        }
        case 'response.function_call_arguments.delta': {
          if (!toolBlockStarted) {
            toolBlockStarted = true;
            yield {
              type: 'content_block_start',
              index: 2,
              block: {
                type: 'tool_use',
                id: event.item_id ?? event.output_index ?? 'tool-call',
                name: event.name ?? 'tool',
                input: {},
              },
            };
          }

          yield {
            type: 'content_block_delta',
            index: 2,
            delta: {
              type: 'tool_input_delta',
              partialJson: event.delta ?? '',
            },
          };
          break;
        }
        case 'response.function_call_arguments.done': {
          if (toolBlockStarted) {
            yield {
              type: 'content_block_stop',
              index: 2,
            };
          }
          break;
        }
        case 'response.completed': {
          usage = toTokenUsage(event.response?.usage);
          yield {
            type: 'message_delta',
            stopReason: event.response?.status ?? null,
            usage,
          };
          yield {
            type: 'message_stop',
            usage,
          };
          break;
        }
        case 'error': {
          yield {
            type: 'error',
            error: event.error?.message ?? 'OpenAI streaming error',
          };
          break;
        }
      }
    }
  }
}
