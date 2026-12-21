/**
 * Personal growth: everything the Growth tab shows, computed from the player's own analyzed
 * games. Pure and unit-tested; no DB, engine or AI access here.
 *
 *  - rings      one "tree ring" per calendar week (Monday start, local time)
 *  - skills     real skill gains: error rates per kind of mistake, your start vs. now
 *  - streaks    growth streaks (games without a blunder, weeks that beat your average)
 *  - heatmap    where on the board your mistakes happen, seen from your side
 *  - milestones honours earned by skill, never by logins
 */
import type { Color } from 'chess.js';
import { isError } from '../coach/classify';
import type { MoveAnalysis, WeaknessTag } from '../coach/types';

export interface GrowthGame {
  id: string;
  /** When the game was played (falls back to when it was analyzed). */
  at: number;
  accuracy: number;
  playerColor: Color;
  moves: MoveAnalysis[];
}

export interface GrowthExtras {
  /** Drill reviews done, puzzles with an interval of 21+ days (mastered), repertoire lines with 2+ good reviews. */
  puzzleReps: number;
  puzzlesMastered: number;
  linesLearned: number;
}

export const NO_EXTRAS: GrowthExtras = { puzzleReps: 0, puzzlesMastered: 0, linesLearned: 0 };

// ---- per game ------------------------------------------------------------------------
export interface GameStats {
  id: string;
  at: number;
  accuracy: number;
  moves: number;
  blunders: number;
  errors: number;
  phaseMoves: Record<'opening' | 'middlegame' | 'endgame', number>;
  phaseErrors: Record<'opening' | 'middlegame' | 'endgame', number>;
  tagCounts: Partial<Record<WeaknessTag, number>>;
}

export function gameStats(g: GrowthGame): GameStats {
  const s: GameStats = {
    id: g.id,
    at: g.at,
    accuracy: g.accuracy,
    moves: g.moves.length,
    blunders: 0,
    errors: 0,
    phaseMoves: { opening: 0, middlegame: 0, endgame: 0 },
    phaseErrors: { opening: 0, middlegame: 0, endgame: 0 },
    tagCounts: {},
  };
  for (const m of g.moves) {
    s.phaseMoves[m.phase]++;
    if (m.verdict === 'blunder') s.blunders++;
    if (isError(m.verdict)) {
      s.errors++;
      s.phaseErrors[m.phase]++;
    }
    for (const t of m.tags) s.tagCounts[t] = (s.tagCounts[t] ?? 0) + 1;
  }
  return s;
}

// ---- rings ---------------------------------------------------------------------------
export const DAY_MS = 86_400_000;

/** Local Monday 00:00 of the week containing `ts`. */
export function weekStart(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

function nextWeek(ws: number): number {
  const d = new Date(ws);
  d.setDate(d.getDate() + 7);
  return d.getTime();
}

export interface Ring {
  weekStart: number;
  games: number;
  moves: number;
  /** Average accuracy that week, null for a week without games. */
  accuracy: number | null;
  blunders: number;
  /** Games without a mistake or blunder. */
  cleanGames: number;
}

/** One ring per week from the first game's week to `now`'s week (oldest first), at most `max` (the newest). */
export function buildRings(stats: GameStats[], now: number, max = 52): Ring[] {
  if (stats.length === 0) return [];
  const sorted = [...stats].sort((a, b) => a.at - b.at);
  const byWeek = new Map<number, GameStats[]>();
  for (const s of sorted) {
    const w = weekStart(s.at);
    byWeek.set(w, [...(byWeek.get(w) ?? []), s]);
  }
  const rings: Ring[] = [];
  const last = weekStart(Math.max(now, sorted[sorted.length - 1]!.at));
  for (let w = weekStart(sorted[0]!.at); w <= last; w = nextWeek(w)) {
    const gs = byWeek.get(w) ?? [];
    rings.push({
      weekStart: w,
      games: gs.length,
      moves: gs.reduce((a, g) => a + g.moves, 0),
      accuracy: gs.length ? Math.round(gs.reduce((a, g) => a + g.accuracy, 0) / gs.length) : null,
      blunders: gs.reduce((a, g) => a + g.blunders, 0),
      cleanGames: gs.filter((g) => g.errors === 0).length,
    });
  }
  return rings.slice(-max);
}

// ---- skills --------------------------------------------------------------------------
export type SkillId = 'accuracy' | 'safety' | 'tactics' | 'king' | 'opening' | 'endgame' | 'blunders';

export interface SkillDef {
  id: SkillId;
  label: string;
  /** Errors and the moves they are counted over, for one game. Undefined for accuracy. */
  count?: (g: GameStats) => [errors: number, moves: number];
  /** Drill tag for "work on this". */
  tag?: WeaknessTag;
}

export const SKILLS: SkillDef[] = [
  { id: 'accuracy', label: 'Accuracy' },
  { id: 'safety', label: 'Piece safety', tag: 'hanging_piece', count: (g) => [g.tagCounts.hanging_piece ?? 0, g.moves] },
  { id: 'tactics', label: 'Tactical vision', tag: 'missed_tactic', count: (g) => [g.tagCounts.missed_tactic ?? 0, g.moves] },
  { id: 'king', label: 'King safety', tag: 'king_safety', count: (g) => [g.tagCounts.king_safety ?? 0, g.moves] },
  { id: 'opening', label: 'Openings', tag: 'opening_phase', count: (g) => [g.phaseErrors.opening, g.phaseMoves.opening] },
  { id: 'endgame', label: 'Endgames', tag: 'endgame_technique', count: (g) => [g.phaseErrors.endgame, g.phaseMoves.endgame] },
  { id: 'blunders', label: 'Blunder control', count: (g) => [g.blunders, g.moves] },
];

/** The skills drawn on the "shape of your game" chart. */
export const SHAPE_SKILLS: SkillId[] = ['accuracy', 'safety', 'tactics', 'king', 'opening', 'endgame'];

export interface SkillGain {
  id: SkillId;
  label: string;
  tag?: WeaknessTag;
  /** Accuracy in %, or errors per 100 relevant moves. */
  then: number | null;
  now: number | null;
  /** 0..100, higher is better, for the shape chart. */
  thenScore: number | null;
  nowScore: number | null;
  /** Relative change, positive = better. Null when there is not enough data. */
  gain: number | null;
  sentence: string;
  /** Rolling value per game, oldest first (for the sparkline). Lower is better except accuracy. */
  series: number[];
}

/** Minimum relevant moves in each window before a rate is trusted. */
export const MIN_RATE_MOVES = 20;

/** Rate per 100 moves → 0..100 score (5 errors per 100 moves ≈ 37). */
export const rateScore = (rate: number) => Math.round(100 * Math.exp(-rate / 5));

function rate(stats: GameStats[], def: SkillDef): number | null {
  let e = 0;
  let n = 0;
  for (const g of stats) {
    const [ge, gn] = def.count!(g);
    e += ge;
    n += gn;
  }
  return n >= MIN_RATE_MOVES ? (100 * e) / n : null;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
const oneIn = (r: number) => (r <= 0 ? 'never' : `about once every ${Math.round(100 / r)} moves`);

const PHRASE: Record<Exclude<SkillId, 'accuracy'>, [better: string, worse: string, none: string]> = {
  safety: ['You leave pieces hanging {p} less often', 'You have been leaving pieces hanging {p} more often', 'You no longer leave pieces hanging'],
  tactics: ['You miss winning tactics {p} less often', 'You have been missing {p} more winning tactics', 'You have stopped missing winning tactics'],
  king: ['Your king gets into trouble {p} less often', 'Your king has been in trouble {p} more often', 'Your king has stopped getting into trouble'],
  opening: ['You make {p} fewer mistakes in the opening', 'You have been making {p} more opening mistakes', 'Your openings are now mistake-free'],
  endgame: ['You make {p} fewer mistakes in endgames', 'You have been making {p} more endgame mistakes', 'Your endgames are now mistake-free'],
  blunders: ['You blunder {p} less often', 'You have been blundering {p} more often', 'You have stopped blundering'],
};

/** How many games make up "when you started" and "now". */
export function windowSize(n: number): number {
  return Math.min(10, Math.floor(n / 2));
}

/**
 * Compares the player's first games with their latest ones, per skill.
 * Needs at least 4 analyzed games; rates also need MIN_RATE_MOVES relevant moves per window.
 */
export function skillGains(stats: GameStats[]): SkillGain[] {
  const sorted = [...stats].sort((a, b) => a.at - b.at);
  const w = windowSize(sorted.length);
  const first = w >= 2 ? sorted.slice(0, w) : [];
  const last = w >= 2 ? sorted.slice(-w) : [];
  return SKILLS.map((def) => {
    const series = rolling(sorted, def, 5);
    if (def.id === 'accuracy') {
      const then = first.length ? Math.round(avg(first.map((g) => g.accuracy))) : null;
      const now = last.length ? Math.round(avg(last.map((g) => g.accuracy))) : null;
      const gain = then !== null && now !== null && then > 0 ? (now - then) / then : null;
      const sentence =
        then === null || now === null
          ? 'Play and review a few more games to see your accuracy trend.'
          : now > then
            ? `Your accuracy rose from ${then}% to ${now}%.`
            : now < then
              ? `Your accuracy dipped from ${then}% to ${now}% lately.`
              : `Your accuracy is holding steady at ${now}%.`;
      return { id: def.id, label: def.label, then, now, thenScore: then, nowScore: now, gain, sentence, series };
    }
    const then = first.length ? rate(first, def) : null;
    const now = last.length ? rate(last, def) : null;
    let gain: number | null = null;
    let sentence =
      def.id === 'opening' || def.id === 'endgame'
        ? `Not enough ${def.id} moves yet to measure this.`
        : 'Play and review a few more games to measure this.';
    if (then !== null && now !== null) {
      const [better, worse, none] = PHRASE[def.id as Exclude<SkillId, 'accuracy'>];
      if (then === 0 && now === 0) {
        gain = 0;
        sentence = `Clean so far: no errors of this kind in your first or latest games.`;
      } else if (then === 0) {
        gain = -1;
        sentence = `${worse.replace(' {p}', '')} lately (${oneIn(now)}).`;
      } else {
        gain = (then - now) / then;
        if (now === 0) sentence = `${none}: ${oneIn(then)} when you started, none in your latest games.`;
        else if (Math.abs(gain) < 0.05) sentence = `Steady: ${oneIn(now)}, the same as when you started.`;
        else if (gain > 0) sentence = `${better.replace('{p}', pct(gain))} than when you started: ${oneIn(now)}, down from ${oneIn(then).replace('about ', '')}.`;
        else sentence = `${worse.replace('{p}', pct(gain))} lately: ${oneIn(now)}, up from ${oneIn(then).replace('about ', '')}.`;
      }
    }
    return {
      id: def.id,
      label: def.label,
      tag: def.tag,
      then,
      now,
      thenScore: then === null ? null : rateScore(then),
      nowScore: now === null ? null : rateScore(now),
      gain,
      sentence,
      series,
    };
  });
}

/** Rolling average over the last `k` games, per game. Accuracy in %, rates per 100 moves. */
function rolling(sorted: GameStats[], def: SkillDef, k: number): number[] {
  return sorted.map((_, i) => {
    const win = sorted.slice(Math.max(0, i - k + 1), i + 1);
    if (def.id === 'accuracy') return avg(win.map((g) => g.accuracy));
    let e = 0;
    let n = 0;
    for (const g of win) {
      const [ge, gn] = def.count!(g);
      e += ge;
      n += gn;
    }
    return n ? (100 * e) / n : 0;
  });
}

/** The single most encouraging real gain, for the headline. */
export function bestGain(gains: SkillGain[]): SkillGain | null {
  const real = gains.filter((g) => g.gain !== null && g.gain >= 0.1 && g.now !== null);
  return real.sort((a, b) => b.gain! - a.gain!)[0] ?? null;
}

// ---- streaks -------------------------------------------------------------------------
export interface Streak {
  current: number;
  best: number;
}

/** Games in a row without a blunder (newest backwards for current). */
export function cleanStreak(stats: GameStats[]): Streak {
  const sorted = [...stats].sort((a, b) => a.at - b.at);
  let run = 0;
  let best = 0;
  for (const g of sorted) {
    run = g.blunders === 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current: run, best };
}

/**
 * Weeks in a row (weeks you played; quiet weeks do not break it) where your average accuracy
 * beat your average from every game before that week.
 */
export function risingStreak(rings: Ring[], stats: GameStats[]): Streak {
  const sorted = [...stats].sort((a, b) => a.at - b.at);
  let run = 0;
  let best = 0;
  for (const r of rings) {
    if (r.accuracy === null) continue;
    const before = sorted.filter((g) => g.at < r.weekStart);
    if (before.length < 3) continue;
    run = r.accuracy > avg(before.map((g) => g.accuracy)) ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current: run, best };
}

// ---- weakness map --------------------------------------------------------------------
export interface MapMistake {
  gameId: string;
  at: number;
  san: string;
  bestSan: string;
  fenBefore: string;
  verdict: MoveAnalysis['verdict'];
  tags: WeaknessTag[];
  cpLoss: number;
}

export interface Heatmap {
  /** 64 cells, index = rank * 8 + file, rank 0 = your back rank, file 0 = a-file (queenside). */
  cells: MapMistake[][];
  max: number;
  total: number;
  insights: string[];
}

/**
 * Where the player's mistakes and blunders land (the square the piece went to).
 * Black's games are flipped top to bottom, so your side is always at the bottom and the
 * kingside always on the right.
 */
export function buildHeatmap(games: GrowthGame[], tag: WeaknessTag | null = null): Heatmap {
  const cells: MapMistake[][] = Array.from({ length: 64 }, () => []);
  for (const g of games) {
    for (const m of g.moves) {
      if (!isError(m.verdict)) continue;
      if (tag && !m.tags.includes(tag)) continue;
      const to = m.uci.slice(2, 4);
      const file = to.charCodeAt(0) - 97;
      const rank = Number(to[1]) - 1;
      if (file < 0 || file > 7 || rank < 0 || rank > 7) continue;
      const r = g.playerColor === 'w' ? rank : 7 - rank;
      cells[r * 8 + file]!.push({ gameId: g.id, at: g.at, san: m.san, bestSan: m.bestSan, fenBefore: m.fenBefore, verdict: m.verdict, tags: m.tags, cpLoss: m.cpLoss });
    }
  }
  for (const c of cells) c.sort((a, b) => b.at - a.at);
  const total = cells.reduce((a, c) => a + c.length, 0);
  const max = Math.max(0, ...cells.map((c) => c.length));
  return { cells, max, total, insights: mapInsights(cells, total) };
}

export function mapInsights(cells: MapMistake[][], total: number): string[] {
  if (total < 5) return [];
  const sum = (pred: (rank: number, file: number) => boolean) =>
    cells.reduce((a, c, i) => a + (pred(Math.floor(i / 8), i % 8) ? c.length : 0), 0);
  const out: string[] = [];
  const king = sum((_, f) => f >= 5);
  const queen = sum((_, f) => f <= 2);
  const centre = sum((_, f) => f === 3 || f === 4);
  const zones: [string, number][] = [
    ['on the kingside (f to h files)', king],
    ['in the centre (d and e files)', centre],
    ['on the queenside (a to c files)', queen],
  ];
  const [zone, n] = zones.sort((a, b) => b[1] - a[1])[0]!;
  if (n / total >= 0.45) out.push(`${pct(n / total)} of your mistakes land ${zone}.`);
  const theirs = sum((r) => r >= 4);
  if (theirs / total >= 0.6) out.push(`${pct(theirs / total)} happen in your opponent's half: you tend to go wrong when you attack.`);
  else if (theirs / total <= 0.35) out.push(`${pct(1 - theirs / total)} happen in your own half: you tend to go wrong when you defend or regroup.`);
  let hot = 0;
  cells.forEach((c, i) => {
    if (c.length > cells[hot]!.length) hot = i;
  });
  const hc = cells[hot]!.length;
  if (hc >= 3) {
    const sq = `${String.fromCharCode(97 + (hot % 8))}${Math.floor(hot / 8) + 1}`;
    out.push(`Your hottest square is ${sq} (as White sees it): ${hc} mistakes landed there.`);
  }
  return out;
}

// ---- milestones ----------------------------------------------------------------------
export interface Milestone {
  id: string;
  title: string;
  detail: string;
  earnedAt: number | null;
  /** For milestones not yet earned: [current, target]. */
  progress?: [number, number];
}

function runOf(sorted: GameStats[], pred: (g: GameStats) => boolean, target: number): { at: number | null; best: number } {
  let run = 0;
  let best = 0;
  for (const g of sorted) {
    run = pred(g) ? run + 1 : 0;
    best = Math.max(best, run);
    if (run >= target) return { at: g.at, best: target };
  }
  return { at: null, best };
}

export function milestones(stats: GameStats[], extras: GrowthExtras = NO_EXTRAS): Milestone[] {
  const sorted = [...stats].sort((a, b) => a.at - b.at);
  const firstWhere = (pred: (g: GameStats) => boolean) => sorted.find(pred)?.at ?? null;
  const nth = (n: number) => sorted[n - 1]?.at ?? null;
  const out: Milestone[] = [];
  const add = (id: string, title: string, detail: string, earnedAt: number | null, progress?: [number, number]) =>
    out.push({ id, title, detail, earnedAt, progress: earnedAt === null ? progress : undefined });

  add('first', 'First reflection', 'Had a game checked by the engine', nth(1), [sorted.length, 1]);
  add('clean', 'Clean sheet', 'A whole game without a blunder', firstWhere((g) => g.moves >= 10 && g.blunders === 0));
  add('spotless', 'Spotless', 'A game of 20+ moves without a single mistake', firstWhere((g) => g.moves >= 20 && g.errors === 0));
  add('sharp', 'Sharp eye', '80% accuracy in a game of 15+ moves', firstWhere((g) => g.moves >= 15 && g.accuracy >= 80));
  add('master', "Master's touch", '90% accuracy in a game of 20+ moves', firstWhere((g) => g.moves >= 20 && g.accuracy >= 90));
  const safe = runOf(sorted, (g) => !g.tagCounts.hanging_piece, 5);
  add('nothing-hangs', 'Nothing hangs', 'Five games in a row without leaving a piece hanging', safe.at, [safe.best, 5]);
  const iron = runOf(sorted, (g) => !g.tagCounts.king_safety, 5);
  add('iron-king', 'Iron king', 'Five games in a row without a king-safety error', iron.at, [iron.best, 5]);
  add('endgame', 'Endgame craftsman', 'Ten or more endgame moves in one game, all without a mistake', firstWhere((g) => g.phaseMoves.endgame >= 10 && g.phaseErrors.endgame === 0));
  // Rising: latest 5 games beat the first 5 by 5+ points (checked as games come in).
  let risingAt: number | null = null;
  if (sorted.length >= 10) {
    const base = avg(sorted.slice(0, 5).map((g) => g.accuracy));
    for (let i = 9; i < sorted.length; i++) {
      if (avg(sorted.slice(i - 4, i + 1).map((g) => g.accuracy)) >= base + 5) {
        risingAt = sorted[i]!.at;
        break;
      }
    }
  }
  add('rising', 'On the rise', 'Your last five games beat your first five by 5+ accuracy points', risingAt, [Math.min(sorted.length, 10), 10]);
  for (const n of [10, 50, 100]) add(`games-${n}`, n === 10 ? 'Ten lessons' : n === 50 ? 'Fifty lessons' : 'A hundred lessons', `${n} games reviewed`, nth(n), [sorted.length, n]);
  const done = (cur: number, target: number) => (cur >= target ? 0 : null);
  add('drills', 'Habit of practice', '25 drill reviews done', done(extras.puzzleReps, 25), [extras.puzzleReps, 25]);
  add('mastered', 'Locked in', 'A drill remembered for three weeks or more', done(extras.puzzlesMastered, 1), [extras.puzzlesMastered, 1]);
  add('repertoire', 'Your own repertoire', 'Five opening lines learned', done(extras.linesLearned, 5), [extras.linesLearned, 5]);
  return out;
}

// ---- everything ----------------------------------------------------------------------
export interface GrowthReport {
  stats: GameStats[];
  rings: Ring[];
  gains: SkillGain[];
  headline: SkillGain | null;
  clean: Streak;
  rising: Streak;
  milestones: Milestone[];
  totalMoves: number;
}

export function buildGrowth(games: GrowthGame[], extras: GrowthExtras, now: number): GrowthReport {
  const stats = games.map(gameStats).sort((a, b) => a.at - b.at);
  const rings = buildRings(stats, now);
  const gains = skillGains(stats);
  return {
    stats,
    rings,
    gains,
    headline: bestGain(gains),
    clean: cleanStreak(stats),
    rising: risingStreak(rings, stats),
    milestones: milestones(stats, extras),
    totalMoves: stats.reduce((a, g) => a + g.moves, 0),
  };
}
