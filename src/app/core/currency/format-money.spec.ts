import { formatMoney } from './format-money';

describe('formatMoney', () => {
  it('formats integer cents with the currency symbol', () => {
    expect(formatMoney(123456, 'EUR', 'en-GB')).toBe('€1,234.56');
    expect(formatMoney(5, 'EUR', 'en-GB')).toBe('€0.05');
  });

  it('keeps the sign of negative amounts', () => {
    expect(formatMoney(-2890, 'EUR', 'en-GB')).toBe('-€28.90');
  });

  it('supports whole-unit formatting for axis labels', () => {
    expect(formatMoney(80000, 'EUR', 'en-GB', '1.0-0')).toBe('€800');
  });

  it('falls back to euros when the currency is missing', () => {
    expect(formatMoney(100, '', 'en-GB')).toBe('€1.00');
  });
});
