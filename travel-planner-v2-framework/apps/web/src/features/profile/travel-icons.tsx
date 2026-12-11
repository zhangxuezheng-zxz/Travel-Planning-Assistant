import type { Theme } from '@travel/shared';

export type TravelIconName =
  Theme | 'relaxed' | 'standard' | 'intensive' | 'walking' | 'transit' | 'driving';
const iconPaths: Record<TravelIconName, string[]> = {
  history: ['M4 13h40L24 4 4 13Z', 'M8 39h32M5 44h38M11 18v17m9-17v17m9-17v17m9-17v17'],
  nature: ['M3 38 17 13l10 17 6-11 12 19H3Z', 'm12 22 5 5 5-5M33 7v5m-3-2h6'],
  landmark: ['M5 42h38M9 42V21h12V9h13v33M34 26h7v16', 'M14 27h2m-2 6h2m10-17h3m-3 8h3m-3 8h3'],
  art: ['M7 7h34v31H7V7Z', 'm13 31 8-12 6 8 5-6 5 10M24 38v6m-8 0h16', 'M29 14h.1'],
  family: [
    'M17 16a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z',
    'M5 40V28a12 12 0 0 1 24 0v12M35 27a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM28 43v-7a7 7 0 0 1 14 0v7',
  ],
  local: [
    'M7 20v22h34V20M12 42V29h10v13M29 29h6v7h-6',
    'M4 20 9 7h30l5 13M5 20c0 6 8 6 8 0 0 6 8 6 8 0 0 6 8 6 8 0 0 6 8 6 8 0 0 6 8 6 8 0',
  ],
  relaxed: ['M10 18h23v13a10 10 0 0 1-20 0V18M33 21h3a6 6 0 0 1 0 12h-3M8 43h31M18 7v5m9-7v7'],
  standard: [
    'M8 24h32M24 8v32M24 8l-6 6m6-6 6 6M40 24l-6-6m6 6-6 6M24 40l-6-6m6 6 6-6M8 24l6-6m-6 6 6 6',
  ],
  intensive: ['m26 3-16 25h13l-1 17 17-25H26V3Z'],
  walking: [
    'M27 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM21 42l3-12-7-6 5-10 8 1 5 9h8M5 25l10-4M29 21l-5 9 13 12M8 42h7',
  ],
  transit: [
    'M12 5h24a4 4 0 0 1 4 4v28H8V9a4 4 0 0 1 4-4ZM8 23h32M24 5v18M14 37l-3 7m23-7 3 7M15 30h1m16 0h1',
  ],
  driving: ['m8 20 5-12h22l5 12M8 20h32l3 8v11H5V28l3-8ZM5 31h38M11 39v5m26-5v5M11 26h4m18 0h4'],
};
export function TravelIcon({ name }: { name: TravelIconName }) {
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths[name].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}
