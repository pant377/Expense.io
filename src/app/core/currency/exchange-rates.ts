/** Rates are stored as "units of the currency per one euro". */
export const DEFAULT_EXCHANGE_RATES: Record<string, number> = {
  EUR: 1.0,
  USD: 1.08,
  GBP: 0.85,
  CHF: 0.96,
  JPY: 168.0,
  CAD: 1.48,
  AUD: 1.62,
};

/** Every currency a transaction, a limit or a piggy bank can be kept in. */
export const SUPPORTED_CURRENCIES: readonly string[] = Object.keys(
  DEFAULT_EXCHANGE_RATES,
);

export function isSupportedCurrency(value: unknown): value is string {
  return typeof value === 'string' && SUPPORTED_CURRENCIES.includes(value);
}

const BASE_CURRENCY = 'EUR';
const QUOTE_CURRENCIES = SUPPORTED_CURRENCIES.filter(
  (currency) => currency !== BASE_CURRENCY,
);

/**
 * European Central Bank reference rates from the Frankfurter API. The API answers browser
 * requests directly (CORS), needs no key, and is limited here to the supported currencies.
 */
export const EXCHANGE_RATES_URL = `https://api.frankfurter.dev/v2/providers/ecb/rates?base=${BASE_CURRENCY}&quotes=${QUOTE_CURRENCIES.join(',')}`;

/** Saved rates older than this are refreshed. */
export const EXCHANGE_RATES_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Smallest gap between two refresh attempts for the same account. It caps how often the app
 * can call the API and rewrite the rates document, whatever triggers the refresh.
 */
export const EXCHANGE_RATES_RETRY_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Converts a Frankfurter rates response (`[{ base, quote, rate }, ...]`) into the stored
 * shape. Currencies missing from the response keep their `fallback` rate.
 *
 * Returns `null` when the response holds no usable rate, so a broken response never
 * replaces rates that were saved earlier.
 */
export function parseExchangeRates(
  payload: unknown,
  fallback: Readonly<Record<string, number>> = DEFAULT_EXCHANGE_RATES,
): Record<string, number> | null {
  if (!Array.isArray(payload)) {
    return null;
  }

  const fetched = new Map<string, number>();

  for (const entry of payload) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }

    const { base, quote, rate } = entry as Record<string, unknown>;

    if (
      base === BASE_CURRENCY &&
      typeof quote === 'string' &&
      QUOTE_CURRENCIES.includes(quote) &&
      isUsableRate(rate)
    ) {
      fetched.set(quote, rate);
    }
  }

  if (!fetched.size) {
    return null;
  }

  const rates: Record<string, number> = { [BASE_CURRENCY]: 1 };

  for (const currency of QUOTE_CURRENCIES) {
    const saved = fallback[currency];

    rates[currency] =
      fetched.get(currency) ??
      (isUsableRate(saved) ? saved : DEFAULT_EXCHANGE_RATES[currency]);
  }

  return rates;
}

/**
 * Decides whether the saved rates should be refreshed now.
 *
 * `updatedAtMillis` is when the saved rates were written (`null` when there are none) and
 * `lastAttemptAtMillis` is when this session last tried to refresh them. A recent attempt
 * always wins, which is what stops a refresh from triggering itself in a loop.
 */
export function shouldRefreshExchangeRates(
  updatedAtMillis: number | null,
  lastAttemptAtMillis: number | null,
  now = Date.now(),
): boolean {
  if (
    lastAttemptAtMillis !== null &&
    now - lastAttemptAtMillis < EXCHANGE_RATES_RETRY_INTERVAL_MS
  ) {
    return false;
  }

  return updatedAtMillis === null || now - updatedAtMillis >= EXCHANGE_RATES_MAX_AGE_MS;
}

function isUsableRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
