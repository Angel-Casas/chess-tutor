/** Light and dark mode: which one is on, and telling the page about it. */
import { useSyncExternalStore } from 'react';

export type Appearance = 'light' | 'dark' | 'auto';

/** Also read by the small script in index.html, so the page opens in the right colours. */
const KEY = 'appearance';
const BAR = { light: '#f9f5ec', dark: '#17110d' };

/** Missing outside a browser, as in the tests. */
const device = typeof matchMedia === 'undefined' ? null : matchMedia('(prefers-color-scheme: dark)');
let choice: Appearance = 'light';
const listeners = new Set<() => void>();

const isDark = () => choice === 'dark' || (choice === 'auto' && !!device?.matches);

function paint() {
  const mode = isDark() ? 'dark' : 'light';
  document.documentElement.dataset.theme = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR[mode]);
  listeners.forEach((f) => f());
}
device?.addEventListener('change', paint);

export function applyAppearance(next: Appearance) {
  choice = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* private browsing: the setting itself is still saved */
  }
  paint();
}

export function useDark(): boolean {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, isDark);
}
