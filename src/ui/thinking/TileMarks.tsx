/**
 * The coach points at the board with its own tiles. For each word it links, some of the figure's
 * tiles fly over, take the word's colour, and frame the piece or draw the move. Then they fly home.
 * Covers the whole game screen and draws only what is away from the figure.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import type { WordLink } from '../../coach/links';
import { TONES } from '../theme';
import { frameSpots, raySpots, tileSize, type BoardBox } from './marks';
import type { Loan, TileLender } from './CoachFigure';

/** Seconds in the air, and between the first and the last tile of one mark. */
const AIR = 0.7;
const SPREAD = 0.4;
/** The figure keeps most of its tiles, so the coach is always recognisable. Copies make up the rest. */
const LEND = 0.4;

interface Traveller {
  loan: Loan | null;
  /** Which mark it belongs to; null once it is on its way home. */
  key: string | null;
  from: readonly [number, number];
  to: readonly [number, number];
  at: number;
  bend: number;
  wood: string;
  paint: string;
  letter: string;
  size: number;
}

const keyOf = (l: WordLink) => `${l.square}${l.ray ? l.ray.from + l.ray.to : ''}${l.tone}`;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function TileMarks({ links, framed, white, lender }: { links: WordLink[]; framed: ReadonlySet<string>; white: boolean; lender: RefObject<TileLender | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ out: [] as Traveller[], raf: 0, white });
  const latest = useRef({ links, framed });
  latest.current = { links, framed };
  const wanted = links.map(keyOf).join();

  const board = (): BoardBox | null => {
    const el = canvas.current;
    const wrap = el?.parentElement?.querySelector<HTMLElement>('.board-wrap');
    if (!el || !wrap) return null;
    const a = el.getBoundingClientRect();
    const b = wrap.getBoundingClientRect();
    return { x: b.left - a.left + wrap.clientLeft, y: b.top - a.top + wrap.clientTop, square: wrap.clientWidth / 8, white };
  };
  const spots = (box: BoardBox, l: WordLink) => [...frameSpots(box, l.square), ...(l.ray ? raySpots(box, l.ray, latest.current.framed.has(l.ray.to)) : [])];

  const draw = (now: number): boolean => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return false;
    const d = el.width / (el.clientWidth || 1);
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, el.clientWidth, el.clientHeight);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const cur = live.current;
    let moving = false;
    cur.out = cur.out.filter((t) => {
      const raw = (now - t.at) / 1000 / AIR;
      if (raw >= 1 && t.key === null) {
        if (t.loan) t.loan.back();
        return false;
      }
      if (raw < 1) moving = true;
      const u = ease(Math.max(0, Math.min(1, raw)));
      const x = t.from[0] + (t.to[0] - t.from[0]) * u + Math.sin(u * Math.PI) * t.bend;
      const y = t.from[1] + (t.to[1] - t.from[1]) * u;
      const landed = t.key === null ? 1 - u : u;
      g.globalAlpha = raw < 1 ? 0.9 : 1;
      g.fillStyle = landed > 0.5 ? t.paint : t.wood;
      g.fillRect(x + 0.4, y + 0.4, t.size - 0.8, t.size - 0.8);
      g.globalAlpha = 0.6;
      g.fillStyle = '#fff0d7';
      g.font = `700 ${t.size * 0.72}px Inter, sans-serif`;
      g.fillText(t.letter, x + t.size / 2, y + t.size / 2 + 0.3);
      return true;
    });
    g.globalAlpha = 1;
    return moving;
  };
  const run = () => {
    cancelAnimationFrame(live.current.raf);
    const loop = (now: number) => {
      if (draw(now)) live.current.raf = requestAnimationFrame(loop);
    };
    live.current.raf = requestAnimationFrame(loop);
  };

  // Send tiles to new marks, and call home the ones no longer needed.
  useEffect(() => {
    const cur = live.current;
    const el = canvas.current;
    const box = board();
    if (!el || !box) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const now = performance.now();
    const origin = el.getBoundingClientRect();
    const want = new Map(latest.current.links.map((l) => [keyOf(l), l]));
    const have = new Set<string>();
    const home = (loan: Loan | null): readonly [number, number] => {
      const p = (loan ?? lender.current?.spare())?.where();
      return p ? [p[0] - origin.left, p[1] - origin.top] : [el.clientWidth / 2, el.clientHeight];
    };
    for (const t of cur.out) {
      if (t.key === null) continue;
      if (want.has(t.key)) {
        have.add(t.key);
        continue;
      }
      t.key = null;
      t.from = t.to;
      t.to = home(t.loan);
      t.at = still ? now - AIR * 1000 : now + Math.random() * SPREAD * 700;
    }
    for (const [key, link] of want) {
      if (have.has(key)) continue;
      const all = spots(box, link);
      const loans = lender.current?.lend(all.length, LEND) ?? [];
      all.forEach((to, i) => {
        const loan = loans[i] ?? null;
        cur.out.push({
          loan,
          key,
          from: home(loan),
          to,
          at: still ? now - AIR * 1000 : now + (i / all.length) * SPREAD * 1000,
          bend: (Math.random() - 0.5) * 90,
          wood: loan?.color ?? lender.current?.spare()?.color ?? TONES[link.tone],
          paint: TONES[link.tone],
          letter: 'KQRBN#'[Math.floor(Math.random() * 6)]!,
          size: tileSize(box),
        });
      });
    }
    run();
  }, [wanted]);

  // A new size, or a flipped board: put every mark straight in its new place.
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const fit = () => {
      const d = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(el.clientWidth * d);
      el.height = Math.round(el.clientHeight * d);
      const box = board();
      if (!box) return;
      for (const link of latest.current.links) {
        const key = keyOf(link);
        const all = spots(box, link);
        live.current.out.filter((t) => t.key === key).forEach((t, i) => Object.assign(t, { to: all[i] ?? t.to, size: tileSize(box) }));
      }
      run();
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    const wrap = el.parentElement?.querySelector('.board-wrap');
    if (wrap) watch.observe(wrap);
    return () => watch.disconnect();
  }, [white]);

  useEffect(
    () => () => {
      cancelAnimationFrame(live.current.raf);
      for (const t of live.current.out) t.loan?.back();
      live.current.out = [];
    },
    [],
  );
  return <canvas ref={canvas} className="tile-marks" aria-hidden="true" />;
}
