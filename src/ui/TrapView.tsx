import { useEffect, useState } from 'react';
import { db } from '../db/db';
import { tryMove } from '../game/chessUtil';
import { replay } from '../repertoire/repertoire';
import { firstPly, type Trap } from '../traps/traps';
import { markTrap } from '../traps/store';
import { lastMoveSquares, MoveBoard, sanArrow } from './RepertoireScreen';
import { ARROW } from './theme';

/** Walks through one trap: you play the side that springs it, first with arrows, then from memory. */
export function TrapView({ trap, onLearned }: { trap: Trap; onLearned: () => void }) {
  const [ply, setPly] = useState(0);
  const [recall, setRecall] = useState(false);
  const [misses, setMisses] = useState(0);
  const [missHere, setMissHere] = useState(0);
  const r = replay(trap.moves);
  const fens = r.ok ? r.fens : [];
  const fen = fens[ply] ?? fens[0]!;
  const done = ply >= trap.moves.length;
  const mine = (ply % 2 === 0) === (trap.side === 'w');
  const yourTurn = !done && mine && ply >= firstPly(trap);
  const expected = trap.moves[ply];

  useEffect(() => {
    if (done || yourTurn) return;
    const t = window.setTimeout(() => setPly((p) => p + 1), ply === trap.mistake ? 1100 : 550);
    return () => window.clearTimeout(t);
  }, [done, yourTurn, ply, trap]);

  useEffect(() => {
    if (done && recall && misses === 0) void markTrap(db, trap.id).then(onLearned);
  }, [done, recall, misses, trap.id, onLearned]);

  const again = (fromMemory: boolean) => {
    setPly(0);
    setRecall(fromMemory);
    setMisses(0);
    setMissHere(0);
  };

  const onMove = (from: string, to: string) => {
    if (!yourTurn || !expected) return;
    const want = tryMove(fen, expected);
    if (want?.from === from && want.to === to) {
      setMissHere(0);
      setPly((p) => p + 1);
      return;
    }
    setMisses((n) => n + 1);
    setMissHere((n) => n + 1);
  };

  const showArrow = yourTurn && (!recall || missHere >= 2);
  let text: string;
  if (done) text = trap.payoff;
  else if (ply < firstPly(trap)) text = 'The opening plays itself up to the bait.';
  else if (ply === firstPly(trap)) text = recall ? 'Set the bait.' : trap.bait;
  else if (ply === trap.mistake) text = 'Will they take it?';
  else if (yourTurn) text = missHere ? (missHere >= 2 ? `The move is ${expected}.` : 'Not that one. Look again.') : recall ? 'What now?' : `They fell for it. Play ${expected}.`;
  else text = `${trap.side === 'w' ? 'Black' : 'White'} answers.`;

  return (
    <div className="screen">
      <h2>{trap.name}</h2>
      <MoveBoard
        id="trap"
        fen={fen}
        orientation={trap.side}
        canMove={yourTurn}
        onMove={onMove}
        arrows={showArrow && expected ? sanArrow(fen, expected, ARROW.book) : []}
        highlight={lastMoveSquares(trap.moves.slice(0, ply))}
      />
      <div className="learn-prompt" aria-live="polite">
        <p>{text}</p>
        {done && (
          <>
            <p className="muted">{trap.avoid}</p>
            <div className="row">
              <button className="primary grow" onClick={() => again(true)}>
                {recall ? (misses ? 'Try once more' : 'Play it again') : 'Play it from memory'}
              </button>
              {(!recall || misses > 0) && <button onClick={() => again(false)}>Show me again</button>}
            </div>
            {recall && misses === 0 && <p className="ok small">Learned. You found every move yourself.</p>}
          </>
        )}
      </div>
    </div>
  );
}
