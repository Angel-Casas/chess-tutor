import { useMemo, useState } from 'react';
import { useSettings, useSpeak } from '../settings';
import { createProvider } from '../ai/factory';
import type { ModelInfo } from '../ai/provider';
import type { PlayerLevel } from '../ai/prompts';
import { db } from '../db/db';
import { recognitionSupported, ttsSupported, useVoices } from '../voice/voice';
import { MaiaDownload, useMaiaStatus } from './MaiaDownload';
import { AboutCard } from './AboutCard';
import { Icon } from './icons';

const fmtPrice = (m: ModelInfo) =>
  m.promptPrice !== undefined && m.completionPrice !== undefined
    ? `$${m.promptPrice}/M in · $${m.completionPrice}/M out`
    : 'price n/a';

export function SettingsScreen() {
  const { settings, update } = useSettings();
  const [keyDraft, setKeyDraft] = useState(settings.apiKey);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const voices = useVoices();
  const maia = useMaiaStatus();
  const speak = useSpeak();

  const saveKey = async () => {
    await update({ apiKey: keyDraft.trim(), providerKind: 'nanogpt' });
    setStatus({ ok: true, message: 'Key saved on this device.' });
  };

  const testKey = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const p = createProvider({ kind: 'nanogpt', apiKey: keyDraft.trim(), model: settings.model });
      setStatus(await p.testKey());
    } catch (e) {
      setStatus({ ok: false, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const loadModels = async () => {
    setBusy(true);
    try {
      const p = createProvider({ kind: 'nanogpt', apiKey: keyDraft.trim() || settings.apiKey, model: settings.model });
      const list = await p.listModels();
      list.sort((a, b) => (a.promptPrice ?? 1e9) + (a.completionPrice ?? 1e9) - ((b.promptPrice ?? 1e9) + (b.completionPrice ?? 1e9)));
      setModels(list);
    } catch (e) {
      setStatus({ ok: false, message: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const shown = useMemo(() => {
    const f = filter.toLowerCase();
    return models.filter((m) => !f || m.id.toLowerCase().includes(f) || m.name.toLowerCase().includes(f)).slice(0, 200);
  }, [models, filter]);

  const forget = async () => {
    setKeyDraft('');
    await update({ apiKey: '' });
    setStatus({ ok: true, message: 'Key removed from this device.' });
  };

  const clearCache = async () => {
    await db.explanations.clear();
    setStatus({ ok: true, message: 'Cached explanations cleared.' });
  };

  return (
    <div className="screen">
      <h2>Settings</h2>

      <div className="card">
        <h3>AI coach (NanoGPT)</h3>
        <p className="notice">
          <Icon name="lock" size={16} /> Your API key is stored only on this device (in this browser's local database). It is sent only to NanoGPT
          (api.nano-gpt.com) when you tap an AI button. Anyone with access to this device or browser profile could read it.
        </p>
        <label className="field">
          <span>API key</span>
          <input
            type="password"
            autoComplete="off"
            value={keyDraft}
            placeholder="Paste your NanoGPT key"
            onChange={(e) => setKeyDraft(e.target.value)}
          />
        </label>
        <div className="row">
          <button className="primary" onClick={saveKey} disabled={!keyDraft.trim()}>
            Save
          </button>
          <button onClick={testKey} disabled={!keyDraft.trim() || busy}>
            Test key
          </button>
          <button onClick={forget} disabled={!settings.apiKey}>
            Forget key
          </button>
        </div>
        {status && <p className={status.ok ? 'ok' : 'err'}>{status.message}</p>}

        <label className="check">
          <input
            type="checkbox"
            checked={settings.providerKind === 'mock'}
            onChange={(e) => void update({ providerKind: e.target.checked ? 'mock' : 'nanogpt' })}
          />
          Use offline demo AI (mock provider, no key, canned text)
        </label>
      </div>

      <div className="card">
        <h3>Model</h3>
        <p>
          Current: <strong>{settings.model}</strong> {settings.modelPrice && <span className="muted">({settings.modelPrice})</span>}
        </p>
        <button onClick={loadModels} disabled={busy}>
          {busy ? 'Loading…' : models.length ? 'Reload models' : 'Load models from NanoGPT'}
        </button>
        {models.length > 0 && (
          <>
            <input className="filter" placeholder="Filter models" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <ul className="list models">
              {shown.map((m) => (
                <li key={m.id}>
                  <button
                    className={`list-item ${m.id === settings.model ? 'active' : ''}`}
                    onClick={() => void update({ model: m.id, modelPrice: fmtPrice(m) })}
                  >
                    <span>{m.name}</span>
                    <span className="muted">
                      {m.id} · {fmtPrice(m)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="card">
        <h3>Your level</h3>
        <p className="muted">Changes how explanations are written.</p>
        <div className="row">
          {(['beginner', 'intermediate', 'advanced'] as PlayerLevel[]).map((l) => (
            <button key={l} className={settings.level === l ? 'primary' : ''} onClick={() => void update({ level: l })}>
              {l[0]!.toUpperCase() + l.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Voice coaching</h3>
        {!ttsSupported() ? (
          <p className="muted small">This browser can't speak text.</p>
        ) : (
          <>
            <label className="check">
              <input type="checkbox" checked={settings.speakMoves} onChange={(e) => void update({ speakMoves: e.target.checked })} /> Speak the
              verdict on each of my moves and the engine&apos;s reply
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.voiceInput}
                disabled={!recognitionSupported()}
                onChange={(e) => void update({ voiceInput: e.target.checked })}
              />{' '}
              Voice moves: a mic button in Play for moves (“knight f3”) and commands (“hint”, “why”, “undo”, “flip”, “repeat”)
            </label>
            {!recognitionSupported() && <p className="note">Voice moves aren&apos;t supported in this browser.</p>}
            <label className="field">
              <span>Voice</span>
              <select className="select" value={settings.voiceName} onChange={(e) => void update({ voiceName: e.target.value })}>
                <option value="">Device default</option>
                {voices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name} ({v.lang}){v.localService ? '' : ' · online'}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Speed: {settings.voiceRate.toFixed(1)}×</span>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={settings.voiceRate}
                onChange={(e) => void update({ voiceRate: Number(e.target.value) })}
              />
            </label>
            <button onClick={() => speak('Mistake. About 1.5 pawns lost. Better was Nf3, developing with tempo.')}>Test voice</button>
            <p className="note">
              Speech uses your device&apos;s voices, so spoken coaching works offline. Voice moves use the browser&apos;s speech recognition, which in some
              browsers (like Chrome) sends audio to an online service.
            </p>
          </>
        )}
      </div>

      <div className="card">
        <h3>Human-like opponent (Maia)</h3>
        <p className="muted small">
          Maia-2 predicts the moves real players make at a given rating. It powers the human-like opponent in Play and ranks your engine-idea drills by
          how rarely players at your rating find them. Stockfish still grades every move.
        </p>
        <label className="field">
          <span>Your rating: ~{settings.playerRating}</span>
          <input type="range" min={800} max={2400} step={50} value={settings.playerRating} onChange={(e) => void update({ playerRating: Number(e.target.value) })} />
        </label>
        <MaiaDownload status={maia.status} onChange={maia.refresh} />
        <p className="note">
          Maia-2 by the University of Toronto CSSLab, run with Microsoft ONNX Runtime Web. Both MIT licensed:{' '}
          <a href={`${import.meta.env.BASE_URL}maia/LICENSE-maia2.txt`} target="_blank" rel="noreferrer">
            Maia-2 licence
          </a>{' '}
          ·{' '}
          <a href={`${import.meta.env.BASE_URL}ort/LICENSE-onnxruntime.txt`} target="_blank" rel="noreferrer">
            ONNX Runtime licence
          </a>
        </p>
      </div>

      <div className="card">
        <h3>Data</h3>
        <button onClick={clearCache}>Clear cached explanations</button>
      </div>

      <AboutCard />
    </div>
  );
}
