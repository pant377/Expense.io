import { BackupData, BackupExpense, BackupPiggyBank } from '../backup/backup.model';
import {
  PiggyBankDraft,
  PiggyBankError,
  PiggyBankMovement,
  applyPiggyBankMovement,
} from './piggy-bank.model';

/** Piggy banks for data kept in local storage, as pure changes to the stored data. */

export function addLocalPiggyBank(
  data: BackupData,
  bankId: string,
  draft: PiggyBankDraft,
  now = new Date(),
): BackupData {
  const createdAt = now.toISOString();

  return {
    ...data,
    piggyBanks: [
      ...data.piggyBanks,
      {
        id: bankId,
        name: draft.name,
        targetCents: draft.targetCents,
        savedCents: 0,
        currency: draft.currency,
        movements: [],
        createdAt,
        updatedAt: createdAt,
      },
    ],
  };
}

/** Renames a piggy bank or changes its goal. What is saved in it stays as it is. */
export function updateLocalPiggyBank(
  data: BackupData,
  bankId: string,
  changes: Pick<PiggyBankDraft, 'name' | 'targetCents'>,
  now = new Date(),
): BackupData {
  return replacePiggyBank(data, bankId, (bank) => ({
    ...bank,
    name: changes.name,
    targetCents: changes.targetCents,
    updatedAt: now.toISOString(),
  }));
}

export function deleteLocalPiggyBank(data: BackupData, bankId: string): BackupData {
  return {
    ...data,
    piggyBanks: data.piggyBanks.filter((bank) => bank.id !== bankId),
  };
}

/**
 * Records a deposit or a withdrawal and, when one is given, the transaction that goes with
 * it. Both are stored together or not at all.
 */
export function moveLocalPiggyBank(
  data: BackupData,
  bankId: string,
  movement: PiggyBankMovement,
  expense: BackupExpense | null,
  now = new Date(),
): BackupData {
  const next = replacePiggyBank(data, bankId, (bank) => ({
    ...bank,
    ...applyPiggyBankMovement(bank, movement),
    updatedAt: now.toISOString(),
  }));

  return expense ? { ...next, expenses: [...next.expenses, expense] } : next;
}

function replacePiggyBank(
  data: BackupData,
  bankId: string,
  change: (bank: BackupPiggyBank) => BackupPiggyBank,
): BackupData {
  if (!data.piggyBanks.some((bank) => bank.id === bankId)) {
    throw new PiggyBankError('piggy-bank/not-found');
  }

  return {
    ...data,
    piggyBanks: data.piggyBanks.map((bank) =>
      bank.id === bankId ? change(bank) : bank,
    ),
  };
}
