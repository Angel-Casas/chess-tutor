import { APP_SOURCE_URL, COMPONENTS, STOCKFISH_NET_URL } from '../about/licences';

const BASE = import.meta.env.BASE_URL;

/** App licence (GPLv3+), where its source is, and every shipped component with its licence. */
export function AboutCard() {
  return (
    <div className="card about">
      <h3>About & licences</h3>
      <p className="small">
        Chess Tutor is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License, version 3 or
        (at your option) any later version. It comes with no warranty.{' '}
        <a href={`${BASE}licenses/chess-tutor-GPL-3.0.txt`} target="_blank" rel="noreferrer">
          Full licence
        </a>
      </p>
      <p className="small">
        Source code:{' '}
        {APP_SOURCE_URL ? (
          <a href={APP_SOURCE_URL} target="_blank" rel="noreferrer">
            {APP_SOURCE_URL.replace(/^https:\/\//, '')}
          </a>
        ) : (
          <span className="muted">published with the first public release.</span>
        )}
      </p>
      <details>
        <summary>Open-source components ({COMPONENTS.length})</summary>
        <ul className="licence-list">
          {COMPONENTS.map((c) => (
            <li key={c.name}>
              <strong>{c.name}</strong> <span className="muted">{c.version}</span>
              <br />
              <span className="small muted">{c.role}.</span>{' '}
              <span className="small">
                {c.licence} ·{' '}
                <a href={c.text} target="_blank" rel="noreferrer">
                  licence
                </a>{' '}
                ·{' '}
                <a href={c.source} target="_blank" rel="noreferrer">
                  source
                </a>
                {c.npm === 'stockfish' && (
                  <>
                    {' '}
                    ·{' '}
                    <a href={STOCKFISH_NET_URL} target="_blank" rel="noreferrer">
                      neural network
                    </a>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        <p className="small muted">Stockfish is shipped unmodified; the source link is the exact version this app runs.</p>
      </details>
    </div>
  );
}
