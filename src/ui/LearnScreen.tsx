import { useCallback, useEffect, useState } from 'react';
import { db } from '../db/db';
import type { WeaknessTag } from '../coach/types';
import { syncPuzzles } from '../drills/sync';
import { duePuzzles, kindOf, type Puzzle, type PuzzleKind } from '../drills/srs';
import { dueLines, type RepLine } from '../repertoire/repertoire';
import { ACTS, CHAPTERS } from '../campaign/story';
import { CampaignScreen } from '../campaign/CampaignScreen';
import { TRAPS } from '../traps/traps';
import { learnedTraps } from '../traps/store';
import { useSettings } from '../settings';
import { DrillsScreen } from './DrillsScreen';
import { RepertoireScreen } from './RepertoireScreen';
import { TrapView } from './TrapView';
import { BackBar, ScreenHead } from './ScreenHead';
import { MiniBoard } from './MiniBoard';
import { Icon, type IconName } from './icons';

export type LearnView =
  | { kind: 'home' }
  | { kind: 'puzzles'; set: PuzzleKind; tag: WeaknessTag | null }
  | { kind: 'trap'; id: string }
  | { kind: 'openings'; start: 'list' | 'learn' | 'build' }
  | { kind: 'stories'; act: string };

const SECTIONS = ['Puzzles', 'Traps', 'Openings', 'Stories'] as const;
type Section = (typeof SECTIONS)[number];

interface Row {
  key: string;
  icon: IconName;
  title: string;
  line: string;
  done?: boolean;
  view: LearnView;
}

export function LearnScreen({ view, onView, onSettings }: { view: LearnView; onView: (v: LearnView) => void; onSettings: () => void }) {
  const { settings } = useSettings();
  const skill = settings.playerSkill ?? 'regular';
  const [section, setSection] = useState<Section>('Puzzles');
  const [puzzles, setPuzzles] = useState<Puzzle[] | null>(null);
  const [lines, setLines] = useState<RepLine[]>([]);
  const [learned, setLearned] = useState<Set<string>>(new Set());

  const reload = useCallback(() => {
    void syncPuzzles(skill).then(setPuzzles);
    void db.repertoire.toArray().then(setLines);
    void learnedTraps(db).then(setLearned);
  }, [skill]);
  useEffect(() => {
    if (view.kind === 'home') reload();
    window.scrollTo({ top: 0 });
  }, [view, reload]);
  const onLearned = useCallback(() => void learnedTraps(db).then(setLearned), []);

  if (view.kind !== 'home') {
    const trap = view.kind === 'trap' ? TRAPS.find((t) => t.id === view.id) : null;
    return (
      <>
        <BackBar label="Learn" onBack={() => onView({ kind: 'home' })} />
        {view.kind === 'puzzles' && <DrillsScreen key={`${view.set}${view.tag}`} kind={view.set} tag={view.tag} />}
        {trap && <TrapView key={trap.id} trap={trap} onLearned={onLearned} />}
        {view.kind === 'openings' && <RepertoireScreen start={view.start} />}
        {view.kind === 'stories' && <CampaignScreen act={view.act} />}
      </>
    );
  }

  const now = Date.now();
  const due = (kind: PuzzleKind) => (puzzles ? duePuzzles(puzzles, now, { kind }) : []);
  const have = (kind: PuzzleKind) => puzzles?.some((p) => kindOf(p) === kind) ?? false;
  const count = (kind: PuzzleKind, empty: string) => {
    if (!puzzles) return '…';
    if (!have(kind)) return empty;
    const n = due(kind).length;
    return n ? `${n} ready now` : 'All done for today';
  };
  const next = due('mistake')[0] ?? due('set')[0] ?? null;
  const dueReps = dueLines(lines, now).length;

  const rows: Record<Section, Row[]> = {
    Puzzles: [
      { key: 'mistake', icon: 'review', title: 'From your mistakes', line: count('mistake', 'Fills up as you play'), view: { kind: 'puzzles', set: 'mistake', tag: null } },
      { key: 'set', icon: 'drills', title: 'Set for your level', line: count('set', 'None for this level yet'), view: { kind: 'puzzles', set: 'set', tag: null } },
      { key: 'idea', icon: 'ideas', title: 'Moves people miss', line: count('idea', 'Sacrifices and quiet moves from your own games'), view: { kind: 'puzzles', set: 'idea', tag: null } },
    ],
    Traps: TRAPS.map((t) => ({ key: t.id, icon: 'trap', title: t.name, line: t.line, done: learned.has(t.id), view: { kind: 'trap', id: t.id } })),
    Openings: [
      { key: 'learn', icon: 'openings', title: 'Learn an opening', line: 'Play through it, then again from memory', view: { kind: 'openings', start: 'learn' } },
      {
        key: 'list',
        icon: 'review',
        title: 'Your openings',
        line: lines.length ? `${lines.length} saved, ${dueReps} to repeat` : 'Openings you learn are kept here',
        view: { kind: 'openings', start: 'list' },
      },
      { key: 'build', icon: 'list', title: 'Build your own line', line: 'Play both sides, the engine checks your moves', view: { kind: 'openings', start: 'build' } },
    ],
    Stories: ACTS.map((a) => ({
      key: a.id,
      icon: 'journey',
      title: a.title,
      line: `${a.years}, ${CHAPTERS.filter((c) => c.act === a.id).length} chapters with ${a.narrator.name}`,
      view: { kind: 'stories', act: a.id },
    })),
  };

  return (
    <div className="screen">
      <ScreenHead title="Learn" onSettings={onSettings} />
      {next && (
        <div className="headline">
          <MiniBoard id="learn-next" fen={next.move.fenBefore} side={next.move.color} />
          <div>
            <h3>{next.move.color === 'w' ? 'White' : 'Black'} to move</h3>
            <p className="muted small">{kindOf(next) === 'mistake' ? 'You missed this one in a game. Find the better move.' : 'One move wins. Can you find it?'}</p>
            <button className="primary" onClick={() => onView({ kind: 'puzzles', set: kindOf(next), tag: null })}>
              Solve it
            </button>
          </div>
        </div>
      )}
      <div className="segmented" role="group" aria-label="What to learn">
        {SECTIONS.map((s) => (
          <button key={s} className={section === s ? 'primary' : ''} aria-pressed={section === s} onClick={() => setSection(s)}>
            {s}
          </button>
        ))}
      </div>
      <ul className="pick-list">
        {rows[section].map((r) => (
          <li key={r.key}>
            <button onClick={() => onView(r.view)}>
              <Icon name={r.icon} />
              <span className="grow">
                <strong>{r.title}</strong>
                <span className="muted">{r.line}</span>
              </span>
              {r.done && <span className="ok small">Learned</span>}
              <Icon name="next" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
