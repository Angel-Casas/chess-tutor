import { SKILLS } from '../coach/lesson';
import { skillPatch, useSettings } from '../settings';
import { Icon } from './icons';
import { PieceIcon } from './theme';

/** The one question asked before anything else. */
export function LevelScreen() {
  const { update } = useSettings();
  return (
    <div className="screen level">
      <h2>How well do you play?</h2>
      <p className="muted">This picks your first opponent and how the coach talks to you. You can change it any time in Settings.</p>
      <ul className="pick-list">
        {SKILLS.map((s) => (
          <li key={s.id}>
            <button onClick={() => void update(skillPatch(s.id))}>
              <PieceIcon color="w" type={s.piece} />
              <span className="grow">
                <strong>{s.name}</strong>
                <span className="muted">{s.line}</span>
              </span>
              <Icon name="next" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
