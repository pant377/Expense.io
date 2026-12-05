import { Timestamp } from 'firebase/firestore';

import {
  BalanceBaseline,
  isCompleteBalanceBaseline,
  normalizeBalanceBaseline,
} from '../balance/balance-baseline.model';
import { isSupportedCurrency } from '../currency/exchange-rates';
import {
  AnalyticsFilters,
  parseAnalyticsFilters,
} from '../expenses/expense-analytics';
import {
  EXPENSE_CATEGORIES,
  Expense,
  ExpenseDraft,
  PAYMENT_METHODS,
  PaymentMethod,
  TransactionType,
} from '../expenses/expense.model';
import {
  RECURRING_FREQUENCIES,
  RecurringExpenseSchedule,
  RecurringFrequency,
} from '../expenses/recurring-expense.model';
import {
  TransactionTemplate,
  normalizeTransactionTemplates,
} from '../expenses/transaction-template.model';
import {
  SpendingLimits,
  normalizeSpendingLimits,
} from '../limits/spending-limit.model';
import { newLocalId } from '../local/local-user';
import {
  MAX_PIGGY_BANK_CENTS,
  MAX_PIGGY_BANK_NAME_LENGTH,
  PiggyBank,
  PiggyBankMovement,
  normalizePiggyBankMovements,
} from '../piggy-banks/piggy-bank.model';

/**
 * One JSON shape holds everything a user owns. It is the file a backup is exported to and
 * imported from, and it is also what the app keeps in local storage when it is used without
 * an account. Dates are ISO strings and money is integer cents. Receipt photos are not part
 * of it.
 */
export const BACKUP_APP = 'expense-io';
export const BACKUP_VERSION = 1;

export interface BackupExpense {
  id: string;
  description: string;
  amountCents: number;
  category: string;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  currency: string;
  occurredAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface BackupRecurringExpense {
  id: string;
  description: string;
  amountCents: number;
  category: string;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  currency: string;
  frequency: RecurringFrequency;
  startDate: string;
  nextOccurrenceAt: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BackupPiggyBank {
  id: string;
  name: string;
  targetCents: number | null;
  savedCents: number;
  currency: string;
  movements: PiggyBankMovement[];
  createdAt: string;
  updatedAt: string;
}

export interface BackupSettings {
  spendingLimits: SpendingLimits | null;
  balanceBaseline: BalanceBaseline | null;
  customCategories: string[];
  analyticsPreferences: AnalyticsFilters | null;
}

export interface BackupData {
  expenses: BackupExpense[];
  recurringExpenses: BackupRecurringExpense[];
  piggyBanks: BackupPiggyBank[];
  templates: TransactionTemplate[];
  settings: BackupSettings;
}

export interface BackupFile extends BackupData {
  app: typeof BACKUP_APP;
  version: number;
  exportedAt: string;
}

export interface BackupCounts {
  expenses: number;
  recurringExpenses: number;
  piggyBanks: number;
  templates: number;
  customCategories: number;
}

/**
 * `merge` adds what is missing and keeps everything that is already there; `replace` makes
 * the data identical to the backup.
 */
export type BackupImportMode = 'merge' | 'replace';

export type BackupFileError = 'invalid-json' | 'not-a-backup' | 'unsupported-version';

export type BackupFileResult =
  | {
      ok: true;
      data: BackupData;
      exportedAt: string | null;
      /** Records that were left out because they could not be read. */
      skipped: number;
    }
  | { ok: false; error: BackupFileError };

const MAX_AMOUNT_CENTS = 100_000_000_000;
const MAX_CUSTOM_CATEGORIES = 100;
const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;

export function emptyBackupData(): BackupData {
  return {
    expenses: [],
    recurringExpenses: [],
    piggyBanks: [],
    templates: [],
    settings: {
      spendingLimits: null,
      balanceBaseline: null,
      customCategories: [],
      analyticsPreferences: null,
    },
  };
}

/** Whether there is anything worth keeping. Saved chart filters alone do not count. */
export function isBackupDataEmpty(data: BackupData): boolean {
  return (
    !data.expenses.length &&
    !data.recurringExpenses.length &&
    !data.piggyBanks.length &&
    !data.templates.length &&
    !data.settings.customCategories.length &&
    data.settings.spendingLimits === null &&
    data.settings.balanceBaseline === null
  );
}

export function countBackupRecords(data: BackupData): BackupCounts {
  return {
    expenses: data.expenses.length,
    recurringExpenses: data.recurringExpenses.length,
    piggyBanks: data.piggyBanks.length,
    templates: data.templates.length,
    customCategories: data.settings.customCategories.length,
  };
}

export function serializeBackup(data: BackupData, exportedAt = new Date()): string {
  const file: BackupFile = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: exportedAt.toISOString(),
    ...data,
  };

  return JSON.stringify(file, null, 2);
}

/** Reads the text of an exported backup file. */
export function parseBackupFile(text: string): BackupFileResult {
  let value: unknown;

  try {
    value = JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch {
    return { ok: false, error: 'invalid-json' };
  }

  if (!isRecord(value) || value['app'] !== BACKUP_APP) {
    return { ok: false, error: 'not-a-backup' };
  }

  const version = value['version'];

  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 1 ||
    version > BACKUP_VERSION
  ) {
    return { ok: false, error: 'unsupported-version' };
  }

  return {
    ok: true,
    ...parseBackupData(value),
    exportedAt: parseDate(value['exportedAt'])?.toISOString() ?? null,
  };
}

/**
 * Keeps every record that can be stored and counts the ones that cannot. The limits are the
 * ones the Firestore security rules enforce, so anything that passes here can be written to
 * an account as well as to local storage.
 */
export function parseBackupData(value: unknown): { data: BackupData; skipped: number } {
  const source = isRecord(value) ? value : {};
  const expenses = parseRecords<BackupExpense>(source['expenses'], parseExpense);
  const recurringExpenses = parseRecords<BackupRecurringExpense>(
    source['recurringExpenses'],
    parseRecurringExpense,
  );
  const piggyBanks = parseRecords<BackupPiggyBank>(
    source['piggyBanks'],
    parsePiggyBank,
  );
  const savedTemplates = Array.isArray(source['templates']) ? source['templates'] : [];
  const templates = normalizeTransactionTemplates(savedTemplates);

  return {
    data: {
      expenses: expenses.records,
      recurringExpenses: recurringExpenses.records,
      piggyBanks: piggyBanks.records,
      templates,
      settings: parseSettings(source['settings']),
    },
    skipped:
      expenses.skipped +
      recurringExpenses.skipped +
      piggyBanks.skipped +
      (savedTemplates.length - templates.length),
  };
}

/** Combines what is stored now with an imported backup. */
export function mergeBackupData(
  current: BackupData,
  incoming: BackupData,
  mode: BackupImportMode,
): BackupData {
  if (mode === 'replace') {
    return incoming;
  }

  return {
    expenses: appendMissing(current.expenses, incoming.expenses),
    recurringExpenses: appendMissing(
      current.recurringExpenses,
      incoming.recurringExpenses,
    ),
    piggyBanks: appendMissing(current.piggyBanks, incoming.piggyBanks),
    templates: normalizeTransactionTemplates([
      ...current.templates,
      ...incoming.templates,
    ]),
    settings: {
      spendingLimits:
        current.settings.spendingLimits ?? incoming.settings.spendingLimits,
      balanceBaseline:
        current.settings.balanceBaseline ?? incoming.settings.balanceBaseline,
      customCategories: parseCustomCategories([
        ...current.settings.customCategories,
        ...incoming.settings.customCategories,
      ]),
      analyticsPreferences:
        current.settings.analyticsPreferences ??
        incoming.settings.analyticsPreferences,
    },
  };
}

export function expenseToBackup(expense: Expense): BackupExpense {
  const occurredAt = expense.occurredAt.toDate().toISOString();

  return {
    id: expense.id,
    description: expense.description,
    amountCents: expense.amountCents,
    category: expense.category,
    transactionType: expense.transactionType,
    paymentMethod: expense.paymentMethod,
    currency: expense.currency,
    occurredAt,
    createdAt: timestampToIso(expense.createdAt, occurredAt),
    updatedAt: timestampToIso(expense.updatedAt, occurredAt),
  };
}

/** A transaction that is about to be stored, as the forms and the schedules produce it. */
export type BackupExpenseDraft = Omit<ExpenseDraft, 'paymentMethod'> & {
  paymentMethod: PaymentMethod | null;
};

export function newBackupExpense(
  id: string,
  draft: BackupExpenseDraft,
  now = new Date(),
): BackupExpense {
  const createdAt = now.toISOString();

  return {
    id,
    description: draft.description,
    amountCents: draft.amountCents,
    category: draft.category,
    transactionType: draft.transactionType,
    paymentMethod: draft.paymentMethod,
    currency: draft.currency,
    occurredAt: draft.occurredAt.toDate().toISOString(),
    createdAt,
    updatedAt: createdAt,
  };
}

export function backupToExpense(record: BackupExpense): Expense {
  return {
    id: record.id,
    description: record.description,
    amountCents: record.amountCents,
    category: record.category,
    transactionType: record.transactionType,
    paymentMethod: record.paymentMethod,
    currency: record.currency,
    photoStoragePath: null,
    photoFileName: null,
    photoContentType: null,
    occurredAt: isoToTimestamp(record.occurredAt),
    createdAt: isoToTimestamp(record.createdAt),
    updatedAt: isoToTimestamp(record.updatedAt),
  };
}

export function recurringExpenseToBackup(
  schedule: RecurringExpenseSchedule,
): BackupRecurringExpense {
  const startDate = schedule.startDate.toDate().toISOString();

  return {
    id: schedule.id,
    description: schedule.description,
    amountCents: schedule.amountCents,
    category: schedule.category,
    transactionType: schedule.transactionType,
    paymentMethod: schedule.paymentMethod,
    currency: schedule.currency,
    frequency: schedule.frequency,
    startDate,
    nextOccurrenceAt: schedule.nextOccurrenceAt.toDate().toISOString(),
    active: schedule.active,
    createdAt: timestampToIso(schedule.createdAt, startDate),
    updatedAt: timestampToIso(schedule.updatedAt, startDate),
  };
}

export function backupToRecurringExpense(
  record: BackupRecurringExpense,
): RecurringExpenseSchedule {
  return {
    id: record.id,
    description: record.description,
    amountCents: record.amountCents,
    category: record.category,
    transactionType: record.transactionType,
    paymentMethod: record.paymentMethod,
    currency: record.currency,
    frequency: record.frequency,
    startDate: isoToTimestamp(record.startDate),
    nextOccurrenceAt: isoToTimestamp(record.nextOccurrenceAt),
    active: record.active,
    createdAt: isoToTimestamp(record.createdAt),
    updatedAt: isoToTimestamp(record.updatedAt),
  };
}

export function piggyBankToBackup(bank: PiggyBank): BackupPiggyBank {
  const now = new Date().toISOString();

  return {
    id: bank.id,
    name: bank.name,
    targetCents: bank.targetCents,
    savedCents: bank.savedCents,
    currency: bank.currency,
    movements: bank.movements.map((movement) => ({ ...movement })),
    createdAt: timestampToIso(bank.createdAt, now),
    updatedAt: timestampToIso(bank.updatedAt, now),
  };
}

export function backupToPiggyBank(record: BackupPiggyBank): PiggyBank {
  return {
    id: record.id,
    name: record.name,
    targetCents: record.targetCents,
    savedCents: record.savedCents,
    currency: record.currency,
    movements: record.movements.map((movement) => ({ ...movement })),
    createdAt: isoToTimestamp(record.createdAt),
    updatedAt: isoToTimestamp(record.updatedAt),
  };
}

export function isoToTimestamp(value: string): Timestamp {
  return Timestamp.fromDate(parseDate(value) ?? new Date());
}

function timestampToIso(
  timestamp: Timestamp | null | undefined,
  fallback: string,
): string {
  return typeof timestamp?.toDate === 'function'
    ? timestamp.toDate().toISOString()
    : fallback;
}

function parseRecords<T extends { id: string }>(
  value: unknown,
  parse: (entry: Record<string, unknown>) => Omit<T, 'id'> | null,
): { records: T[]; skipped: number } {
  const entries = Array.isArray(value) ? value : [];
  const usedIds = new Set<string>();
  const records: T[] = [];

  for (const entry of entries) {
    const record = isRecord(entry) ? parse(entry) : null;
    // A record without a usable id still belongs to the user, so it gets a new one. Two
    // records with the same id cannot both be stored; the first one wins.
    const id = record ? claimId((entry as Record<string, unknown>)['id'], usedIds) : null;

    if (record && id) {
      records.push({ ...record, id } as T);
    }
  }

  return { records, skipped: entries.length - records.length };
}

function claimId(value: unknown, usedIds: Set<string>): string | null {
  const id =
    typeof value === 'string' &&
    RECORD_ID_PATTERN.test(value) &&
    !value.startsWith('__')
      ? value
      : newLocalId();

  if (usedIds.has(id)) {
    return null;
  }

  usedIds.add(id);
  return id;
}

function parseExpense(entry: Record<string, unknown>): Omit<BackupExpense, 'id'> | null {
  const transaction = parseTransactionFields(entry);
  const occurredAt = parseDate(entry['occurredAt'])?.toISOString();

  if (!transaction || !occurredAt) {
    return null;
  }

  return {
    ...transaction,
    occurredAt,
    createdAt: parseDate(entry['createdAt'])?.toISOString() ?? occurredAt,
    updatedAt: parseDate(entry['updatedAt'])?.toISOString() ?? occurredAt,
  };
}

function parseRecurringExpense(
  entry: Record<string, unknown>,
): Omit<BackupRecurringExpense, 'id'> | null {
  const transaction = parseTransactionFields(entry);
  const frequency = RECURRING_FREQUENCIES.find((item) => item === entry['frequency']);
  const startDate = parseDate(entry['startDate'])?.toISOString();
  const nextOccurrenceAt = parseDate(entry['nextOccurrenceAt'])?.toISOString();

  if (!transaction || !frequency || !startDate || !nextOccurrenceAt) {
    return null;
  }

  return {
    ...transaction,
    frequency,
    startDate,
    nextOccurrenceAt,
    active: entry['active'] !== false,
    createdAt: parseDate(entry['createdAt'])?.toISOString() ?? startDate,
    updatedAt: parseDate(entry['updatedAt'])?.toISOString() ?? startDate,
  };
}

function parsePiggyBank(
  entry: Record<string, unknown>,
): Omit<BackupPiggyBank, 'id'> | null {
  const name =
    typeof entry['name'] === 'string'
      ? entry['name'].trim().slice(0, MAX_PIGGY_BANK_NAME_LENGTH)
      : '';
  const savedCents = entry['savedCents'];
  const targetCents = entry['targetCents'];
  const currency = entry['currency'] ?? 'EUR';

  if (
    !name ||
    !isWholeCents(savedCents) ||
    savedCents < 0 ||
    savedCents > MAX_PIGGY_BANK_CENTS ||
    !isSupportedCurrency(currency)
  ) {
    return null;
  }

  const now = new Date().toISOString();

  return {
    name,
    targetCents: isPositiveCents(targetCents) ? targetCents : null,
    savedCents,
    currency,
    movements: normalizePiggyBankMovements(entry['movements']),
    createdAt: parseDate(entry['createdAt'])?.toISOString() ?? now,
    updatedAt: parseDate(entry['updatedAt'])?.toISOString() ?? now,
  };
}

/** The fields a transaction and a recurring transaction have in common. */
function parseTransactionFields(entry: Record<string, unknown>): Pick<
  BackupExpense,
  | 'description'
  | 'amountCents'
  | 'category'
  | 'transactionType'
  | 'paymentMethod'
  | 'currency'
> | null {
  const description =
    typeof entry['description'] === 'string'
      ? entry['description'].trim().slice(0, 120)
      : '';
  const amountCents = entry['amountCents'];
  const category =
    typeof entry['category'] === 'string' ? entry['category'].trim() : '';
  const currency = entry['currency'] ?? 'EUR';

  if (!description || !isPositiveCents(amountCents) || !isSupportedCurrency(currency)) {
    return null;
  }

  return {
    description,
    amountCents,
    category: category && category.length <= 50 ? category : 'Other',
    transactionType: entry['transactionType'] === 'income' ? 'income' : 'expense',
    paymentMethod:
      PAYMENT_METHODS.find((method) => method === entry['paymentMethod']) ?? null,
    currency,
  };
}

function parseSettings(value: unknown): BackupSettings {
  const settings = isRecord(value) ? value : {};
  const spendingLimits = settings['spendingLimits'];
  const balanceBaseline = isRecord(settings['balanceBaseline'])
    ? normalizeBalanceBaseline(settings['balanceBaseline'])
    : null;

  return {
    spendingLimits: isRecord(spendingLimits)
      ? normalizeSpendingLimits(spendingLimits)
      : null,
    balanceBaseline:
      balanceBaseline &&
      isCompleteBalanceBaseline(balanceBaseline) &&
      isSupportedCurrency(balanceBaseline.currency)
        ? balanceBaseline
        : null,
    customCategories: parseCustomCategories(settings['customCategories']),
    analyticsPreferences: parseAnalyticsFilters(settings['analyticsPreferences']),
  };
}

/** Category names the user added, without repeats and without the built-in ones. */
function parseCustomCategories(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const taken = new Set(EXPENSE_CATEGORIES.map((category) => category.toLowerCase()));
  const categories: string[] = [];

  for (const entry of value) {
    const name = typeof entry === 'string' ? entry.trim() : '';
    const key = name.toLowerCase();

    if (name && name.length <= 50 && !taken.has(key)) {
      taken.add(key);
      categories.push(name);
    }

    if (categories.length === MAX_CUSTOM_CATEGORIES) {
      break;
    }
  }

  return categories;
}

function appendMissing<T extends { id: string }>(
  current: readonly T[],
  incoming: readonly T[],
): T[] {
  const ids = new Set(current.map((record) => record.id));

  return [...current, ...incoming.filter((record) => !ids.has(record.id))];
}

/** Accepts the dates a backup can hold; anything outside a sane range is rejected. */
function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) {
    return null;
  }

  const date = new Date(value);
  const year = date.getFullYear();

  return Number.isNaN(date.getTime()) || year < 1900 || year > 2200 ? null : date;
}

function isWholeCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isPositiveCents(value: unknown): value is number {
  return isWholeCents(value) && value > 0 && value <= MAX_AMOUNT_CENTS;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
