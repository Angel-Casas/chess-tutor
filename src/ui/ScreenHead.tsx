import { useDark } from '../appearance';
import { useSettings } from '../settings';
import { Icon } from './icons';

/** Title row of the three tabs, with light/dark mode and Settings on the right. */
export function ScreenHead({ title, onSettings }: { title: string; onSettings: () => void }) {
  const { update } = useSettings();
  const dark = useDark();
  return (
    <div className="screen-head">
      <h2>{title}</h2>
      <div>
        <button className="icon-btn" aria-label={dark ? 'Light mode' : 'Dark mode'} onClick={() => void update({ appearance: dark ? 'light' : 'dark' })}>
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
        <button className="icon-btn" aria-label="Settings" onClick={onSettings}>
          <Icon name="settings" />
        </button>
      </div>
    </div>
  );
}

/** Way back from a screen opened inside a tab. */
export function BackBar({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <div className="back-bar">
      <button onClick={onBack}>
        <Icon name="back" /> {label}
      </button>
    </div>
  );
}
