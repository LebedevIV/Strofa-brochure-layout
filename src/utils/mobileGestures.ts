export interface SwipeGestureInput {
  dx: number;
  dy: number;
  durationMs: number;
  minDistancePx?: number;
  maxDurationMs?: number;
  horizontalRatio?: number;
}

/**
 * Pure deterministic detector for horizontal page-flip swipes on touchscreens.
 * Rejects vertical scrolling, tiny jitters, and slow drags.
 */
export function detectHorizontalSwipe(
  input: SwipeGestureInput
): 'prev' | 'next' | null {
  const {
    dx,
    dy,
    durationMs,
    minDistancePx = 56,
    maxDurationMs = 750,
    horizontalRatio = 1.45,
  } = input;

  if (durationMs <= 0 || durationMs > maxDurationMs) return null;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < minDistancePx) return null;
  if (absY > 0 && absX / absY < horizontalRatio) return null;

  return dx < 0 ? 'next' : 'prev';
}
