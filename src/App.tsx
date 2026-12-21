import { useEffect, useState } from 'react';
import { SettingsProvider, useSettings } from './settings';
import { PlayScreen } from './ui/PlayScreen';
import { ReviewScreen } from './ui/ReviewScreen';
import { GrowthScreen } from './ui/GrowthScreen';
import { SettingsScreen } from './ui/SettingsScreen';
import { DrillsScreen } from './ui/DrillsScreen';
import { RepertoireScreen } from './ui/RepertoireScreen';
import { CampaignScreen } from './campaign/CampaignScreen';
import { PanelScreen } from './ui/PanelScreen';
import type { WeaknessTag } from './coach/types';
import { Crest, Icon, type IconName } from './ui/icons';

type Tab = 'play' | 'journey' | 'review' | 'drills' | 'openings' | 'profile' | 'settings' | 'panel';

const TABS: readonly (readonly [Tab, string, IconName])[] = [
  ['play', 'Play', 'play'],
  ['journey', 'Journey', 'journey'],
  ['review', 'Review', 'review'],
  ['drills', 'Drills', 'drills'],
  ['openings', 'Openings', 'openings'],
  ['panel', 'Panel', 'panel'],
  ['profile', 'Growth', 'growth'],
  ['settings', 'Settings', 'settings'],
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
  const { loaded } = useSettings();
  const [tab, setTab] = useState<Tab>('play');
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [drillTag, setDrillTag] = useState<WeaknessTag | null>(null);
  const online = useOnline();

  if (!loaded) return <div className="screen">Loading…</div>;

  return (
    <div className="app">
      <header className="masthead">
        <Crest />
        <div>
          <div className="masthead-title">Chess Tutor</div>
          <div className="masthead-sub">{TABS.find(([id]) => id === tab)?.[1]}</div>
        </div>
      </header>
      {!online && <div className="offline">Offline: play and engine analysis work; AI explanations need a connection.</div>}
      <main>
        {/* Play stays mounted so a game in progress survives tab switches. */}
        <div hidden={tab !== 'play'}>
          <PlayScreen
            onReview={(id) => {
              setReviewId(id);
              setTab('review');
            }}
          />
        </div>
        {tab === 'journey' && <CampaignScreen />}
        {tab === 'review' && <ReviewScreen gameId={reviewId} onSelect={setReviewId} />}
        {tab === 'drills' && <DrillsScreen tag={drillTag} onTagChange={setDrillTag} />}
        {tab === 'openings' && <RepertoireScreen />}
        {tab === 'panel' && <PanelScreen />}
        {tab === 'profile' && (
          <GrowthScreen
            onDrill={(t) => {
              setDrillTag(t);
              setTab('drills');
            }}
          />
        )}
        {tab === 'settings' && <SettingsScreen />}
      </main>
      <nav className="tabs">
        {TABS.map(([id, label, icon]) => (
          <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}>
            <Icon name={icon} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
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
