# Phase 2 report (2026-12-19)

## What was built

- **docs/DESIGN.md**: vision and learning loop, MVP vs Later, architecture, IndexedDB model, LLM prompt contracts, risks (GPL, CORS, store rules for BYO-key apps) and an evaluated Later roadmap.
- **Play vs engine**: Stockfish 19 lite single-threaded WASM in a Web Worker behind a queued promise client (`src/engine/`). Legal moves enforced by chess.js, drag or tap-tap to move, skill 0–20 or Elo 1320–3190, undo, flip, resign, PGN export (download + clipboard).
- **Live coach**: every player move is graded at full strength (depth 12, MultiPV 3) as best / good / inaccuracy / mistake / blunder from centipawn loss. The pre-move analysis is computed while the player thinks. **Why?** and **Hint** only call the LLM on tap. Without a key they fall back to engine-only text.
- **Post-game review**: one engine pass over the game, accuracy, verdict counts, up to 6 key moments with a board and arrows (your move vs the best move), "3 biggest lessons" from the LLM, and Why? on each key moment.
- **Openings**: 109-line bundled ECO subset, longest-prefix match shown live during play, plus "Explain this opening" in the review.
- **Weakness profile**: games and analyses stored in IndexedDB (Dexie). Mistakes are tagged hanging piece, missed tactic, king safety, opening phase, or endgame technique, and the phase is recorded. The dashboard shows the top 3 with advice, all tags and a per-phase breakdown.
- **Settings**: paste, test and forget a NanoGPT key, with an on-device storage notice. Model picker from `GET /models?detailed=true` showing prices. Player level. Offline demo (mock) AI toggle. Clear explanation cache.
- **AI layer**: `src/ai/provider.ts` interface. Implementations: NanoGPT (BYO key) and mock. Strict JSON contracts. Validation parses the JSON, checks the schema, then checks every move mentioned against the engine data, dropping sentences with unverified moves. A suggested move that contradicts the engine is replaced with the engine's move. A hint that leaks the move or its target square is rejected. The pipeline retries once, then falls back to engine-only text. Results are cached per FEN, move, level and model.
- **PWA**: manifest, Workbox service worker that precaches the app shell, the engine JS and WASM, and the ECO data. Mobile-first layout with bottom tab bar, tested at 375 px.

## Verification (real output)

`npm test`
```
 RUN  v5.1.2 /Users/angel/Chess
 Test Files  3 passed (3)
      Tests  50 passed (50)
```
Covers classification thresholds and eval clamping, UCI parsing, JSON extraction and schema checks, illegal and unverified move filtering, hint leak detection, the retry → fallback → cache pipeline, the mock provider end to end, mistake tagging (hanging piece, missed tactic, missed mate, king safety, phases), weakness ranking, and legality of every bundled opening line.

`npm run build`
```
> tsc -p tsconfig.json && vite build
✓ 47 modules transformed.
✓ built in 75ms
PWA v2.0.0
mode      generateSW
precache  13 entries (2362.60 KiB)
```

`npm run dev`, in-app browser at 375×812:
- Full game won by checkmate against Skill 5, 43 moves ending in `Rd3#`. Coach verdicts appeared on every move ("Best e4 +0.4", "Inaccuracy h3 … Best: Bc4"). Review, lessons and opening explanation all worked with the mock provider.
- Second game lost to Skill 20 by checkmate (`Qd1#`). The weakness dashboard then showed Opening phase ×3, Hanging pieces ×2, King safety ×1.
- Real NanoGPT from the browser: model list loaded (prices shown), and a fake key got "NanoGPT rejected the API key", so CORS works for both endpoints.

PWA (headless Chrome over CDP against `vite preview`):
```
online:  swState "activated", controlled true, cache includes /engine/stockfish-19-lite-single.wasm, .js, index.html, assets
offline (preview server stopped): appShellLoaded true, moves "1.e4e6", coach "Best e4 +0.3"
```

## Known gaps

- Promotion always picks a queen (no piece chooser).
- Mistake tags are heuristic (material swings along engine lines) and will be noisy.
- Review depth is 11 on the lite net. Verdicts can differ slightly from the live coach, which uses depth 12.
- The move filter treats bare squares ("d5") as squares, not moves. Only piece moves, captures, castling, promotions and numbered pawn moves are checked. It is strict, so it may drop harmless sentences that name a sensible move the engine didn't list.
- No drills or puzzles yet: the "targeted drills" step of the loop is only advice text.
- Not yet tested with a real key or on a physical phone. The in-app browser blocks service workers, so the PWA was verified in headless Chrome instead.
- `npm audit` reports 4 moderate issues in dev dependencies (not shipped).

## Recommended next 3 steps

1. Spaced-repetition puzzles from your own mistakes. The positions are already stored (`examples` per tag), and this closes the drill step of the loop.
2. Lichess / Chess.com game import, so the weakness profile fills from real games.
3. Decide on the Stockfish licensing route before any store build (see DESIGN.md §6).
