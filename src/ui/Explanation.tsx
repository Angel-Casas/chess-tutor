import type { ExplainMoveOutput } from '../ai/prompts';
import { SpeakButton } from './SpeakButton';

export const explanationText = (e: ExplainMoveOutput) =>
  [e.summary, e.better_move_san ? `Better: ${e.better_move_san}.` : '', e.idea].filter(Boolean).join(' ');

export function Explanation({ e }: { e: ExplainMoveOutput }) {
  return (
    <div className="explanation">
      <SpeakButton text={explanationText(e)} />
      <p>{e.summary}</p>
      {e.better_move_san && (
        <p>
          <strong>Better: {e.better_move_san}</strong>
        </p>
      )}
      <p>{e.idea}</p>
      {e.themes.length > 0 && (
        <div className="tags">
          {e.themes.map((t) => (
            <span className="tag" key={t}>
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
