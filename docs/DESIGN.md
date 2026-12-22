# Chess Tutor — Design

## 1. Vision

A pocket coach that makes a player improve as fast as possible. Magnus Carlsen noted a wave of new players who had clearly learned from engines: they played moves no human would. This app aims to give every player that kind of education, with the engine as the judge and a language model as the teacher who explains the *idea*.

**Core principle.** Stockfish (WASM, in a Web Worker) is the only source of truth for evaluations, best moves and mistake size. The LLM only explains: it receives the FEN, the moves, and the engine output, and returns structured JSON. Every move the LLM mentions is checked with chess.js and against the engine before display; illegal or contradicting moves are dropped.

### Learning loop

```
play ──► analyze ──► find weaknesses ──► targeted drills ──► play
 ▲  (engine verdict    (full-game review,   (weakness profile,   (MVP: profile tells you
 │   per move, hints)   key moments)         tags by type/phase)  what to watch; drills Later)
 └────────────────────────────────────────────────────────────────┘
```

## 2. Features

### MVP (Phase 2)
1. **Play vs engine** — legal-move enforcement, strength slider (Stockfish `Skill Level` 0–20 or `UCI_LimitStrength`/`UCI_Elo`), undo, flip, PGN export.
2. **Live coach panel** — after each user move: verdict (best / good / inaccuracy / mistake / blunder) from centipawn loss. Buttons: **Why?** (LLM explains move + better alternative) and **Hint** (idea-level nudge, never the move).
3. **Post-game review** — full engine pass, key moments list, LLM "3 biggest lessons".
4. **Opening explorer basics** — bundled ECO JSON names the opening; LLM explains the plans for both sides.
5. **Weakness profile v1** — every reviewed game stored locally; mistakes tagged by type (hanging piece, missed tactic, king safety, endgame technique, opening phase) and phase; dashboard of top 3.
6. **Settings** — paste/test NanoGPT key (stored on device only, with a notice), model picker with price from `GET /models`, player level (beginner / intermediate / advanced).
7. **PWA** — installable, offline play and analysis, mobile-first at 375 px, one-handed (controls in the bottom half).

### Phase 3 (built)
8. **Drills from your own mistakes** — every mistake/blunder (unless the position was already lost, ≤ −5 for the mover) becomes a "find the best move" puzzle. The engine judges answers: its best move, or any move within 50 cp of it, is correct. Two tries, then the solution. SM-2-style spaced repetition (again: 10 min; good: 1 → 3 → interval × ease days; hint or retry counts as hard). Filter by weakness tag; "Drill these positions" from the weakness dashboard.

9. **Game import** — public games from Lichess (`GET /api/games/user/{username}`, ndjson) and Chess.com (monthly archives under `/pub/player/{username}/games/`); both allow browser calls without a key. Standard chess from the normal start only; every move replayed through chess.js; dedupe by `li_<id>` / `cc_<uuid>`. Imported games are reviewed in the background at depth 10 and then feed the weakness profile and drills like played games.

10. **"Find the engine idea" drills**: a second Drills mode built from your own games. A position qualifies when the engine's top move beats the second-best by at least 80 cp, you didn't play it, the position isn't lost (> -3) or trivially won (2nd-best < +5), and the move is counterintuitive: a sacrifice (piece offered with no cheaper recapture, or the best line at least 2 pawns down once the exchange settles), a quiet move when your move or the runner-up was a capture or check, a retreat, a king walk outside the endgame, or an underpromotion. Hint names the kind of idea only (no LLM call); "Why?" asks the LLM to explain why the counterintuitive move works. Engine-only heuristics; no human-likelihood model yet.

11. **Opening repertoire trainer** (Openings tab): lines per colour stored as SAN from the start position, keyed by position (FEN without move counters) so transpositions merge. Build by playing moves or starting from a bundled ECO opening; the engine grades each of your moves like the live coach and suggests its top 3 moves/replies, marking replies you already cover. Conflicts (two different moves of yours in one position) are flagged. Training plays the opponent's moves and checks yours; a wrong move shows your prepared move and fails the line (back in 10 min); a move you prepared in another line is a detour, graded hard. Same SM-2 scheduler as drills (`schedule` is generic over an `SrsCard`). Game review shows a "Repertoire check": where you or your opponent left your preparation. "Plans" reuses the opening explanation prompt.

12. **Voice coaching** (browser Web Speech API, no dependency): a read-aloud button on every coach text (explanations, hints, lessons, opening plans); optional spoken verdict after each of your moves plus the engine's reply ("Mistake. About 1.8 pawns lost. Better was knight f 3." / "Engine plays knight f 6."). SAN is converted to words before speaking (`src/voice/speech.ts`), so only validated engine/coach text is spoken. Optional push-to-talk mic in Play: spoken moves ("knight f3", "e takes d5", "castle long", "e8 knight") are matched against chess.js legal moves only, with homophones handled and a picker when two moves fit; commands: hint, why, undo, flip, repeat (`src/voice/listen.ts`). Speech output uses device voices (works offline); recognition depends on the browser (Chrome sends audio to an online service; unsupported browsers just hide the mic). Settings: voice, speed, both toggles.

13. **Maia human-like opponent** (new dependency `onnxruntime-web`, approved 2026-12-20). Maia-2 rapid (CSSLab, MIT) exported to ONNX by `scripts/export-maia.py` from the official weights (SHA-256 checked), weights stored as fp16 with float32 compute: `public/maia/maia2-rapid.onnx`, 42.5 MB; parity with PyTorch is tested. Runs in a Web Worker on the single-threaded WASM backend (no COOP/COEP). Not precached: a one-time "Download Maia (57 MB)" (model + ORT WASM) into Cache Storage, then offline. Encoding (`src/maia/encode.ts`) is a port of maia2's preprocessing, checked against Python fixtures. Play: opponent = Stockfish or Maia at 1100-2000+, with the player's rating as Maia's opponent input; moves sampled among those humans play ≥5% of the time. Maia-2 was trained without the first 10 plies, so there the bot follows the bundled openings or, out of book, lets Maia choose among Stockfish's top 4. Drills: engine ideas get a Maia estimate ("~2% of 1500 players find it"), the rarest come first, and ideas ≥35% of players find are left out. If Maia fails, Stockfish plays the move and a note says so. Stockfish remains the only judge of move quality.

### Later
cloud sync. See §7.

### Three tabs (2026-12-22)
The app was cut from eight tabs to three. This section wins where older ones differ.

- **First open**: one question, Apprentice to Grandmaster (`playerSkill`). It sets the suggested opponent, the coach's language, the size of a mistake that stops the game (`STOP_AT`) and the bundled puzzle set.
- **Play**: ten opponents (`src/opponents`), each Stockfish at a small depth choosing among its candidate moves with a temperature and a style bonus. Ratings are measured engine against engine, so they are estimates. Tabs are hidden while a game is on screen, and the game screen never scrolls.
- **Coach**: silent while you play well. A serious mistake stops the game before the opponent answers, and short steps (`src/coach/lesson.ts`) play out the consequence on the board. The AI is called only by "Explain it in words" and Hint. Mistakes you take back become puzzles.
- **Progress**: the last game's turning point, accuracy trend, costliest weaknesses, games, import. Growth is one tap further.
- **Learn**: puzzles (own mistakes, set for your level, moves people miss), traps, openings (the repertoire trainer) and stories (the campaign).
- **Settings**: a button in the corner of each tab.
- **Not linked any more**: Maia and the Panel. Their code is still in the repository.
- **Planned homes**: The Adjournment in Play, The Other Chair in Progress.

## 3. Architecture

```
React UI (screens: Play, Review, Profile, Settings)
   │
   ├── game/      chess.js wrappers, PGN, phase detection, openings lookup
   ├── engine/    EngineClient (promise API) ──postMessage──► Web Worker
   │              (stockfish lite single-threaded WASM; no COOP/COEP)
   ├── coach/     classify.ts (cp-loss → verdict), tagging.ts (mistake → tags),
   │              review.ts (full-game analysis), hint/why orchestration
   ├── ai/        provider.ts (interface) ◄── nanogpt.ts (BYO key), mock.ts (offline demo)
   │              factory.ts, prompts.ts, validate.ts (JSON + move filtering), coach.ts (cache, retry, fallback)
   ├── drills/    srs.ts (puzzle builder, scheduler, answer judging), sync.ts
   ├── importer/  parse.ts (API game → GameRecord), sources.ts (fetch), importer.ts (store + background review)
   └── db/        Dexie (IndexedDB): games, analyses, explanations, settings, puzzles, repertoire
```

- **Single engine owner.** One `EngineClient` serialises requests (queue) so play, coaching and review never interleave UCI commands.
- **Two analysis modes.** *Play* uses the configured skill/Elo for the opponent. *Coach/review* always uses full strength with `MultiPV 3` at fixed depth, so verdicts stay consistent whatever the opponent strength.
- **AI boundary.** UI code only calls `AIProvider` (`explainMove`, `hint`, `gameLessons`, `explainOpening`, `listModels`, `testKey`). Swapping BYO key for a server proxy means adding another implementation; no UI change.
- **Offline.** vite-plugin-pwa precaches the app shell, the Stockfish JS + WASM and the ECO JSON. Only `ai/` needs the network; its buttons disable with a message when offline or with no key.

### Move classification

Centipawn loss = eval(best move) − eval(played move), from the mover's view, with mate scores mapped to ±10,000 and evals clamped to ±1,000 so a lost-anyway position isn't flagged as a blunder. If the mover is still ≥ +5 after the move, the verdict is capped at "good".

| Verdict | cp loss |
|---|---|
| best | played = engine best, or ≤ 10 |
| good | ≤ 50 |
| inaccuracy | ≤ 100 |
| mistake | ≤ 250 |
| blunder | > 250 |

### Mistake tagging (heuristic, engine-driven)

Applied to mistakes and blunders only. Multiple tags allowed.
- **hanging_piece** — after the played move, the opponent's best reply captures material the mover failed to defend (SEE-lite: the capture wins ≥ 2 pawns of material in the engine line).
- **missed_tactic** — the engine best move was a capture / check / leads to a material gain ≥ 2 pawns within the PV, and the player didn't play it.
- **king_safety** — the played move is a king move or pawn move in front of a castled king in the middlegame, or the engine refutation is a check/mating line.
- **opening_phase** — any mistake in the opening phase.
- **endgame_technique** — any mistake in the endgame phase.

**Phase**: endgame when total non-pawn material (both sides, excluding kings) ≤ 26 points, or both queens are off and ≤ 6 minor/major pieces remain; otherwise opening while ply ≤ 20; otherwise middlegame.

## 4. Data model (IndexedDB via Dexie)

```ts
games:        { id, createdAt, pgn, uciMoves, sanMoves, result, playerColor, engineLevel, opening?, source?: 'lichess'|'chesscom', url? }
analyses:     { gameId, moves: MoveAnalysis[], accuracy, createdAt }
  MoveAnalysis { ply, san, fenBefore, bestSan, bestUci, evalBefore, evalAfter,
                 cpLoss, verdict, phase, tags: WeaknessTag[] }
explanations: { key /* sha(fen|move|kind|level|model) */, json, createdAt }   // LLM cache
settings:     { key, value }   // apiKey (device only), model, level, engine strength
puzzles:      { id /* gameId:ply */, gameId, move: MoveAnalysis, tags, due, interval, ease, reps, lapses, lastGrade }
repertoire:   { id, color, name, moves: SAN[], checks: {ply, verdict, cpLoss, bestSan}[], due, interval, ease, reps, lapses }
```

The weakness dashboard is a pure aggregation over `analyses` (count by tag, weighted by cp loss, recency).

## 5. LLM prompt contracts

All calls: system prompt sets role ("chess coach; the engine is always right; never invent moves; answer JSON only"), level style (beginner = plain words, no notation beyond the moves given; intermediate = concepts named; advanced = concise, concrete lines). `temperature 0.3`, `response_format: {type:"json_object"}` when supported, `max_tokens` capped per call. Only the minimum context is sent.

**explainMove** — in: `{fen_before, move_played_san, verdict, cp_loss, eval_before, eval_after, best_move_san, best_line_san[≤6], alternatives[{san, eval}]≤3, phase, level}`
out: `{summary: string, idea: string, better_move_san: string|null, themes: string[]}`

**hint** — in: `{fen, side_to_move, best_line_san (hidden from user), eval, level}`
out: `{hint: string, themes: string[]}` — validated so the hint text does not contain the best move's SAN or destination square.

**gameLessons** — in: `{pgn_moves, player_color, opening, key_moments[≤6 {ply, san, verdict, cp_loss, best_san, tags}], level}`
out: `{lessons: [{title, explanation, ply|null}] (exactly 3), overall: string}`

**explainOpening** — in: `{eco, name, moves_san, level}`
out: `{summary, plans_white: string[], plans_black: string[], typical_mistakes: string[]}`

**Validation pipeline.** Parse (strip code fences, find first `{…}`) → schema check (types, lengths) → extract every SAN-like token from text fields → check each against chess.js in the given position (or along the given line) → if `better_move_san` is illegal or ≠ engine best, replace it with the engine's move. Sentences that cite illegal moves are removed. On failure: one retry, then fall back to an engine-only template ("Engine prefers Nf3 (+0.8). Your move lost 1.4 pawns.").

**Caching & cost.** Cached by FEN + move + kind + level + model. Never automatic: every call is user-initiated.

## 6. Risks

- **Licensing (decided 2026-12-20): the whole app is free software under GPL-3.0-or-later**, Stockfish's licence, as the Lichess app does. Stockfish ships unmodified; `src/about/licences.ts` pins the exact source commit and lists every shipped component, shown in Settings → About & licences; `tests/licences.test.ts` fails if a dependency is unlisted or Stockfish is upgraded without re-pinning. All other components are permissive (MIT, BSD-2-Clause, Apache-2.0) and GPL-compatible. Before release: publish the repository and set `APP_SOURCE_URL`. Residual risk: Apple's standard user terms arguably conflict with the GPL and a copyright holder could complain to Apple (VLC, 2011); GPL Stockfish apps, including Lichess, are on the App Store today. Get legal review before the first store submission. Memo: "Stockfish licence and the app stores".
- **CORS.** Checked on 2026-12-19: NanoGPT's preflight to `/api/v1/chat/completions` and `/models` returns `access-control-allow-origin: *` with `Authorization, Content-Type` allowed. Direct browser calls work; no proxy needed. Could change without notice, so errors are surfaced clearly.
- **App store rules for BYO-key AI.** Apple guideline 3.1.1 restricts unlocking features through mechanisms other than IAP; a key-entry field that unlocks paid AI may be questioned. Google is more permissive but requires a privacy disclosure for data sent to third parties. Mitigation: core app (play/analysis) fully works without a key; offer a proxied subscription through IAP later.
- **Key security.** A key in IndexedDB is readable by any script on the origin (XSS) and by anyone with the device. No third-party scripts, strict CSP in production, clear notice, "forget key" button.
- **LLM hallucination.** Mitigated by validation pipeline; residual risk is wrong *ideas* in prose with legal moves. Keep prompts grounded on engine lines.
- **Performance on low-end phones.** Lite single-thread WASM at depth 12–14; review uses lower depth and progress UI.
- **Heuristic tags are noisy.** v1 is explicitly approximate; refine with real data.

## 7. Later roadmap — evaluation

| Idea | Value | Effort | Notes |
|---|---|---|---|
| Lichess / Chess.com import | Built (Phase 3) | — | See feature 9 |
| Spaced-repetition puzzles from own mistakes | Built (Phase 3) | — | See feature 8 |
| Opening repertoire trainer | Medium | **Built (Phase 3)** | Needs a larger opening tree than the MVP ECO subset |
| Maia human-like opponent | High for realism | **Built (Phase 3)** | Needs ONNX/lc0 weights in browser; check model licences and size |
| "Find the engine idea" exercises | High, differentiating (Carlsen's point) | **Built (Phase 3)**, ranked by Maia | Ideas most players find are left out |
| Voice coaching | Nice-to-have | **Built (Phase 3)** | Web Speech API for TTS is free; keep text as source |
