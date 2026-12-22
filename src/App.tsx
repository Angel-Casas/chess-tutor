import { useEffect, useState } from 'react';
import { SettingsProvider, useSettings } from './settings';
import { PlayScreen } from './ui/PlayScreen';
import { ProgressScreen, type ProgressView } from './ui/ProgressScreen';
import { LearnScreen, type LearnView } from './ui/LearnScreen';
import { SettingsScreen } from './ui/SettingsScreen';
import { LevelScreen } from './ui/LevelScreen';
import { BackBar } from './ui/ScreenHead';
import { Icon, type IconName } from './ui/icons';

type Tab = 'play' | 'progress' | 'learn';

const TABS: readonly (readonly [Tab, string, IconName])[] = [
  ['play', 'Play', 'play'],
  ['progress', 'Progress', 'progress'],
  ['learn', 'Learn', 'openings'],
];

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

function Shell() {
  const { loaded, settings } = useSettings();
  const [tab, setTab] = useState<Tab>('play');
  const [progress, setProgress] = useState<ProgressView>({ kind: 'home' });
  const [learn, setLearn] = useState<LearnView>({ kind: 'home' });
  const [inSettings, setInSettings] = useState(false);
  const [playing, setPlaying] = useState(false);
  const online = useOnline();

  if (!loaded) return <div className="screen">Loading…</div>;
  if (!settings.playerSkill) return <LevelScreen />;

  const openSettings = () => {
    setInSettings(true);
    window.scrollTo({ top: 0 });
  };
  const board = tab === 'play' && playing && !inSettings;
  const go = (id: Tab) => {
    // Tapping a tab always leads to its first screen.
    setInSettings(false);
    setTab(id);
    if (id === 'progress') setProgress({ kind: 'home' });
    if (id === 'learn') setLearn({ kind: 'home' });
    window.scrollTo({ top: 0 });
  };

  return (
    <div className={`app${board ? ' playing' : ''}`}>
      {!online && !board && <div className="offline">Offline: everything works except the AI coach’s explanations in words.</div>}
      <main>
        {inSettings && (
          <>
            <BackBar label="Back" onBack={() => setInSettings(false)} />
            <SettingsScreen />
          </>
        )}
        {/* Play stays mounted so a game in progress survives tab switches. */}
        <div hidden={inSettings || tab !== 'play'}>
          <PlayScreen
            onSettings={openSettings}
            onPlaying={setPlaying}
            onReview={(id) => {
              setProgress({ kind: 'game', id });
              setTab('progress');
            }}
          />
        </div>
        <div hidden={inSettings}>
          {tab === 'progress' && (
            <ProgressScreen
              view={progress}
              onView={setProgress}
              onSettings={openSettings}
              onPlay={() => go('play')}
              onDrill={(tag) => {
                setLearn({ kind: 'puzzles', set: 'mistake', tag });
                setTab('learn');
              }}
            />
          )}
          {tab === 'learn' && <LearnScreen view={learn} onView={setLearn} onSettings={openSettings} />}
        </div>
      </main>
      {!board && (
        <nav className="tabs">
          {TABS.map(([id, label, icon]) => (
            <button key={id} className={tab === id && !inSettings ? 'active' : ''} onClick={() => go(id)} aria-current={tab === id && !inSettings ? 'page' : undefined}>
              <Icon name={icon} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <Shell />
    </SettingsProvider>
  );
}
