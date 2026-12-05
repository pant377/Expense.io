import { normalizeSearch } from './expense-list';
import {
  Expense,
  ExpenseCategory,
  PaymentMethod,
  TransactionType,
} from './expense.model';
import {
  TransactionTemplate,
  transactionTemplateKey,
} from './transaction-template.model';

/** Something the new-transaction form can be filled in from. */
export interface ExpenseSuggestion {
  /** Identifies the description and type it stands for. */
  key: string;
  description: string;
  /** `null` when the amount is not the same every time, so the form leaves it empty. */
  amountCents: number | null;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  currency: string;
  /** How many past transactions it was learned from; 0 for a pinned template. */
  count: number;
  /** Set when the user pinned it as a template. */
  templateId: string | null;
}

/** Ids of transactions the app created itself, which say nothing about what the user types. */
const GENERATED_ID_PREFIXES = ['recurring_', 'piggy_'];
/** How long it takes for a past transaction to count half as much. */
const HALF_LIFE_DAYS = 60;
/** An amount is suggested only when the latest transactions all used it. */
const STABLE_AMOUNT_SAMPLE = 3;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Learns what the user enters again and again: past transactions grouped by description and
 * type, most used and most recent first. Each group suggests the category, payment method
 * and currency of its latest transaction.
 */
export function buildExpenseSuggestions(
  expenses: readonly Expense[],
  now = new Date(),
): ExpenseSuggestion[] {
  const groups = new Map<string, { expenses: Expense[]; score: number }>();

  for (const expense of expenses) {
    if (
      GENERATED_ID_PREFIXES.some((prefix) => expense.id.startsWith(prefix)) ||
      !expense.description.trim()
    ) {
      continue;
    }

    const key = transactionTemplateKey(expense.description, expense.transactionType);
    const group = groups.get(key) ?? { expenses: [], score: 0 };
    const ageDays = Math.max(
      0,
      (now.getTime() - expense.occurredAt.toMillis()) / MILLISECONDS_PER_DAY,
    );

    group.expenses.push(expense);
    group.score += 0.5 ** (ageDays / HALF_LIFE_DAYS);
    groups.set(key, group);
  }

  return [...groups.entries()]
    .map(([key, group]) => {
      const latestFirst = [...group.expenses].sort(compareLatestFirst);
      const latest = latestFirst[0];

      return {
        suggestion: {
          key,
          description: latest.description.trim(),
          amountCents: stableAmountCents(latestFirst),
          category: latest.category,
          transactionType: latest.transactionType,
          paymentMethod: latest.paymentMethod,
          currency: latest.currency || 'EUR',
          count: latestFirst.length,
          templateId: null,
        } satisfies ExpenseSuggestion,
        score: group.score,
        latestMillis: latest.occurredAt.toMillis(),
      };
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        right.latestMillis - left.latestMillis ||
        left.suggestion.key.localeCompare(right.suggestion.key),
    )
    .map(({ suggestion }) => suggestion);
}

export function templateSuggestions(
  templates: readonly TransactionTemplate[],
): ExpenseSuggestion[] {
  return templates.map((template) => ({
    key: transactionTemplateKey(template.description, template.transactionType),
    description: template.description,
    amountCents: template.amountCents,
    category: template.category,
    transactionType: template.transactionType,
    paymentMethod: template.paymentMethod,
    currency: template.currency,
    count: 0,
    templateId: template.id,
  }));
}

/**
 * The one-tap choices for a new transaction of the given type: the pinned templates first, in
 * the order they were saved, then what the history shows at least twice.
 */
export function quickFillSuggestions(
  templates: readonly TransactionTemplate[],
  history: readonly ExpenseSuggestion[],
  transactionType: TransactionType,
  limit = 8,
): ExpenseSuggestion[] {
  const pinned = templateSuggestions(templates).filter(
    (suggestion) => suggestion.transactionType === transactionType,
  );
  const pinnedKeys = new Set(pinned.map((suggestion) => suggestion.key));
  const frequent = history.filter(
    (suggestion) =>
      suggestion.transactionType === transactionType &&
      suggestion.count >= 2 &&
      !pinnedKeys.has(suggestion.key),
  );

  return [...pinned, ...frequent].slice(0, Math.max(0, limit));
}

/**
 * Completions for what is being typed as a description. Descriptions that start with the
 * text come first, then those with a word that starts with it, then any that contain it.
 */
export function matchSuggestions(
  templates: readonly TransactionTemplate[],
  history: readonly ExpenseSuggestion[],
  query: string,
  transactionType: TransactionType,
  limit = 5,
): ExpenseSuggestion[] {
  const text = normalizeSearch(query);

  if (!text) {
    return [];
  }

  const pinned = templateSuggestions(templates);
  const pinnedKeys = new Set(pinned.map((suggestion) => suggestion.key));
  const candidates = [
    ...pinned,
    ...history.filter((suggestion) => !pinnedKeys.has(suggestion.key)),
  ].filter((suggestion) => suggestion.transactionType === transactionType);
  const ranked: { suggestion: ExpenseSuggestion; rank: number }[] = [];

  for (const suggestion of candidates) {
    const description = normalizeSearch(suggestion.description);
    const rank = description.startsWith(text)
      ? 0
      : description.split(/\s+/u).some((word) => word.startsWith(text))
        ? 1
        : description.includes(text)
          ? 2
          : -1;

    if (rank >= 0) {
      ranked.push({ suggestion, rank });
    }
  }

  return ranked
    .sort((left, right) => left.rank - right.rank)
    .slice(0, Math.max(0, limit))
    .map(({ suggestion }) => suggestion);
}

/** The amount of the latest transactions when they all agree, otherwise `null`. */
function stableAmountCents(latestFirst: readonly Expense[]): number | null {
  const sample = latestFirst.slice(0, STABLE_AMOUNT_SAMPLE);

  return sample.length >= 2 &&
    sample.every((expense) => expense.amountCents === sample[0].amountCents)
    ? sample[0].amountCents
    : null;
}

function compareLatestFirst(left: Expense, right: Expense): number {
  return (
    right.occurredAt.toMillis() - left.occurredAt.toMillis() ||
    (right.createdAt?.toMillis?.() ?? 0) - (left.createdAt?.toMillis?.() ?? 0) ||
    right.id.localeCompare(left.id)
  );
}
