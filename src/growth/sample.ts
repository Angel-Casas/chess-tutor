/**
 * Made-up games for the "See an example" preview on an empty Growth tab, so a new player can
 * see what the section becomes. Deterministic; never stored.
 */
import { accuracyFromCpLoss, classifyCpLoss } from '../coach/classify';
import type { MoveAnalysis, WeaknessTag } from '../coach/types';
import type { GrowthExtras, GrowthGame } from './metrics';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PIECES = ['N', 'B', 'R', 'Q', ''];

export const SAMPLE_EXTRAS: GrowthExtras = { puzzleReps: 31, puzzlesMastered: 2, linesLearned: 3 };

export function sampleGames(now: number, count = 38): GrowthGame[] {
  const r = rng(7);
  const games: GrowthGame[] = [];
  const span = 75 * 86_400_000;
  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1); // 0 = first game, 1 = latest
    const at = now - span + Math.round(progress * span) - Math.round(r() * 20 * 3_600_000);
    const color = r() < 0.5 ? 'w' : 'b';
    const n = 24 + Math.floor(r() * 18);
    const moves: MoveAnalysis[] = [];
    for (let ply = 0; ply < n; ply++) {
      const phase = ply < 10 ? 'opening' : ply < 28 ? 'middlegame' : 'endgame';
      // Mistakes get rarer as the sample player improves; hanging pieces improve the most.
      const errP = (phase === 'endgame' ? 0.16 : 0.11) * (1 - 0.55 * progress);
      let cp = Math.round(r() * 35);
      const tags: WeaknessTag[] = [];
      if (r() < errP) {
        cp = 110 + Math.round(r() * (progress > 0.85 ? 130 : 320)); // lately: mistakes, but no blunders
        const t = r();
        if (t < 0.4 * (1 - 0.6 * progress) + 0.1) tags.push('hanging_piece');
        else if (t < 0.7) tags.push('missed_tactic');
        else tags.push('king_safety');
        if (phase === 'opening') tags.push('opening_phase');
        if (phase === 'endgame') tags.push('endgame_technique');
      } else if (r() < 0.12) cp = 55 + Math.round(r() * 40);
      const verdict = classifyCpLoss(cp);
      if (verdict !== 'mistake' && verdict !== 'blunder') tags.length = 0;
      // Mistakes drift toward the kingside, as many club players' do.
      const file = tags.length ? Math.min(7, Math.floor(r() * 5) + (r() < 0.6 ? 3 : 0)) : Math.floor(r() * 8);
      const rank = tags.length ? Math.min(7, 2 + Math.floor(r() * 5)) : Math.floor(r() * 8);
      const sq = `${String.fromCharCode(97 + file)}${color === 'w' ? rank + 1 : 8 - rank}`;
      const piece = PIECES[Math.floor(r() * PIECES.length)]!;
      const alt = `${PIECES[Math.floor(r() * 4)]}${String.fromCharCode(97 + Math.floor(r() * 8))}${3 + Math.floor(r() * 4)}`;
      moves.push({
        ply: ply * 2 + (color === 'w' ? 0 : 1),
        color,
        san: `${piece}${sq}`,
        uci: `a1${sq}`,
        fenBefore: FEN,
        fenAfter: FEN,
        bestSan: alt,
        bestUci: 'a1a2',
        bestLineSan: [],
        replyLineSan: [],
        alternatives: [],
        evalBeforeWhite: 0,
        evalAfterWhite: 0,
        cpLoss: cp,
        verdict,
        phase,
        tags,
      });
    }
    games.push({ id: `sample-${i}`, at, accuracy: accuracyFromCpLoss(moves.map((m) => m.cpLoss)), playerColor: color, moves });
  }
  return games;
}
