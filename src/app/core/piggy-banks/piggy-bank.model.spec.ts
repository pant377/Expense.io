import { Timestamp } from 'firebase/firestore';

import { BackupData, emptyBackupData, newBackupExpense } from '../backup/backup.model';
import {
  addLocalPiggyBank,
  deleteLocalPiggyBank,
  moveLocalPiggyBank,
  updateLocalPiggyBank,
} from './piggy-bank.local';
import {
  MAX_PIGGY_BANK_CENTS,
  MAX_PIGGY_BANK_MOVEMENTS,
  PiggyBank,
  PiggyBankError,
  PiggyBankMovement,
  applyPiggyBankMovement,
  normalizePiggyBank,
  piggyBankProgressPercent,
  piggyBankRemainingCents,
  sortPiggyBanks,
  totalPiggyBankSavingsCents,
} from './piggy-bank.model';

function bank(overrides: Partial<PiggyBank> = {}): PiggyBank {
  const timestamp = Timestamp.fromDate(new Date(2026, 5, 1, 12));

  return {
    id: 'holidays',
    name: 'Holidays',
    targetCents: 100000,
    savedCents: 25000,
    currency: 'EUR',
    movements: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function movement(amountCents: number, date = '2026-06-13'): PiggyBankMovement {
  return { amountCents, date, linked: false };
}

/** Runs an action that has to fail and returns the code of its piggy bank error. */
function errorCode(action: () => unknown): string | null {
  try {
    action();
  } catch (error: unknown) {
    return error instanceof PiggyBankError ? error.code : 'another error';
  }

  return null;
}

describe('piggy bank movements', () => {
  it('adds a deposit to what is saved', () => {
    const deposit = movement(5000);
    const result = applyPiggyBankMovement(bank(), deposit);

    expect(result.savedCents).toBe(30000);
    expect(result.movements).toEqual([deposit]);
  });

  it('takes a withdrawal out of what is saved', () => {
    const result = applyPiggyBankMovement(bank(), movement(-25000));

    expect(result.savedCents).toBe(0);
    expect(Object.is(result.savedCents, 0)).toBeTrue();
  });

  it('refuses to withdraw more than what is saved', () => {
    expect(errorCode(() => applyPiggyBankMovement(bank(), movement(-25001)))).toBe(
      'piggy-bank/insufficient',
    );
  });

  it('refuses a deposit that goes past the largest supported amount', () => {
    const full = bank({ savedCents: MAX_PIGGY_BANK_CENTS });

    expect(errorCode(() => applyPiggyBankMovement(full, movement(1)))).toBe(
      'piggy-bank/limit',
    );
  });

  it('does not change the piggy bank it was given', () => {
    const original = bank({ movements: [movement(25000, '2026-06-01')] });

    applyPiggyBankMovement(original, movement(100));

    expect(original.savedCents).toBe(25000);
    expect(original.movements.length).toBe(1);
  });

  it('keeps only the latest movements', () => {
    const history = Array.from({ length: MAX_PIGGY_BANK_MOVEMENTS }, (_, index) =>
      movement(index + 1),
    );
    const result = applyPiggyBankMovement(
      bank({ savedCents: 100000, movements: history }),
      movement(-7),
    );

    expect(result.movements.length).toBe(MAX_PIGGY_BANK_MOVEMENTS);
    expect(result.movements[0].amountCents).toBe(2);
    expect(result.movements.at(-1)?.amountCents).toBe(-7);
  });
});

describe('piggy bank goal', () => {
  it('has no progress without a goal', () => {
    expect(piggyBankProgressPercent(bank({ targetCents: null }))).toBeNull();
    expect(piggyBankRemainingCents(bank({ targetCents: null }))).toBeNull();
  });

  it('reports how much of the goal is saved', () => {
    expect(piggyBankProgressPercent(bank())).toBe(25);
    expect(piggyBankRemainingCents(bank())).toBe(75000);
    expect(piggyBankProgressPercent(bank({ savedCents: 0 }))).toBe(0);
  });

  it('reads the goal as reached only once it is', () => {
    const almost = bank({ savedCents: 99999 });
    const reached = bank({ savedCents: 100000 });

    expect(piggyBankProgressPercent(almost)).toBe(99);
    expect(piggyBankRemainingCents(almost)).toBe(1);
    expect(piggyBankProgressPercent(reached)).toBe(100);
    expect(piggyBankRemainingCents(reached)).toBe(0);
  });

  it('stops at the goal when more than it is saved', () => {
    const over = bank({ savedCents: 150000 });

    expect(piggyBankProgressPercent(over)).toBe(100);
    expect(piggyBankRemainingCents(over)).toBe(0);
  });
});

describe('piggy bank data', () => {
  it('falls back to safe values for missing or invalid fields', () => {
    const saved = normalizePiggyBank('id-1', {
      name: 42,
      targetCents: 0,
      savedCents: -500,
      movements: 'none',
    });

    expect(saved.id).toBe('id-1');
    expect(saved.name).toBe('');
    expect(saved.targetCents).toBeNull();
    expect(saved.savedCents).toBe(0);
    expect(saved.currency).toBe('EUR');
    expect(saved.movements).toEqual([]);
    expect(saved.createdAt instanceof Timestamp).toBeTrue();
  });

  it('never reads money as a fraction of a cent', () => {
    const saved = normalizePiggyBank('id-1', {
      name: 'Laptop',
      targetCents: 1999.5,
      savedCents: 10.25,
      currency: 'USD',
    });

    expect(saved.targetCents).toBeNull();
    expect(saved.savedCents).toBe(0);
    expect(saved.currency).toBe('USD');
  });

  it('drops the movements it cannot read', () => {
    const saved = normalizePiggyBank('id-1', {
      name: 'Laptop',
      savedCents: 1500,
      movements: [
        { amountCents: 2000, date: '2026-06-01', linked: true },
        { amountCents: -500, date: '2026-06-02' },
        { amountCents: 0, date: '2026-06-03', linked: true },
        { amountCents: 1.5, date: '2026-06-04', linked: true },
        { amountCents: 100, date: '04/06/2026', linked: true },
        null,
      ],
    });

    expect(saved.movements).toEqual([
      { amountCents: 2000, date: '2026-06-01', linked: true },
      { amountCents: -500, date: '2026-06-02', linked: false },
    ]);
  });

  it('lists the oldest piggy bank first', () => {
    const older = bank({ id: 'b', createdAt: Timestamp.fromMillis(1000) });
    const newer = bank({ id: 'a', createdAt: Timestamp.fromMillis(2000) });
    const sameTime = bank({ id: 'c', name: 'Car', createdAt: Timestamp.fromMillis(1000) });
    const banks = [newer, older, sameTime];

    expect(sortPiggyBanks(banks).map((item) => item.id)).toEqual(['c', 'b', 'a']);
    expect(banks.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('adds up the savings in one currency', () => {
    const banks = [
      bank({ savedCents: 25000 }),
      bank({ id: 'usd', savedCents: 10800, currency: 'USD' }),
    ];

    expect(totalPiggyBankSavingsCents(banks, 'EUR', { EUR: 1, USD: 1.08 })).toBe(35000);
    expect(totalPiggyBankSavingsCents(banks, 'USD', { EUR: 1, USD: 1.08 })).toBe(37800);
    expect(totalPiggyBankSavingsCents([], 'EUR', { EUR: 1 })).toBe(0);
  });
});

describe('piggy banks kept in local storage', () => {
  const now = new Date('2026-06-13T10:00:00.000Z');

  function withBank(): BackupData {
    return addLocalPiggyBank(
      emptyBackupData(),
      'holidays',
      { name: 'Holidays', targetCents: 100000, currency: 'EUR' },
      now,
    );
  }

  it('creates an empty piggy bank', () => {
    expect(withBank().piggyBanks).toEqual([
      {
        id: 'holidays',
        name: 'Holidays',
        targetCents: 100000,
        savedCents: 0,
        currency: 'EUR',
        movements: [],
        createdAt: '2026-06-13T10:00:00.000Z',
        updatedAt: '2026-06-13T10:00:00.000Z',
      },
    ]);
  });

  it('renames a piggy bank without touching what it holds', () => {
    const later = new Date('2026-06-14T10:00:00.000Z');
    const deposited = moveLocalPiggyBank(withBank(), 'holidays', movement(5000), null, now);
    const [renamed] = updateLocalPiggyBank(
      deposited,
      'holidays',
      { name: 'Summer', targetCents: null },
      later,
    ).piggyBanks;

    expect(renamed.name).toBe('Summer');
    expect(renamed.targetCents).toBeNull();
    expect(renamed.savedCents).toBe(5000);
    expect(renamed.currency).toBe('EUR');
    expect(renamed.createdAt).toBe('2026-06-13T10:00:00.000Z');
    expect(renamed.updatedAt).toBe('2026-06-14T10:00:00.000Z');
  });

  it('records a deposit together with its transaction', () => {
    const transaction = newBackupExpense(
      'piggy_1',
      {
        description: 'Piggy bank: Holidays',
        amountCents: 5000,
        category: 'Savings',
        transactionType: 'expense',
        paymentMethod: 'card',
        currency: 'EUR',
        occurredAt: Timestamp.fromDate(new Date(2026, 5, 13, 12)),
      },
      now,
    );
    const deposit: PiggyBankMovement = { ...movement(5000), linked: true };
    const result = moveLocalPiggyBank(withBank(), 'holidays', deposit, transaction, now);

    expect(result.piggyBanks[0].savedCents).toBe(5000);
    expect(result.piggyBanks[0].movements).toEqual([deposit]);
    expect(result.expenses).toEqual([transaction]);
  });

  it('records a movement without a transaction when none is asked for', () => {
    const result = moveLocalPiggyBank(withBank(), 'holidays', movement(5000), null, now);

    expect(result.piggyBanks[0].savedCents).toBe(5000);
    expect(result.expenses).toEqual([]);
  });

  it('records neither the withdrawal nor its transaction when there is not enough', () => {
    const data = withBank();
    const transaction = newBackupExpense(
      'piggy_2',
      {
        description: 'Piggy bank: Holidays',
        amountCents: 100,
        category: 'Savings',
        transactionType: 'income',
        paymentMethod: 'cash',
        currency: 'EUR',
        occurredAt: Timestamp.fromDate(new Date(2026, 5, 13, 12)),
      },
      now,
    );

    expect(
      errorCode(() => moveLocalPiggyBank(data, 'holidays', movement(-100), transaction, now)),
    ).toBe('piggy-bank/insufficient');
    expect(data.piggyBanks[0].savedCents).toBe(0);
    expect(data.expenses).toEqual([]);
  });

  it('reports a piggy bank that no longer exists', () => {
    expect(
      errorCode(() => moveLocalPiggyBank(withBank(), 'gone', movement(100), null, now)),
    ).toBe('piggy-bank/not-found');
    expect(
      errorCode(() =>
        updateLocalPiggyBank(withBank(), 'gone', { name: 'x', targetCents: null }, now),
      ),
    ).toBe('piggy-bank/not-found');
  });

  it('deletes a piggy bank and keeps the transactions recorded with it', () => {
    const transaction = newBackupExpense(
      'piggy_3',
      {
        description: 'Piggy bank: Holidays',
        amountCents: 5000,
        category: 'Savings',
        transactionType: 'expense',
        paymentMethod: 'card',
        currency: 'EUR',
        occurredAt: Timestamp.fromDate(new Date(2026, 5, 13, 12)),
      },
      now,
    );
    const deposited = moveLocalPiggyBank(
      withBank(),
      'holidays',
      { ...movement(5000), linked: true },
      transaction,
      now,
    );
    const result = deleteLocalPiggyBank(deposited, 'holidays');

    expect(result.piggyBanks).toEqual([]);
    expect(result.expenses).toEqual([transaction]);
  });
});
