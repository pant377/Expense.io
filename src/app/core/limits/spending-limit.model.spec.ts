import { Timestamp } from 'firebase/firestore';

import { Expense } from '../expenses/expense.model';
import {
  EMPTY_SPENDING_LIMITS,
  SpendingLimits,
  buildRolloverCarryCents,
  buildSpendingLimitSummary,
  monthKey,
  nextRolloverState,
  normalizeSpendingLimits,
} from './spending-limit.model';

function expense(
  id: string,
  amountCents: number,
  date: string,
  transactionType: Expense['transactionType'] = 'expense',
): Expense {
  const timestamp = Timestamp.fromDate(new Date(`${date}T12:00:00`));

  return {
    id,
    amountCents,
    category: 'Food',
    transactionType,
    paymentMethod: 'card',
    currency: 'EUR',
    description: id,
    occurredAt: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

describe('spending limits', () => {
  const limits: SpendingLimits = {
    ...EMPTY_SPENDING_LIMITS,
    showOnDashboard: true,
    dailyLimitCents: 2000,
    monthlyLimitCents: 10000,
  };

  it('keeps guardrails hidden by default', () => {
    expect(EMPTY_SPENDING_LIMITS.showOnDashboard).toBeFalse();
  });

  it('calculates daily and monthly usage for the current periods', () => {
    const summary = buildSpendingLimitSummary(
      [
        expense('today', 2500, '2026-06-13'),
        expense('same-month', 3000, '2026-06-02'),
        expense('previous-month', 9000, '2026-05-31'),
      ],
      limits,
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily?.spentCents).toBe(2500);
    expect(summary.daily?.exceededByCents).toBe(500);
    expect(summary.daily?.exceededPercent).toBe(25);
    expect(summary.monthly?.spentCents).toBe(5500);
    expect(summary.monthly?.remainingCents).toBe(4500);
    expect(summary.monthly?.usedPercent).toBe(55);
  });

  it('returns no status when a limit is disabled', () => {
    const summary = buildSpendingLimitSummary(
      [expense('today', 2500, '2026-06-13')],
      { ...EMPTY_SPENDING_LIMITS },
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily).toBeNull();
    expect(summary.monthly).toBeNull();
  });

  it('does not mark spending equal to the limit as exceeded', () => {
    const summary = buildSpendingLimitSummary(
      [expense('today', 2000, '2026-06-13')],
      limits,
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily?.isExceeded).toBeFalse();
    expect(summary.daily?.remainingCents).toBe(0);
    expect(summary.daily?.usedPercent).toBe(100);
  });

  it('keeps a decimal for small limit overruns', () => {
    const summary = buildSpendingLimitSummary(
      [expense('today', 2001, '2026-06-13')],
      limits,
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily?.exceededPercent).toBe(0.1);
  });

  it('does not count income toward spending limits', () => {
    const summary = buildSpendingLimitSummary(
      [
        expense('expense', 1000, '2026-06-13'),
        expense('income', 100000, '2026-06-13', 'income'),
      ],
      limits,
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily?.spentCents).toBe(1000);
    expect(summary.monthly?.spentCents).toBe(1000);
  });

  it('uses income to offset spending when exclusion is disabled', () => {
    const summary = buildSpendingLimitSummary(
      [
        expense('expense', 3000, '2026-06-13'),
        expense('income', 1250, '2026-06-13', 'income'),
      ],
      { ...limits, excludeIncome: false },
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily?.spentCents).toBe(1750);
    expect(summary.monthly?.spentCents).toBe(1750);
  });

  it('never reports negative net spending when income exceeds expenses', () => {
    const summary = buildSpendingLimitSummary(
      [
        expense('expense', 1000, '2026-06-13'),
        expense('income', 5000, '2026-06-13', 'income'),
      ],
      { ...limits, excludeIncome: false },
      undefined,
      new Date('2026-06-13T18:00:00'),
    );

    expect(summary.daily?.spentCents).toBe(0);
    expect(summary.monthly?.spentCents).toBe(0);
  });

  it('reads limits saved before rollover existed', () => {
    const saved = normalizeSpendingLimits({
      showOnDashboard: true,
      dailyLimitCents: 2000,
      monthlyLimitCents: 10000,
      excludeIncome: true,
      emailAlertsEnabled: false,
      alertThresholds: [80],
      baseCurrency: 'EUR',
    });

    expect(saved.rolloverEnabled).toBeFalse();
    expect(saved.rolloverStartMonth).toBeNull();
    expect(saved.rolloverCarryCents).toBe(0);
  });

  it('drops a rollover start month or carried amount that is not valid', () => {
    const saved = normalizeSpendingLimits({
      monthlyLimitCents: 10000,
      rolloverEnabled: true,
      rolloverStartMonth: '2026-13',
      rolloverCarryCents: 12.5,
    });

    expect(saved.rolloverEnabled).toBeTrue();
    expect(saved.rolloverStartMonth).toBeNull();
    expect(saved.rolloverCarryCents).toBe(0);
  });
});

describe('monthly limit rollover', () => {
  const now = new Date('2026-06-13T18:00:00');
  const limits: SpendingLimits = {
    ...EMPTY_SPENDING_LIMITS,
    showOnDashboard: true,
    monthlyLimitCents: 10000,
    rolloverEnabled: true,
    rolloverStartMonth: '2026-04',
  };

  it('names a month by its local year and month', () => {
    expect(monthKey(new Date(2026, 0, 31, 23, 59))).toBe('2026-01');
    expect(monthKey(new Date(2026, 11, 1))).toBe('2026-12');
  });

  it('carries nothing while rollover is off', () => {
    const expenses = [expense('april', 4000, '2026-04-10')];

    expect(
      buildRolloverCarryCents(
        expenses,
        { ...limits, rolloverEnabled: false },
        undefined,
        now,
      ),
    ).toBe(0);
    expect(
      buildRolloverCarryCents(
        expenses,
        { ...limits, monthlyLimitCents: null },
        undefined,
        now,
      ),
    ).toBe(0);
    expect(
      buildRolloverCarryCents(
        expenses,
        { ...limits, rolloverStartMonth: null },
        undefined,
        now,
      ),
    ).toBe(0);
  });

  it('adds what every finished month left unspent', () => {
    const carry = buildRolloverCarryCents(
      [
        expense('april', 4000, '2026-04-10'),
        expense('may', 7500, '2026-05-20'),
        expense('june', 9000, '2026-06-02'),
      ],
      limits,
      undefined,
      now,
    );

    // April leaves 60.00 and May leaves 25.00; June is still running.
    expect(carry).toBe(8500);
  });

  it('takes overspending off the following month', () => {
    const summary = buildSpendingLimitSummary(
      [
        expense('april', 10000, '2026-04-10'),
        expense('may', 13000, '2026-05-20'),
        expense('june', 6000, '2026-06-02'),
      ],
      limits,
      undefined,
      now,
    );

    expect(summary.monthly?.baseLimitCents).toBe(10000);
    expect(summary.monthly?.carryCents).toBe(-3000);
    expect(summary.monthly?.limitCents).toBe(7000);
    expect(summary.monthly?.remainingCents).toBe(1000);
    expect(summary.monthly?.usedPercent).toBe(86);
  });

  it('counts a month without transactions as fully unspent', () => {
    const carry = buildRolloverCarryCents(
      [expense('april', 2500, '2026-04-10')],
      limits,
      undefined,
      now,
    );

    expect(carry).toBe(7500 + 10000);
  });

  it('ignores what was spent before rollover started', () => {
    const carry = buildRolloverCarryCents(
      [
        expense('march', 50000, '2026-03-31'),
        expense('april', 10000, '2026-04-01'),
        expense('may', 10000, '2026-05-31'),
      ],
      limits,
      undefined,
      now,
    );

    expect(carry).toBe(0);
  });

  it('starts from the amount that was carried into the start month', () => {
    const carry = buildRolloverCarryCents(
      [expense('may', 9000, '2026-05-05')],
      { ...limits, rolloverStartMonth: '2026-05', rolloverCarryCents: -2500 },
      undefined,
      now,
    );

    expect(carry).toBe(-1500);
  });

  it('never lets income turn a month into more than its limit', () => {
    const carry = buildRolloverCarryCents(
      [
        expense('may-expense', 2000, '2026-05-05'),
        expense('may-income', 90000, '2026-05-06', 'income'),
      ],
      { ...limits, rolloverStartMonth: '2026-05', excludeIncome: false },
      undefined,
      now,
    );

    expect(carry).toBe(10000);
  });

  it('converts transactions to the base currency before carrying', () => {
    const dollars: Expense = { ...expense('may', 2160, '2026-05-05'), currency: 'USD' };
    const carry = buildRolloverCarryCents(
      [dollars],
      { ...limits, rolloverStartMonth: '2026-05' },
      { EUR: 1, USD: 1.08 },
      now,
    );

    expect(carry).toBe(8000);
  });

  it('leaves the daily limit alone', () => {
    const summary = buildSpendingLimitSummary(
      [expense('may', 1000, '2026-05-05'), expense('today', 500, '2026-06-13')],
      { ...limits, dailyLimitCents: 2000, rolloverStartMonth: '2026-05' },
      undefined,
      now,
    );

    expect(summary.daily?.limitCents).toBe(2000);
    expect(summary.daily?.carryCents).toBe(0);
    expect(summary.monthly?.limitCents).toBe(19000);
  });

  it('reads a limit that earlier overspending used up as fully used', () => {
    const summary = buildSpendingLimitSummary(
      [expense('may', 25000, '2026-05-05'), expense('june', 100, '2026-06-02')],
      { ...limits, rolloverStartMonth: '2026-05' },
      undefined,
      now,
    );

    expect(summary.monthly?.limitCents).toBe(-5000);
    expect(summary.monthly?.usedPercent).toBe(100);
    expect(summary.monthly?.remainingCents).toBe(0);
    expect(summary.monthly?.exceededByCents).toBe(5100);
    expect(summary.monthly?.isExceeded).toBeTrue();
  });

  describe('when the limits are saved', () => {
    const basis = {
      rolloverEnabled: true,
      monthlyLimitCents: 10000,
      baseCurrency: 'EUR',
      excludeIncome: true,
    };
    const history = [
      expense('april', 4000, '2026-04-10'),
      expense('may', 7500, '2026-05-20'),
    ];

    it('starts at the current month with nothing carried', () => {
      expect(
        nextRolloverState({ ...EMPTY_SPENDING_LIMITS }, basis, history, undefined, now),
      ).toEqual({
        rolloverEnabled: true,
        rolloverStartMonth: '2026-06',
        rolloverCarryCents: 0,
      });
    });

    it('stays off without a monthly limit', () => {
      expect(
        nextRolloverState(
          limits,
          { ...basis, monthlyLimitCents: null },
          history,
          undefined,
          now,
        ),
      ).toEqual({
        rolloverEnabled: false,
        rolloverStartMonth: null,
        rolloverCarryCents: 0,
      });
    });

    it('forgets what was carried when it is switched off', () => {
      expect(
        nextRolloverState(
          { ...limits, rolloverCarryCents: 4200 },
          { ...basis, rolloverEnabled: false },
          history,
          undefined,
          now,
        ),
      ).toEqual({
        rolloverEnabled: false,
        rolloverStartMonth: null,
        rolloverCarryCents: 0,
      });
    });

    it('keeps counting from the same month while nothing that matters changes', () => {
      expect(
        nextRolloverState(
          { ...limits, rolloverCarryCents: 300 },
          basis,
          history,
          undefined,
          now,
        ),
      ).toEqual({
        rolloverEnabled: true,
        rolloverStartMonth: '2026-04',
        rolloverCarryCents: 300,
      });
    });

    it('freezes the carried amount when the monthly limit changes', () => {
      // April leaves 60.00 and May leaves 25.00 under the old limit of 100.00.
      expect(
        nextRolloverState(
          limits,
          { ...basis, monthlyLimitCents: 20000 },
          history,
          undefined,
          now,
        ),
      ).toEqual({
        rolloverEnabled: true,
        rolloverStartMonth: '2026-06',
        rolloverCarryCents: 8500,
      });
    });

    it('converts the carried amount when the base currency changes', () => {
      expect(
        nextRolloverState(
          limits,
          { ...basis, baseCurrency: 'USD' },
          history,
          { EUR: 1, USD: 2 },
          now,
        ),
      ).toEqual({
        rolloverEnabled: true,
        rolloverStartMonth: '2026-06',
        rolloverCarryCents: 17000,
      });
    });

    it('never saves a negative zero', () => {
      const state = nextRolloverState(
        {
          ...limits,
          baseCurrency: 'JPY',
          monthlyLimitCents: 100,
          rolloverStartMonth: '2026-05',
        },
        { ...basis, baseCurrency: 'EUR' },
        [{ ...expense('may', 101, '2026-05-05'), currency: 'JPY' }],
        { EUR: 1, JPY: 160 },
        now,
      );

      expect(Object.is(state.rolloverCarryCents, 0)).toBeTrue();
    });
  });
});
