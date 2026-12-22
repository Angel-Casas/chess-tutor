/**
 * Journey: the story campaign. A timeline of four acts and eleven chapters through chess history, each told by an
 * AI narrator. Finishing a chapter earns seals and a keepsake, opens the next chapter, and can add the chapter's
 * opening to the player's repertoire.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../db/db';
import { useCoachDeps } from '../settings';
import { SpeakButton } from '../ui/SpeakButton';
import { newLine, placeLine } from '../repertoire/repertoire';
import { OPENINGS } from '../game/openings';
import { ACTS, CHAPTERS, actOf, type Chapter, type Narrator } from './story';
import { chapterState, EMPTY_PROGRESS, nextChapter, recordResult, totalSeals, type CampaignProgress } from './progress';
import { narrate, type NarrationContext, type NarrationKind } from './narrator';
import { ComboTrialView, DuelTrialView, WalkTrialView, type TrialResult } from './Trials';
import type { CoachResult } from '../ai/coach';
import type { Narration } from './narrator';
import './campaign.css';

const KEY = 'campaign';

function useProgress() {
  const [p, setP] = useState<CampaignProgress | null>(null);
  useEffect(() => {
    void db.settings.get(KEY).then((r) => setP((r?.value as CampaignProgress | undefined) ?? EMPTY_PROGRESS));
  }, []);
  const save = useCallback(async (next: CampaignProgress) => {
    setP(next);
    await db.settings.put({ key: KEY, value: next });
  }, []);
  return [p, save] as const;
}

export function CampaignScreen({ act = null }: { act?: string | null }) {
  const [progress, save] = useProgress();
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [open]);
  if (!progress) return <div className="screen">Loading…</div>;
  const chapter = open ? CHAPTERS.find((c) => c.id === open) : null;
  if (chapter)
    return (
      <ChapterView
        key={chapter.id}
        chapter={chapter}
        progress={progress}
        onResult={(seals) => save(recordResult(progress, chapter.id, seals, Date.now()))}
        onExit={() => setOpen(null)}
        onNext={(id) => setOpen(id)}
      />
    );
  return <JourneyMap progress={progress} act={act} onOpen={setOpen} />;
}

// ---- Map ----------------------------------------------------------------------------------------

function Seal({ n }: { n: Narrator }) {
  return (
    <svg className="story-seal" viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="24" r="22" />
      <circle cx="24" cy="24" r="17.5" className="story-seal-inner" />
      <text x="24" y="24" dominantBaseline="central" textAnchor="middle">
        {n.initials}
      </text>
    </svg>
  );
}

function Seals({ n, max = 3, animate = false }: { n: number; max?: number; animate?: boolean }) {
  return (
    <span className={`story-wax${animate ? ' animate' : ''}`} aria-label={`${n} of ${max} seals`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < n ? 'on' : ''} style={{ animationDelay: `${300 + i * 260}ms` }} />
      ))}
    </span>
  );
}

function JourneyMap({ progress, act: startAt, onOpen }: { progress: CampaignProgress; act: string | null; onOpen: (id: string) => void }) {
  const start = useRef<HTMLElement>(null);
  // After the screen's own jump to the top.
  useEffect(() => {
    const t = window.setTimeout(() => start.current?.scrollIntoView({ block: 'start' }));
    return () => window.clearTimeout(t);
  }, []);
  const next = nextChapter(progress);
  const done = CHAPTERS.filter((c) => progress.chapters[c.id]).length;
  const seals = totalSeals(progress);
  return (
    <div className="screen story">
      <header className="story-hero">
        <p className="story-kicker">A journey through five centuries</p>
        <h2>The Long Game</h2>
        <p className="muted">
          Travel from the Valencian court to the machine age. Four narrators, eleven chapters, and every great idea of chess played
          with your own hands.
        </p>
        <div className="story-tally">
          <span>
            <strong>{done}</strong>/{CHAPTERS.length} chapters
          </span>
          <span>
            <strong>{seals}</strong>/{CHAPTERS.length * 3} seals
          </span>
          <span>
            <strong>{done}</strong> keepsakes
          </span>
        </div>
        {next ? (
          <button className="primary wide" onClick={() => onOpen(next.id)}>
            {done === 0 ? 'Begin the journey' : `Continue: ${next.number}. ${next.title}`}
          </button>
        ) : (
          <p className="story-complete">The journey is complete. Replay any chapter to earn more seals.</p>
        )}
      </header>

      {ACTS.map((act) => (
        <section key={act.id} ref={act.id === startAt ? start : undefined} className="story-act">
          <div className="story-act-head">
            <span className="story-numeral">{act.numeral}</span>
            <div>
              <h3>{act.title}</h3>
              <p className="muted small">
                {act.years} · told by <strong>{act.narrator.name}</strong> · {act.narrator.role}
              </p>
            </div>
            <Seal n={act.narrator} />
          </div>
          <ol className="story-line">
            {CHAPTERS.filter((c) => c.act === act.id).map((c) => {
              const state = chapterState(progress, c.id);
              const isNext = next?.id === c.id;
              return (
                <li key={c.id} className={`story-stop ${state}${isNext ? ' next' : ''}`}>
                  <span className="story-year">{c.year}</span>
                  <span className="story-node" aria-hidden />
                  <button className="story-stop-btn" disabled={state === 'locked'} onClick={() => onOpen(c.id)}>
                    <span className="story-stop-title">
                      {c.number}. {state === 'locked' ? 'Locked chapter' : c.title}
                    </span>
                    <span className="muted small">
                      {c.place}
                      {state !== 'locked' && <> · {c.trial.kind === 'walk' ? 'Learn the opening' : c.trial.kind === 'combo' ? 'Find the combination' : 'Duel the engine'}</>}
                      {c.unlocks && state !== 'locked' && <> · unlocks {c.unlocks}</>}
                    </span>
                    {state === 'done' && <Seals n={progress.chapters[c.id]!.seals} />}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <section className="story-cabinet">
        <h3>Cabinet of keepsakes</h3>
        <p className="muted small">One for every chapter you finish.</p>
        <ul>
          {CHAPTERS.map((c) =>
            progress.chapters[c.id] ? (
              <li key={c.id}>
                <strong>{c.keepsake.name}</strong>
                <span className="muted small">{c.keepsake.line}</span>
              </li>
            ) : (
              <li key={c.id} className="empty">
                <strong>?</strong>
                <span className="muted small">Chapter {c.number}</span>
              </li>
            ),
          )}
        </ul>
      </section>
    </div>
  );
}

// ---- Chapter ------------------------------------------------------------------------------------

function useNarration(chapter: Chapter, kind: NarrationKind, ctx: NarrationContext | null) {
  const deps = useCoachDeps();
  const [r, setR] = useState<CoachResult<Narration> | null>(null);
  const ctxKey = JSON.stringify(ctx);
  useEffect(() => {
    if (!ctx) return;
    let live = true;
    setR(null);
    void narrate(deps, chapter, kind, ctx).then((x) => live && setR(x));
    return () => {
      live = false;
    };
    // ctxKey stands in for ctx, which is a new object on every render.
  }, [deps, chapter, kind, ctxKey]);
  return r;
}

function NarratorCard({ chapter, r, fallback }: { chapter: Chapter; r: CoachResult<Narration> | null; fallback: string }) {
  const n = actOf(chapter).narrator;
  const text = r?.value.text ?? null;
  return (
    <figure className="story-narrator">
      <div className="story-narrator-head">
        <Seal n={n} />
        <figcaption>
          <strong>{n.name}</strong>
          <span className="muted small">{n.role}</span>
        </figcaption>
        {text && <SpeakButton text={text} label={`Hear ${n.name}`} />}
      </div>
      {text ? (
        <blockquote className="story-text">{text}</blockquote>
      ) : (
        <blockquote className="story-text loading" aria-busy>
          {fallback}
        </blockquote>
      )}
      {r?.source === 'fallback' && r.error && r.error !== 'No AI provider configured.' && <p className="note">The narrator is offline ({r.error}). Reading from the chapter book.</p>}
    </figure>
  );
}

type Phase = 'intro' | 'trial' | 'outro';

function ChapterView({
  chapter,
  progress,
  onResult,
  onExit,
  onNext,
}: {
  chapter: Chapter;
  progress: CampaignProgress;
  onResult: (seals: number) => Promise<void>;
  onExit: () => void;
  onNext: (id: string) => void;
}) {
  const [phase, setPhase] = useState<Phase>('intro');
  const [result, setResult] = useState<TrialResult | null>(null);
  const [run, setRun] = useState(0);
  const intro = useNarration(chapter, 'intro', {});
  const act = actOf(chapter);

  const complete = useCallback(
    (r: TrialResult) => {
      setResult(r);
      setPhase('outro');
      void onResult(r.seals);
    },
    [onResult],
  );

  return (
    <div className="screen story chapter">
      <div className="row space story-chapter-top">
        <button onClick={onExit}>All chapters</button>
        <span className="muted small">
          Act {act.numeral} · Chapter {chapter.number} of {CHAPTERS.length}
        </span>
      </div>
      <header className="story-chapter-head">
        <p className="story-kicker">
          {chapter.place}, {chapter.year}
        </p>
        <h2>{chapter.title}</h2>
      </header>

      {phase === 'intro' && (
        <>
          <NarratorCard chapter={chapter} r={intro} fallback={chapter.intro} />
          <p className="story-lesson">
            <span className="learn-step">The idea</span>
            {chapter.lesson}
          </p>
          <button className="primary wide" onClick={() => setPhase('trial')}>
            {chapter.trial.kind === 'walk' ? 'Take your seat' : chapter.trial.kind === 'combo' ? 'Watch the game' : 'Accept the challenge'}
          </button>
        </>
      )}

      {phase === 'trial' && chapter.trial.kind === 'walk' && <WalkTrialView key={run} chapter={chapter} trial={chapter.trial} onComplete={complete} />}
      {phase === 'trial' && chapter.trial.kind === 'combo' && <ComboTrialView key={run} chapter={chapter} trial={chapter.trial} onComplete={complete} />}
      {phase === 'trial' && chapter.trial.kind === 'duel' && <DuelTrialView key={run} chapter={chapter} trial={chapter.trial} onComplete={complete} />}

      {phase === 'outro' && result && (
        <Outro
          chapter={chapter}
          result={result}
          progress={progress}
          onReplay={() => {
            setResult(null);
            setRun((x) => x + 1);
            setPhase('trial');
          }}
          onExit={onExit}
          onNext={onNext}
        />
      )}
    </div>
  );
}

function Outro({
  chapter,
  result,
  progress,
  onReplay,
  onExit,
  onNext,
}: {
  chapter: Chapter;
  result: TrialResult;
  progress: CampaignProgress;
  onReplay: () => void;
  onExit: () => void;
  onNext: (id: string) => void;
}) {
  const outro = useNarration(chapter, 'outro', { performance: result.performance });
  const idx = CHAPTERS.findIndex((c) => c.id === chapter.id);
  const next = CHAPTERS[idx + 1];
  const best = Math.max(result.seals, progress.chapters[chapter.id]?.seals ?? 0);
  return (
    <div className="story-outro">
      <div className="story-result">
        <Seals n={result.seals} animate />
        <p className="muted small">
          {result.seals === 3 ? 'Flawless.' : result.seals === 2 ? 'Well done. One more seal is waiting for a cleaner run.' : 'Chapter complete. Replay it for more seals.'}
          {best > result.seals && ` Your best is still ${best}.`}
        </p>
      </div>
      <NarratorCard chapter={chapter} r={outro} fallback={chapter.outro} />
      <div className="story-keepsake">
        <span className="learn-step">Keepsake</span>
        <strong>{chapter.keepsake.name}</strong>
        <span className="muted small">{chapter.keepsake.line}</span>
      </div>
      {chapter.trial.kind === 'walk' && <AddToRepertoire chapter={chapter} />}
      <div className="row">
        {next ? (
          <button className="primary grow" onClick={() => onNext(next.id)}>
            Next: {next.title}
          </button>
        ) : (
          <button className="primary grow" onClick={onExit}>
            Back to the journey
          </button>
        )}
        <button onClick={onReplay}>Replay</button>
      </div>
      {!next && <p className="story-complete">You have walked five centuries of chess. The journey is complete.</p>}
    </div>
  );
}

/** Walk chapters unlock their opening: one tap adds it to the repertoire, where Openings trains it with spaced review. */
function AddToRepertoire({ chapter }: { chapter: Chapter }) {
  const [msg, setMsg] = useState<string | null>(null);
  if (chapter.trial.kind !== 'walk') return null;
  const t = chapter.trial;
  const add = async () => {
    const lines = await db.repertoire.toArray();
    const place = placeLine(lines, t.side, t.moves);
    if (place.kind === 'duplicate') {
      setMsg('Already in your repertoire.');
      return;
    }
    const now = Date.now();
    const name = OPENINGS.find((o) => o.name === t.opening)?.name ?? t.opening;
    const replaced = place.kind === 'extends' ? lines.find((l) => l.id === place.lineId) : undefined;
    const line = replaced
      ? { ...replaced, name, moves: t.moves, due: Math.min(replaced.due, now) }
      : newLine(`rep_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`, t.side, name, t.moves, now, []);
    await db.repertoire.put(line);
    setMsg(`Added to your ${t.side === 'w' ? 'White' : 'Black'} repertoire. You can train it under Learn, Openings.`);
  };
  return (
    <div className="story-unlock">
      <p>
        <span className="learn-step">Unlocked</span> <strong>{t.opening}</strong>
      </p>
      {msg ? <p className="ok small">{msg}</p> : <button onClick={() => void add()}>Add it to my repertoire</button>}
    </div>
  );
}
