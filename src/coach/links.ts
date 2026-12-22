/**
 * Ties the coach's words to the board: finds the pieces, squares and moves a sentence names, and
 * where each one stands. A word is only linked when it can mean one thing on this board, because a
 * wrong link teaches worse than none. "Your knight" with two knights left stays plain text.
 */
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';

/** What a link is about; the board and the word share its colour. */
export type LinkTone = 'foe' | 'foe2' | 'mine' | 'mine2' | 'mine3' | 'better' | 'square';

export interface WordLink {
  /** Position of the linked words in the text. */
  start: number;
  end: number;
  square: string;
  tone: LinkTone;
  /** A move or an attack to draw as a line. */
  ray?: { from: string; to: string };
  /** For a move the board acts out: how many moves have been played when this one stands. */
  ply?: number;
}

export interface LinkContext {
  /** Position the step opens in, and the one it ends in. */
  fen: string;
  endFen: string;
  me: Color;
  /** Moves the board plays during the step, when the text lists them in order. */
  played?: Move[];
  /** Moves already on the board, such as the mistake itself. */
  done?: Move[];
  better?: Move;
  /** Squares of the pieces the sentence is about: they settle what "the queen" means. */
  about?: string[];
  attacks?: { from: string; to: string }[];
}

const TYPE: Record<string, PieceSymbol> = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
const SAN = String.raw`(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?`;
const OWNER = String.raw`(?:(your opponent['’]s|the opponent['’]s|your|my|their|white['’]s|black['’]s|the|this|that) )?`;
const PIECE = String.raw`(pawn|knight|bishop|rook|queen|king)(?: (?:on|at) ([a-h][1-8]))?(?![\w-])`;
/** "King safety" and "knight fork" are ideas, not pieces. */
const IDEA = /^ (?:safety|side|pair|structure|chain|cent(?:er|re)|storm|push|fork|end(?:game|ing)|moves?|trades?|exchange|sacrifice|checks?|break)\b/i;
const TOKEN = new RegExp(String.raw`(?<![\w-])(?:(${SAN})(?![\w=])|${OWNER}${PIECE}|(checkmate)|([a-h][1-8])(?![\w=]))`, 'gi');

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
const bare = (san: string) => san.replace(/[+#]$/, '');

function ownerOf(word: string | undefined, me: Color): Color | null | undefined {
  const w = word?.toLowerCase().replace('’', "'");
  if (!w) return undefined;
  if (w === 'your' || w === 'my') return me;
  if (w === "white's") return 'w';
  if (w === "black's") return 'b';
  if (w === 'the' || w === 'this' || w === 'that') return null;
  return other(me);
}

export function linkWords(text: string, ctx: LinkContext): WordLink[] {
  const end = new Chess(ctx.endFen);
  const open = new Chess(ctx.fen);
  const { me, about = [] } = ctx;
  const links: WordLink[] = [];
  const tones = new Map<string, LinkTone>();
  let nextMove = 0;

  const toneFor = (square: string, color: Color | null): LinkTone => {
    const known = tones.get(square);
    if (known) return known;
    const used = new Set(tones.values());
    const choices: LinkTone[] = color === null ? ['square'] : color === me ? ['mine', 'mine2', 'mine3'] : ['foe', 'foe2'];
    const tone = choices.find((t) => !used.has(t)) ?? choices[choices.length - 1]!;
    tones.set(square, tone);
    return tone;
  };
  const add = (start: number, length: number, square: string, color: Color | null, more: Partial<WordLink> = {}) => {
    // Saying it twice in one sentence needs only one link.
    if (more.ply === undefined && !more.ray && links.some((l) => l.square === square)) return;
    if (more.tone) tones.set(square, more.tone);
    links.push({ start, end: start + length, square, tone: toneFor(square, color), ...more });
  };
  const attack = (square: string) => {
    const a = ctx.attacks?.find((x) => x.to === square);
    return a ? { ray: a } : {};
  };

  const san = (raw: string, start: number) => {
    const same = (m: Move) => bare(m.san) === bare(raw);
    const inLine = ctx.played?.findIndex((m, i) => i >= nextMove && same(m)) ?? -1;
    if (inLine >= 0) {
      const m = ctx.played![inLine]!;
      nextMove = inLine + 1;
      add(start, raw.length, m.to, m.color, { ray: { from: m.from, to: m.to }, ply: inLine + 1, tone: m.color === me ? 'mine' : 'foe' });
      return true;
    }
    if (ctx.better && same(ctx.better)) {
      const { from, to } = ctx.better;
      add(start, raw.length, from, me, { ray: { from, to }, tone: 'better' });
      return true;
    }
    const done = ctx.done?.find(same);
    if (done) {
      add(start, raw.length, done.to, done.color);
      return true;
    }
    return false;
  };
  const legal = (raw: string, start: number) => {
    try {
      const m = new Chess(ctx.endFen).move(raw);
      add(start, raw.length, m.from, m.color, { ray: { from: m.from, to: m.to } });
    } catch {
      /* not a move here: leave the word plain */
    }
  };

  for (const m of text.matchAll(TOKEN)) {
    const [whole, move, owner, name, on, mate, square] = m;
    const start = m.index;
    if (move) {
      // The search ignores case for words, but "bxc3" and "Bxc3" are different moves.
      if (!san(move, start) && new RegExp(`^${SAN}$`).test(move)) legal(move, start);
    } else if (name) {
      const type = TYPE[name.toLowerCase()]!;
      const color = ownerOf(owner, me);
      const at = start + (owner ? owner.length + 1 : 0);
      const length = whole.length - (at - start);
      const fits = (p: { type: PieceSymbol; color: Color } | undefined) => !!p && p.type === type && (color == null || p.color === color);
      if (on) {
        // A piece that has just been taken stood there when the step opened.
        const here = end.get(on as Square);
        const p = fits(here) ? here : open.get(on as Square);
        if (fits(p)) add(at, length, on, p!.color, attack(on));
        continue;
      }
      if (color === undefined || IDEA.test(text.slice(start + whole.length))) continue;
      const all = (['w', 'b'] as const).filter((c) => color === null || c === color).flatMap((c) => end.findPiece({ type, color: c }));
      const named = all.filter((s) => about.includes(s));
      const only = named.length === 1 ? named[0]! : all.length === 1 ? all[0]! : null;
      if (only) add(at, length, only, end.get(only)!.color, attack(only));
    } else if (mate) {
      if (!end.isCheckmate()) continue;
      const loser = end.turn();
      const king = end.findPiece({ type: 'k', color: loser })[0]!;
      const by = end.attackers(king, other(loser))[0];
      add(start, whole.length, king, loser, by ? { ray: { from: by, to: king } } : {});
    } else if (square && /^[a-h]/.test(square)) {
      if (san(square, start)) continue;
      const p = end.get(square as Square);
      add(start, whole.length, square, p ? p.color : null, attack(square));
    }
  }
  return links;
}
