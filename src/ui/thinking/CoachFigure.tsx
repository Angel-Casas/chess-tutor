/**
 * The coach: a knight built from small tiles that is always there during a game. Between moves it
 * slowly turns into the other pieces, and it is a knight again whenever it speaks. While it thinks,
 * its tiles stream into other pieces one by one, and when the answer is ready they come back.
 * Tapping it blows the tiles apart for a moment.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from 'react';
import { useDark } from '../../appearance';
import { Flock, type Cell, type Tile } from './flock';
import { COLORS, drawTiles, ORDER, pieceCells, type PieceType } from './mosaic';

const MOVING_MS = 31;
/** Nothing but a slow glint changes at rest, so fewer frames save battery. */
const RESTING_MS = 80;

interface Scene {
  size: number;
  rest: Cell[] | null;
  pieces: Cell[][];
  /** The shapes it wanders through at rest, starting with `rest`. */
  idle?: Cell[][];
}

/** One of the coach's tiles, lent to the board. */
export interface Loan {
  color: string;
  /** Where it belongs right now, in client pixels. */
  where: () => [number, number];
  back: () => void;
}
export interface TileLender {
  /** Up to `count` tiles, never letting more than `share` of the figure be away at once. */
  lend: (count: number, share: number) => Loan[];
  /** A place in the figure to fly from or to without taking a tile. */
  spare: () => Loan | null;
}

const noMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `scene` lays the shapes out for the current size of the canvas. A new `place` lays them out again. */
function TileCanvas({ thinking, place, scene, lender }: { thinking: boolean; place: string; scene: (canvas: HTMLCanvasElement) => Scene; lender?: Ref<TileLender> }) {
  const dark = useDark();
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ flock: Flock; scene: Scene; width: number; height: number; thinking: boolean } | null>(null);
  const want = useRef(thinking);
  want.current = thinking;
  const layOut = useRef(scene);
  layOut.current = scene;
  const tone = dark ? 'dark' : 'light';

  // Lay out now, and again when the space or the place changes.
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const fit = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      if (!width || !height) return;
      const s = layOut.current(el);
      const cur = live.current;
      if (cur && cur.width === width && cur.height === height && cur.scene.size === s.size) {
        const there = sameSpot(cur.scene.rest, s.rest) && cur.flock.shown === 0;
        const same = there && !cur.scene.idle === !s.idle;
        cur.scene = s;
        if (!cur.thinking && !same) settle(cur.flock, s, there);
        return;
      }
      const d = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(width * d);
      el.height = Math.round(height * d);
      const flock = new Flock({ width: width / s.size, height: height / s.size });
      const count = Math.max(1, ...s.pieces.map((p) => p.length), s.rest?.length ?? 0);
      // Without a resting place the tiles come in from the left edge.
      flock.place(s.rest ?? Array.from({ length: count }, (_, i) => ({ x: -3, y: (i / count) * (height / s.size), shade: 'light' as const })), count);
      live.current = { flock, scene: s, width, height, thinking: false };
      settle(flock, s, true);
      sync();
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [place]);

  useEffect(sync, [thinking]);

  function sync() {
    const cur = live.current;
    if (!cur || cur.thinking === want.current) return;
    cur.thinking = want.current;
    const { pieces } = cur.scene;
    if (cur.thinking && noMotion()) cur.flock.place(pieces[Math.floor(Math.random() * pieces.length)] ?? [], cur.flock.tiles.length);
    else if (cur.thinking) cur.flock.think(pieces);
    else settle(cur.flock, cur.scene, false);
  }

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const still = noMotion();
    let raf = 0;
    let last = performance.now();
    let time = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const cur = live.current;
      // Hidden tabs keep the game mounted: skip the work while nobody sees it.
      if (!cur || !el.offsetParent) return;
      const moving = cur.thinking || cur.flock.moving;
      if (now - last < (moving ? MOVING_MS : RESTING_MS)) return;
      const dt = Math.min(0.09, (now - last) / 1000);
      last = now;
      if (!still) {
        time += dt;
        cur.flock.step(dt);
      }
      const d = el.width / cur.width;
      g.setTransform(d, 0, 0, d, 0, 0);
      drawTiles(g, { tiles: cur.flock.tiles, time, tone, size: cur.scene.size, width: cur.width, height: cur.height, faint: !cur.thinking, blink: !still && !moving && cur.flock.shown === 0 && time % 4.7 < 0.16 });
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [tone]);

  useImperativeHandle(lender, () => {
    const loan = (tiles: Tile[]): Loan => {
      const first = tiles[0]!;
      return {
        color: COLORS[tone][first.home.shade],
        where: () => {
          const r = canvas.current?.getBoundingClientRect();
          const size = live.current?.scene.size ?? 0;
          return [(r?.left ?? 0) + first.home.x * size, (r?.top ?? 0) + first.home.y * size];
        },
        back: () => tiles.forEach((t) => (t.away = false)),
      };
    };
    return {
      lend: (count, share) => {
        // Several tiles can rest in one place, and they leave together.
        const places = new Map<string, Tile[]>();
        for (const t of live.current?.flock.tiles ?? []) {
          const key = `${t.home.x},${t.home.y}`;
          places.set(key, [...(places.get(key) ?? []), t]);
        }
        const all = [...places.values()];
        const here = all.filter((p) => !p[0]!.away);
        const room = Math.max(0, Math.floor(all.length * share) - (all.length - here.length));
        const picked = here
          .map((p) => ({ p, k: Math.random() }))
          .sort((a, b) => a.k - b.k)
          .slice(0, Math.min(count, room))
          .map(({ p }) => p);
        for (const p of picked) for (const t of p) t.away = true;
        return picked.map(loan);
      },
      spare: () => {
        const tiles = live.current?.flock.tiles ?? [];
        const t = tiles[Math.floor(Math.random() * tiles.length)];
        return t ? loan([t]) : null;
      },
    };
  }, [tone]);

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const cur = live.current;
    if (!cur || noMotion()) return;
    const r = e.currentTarget.getBoundingClientRect();
    cur.flock.scatter((e.clientX - r.left) / cur.scene.size, (e.clientY - r.top) / cur.scene.size);
  };
  return <canvas ref={canvas} className="coach-tiles" aria-hidden="true" onPointerDown={onPointerDown} />;
}

const sameSpot = (a: Cell[] | null, b: Cell[] | null) => a?.length === b?.length && a?.[0]?.x === b?.[0]?.x && a?.[0]?.y === b?.[0]?.y;

/** Back to the resting figure, unless it is `there` already, and on from it if the scene lets it wander. */
function settle(flock: Flock, { rest, idle }: Scene, there: boolean) {
  if (!rest) return;
  if (noMotion()) flock.place(rest, flock.tiles.length);
  else {
    if (!there) flock.rest(rest);
    flock.wander(idle ?? []);
  }
}

const IDLE: readonly PieceType[] = ['B', 'R', 'Q', 'K', 'P'];

/** Room the words need above the coach, in pixels. With less than this left over, it stands beside them. */
const WORDS = 172;

/**
 * Fills its positioned parent and stands on the row of buttons there (marked data-coach-floor).
 * Tells the parent how much room it takes: data-coach is "below" or "beside", --coach-w and --coach-h its size.
 */
export function CoachFigure({ thinking, place, lender }: { thinking: boolean; place: string; lender?: Ref<TileLender> }) {
  const scene = (el: HTMLCanvasElement): Scene => {
    const box = el.parentElement!;
    const floor = box.querySelector<HTMLElement>('[data-coach-floor]');
    const top = el.getBoundingClientRect().top;
    const bottom = (floor ? floor.getBoundingClientRect().top - top : el.clientHeight) - 10;
    const below = bottom >= WORDS + 100;
    const tall = below ? Math.min(210, bottom - WORDS) : Math.min(130, bottom - 24);
    const size = tall < 140 ? 4.4 : 5.4;
    const rows = Math.max(9, Math.floor(tall / size));
    const wide = rows * size * 0.52;
    box.dataset.coach = below ? 'below' : 'beside';
    box.style.setProperty('--coach-w', `${Math.round(wide + 34)}px`);
    box.style.setProperty('--coach-h', `${Math.round(rows * size + 18)}px`);
    const ground = bottom / size;
    const middle = el.clientWidth / 2 / size;
    const high = Math.max(9, Math.min(46, Math.floor((bottom - 40) / size)));
    const resting = (t: PieceType) => pieceCells(t, rows, below ? middle : (18 + wide / 2) / size, ground);
    const rest = resting('N');
    // While it explains a mistake it stays a knight.
    const idle = place === 'game' ? [rest, ...IDLE.map(resting)] : undefined;
    return { size, rest, idle, pieces: ORDER.map((t) => pieceCells(t, high, middle, ground)) };
  };
  return <TileCanvas thinking={thinking} place={place} scene={scene} lender={lender} />;
}

/** The thinking coach as a block of its own, for places where the answer appears below a button. */
export function ThinkingCard({ active, label = 'The coach is thinking…' }: { active: boolean; label?: string }) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The button is often near the bottom of a phone screen: bring the tiles into view.
    if (active) card.current?.scrollIntoView({ block: 'nearest', behavior: noMotion() ? 'auto' : 'smooth' });
  }, [active]);
  if (!active) return null;
  const scene = (el: HTMLCanvasElement): Scene => {
    const size = 5;
    const rows = Math.floor((el.clientHeight - 56) / size);
    return { size, rest: null, pieces: ORDER.map((t) => pieceCells(t, rows, el.clientWidth / 2 / size, (el.clientHeight - 8) / size)) };
  };
  return (
    <div className="thinking-card" role="status" ref={card}>
      <TileCanvas thinking place="card" scene={scene} />
      <p>{label}</p>
    </div>
  );
}

/** True once `on` has lasted `ms`, so quick replies don't start an animation. */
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
