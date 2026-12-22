import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { db } from './db/db';
import type { PlayerLevel } from './ai/prompts';
import { DEFAULT_MODEL, type AIProvider } from './ai/provider';
import { createProvider } from './ai/factory';
import { explanationCache } from './db/db';
import type { CoachDeps } from './ai/coach';
import { speak } from './voice/voice';
import { SKILLS, type SkillId } from './coach/lesson';
import type { OpponentId } from './opponents/opponents';
import { applyAppearance, type Appearance } from './appearance';

export interface Settings {
  /** NanoGPT key. Stored only in this browser's IndexedDB. */
  apiKey: string;
  model: string;
  modelPrice?: string;
  providerKind: 'nanogpt' | 'mock';
  level: PlayerLevel;
  /** Asked on the first open; null until answered. Sets `level`, the first opponent and when the coach stops the game. */
  playerSkill: SkillId | null;
  /** Opponent chosen in Play. */
  opponentId: OpponentId;
  side: 'w' | 'b' | 'random';
  /** Let the coach stop the game after a serious mistake. */
  coachStops: boolean;
  lichessUser?: string;
  chesscomUser?: string;
  importSource?: 'lichess' | 'chesscom';
  /** Voice coaching: speak the verdict and the engine's reply after each move in Play. */
  speakMoves: boolean;
  /** Voice coaching: show the mic button for spoken moves and commands. */
  voiceInput: boolean;
  voiceRate: number;
  voiceName: string;
  /** Draw the engine's top moves as arrows on every board. */
  showIdeas: boolean;
  /** Light, dark, or whatever the device uses. */
  appearance: Appearance;
}

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: DEFAULT_MODEL,
  providerKind: 'nanogpt',
  level: 'intermediate',
  playerSkill: null,
  opponentId: 'otto',
  side: 'w',
  coachStops: true,
  speakMoves: false,
  voiceInput: false,
  voiceRate: 1,
  voiceName: '',
  showIdeas: false,
  appearance: 'light',
};

/** What answering "How well do you play?" sets. */
export function skillPatch(id: SkillId): Partial<Settings> {
  const s = SKILLS.find((x) => x.id === id)!;
  const opponent: Record<SkillId, OpponentId> = { apprentice: 'pip', amateur: 'otto', regular: 'rafa', expert: 'selma', grandmaster: 'engine' };
  return { playerSkill: id, level: s.level, opponentId: opponent[id] };
}

interface Ctx {
  settings: Settings;
  loaded: boolean;
  update: (patch: Partial<Settings>) => Promise<void>;
}

const SettingsContext = createContext<Ctx | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void db.settings.toArray().then((rows) => {
      const patch: Record<string, unknown> = {};
      for (const r of rows) patch[r.key] = r.value;
      setSettings((s) => ({ ...s, ...(patch as Partial<Settings>) }));
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    if (loaded) applyAppearance(settings.appearance);
  }, [loaded, settings.appearance]);

  const update = useCallback(async (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    await db.settings.bulkPut(Object.entries(patch).map(([key, value]) => ({ key, value })));
  }, []);

  const value = useMemo(() => ({ settings, loaded, update }), [settings, loaded, update]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): Ctx {
  const c = useContext(SettingsContext);
  if (!c) throw new Error('useSettings outside provider');
  return c;
}

/** Coach dependencies for the current settings; provider is null when AI is not configured. */
export function useCoachDeps(): CoachDeps & { aiReady: boolean; aiReason: string | null } {
  const { settings } = useSettings();
  return useMemo(() => {
    let provider: AIProvider | null = null;
    let aiReason: string | null = null;
    try {
      provider = createProvider({ kind: settings.providerKind, apiKey: settings.apiKey, model: settings.model });
    } catch (e) {
      aiReason = (e as Error).message;
    }
    return {
      provider,
      level: settings.level,
      model: settings.providerKind === 'mock' ? 'mock' : settings.model,
      cache: explanationCache,
      aiReady: provider !== null,
      aiReason,
    };
  }, [settings.providerKind, settings.apiKey, settings.model, settings.level]);
}

/** Speaks coach text with the user's voice settings. */
export function useSpeak() {
  const { settings } = useSettings();
  return useCallback(
    (text: string, queue = false) => {
      speak(text, { rate: settings.voiceRate, voiceName: settings.voiceName, queue });
    },
    [settings.voiceRate, settings.voiceName],
  );
}
