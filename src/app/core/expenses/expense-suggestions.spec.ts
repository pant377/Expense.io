import { Timestamp } from 'firebase/firestore';

import {
  ExpenseSuggestion,
  buildExpenseSuggestions,
  matchSuggestions,
  quickFillSuggestions,
  templateSuggestions,
} from './expense-suggestions';
import { Expense } from './expense.model';
import { TransactionTemplate } from './transaction-template.model';

const NOW = new Date(2026, 5, 13, 18);

function expense(
  id: string,
  description: string,
  amountCents: number,
  date: string,
  overrides: Partial<Expense> = {},
): Expense {
  const timestamp = Timestamp.fromDate(new Date(`${date}T12:00:00`));

  return {
    id,
    description,
    amountCents,
    category: 'Food',
    transactionType: 'expense',
    paymentMethod: 'card',
    currency: 'EUR',
    occurredAt: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

function template(
  id: string,
  description: string,
  overrides: Partial<TransactionTemplate> = {},
): TransactionTemplate {
  return {
    id,
    description,
    amountCents: 1000,
    category: 'Food',
    transactionType: 'expense',
    paymentMethod: 'card',
    currency: 'EUR',
    ...overrides,
  };
}

function descriptions(suggestions: readonly ExpenseSuggestion[]): string[] {
  return suggestions.map((suggestion) => suggestion.description);
}

describe('suggestions learned from past transactions', () => {
  it('treats a description as the same however it was typed', () => {
    const suggestions = buildExpenseSuggestions(
      [
        expense('1', 'Καφές', 250, '2026-06-10'),
        expense('2', 'καφες', 250, '2026-06-11'),
        expense('3', '  ΚΑΦΈΣ ', 250, '2026-06-12'),
      ],
      NOW,
    );

    expect(suggestions.length).toBe(1);
    expect(suggestions[0].count).toBe(3);
    // The spelling of the latest transaction is the one that is offered.
    expect(suggestions[0].description).toBe('ΚΑΦΈΣ');
  });

  it('keeps an expense and an income with the same description apart', () => {
    const suggestions = buildExpenseSuggestions(
      [
        expense('1', 'Refund', 1000, '2026-06-10'),
        expense('2', 'Refund', 1000, '2026-06-11', { transactionType: 'income' }),
      ],
      NOW,
    );

    expect(suggestions.length).toBe(2);
    expect(suggestions.map((suggestion) => suggestion.transactionType).sort()).toEqual([
      'expense',
      'income',
    ]);
  });

  it('suggests an amount only when the latest transactions agree on it', () => {
    const suggestions = buildExpenseSuggestions(
      [
        expense('r1', 'Rent', 65000, '2026-04-01'),
        expense('r2', 'Rent', 65000, '2026-05-01'),
        expense('r3', 'Rent', 65000, '2026-06-01'),
        expense('c1', 'Coffee', 250, '2026-06-10'),
        expense('c2', 'Coffee', 320, '2026-06-11'),
        expense('o1', 'Dentist', 5000, '2026-03-01'),
      ],
      NOW,
    );
    const amountOf = (description: string): number | null | undefined =>
      suggestions.find((suggestion) => suggestion.description === description)
        ?.amountCents;

    expect(amountOf('Rent')).toBe(65000);
    expect(amountOf('Coffee')).toBeNull();
    // One transaction is not a habit yet.
    expect(amountOf('Dentist')).toBeNull();
  });

  it('follows the amount once it has changed for good', () => {
    const [gym] = buildExpenseSuggestions(
      [
        expense('g1', 'Gym', 3000, '2026-01-05'),
        expense('g2', 'Gym', 3000, '2026-02-05'),
        expense('g3', 'Gym', 3500, '2026-03-05'),
        expense('g4', 'Gym', 3500, '2026-04-05'),
        expense('g5', 'Gym', 3500, '2026-05-05'),
      ],
      NOW,
    );

    expect(gym.amountCents).toBe(3500);
  });

  it('takes the other fields from the latest transaction', () => {
    const [groceries] = buildExpenseSuggestions(
      [
        expense('1', 'Groceries', 4000, '2026-06-01', {
          category: 'Home',
          paymentMethod: 'cash',
        }),
        expense('2', 'Groceries', 5200, '2026-06-12', {
          category: 'Food',
          paymentMethod: null,
          currency: 'USD',
        }),
      ],
      NOW,
    );

    expect(groceries.category).toBe('Food');
    expect(groceries.paymentMethod).toBeNull();
    expect(groceries.currency).toBe('USD');
    expect(groceries.templateId).toBeNull();
  });

  it('puts what is used often and recently first', () => {
    const suggestions = buildExpenseSuggestions(
      [
        // Entered many times, but more than a year ago.
        expense('o1', 'Old habit', 100, '2025-01-01'),
        expense('o2', 'Old habit', 100, '2025-01-02'),
        expense('o3', 'Old habit', 100, '2025-01-03'),
        expense('n1', 'New habit', 100, '2026-06-10'),
        expense('n2', 'New habit', 100, '2026-06-12'),
        expense('s1', 'Single', 100, '2026-06-13'),
      ],
      NOW,
    );

    expect(descriptions(suggestions)).toEqual(['New habit', 'Single', 'Old habit']);
  });

  it('ignores the transactions the app created itself', () => {
    const suggestions = buildExpenseSuggestions(
      [
        expense('recurring_rent_2026-06-01', 'Rent', 65000, '2026-06-01'),
        expense('recurring_rent_2026-05-01', 'Rent', 65000, '2026-05-01'),
        expense('piggy_abc', 'Piggy bank: Holidays', 5000, '2026-06-02'),
        expense('typed', 'Bakery', 300, '2026-06-03'),
        expense('blank', '   ', 300, '2026-06-03'),
      ],
      NOW,
    );

    expect(descriptions(suggestions)).toEqual(['Bakery']);
  });
});

describe('quick fill', () => {
  const history = buildExpenseSuggestions(
    [
      expense('c1', 'Coffee', 250, '2026-06-10'),
      expense('c2', 'Coffee', 250, '2026-06-11'),
      expense('b1', 'Bus ticket', 120, '2026-06-08'),
      expense('b2', 'Bus ticket', 120, '2026-06-09'),
      expense('d1', 'Dentist', 5000, '2026-06-12'),
      expense('s1', 'Salary', 150000, '2026-05-31', { transactionType: 'income' }),
      expense('s2', 'Salary', 150000, '2026-04-30', { transactionType: 'income' }),
    ],
    NOW,
  );

  it('offers the templates first and then what was entered at least twice', () => {
    const templates = [template('t1', 'Rent', { amountCents: 65000 })];

    expect(descriptions(quickFillSuggestions(templates, history, 'expense'))).toEqual([
      'Rent',
      'Coffee',
      'Bus ticket',
    ]);
  });

  it('shows only what belongs to the type that is being entered', () => {
    const templates = [
      template('t1', 'Rent'),
      template('t2', 'Freelance', { transactionType: 'income' }),
    ];

    expect(descriptions(quickFillSuggestions(templates, history, 'income'))).toEqual([
      'Freelance',
      'Salary',
    ]);
  });

  it('does not repeat a template that the history also shows', () => {
    const templates = [template('t1', 'coffee', { amountCents: null })];
    const suggestions = quickFillSuggestions(templates, history, 'expense');

    expect(descriptions(suggestions)).toEqual(['coffee', 'Bus ticket']);
    expect(suggestions[0].templateId).toBe('t1');
    expect(suggestions[0].amountCents).toBeNull();
    expect(suggestions[0].count).toBe(0);
  });

  it('stops at the number of choices it was asked for', () => {
    const templates = [template('t1', 'Rent'), template('t2', 'Gym')];

    expect(descriptions(quickFillSuggestions(templates, history, 'expense', 3))).toEqual([
      'Rent',
      'Gym',
      'Coffee',
    ]);
    expect(quickFillSuggestions(templates, history, 'expense', 0)).toEqual([]);
  });

  it('has nothing to offer without templates or repeated transactions', () => {
    expect(
      quickFillSuggestions([], buildExpenseSuggestions([], NOW), 'expense'),
    ).toEqual([]);
  });

  it('turns a template into a suggestion with its own values', () => {
    expect(
      templateSuggestions([
        template('t1', 'Rent', { amountCents: 65000, paymentMethod: 'bankTransfer' }),
      ]),
    ).toEqual([
      jasmine.objectContaining({
        description: 'Rent',
        amountCents: 65000,
        paymentMethod: 'bankTransfer',
        count: 0,
        templateId: 't1',
      }),
    ]);
  });
});

describe('description completions', () => {
  const history = buildExpenseSuggestions(
    [
      expense('1', 'Supermarket', 4000, '2026-06-10'),
      expense('2', 'Big supermarket run', 9000, '2026-06-11'),
      expense('3', 'Hypersuper', 2000, '2026-06-12'),
      expense('4', 'Σούπερ μάρκετ', 3500, '2026-06-09'),
      expense('5', 'Super bonus', 10000, '2026-06-08', { transactionType: 'income' }),
    ],
    NOW,
  );

  it('offers nothing before something is typed', () => {
    expect(matchSuggestions([], history, '', 'expense')).toEqual([]);
    expect(matchSuggestions([], history, '   ', 'expense')).toEqual([]);
  });

  it('puts descriptions that start with the text before the rest', () => {
    expect(descriptions(matchSuggestions([], history, 'super', 'expense'))).toEqual([
      'Supermarket',
      'Big supermarket run',
      'Hypersuper',
    ]);
  });

  it('matches whatever the letter case and the accents', () => {
    expect(descriptions(matchSuggestions([], history, 'ΣΟΥΠΕΡ', 'expense'))).toEqual([
      'Σούπερ μάρκετ',
    ]);
    expect(descriptions(matchSuggestions([], history, 'μαρκ', 'expense'))).toEqual([
      'Σούπερ μάρκετ',
    ]);
  });

  it('only completes with transactions of the same type', () => {
    expect(descriptions(matchSuggestions([], history, 'super', 'income'))).toEqual([
      'Super bonus',
    ]);
  });

  it('offers a template once, in place of the history it matches', () => {
    const templates = [template('t1', 'supermarket', { amountCents: 4500 })];
    const matches = matchSuggestions(templates, history, 'superm', 'expense');

    expect(descriptions(matches)).toEqual(['supermarket', 'Big supermarket run']);
    expect(matches[0].templateId).toBe('t1');
    expect(matches[0].amountCents).toBe(4500);
  });

  it('stops at the number of completions it was asked for', () => {
    expect(matchSuggestions([], history, 'super', 'expense', 2).length).toBe(2);
    expect(matchSuggestions([], history, 'super', 'expense', 0)).toEqual([]);
  });

  it('finds nothing for text that no description contains', () => {
    expect(matchSuggestions([], history, 'pharmacy', 'expense')).toEqual([]);
  });
});
