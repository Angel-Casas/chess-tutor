/** Opening traps to learn: how each one is sprung, and how not to fall for it yourself. Checked by tests. */
import type { Color } from 'chess.js';

export interface Trap {
  id: string;
  name: string;
  /** One line for the list. */
  line: string;
  /** The side that springs it: the player's side. */
  side: Color;
  moves: string[];
  /** Index in `moves` of the opponent's mistake. */
  mistake: number;
  bait: string;
  payoff: string;
  avoid: string;
}

const t = (trap: Omit<Trap, 'moves'> & { moves: string }): Trap => ({ ...trap, moves: trap.moves.split(' ') });

export const TRAPS: readonly Trap[] = [
  t({
    id: 'poisoned-pawn',
    name: 'The poisoned e5 pawn',
    line: 'Leave a pawn, take the whole kingside',
    side: 'b',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#',
    mistake: 6,
    bait: 'Your knight jumps to d4 and leaves the e5 pawn undefended. It looks free.',
    payoff: 'The king is boxed in by its own pieces, and the knight on f3 gives checkmate.',
    avoid: 'As White, take the knight on d4 instead of the pawn. You are then clearly better.',
  }),
  t({
    id: 'legal',
    name: 'Légal’s Trap',
    line: 'Give up the queen, checkmate with three pieces',
    side: 'w',
    moves: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#',
    mistake: 9,
    bait: 'Your knight takes on e5 although it seems pinned to your queen.',
    payoff: 'Black took the queen, and two knights and a bishop finish the game.',
    avoid: 'As Black, take the knight on e5 with your pawn. You lose a pawn, not the king.',
  }),
  t({
    id: 'scholar',
    name: 'Scholar’s Mate',
    line: 'The four-move checkmate everyone meets once',
    side: 'w',
    moves: 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#',
    mistake: 5,
    bait: 'Queen and bishop both look at f7, the square only the king defends.',
    payoff: 'Black attacked the queen and missed the threat behind it.',
    avoid: 'As Black, answer the queen with g6. It blocks the attack and asks her to move again.',
  }),
  t({
    id: 'caro-smothered',
    name: 'The six-move smothered mate',
    line: 'A quiet queen move with a nasty point',
    side: 'w',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#',
    mistake: 9,
    bait: 'The queen steps to e2, behind your knight. It looks clumsy, which is the point.',
    payoff: 'The e7 pawn is pinned to the king by your queen, so nothing can take the knight.',
    avoid: 'As Black, move the knight from d7 to f6 instead. That leaves d7 free for the king.',
  }),
  t({
    id: 'damiano',
    name: 'Damiano’s mistake',
    line: 'Punish the pawn move that weakens the king',
    side: 'w',
    moves: 'e4 e5 Nf3 f6 Nxe5 fxe5 Qh5+ Ke7 Qxe5+ Kf7 Bc4+',
    mistake: 5,
    bait: 'Black defended e5 with the f-pawn. Take it anyway.',
    payoff: 'You have two pawns for the knight, and the black king is chased around the middle of the board.',
    avoid: 'As Black, defend e5 with the knight from c6. The f-pawn has to stay home early on.',
  }),
  t({
    id: 'elephant',
    name: 'The Elephant Trap',
    line: 'Let White win a pawn, then win a piece',
    side: 'b',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8',
    mistake: 10,
    bait: 'Your knight on f6 looks pinned, so the d5 pawn looks free.',
    payoff: 'The queens come off and you are a whole piece ahead for one pawn.',
    avoid: 'As White, play e3 and develop. The pawn on d5 is defended after all.',
  }),
  t({
    id: 'lasker',
    name: 'The Lasker Trap',
    line: 'A pawn that becomes a knight on move seven',
    side: 'b',
    moves: 'd4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 Bxb4 exf2+ Ke2 fxg1=N+',
    mistake: 10,
    bait: 'You leave your bishop on b4 to be taken and push the pawn instead.',
    payoff: 'The new knight gives check. A new queen would not have, and White would have escaped.',
    avoid: 'As White, take the pawn on e3 instead of the bishop and accept a slightly worse game.',
  }),
  t({
    id: 'noahs-ark',
    name: 'Noah’s Ark',
    line: 'Three pawns lock up a bishop',
    side: 'b',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4 c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4',
    mistake: 14,
    bait: 'You trade knights in the middle and invite the queen to take back.',
    payoff: 'The bishop on b3 has no way out, and your pawns take it next.',
    avoid: 'As White, leave the d4 pawn and play c3, so your bishop always has a retreat.',
  }),
];

/** The player's first own move in the walk-through: the one that sets the bait. Earlier moves play themselves. */
export function firstPly(trap: Trap): number {
  return trap.mistake - 1;
}
