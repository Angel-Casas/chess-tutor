import { useEffect, useState } from 'react';
import { getImportStatus, importGames, subscribeImport, type ImportStatus } from '../importer/importer';
import type { ImportSource } from '../importer/parse';
import { useSettings } from '../settings';

export function ImportCard({ onChange }: { onChange: () => void }) {
  const { settings, update } = useSettings();
  const [source, setSource] = useState<ImportSource>(settings.importSource ?? 'lichess');
  const [username, setUsername] = useState(
    (source === 'lichess' ? settings.lichessUser : settings.chesscomUser) ?? '',
  );
  const [max, setMax] = useState(20);
  const [status, setStatus] = useState<ImportStatus>(getImportStatus());

  useEffect(
    () =>
      subscribeImport((s) => {
        setStatus(s);
        onChange();
      }),
    [onChange],
  );

  const switchSource = (s: ImportSource) => {
    setSource(s);
    setUsername((s === 'lichess' ? settings.lichessUser : settings.chesscomUser) ?? '');
  };

  const start = async () => {
    const u = username.trim();
    if (!u) return;
    await update(source === 'lichess' ? { lichessUser: u, importSource: source } : { chesscomUser: u, importSource: source });
    void importGames(source, u, max);
  };

  return (
    <div className="card">
      <h3>Import your games</h3>
      <p className="muted small">Public games only, no password needed. Imported games are analyzed on this device and feed your weaknesses and drills.</p>
      <div className="row">
        {(['lichess', 'chesscom'] as const).map((s) => (
          <button key={s} className={source === s ? 'primary' : ''} onClick={() => switchSource(s)} disabled={status.running}>
            {s === 'lichess' ? 'Lichess' : 'Chess.com'}
          </button>
        ))}
      </div>
      <div className="row">
        <input
          type="text"
          className="grow"
          placeholder={`${source === 'lichess' ? 'Lichess' : 'Chess.com'} username`}
          value={username}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setUsername(e.target.value)}
          disabled={status.running}
        />
        <select className="select" value={max} onChange={(e) => setMax(Number(e.target.value))} disabled={status.running}>
          {[10, 20, 50].map((n) => (
            <option key={n} value={n}>
              Last {n}
            </option>
          ))}
        </select>
      </div>
      <button className="primary" onClick={() => void start()} disabled={status.running || !username.trim()}>
        {status.running ? 'Working…' : 'Import'}
      </button>
      {status.message && <p className="muted small">{status.message}</p>}
      {status.running && status.queued > 0 && (
        <div className="bar">
          <span style={{ width: `${(status.done / status.queued) * 100}%` }} />
        </div>
      )}
      {status.error && <p className="err">{status.error}</p>}
    </div>
  );
}
