import type { AIProvider, CompletionRequest, ModelInfo } from './provider';

/**
 * Offline demo provider. Builds plausible JSON from the engine data in the prompt, so the
 * whole LLM pipeline (prompting, parsing, validation, caching, UI) can be exercised with no key.
 */
export class MockProvider implements AIProvider {
  readonly id = 'mock';

  async complete(req: CompletionRequest): Promise<string> {
    await new Promise((r) => setTimeout(r, 250));
    const user = req.messages.find((m) => m.role === 'user')?.content ?? '';
    const sys = req.messages.find((m) => m.role === 'system')?.content ?? '';
    const jsonStart = user.indexOf('{');
    const data = jsonStart >= 0 ? (JSON.parse(user.slice(jsonStart)) as Record<string, unknown>) : {};

    if (sys.includes('"better_move_san"')) {
      const best = String(data.best_move_san ?? '');
      const played = String(data.move_played_san ?? '');
      const verdict = String(data.verdict ?? '');
      const isBest = verdict === 'best';
      return JSON.stringify({
        summary: isBest
          ? `${played} is exactly what the engine wanted here.`
          : `${played} was ${/^[aeiou]/.test(verdict) ? 'an' : 'a'} ${verdict}: it cost about ${(Number(data.cp_loss) / 100).toFixed(1)} pawns.`,
        idea: isBest
          ? 'It keeps your pieces coordinated and follows the main plan of the position. (Demo explanation from the mock AI.)'
          : `The engine prefers ${best}, which keeps more pressure and avoids the opponent's best reply. (Demo explanation from the mock AI.)`,
        better_move_san: isBest ? null : best,
        themes: [String(data.phase ?? 'middlegame'), isBest ? 'good move' : 'calculation'],
      });
    }
    if (sys.includes('"hint"')) {
      return JSON.stringify({
        hint: 'Look at your least active piece and at what your opponent just left undefended. (Demo hint from the mock AI.)',
        themes: ['activity'],
      });
    }
    if (sys.includes('"lessons"')) {
      const km = (data.key_moments as { move_number: number; played_san: string; best_san: string }[] | undefined) ?? [];
      const lessons = [0, 1, 2].map((i) => {
        const k = km[i];
        return k
          ? {
              title: `Move ${k.move_number}: ${k.played_san} instead of ${k.best_san}`,
              explanation: `Before playing ${k.played_san}, check your opponent's forcing replies. ${k.best_san} was stronger. (Demo lesson from the mock AI.)`,
              move_number: k.move_number,
            }
          : { title: 'Keep scanning checks, captures and threats', explanation: 'A consistent blunder-check habit is the fastest way to improve. (Demo lesson.)', move_number: null };
      });
      return JSON.stringify({ lessons, overall: 'A useful game to learn from. (Demo summary from the mock AI.)' });
    }
    if (sys.includes('"plans_white"')) {
      return JSON.stringify({
        summary: `${String(data.name ?? 'This opening')} leads to a balanced fight for the centre. (Demo explanation.)`,
        plans_white: ['Develop quickly and castle', 'Fight for central space'],
        plans_black: ['Challenge the centre with a pawn break', 'Complete development before attacking'],
        typical_mistakes: ['Moving the same piece twice in the opening'],
      });
    }
    return '{"ok": true}';
  }

  async listModels(): Promise<ModelInfo[]> {
    return [{ id: 'mock', name: 'Mock (offline demo)', promptPrice: 0, completionPrice: 0 }];
  }

  async testKey() {
    return { ok: true, message: 'Mock provider: no key needed.' };
  }
}
