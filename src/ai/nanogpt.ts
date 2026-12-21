import { AIError, type AIProvider, type CompletionRequest, type ModelInfo } from './provider';

export const NANOGPT_BASE_URL = 'https://api.nano-gpt.com/api/v1';

interface ChatCompletionResponse {
  choices?: { message?: { content?: string | null } }[];
  error?: { message?: string } | string;
}

interface ModelsResponse {
  data?: {
    id: string;
    name?: string;
    context_length?: number;
    pricing?: { prompt?: number; completion?: number; unit?: string };
  }[];
}

/** NanoGPT (OpenAI-compatible) provider. The key is supplied by the user and kept on device. */
export class NanoGptProvider implements AIProvider {
  readonly id = 'nanogpt';

  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly baseUrl: string = NANOGPT_BASE_URL,
  ) {}

  private async request(path: string, init: RequestInit): Promise<Response> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new AIError('You are offline. AI explanations need a connection; the engine still works.', 'offline');
    }
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
    } catch (e) {
      throw new AIError(`Network error talking to NanoGPT: ${(e as Error).message}`, 'network');
    }
    if (res.status === 401 || res.status === 403) {
      throw new AIError('NanoGPT rejected the API key. Check it in Settings.', 'auth', res.status);
    }
    if (!res.ok) {
      let detail = '';
      try {
        const body = (await res.json()) as ChatCompletionResponse;
        detail = typeof body.error === 'string' ? body.error : (body.error?.message ?? '');
      } catch {
        /* ignore */
      }
      throw new AIError(`NanoGPT error ${res.status}${detail ? `: ${detail}` : ''}`, 'http', res.status);
    }
    return res;
  }

  async complete(req: CompletionRequest): Promise<string> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: req.messages,
      max_tokens: req.maxTokens,
      temperature: req.temperature ?? 0.3,
      stream: false,
    };
    if (req.json) body.response_format = { type: 'json_object' };
    const res = await this.request('/chat/completions', { method: 'POST', body: JSON.stringify(body), signal: req.signal });
    const data = (await res.json()) as ChatCompletionResponse;
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.length === 0) {
      throw new AIError('NanoGPT returned an empty response.', 'bad_response');
    }
    return content;
  }

  async listModels(): Promise<ModelInfo[]> {
    const res = await this.request('/models?detailed=true', { method: 'GET' });
    const data = (await res.json()) as ModelsResponse;
    return (data.data ?? []).map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      promptPrice: m.pricing?.prompt,
      completionPrice: m.pricing?.completion,
      contextLength: m.context_length,
    }));
  }

  async testKey(): Promise<{ ok: boolean; message: string }> {
    try {
      const out = await this.complete({
        messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
        maxTokens: 5,
        temperature: 0,
      });
      return { ok: true, message: `Key works with ${this.model} (replied "${out.trim().slice(0, 20)}").` };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }
}
