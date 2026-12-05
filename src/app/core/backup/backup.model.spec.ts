import { Timestamp } from 'firebase/firestore';

import { EMPTY_SPENDING_LIMITS } from '../limits/spending-limit.model';
import {
  BACKUP_VERSION,
  BackupData,
  BackupExpense,
  backupToExpense,
  countBackupRecords,
  emptyBackupData,
  expenseToBackup,
  isBackupDataEmpty,
  mergeBackupData,
  newBackupExpense,
  parseBackupData,
  parseBackupFile,
  serializeBackup,
} from './backup.model';

function expense(id: string, overrides: Partial<BackupExpense> = {}): BackupExpense {
  return {
    id,
    description: id,
    amountCents: 1250,
    category: 'Food',
    transactionType: 'expense',
    paymentMethod: 'card',
    currency: 'EUR',
    occurredAt: '2026-06-13T09:00:00.000Z',
    createdAt: '2026-06-13T09:05:00.000Z',
    updatedAt: '2026-06-13T09:05:00.000Z',
    ...overrides,
  };
}

function fullBackup(): BackupData {
  return {
    expenses: [expense('coffee'), expense('salary', { transactionType: 'income' })],
    recurringExpenses: [
      {
        id: 'rent',
        description: 'Rent',
        amountCents: 65000,
        category: 'Home',
        transactionType: 'expense',
        paymentMethod: 'bankTransfer',
        currency: 'EUR',
        frequency: 'monthly',
        startDate: '2026-01-01T10:00:00.000Z',
        nextOccurrenceAt: '2026-07-01T09:00:00.000Z',
        active: true,
        createdAt: '2026-01-01T10:00:00.000Z',
        updatedAt: '2026-06-01T09:00:00.000Z',
      },
    ],
    piggyBanks: [
      {
        id: 'holidays',
        name: 'Holidays',
        targetCents: 120000,
        savedCents: 35000,
        currency: 'EUR',
        movements: [{ amountCents: 35000, date: '2026-06-01', linked: true }],
        createdAt: '2026-05-01T10:00:00.000Z',
        updatedAt: '2026-06-01T10:00:00.000Z',
      },
    ],
    templates: [
      {
        id: 'template-1',
        description: 'Coffee',
        amountCents: 250,
        category: 'Food',
        transactionType: 'expense',
        paymentMethod: 'card',
        currency: 'EUR',
      },
    ],
    settings: {
      spendingLimits: { ...EMPTY_SPENDING_LIMITS, monthlyLimitCents: 90000 },
      balanceBaseline: {
        amountCents: 250000,
        currency: 'EUR',
        effectiveDate: '2026-06-01',
        source: 'manual',
        institution: null,
      },
      customCategories: ['Pets'],
      analyticsPreferences: {
        mode: 'month',
        year: 2026,
        month: 5,
        category: 'All',
        transactionType: 'expense',
      },
    },
  };
}

describe('backup file', () => {
  it('reads back exactly what it exported', () => {
    const data = fullBackup();
    const result = parseBackupFile(
      serializeBackup(data, new Date('2026-06-14T08:00:00.000Z')),
    );

    expect(result.ok).toBeTrue();

    if (result.ok) {
      expect(result.data).toEqual(data);
      expect(result.skipped).toBe(0);
      expect(result.exportedAt).toBe('2026-06-14T08:00:00.000Z');
    }
  });

  it('tolerates a byte order mark at the start of the file', () => {
    const result = parseBackupFile(`﻿${serializeBackup(fullBackup())}`);

    expect(result.ok).toBeTrue();
  });

  it('rejects text that is not JSON', () => {
    expect(parseBackupFile('description,amount\ncoffee,2.50')).toEqual({
      ok: false,
      error: 'invalid-json',
    });
  });

  it('rejects JSON that Expense.io did not export', () => {
    expect(parseBackupFile('[]')).toEqual({ ok: false, error: 'not-a-backup' });
    expect(parseBackupFile('{"app":"another-app","version":1}')).toEqual({
      ok: false,
      error: 'not-a-backup',
    });
  });

  it('rejects a backup from a newer version of the format', () => {
    const newer = JSON.stringify({ app: 'expense-io', version: BACKUP_VERSION + 1 });

    expect(parseBackupFile(newer)).toEqual({ ok: false, error: 'unsupported-version' });
    expect(parseBackupFile('{"app":"expense-io"}')).toEqual({
      ok: false,
      error: 'unsupported-version',
    });
  });

  it('reads a backup without an export date', () => {
    const result = parseBackupFile('{"app":"expense-io","version":1}');

    expect(result.ok).toBeTrue();

    if (result.ok) {
      expect(result.exportedAt).toBeNull();
      expect(isBackupDataEmpty(result.data)).toBeTrue();
    }
  });
});

describe('backup records', () => {
  it('leaves out the transactions that cannot be stored and counts them', () => {
    const { data, skipped } = parseBackupData({
      expenses: [
        expense('valid'),
        expense('no-description', { description: '   ' }),
        expense('zero', { amountCents: 0 }),
        expense('fraction', { amountCents: 12.5 }),
        expense('too-large', { amountCents: 100_000_000_001 }),
        expense('currency', { currency: 'BTC' }),
        expense('no-date', { occurredAt: 'yesterday' }),
        'not a record',
        null,
      ],
    });

    expect(data.expenses.map((item) => item.id)).toEqual(['valid']);
    expect(skipped).toBe(8);
  });

  it('keeps money in whole cents', () => {
    const { data } = parseBackupData({
      expenses: [expense('one-cent', { amountCents: 1 })],
    });

    expect(data.expenses[0].amountCents).toBe(1);
  });

  it('repairs the fields that have a safe fallback', () => {
    const { data, skipped } = parseBackupData({
      expenses: [
        {
          id: 'repaired',
          description: `  ${'x'.repeat(130)}  `,
          amountCents: 500,
          category: 'c'.repeat(51),
          transactionType: 'transfer',
          paymentMethod: 'cheque',
          occurredAt: '2026-06-13T09:00:00.000Z',
        },
      ],
    });
    const [repaired] = data.expenses;

    expect(skipped).toBe(0);
    expect(repaired.description.length).toBe(120);
    expect(repaired.category).toBe('Other');
    expect(repaired.transactionType).toBe('expense');
    expect(repaired.paymentMethod).toBeNull();
    expect(repaired.currency).toBe('EUR');
    expect(repaired.createdAt).toBe('2026-06-13T09:00:00.000Z');
    expect(repaired.updatedAt).toBe('2026-06-13T09:00:00.000Z');
  });

  it('keeps income as income', () => {
    const { data } = parseBackupData({
      expenses: [expense('salary', { transactionType: 'income', paymentMethod: null })],
    });

    expect(data.expenses[0].transactionType).toBe('income');
    expect(data.expenses[0].paymentMethod).toBeNull();
  });

  it('gives a new id to a record without a usable one', () => {
    const { data, skipped } = parseBackupData({
      expenses: [
        expense('ok'),
        { ...expense('a/b'), description: 'slash' },
        { ...expense('__reserved__'), description: 'reserved' },
        { ...expense(''), description: 'empty' },
      ],
    });
    const ids = data.expenses.map((item) => item.id);

    expect(skipped).toBe(0);
    expect(ids[0]).toBe('ok');
    expect(new Set(ids).size).toBe(4);
    ids.slice(1).forEach((id) => expect(id).toMatch(/^[A-Za-z0-9]{20}$/u));
  });

  it('keeps the first of two records with the same id', () => {
    const { data, skipped } = parseBackupData({
      expenses: [
        expense('twin', { description: 'first' }),
        expense('twin', { description: 'second' }),
      ],
    });

    expect(data.expenses.map((item) => item.description)).toEqual(['first']);
    expect(skipped).toBe(1);
  });

  it('reads recurring transactions and skips the ones without a schedule', () => {
    const [rent] = fullBackup().recurringExpenses;
    const { data, skipped } = parseBackupData({
      recurringExpenses: [
        rent,
        { ...rent, id: 'yearly', frequency: 'yearly' },
        { ...rent, id: 'no-start', startDate: '' },
        { ...rent, id: 'paused', active: false },
      ],
    });

    expect(data.recurringExpenses.map((item) => item.id)).toEqual(['rent', 'paused']);
    expect(data.recurringExpenses[1].active).toBeFalse();
    expect(skipped).toBe(2);
  });

  it('reads piggy banks within the limits an account accepts', () => {
    const [holidays] = fullBackup().piggyBanks;
    const { data, skipped } = parseBackupData({
      piggyBanks: [
        { ...holidays, name: `  ${'n'.repeat(70)}  `, targetCents: 0 },
        { ...holidays, id: 'nameless', name: ' ' },
        { ...holidays, id: 'negative', savedCents: -1 },
        { ...holidays, id: 'fraction', savedCents: 10.5 },
        {
          ...holidays,
          id: 'movements',
          movements: [
            { amountCents: 500, date: '2026-06-02', linked: 'yes' },
            { amountCents: 0, date: '2026-06-03', linked: true },
            { amountCents: 700, date: '3 June', linked: true },
            'nothing',
          ],
        },
      ],
    });

    expect(skipped).toBe(3);
    expect(data.piggyBanks.map((bank) => bank.id)).toEqual(['holidays', 'movements']);
    expect(data.piggyBanks[0].name.length).toBe(60);
    expect(data.piggyBanks[0].targetCents).toBeNull();
    expect(data.piggyBanks[1].movements).toEqual([
      { amountCents: 500, date: '2026-06-02', linked: false },
    ]);
  });

  it('counts the templates it had to drop', () => {
    const [coffee] = fullBackup().templates;
    const { data, skipped } = parseBackupData({
      templates: [coffee, { ...coffee, id: 'again' }, { id: 'no-description' }],
    });

    expect(data.templates).toEqual([coffee]);
    expect(skipped).toBe(2);
  });

  it('keeps only the settings that are complete', () => {
    const { data } = parseBackupData({
      settings: {
        spendingLimits: { monthlyLimitCents: 50000, baseCurrency: 'XXX' },
        balanceBaseline: { amountCents: 1000, currency: 'EUR', effectiveDate: '' },
        customCategories: ['Pets', ' pets ', 'FOOD', '', 42, 'Garden'],
        analyticsPreferences: { mode: 'decade' },
      },
    });

    expect(data.settings.spendingLimits?.monthlyLimitCents).toBe(50000);
    expect(data.settings.spendingLimits?.baseCurrency).toBe('EUR');
    expect(data.settings.balanceBaseline).toBeNull();
    expect(data.settings.customCategories).toEqual(['Pets', 'Garden']);
    expect(data.settings.analyticsPreferences).toBeNull();
  });

  it('drops a balance in a currency the app does not support', () => {
    const { data } = parseBackupData({
      settings: {
        balanceBaseline: {
          amountCents: 1000,
          currency: 'BTC',
          effectiveDate: '2026-06-01',
        },
      },
    });

    expect(data.settings.balanceBaseline).toBeNull();
  });

  it('reads anything that is not a backup as empty data', () => {
    expect(parseBackupData(null)).toEqual({ data: emptyBackupData(), skipped: 0 });
    expect(parseBackupData('text')).toEqual({ data: emptyBackupData(), skipped: 0 });
    expect(parseBackupData({ expenses: 'none', settings: [] })).toEqual({
      data: emptyBackupData(),
      skipped: 0,
    });
  });
});

describe('backup import', () => {
  it('replaces everything with the backup when asked to', () => {
    const current = fullBackup();
    const incoming = { ...emptyBackupData(), expenses: [expense('only-one')] };

    expect(mergeBackupData(current, incoming, 'replace')).toBe(incoming);
  });

  it('adds what is missing and leaves what is there untouched', () => {
    const current: BackupData = {
      ...emptyBackupData(),
      expenses: [expense('coffee', { description: 'Mine', amountCents: 300 })],
      settings: {
        ...emptyBackupData().settings,
        spendingLimits: { ...EMPTY_SPENDING_LIMITS, monthlyLimitCents: 40000 },
        customCategories: ['Garden'],
      },
    };
    const merged = mergeBackupData(current, fullBackup(), 'merge');

    expect(merged.expenses.map((item) => item.id)).toEqual(['coffee', 'salary']);
    expect(merged.expenses[0].description).toBe('Mine');
    expect(merged.expenses[0].amountCents).toBe(300);
    expect(merged.recurringExpenses.map((item) => item.id)).toEqual(['rent']);
    expect(merged.piggyBanks.map((item) => item.id)).toEqual(['holidays']);
    expect(merged.templates.map((item) => item.id)).toEqual(['template-1']);
    // The limits that are already set win; a missing balance is taken from the backup.
    expect(merged.settings.spendingLimits?.monthlyLimitCents).toBe(40000);
    expect(merged.settings.balanceBaseline?.amountCents).toBe(250000);
    expect(merged.settings.customCategories).toEqual(['Garden', 'Pets']);
    expect(merged.settings.analyticsPreferences?.year).toBe(2026);
  });

  it('does not repeat a template for the same description', () => {
    const current: BackupData = {
      ...emptyBackupData(),
      templates: [{ ...fullBackup().templates[0], id: 'mine', amountCents: 300 }],
    };
    const merged = mergeBackupData(current, fullBackup(), 'merge');

    expect(merged.templates.length).toBe(1);
    expect(merged.templates[0].id).toBe('mine');
    expect(merged.templates[0].amountCents).toBe(300);
  });

  it('adds nothing when the same backup is imported twice', () => {
    const once = mergeBackupData(emptyBackupData(), fullBackup(), 'merge');
    const twice = mergeBackupData(once, fullBackup(), 'merge');

    expect(countBackupRecords(twice)).toEqual(countBackupRecords(once));
    expect(countBackupRecords(twice)).toEqual({
      expenses: 2,
      recurringExpenses: 1,
      piggyBanks: 1,
      templates: 1,
      customCategories: 1,
    });
  });
});

describe('backup data', () => {
  it('is empty until it holds something worth keeping', () => {
    const empty = emptyBackupData();

    expect(isBackupDataEmpty(empty)).toBeTrue();
    expect(
      isBackupDataEmpty({
        ...empty,
        settings: {
          ...empty.settings,
          analyticsPreferences: fullBackup().settings.analyticsPreferences,
        },
      }),
    ).toBeTrue();
    expect(isBackupDataEmpty({ ...empty, expenses: [expense('one')] })).toBeFalse();
    expect(
      isBackupDataEmpty({
        ...empty,
        settings: { ...empty.settings, customCategories: ['Pets'] },
      }),
    ).toBeFalse();
    expect(
      isBackupDataEmpty({
        ...empty,
        settings: { ...empty.settings, spendingLimits: { ...EMPTY_SPENDING_LIMITS } },
      }),
    ).toBeFalse();
  });

  it('turns a new transaction into a stored record', () => {
    const now = new Date('2026-06-13T18:30:00.000Z');
    const record = newBackupExpense(
      'new-id',
      {
        description: 'Groceries',
        amountCents: 4321,
        category: 'Food',
        transactionType: 'expense',
        paymentMethod: null,
        currency: 'USD',
        occurredAt: Timestamp.fromDate(new Date('2026-06-12T09:00:00.000Z')),
      },
      now,
    );

    expect(record).toEqual({
      id: 'new-id',
      description: 'Groceries',
      amountCents: 4321,
      category: 'Food',
      transactionType: 'expense',
      paymentMethod: null,
      currency: 'USD',
      occurredAt: '2026-06-12T09:00:00.000Z',
      createdAt: '2026-06-13T18:30:00.000Z',
      updatedAt: '2026-06-13T18:30:00.000Z',
    });
  });

  it('converts a stored record to a transaction and back', () => {
    const record = expense('round-trip', { transactionType: 'income', currency: 'GBP' });
    const transaction = backupToExpense(record);

    expect(transaction.occurredAt.toDate().toISOString()).toBe(record.occurredAt);
    expect(transaction.photoStoragePath).toBeNull();
    expect(expenseToBackup(transaction)).toEqual(record);
  });
});
