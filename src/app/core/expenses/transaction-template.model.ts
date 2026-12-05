import { isSupportedCurrency } from '../currency/exchange-rates';
import { normalizeSearch } from './expense-list';
import {
  ExpenseCategory,
  PAYMENT_METHODS,
  PaymentMethod,
  TransactionType,
} from './expense.model';

export const MAX_TRANSACTION_TEMPLATES = 30;

const TEMPLATE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
const MAX_AMOUNT_CENTS = 100_000_000_000;

/** A transaction the user pinned so the new-transaction form can be filled in one tap. */
export interface TransactionTemplate {
  id: string;
  description: string;
  /** `null` when the amount is different every time. */
  amountCents: number | null;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  currency: string;
}

/**
 * Identifies what a template, or a group of past transactions, is about: the same
 * description (ignoring case, accents and spacing) of the same type.
 */
export function transactionTemplateKey(
  description: string,
  transactionType: TransactionType,
): string {
  return `${transactionType}\u001f${normalizeSearch(description).replace(/\s+/gu, ' ')}`;
}

/** Reads a saved template list, dropping invalid and repeated entries. */
export function normalizeTransactionTemplates(value: unknown): TransactionTemplate[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const templates: TransactionTemplate[] = [];
  const keys = new Set<string>();
  const ids = new Set<string>();

  for (const entry of value) {
    const template = normalizeTransactionTemplate(entry);

    if (!template) {
      continue;
    }

    const key = transactionTemplateKey(template.description, template.transactionType);

    if (keys.has(key) || ids.has(template.id)) {
      continue;
    }

    keys.add(key);
    ids.add(template.id);
    templates.push(template);

    if (templates.length === MAX_TRANSACTION_TEMPLATES) {
      break;
    }
  }

  return templates;
}

export function findTransactionTemplate(
  templates: readonly TransactionTemplate[],
  description: string,
  transactionType: TransactionType,
): TransactionTemplate | null {
  const key = transactionTemplateKey(description, transactionType);

  return (
    templates.find(
      (template) =>
        transactionTemplateKey(template.description, template.transactionType) === key,
    ) ?? null
  );
}

/**
 * Saves a template. One that is already saved for the same description and type keeps its
 * place and takes the new values; a new one goes to the end.
 */
export function upsertTransactionTemplate(
  templates: readonly TransactionTemplate[],
  template: TransactionTemplate,
): TransactionTemplate[] {
  const existing = findTransactionTemplate(
    templates,
    template.description,
    template.transactionType,
  );

  return existing
    ? templates.map((item) =>
        item === existing ? { ...template, id: existing.id } : item,
      )
    : [...templates, template];
}

function normalizeTransactionTemplate(value: unknown): TransactionTemplate | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const data = value as Record<string, unknown>;
  const id = data['id'];
  const amountCents = data['amountCents'];
  const description =
    typeof data['description'] === 'string' ? data['description'].trim() : '';
  const category = typeof data['category'] === 'string' ? data['category'].trim() : '';

  if (
    typeof id !== 'string' ||
    !TEMPLATE_ID_PATTERN.test(id) ||
    !description ||
    description.length > 120 ||
    !category ||
    category.length > 50
  ) {
    return null;
  }

  return {
    id,
    description,
    amountCents:
      typeof amountCents === 'number' &&
      Number.isInteger(amountCents) &&
      amountCents > 0 &&
      amountCents <= MAX_AMOUNT_CENTS
        ? amountCents
        : null,
    category,
    transactionType: data['transactionType'] === 'income' ? 'income' : 'expense',
    paymentMethod:
      PAYMENT_METHODS.find((method) => method === data['paymentMethod']) ?? null,
    currency: isSupportedCurrency(data['currency']) ? data['currency'] : 'EUR',
  };
}
