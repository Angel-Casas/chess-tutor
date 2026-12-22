/**
 * The coach's lesson after a mistake: a few short steps acted out on the board.
 * Built only from the engine's own lines, so every move and claim in it is checked. An AI
 * explanation, when the player asks for one, is cut into extra steps of the same shape.
 */
import { Chess, type Color, type Move, type Square } from 'chess.js';
import type { ExplainMoveOutput, PlayerLevel } from '../ai/prompts';
import { PIECE_VALUE, playSanLine } from '../game/chessUtil';
import { isError } from './classify';
import { linkWords, type LinkContext, type WordLink } from './links';
import type { MoveAnalysis } from './types';

export interface LessonStep {
  text: string;
  /** Position when the step opens. */
  fen: string;
  /** Moves the board then plays by itself: the position after each one. */
  play?: { fen: string; from: string; to: string }[];
  /** Red: a threat against you. Green: the better move. */
  arrows?: { from: string; to: string; kind: 'threat' | 'better' }[];
  /** Squares outlined once the step has played out. */
  hot?: string[];
  /** Words tied to a piece, a square or a move on the board. */
  links?: WordLink[];
  /** Read aloud in place of `text`, when that lists moves. */
  say?: string;
}

export type SkillId = 'apprentice' | 'amateur' | 'regular' | 'expert' | 'grandmaster';

/** How much a move has to cost (centipawns) before the coach stops the game. Newer players are stopped less often. */
export const STOP_AT: Record<SkillId, number> = { apprentice: 250, amateur: 200, regular: 150, expert: 100, grandmaster: 100 };

export function shouldStop(a: MoveAnalysis | null, skill: SkillId): boolean {
  return !!a && isError(a.verdict) && a.uci !== a.bestUci && a.cpLoss >= STOP_AT[skill];
}

const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Your pieces that the piece on `sq` now attacks and could win: undefended, or worth more than it. */
export function threatsFrom(fen: string, sq: string, me: Color): { square: Square; name: string }[] {
  const c = new Chess(fen);
  const attacker = c.get(sq as Square);
  if (!attacker) return [];
  const foe: Color = me === 'w' ? 'b' : 'w';
  const out: { square: Square; name: string; value: number }[] = [];
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.color !== me || p.type === 'k') continue;
      if (!c.attackers(p.square, foe).includes(sq as Square)) continue;
      const defended = c.isAttacked(p.square, me);
      if (!defended || PIECE_VALUE[p.type] > PIECE_VALUE[attacker.type]) out.push({ square: p.square, name: NAME[p.type]!, value: PIECE_VALUE[p.type] });
    }
  return out.sort((a, b) => b.value - a.value);
}

/** What you lose, net, over a line: "a knight", "a rook for a bishop", or null when little changes hands. */
export function netLoss(moves: Move[], me: Color): string | null {
  const lost: string[] = [];
  const won: string[] = [];
  for (const m of moves) {
    if (m.captured) (m.color === me ? won : lost).push(m.captured);
    if (m.promotion && m.color !== me) lost.push('promotion');
  }
  // Equal trades cancel out.
  for (const p of [...won]) {
    const i = lost.indexOf(p);
    if (i >= 0) {
      lost.splice(i, 1);
      won.splice(won.indexOf(p), 1);
    }
  }
  if (lost.includes('promotion')) return null;
  const v = (xs: string[]) => xs.reduce((a, p) => a + PIECE_VALUE[p as keyof typeof PIECE_VALUE], 0);
  if (v(lost) - v(won) < 1) return null;
  const say = (xs: string[]) => {
    const sorted = [...xs].sort((a, b) => PIECE_VALUE[b as 'p'] - PIECE_VALUE[a as 'p']);
    const pawns = sorted.filter((p) => p === 'p').length;
    const rest = sorted.filter((p) => p !== 'p').map((p) => `a ${NAME[p]}`);
    return list([...rest, ...(pawns ? [pawns === 1 ? 'a pawn' : `${pawns} pawns`] : [])]);
  };
  return won.length ? `${say(lost)} for ${say(won)}` : say(lost);
}

const pawns = (cp: number) => {
  const n = Math.round(cp / 50) / 2;
  return n === 1 ? 'about a pawn' : `about ${n} pawns`;
};

/** "You are clearly better", from the mover's side. */
function standing(cp: number): string {
  if (cp >= 9000) return 'you have a forced checkmate';
  if (cp >= 300) return 'you are winning';
  if (cp >= 120) return 'you are clearly better';
  if (cp >= 40) return 'you are slightly better';
  if (cp > -40) return 'the game stays level';
  if (cp > -120) return 'you are only slightly worse';
  return 'you make it harder for your opponent';
}

/** Finishes a step by tying its words to the board. */
const linked = (step: LessonStep, ctx: Omit<LinkContext, 'fen' | 'endFen'>): LessonStep => ({
  ...step,
  links: linkWords(step.text, { ...ctx, fen: step.fen, endFen: step.play?.[step.play.length - 1]?.fen ?? step.fen }),
});

const frames = (moves: Move[]) => moves.map((m) => ({ fen: m.after, from: m.from, to: m.to }));

/** Says what the better move does, using only what can be read off the board. */
function betterText(best: Move, me: Color, cp: number): string {
  let why: string;
  if (best.san.includes('#')) return `${best.san} was checkmate.`;
  if (best.captured) why = `It takes the ${NAME[best.captured]}`;
  else if (best.san.startsWith('O-O')) why = 'It gets your king to safety';
  else if (best.san.includes('+')) why = 'It gives check';
  else {
    const hits = threatsFrom(best.after, best.to, me === 'w' ? 'b' : 'w');
    const wasHanging = threatsOn(best.before, best.from, me);
    why = hits.length ? `It attacks the ${hits[0]!.name} on ${hits[0]!.square}` : wasHanging ? `It moves your ${NAME[best.piece]} out of danger` : '';
  }
  return why ? `Better was ${best.san}. ${why}, and ${standing(cp)}.` : `Better was ${best.san}. After that ${standing(cp)}.`;
}

function threatsOn(fen: string, sq: string, me: Color): boolean {
  const c = new Chess(fen);
  return c.isAttacked(sq as Square, me === 'w' ? 'b' : 'w') && !c.isAttacked(sq as Square, me);
}

export function buildLesson(a: MoveAnalysis): LessonStep[] {
  const me = a.color;
  const mine = (white: number) => (me === 'w' ? white : -white);
  const line = playSanLine(a.fenAfter, a.replyLineSan);
  const best = playSanLine(a.fenBefore, [a.bestSan])[0];
  const played = { from: a.uci.slice(0, 2), to: a.uci.slice(2, 4) };
  const steps: LessonStep[] = [];
  const evalAfter = mine(a.evalAfterWhite);
  const evalBefore = mine(a.evalBeforeWhite);
  const mated = evalAfter <= -9000;
  const reply = line[0];
  const own = playSanLine(a.fenBefore, [a.san]);
  const push = (step: LessonStep, ctx: Omit<LinkContext, 'fen' | 'endFen' | 'me'>) => steps.push(linked(step, { me, ...ctx }));

  // 1 · the reply, or the chance that was missed
  if (evalBefore >= 9000 && !mated) push({ text: `${a.san} lets a forced checkmate slip away.`, fen: a.fenAfter, hot: [played.to] }, { done: own });
  else if (mated) push({ text: `${a.san} allows a forced checkmate.`, fen: a.fenAfter, hot: [played.to] }, { done: own });
  else push({ text: `${a.san} costs you ${pawns(a.cpLoss)}. Here is what your opponent can do now.`, fen: a.fenAfter, hot: [played.to] }, { done: own });

  // 2 · the punishing move and what it hits
  if (reply) {
    const hits = threatsFrom(reply.after, reply.to, me).slice(0, 2);
    const what: string[] = [];
    if (reply.san.includes('#')) what.push('gives checkmate');
    else if (reply.san.includes('+')) what.push('gives check');
    if (hits.length) what.push(`attacks ${list(hits.map((h) => `your ${h.name} on ${h.square}`))}`);
    const who = `The ${NAME[reply.piece]}`;
    const also = what.length ? ` It ${list(what)}.` : '';
    const text = reply.san.startsWith('O-O')
      ? `Your opponent simply castles with ${reply.san}.`
      : reply.captured
        ? `${who} takes your ${NAME[reply.captured]} on ${reply.to}.${also}`
        : what.length
          ? `${who} goes to ${reply.to}.${also}`
          : `The strongest reply is ${reply.san}.`;
    const attacks = hits.map((h) => ({ from: reply.to, to: h.square }));
    push(
      {
        text,
        fen: a.fenAfter,
        play: frames([reply]),
        arrows: attacks.map((x) => ({ ...x, kind: 'threat' as const })),
        hot: reply.captured ? [reply.to] : [],
      },
      { done: [reply], about: [reply.to], attacks },
    );
  }

  // 3 · where the line leads, when it tells more than the reply alone
  const rest = line.slice(1);
  if (rest.length >= 1) {
    const last = rest[rest.length - 1]!;
    // Only claim a loss when nothing is left hanging at the end of the line and the engine's verdict agrees.
    const unsettled = !!last.captured && last.color !== me && new Chess(last.after).isAttacked(last.to, me);
    const net = netLoss([...own, ...line], me);
    const loss = net && !unsettled && a.cpLoss >= 80 && evalAfter < 0 ? net : null;
    const text = last.san.includes('#') && last.color !== me ? 'If you carry on, it ends in checkmate.' : loss ? `Play it out and you have given up ${loss}.` : null;
    if (text) {
      const king = new Chess(last.after).findPiece({ type: 'k', color: me })[0];
      // Name the moves too, so each word can light up as the board plays it.
      const moves = `${rest.map((m) => m.san).join(', ')}. ${text}`;
      const fits = moves.length <= STEP_CHARS;
      push(
        { text: fits ? moves : text, say: text, fen: reply!.after, play: frames(rest), hot: last.san.includes('#') && king ? [king] : [last.to] },
        { played: fits ? rest : undefined },
      );
    }
  }

  // 4 · the better move
  if (best)
    push({ text: betterText(best, me, evalBefore), fen: a.fenBefore, arrows: [{ from: best.from, to: best.to, kind: 'better' }] }, { better: best, about: [best.captured ? best.to : best.from] });
  return steps;
}

/** Longest text one step may carry: it has to fit under the board without scrolling. */
export const STEP_CHARS = 150;

/** Cuts prose into pages at sentence ends, so nothing has to scroll. */
export function paginate(text: string, max = STEP_CHARS): string[] {
  // A full stop after a digit ("12. Nf3") doesn't end a sentence.
  const sentences = text.trim().split(/(?<=(?<!\d)[.!?]["”’)]?)\s+/).map((x) => `${x} `);
  const out: string[] = [];
  let cur = '';
  const flush = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (const s of sentences) {
    if (cur && (cur + s).trim().length > max) flush();
    if (s.trim().length <= max) {
      cur += s;
      continue;
    }
    for (const w of s.trim().split(/\s+/)) {
      if (cur && `${cur} ${w}`.length > max) flush();
      cur = cur ? `${cur.trimEnd()} ${w}` : w;
    }
    cur += ' ';
  }
  flush();
  return out;
}

/** The AI's explanation as steps: what went wrong over the position you reached, the idea over the better move. */
export function explanationSteps(a: MoveAnalysis, e: ExplainMoveOutput): LessonStep[] {
  const b = { from: a.bestUci.slice(0, 2), to: a.bestUci.slice(2, 4), kind: 'better' as const };
  const me = a.color;
  const done = playSanLine(a.fenBefore, [a.san]);
  const better = playSanLine(a.fenBefore, [a.bestSan])[0];
  return [
    ...paginate(e.summary).map((text) => linked({ text, fen: a.fenAfter, hot: [a.uci.slice(2, 4)] }, { me, done })),
    ...paginate(e.idea).map((text) => linked({ text, fen: a.fenBefore, arrows: [b] }, { me, better })),
  ];
}

export const SKILLS: readonly { id: SkillId; name: string; line: string; piece: 'P' | 'N' | 'B' | 'Q' | 'K'; level: PlayerLevel; rating: number }[] = [
  { id: 'apprentice', name: 'Apprentice', line: 'I know how the pieces move, more or less', piece: 'P', level: 'beginner', rating: 400 },
  { id: 'amateur', name: 'Amateur', line: 'I play for fun and still lose pieces', piece: 'N', level: 'beginner', rating: 800 },
  { id: 'regular', name: 'Regular', line: 'I play often and know a few openings', piece: 'B', level: 'intermediate', rating: 1300 },
  { id: 'expert', name: 'Expert', line: 'I play tournaments or hold a strong online rating', piece: 'Q', level: 'advanced', rating: 1900 },
  { id: 'grandmaster', name: 'Grandmaster', line: 'Give me the hardest game you have', piece: 'K', level: 'advanced', rating: 2500 },
];
