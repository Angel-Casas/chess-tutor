import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Chessboard } from 'react-chessboard';
import { Chess, type Color } from 'chess.js';
import { BOARD, HL } from '../ui/theme';
import { BoardArrows, type BoardArrow } from '../ui/BoardArrows';

/** The campaign's board: tap or drag to move, same look and arrows as every other board in the app. */
export function StoryBoard({
  id,
  fen,
  orientation,
  canMove,
  onMove,
  arrows = [],
  highlight,
  ring,
}: {
  id: string;
  fen: string;
  orientation: Color;
  canMove: boolean;
  onMove: (from: string, to: string) => void;
  arrows?: BoardArrow[];
  highlight?: string[];
  ring?: { square: string; id: number } | null;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => setSelected(null), [fen]);
  const stm = fen.split(' ')[1] as Color;
  const targets = useCallback(
    (sq: string) => {
      try {
        return new Chess(fen).moves({ square: sq as never, verbose: true }).map((m) => m.to as string);
      } catch {
        return [];
      }
    },
    [fen],
  );
  const squareStyles = useMemo(() => {
    const s: Record<string, CSSProperties> = {};
    (highlight ?? []).forEach((h, i) => (s[h] = i === 1 ? HL.lastTo : HL.last));
    if (selected) {
      s[selected] = HL.selected;
      for (const t of targets(selected)) s[t] = HL.target;
    }
    return s;
  }, [selected, targets, highlight]);
  return (
    <div className="board-wrap">
      <Chessboard
        options={{
          ...BOARD,
          id,
          position: fen,
          boardOrientation: orientation === 'w' ? 'white' : 'black',
          allowDragging: canMove,
          canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === stm,
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            if (!canMove || !targetSquare || !targets(sourceSquare).includes(targetSquare)) return false;
            onMove(sourceSquare, targetSquare);
            return true;
          },
          onSquareClick: ({ square, piece }) => {
            if (!canMove) return;
            if (selected && targets(selected).includes(square)) {
              onMove(selected, square);
              setSelected(null);
              return;
            }
            setSelected(piece && piece.pieceType[0] === stm ? square : null);
          },
          squareStyles,
        }}
      />
      <BoardArrows arrows={arrows} orientation={orientation === 'w' ? 'white' : 'black'} ring={ring} />
    </div>
  );
}
