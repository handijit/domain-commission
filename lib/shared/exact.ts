import { divideRounded } from "@handijitcom/decimal";

// Exact fractions of a kuruş: a commission is rounded once, at its result (a staff member's
// period total), never line by line. Every line keeps its exact value until then; the total is
// rounded half away from zero (`@handijitcom/decimal`'s rule) and handed back to the lines so that
// they add up to it, by the largest remainder.
//
// Splitting whole kuruş by weights is `@handijitcom/decimal`'s `allocate` (ORTAK §4); this file
// rounds a staff member's exact line values together, which `allocate` does not do: `decimal`
// has no exact fraction. It follows the same rule: a value without a fraction is never moved,
// and the kuruş left over go one each to the values that do not come out even. Its only
// rounding is `decimal`'s `divideRounded`.

/** An exact value: `n / d`, `d` above zero. */
type Exact = { readonly n: bigint; readonly d: bigint };

const abs = (value: bigint): bigint => (value < 0n ? -value : value);

const gcd = (a: bigint, b: bigint): bigint => {
  let x = abs(a);
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
};

/** `n / d` in lowest terms (`d` above zero). */
const exact = (n: bigint | number, d: bigint | number = 1n): Exact => {
  const num = BigInt(n);
  const den = BigInt(d);
  const divisor = gcd(num, den);
  return { n: num / divisor, d: den / divisor };
};

const ZERO: Exact = { n: 0n, d: 1n };

const add = (a: Exact, b: Exact): Exact =>
  exact(a.n * b.d + b.n * a.d, a.d * b.d);

const times = (a: Exact, b: Exact): Exact => exact(a.n * b.n, a.d * b.d);

const total = (values: readonly Exact[]): Exact => values.reduce(add, ZERO);

/** The value rounded half away from zero, as a safe integer. */
const rounded = (value: Exact): number =>
  Number(divideRounded(value.n, value.d));

/**
 * The exact values rounded together, by the largest remainder: the total is rounded once (half
 * away from zero) and each value keeps its whole part (towards zero); the kuruş left between the
 * whole parts and the rounded total go one each, away from zero, to the values on the total's
 * side with the largest fractions (the first of equals). So the results add up to the rounded
 * total and each is its exact value's floor or ceiling: no line is a kuruş or more away from its
 * exact value, however many lines a staff member has. Values without a fraction are never moved,
 * so whole amounts (an hourly fee of whole hours, a per-job share) stay as they are.
 */
const settle = (values: readonly Exact[]): number[] => {
  const result = values.map((value) => value.n / value.d);
  let left =
    BigInt(rounded(total(values))) -
    result.reduce((sum, value) => sum + value, 0n);
  const step = left < 0n ? -1n : 1n;
  // The fractions on the total's side: the rounded sum of all the fractions is `left`, so there
  // are at least `|left|` of them.
  const order = values
    .map((value, index) => ({
      index,
      r: abs(value.n - (result[index] as bigint) * value.d),
      d: value.d,
      side: value.n < 0n ? -1n : 1n,
    }))
    .filter((item) => item.r > 0n && item.side === step)
    .sort((a, b) => {
      const larger = a.r * b.d - b.r * a.d;
      return larger === 0n ? a.index - b.index : larger > 0n ? -1 : 1;
    });
  for (const item of order) {
    if (left === 0n) break;
    result[item.index] = (result[item.index] as bigint) + step;
    left -= step;
  }
  return result.map(Number);
};

export { add, exact, rounded, settle, times, total, ZERO };
export type { Exact };
