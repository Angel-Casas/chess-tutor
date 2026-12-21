import ecoData from '../data/eco.json';

export interface Opening {
  eco: string;
  name: string;
  moves: string[];
}

export const OPENINGS: Opening[] = (ecoData as { eco: string; name: string; moves: string }[]).map((o) => ({
  eco: o.eco,
  name: o.name,
  moves: o.moves.split(' '),
}));

const strip = (san: string) => san.replace(/[+#!?]+$/, '');

/** Longest bundled opening whose move list is a prefix of the game's SAN moves. */
export function identifyOpening(movesSan: string[]): Opening | null {
  const game = movesSan.map(strip);
  let best: Opening | null = null;
  for (const o of OPENINGS) {
    if (o.moves.length > game.length) continue;
    if (best && o.moves.length <= best.moves.length) continue;
    if (o.moves.every((m, i) => strip(m) === game[i])) best = o;
  }
  return best;
}
