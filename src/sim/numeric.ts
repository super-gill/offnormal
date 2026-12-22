export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Moves a value towards a target by at most maxStep. */
export function moveTowards(value: number, target: number, maxStep: number): number {
  if (Math.abs(target - value) <= maxStep) return target;
  return value + Math.sign(target - value) * maxStep;
}

const bisectionSteps = 60;

/**
 * Root of a function that rises through zero between low and high.
 * Runs a fixed number of steps so the result is the same on every run.
 */
export function bisectRising(f: (x: number) => number, low: number, high: number): number {
  let below = low;
  let above = high;
  for (let i = 0; i < bisectionSteps; i++) {
    const middle = (below + above) / 2;
    if (f(middle) < 0) below = middle;
    else above = middle;
  }
  return (below + above) / 2;
}

/** Points of [x, y] in rising x. */
export type Curve = readonly (readonly [number, number])[];

/** Linear interpolation, held flat beyond the end points. */
export function interpolate(curve: Curve, x: number): number {
  const first = curve[0];
  if (first === undefined) throw new RangeError('A curve needs at least one point');
  let [previousX, previousY] = first;
  if (x <= previousX) return previousY;
  for (const [nextX, nextY] of curve) {
    if (x <= nextX) {
      return previousY + ((x - previousX) / (nextX - previousX)) * (nextY - previousY);
    }
    previousX = nextX;
    previousY = nextY;
  }
  return previousY;
}
