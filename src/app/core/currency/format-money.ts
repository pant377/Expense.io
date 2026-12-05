import { formatCurrency, getCurrencySymbol } from '@angular/common';

/**
 * Formats integer cents the same way the `currency` pipe does in templates, for the places
 * where a formatted amount is needed inside a translated sentence or an attribute.
 */
export function formatMoney(
  amountCents: number,
  currency: string,
  locale: string,
  digits = '1.2-2',
): string {
  const code = currency || 'EUR';

  return formatCurrency(
    amountCents / 100,
    locale,
    getCurrencySymbol(code, 'wide', locale),
    code,
    digits,
  );
}

/** The short symbol shown next to an amount field of the given currency. */
export function currencySymbol(code: string): string {
  switch (code) {
    case 'EUR':
      return '€';
    case 'USD':
      return '$';
    case 'GBP':
      return '£';
    case 'JPY':
      return '¥';
    case 'CAD':
      return 'C$';
    case 'AUD':
      return 'A$';
    default:
      return code || '€';
  }
}
