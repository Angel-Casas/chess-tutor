import { Chessboard } from 'react-chessboard';
import type { Color } from 'chess.js';
import { BOARD } from './theme';
import { BoardArrows, type BoardArrow } from './BoardArrows';

/** A still board for lists and headlines. */
export function MiniBoard({ id, fen, side, arrows = [] }: { id: string; fen: string; side: Color; arrows?: BoardArrow[] }) {
  const orientation = side === 'w' ? 'white' : 'black';
  return (
    <div className="board-wrap mini">
      <Chessboard options={{ ...BOARD, id, position: fen, boardOrientation: orientation, allowDragging: false, showNotation: false }} />
      <BoardArrows arrows={arrows} orientation={orientation} />
    </div>
  );
}
