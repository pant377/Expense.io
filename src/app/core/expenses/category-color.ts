import { ExpenseCategory } from './expense.model';

const BUILT_IN_CATEGORY_COLORS = new Map<string, string>([
  ['Food', '#e59a2f'],
  ['Transport', '#7c6ad6'],
  ['Vehicle', '#e0763c'],
  ['Home', '#3d8fd1'],
  ['Health', '#e0607a'],
  ['Leisure', '#2fa38a'],
  ['Subscriptions', '#b062c4'],
  ['FinancialExpenses', '#b8695a'],
  ['Investments', '#1f9d8f'],
  ['Savings', '#7d9a34'],
  ['Gift', '#dd5a9a'],
  ['Other', '#6b7f8f'],
]);

const CUSTOM_CATEGORY_COLORS = [
  '#5b8def',
  '#c2649a',
  '#3fa7a0',
  '#9a7bd1',
  '#d98a4a',
  '#6aa84f',
  '#c95d63',
  '#4f9dc4',
] as const;

/**
 * Returns the display color of a category. Built-in categories keep a fixed color and
 * custom categories receive a stable color derived from their name.
 */
export function categoryColor(category: ExpenseCategory): string {
  return (
    BUILT_IN_CATEGORY_COLORS.get(category) ??
    CUSTOM_CATEGORY_COLORS[hashText(category) % CUSTOM_CATEGORY_COLORS.length]
  );
}

function hashText(value: string): number {
  let hash = 0;

  for (const character of value.trim().toLocaleLowerCase()) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  }

  return hash;
}
