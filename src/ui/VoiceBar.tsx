import { useState } from 'react';
import { parseAlternatives, type VoiceCommand } from '../voice/listen';
import { listenOnce, ListenError, recognitionSupported, stopListening } from '../voice/voice';
import { sanToSpeech } from '../voice/speech';
import { useSpeak } from '../settings';
import { tryMove } from '../game/chessUtil';
import { Icon } from './icons';

interface Props {
  fen: string;
  /** Whether a spoken move may be played now (the player's turn). */
  canMove: boolean;
  onMove: (from: string, to: string, promotion?: string) => boolean;
  onCommand: (c: VoiceCommand) => void;
}

/**
 * Push-to-talk: tap the mic, say a move ("knight f3", "e takes d5", "castle") or a command
 * ("hint", "why", "undo", "flip", "repeat"). Moves are matched against the legal moves only.
 */
export function VoiceBar({ fen, canMove, onMove, onCommand }: Props) {
  const speak = useSpeak();
  const [listening, setListening] = useState(false);
  const [msg, setMsg] = useState<string>('Tap the mic and say a move, or “hint”, “why”, “undo”.');
  const [options, setOptions] = useState<string[]>([]);

  if (!recognitionSupported()) {
    return <p className="note">Voice moves aren&apos;t supported in this browser. Spoken coaching still works.</p>;
  }

  const playSan = (san: string) => {
    const m = tryMove(fen, san);
    if (!m) return;
    setOptions([]);
    if (onMove(m.from, m.to, m.promotion)) setMsg(`Played ${m.san}.`);
  };

  const listen = async () => {
    if (listening) {
      stopListening();
      return;
    }
    setOptions([]);
    setListening(true);
    setMsg('Listening…');
    try {
      const alts = await listenOnce();
      if (!alts.length) {
        setMsg("I didn't catch that. Tap the mic and try again.");
        return;
      }
      const { result, heard } = parseAlternatives(alts, fen);
      switch (result.kind) {
        case 'command':
          setMsg(`Heard “${heard}”.`);
          onCommand(result.command);
          break;
        case 'move':
          if (!canMove) {
            setMsg(`Heard ${result.san}, but it isn't your turn.`);
            speak("It isn't your turn yet.");
          } else if (onMove(result.from, result.to, result.promotion)) setMsg(`Heard “${heard}”: played ${result.san}.`);
          break;
        case 'ambiguous':
          setOptions(result.options);
          setMsg(`“${heard}” fits more than one move. Which one?`);
          speak(`Which one: ${result.options.map((o) => sanToSpeech(o) ?? o).join(', or ')}?`);
          break;
        default:
          setMsg(`Heard “${heard}”, but that's not a legal move here.`);
          speak('That is not a legal move here.');
      }
    } catch (e) {
      setMsg(e instanceof ListenError ? e.message : 'Voice input failed.');
    } finally {
      setListening(false);
    }
  };

  return (
    <div>
      <div className="voice-bar">
        <button className={`mic${listening ? ' listening' : ''}`} onClick={() => void listen()} aria-label={listening ? 'Stop listening' : 'Speak a move or command'}>
          <Icon name="mic" />
        </button>
        <span className="heard muted" aria-live="polite">
          {msg}
        </span>
      </div>
      {options.length > 0 && (
        <div className="row">
          {options.map((o) => (
            <button key={o} className="chip" onClick={() => playSan(o)} disabled={!canMove}>
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
