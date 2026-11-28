import type { SupportedLocale } from "@/lib/format/inr";

export type LlmRole = "system" | "user" | "assistant" | "tool";

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmMessage {
  role: LlmRole;
  content: string;
  toolCallId?: string;
  toolCalls?: LlmToolCall[];
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export interface LlmCompletionRequest {
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  locale: SupportedLocale;
  temperature?: number;
}

export interface LlmCompletionResponse {
  provider: string;
  model: string;
  text: string;
  toolCalls: LlmToolCall[];
}

export interface LlmProviderAdapter {
  readonly name: string;
  complete(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
}
