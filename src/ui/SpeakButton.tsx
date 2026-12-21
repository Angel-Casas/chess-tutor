import { useState } from 'react';
import { useSpeak } from '../settings';
import { stopSpeaking, ttsSupported, useSpeaking } from '../voice/voice';
import { Icon } from './icons';

/** Reads coach text aloud (moves are spoken as words). Hidden where the browser has no speech synthesis. */
export function SpeakButton({ text, label = 'Read aloud' }: { text: string; label?: string }) {
  const speak = useSpeak();
  const speaking = useSpeaking();
  const [mine, setMine] = useState(false);
  if (!ttsSupported() || !text.trim()) return null;
  const active = speaking && mine;
  return (
    <button
      className="speak"
      aria-label={active ? 'Stop reading' : label}
      title={active ? 'Stop reading' : label}
      onClick={() => {
        if (active) {
          stopSpeaking();
          setMine(false);
        } else {
          setMine(true);
          speak(text);
        }
      }}
    >
      <Icon name={active ? 'stop' : 'speaker'} size={20} />
    </button>
  );
}
