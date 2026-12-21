import { useEffect, useRef, useState } from 'react';
import type { MoveAnalysis } from '../coach/types';
import { TAG_LABEL } from '../coach/types';
import { VERDICT_LABEL } from '../coach/classify';
import { formatEval } from '../engine/uci';
import { explainMove, hint, type CoachResult, type HintContext } from '../ai/coach';
import type { ExplainMoveOutput, HintOutput } from '../ai/prompts';
import { useCoachDeps, useSpeak } from '../settings';
import { Explanation, explanationText } from './Explanation';
import { SpeakButton } from './SpeakButton';

interface Props {
  fen: string;
  analysis: MoveAnalysis | null;
  thinking: boolean;
  /** Returns hint context for the current position (engine-computed), or null when not the player's turn. */
  getHintContext: () => Promise<HintContext | null>;
  canHint: boolean;
  /** A spoken "hint" / "why" from the voice bar; `n` changes on every request. Results are read aloud. */
  voiceRequest?: { command: 'hint' | 'why'; n: number } | null;
}

export function CoachPanel({ fen, analysis, thinking, getHintContext, canHint, voiceRequest }: Props) {
  const deps = useCoachDeps();
  const [why, setWhy] = useState<CoachResult<ExplainMoveOutput> | null>(null);
  const [hintRes, setHintRes] = useState<CoachResult<HintOutput> | null>(null);
  const [busy, setBusy] = useState<'why' | 'hint' | null>(null);

  useEffect(() => {
    setWhy(null);
  }, [analysis?.fenBefore, analysis?.uci]);
  useEffect(() => {
    setHintRes(null);
  }, [fen]);

  const speakText = useSpeak();

  const onWhy = async (aloud = false) => {
    if (!analysis) {
      if (aloud) speakText('Make a move first, then ask why.');
      return;
    }
    setBusy('why');
    try {
      const r = await explainMove(deps, analysis);
      setWhy(r);
      if (aloud) speakText(explanationText(r.value));
    } finally {
      setBusy(null);
    }
  };

  const onHint = async (aloud = false) => {
    setBusy('hint');
    try {
      const ctx = await getHintContext();
      if (!ctx) {
        if (aloud) speakText('Hints are for your turn.');
        return;
      }
      const r = await hint(deps, ctx);
      setHintRes(r);
      if (aloud) speakText(`Hint: ${r.value.hint}`);
    } finally {
      setBusy(null);
    }
  };

  const lastVoice = useRef<number | null>(null);
  useEffect(() => {
    if (!voiceRequest || voiceRequest.n === lastVoice.current) return;
    lastVoice.current = voiceRequest.n;
    void (voiceRequest.command === 'why' ? onWhy(true) : onHint(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceRequest]);

  return (
    <section className="coach" aria-live="polite">
      <div className="coach-verdict">
        {thinking && <span className="muted">Coach is checking your move…</span>}
        {!thinking && !analysis && <span className="muted">Make a move. The coach will grade it with the engine.</span>}
        {!thinking && analysis && (
          <>
            <span className={`badge v-${analysis.verdict}`}>{VERDICT_LABEL[analysis.verdict]}</span>
            <span className="coach-move">{analysis.san}</span>
            <span className="muted">
              {analysis.san.endsWith('#') ? 'Checkmate' : formatEval(analysis.evalAfterWhite)}
              {analysis.cpLoss > 10 && ` · −${(analysis.cpLoss / 100).toFixed(1)}`}
            </span>
            {analysis.verdict !== 'best' && <span className="muted">Best: {analysis.bestSan}</span>}
          </>
        )}
      </div>
      {analysis && analysis.tags.length > 0 && (
        <div className="tags">
          {analysis.tags.map((t) => (
            <span key={t} className="tag">
              {TAG_LABEL[t]}
            </span>
          ))}
        </div>
      )}
      <div className="row">
        <button onClick={() => void onWhy()} disabled={!analysis || thinking || busy !== null}>
          {busy === 'why' ? 'Thinking…' : 'Why?'}
        </button>
        <button onClick={() => void onHint()} disabled={!canHint || busy !== null}>
          {busy === 'hint' ? 'Thinking…' : 'Hint'}
        </button>
      </div>
      {!deps.aiReady && (why || hintRes) && <p className="note">Engine-only text. Add a NanoGPT key in Settings for AI explanations.</p>}
      {hintRes && (
        <div className="card">
          <SpeakButton text={`Hint: ${hintRes.value.hint}`} />
          <strong>Hint:</strong> {hintRes.value.hint}
          <SourceNote r={hintRes} />
        </div>
      )}
      {why && (
        <div className="card">
          <Explanation e={why.value} />
          <SourceNote r={why} />
        </div>
      )}
    </section>
  );
}

export function SourceNote({ r }: { r: CoachResult<unknown> }) {
  return (
    <div className="note">
      {r.source === 'cache' && 'Cached explanation. '}
      {r.source === 'fallback' && r.error && `AI unavailable (${r.error}) Showing engine-only text. `}
      {r.dropped.length > 0 && `Removed ${r.dropped.length} unverified move mention(s). `}
      {r.corrected && 'The AI suggested a different move than the engine; the engine move is shown. '}
    </div>
  );
}
