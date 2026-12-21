import { useCallback, useEffect, useState } from 'react';
import { downloadMaia, maiaStatus, removeMaia, MAIA_DOWNLOAD_MB, type MaiaStatus } from '../maia/maia';

export function useMaiaStatus() {
  const [status, setStatus] = useState<MaiaStatus | null>(null);
  const refresh = useCallback(() => void maiaStatus().then(setStatus), []);
  useEffect(refresh, [refresh]);
  return { status, refresh };
}

/** One-time Maia download (model + runtime) into this device's cache, with progress and removal. */
export function MaiaDownload({ status, onChange, compact = false }: { status: MaiaStatus | null; onChange: () => void; compact?: boolean }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (status === null) return null;
  if (status === 'unsupported') return <p className="note">This browser can&apos;t store Maia for offline use.</p>;

  const download = async () => {
    setError(null);
    setProgress(0);
    try {
      await downloadMaia(setProgress);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProgress(null);
      onChange();
    }
  };

  if (progress !== null) {
    return (
      <div className="maia-dl">
        <progress max={1} value={progress} />
        <span className="small muted">Downloading Maia… {Math.round(progress * 100)}%</span>
      </div>
    );
  }
  if (status === 'missing') {
    return (
      <div className="maia-dl">
        <button className="primary" onClick={() => void download()}>
          Download Maia ({MAIA_DOWNLOAD_MB} MB)
        </button>
        {!compact && <p className="note">One-time download, stored on this device. After that Maia works offline.</p>}
        {error && <p className="warn-text small">{error}</p>}
      </div>
    );
  }
  return (
    <div className="maia-dl">
      <span className="small ok">✓ Maia is on this device and works offline.</span>
      {!compact && (
        <button
          onClick={() => {
            if (window.confirm('Remove the Maia model from this device? You can download it again later.')) void removeMaia().then(onChange);
          }}
        >
          Remove Maia
        </button>
      )}
    </div>
  );
}
