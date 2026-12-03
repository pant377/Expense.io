import { buildChartScale, chartBarPercent } from './chart-scale';

describe('buildChartScale', () => {
  it('rounds the axis up to whole, evenly spaced currency amounts', () => {
    expect(buildChartScale([0, 12_50, 620_00])).toEqual({
      maxCents: 800_00,
      ticks: [800_00, 600_00, 400_00, 200_00, 0],
    });
    expect(buildChartScale([51_80])).toEqual({
      maxCents: 80_00,
      ticks: [80_00, 60_00, 40_00, 20_00, 0],
    });
  });

  it('never drops below one currency unit per gridline', () => {
    expect(buildChartScale([35]).ticks).toEqual([4_00, 3_00, 2_00, 1_00, 0]);
  });

  it('keeps the largest bar inside the axis', () => {
    for (const amount of [1, 99, 100_00, 100_01, 249_99, 1_234_567_89]) {
      const scale = buildChartScale([amount]);

      expect(scale.maxCents).toBeGreaterThanOrEqual(amount);
      expect(scale.maxCents).toBeLessThanOrEqual(Math.max(amount * 4, 4_00));
    }
  });

  it('uses a default axis when there is nothing to plot', () => {
    expect(buildChartScale([]).ticks).toEqual([100_00, 75_00, 50_00, 25_00, 0]);
    expect(buildChartScale([0, 0]).maxCents).toBe(100_00);
  });

  it('builds a symmetric axis for signed net amounts', () => {
    expect(buildChartScale([150_00, -420_00], true)).toEqual({
      maxCents: 1000_00,
      ticks: [1000_00, 500_00, 0, -500_00, -1000_00],
    });
  });
});

describe('chartBarPercent', () => {
  const scale = buildChartScale([800_00]);

  it('scales bars against the axis maximum', () => {
    expect(chartBarPercent(400_00, scale)).toBe(50);
    expect(chartBarPercent(-200_00, scale)).toBe(25);
  });

  it('keeps tiny non-zero values visible and hides empty ones', () => {
    expect(chartBarPercent(1, scale)).toBe(2);
    expect(chartBarPercent(0, scale)).toBe(0);
  });
});
