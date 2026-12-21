/** Move classification from centipawn loss. Pure and unit-tested. */

export type Verdict = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export const THRESHOLDS = {
  best: 10,
  good: 50,
  inaccuracy: 100,
  mistake: 250,
} as const;

/** Evals beyond this are clamped, so a position that is lost anyway is not called a blunder. */
export const EVAL_CLAMP = 1000;

const clamp = (v: number) => Math.max(-EVAL_CLAMP, Math.min(EVAL_CLAMP, v));

/**
 * Centipawn loss for the mover.
 * @param bestCp eval (mover's POV) after the engine's best move
 * @param playedCp eval (mover's POV) after the move actually played
 */
export function centipawnLoss(bestCp: number, playedCp: number): number {
  return Math.max(0, Math.round(clamp(bestCp) - clamp(playedCp)));
}

export function classifyCpLoss(cpLoss: number, playedIsBest = false): Verdict {
  if (playedIsBest || cpLoss <= THRESHOLDS.best) return 'best';
  if (cpLoss <= THRESHOLDS.good) return 'good';
  if (cpLoss <= THRESHOLDS.inaccuracy) return 'inaccuracy';
  if (cpLoss <= THRESHOLDS.mistake) return 'mistake';
  return 'blunder';
}

/** Still this far ahead after the move (mover's POV)? Then the verdict is capped at "good". */
export const STILL_WINNING = 500;

export function classifyMove(bestCp: number, playedCp: number, playedIsBest = false) {
  const cpLoss = playedIsBest ? 0 : centipawnLoss(bestCp, playedCp);
  let verdict = classifyCpLoss(cpLoss, playedIsBest);
  if (playedCp >= STILL_WINNING && verdict !== 'best') verdict = 'good';
  return { cpLoss, verdict };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  best: 'Best',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

export function isError(v: Verdict) {
  return v === 'mistake' || v === 'blunder';
}

/** Simple accuracy score 0..100 from average cp loss (approximation for display only). */
export function accuracyFromCpLoss(losses: number[]): number {
  if (losses.length === 0) return 100;
  const avg = losses.reduce((a, b) => a + Math.min(b, 1000), 0) / losses.length;
  return Math.round(Math.max(0, Math.min(100, 103 * Math.exp(-0.01 * avg) - 3)));
}
