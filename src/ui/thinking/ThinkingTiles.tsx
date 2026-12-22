/**
 * What the player sees while the AI or an opponent thinks: small tiles that fly like a flock and
 * settle into chess pieces. Tapping scatters them. When the wait ends they dissolve.
 */
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { Flock } from './flock';
import { drawTiles, pieceCells, type Tone } from './mosaic';

const DISSOLVE_MS = 550;
const FRAME_MS = 31;

interface Props {
  active: boolean;
  tone: Tone;
  /** Space kept for words above the pieces, in pixels. */
  top: number;
  /** The pieces stand on top of this element; without it they use the whole height. */
  floor?: RefObject<HTMLElement | null>;
  size?: number;
}

/** Fills its nearest positioned parent. */
export function ThinkingTiles({ active, tone, top, floor, size = 5.8 }: Props) {
  const [shown, setShown] = useState(active);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flock = useRef<Flock | null>(null);
  const leaving = useRef<number | null>(null);

  useEffect(() => {
    if (active) {
      leaving.current = null;
      setShown(true);
      return;
    }
    leaving.current = performance.now();
    const t = window.setTimeout(() => setShown(false), DISSOLVE_MS);
    return () => window.clearTimeout(t);
  }, [active]);

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!shown || !el || !g) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let time = 0;
    let last = 0;
    let raf = 0;

    const draw = (now: number) => {
      const gone = leaving.current === null ? 0 : Math.min(1, (now - leaving.current) / DISSOLVE_MS);
      drawTiles(g, { tiles: flock.current?.tiles ?? [], time, tone, size, width, height, top: Math.floor(top / size), gone });
    };
    const fit = () => {
      if (el.clientWidth === width && el.clientHeight === height) return;
      width = el.clientWidth;
      height = el.clientHeight;
      const d = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(width * d);
      el.height = Math.round(height * d);
      g.setTransform(d, 0, 0, d, 0, 0);
      const area = { width: width / size, top: top / size, bottom: ((floor?.current?.offsetTop ?? height) - 6) / size };
      flock.current = area.bottom - area.top >= 9 ? new Flock(pieceCells(area), area) : null;
      if (still) flock.current?.settle();
      draw(performance.now());
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!still) {
        time += dt;
        if (leaving.current === null) flock.current?.step(dt);
      }
      if (!still || leaving.current !== null) draw(now);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      flock.current = null;
    };
  }, [shown, tone, top, size, floor]);

  if (!shown) return null;
  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    flock.current?.scatter((e.clientX - r.left) / size, (e.clientY - r.top) / size);
  };
  return <canvas ref={canvas} className={`thinking-tiles${active ? '' : ' leaving'}`} aria-hidden="true" onPointerDown={onPointerDown} />;
}

/** The same tiles as a block of their own, for places where the answer appears below a button. */
export function ThinkingCard({ active, label = 'The coach is thinking…' }: { active: boolean; label?: string }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The button is often near the bottom of a phone screen: bring the tiles into view.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (active) card.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [active]);
  if (!active) return null;
  return (
    <div className="thinking-card" role="status" ref={card}>
      <ThinkingTiles active tone="dark" top={44} />
      <p>{label}</p>
    </div>
  );
}

/** True once `on` has lasted `ms`, so quick replies don't flash an animation. */
export function useLasting(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) {
      setLate(false);
      return;
    }
    const t = window.setTimeout(() => setLate(true), ms);
    return () => window.clearTimeout(t);
  }, [on, ms]);
  return on && late;
}
