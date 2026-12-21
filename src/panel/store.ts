/** The panel keeps its own settings and judge record in the shared key/value settings table. */
import { db } from '../db/db';
import { EMPTY_STATS, type JudgeStats } from './debate';

const STATS_KEY = 'panel.stats';
const MODELS_KEY = 'panel.models';

export async function loadStats(): Promise<JudgeStats> {
  const r = await db.settings.get(STATS_KEY);
  return { ...EMPTY_STATS, ...((r?.value as Partial<JudgeStats> | undefined) ?? {}) };
}

export async function saveStats(s: JudgeStats): Promise<void> {
  await db.settings.put({ key: STATS_KEY, value: s });
}

export async function loadPanelModels(): Promise<[string, string] | null> {
  const r = await db.settings.get(MODELS_KEY);
  const v = r?.value;
  return Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string' && x) ? (v as [string, string]) : null;
}

export async function savePanelModels(m: [string, string]): Promise<void> {
  await db.settings.put({ key: MODELS_KEY, value: m });
}

/** A second tutor from a different model family than the first, from what the key can reach. */
export function suggestRival(first: string, available: string[]): string | null {
  const family = (id: string) => (/claude/i.test(id) ? 'claude' : /gpt|^o\d|openai/i.test(id) ? 'openai' : /gemini/i.test(id) ? 'gemini' : /deepseek/i.test(id) ? 'deepseek' : /qwen/i.test(id) ? 'qwen' : /llama/i.test(id) ? 'llama' : id);
  const mine = family(first);
  const prefs = [/gpt-4o-mini$/i, /claude.*haiku/i, /gemini.*flash/i, /qwen.*(plus|max|235b)/i, /llama.*70b/i, /gpt-4\.1-mini/i, /mistral/i];
  for (const re of prefs) {
    const hit = available.find((id) => re.test(id) && family(id) !== mine);
    if (hit) return hit;
  }
  return available.find((id) => family(id) !== mine) ?? null;
}
