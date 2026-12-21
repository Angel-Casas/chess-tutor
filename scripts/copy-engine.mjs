// Copies the single-threaded lite Stockfish WASM build into public/engine so it
// can be loaded as a Web Worker and precached by the service worker.
// GPLv3: the licence text is copied alongside the engine.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish');
const out = join(root, 'public', 'engine');
mkdirSync(out, { recursive: true });
for (const f of ['bin/stockfish-19-lite-single.js', 'bin/stockfish-19-lite-single.wasm', 'Copying.txt']) {
  copyFileSync(join(src, f), join(out, f.replace('bin/', '').replace('Copying.txt', 'COPYING-stockfish.txt')));
}
console.log('Stockfish lite single-threaded engine copied to public/engine');

// Licence note for ONNX Runtime Web (MIT), whose WASM runs the Maia human-like opponent.
// The WASM itself is emitted by Vite as an asset and downloaded with the Maia model on demand.
const ortOut = join(root, 'public', 'ort');
mkdirSync(ortOut, { recursive: true });
// The npm package ships no LICENSE file; its package.json declares MIT (Microsoft ONNX Runtime).
writeFileSync(
  join(ortOut, 'LICENSE-onnxruntime.txt'),
  `ONNX Runtime Web (onnxruntime-web) - MIT License
Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`,
);
console.log('ONNX Runtime Web licence written to public/ort');

// Licence texts of the other shipped libraries, served from /licenses for the About screen.
const licOut = join(root, 'public', 'licenses');
mkdirSync(licOut, { recursive: true });
const texts = {
  'react.txt': ['react/LICENSE'],
  'react-dom.txt': ['react-dom/LICENSE'],
  'react-chessboard.txt': ['react-chessboard/LICENSE'],
  'chess.js.txt': ['chess.js/LICENSE'],
  'dexie.txt': ['dexie/LICENSE', 'dexie/NOTICE'],
  'workbox.txt': ['workbox-precaching/LICENSE'],
};
for (const [file, parts] of Object.entries(texts)) {
  const body = parts
    .map((p) => join(root, 'node_modules', p))
    .filter((p) => existsSync(p))
    .map((p) => readFileSync(p, 'utf8'))
    .join('\n\n');
  if (!body) throw new Error(`Licence text missing for ${file}`);
  writeFileSync(join(licOut, file), body);
}
copyFileSync(join(root, 'LICENSE'), join(licOut, 'chess-tutor-GPL-3.0.txt'));
console.log('Licence texts written to public/licenses');
