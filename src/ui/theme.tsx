import type { CSSProperties } from 'react';
import type { ChessboardOptions } from 'react-chessboard';
import type { LinkTone } from '../coach/links';

/**
 * Staunton Club theme for every board in the app.
 * Boxwood and walnut squares, a walnut frame with a gold hairline (see .board-wrap in styles.css),
 * and the app's own piece silhouettes (drawn for this project, 100 × 100 grid).
 */

export const BOARD_COLORS = {
  light: 'oklch(0.92 0.04 85)',
  dark: 'oklch(0.62 0.07 55)',
  ink: 'oklch(0.25 0.03 50)',
  ivory: 'oklch(0.98 0.015 85)',
  ebony: 'oklch(0.24 0.03 40)',
  gold: 'oklch(0.85 0.05 80)',
};

/** Square highlights and arrows, shared so every board speaks the same visual language. */
export const HL = {
  last: { background: 'oklch(0.78 0.11 80 / 0.5)' } as CSSProperties,
  lastTo: { background: 'oklch(0.78 0.11 80 / 0.62)' } as CSSProperties,
  selected: { background: 'oklch(0.42 0.09 155 / 0.45)' } as CSSProperties,
  target: { background: 'radial-gradient(circle, oklch(0.25 0.03 50 / 0.42) 20%, transparent 22%)' } as CSSProperties,
  /** Outlined by the coach: the piece or square the step is about. */
  hot: { boxShadow: 'inset 0 0 0 3px oklch(0.48 0.16 25)' } as CSSProperties,
  mark: { background: 'oklch(0.78 0.11 80 / 0.5)' } as CSSProperties,
};
export const ARROW = {
  /** Engine's best move: green. */
  best: 'oklch(0.48 0.11 155 / 0.85)',
  /** The move that was played (your mistake): mahogany red. */
  played: 'oklch(0.48 0.16 25 / 0.8)',
  /** Engine ideas, strongest first: ink blue, fading with rank. */
  ideas: ['oklch(0.45 0.12 250 / 0.85)', 'oklch(0.45 0.12 250 / 0.55)', 'oklch(0.45 0.12 250 / 0.35)'],
  /** The book move in "Learn an opening": gold. */
  book: 'oklch(0.62 0.13 75 / 0.9)',
};

/** Pieces and moves the coach names: the word and its square share one of these. Red is always the opponent, green the better move. */
export const TONES: Record<LinkTone, string> = {
  foe: 'oklch(0.48 0.16 25)',
  foe2: 'oklch(0.5 0.12 50)',
  mine: 'oklch(0.45 0.12 250)',
  mine2: 'oklch(0.42 0.13 335)',
  mine3: 'oklch(0.45 0.08 200)',
  better: 'oklch(0.46 0.11 155)',
  square: 'oklch(0.45 0.07 90)',
};

const C = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** Piece silhouettes: [body, detail lines]. Also cut into tiles by the thinking animation. */
export const SHAPES: Record<string, [string, string]> = {
  P: [C(50, 34, 13) + 'M37 84L41 56Q50 49 59 56L63 84ZM28 84H72V92H28Z', ''],
  R: ['M30 92H70V84H64L61 44H67V20H59V28H54V20H46V28H41V20H33V44H39L36 84H30Z', 'M40 52H60'],
  B: ['M50 12C63 25 69 40 62 56L66 84H72V92H28V84H34L38 56C31 40 37 25 50 12Z', 'M56 26L44 44'],
  N: ['M30 92H72V84H67C70 58 64 32 44 16L42 25L28 40L33 51L46 46C43 61 33 70 33 84H30Z', C(44, 32, 3)],
  Q: ['M28 92H72V84H65L75 32L60 50L50 22L40 50L25 32L35 84H28Z', C(25, 28, 4) + C(50, 18, 4) + C(75, 28, 4)],
  K: ['M28 92H72V84H65L70 44H30L35 84H28ZM46 8H54V18H64V26H54V38H46V26H36V18H46Z', 'M36 60H64'],
};

function piece(color: 'w' | 'b', type: string) {
  const [body, detail] = SHAPES[type]!;
  const fill = color === 'w' ? BOARD_COLORS.ivory : BOARD_COLORS.ebony;
  const stroke = color === 'w' ? BOARD_COLORS.ink : 'oklch(0.18 0.02 40)';
  const det = color === 'w' ? BOARD_COLORS.ink : BOARD_COLORS.gold;
  return (props?: { svgStyle?: CSSProperties }) => (
    <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ ...props?.svgStyle, filter: 'drop-shadow(0 2px 1px oklch(0.2 0.03 40 / 0.35))' }}>
      <path d={body} fill={fill} stroke={stroke} strokeWidth={2.5} strokeLinejoin="round" />
      {detail && <path d={detail} fill="none" stroke={det} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

const PIECES: NonNullable<ChessboardOptions['pieces']> = {};
for (const c of ['w', 'b'] as const) for (const t of Object.keys(SHAPES)) PIECES[c + t] = piece(c, t);

/** A piece on its own, for opponents, levels and lists. */
export function PieceIcon({ color, type }: { color: 'w' | 'b'; type: 'P' | 'N' | 'B' | 'R' | 'Q' | 'K' }) {
  return (
    <span className="disc" aria-hidden="true">
      {piece(color, type)()}
    </span>
  );
}

const notation: CSSProperties = { fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '12px', fontWeight: 600 };

/** Spread into every <Chessboard options={{ ...BOARD, ... }} />. */
export const BOARD: Partial<ChessboardOptions> = {
  pieces: PIECES,
  darkSquareStyle: { backgroundColor: BOARD_COLORS.dark },
  lightSquareStyle: { backgroundColor: BOARD_COLORS.light },
  darkSquareNotationStyle: { ...notation, color: BOARD_COLORS.light },
  lightSquareNotationStyle: { ...notation, color: 'oklch(0.45 0.06 55)' },
  alphaNotationStyle: { ...notation, right: '3px', bottom: '1px' },
  numericNotationStyle: { ...notation, left: '3px', top: '1px' },
  dropSquareStyle: { boxShadow: 'inset 0 0 0 3px oklch(0.7 0.09 80)' },
};
