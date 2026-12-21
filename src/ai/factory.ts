import { MockProvider } from './mock';
import { NanoGptProvider } from './nanogpt';
import { AIError, DEFAULT_MODEL, type AIProvider, type ProviderConfig } from './provider';

export function createProvider(cfg: ProviderConfig): AIProvider {
  if (cfg.kind === 'mock') return new MockProvider();
  if (!cfg.apiKey) throw new AIError('Add your NanoGPT API key in Settings to use the AI coach.', 'no_key');
  return new NanoGptProvider(cfg.apiKey, cfg.model || DEFAULT_MODEL);
}
