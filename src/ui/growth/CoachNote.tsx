import { useEffect, useState } from 'react';
import { useCoachDeps } from '../../settings';
import { fallbackLetter, letterKey, writeLetter, type CoachLetter, type LetterInput } from '../../growth/letter';
import { SpeakButton } from '../SpeakButton';
import { ThinkingCard } from '../thinking/ThinkingTiles';

/**
 * "A note from your coach": written by the AI from your growth numbers, once a week.
 * Opening the tab never calls the AI; it shows the saved note or one written from the numbers.
 */
export function CoachNote({ input, weekStart, sample }: { input: LetterInput; weekStart: number; sample: boolean }) {
  const deps = useCoachDeps();
  const [letter, setLetter] = useState<CoachLetter | null>(null);
  const [source, setSource] = useState<'llm' | 'cache' | 'fallback'>('fallback');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    if (sample) {
      setLetter(fallbackLetter(input));
      setSource('fallback');
      return;
    }
    void deps.cache?.get(letterKey(input, weekStart, deps.model)).then((v) => {
      if (!live) return;
      if (v) {
        setLetter(v as CoachLetter);
        setSource('cache');
      } else {
        setLetter(fallbackLetter(input));
        setSource('fallback');
      }
    });
    return () => {
      live = false;
    };
  }, [input, weekStart, deps.model, deps.cache, sample]);

  const write = async () => {
    setBusy(true);
    setError(null);
    const r = await writeLetter(deps, input, weekStart, source !== 'fallback');
    setLetter(r.letter);
    setSource(r.source);
    if (r.error) setError(r.error);
    setBusy(false);
  };

  if (!letter) return null;
  const text = `${letter.greeting} ${letter.body} This week: ${letter.focus}`;
  return (
    <div className="letter">
      <SpeakButton text={text} label="Read the note aloud" />
      <p className="letter-greeting">{letter.greeting}</p>
      <p className="letter-body">{letter.body}</p>
      <p className="letter-focus">
        <span>This week</span>
        {letter.focus}
      </p>
      <p className="letter-sign">Your coach</p>
      <div className="row">
        {!sample && (
          <button onClick={() => void write()} disabled={busy || !deps.aiReady}>
            {busy ? 'Writing…' : source === 'fallback' ? 'Ask your AI coach to write it' : 'Write it again'}
          </button>
        )}
        <span className="note">
          {sample
            ? 'Example note, written from the made-up games.'
            : source === 'fallback'
              ? deps.aiReady
                ? 'Written from your numbers. Your AI coach can make it personal.'
                : 'Written from your numbers. Add an AI key in Settings for a personal note.'
              : `Written by ${deps.model} from your numbers only.`}
        </span>
      </div>
      <ThinkingCard active={busy} label="Your coach is writing…" />
      {error && source === 'fallback' && <p className="note err">{error}</p>}
    </div>
  );
}
