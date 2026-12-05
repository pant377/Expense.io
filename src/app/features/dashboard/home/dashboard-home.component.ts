import { CurrencyPipe, DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';

import { BalanceBaseline } from '../../../core/balance/balance-baseline.model';
import { formatMoney } from '../../../core/currency/format-money';
import { categoryColor } from '../../../core/expenses/category-color';
import { CategoryIconComponent } from '../../../core/expenses/category-icon.component';
import { buildChartScale, chartBarPercent } from '../../../core/expenses/chart-scale';
import { ExpenseAnalytics } from '../../../core/expenses/expense-analytics';
import { calendarDayDifference } from '../../../core/expenses/expense-groups';
import {
  Expense,
  ExpenseCategory,
  TransactionType,
} from '../../../core/expenses/expense.model';
import { RecurringExpenseSchedule } from '../../../core/expenses/recurring-expense.model';
import { formatDateKey } from '../../../core/i18n/date-labels';
import { LanguageService } from '../../../core/i18n/language.service';
import { TranslationKey } from '../../../core/i18n/translations';
import {
  SpendingLimitStatus,
  SpendingLimitSummary,
  SpendingLimits,
} from '../../../core/limits/spending-limit.model';
import {
  PiggyBank,
  piggyBankProgressPercent,
} from '../../../core/piggy-banks/piggy-bank.model';
import { IconComponent } from '../../../core/ui/icon.component';
import { DashboardView } from '../dashboard-view';
import { TransactionRowComponent } from '../transaction-row/transaction-row.component';

/** The slice of the dashboard view model that the overview needs. */
export interface DashboardHomeData {
  user: { displayName: string | null; email: string | null };
  expenses: Expense[];
  limits: SpendingLimits;
  limitSummary: SpendingLimitSummary;
  balanceBaseline: BalanceBaseline;
  estimatedBalanceCents: number | null;
  totalIncomeCents: number;
  totalExpenseCents: number;
  monthIncomeCents: number;
  monthExpenseCents: number;
  monthBalanceCents: number;
  /** Spending analytics of the current calendar month. */
  overview: ExpenseAnalytics;
  recentExpenses: Expense[];
  upcomingSchedules: RecurringExpenseSchedule[];
  piggyBanks: PiggyBank[];
  /** Everything saved in the piggy banks, in the base currency. */
  piggySavedCents: number;
}

interface LimitGauge {
  key: 'daily' | 'monthly';
  label: TranslationKey;
  status: SpendingLimitStatus | null;
}

interface PiggyBankPreview {
  bank: PiggyBank;
  /** Progress towards the goal, or `null` without a goal. */
  percent: number | null;
}

/** The overview shows the first piggy banks; the rest are a tap away. */
const PIGGY_BANK_PREVIEW_COUNT = 3;

@Component({
  selector: 'app-dashboard-home',
  imports: [
    CategoryIconComponent,
    CurrencyPipe,
    DatePipe,
    IconComponent,
    TransactionRowComponent,
  ],
  templateUrl: './dashboard-home.component.html',
  styleUrl: './dashboard-home.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardHomeComponent {
  readonly language = inject(LanguageService);

  readonly data = input.required<DashboardHomeData>();

  readonly compose = output<TransactionType>();
  readonly navigate = output<DashboardView>();
  readonly edit = output<Expense>();
  readonly remove = output<Expense>();
  readonly importPdf = output<void>();
  readonly manageRecurring = output<void>();
  readonly managePiggyBanks = output<void>();
  readonly newPiggyBank = output<void>();
  readonly depositToPiggyBank = output<PiggyBank>();
  readonly editBalance = output<void>();
  readonly editLimits = output<void>();

  readonly today = new Date();
  readonly todayIndex = this.today.getDate() - 1;

  readonly currency = computed(() => this.data().limits.baseCurrency || 'EUR');
  readonly firstName = computed(
    () =>
      this.data().user.displayName?.trim().split(/\s+/u)[0] ||
      this.t('dashboard.there'),
  );
  readonly spentPercent = computed(() => {
    const { monthIncomeCents, monthExpenseCents } = this.data();

    return monthIncomeCents > 0
      ? Math.round((monthExpenseCents / monthIncomeCents) * 100)
      : null;
  });
  readonly spentWidth = computed(() =>
    Math.min(Math.max(this.spentPercent() ?? 0, 0), 100),
  );
  readonly spentLabel = computed(() => {
    const percent = this.spentPercent();

    return percent === null
      ? this.t('home.noIncomeYet')
      : this.t('home.spentOfIncome', { percent });
  });
  readonly overviewScale = computed(() =>
    buildChartScale(this.data().overview.points.map((point) => point.amountCents)),
  );
  readonly topCategories = computed(() => this.data().overview.categories.slice(0, 4));
  readonly gauges = computed<LimitGauge[]>(() => [
    { key: 'daily', label: 'limits.today', status: this.data().limitSummary.daily },
    {
      key: 'monthly',
      label: 'limits.thisMonth',
      status: this.data().limitSummary.monthly,
    },
  ]);
  readonly baselineDate = computed(() =>
    formatDateKey(this.data().balanceBaseline.effectiveDate, this.language.locale()),
  );
  readonly piggyBankPreview = computed<PiggyBankPreview[]>(() =>
    this.data()
      .piggyBanks.slice(0, PIGGY_BANK_PREVIEW_COUNT)
      .map((bank) => ({ bank, percent: piggyBankProgressPercent(bank) })),
  );
  readonly hiddenPiggyBanks = computed(() =>
    Math.max(this.data().piggyBanks.length - PIGGY_BANK_PREVIEW_COUNT, 0),
  );

  t(key: TranslationKey, parameters: Record<string, string | number> = {}): string {
    return this.language.t(key, parameters);
  }

  money(amountCents: number, digits = '1.2-2'): string {
    return formatMoney(amountCents, this.currency(), this.language.locale(), digits);
  }

  /** A piggy bank keeps its own currency, which may differ from the base currency. */
  piggyMoney(amountCents: number, bank: PiggyBank): string {
    return formatMoney(amountCents, bank.currency, this.language.locale(), '1.2-2');
  }

  /** What rollover added to or took off this limit; empty when nothing was carried. */
  carryNote(status: SpendingLimitStatus): string {
    if (status.carryCents === 0) {
      return '';
    }

    return this.t(
      status.carryCents > 0 ? 'home.limitCarrySurplus' : 'home.limitCarryDeficit',
      { amount: this.money(Math.abs(status.carryCents)) },
    );
  }

  barPercent(amountCents: number): number {
    return chartBarPercent(amountCents, this.overviewScale(), 4);
  }

  categoryColor(category: ExpenseCategory): string {
    return categoryColor(category);
  }

  categoryLabel(category: ExpenseCategory): string {
    return this.language.category(category);
  }

  /** Clamped so the ring never draws more than a full circle. */
  ringPercent(status: SpendingLimitStatus): number {
    return Math.min(Math.max(status.usedPercent, 0), 100);
  }

  dueLabel(schedule: RecurringExpenseSchedule): string {
    const days = calendarDayDifference(
      new Date(),
      schedule.nextOccurrenceAt.toDate(),
    );

    if (days <= 0) {
      return this.t('date.today');
    }

    return days === 1 ? this.t('date.tomorrow') : this.t('date.inDays', { count: days });
  }
}
