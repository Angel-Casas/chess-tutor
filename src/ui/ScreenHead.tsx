import { Icon } from './icons';

/** Title row of the three tabs, with Settings behind the button on the right. */
export function ScreenHead({ title, onSettings }: { title: string; onSettings: () => void }) {
  return (
    <div className="screen-head">
      <h2>{title}</h2>
      <button className="icon-btn" aria-label="Settings" onClick={onSettings}>
        <Icon name="settings" />
      </button>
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
