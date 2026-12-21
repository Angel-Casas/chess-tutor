/**
 * The Panel: two AI tutors argue for two different moves, the player rules, and the engine
 * settles the case. Cases come from the player's own mistakes or from classic opening positions.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { BOARD, ARROW, HL } from './theme';
import { BoardArrows, type BoardArrow } from './BoardArrows';
import { SpeakButton } from './SpeakButton';
import { useSettings } from '../settings';
import { createProvider } from '../ai/factory';
import type { AIProvider, CompletionRequest } from '../ai/provider';
import { formatEval } from '../engine/uci';
import { VERDICT_LABEL } from '../coach/classify';
import { tryMove } from '../game/chessUtil';
import {
  allowedFor,
  correctRuling,
  demoTurn,
  fallbackOpening,
  fallbackRebuttal,
  gapOf,
  openingPrompt,
  prettyModel,
  questionPrompt,
  rankFor,
  rebuttalPrompt,
  recordRuling,
  runDebateTurn,
  validateOpening,
  validateText,
  weakerVerdict,
  EMPTY_STATS,
  type DebateSide,
  type JudgeStats,
  type OpeningOutput,
  type PanelCase,
  type Ruling,
  type TurnResult,
} from '../panel/debate';
import { casesFromYourGames, classicCase, classicOpenings } from '../panel/cases';
import { loadPanelModels, loadStats, savePanelModels, saveStats, suggestRival } from '../panel/store';
import '../panel/panel.css';

/** Counsel colours: plum for A, slate blue for B. Distinct from the engine's green and the mistake red. */
const SIDE_COLOR = ['oklch(0.45 0.13 330 / 0.85)', 'oklch(0.42 0.1 240 / 0.85)'] as const;
const SIDE_LETTER = ['A', 'B'] as const;

type Stage = 'lobby' | 'loading' | 'openings' | 'rebuttals' | 'ruling' | 'verdict';

interface Speech {
  opening?: TurnResult<OpeningOutput>;
  rebuttal?: TurnResult<{ rebuttal: string }>;
  answers: { q: string; a: TurnResult<{ answer: string }> }[];
}

/** A provider that writes demo debate turns locally, so the panel works with no key. */
function demoProvider(me: DebateSide, rival: DebateSide, seed: number): AIProvider {
  return {
    id: 'demo',
    async complete(req: CompletionRequest) {
      await new Promise((r) => setTimeout(r, 500 + (seed % 2) * 350));
      const sys = req.messages[0]?.content ?? '';
      return demoTurn(sys.includes('"headline"') ? 'opening' : sys.includes('"rebuttal"') ? 'rebuttal' : 'answer', me, rival, seed);
    },
    listModels: async () => [],
    testKey: async () => ({ ok: true, message: 'demo' }),
  };
}

export function PanelScreen() {
  const { settings } = useSettings();
  const live = settings.providerKind === 'nanogpt' && !!settings.apiKey;
  const [models, setModels] = useState<[string, string] | null>(null);
  const [stats, setStats] = useState<JudgeStats>(EMPTY_STATS);
  const [yours, setYours] = useState<PanelCase[] | null>(null);
  const [stage, setStage] = useState<Stage>('lobby');
  const [kase, setKase] = useState<PanelCase | null>(null);
  const [speech, setSpeech] = useState<[Speech, Speech]>([{ answers: [] }, { answers: [] }]);
  const [ruling, setRuling] = useState<Ruling | null>(null);
  const [sure, setSure] = useState(false);
  const [result, setResult] = useState<{ right: boolean; delta: number } | null>(null);
  const [focus, setFocus] = useState<0 | 1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const classicIdx = useRef(Math.floor(Math.random() * 1000));
  const token = useRef(0);

  useEffect(() => {
    void loadStats().then(setStats);
    void loadPanelModels().then((m) => setModels(m));
  }, []);

  const refreshYours = useCallback(async (s: JudgeStats) => {
    setYours(await casesFromYourGames(new Set(s.judged)));
  }, []);
  useEffect(() => {
    void refreshYours(stats);
    // only on first load and after each ruling (stats.rulings changes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.rulings]);

  // The two tutors: stored choice, else the coach's model plus a rival from another family.
  const tutors: [string, string] = useMemo(() => {
    if (!live) return ['Demo tutor Ada', 'Demo tutor Boris'];
    return models ?? [settings.model, settings.model === 'gpt-4o-mini' ? 'deepseek-chat' : 'gpt-4o-mini'];
  }, [live, models, settings.model]);

  const sides = useMemo((): [DebateSide, DebateSide] | null => {
    if (!kase) return null;
    return [0, 1].map((i) => ({
      name: live ? prettyModel(tutors[i]!) : tutors[i]!,
      move: kase.candidates[i]!.san,
      line: kase.candidates[i]!.lineSan,
    })) as [DebateSide, DebateSide];
  }, [kase, tutors, live]);

  const providers = useMemo((): [AIProvider | null, AIProvider | null] => {
    if (!sides) return [null, null];
    if (!live) return [demoProvider(sides[0], sides[1], 0), demoProvider(sides[1], sides[0], 1)];
    return [0, 1].map((i) => {
      try {
        return createProvider({ kind: 'nanogpt', apiKey: settings.apiKey, model: tutors[i] });
      } catch {
        return null;
      }
    }) as [AIProvider | null, AIProvider | null];
  }, [sides, live, settings.apiKey, tutors]);

  const level = settings.level;

  const openCase = async (source: 'yours' | 'classic') => {
    const my = ++token.current;
    setStage('loading');
    setError(null);
    setRuling(null);
    setSure(false);
    setResult(null);
    setFocus(null);
    setQuestion('');
    setSpeech([{ answers: [] }, { answers: [] }]);
    let c: PanelCase | null = null;
    try {
      if (source === 'yours' && yours?.length) c = yours[Math.floor(Math.random() * Math.min(yours.length, 8))]!;
      else {
        for (let tries = 0; tries < 4 && !c; tries++) c = await classicCase(classicIdx.current++, Math.random());
      }
    } catch (e) {
      setError((e as Error).message);
    }
    if (token.current !== my) return;
    if (!c) {
      setStage('lobby');
      setError((e) => e ?? 'Could not prepare a case. Try again.');
      return;
    }
    setKase(c);
    setStage('openings');
  };

  // Opening statements, both tutors at once, as soon as a case opens.
  useEffect(() => {
    if (stage !== 'openings' || !kase || !sides) return;
    const my = token.current;
    const allowed = allowedFor(kase);
    [0, 1].forEach((i) => {
      const me = sides[i]!;
      const rival = sides[1 - i]!;
      void runDebateTurn(providers[i]!, openingPrompt(kase.fen, me, rival, level), 400, (v) => validateOpening(v, allowed), () => fallbackOpening(me)).then((r) => {
        if (token.current !== my) return;
        setSpeech((s) => {
          const n = [...s] as [Speech, Speech];
          n[i] = { ...n[i]!, opening: r };
          return n;
        });
      });
    });
  }, [stage, kase, sides, providers, level]);

  const bothOpened = !!speech[0].opening && !!speech[1].opening;

  const hearRebuttals = () => {
    if (!kase || !sides) return;
    setStage('rebuttals');
    const my = token.current;
    const allowed = allowedFor(kase);
    [0, 1].forEach((i) => {
      const me = sides[i]!;
      const rival = sides[1 - i]!;
      const rivalSaid = speech[1 - i]!.opening?.value.argument ?? '';
      void runDebateTurn(
        providers[i]!,
        rebuttalPrompt(kase.fen, me, rival, rivalSaid, level),
        250,
        (v) => validateText('rebuttal', v, allowed),
        () => fallbackRebuttal(me, rival),
      ).then((r) => {
        if (token.current !== my) return;
        setSpeech((s) => {
          const n = [...s] as [Speech, Speech];
          n[i] = { ...n[i]!, rebuttal: r };
          return n;
        });
      });
    });
  };
  const bothRebutted = !!speech[0].rebuttal && !!speech[1].rebuttal;
  useEffect(() => {
    if (stage === 'rebuttals' && bothRebutted) setStage('ruling');
  }, [stage, bothRebutted]);

  const askBoth = async () => {
    if (!kase || !sides || !question.trim()) return;
    const q = question.trim();
    const my = token.current;
    setAsking(true);
    const allowed = allowedFor(kase);
    const res = await Promise.all(
      [0, 1].map((i) =>
        runDebateTurn(
          providers[i]!,
          questionPrompt(kase.fen, sides[i]!, sides[1 - i]!, q, level),
          220,
          (v) => validateText('answer', v, allowed),
          () => ({ answer: `I stand by ${sides[i]!.move}.` }),
        ),
      ),
    );
    setAsking(false);
    if (token.current !== my) return;
    setQuestion('');
    setSpeech((s) => s.map((sp, i) => ({ ...sp, answers: [...sp.answers, { q, a: res[i]! }] })) as [Speech, Speech]);
  };

  const rule = async (r: Ruling) => {
    if (!kase) return;
    setRuling(r);
    const out = recordRuling(stats, kase, live ? tutors : ['demo-a', 'demo-b'], r, sure);
    setStats(out.stats);
    setResult({ right: out.right, delta: out.delta });
    setStage('verdict');
    await saveStats(out.stats);
  };

  if (stage === 'lobby' || !kase || !sides) {
    return (
      <Lobby
        stats={stats}
        live={live}
        tutors={tutors}
        yoursCount={yours?.length ?? null}
        classicCount={classicOpenings().length}
        loading={stage === 'loading'}
        error={error}
        onOpen={(s) => void openCase(s)}
        onModels={(m) => {
          setModels(m);
          void savePanelModels(m);
        }}
        apiKey={settings.apiKey}
        coachModel={settings.model}
      />
    );
  }

  const truth = correctRuling(kase);
  const orientation = kase.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const arrows: BoardArrow[] = kase.candidates.flatMap((c, i) => {
    const m = tryMove(kase.fen, c.san);
    if (!m) return [];
    let color: string = SIDE_COLOR[i]!;
    if (stage === 'verdict') color = truth === 'both' || truth === i ? ARROW.best : ARROW.played;
    else if (focus !== null && focus !== i) color = color.replace(/\/ [\d.]+\)$/, '/ 0.25)');
    return [{ startSquare: m.from, endSquare: m.to, color }];
  });

  return (
    <div className="screen panel">
      <header className="panel-case">
        <div className="panel-docket">{kase.source === 'yours' ? 'From your games' : 'Classic position'} · Case {stats.rulings + (stage === 'verdict' ? 0 : 1)}</div>
        <h2>{kase.title}</h2>
        <p className="muted small">{kase.subtitle}</p>
      </header>

      {stage === 'verdict' ? (
        <LineViewer kase={kase} orientation={orientation} />
      ) : (
        <div className="board-wrap">
          <Chessboard options={{ ...BOARD, id: 'panel', position: kase.fen, boardOrientation: orientation, allowDragging: false, squareStyles: {} }} />
          <BoardArrows arrows={arrows} orientation={orientation} />
        </div>
      )}

      <div className="panel-bench">
        {[0, 1].map((i) => (
          <Counsel
            key={i}
            i={i as 0 | 1}
            side={sides[i]!}
            speech={speech[i]!}
            stage={stage}
            verdictRight={stage === 'verdict' ? truth === 'both' || truth === i : null}
            cp={stage === 'verdict' ? kase.candidates[i]!.cp : null}
            youPlayed={kase.playedIndex === i}
            onFocus={(f) => setFocus(f ? (i as 0 | 1) : null)}
          />
        ))}
      </div>

      {stage === 'openings' && (
        <div className="row">
          <button className="primary grow" disabled={!bothOpened} onClick={hearRebuttals}>
            {bothOpened ? 'Hear the rebuttals' : 'The tutors are preparing their cases…'}
          </button>
          <button disabled={!bothOpened} onClick={() => setStage('ruling')}>
            Skip to ruling
          </button>
        </div>
      )}
      {stage === 'rebuttals' && <p className="muted small panel-wait">Each tutor is answering the other…</p>}

      {stage === 'ruling' && (
        <section className="panel-ruling">
          <h4>Cross-examine</h4>
          <div className="row">
            <input
              type="text"
              className="grow"
              placeholder="Ask both tutors, e.g. “What about my king safety?”"
              value={question}
              maxLength={200}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void askBoth()}
              disabled={asking || speech[0].answers.length >= 3}
            />
            <button onClick={() => void askBoth()} disabled={asking || !question.trim() || speech[0].answers.length >= 3}>
              {asking ? 'Asking…' : 'Ask'}
            </button>
          </div>
          <h4>Your ruling: who is right?</h4>
          <div className="panel-gavel">
            <button className="panel-rule a" onClick={() => void rule(0)}>
              <span className="panel-letter">A</span> {sides[0].move}
            </button>
            <button className="panel-rule both" onClick={() => void rule('both')}>
              Both hold up
            </button>
            <button className="panel-rule b" onClick={() => void rule(1)}>
              <span className="panel-letter">B</span> {sides[1].move}
            </button>
          </div>
          <label className="check">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I'm sure (+1 if right, −1 if wrong)
          </label>
        </section>
      )}

      {stage === 'verdict' && result && (
        <Verdict kase={kase} sides={sides} ruling={ruling!} result={result} stats={stats} onNext={(s) => void openCase(s)} onLobby={() => setStage('lobby')} yoursLeft={yours?.length ?? 0} />
      )}
    </div>
  );
}

function Counsel({
  i,
  side,
  speech,
  stage,
  verdictRight,
  cp,
  youPlayed,
  onFocus,
}: {
  i: 0 | 1;
  side: DebateSide;
  speech: Speech;
  stage: Stage;
  verdictRight: boolean | null;
  cp: number | null;
  youPlayed: boolean;
  onFocus: (on: boolean) => void;
}) {
  const o = speech.opening;
  const text = [o?.value.headline, o?.value.argument, speech.rebuttal?.value.rebuttal].filter(Boolean).join('. ');
  const fallback = [o, speech.rebuttal].find((t) => t?.source === 'fallback');
  return (
    <article
      className={`panel-counsel side-${SIDE_LETTER[i].toLowerCase()}${verdictRight === true ? ' upheld' : verdictRight === false ? ' overruled' : ''}`}
      onMouseEnter={() => onFocus(true)}
      onMouseLeave={() => onFocus(false)}
      onFocus={() => onFocus(true)}
      onBlur={() => onFocus(false)}
      tabIndex={0}
    >
      <div className="panel-counsel-head">
        <span className="panel-letter">{SIDE_LETTER[i]}</span>
        <div className="panel-who">
          <strong>{side.name}</strong>
          <span className="muted small">
            argues for <span className="san">{side.move}</span>
            {youPlayed && <em className="panel-you"> · your move</em>}
          </span>
        </div>
        {cp !== null && <span className="panel-eval">{formatEval(cp)}</span>}
        {verdictRight !== null && <span className={`panel-stamp ${verdictRight ? 'up' : 'down'}`}>{verdictRight ? 'Upheld' : 'Overruled'}</span>}
      </div>
      {!o ? (
        <div className="panel-thinking" aria-label={`${side.name} is preparing`}>
          <span />
          <span />
          <span />
        </div>
      ) : (
        <div className="panel-speech">
          <SpeakButton text={text} label={`Read ${side.name}'s case aloud`} />
          <p className="panel-headline">“{o.value.headline}”</p>
          <p>{o.value.argument}</p>
          {speech.rebuttal ? (
            <p className="panel-rebuttal">
              <span className="panel-tag">Rebuttal</span> {speech.rebuttal.value.rebuttal}
            </p>
          ) : (
            stage === 'rebuttals' && (
              <div className="panel-thinking small">
                <span />
                <span />
                <span />
              </div>
            )
          )}
          {speech.answers.map((x, k) => (
            <p key={k} className="panel-answer">
              <span className="panel-tag">Q: {x.q}</span> {x.a.value.answer}
            </p>
          ))}
          {fallback && <p className="note">This tutor could not answer ({fallback.error}). Showing a plain statement from the line instead.</p>}
        </div>
      )}
    </article>
  );
}

function Verdict({
  kase,
  sides,
  ruling,
  result,
  stats,
  onNext,
  onLobby,
  yoursLeft,
}: {
  kase: PanelCase;
  sides: [DebateSide, DebateSide];
  ruling: Ruling;
  result: { right: boolean; delta: number };
  stats: JudgeStats;
  onNext: (s: 'yours' | 'classic') => void;
  onLobby: () => void;
  yoursLeft: number;
}) {
  const truth = correctRuling(kase);
  const gap = gapOf(kase);
  const rank = rankFor(stats.points);
  const better = truth === 'both' ? null : sides[truth];
  const worse = truth === 'both' ? null : sides[1 - truth];
  const verdict = weakerVerdict(kase);
  const pick = ruling === 'both' ? 'both moves' : `${SIDE_LETTER[ruling]} (${sides[ruling].move})`;
  return (
    <section className={`panel-verdict ${result.right ? 'right' : 'wrong'}`}>
      <div className="panel-verdict-head">
        <span className="panel-seal">{result.right ? 'Well judged' : 'Overturned'}</span>
        <span className="panel-points">
          {result.delta >= 0 ? '+' : '−'}
          {Math.abs(result.delta)} pts
        </span>
      </div>
      <p>
        You ruled for {pick}.{' '}
        {truth === 'both' ? (
          <>
            The engine calls it a draw between the two: {sides[0].move} and {sides[1].move} are within {(gap / 100).toFixed(1)} pawns. Both tutors had a point.
          </>
        ) : (
          <>
            The engine sides with <strong>{better!.name}</strong>: <span className="san">{better!.move}</span> is better by {(gap / 100).toFixed(1)} pawns. {worse!.move} would be{' '}
            {verdict === 'inaccuracy' ? 'an' : 'a'} <strong>{VERDICT_LABEL[verdict].toLowerCase()}</strong>.
          </>
        )}
      </p>
      {kase.source === 'yours' && kase.playedIndex !== undefined && truth !== kase.playedIndex && (
        <p className="muted small">In your game you played {sides[kase.playedIndex].move}. Step through both lines on the board to see what the better move does.</p>
      )}
      <div className="panel-rank">
        <span>
          <strong>{rank.title}</strong> · {stats.points} pts
        </span>
        <span className="muted small">
          {stats.correct}/{stats.rulings} right · streak {stats.streak}
          {rank.next && ` · ${rank.next.at - stats.points} pts to ${rank.next.title}`}
        </span>
      </div>
      <div className="row">
        {yoursLeft > 0 && (
          <button className="primary grow" onClick={() => onNext('yours')}>
            Next case from your games
          </button>
        )}
        <button className={yoursLeft > 0 ? 'grow' : 'primary grow'} onClick={() => onNext('classic')}>
          Next classic case
        </button>
        <button onClick={onLobby}>Court record</button>
      </div>
    </section>
  );
}

/** After the ruling: step through either tutor's line on the board. */
function LineViewer({ kase, orientation }: { kase: PanelCase; orientation: 'white' | 'black' }) {
  const truth = correctRuling(kase);
  const [side, setSide] = useState<0 | 1>(truth === 1 ? 1 : 0);
  const [ply, setPly] = useState(0);
  const line = kase.candidates[side];
  const moves = useMemo(() => {
    const out: { fen: string; from: string; to: string; san: string }[] = [];
    let fen = kase.fen;
    for (const san of line.lineSan) {
      const m = tryMove(fen, san);
      if (!m) break;
      out.push({ fen: m.after, from: m.from, to: m.to, san: m.san });
      fen = m.after;
    }
    return out;
  }, [kase.fen, line.lineSan]);
  const fen = ply === 0 ? kase.fen : moves[ply - 1]!.fen;
  const next = moves[ply];
  const last = ply > 0 ? moves[ply - 1] : null;
  const good = truth === 'both' || truth === side;
  const squareStyles = last ? { [last.from]: HL.last, [last.to]: HL.lastTo } : {};
  return (
    <>
      <div className="board-wrap">
        <Chessboard options={{ ...BOARD, id: 'panel-line', position: fen, boardOrientation: orientation, allowDragging: false, squareStyles }} />
        <BoardArrows arrows={next ? [{ startSquare: next.from, endSquare: next.to, color: ply === 0 ? (good ? ARROW.best : ARROW.played) : ARROW.ideas[0]! }] : []} orientation={orientation} />
      </div>
      <div className="panel-lines">
        <div className="segmented">
          {[0, 1].map((i) => (
            <button
              key={i}
              className={side === i ? 'active' : ''}
              aria-pressed={side === i}
              onClick={() => {
                setSide(i as 0 | 1);
                setPly(0);
              }}
            >
              {SIDE_LETTER[i]}: {kase.candidates[i]!.san} line
            </button>
          ))}
        </div>
        <p className="panel-line-moves small">
          {moves.map((m, k) => (
            <button key={k} className={`panel-ply${k === ply - 1 ? ' on' : ''}`} onClick={() => setPly(k + 1)}>
              {m.san}
            </button>
          ))}
        </p>
        <div className="row">
          <button onClick={() => setPly(0)} disabled={ply === 0}>
            Start
          </button>
          <button onClick={() => setPly((p) => Math.max(0, p - 1))} disabled={ply === 0}>
            ◀ Back
          </button>
          <button className="grow" onClick={() => setPly((p) => Math.min(moves.length, p + 1))} disabled={ply >= moves.length}>
            Next ▶
          </button>
        </div>
      </div>
    </>
  );
}

function Lobby({
  stats,
  live,
  tutors,
  yoursCount,
  classicCount,
  loading,
  error,
  onOpen,
  onModels,
  apiKey,
  coachModel,
}: {
  stats: JudgeStats;
  live: boolean;
  tutors: [string, string];
  yoursCount: number | null;
  classicCount: number;
  loading: boolean;
  error: string | null;
  onOpen: (s: 'yours' | 'classic') => void;
  onModels: (m: [string, string]) => void;
  apiKey: string;
  coachModel: string;
}) {
  const rank = rankFor(stats.points);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<[string, string]>(tutors);
  const [available, setAvailable] = useState<string[]>([]);
  const [loadMsg, setLoadMsg] = useState<string | null>(null);
  useEffect(() => setDraft(tutors), [tutors]);

  const loadList = async () => {
    setLoadMsg('Loading models…');
    try {
      const list = await createProvider({ kind: 'nanogpt', apiKey, model: coachModel }).listModels();
      const ids = list.map((m) => m.id).sort();
      setAvailable(ids);
      setLoadMsg(`${ids.length} models available.`);
      if (!ids.includes(draft[1]) || draft[1] === draft[0]) {
        const r = suggestRival(draft[0], ids);
        if (r) setDraft([draft[0], r]);
      }
    } catch (e) {
      setLoadMsg((e as Error).message);
    }
  };

  const top = Object.entries(stats.models)
    .filter(([id]) => !id.startsWith('demo'))
    .sort((a, b) => b[1].argued - a[1].argued)
    .slice(0, 6);

  return (
    <div className="screen panel">
      <header className="panel-intro">
        <div className="panel-docket">The Panel</div>
        <h2>Two tutors disagree. You decide.</h2>
        <p>
          Each case is a real position with two candidate moves. Two different AI models each take one side and argue for it, then answer each other. Ask them
          questions, then rule. The engine has the final word, and tells you whether your ruling stands.
        </p>
      </header>

      <section className="panel-rank big-rank">
        <div>
          <div className="panel-rank-title">{rank.title}</div>
          <div className="muted small">
            {stats.points} pts · {stats.correct}/{stats.rulings} rulings stood · best streak {stats.bestStreak}
          </div>
        </div>
        {rank.next && (
          <div className="panel-progress" title={`${rank.next.at - stats.points} pts to ${rank.next.title}`}>
            <span style={{ width: `${Math.min(100, (stats.points / rank.next.at) * 100)}%` }} />
          </div>
        )}
      </section>

      <section className="card">
        <h4>Open a case</h4>
        <ol className="paths">
          <li>
            <span className="path-no">I</span>
            <div>
              <strong>From your games</strong>
              <p className="muted small">
                {yoursCount === null
                  ? 'Looking through your analysed games…'
                  : yoursCount > 0
                    ? `${yoursCount === 1 ? 'One of your own mistakes is' : `${yoursCount} of your own mistakes are`} waiting. One tutor defends the move you played.`
                    : 'Analyse a game in Review and your mistakes become cases here.'}
              </p>
            </div>
            <button className="primary" disabled={loading || !yoursCount} onClick={() => onOpen('yours')}>
              Open
            </button>
          </li>
          <li>
            <span className="path-no">II</span>
            <div>
              <strong>Classic positions</strong>
              <p className="muted small">The end of a named opening line ({classicCount} lines). The engine picks two moves worth arguing about.</p>
            </div>
            <button disabled={loading} onClick={() => onOpen('classic')}>
              {loading ? 'Preparing…' : 'Open'}
            </button>
          </li>
        </ol>
        {error && <p className="err small">{error}</p>}
      </section>

      <section className="card">
        <h4>On the bench</h4>
        {!live ? (
          <p className="notice small">
            No AI key yet, so two demo tutors argue from the engine lines. Add your NanoGPT key in Settings to seat two real models, for example DeepSeek against GPT.
          </p>
        ) : !editing ? (
          <div className="row space">
            <span>
              <span className="panel-letter a">A</span> {prettyModel(tutors[0])} <span className="muted">vs</span> <span className="panel-letter b">B</span> {prettyModel(tutors[1])}
            </span>
            <button onClick={() => setEditing(true)}>Change tutors</button>
          </div>
        ) : (
          <div>
            {[0, 1].map((i) => (
              <label key={i} className="field">
                Tutor {SIDE_LETTER[i]}
                <input
                  type="text"
                  list="panel-models"
                  value={draft[i]}
                  onChange={(e) => setDraft((d) => (i === 0 ? [e.target.value, d[1]] : [d[0], e.target.value]))}
                />
              </label>
            ))}
            <datalist id="panel-models">
              {available.map((id) => (
                <option key={id} value={id} />
              ))}
            </datalist>
            <div className="row">
              <button onClick={() => void loadList()}>Load model list</button>
              <button
                className="primary"
                disabled={!draft[0].trim() || !draft[1].trim()}
                onClick={() => {
                  onModels([draft[0].trim(), draft[1].trim()]);
                  setEditing(false);
                }}
              >
                Seat these tutors
              </button>
              <button onClick={() => setEditing(false)}>Cancel</button>
            </div>
            {loadMsg && <p className="note">{loadMsg}</p>}
            <p className="note">Two different models make the best debates. Each case costs about six short AI calls.</p>
          </div>
        )}
      </section>

      {top.length > 0 && (
        <section className="card">
          <h4>Tutor record</h4>
          <table className="panel-table">
            <thead>
              <tr>
                <th>Tutor</th>
                <th>Cases</th>
                <th>Was right</th>
                <th>Won you over</th>
                <th>Fooled you</th>
              </tr>
            </thead>
            <tbody>
              {top.map(([id, r]) => (
                <tr key={id}>
                  <td>{prettyModel(id)}</td>
                  <td>{r.argued}</td>
                  <td>{r.right}</td>
                  <td>{r.persuaded}</td>
                  <td className={r.fooled ? 'err' : ''}>{r.fooled}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">“Fooled you” counts the times a tutor talked you into the weaker move.</p>
        </section>
      )}
    </div>
  );
}
