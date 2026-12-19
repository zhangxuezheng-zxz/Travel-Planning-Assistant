export type SheetState = 'collapsed' | 'half' | 'expanded';
type SheetHeights = Record<SheetState, number>;

export function sheetHeightsFor(viewportHeight: number, compact = false): SheetHeights {
  const expanded = Math.max(88, viewportHeight - (compact ? 60 : 112));
  return {
    collapsed: 88,
    half: Math.max(88, Math.min(viewportHeight * 0.48, expanded)),
    expanded,
  };
}

export function snapSheet(
  current: SheetState,
  distance: number,
  velocity: number,
  startHeight: number,
  heights: SheetHeights,
): SheetState {
  if (Math.abs(distance) <= 8) return current;
  // 一次明确的上拉或下拉直接到达端点，轻微慢拖仍可停在中间。
  if (Math.abs(distance) >= 24 || Math.abs(velocity) >= 0.35) {
    return distance > 0 ? 'expanded' : 'collapsed';
  }
  const height = startHeight + distance;
  const states: SheetState[] = ['collapsed', 'half', 'expanded'];
  return states.reduce((nearest, state) =>
    Math.abs(heights[state] - height) < Math.abs(heights[nearest] - height) ? state : nearest,
  );
}
