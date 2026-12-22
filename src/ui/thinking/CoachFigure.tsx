/**
 * The coach: a chess piece built from small tiles that is always there during a game. It starts as a
 * random piece and slowly turns into the others, and takes a random shape to explain a mistake. While it thinks,
 * its tiles stream into other pieces one by one, and when the answer is ready they come back.
 * Tapping it blows the tiles apart for a moment.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type PointerEvent, type Ref } from 'react';
import { useDark } from '../../appearance';
import { Flock, type Cell, type Tile } from './flock';
import { breathed, COLORS, drawTiles, type Breath, type Ripple, ORDER, pieceCells, type PieceType } from './mosaic';

const MOVING_MS = 31;
/** Only something slow happens at rest, so fewer frames save battery. */
const RESTING_MS = 48;
/** What the coach does at rest: a soft ripple of shade from its middle, or the whole figure breathing. */
const AT_REST = 'ripple' as 'ripple' | 'breath';
/** Seconds for one breath, in and out. */
const BREATH = 4.6;
/** Seconds from one ripple to the next, how fast it spreads in tiles a second, and how strong it starts. */
const RIPPLE_EVERY = 6;
const RIPPLE_SPEED = 7;
const RIPPLE_STRENGTH = 0.75;

interface Scene {
  size: number;
  /** The shapes it can rest as, in the order of ORDER. */
  rest: Cell[][] | null;
  /** At rest, slowly go from shape to shape. */
  wander: boolean;
  round: number;
  pieces: Cell[][];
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
  const live = useRef<{ flock: Flock; scene: Scene; width: number; height: number; thinking: boolean; breath: Breath } | null>(null);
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
        const here = sameSpot(cur.scene.rest?.[0], s.rest?.[0]);
        if (here && cur.scene.wander === s.wander && cur.scene.round === s.round) return;
        // It takes a new shape to speak or for a new game, and keeps it when the same game goes on.
        const now = shapeIn(cur.scene, cur.flock);
        const keep = here && s.wander && cur.scene.round === s.round;
        cur.scene = s;
        if (!cur.thinking) settle(cur.flock, s, now, keep);
        return;
      }
      const d = Math.min(2, window.devicePixelRatio || 1);
      el.width = Math.round(width * d);
      el.height = Math.round(height * d);
      const flock = new Flock({ width: width / s.size, height: height / s.size });
      const count = Math.max(1, ...[...s.pieces, ...(s.rest ?? [])].map((p) => p.length));
      // A new size keeps the piece it had. Without a resting place the tiles come in from the left edge.
      const had = cur ? shapeIn(cur.scene, cur.flock) : -1;
      const start = had >= 0 ? had : Math.floor(Math.random() * ORDER.length);
      flock.place(s.rest?.[start] ?? Array.from({ length: count }, (_, i) => ({ x: -3, y: (i / count) * (height / s.size), shade: 'light' as const })), count);
      live.current = { flock, scene: s, width, height, thinking: false, breath: { depth: 0, x: 0, y: 0 } };
      settle(flock, s, start, true);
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
    else settle(cur.flock, cur.scene, -1, false);
  }

  useEffect(() => {
    const el = canvas.current;
    const g = el?.getContext('2d');
    if (!el || !g) return;
    const still = noMotion();
    let raf = 0;
    let last = performance.now();
    let time = 0;
    let calm = 0;
    let resting = 0;
    let ripple: Ripple | null = null;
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
        // Each rest starts from nothing, and what is going on fades out when the tiles leave.
        calm = moving ? Math.max(0, calm - dt * 2) : Math.min(1, calm + dt);
        resting = calm > 0 ? resting + dt : 0;
        const { x, top, y } = extent(cur.flock.shape);
        if (AT_REST === 'breath') cur.breath = { x, y, depth: calm * (0.5 - 0.5 * Math.cos((resting / BREATH) * Math.PI * 2)) };
        else {
          // The first one comes soon after it settles, and each fades as it spreads.
          const age = (resting + RIPPLE_EVERY - 1.5) % RIPPLE_EVERY;
          const reach = (y - top) * 0.75;
          const radius = age * RIPPLE_SPEED;
          const strength = resting < 1.5 ? 0 : calm * RIPPLE_STRENGTH * Math.min(1, age * 2.5) * Math.max(0, 1 - radius / (reach * 1.35));
          ripple = strength > 0 ? { x, y: (top + y) / 2, radius, strength } : null;
        }
      }
      const d = el.width / cur.width;
      g.setTransform(d, 0, 0, d, 0, 0);
      drawTiles(g, { tiles: cur.flock.tiles, time, tone, size: cur.scene.size, width: cur.width, height: cur.height, faint: !cur.thinking, breath: cur.breath, ripple, blink: !still && !moving && shapeIn(cur.scene, cur.flock) === KNIGHT && time % 4.7 < 0.16 });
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
          const [x, y] = live.current ? breathed(live.current.breath, first.home.x, first.home.y) : [0, 0];
          return [(r?.left ?? 0) + x * size, (r?.top ?? 0) + y * size];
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

const sameSpot = (a?: Cell[], b?: Cell[]) => a?.length === b?.length && a?.[0]?.x === b?.[0]?.x && a?.[0]?.y === b?.[0]?.y;

/** The middle of a shape, its top, and the row it stands on. */
function extent(shape: Cell[]) {
  let [left, right, top, y] = [Infinity, -Infinity, Infinity, 0];
  for (const c of shape) {
    left = Math.min(left, c.x);
    right = Math.max(right, c.x + 1);
    top = Math.min(top, c.y);
    y = Math.max(y, c.y + 1);
  }
  return shape.length ? { x: (left + right) / 2, top, y } : { x: 0, top: 0, y: 0 };
}

const KNIGHT = ORDER.indexOf('N');

/** Which resting shape the tiles have now, as an index into ORDER, or -1 while they show something else. */
const shapeIn = (scene: Scene, flock: Flock) => scene.rest?.indexOf(flock.shape) ?? -1;

/** Comes to rest: it keeps the shape `now`, or takes another at random. Then it goes on in random order if it may wander. */
function settle(flock: Flock, { rest, wander }: Scene, now: number, keep: boolean) {
  if (!rest) return;
  const others = rest
    .filter((_, i) => i !== now)
    .map((p) => ({ p, k: Math.random() }))
    .sort((a, b) => a.k - b.k)
    .map(({ p }) => p);
  const kept = keep ? rest[now] : undefined;
  const first = kept ?? others.shift()!;
  if (!kept && rest[now]) others.push(rest[now]);
  if (noMotion()) {
    flock.place(first, flock.tiles.length);
    return;
  }
  if (kept) flock.shape = first;
  else flock.rest(first);
  flock.wander(wander ? [first, ...others] : []);
}

/** Room the words need above the coach, in pixels. With less than this left over, it stands beside them. */
const WORDS = 172;

/**
 * Fills its positioned parent and stands on the row of buttons there (marked data-coach-floor).
 * Tells the parent how much room it takes: data-coach is "below" or "beside", --coach-w and --coach-h its size.
 */
export function CoachFigure({ thinking, place, round, lender }: { thinking: boolean; place: string; round: number; lender?: Ref<TileLender> }) {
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
    // It holds still while it explains a mistake.
    return { size, rest: ORDER.map(resting), wander: place === 'game', round, pieces: ORDER.map((t) => pieceCells(t, high, middle, ground)) };
  };
  return <TileCanvas thinking={thinking} place={`${place} ${round}`} scene={scene} lender={lender} />;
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
    return { size, rest: null, wander: false, round: 0, pieces: ORDER.map((t) => pieceCells(t, rows, el.clientWidth / 2 / size, (el.clientHeight - 8) / size)) };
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
