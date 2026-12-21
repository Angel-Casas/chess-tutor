/**
 * Browser speech: text-to-speech through speechSynthesis (device voices, usually offline)
 * and push-to-talk recognition through SpeechRecognition where the browser has it.
 * No dependencies; every feature degrades to "not available" when the API is missing.
 */
import { useEffect, useState } from 'react';
import { textToSpeech } from './speech';

export interface SpeakOptions {
  rate?: number;
  voiceName?: string;
  /** Queue after what is already speaking instead of interrupting it. */
  queue?: boolean;
}

let lastSpoken = '';

export const ttsSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Speaks coach text; chess notation is turned into words first. */
export function speak(text: string, opts: SpeakOptions = {}): void {
  if (!ttsSupported() || !text.trim()) return;
  const synth = window.speechSynthesis;
  if (!opts.queue) synth.cancel();
  const spoken = textToSpeech(text);
  const u = new SpeechSynthesisUtterance(spoken);
  u.rate = opts.rate ?? 1;
  u.lang = 'en-US';
  if (opts.voiceName) {
    const v = synth.getVoices().find((x) => x.name === opts.voiceName);
    if (v) {
      u.voice = v;
      u.lang = v.lang;
    }
  }
  lastSpoken = text;
  synth.speak(u);
}

export function repeatLast(opts: SpeakOptions = {}): void {
  if (lastSpoken) speak(lastSpoken, opts);
}

export function stopSpeaking(): void {
  if (ttsSupported()) window.speechSynthesis.cancel();
}

/** English voices on this device (the list loads asynchronously in some browsers). */
export function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!ttsSupported()) return;
    const load = () => setVoices(window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en')));
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  return voices;
}

/** Tracks whether the synthesizer is talking, for stop buttons. */
export function useSpeaking(): boolean {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!ttsSupported()) return;
    const id = window.setInterval(() => setSpeaking(window.speechSynthesis.speaking), 250);
    return () => window.clearInterval(id);
  }, []);
  return speaking;
}

// ---- Recognition ---------------------------------------------------------------------------

interface RecognitionAlt {
  transcript: string;
}
interface RecognitionEventLike {
  results: ArrayLike<ArrayLike<RecognitionAlt>>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const recognitionSupported = () => recognitionCtor() !== null;

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Microphone access was blocked. Allow it in your browser settings to use voice moves.',
  'service-not-allowed': 'Speech recognition is not allowed in this browser.',
  'no-speech': "I didn't hear anything. Tap the mic and try again.",
  network: 'Speech recognition needs a connection in this browser.',
  'audio-capture': 'No microphone was found.',
};

export class ListenError extends Error {}

let active: Recognition | null = null;

/** Listens for one phrase; resolves with the recognizer's alternatives, best first. */
export function listenOnce(): Promise<string[]> {
  const Ctor = recognitionCtor();
  if (!Ctor) return Promise.reject(new ListenError('Voice input is not supported in this browser.'));
  active?.abort();
  return new Promise((resolve, reject) => {
    const rec = new Ctor();
    active = rec;
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 5;
    let done = false;
    rec.onresult = (e) => {
      done = true;
      const first = e.results[0];
      const alts: string[] = [];
      if (first) for (let i = 0; i < first.length; i++) alts.push(first[i]!.transcript.trim());
      resolve(alts.filter(Boolean));
    };
    rec.onerror = (e) => {
      done = true;
      if (e.error === 'aborted') resolve([]);
      else reject(new ListenError(ERROR_TEXT[e.error] ?? `Voice input failed (${e.error}).`));
    };
    rec.onend = () => {
      if (active === rec) active = null;
      if (!done) resolve([]);
    };
    try {
      rec.start();
    } catch (err) {
      reject(new ListenError((err as Error).message));
    }
  });
}

export function stopListening(): void {
  active?.abort();
  active = null;
}
