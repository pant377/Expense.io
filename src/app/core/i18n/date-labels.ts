const GREEK_MONTHS = [
  'Ιανουάριος',
  'Φεβρουάριος',
  'Μάρτιος',
  'Απρίλιος',
  'Μάιος',
  'Ιούνιος',
  'Ιούλιος',
  'Αύγουστος',
  'Σεπτέμβριος',
  'Οκτώβριος',
  'Νοέμβριος',
  'Δεκέμβριος',
];

const GREEK_DATE_MONTHS = [
  'Ιανουαρίου',
  'Φεβρουαρίου',
  'Μαρτίου',
  'Απριλίου',
  'Μαΐου',
  'Ιουνίου',
  'Ιουλίου',
  'Αυγούστου',
  'Σεπτεμβρίου',
  'Οκτωβρίου',
  'Νοεμβρίου',
  'Δεκεμβρίου',
];

const GREEK_SHORT_MONTHS = [
  'Ιαν',
  'Φεβ',
  'Μαρ',
  'Απρ',
  'Μάι',
  'Ιουν',
  'Ιουλ',
  'Αυγ',
  'Σεπ',
  'Οκτ',
  'Νοε',
  'Δεκ',
];

/** Formats a `yyyy-mm-dd` key as a short numeric date, or returns it unchanged if invalid. */
export function formatDateKey(dateKey: string, locale: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);

  if (!year || !month || !day) {
    return dateKey;
  }

  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(year, month - 1, day, 12));
}

/**
 * Names a month (0 = January). `narrow` is the single-letter form for places that are too
 * tight for a short name, such as the axis of a yearly chart on a phone.
 */
export function formatMonthName(
  locale: string,
  month: number,
  style: 'long' | 'short' | 'narrow' = 'long',
  context: 'standalone' | 'date' = 'standalone',
): string {
  if (locale.startsWith('el')) {
    if (style === 'short') {
      return GREEK_SHORT_MONTHS[month];
    }

    if (style === 'narrow') {
      return GREEK_SHORT_MONTHS[month].charAt(0);
    }

    return context === 'date' ? GREEK_DATE_MONTHS[month] : GREEK_MONTHS[month];
  }

  return new Intl.DateTimeFormat(locale, { month: style }).format(
    new Date(2026, month, 1),
  );
}
