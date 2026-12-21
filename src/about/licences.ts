// Licence information for the app and every third-party component it ships.
// The app is free software under GPLv3 or later (the same licence as Stockfish).
// tests/licences.test.ts checks that every runtime dependency is listed here and that the
// Stockfish version still matches the pinned source below: update both when upgrading.

const BASE = import.meta.env.BASE_URL;

/**
 * Where this app's own source code is published.
 * GPLv3 requires offering the source of the app to everyone who receives it.
 */
export const APP_SOURCE_URL: string | null = 'https://github.com/Angel-Casas/chess-tutor';

export const APP_LICENCE = 'GPL-3.0-or-later';

/** stockfish.js commit that published npm stockfish@19.0.2, the build in public/engine. */
export const STOCKFISH_VERSION = '19.0.2';
export const STOCKFISH_COMMIT = '6ab3d63f7fe06d609b113f1caff2eac039542843';
export const STOCKFISH_SOURCE_URL = `https://github.com/nmrugg/stockfish.js/tree/${STOCKFISH_COMMIT}`;
/** The lite neural network the build embeds (see src/evaluate.h at that commit). */
export const STOCKFISH_NET_URL = 'https://tests.stockfishchess.org/api/nn/nn-61e7af4bb97d.nnue';

export interface Component {
  name: string;
  /** npm package name, when the component comes from npm (checked by the tests). */
  npm?: string;
  version: string;
  licence: string;
  /** Served copy of the licence text. */
  text: string;
  source: string;
  role: string;
}

const lic = (file: string) => `${BASE}licenses/${file}`;

export const COMPONENTS: Component[] = [
  {
    name: 'Stockfish (stockfish.js lite, single-threaded)',
    npm: 'stockfish',
    version: STOCKFISH_VERSION,
    licence: 'GPL-3.0',
    text: `${BASE}engine/COPYING-stockfish.txt`,
    source: STOCKFISH_SOURCE_URL,
    role: 'Chess engine: grades every move and plays as the opponent',
  },
  {
    name: 'Maia-2 rapid model (University of Toronto CSSLab)',
    version: 'rapid, converted to ONNX by scripts/export-maia.py',
    licence: 'MIT',
    text: `${BASE}maia/LICENSE-maia2.txt`,
    source: 'https://github.com/CSSLab/maia2',
    role: 'Human-like opponent and rarity of engine ideas',
  },
  {
    name: 'ONNX Runtime Web',
    npm: 'onnxruntime-web',
    version: '1.31.1',
    licence: 'MIT',
    text: `${BASE}ort/LICENSE-onnxruntime.txt`,
    source: 'https://github.com/microsoft/onnxruntime',
    role: 'Runs the Maia model',
  },
  { name: 'React', npm: 'react', version: '19.3.1', licence: 'MIT', text: lic('react.txt'), source: 'https://github.com/facebook/react', role: 'User interface' },
  { name: 'React DOM', npm: 'react-dom', version: '19.3.1', licence: 'MIT', text: lic('react-dom.txt'), source: 'https://github.com/facebook/react', role: 'User interface' },
  {
    name: 'react-chessboard',
    npm: 'react-chessboard',
    version: '5.12.4',
    licence: 'MIT',
    text: lic('react-chessboard.txt'),
    source: 'https://github.com/Clariity/react-chessboard',
    role: 'The board',
  },
  { name: 'chess.js', npm: 'chess.js', version: '1.4.0', licence: 'BSD-2-Clause', text: lic('chess.js.txt'), source: 'https://github.com/jhlywa/chess.js', role: 'Move legality and PGN' },
  { name: 'Dexie.js', npm: 'dexie', version: '4.4.7', licence: 'Apache-2.0', text: lic('dexie.txt'), source: 'https://github.com/dexie/Dexie.js', role: 'Local database' },
  {
    name: 'Workbox (service worker)',
    npm: 'workbox-precaching',
    version: 'bundled by vite-plugin-pwa',
    licence: 'MIT',
    text: lic('workbox.txt'),
    source: 'https://github.com/GoogleChrome/workbox',
    role: 'Offline support',
  },
];
