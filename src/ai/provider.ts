/**
 * The single AI boundary. UI code never calls fetch for AI directly: it goes through
 * an AIProvider. Bring-your-own-key NanoGPT is one implementation; a server proxy or
 * another vendor can be added later without touching UI code.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionRequest {
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  /** Ask for a JSON object response (provider may ignore if unsupported). */
  json?: boolean;
  signal?: AbortSignal;
}

export interface ModelInfo {
  id: string;
  name: string;
  /** USD per million input tokens, when known. */
  promptPrice?: number;
  /** USD per million output tokens, when known. */
  completionPrice?: number;
  contextLength?: number;
}

export interface AIProvider {
  readonly id: string;
  complete(req: CompletionRequest): Promise<string>;
  listModels(): Promise<ModelInfo[]>;
  testKey(): Promise<{ ok: boolean; message: string }>;
}

export class AIError extends Error {
  constructor(
    message: string,
    readonly kind: 'no_key' | 'offline' | 'auth' | 'http' | 'network' | 'bad_response',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AIError';
  }
}

export interface ProviderConfig {
  kind: 'nanogpt' | 'mock';
  apiKey?: string;
  model?: string;
}

export const DEFAULT_MODEL = 'deepseek-chat';
