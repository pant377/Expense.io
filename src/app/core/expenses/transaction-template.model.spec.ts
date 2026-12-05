import {
  MAX_TRANSACTION_TEMPLATES,
  TransactionTemplate,
  findTransactionTemplate,
  normalizeTransactionTemplates,
  transactionTemplateKey,
  upsertTransactionTemplate,
} from './transaction-template.model';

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

describe('transaction template key', () => {
  it('ignores letter case, accents and spacing', () => {
    const key = transactionTemplateKey('Καφές στο γραφείο', 'expense');

    expect(transactionTemplateKey('  καφες   στο ΓΡΑΦΕΙΟ ', 'expense')).toBe(key);
    expect(transactionTemplateKey('Καφές στο σπίτι', 'expense')).not.toBe(key);
  });

  it('tells an expense from an income with the same description', () => {
    expect(transactionTemplateKey('Refund', 'expense')).not.toBe(
      transactionTemplateKey('Refund', 'income'),
    );
  });
});

describe('saved transaction templates', () => {
  it('reads anything that is not a list as no templates', () => {
    expect(normalizeTransactionTemplates(undefined)).toEqual([]);
    expect(normalizeTransactionTemplates({ templates: [] })).toEqual([]);
  });

  it('drops the entries that cannot be used', () => {
    const coffee = template('coffee', 'Coffee');

    expect(
      normalizeTransactionTemplates([
        coffee,
        null,
        'Coffee',
        template('', 'No id'),
        template('bad id!', 'Bad id'),
        template('blank', '   '),
        template('long', 'x'.repeat(121)),
        template('no-category', 'No category', { category: ' ' }),
        template('long-category', 'Long category', { category: 'c'.repeat(51) }),
      ]),
    ).toEqual([coffee]);
  });

  it('falls back to safe values for the optional fields', () => {
    const [saved] = normalizeTransactionTemplates([
      {
        id: 'rent',
        description: '  Rent  ',
        amountCents: 650.5,
        category: ' Home ',
        transactionType: 'transfer',
        paymentMethod: 'cheque',
        currency: 'BTC',
      },
    ]);

    expect(saved).toEqual({
      id: 'rent',
      description: 'Rent',
      amountCents: null,
      category: 'Home',
      transactionType: 'expense',
      paymentMethod: null,
      currency: 'EUR',
    });
  });

  it('keeps an amount only in whole cents above zero', () => {
    const amounts = normalizeTransactionTemplates([
      template('a', 'One cent', { amountCents: 1 }),
      template('b', 'Zero', { amountCents: 0 }),
      template('c', 'Negative', { amountCents: -500 }),
      template('d', 'Any amount', { amountCents: null }),
    ]).map((saved) => saved.amountCents);

    expect(amounts).toEqual([1, null, null, null]);
  });

  it('keeps the first of two templates for the same transaction', () => {
    const saved = normalizeTransactionTemplates([
      template('first', 'Coffee', { amountCents: 250 }),
      template('second', '  COFFEE ', { amountCents: 300 }),
      template('first', 'Tea'),
      template('income', 'Coffee', { transactionType: 'income' }),
    ]);

    expect(saved.map((item) => item.id)).toEqual(['first', 'income']);
    expect(saved[0].amountCents).toBe(250);
  });

  it('stops at the largest number of templates an account can keep', () => {
    const many = Array.from({ length: MAX_TRANSACTION_TEMPLATES + 5 }, (_, index) =>
      template(`id-${index}`, `Template ${index}`),
    );
    const saved = normalizeTransactionTemplates(many);

    expect(saved.length).toBe(MAX_TRANSACTION_TEMPLATES);
    expect(saved.at(-1)?.id).toBe(`id-${MAX_TRANSACTION_TEMPLATES - 1}`);
  });
});

describe('editing transaction templates', () => {
  const templates = [
    template('coffee', 'Coffee', { amountCents: 250 }),
    template('rent', 'Rent', { amountCents: 65000 }),
  ];

  it('finds the template for what is being entered', () => {
    expect(findTransactionTemplate(templates, ' coffee ', 'expense')?.id).toBe('coffee');
    expect(findTransactionTemplate(templates, 'Coffee', 'income')).toBeNull();
    expect(findTransactionTemplate(templates, 'Tea', 'expense')).toBeNull();
  });

  it('adds a new template at the end', () => {
    const gym = template('gym', 'Gym');
    const next = upsertTransactionTemplate(templates, gym);

    expect(next.map((item) => item.id)).toEqual(['coffee', 'rent', 'gym']);
    expect(templates.length).toBe(2);
  });

  it('updates a saved template in place and keeps its id', () => {
    const next = upsertTransactionTemplate(
      templates,
      template('new-id', 'COFFEE', { amountCents: 300, paymentMethod: 'cash' }),
    );

    expect(next.map((item) => item.id)).toEqual(['coffee', 'rent']);
    expect(next[0]).toEqual({
      id: 'coffee',
      description: 'COFFEE',
      amountCents: 300,
      category: 'Food',
      transactionType: 'expense',
      paymentMethod: 'cash',
      currency: 'EUR',
    });
    expect(templates[0].amountCents).toBe(250);
  });
});
