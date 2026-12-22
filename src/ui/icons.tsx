/**
 * Line icons drawn for this app (24 px grid, 1.5 px stroke, round caps).
 * Colour comes from `currentColor`, so they follow the text colour of their button.
 */
const C = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

const PATHS = {
  play: C(12, 6.5, 3) + 'M8 20l1.6-8.5h4.8L16 20M6 20h12',
  review: 'M4.5 12a7.5 7.5 0 1 0 2.6-5.7M4.5 4.5v4h4M12 8.5V12l2.8 1.8',
  drills: C(12, 12, 5) + 'M12 2.5v4.5M12 17v4.5M2.5 12H7M17 12h4.5',
  openings: 'M4 5.5c3-1 5.5-.5 8 1.5 2.5-2 5-2.5 8-1.5v13c-3-1-5.5-.5-8 1.5-2.5-2-5-2.5-8-1.5zM12 7v13',
  weaknesses: 'M3 13h4l2.2-6 4.6 11 2.2-5H21',
  growth: 'M12 21V10M12 15c-4 0-6-2.5-6-6.5 4 0 6 2.5 6 6.5zM12 11.5c0-4 2-6.5 6-6.5 0 4-2 6.5-6 6.5zM8 21h8',
  progress: 'M4 19h16M5 15l4.5-5 3.5 3L19 6M15 6h4v4',
  next: 'M9.5 6l6 6-6 6',
  undo: 'M4.5 9.5h10a5 5 0 0 1 0 10H9M8.5 5.5l-4 4 4 4',
  hint: 'M9 17.5h6M10 20.5h4M8.6 14.5a6 6 0 1 1 6.8 0c-.4.6-.4 1.4-.4 3H9c0-1.6-.1-2.4-.4-3z',
  more: C(5.5, 12, 1) + C(12, 12, 1) + C(18.5, 12, 1),
  flip: 'M8 4v15M4.5 15.5L8 19l3.5-3.5M16 20V5M12.5 8.5L16 5l3.5 3.5',
  share: 'M12 15V4M8 7.5L12 4l4 3.5M5 13v6.5h14V13',
  flag: 'M6 21V4M6 5h11l-2.5 3.5L17 12H6',
  list: 'M5 7h14M5 12h14M5 17h9',
  trap: 'M4 17h16M5 17a7 7 0 0 1 14 0M7.5 11.5L6 8M12 10V6M16.5 11.5L18 8',
  settings: 'M4 7h9M19 7h1M4 17h3M13 17h7' + C(16, 7, 2.5) + C(10, 17, 2.5),
  speaker: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11',
  stop: 'M7 7h10v10H7z',
  mic: 'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6',
  sun: C(12, 12, 4) + 'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z',
  lock: 'M6.5 11h11v9h-11zM9 11V8a3 3 0 0 1 6 0v3',
  back: 'M14.5 6l-6 6 6 6',
  panel: 'M12 4v16M8 20h8M5 7h14M5 7l-2.5 6a2.5 2 0 0 0 5 0zM19 7l-2.5 6a2.5 2 0 0 0 5 0z',
  ideas: 'M4 18L15 7M15 7h-5M15 7v5' + C(18.5, 5.5, 2),
  journey: C(5.5, 19.5, 1.5) + 'M7 19.5c4 0 3-5 7-5.5s4-3 2.5-5M16.5 2.5v6.5M16.5 3h4l-1.2 1.6 1.2 1.6h-4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="ic"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The club crest used in the masthead. */
export function Crest({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14" fill="none" stroke="var(--accent)" strokeWidth="1.2" />
      <circle cx="16" cy="16" r="11" fill="none" stroke="var(--gold)" strokeWidth=".8" />
      <path d="M12 23h8M13 23l1-6h4l1 6M14 17c-2-2-1-6 2-7 3 1 4 5 2 7" fill="none" stroke="var(--accent)" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}
