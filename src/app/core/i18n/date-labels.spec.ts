import { formatDateKey, formatMonthName } from './date-labels';

const MONTHS = Array.from({ length: 12 }, (_, month) => month);

describe('formatMonthName', () => {
  it('names months in English', () => {
    expect(formatMonthName('en-GB', 0)).toBe('January');
    expect(formatMonthName('en-GB', 4, 'short')).toBe('May');
    expect(formatMonthName('en-GB', 11, 'short')).toBe('Dec');
  });

  it('names months in Greek, with the genitive inside a date', () => {
    expect(formatMonthName('el-GR', 4)).toBe('Μάιος');
    expect(formatMonthName('el-GR', 4, 'long', 'date')).toBe('Μαΐου');
    expect(formatMonthName('el-GR', 5, 'short')).toBe('Ιουν');
  });

  it('shortens every month to one letter for narrow charts', () => {
    expect(MONTHS.map((month) => formatMonthName('en-GB', month, 'narrow')).join('')).toBe(
      'JFMAMJJASOND',
    );
    expect(MONTHS.map((month) => formatMonthName('el-GR', month, 'narrow')).join('')).toBe(
      'ΙΦΜΑΜΙΙΑΣΟΝΔ',
    );
  });
});

describe('formatDateKey', () => {
  it('formats a date key as a numeric date', () => {
    expect(formatDateKey('2026-12-03', 'en-GB')).toBe('03/12/2026');
  });

  it('returns a key it cannot read unchanged', () => {
    expect(formatDateKey('', 'en-GB')).toBe('');
    expect(formatDateKey('2026-12', 'en-GB')).toBe('2026-12');
    expect(formatDateKey('not-a-date', 'en-GB')).toBe('not-a-date');
  });
});
