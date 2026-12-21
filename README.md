# Chess Tutor (PWA)

Play against Stockfish, get every move graded by the engine, ask an LLM *why*, review games and track your recurring weaknesses. See [docs/DESIGN.md](docs/DESIGN.md).

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # vitest unit tests
npm run build    # type-check + production build (dist/), includes the service worker
npm run preview  # serve dist/ to try install + offline
```

`predev`/`prebuild` copy the Stockfish 19 lite single-threaded WASM build from `node_modules/stockfish` into `public/engine/` (git-ignored).

## Live app

https://angel-casas.github.io/chess-tutor/ (every push to `main` is tested and deployed by `.github/workflows/deploy.yml`)

## Maia (human-like opponent)

`public/maia/maia2-rapid.onnx` (42.5 MB) is Maia-2 rapid (CSSLab, MIT) exported to ONNX. It is not precached; players download it once from Settings or Play. To regenerate it from the official weights:

```bash
python3.10 -m venv .venv-maia && .venv-maia/bin/pip install "maia2==0.11.0" onnx onnxscript onnxruntime
.venv-maia/bin/python scripts/export-maia.py
```

## AI coach

Settings → paste a NanoGPT key → Test key → Load models → pick one. The key is stored only in this browser's IndexedDB. No key? Tick "Use offline demo AI" to exercise every AI feature with a mock provider; without either, Why?/Hint/Lessons fall back to engine-only text.

## Layout

- `src/engine/` Stockfish Web Worker client + UCI parsing
- `src/coach/` move classification, mistake tagging, game review, weakness profile
- `src/ai/` provider interface (`provider.ts`), NanoGPT + mock providers, prompts, validation
- `src/game/` chess helpers, openings (bundled ECO subset in `src/data/eco.json`), game hook
- `src/db/` Dexie (IndexedDB) schema
- `src/ui/` screens

## Licence

Chess Tutor is free software under the GNU General Public License v3.0 or later (see `LICENSE`), the same licence as the Stockfish engine it ships. Third-party components and their licences are listed in `src/about/licences.ts` and shown in the app under Settings → About & licences; `npm run dev`/`npm run build` copy their licence texts to `public/licenses/`.

When upgrading the `stockfish` package, update `STOCKFISH_VERSION` and `STOCKFISH_COMMIT` in `src/about/licences.ts` to the stockfish.js commit that published it; the licence tests fail until you do.
