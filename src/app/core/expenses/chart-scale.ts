export interface ChartScale {
  /** Top of the axis in cents. Bars are drawn relative to this value. */
  maxCents: number;
  /** Axis labels from top to bottom, in cents. Signed scales end at `-maxCents`. */
  ticks: number[];
}

const NICE_STEPS = [1, 2, 5, 10] as const;
const DEFAULT_MAX_CENTS = 100_00;

/**
 * Builds a readable axis for a bar chart: the top value is rounded up to a "nice" number so
 * the gridlines land on whole currency amounts.
 *
 * A signed scale is symmetric around zero and is used for net (income minus expense) charts.
 */
export function buildChartScale(
  amountsCents: readonly number[],
  signed = false,
): ChartScale {
  const largest = amountsCents.reduce(
    (maximum, amount) => Math.max(maximum, Math.abs(amount)),
    0,
  );
  const steps = signed ? 2 : 4;
  const stepCents = largest ? niceStepCents(largest / steps) : DEFAULT_MAX_CENTS / steps;
  const maxCents = stepCents * steps;
  const ticks = Array.from(
    { length: steps + 1 },
    (_, index) => maxCents - index * stepCents,
  );

  return {
    maxCents,
    ticks: signed
      ? [...ticks, ...ticks.slice(0, -1).reverse().map((tick) => -tick)]
      : ticks,
  };
}

/** Bar length as a percentage of the axis, with a floor so tiny values stay visible. */
export function chartBarPercent(
  amountCents: number,
  scale: ChartScale,
  minimumPercent = 2,
): number {
  if (!amountCents || !scale.maxCents) {
    return 0;
  }

  return Math.min(
    100,
    Math.max((Math.abs(amountCents) / scale.maxCents) * 100, minimumPercent),
  );
}

function niceStepCents(rawStepCents: number): number {
  const rawUnits = Math.max(rawStepCents / 100, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rawUnits));
  const normalized = rawUnits / magnitude;
  const niceStep =
    NICE_STEPS.find((step) => normalized <= step) ?? NICE_STEPS[NICE_STEPS.length - 1];

  return Math.round(niceStep * magnitude * 100);
}
