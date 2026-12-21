/**
 * Turns chess notation into words a speech synthesizer reads naturally
 * ("Nxf3+" → "knight takes f 3, check"). Pure and unit-tested.
 */
import type { MoveAnalysis } from '../coach/types';

const PIECE_WORD: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };

/** One SAN token, e.g. "Nbxd7+", "exd5", "e8=Q#", "O-O-O". Exported for tests. */
export const SAN_RE = /^(?:(O-O(?:-O)?)|([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?)([+#])?[!?]*$/;

const square = (sq: string) => `${sq[0]} ${sq[1]}`;

/** Spoken form of one SAN move, or null if it isn't SAN. */
export function sanToSpeech(san: string): string | null {
  const m = SAN_RE.exec(san);
  if (!m) return null;
  const [, castle, piece, fromFile, fromRank, capture, to, promo, suffix] = m;
  let out: string;
  if (castle) out = castle === 'O-O' ? 'castles kingside' : 'castles queenside';
  else {
    const parts: string[] = [];
    if (piece) parts.push(PIECE_WORD[piece]!);
    if (fromFile || fromRank) parts.push([fromFile, fromRank].filter(Boolean).join(' '));
    if (capture) parts.push('takes');
    parts.push(square(to!));
    if (promo) parts.push(`promotes to ${PIECE_WORD[promo]}`);
    out = parts.join(' ');
  }
  if (suffix === '+') out += ', check';
  if (suffix === '#') out += ', checkmate';
  return out;
}

/**
 * Makes coach text speakable: SAN moves become words, "12...Nf6" loses its dots,
 * evals like "+1.5" read as "plus 1.5". Everything else is left alone.
 */
export function textToSpeech(text: string): string {
  return text
    .replace(/(?<![\w.])(\d+)\.(?:\.\.)?\s*(?=(?:O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]))/g, 'move $1, ')
    .replace(/([+−-])(\d+\.\d)\b/g, (_, sign: string, n: string) => `${sign === '+' ? 'plus' : 'minus'} ${n}`)
    .replace(/(^|[\s(“"'])((?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?)(?=$|[\s,.;:!?)”"'])/g, (all, pre: string, tok: string) => {
      const s = sanToSpeech(tok);
      return s ? `${pre}${s}` : all;
    })
    .replace(/\s*→\s*/g, ' to ')
    .replace(/\s+/g, ' ')
    .trim();
}

const VERDICT_WORD: Record<MoveAnalysis['verdict'], string> = {
  best: 'Best move',
  good: 'Good move',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

/** Short spoken verdict after a player's move. Engine data only. */
export function verdictSpeech(a: MoveAnalysis): string {
  if (a.san.endsWith('#')) return 'Checkmate. Well played!';
  const head = `${VERDICT_WORD[a.verdict]}.`;
  if (a.verdict === 'best' || a.verdict === 'good') return head;
  const loss = (a.cpLoss / 100).toFixed(1);
  const best = sanToSpeech(a.bestSan) ?? a.bestSan;
  return `${head} About ${loss} pawns lost. Better was ${best}.`;
}

/** "Engine plays knight f 6." */
export function engineMoveSpeech(san: string): string {
  return `Engine plays ${sanToSpeech(san) ?? san}.`;
}
