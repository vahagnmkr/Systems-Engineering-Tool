export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export type TextContentBlock = {
  type: 'text';
  text: string;
};

export type ThinkingContentBlock = {
  type: 'thinking';
  thinking: string;
  signature?: string;
  encryptedContent?: string | null;
  status?: 'in_progress' | 'completed' | 'incomplete';
};

export type RedactedThinkingContentBlock = {
  type: 'redacted_thinking';
  data: string;
};

export type ToolUseContentBlock = {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
};

export type ToolResultContentBlock = {
  type: 'tool_result';
  toolUseId: string;
  content: string | ContentBlock[];
  isError?: boolean;
};

export type ContentBlock =
  | TextContentBlock
  | ThinkingContentBlock
  | RedactedThinkingContentBlock
  | ToolUseContentBlock
  | ToolResultContentBlock;

export type CompletionMessage = {
  role: MessageRole;
  content: string | ContentBlock[];
};

export type ToolDefinition = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  strict?: boolean;
};

export type ToolChoice =
  | { type: 'auto' }
  | { type: 'none' }
  | { type: 'any' }
  | { type: 'tool'; name: string };

export type TokenUsage = {
  input: number;
  output: number;
  reasoning: number;
  cacheCreation: number;
  cacheRead: number;
  total: number;
};

export type CompletionRequest = {
  model: string;
  messages: CompletionMessage[];
  system?: string | ContentBlock[];
  maxTokens: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  tools?: ToolDefinition[];
  toolChoice?: ToolChoice;
  metadata?: Record<string, string>;
  thinking?: {
    enabled: boolean;
    budgetTokens?: number;
  };
};

export type CompletionResponse = {
  id: string;
  model: string;
  role: 'assistant';
  content: ContentBlock[];
  stopReason: string | null;
  usage: TokenUsage;
};

export type StreamEvent =
  | {
      type: 'message_start';
      messageId: string;
      model: string;
    }
  | {
      type: 'content_block_start';
      index: number;
      block: ContentBlock;
    }
  | {
      type: 'content_block_delta';
      index: number;
      delta:
        | { type: 'text_delta'; text: string }
        | { type: 'thinking_delta'; thinking: string }
        | { type: 'tool_input_delta'; partialJson: string };
    }
  | {
      type: 'content_block_stop';
      index: number;
    }
  | {
      type: 'message_delta';
      stopReason: string | null;
      usage: Partial<TokenUsage>;
    }
  | {
      type: 'message_stop';
      usage: TokenUsage;
    }
  | {
      type: 'error';
      error: string;
    };

export interface AIProvider {
  complete(request: CompletionRequest): Promise<CompletionResponse>;
  stream(request: CompletionRequest): AsyncIterable<StreamEvent>;
}
