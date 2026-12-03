import {
  DEFAULT_EXCHANGE_RATES,
  EXCHANGE_RATES_MAX_AGE_MS,
  EXCHANGE_RATES_RETRY_INTERVAL_MS,
  EXCHANGE_RATES_URL,
  parseExchangeRates,
  shouldRefreshExchangeRates,
} from './exchange-rates';

function quote(currency: string, rate: unknown, base = 'EUR') {
  return { date: '2026-12-03', base, quote: currency, rate };
}

describe('EXCHANGE_RATES_URL', () => {
  it('asks for euro-based rates of every supported currency', () => {
    const url = new URL(EXCHANGE_RATES_URL);

    expect(url.protocol).toBe('https:');
    expect(url.searchParams.get('base')).toBe('EUR');
    expect(url.searchParams.get('quotes')?.split(',').sort()).toEqual(
      Object.keys(DEFAULT_EXCHANGE_RATES)
        .filter((currency) => currency !== 'EUR')
        .sort(),
    );
  });
});

describe('parseExchangeRates', () => {
  const response = [
    quote('AUD', 1.6363),
    quote('CAD', 1.5439),
    quote('CHF', 0.9187),
    quote('GBP', 0.834),
    quote('JPY', 173.61),
    quote('USD', 1.0827),
  ];

  it('converts the API response into rates per euro', () => {
    expect(parseExchangeRates(response)).toEqual({
      EUR: 1,
      USD: 1.0827,
      GBP: 0.834,
      CHF: 0.9187,
      JPY: 173.61,
      CAD: 1.5439,
      AUD: 1.6363,
    });
  });

  it('ignores other bases, unsupported currencies and unusable rates', () => {
    const rates = parseExchangeRates([
      quote('USD', 1.0827),
      quote('GBP', 0.5, 'USD'),
      quote('BTC', 0.00001),
      quote('CHF', 0),
      quote('JPY', -3),
      quote('CAD', '1.54'),
      quote('AUD', Number.NaN),
      null,
      'USD',
    ]);

    expect(rates?.['USD']).toBe(1.0827);
    expect(rates?.['GBP']).toBe(DEFAULT_EXCHANGE_RATES['GBP']);
    expect(rates?.['CHF']).toBe(DEFAULT_EXCHANGE_RATES['CHF']);
    expect(rates?.['JPY']).toBe(DEFAULT_EXCHANGE_RATES['JPY']);
    expect(rates?.['CAD']).toBe(DEFAULT_EXCHANGE_RATES['CAD']);
    expect(rates?.['AUD']).toBe(DEFAULT_EXCHANGE_RATES['AUD']);
    expect(Object.keys(rates ?? {})).not.toContain('BTC');
  });

  it('keeps the previously saved rate of a currency the API left out', () => {
    const rates = parseExchangeRates([quote('USD', 1.1)], {
      EUR: 1,
      USD: 1.05,
      GBP: 0.8123,
      CHF: Number.POSITIVE_INFINITY,
    });

    expect(rates?.['USD']).toBe(1.1);
    expect(rates?.['GBP']).toBe(0.8123);
    expect(rates?.['CHF']).toBe(DEFAULT_EXCHANGE_RATES['CHF']);
    expect(rates?.['EUR']).toBe(1);
  });

  it('returns null instead of inventing rates from a broken response', () => {
    expect(parseExchangeRates(null)).toBeNull();
    expect(parseExchangeRates({ rates: { USD: 1.08 } })).toBeNull();
    expect(parseExchangeRates([])).toBeNull();
    expect(parseExchangeRates([quote('USD', 0), quote('XXX', 2)])).toBeNull();
    expect(parseExchangeRates({ status: 422, message: 'invalid currency' })).toBeNull();
  });
});

describe('shouldRefreshExchangeRates', () => {
  const now = Date.UTC(2026, 11, 3, 12);

  it('refreshes when no rates are saved or the saved ones are a day old', () => {
    expect(shouldRefreshExchangeRates(null, null, now)).toBeTrue();
    expect(
      shouldRefreshExchangeRates(now - EXCHANGE_RATES_MAX_AGE_MS, null, now),
    ).toBeTrue();
  });

  it('keeps rates that were saved within the last day', () => {
    expect(
      shouldRefreshExchangeRates(now - EXCHANGE_RATES_MAX_AGE_MS + 1, null, now),
    ).toBeFalse();
    expect(shouldRefreshExchangeRates(now, null, now)).toBeFalse();
  });

  it('treats a save time ahead of the device clock as fresh', () => {
    expect(shouldRefreshExchangeRates(now + 60_000, null, now)).toBeFalse();
  });

  it('never retries right after an attempt, even when the rates still look stale', () => {
    expect(shouldRefreshExchangeRates(null, now - 1, now)).toBeFalse();
    expect(
      shouldRefreshExchangeRates(
        now - 3 * EXCHANGE_RATES_MAX_AGE_MS,
        now - EXCHANGE_RATES_RETRY_INTERVAL_MS + 1,
        now,
      ),
    ).toBeFalse();
  });

  it('allows another attempt once the retry interval has passed', () => {
    expect(
      shouldRefreshExchangeRates(null, now - EXCHANGE_RATES_RETRY_INTERVAL_MS, now),
    ).toBeTrue();
  });
});
