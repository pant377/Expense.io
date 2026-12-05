import { Timestamp } from 'firebase/firestore';

import { convertCurrency } from '../limits/spending-limit.model';

export const MAX_PIGGY_BANKS = 20;
export const MAX_PIGGY_BANK_NAME_LENGTH = 60;
/** Only the most recent movements are kept on the piggy bank itself. */
export const MAX_PIGGY_BANK_MOVEMENTS = 50;
export const MAX_PIGGY_BANK_CENTS = 100_000_000_000;

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

export interface PiggyBankMovement {
  /** Positive for a deposit, negative for a withdrawal. */
  amountCents: number;
  /** Local `yyyy-mm-dd` day of the movement. */
  date: string;
  /** Whether a matching transaction was recorded together with it. */
  linked: boolean;
}

export interface PiggyBank {
  id: string;
  name: string;
  /** The goal, or `null` when the piggy bank has none. */
  targetCents: number | null;
  savedCents: number;
  currency: string;
  movements: PiggyBankMovement[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface PiggyBankDraft {
  name: string;
  targetCents: number | null;
  currency: string;
}

export type PiggyBankErrorCode =
  | 'piggy-bank/insufficient'
  | 'piggy-bank/limit'
  | 'piggy-bank/not-found';

/** Carries a `code` so it is shown through the shared error messages. */
export class PiggyBankError extends Error {
  constructor(readonly code: PiggyBankErrorCode) {
    super(code);
  }
}

export function normalizePiggyBank(
  id: string,
  data: Record<string, unknown>,
): PiggyBank {
  const targetCents = data['targetCents'];
  const savedCents = data['savedCents'];
  const createdAt = data['createdAt'];
  const updatedAt = data['updatedAt'];
  const now = Timestamp.now();

  return {
    id,
    name: typeof data['name'] === 'string' ? data['name'] : '',
    targetCents: isCents(targetCents) && targetCents > 0 ? targetCents : null,
    savedCents: isCents(savedCents) ? savedCents : 0,
    currency: typeof data['currency'] === 'string' ? data['currency'] : 'EUR',
    movements: normalizePiggyBankMovements(data['movements']),
    createdAt: createdAt instanceof Timestamp ? createdAt : now,
    updatedAt: updatedAt instanceof Timestamp ? updatedAt : now,
  };
}

/** Keeps the valid movements of a saved list, newest last, within the stored maximum. */
export function normalizePiggyBankMovements(value: unknown): PiggyBankMovement[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .flatMap((entry): PiggyBankMovement[] => {
      if (typeof entry !== 'object' || entry === null) {
        return [];
      }

      const { amountCents, date, linked } = entry as Record<string, unknown>;

      return typeof amountCents === 'number' &&
        Number.isInteger(amountCents) &&
        amountCents !== 0 &&
        Math.abs(amountCents) <= MAX_PIGGY_BANK_CENTS &&
        typeof date === 'string' &&
        DATE_KEY_PATTERN.test(date)
        ? [{ amountCents, date, linked: linked === true }]
        : [];
    })
    .slice(-MAX_PIGGY_BANK_MOVEMENTS);
}

/**
 * Adds a deposit or a withdrawal to a piggy bank. A withdrawal can never take out more than
 * what is saved.
 */
export function applyPiggyBankMovement(
  bank: Pick<PiggyBank, 'savedCents' | 'movements'>,
  movement: PiggyBankMovement,
): Pick<PiggyBank, 'savedCents' | 'movements'> {
  const savedCents = bank.savedCents + movement.amountCents;

  if (savedCents < 0) {
    throw new PiggyBankError('piggy-bank/insufficient');
  }

  if (savedCents > MAX_PIGGY_BANK_CENTS) {
    throw new PiggyBankError('piggy-bank/limit');
  }

  return {
    savedCents,
    movements: [...bank.movements, movement].slice(-MAX_PIGGY_BANK_MOVEMENTS),
  };
}

/** How much of the goal is saved, from 0 to 100, or `null` without a goal. */
export function piggyBankProgressPercent(
  bank: Pick<PiggyBank, 'savedCents' | 'targetCents'>,
): number | null {
  if (bank.targetCents === null || bank.targetCents <= 0) {
    return null;
  }

  // Rounded down so the goal only reads as reached once it really is.
  return Math.min(100, Math.floor((bank.savedCents / bank.targetCents) * 100));
}

/** What is still missing to reach the goal, or `null` without a goal. */
export function piggyBankRemainingCents(
  bank: Pick<PiggyBank, 'savedCents' | 'targetCents'>,
): number | null {
  return bank.targetCents === null
    ? null
    : Math.max(bank.targetCents - bank.savedCents, 0);
}

/** Oldest first, so a piggy bank keeps its place in the list. */
export function sortPiggyBanks(banks: readonly PiggyBank[]): PiggyBank[] {
  return [...banks].sort(
    (left, right) =>
      left.createdAt.toMillis() - right.createdAt.toMillis() ||
      left.name.localeCompare(right.name) ||
      left.id.localeCompare(right.id),
  );
}

/** Everything saved across the piggy banks, in one currency. */
export function totalPiggyBankSavingsCents(
  banks: readonly PiggyBank[],
  currency: string,
  rates: Record<string, number>,
): number {
  return banks.reduce(
    (total, bank) =>
      total + convertCurrency(bank.savedCents, bank.currency, currency, rates),
    0,
  );
}

function isCents(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_PIGGY_BANK_CENTS
  );
}
