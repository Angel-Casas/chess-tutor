import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_LICENCE, COMPONENTS, STOCKFISH_VERSION } from '../src/about/licences';

const root = join(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { license: string; dependencies: Record<string, string> };
const installed = (name: string) => (JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')) as { version: string; license: string });

describe('licences', () => {
  it('the app is GPLv3 or later, with the licence text at the root', () => {
    expect(pkg.license).toBe(APP_LICENCE);
    const text = readFileSync(join(root, 'LICENSE'), 'utf8');
    expect(text).toContain('GNU GENERAL PUBLIC LICENSE');
    expect(text).toContain('Version 3, 29 June 2007');
  });

  it('lists every runtime dependency on the About screen', () => {
    const listed = new Set(COMPONENTS.map((c) => c.npm).filter(Boolean));
    for (const dep of Object.keys(pkg.dependencies)) expect(listed, `${dep} missing from src/about/licences.ts`).toContain(dep);
  });

  it('versions and licences match what is installed', () => {
    for (const c of COMPONENTS) {
      if (!c.npm || !/^\d/.test(c.version)) continue;
      const p = installed(c.npm);
      expect(p.version, c.npm).toBe(c.version);
      expect(p.license, c.npm).toBe(c.licence);
    }
  });

  it('the pinned Stockfish source matches the installed engine (re-pin the commit when upgrading)', () => {
    expect(installed('stockfish').version).toBe(STOCKFISH_VERSION);
  });

  it('every licence text the screen links to is generated or committed', () => {
    for (const c of COMPONENTS) {
      const file = join(root, 'public', c.text.replace(/^\//, ''));
      expect(existsSync(file), file).toBe(true);
    }
  });
});
