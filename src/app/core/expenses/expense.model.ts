import { Timestamp } from 'firebase/firestore';

/** Legacy metadata still tolerated when reading older Firestore expense documents. */
export type ExpensePhotoContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export const EXPENSE_CATEGORIES = [
  'Food',
  'Transport',
  'Vehicle',
  'Home',
  'Health',
  'Leisure',
  'Subscriptions',
  'FinancialExpenses',
  'Investments',
  'Savings',
  'Gift',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number] | string;

/** The category of the transactions that piggy bank deposits and withdrawals record. */
export const SAVINGS_CATEGORY: ExpenseCategory = 'Savings';

const BUILT_IN_CATEGORY_KEYS = new Set(
  EXPENSE_CATEGORIES.map((category) => category.toLowerCase()),
);

/** Whether a name is one of the built-in categories, whatever its letter case. */
export function isBuiltInCategoryName(name: string): boolean {
  return BUILT_IN_CATEGORY_KEYS.has(name.trim().toLowerCase());
}

export const TRANSACTION_TYPES = ['expense', 'income'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const PAYMENT_METHODS = ['cash', 'card', 'bankTransfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface Expense {
  id: string;
  description: string;
  amountCents: number;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  currency: string;
  photoStoragePath?: string | null;
  photoFileName?: string | null;
  photoContentType?: ExpensePhotoContentType | null;
  occurredAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface ExpenseDraft {
  description: string;
  amountCents: number;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod;
  currency: string;
  occurredAt: Timestamp;
}

export function normalizeExpense(
  id: string,
  data: Record<string, unknown>,
): Expense {
  return {
    ...(data as unknown as Omit<
      Expense,
      | 'id'
      | 'transactionType'
      | 'paymentMethod'
      | 'currency'
      | 'photoStoragePath'
      | 'photoFileName'
      | 'photoContentType'
    >),
    id,
    transactionType: data['transactionType'] === 'income' ? 'income' : 'expense',
    paymentMethod: isPaymentMethod(data['paymentMethod'])
      ? data['paymentMethod']
      : null,
    currency: typeof data['currency'] === 'string' ? data['currency'] : 'EUR',
    ...normalizeExpensePhoto(data),
  };
}

export function isExpenseTransaction(expense: Expense): boolean {
  return expense.transactionType === 'expense';
}

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return PAYMENT_METHODS.some((method) => method === value);
}

function normalizeExpensePhoto(data: Record<string, unknown>): Pick<
  Expense,
  'photoStoragePath' | 'photoFileName' | 'photoContentType'
> {
  const photoStoragePath = data['photoStoragePath'];
  const photoFileName = data['photoFileName'];
  const photoContentType = data['photoContentType'];

  if (
    typeof photoStoragePath === 'string' &&
    photoStoragePath.length > 0 &&
    typeof photoFileName === 'string' &&
    photoFileName.length > 0 &&
    isLegacyExpensePhotoContentType(photoContentType)
  ) {
    return { photoStoragePath, photoFileName, photoContentType };
  }

  return {
    photoStoragePath: null,
    photoFileName: null,
    photoContentType: null,
  };
}

function isLegacyExpensePhotoContentType(
  value: unknown,
): value is ExpensePhotoContentType {
  return value === 'image/jpeg' || value === 'image/png' || value === 'image/webp';
}

export function eurosToCents(value: number | string): number {
  const amount = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Expense amount must be greater than zero.');
  }

  return Math.round((amount + Number.EPSILON) * 100);
}
