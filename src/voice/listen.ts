/**
 * Turns a speech-recognition transcript into a legal move or a coach command.
 * Every move is matched against chess.js's legal moves, so a misheard phrase can never
 * produce an illegal move. Pure and unit-tested.
 */
import { Chess, type Move } from 'chess.js';

export type VoiceCommand = 'hint' | 'why' | 'undo' | 'flip' | 'repeat';

export type SpokenResult =
  | { kind: 'move'; san: string; from: string; to: string; promotion?: string }
  | { kind: 'ambiguous'; options: string[] }
  | { kind: 'command'; command: VoiceCommand }
  | { kind: 'none' };

type Atom =
  | { t: 'piece'; p: 'k' | 'q' | 'r' | 'b' | 'n' | 'p' }
  | { t: 'file'; f: string }
  | { t: 'rank'; r: string }
  | { t: 'square'; sq: string }
  | { t: 'capture' }
  | { t: 'promote' }
  | { t: 'castle'; side?: 'k' | 'q' }
  | { t: 'side'; side: 'k' | 'q' };

const PIECES: Record<string, 'k' | 'q' | 'r' | 'b' | 'n' | 'p'> = {
  king: 'k',
  queen: 'q',
  queens: 'q',
  rook: 'r',
  rooks: 'r',
  rock: 'r',
  ruck: 'r',
  bishop: 'b',
  bishops: 'b',
  knight: 'n',
  knights: 'n',
  night: 'n',
  nights: 'n',
  nite: 'n',
  horse: 'n',
  pawn: 'p',
  pawns: 'p',
  porn: 'p',
  prawn: 'p',
};

const FILES: Record<string, string> = {
  a: 'a', alpha: 'a', ay: 'a',
  b: 'b', be: 'b', bee: 'b', bravo: 'b',
  c: 'c', see: 'c', sea: 'c', si: 'c', charlie: 'c',
  d: 'd', dee: 'd', delta: 'd',
  e: 'e', ee: 'e', echo: 'e',
  f: 'f', ef: 'f', eff: 'f', foxtrot: 'f',
  g: 'g', gee: 'g', ji: 'g', golf: 'g',
  h: 'h', aitch: 'h', age: 'h', hotel: 'h',
};

/** Words that are file names only when a rank follows ("a 4", "see 3"); alone they're ordinary English. */
const AMBIGUOUS_ALONE = new Set(['a', 'ay', 'be', 'see', 'sea', 'si', 'ee', 'age', 'ef']);

const RANKS: Record<string, string> = {
  '1': '1', one: '1', won: '1',
  '2': '2', two: '2', to: '2', too: '2',
  '3': '3', three: '3', tree: '3',
  '4': '4', four: '4', for: '4', fore: '4',
  '5': '5', five: '5',
  '6': '6', six: '6', sex: '6',
  '7': '7', seven: '7',
  '8': '8', eight: '8', ate: '8',
};

const COMMANDS: [RegExp, VoiceCommand][] = [
  [/\b(hint|help|clue)\b/, 'hint'],
  [/\b(why|explain)\b/, 'why'],
  [/\b(undo|take ?back|takeback)\b/, 'undo'],
  [/\b(flip|rotate)\b/, 'flip'],
  [/\b(repeat|again|say that again)\b/, 'repeat'],
];

/** Lexes a transcript into chess atoms; unknown words are skipped. Exported for tests. */
export function atomize(transcript: string): Atom[] {
  const words = transcript
    .toLowerCase()
    .replace(/[-–]/g, ' ')
    .replace(/[^a-z0-9= ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const out: Atom[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    // Recognisers often return SAN-ish tokens directly: "e4", "nf3", "nxe5", "bxc6", "e8q".
    const tok = /^([kqrbn])?([a-h])?([1-8])?(x)?([a-h][1-8])(=?[qrbn])?$/.exec(w);
    if (tok) {
      if (tok[1]) out.push({ t: 'piece', p: tok[1] as 'k' });
      if (tok[2]) out.push({ t: 'file', f: tok[2] });
      if (tok[3]) out.push({ t: 'rank', r: tok[3] });
      if (tok[4]) out.push({ t: 'capture' });
      out.push({ t: 'square', sq: tok[5]! });
      if (tok[6]) {
        out.push({ t: 'promote' });
        out.push({ t: 'piece', p: tok[6].replace('=', '') as 'q' });
      }
      continue;
    }
    if (w in PIECES) out.push({ t: 'piece', p: PIECES[w]! });
    else if (['takes', 'take', 'captures', 'capture', 'x'].includes(w)) out.push({ t: 'capture' });
    else if (['promotes', 'promote', 'promoting', 'equals', '='].includes(w)) out.push({ t: 'promote' });
    else if (['castle', 'castles', 'castling'].includes(w)) out.push({ t: 'castle' });
    else if (['short', 'kingside'].includes(w)) out.push({ t: 'side', side: 'k' });
    else if (['long', 'queenside'].includes(w)) out.push({ t: 'side', side: 'q' });
    else if (w === 'side' && out.length && out[out.length - 1]!.t === 'piece') {
      // "king side" / "queen side"
      const prev = out.pop() as { t: 'piece'; p: string };
      out.push({ t: 'side', side: prev.p === 'q' ? 'q' : 'k' });
    } else if (w in FILES && i + 1 < words.length && words[i + 1]! in RANKS) {
      out.push({ t: 'square', sq: FILES[w]! + RANKS[words[i + 1]!]! });
      i++;
    } else if (/^[a-h][1-8]$/.test(w)) out.push({ t: 'square', sq: w });
    else if (w in RANKS && out.length && out[out.length - 1]!.t === 'file') {
      const f = out.pop() as { t: 'file'; f: string };
      out.push({ t: 'square', sq: f.f + RANKS[w]! });
    } else if (w in FILES && !AMBIGUOUS_ALONE.has(w)) out.push({ t: 'file', f: FILES[w]! });
    else if (w in RANKS && /^\d$/.test(w)) out.push({ t: 'rank', r: w });
  }
  return out;
}

/** Parses one transcript against the position. */
export function parseSpoken(transcript: string, fen: string): SpokenResult {
  const text = transcript.toLowerCase();
  const atoms = atomize(text);
  const hasMoveWords = atoms.some((a) => a.t === 'square' || a.t === 'castle');
  if (!hasMoveWords) {
    for (const [re, command] of COMMANDS) if (re.test(text)) return { kind: 'command', command };
    return { kind: 'none' };
  }

  let legal: Move[];
  try {
    legal = new Chess(fen).moves({ verbose: true });
  } catch {
    return { kind: 'none' };
  }
  const pick = (ms: Move[]): SpokenResult => {
    const uniq = [...new Map(ms.map((m) => [m.san, m])).values()];
    if (uniq.length === 1) {
      const m = uniq[0]!;
      return { kind: 'move', san: m.san, from: m.from, to: m.to, promotion: m.promotion };
    }
    if (uniq.length > 1) return { kind: 'ambiguous', options: uniq.map((m) => m.san).sort() };
    return { kind: 'none' };
  };

  // Castling: "castle", "castles short", "castle king side", "long castle".
  if (atoms.some((a) => a.t === 'castle')) {
    const side = atoms.find((a): a is { t: 'side'; side: 'k' | 'q' } => a.t === 'side')?.side;
    const castles = legal.filter((m) => m.san.startsWith('O-O')).filter((m) => !side || m.san.startsWith('O-O-O') === (side === 'q'));
    return pick(castles);
  }

  const squares = atoms.filter((a): a is { t: 'square'; sq: string } => a.t === 'square').map((a) => a.sq);
  const to = squares[squares.length - 1]!;
  const from = squares.length > 1 ? squares[0] : undefined;
  const capture = atoms.some((a) => a.t === 'capture');
  // Atoms before the destination describe the mover ("knight b d2", "e takes d5");
  // a piece after it is a promotion ("e8 queen", "e8 promotes to knight").
  const toIdx = atoms.findIndex((a) => a.t === 'square' && a.sq === to);
  const before = atoms.slice(0, toIdx);
  const after = atoms.slice(toIdx + 1);
  const firstPiece = (before.find((a) => a.t === 'piece') as { p: string } | undefined)?.p;
  const promoPiece = (after.find((a) => a.t === 'piece') as { p: string } | undefined)?.p;
  const fromFile = (before.find((a) => a.t === 'file') as { f: string } | undefined)?.f;
  const fromRank = (before.find((a) => a.t === 'rank') as { r: string } | undefined)?.r;

  let cands = legal.filter((m) => m.to === to);
  if (from) cands = cands.filter((m) => m.from === from);
  if (fromFile) cands = cands.filter((m) => m.from[0] === fromFile);
  if (fromRank) cands = cands.filter((m) => m.from[1] === fromRank);
  if (capture) cands = cands.filter((m) => m.captured);
  if (firstPiece) cands = cands.filter((m) => m.piece === firstPiece);
  else if (!from && cands.some((m) => m.piece === 'p')) cands = cands.filter((m) => m.piece === 'p'); // "e4" means the pawn
  if (cands.some((m) => m.promotion)) {
    const want = promoPiece ?? 'q';
    cands = cands.filter((m) => m.promotion === want);
  }
  return pick(cands);
}

/** Tries each recognition alternative in order; the first that parses wins. */
export function parseAlternatives(transcripts: string[], fen: string): { result: SpokenResult; heard: string } {
  let fallback: { result: SpokenResult; heard: string } | null = null;
  for (const t of transcripts) {
    const r = parseSpoken(t, fen);
    if (r.kind === 'move' || r.kind === 'command') return { result: r, heard: t };
    if (r.kind === 'ambiguous' && !fallback) fallback = { result: r, heard: t };
  }
  return fallback ?? { result: { kind: 'none' }, heard: transcripts[0] ?? '' };
}
