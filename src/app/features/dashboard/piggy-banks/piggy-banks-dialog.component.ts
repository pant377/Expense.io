import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { currencySymbol, formatMoney } from '../../../core/currency/format-money';
import { PaymentMethod, eurosToCents } from '../../../core/expenses/expense.model';
import { formatDateKey } from '../../../core/i18n/date-labels';
import { LanguageService } from '../../../core/i18n/language.service';
import { TranslationKey } from '../../../core/i18n/translations';
import { DismissibleMessageComponent } from '../../../core/messages/dismissible-message.component';
import {
  MAX_PIGGY_BANK_NAME_LENGTH,
  PiggyBank,
  PiggyBankDraft,
  PiggyBankMovement,
  piggyBankProgressPercent,
  piggyBankRemainingCents,
} from '../../../core/piggy-banks/piggy-bank.model';
import { DialogFocusDirective } from '../../../core/ui/dialog-focus.directive';
import { IconComponent } from '../../../core/ui/icon.component';

/** What the dialog shows: the list, or one of its forms. */
export type PiggyBankDialogView =
  | { kind: 'list' }
  | { kind: 'create' }
  | { kind: 'edit' | 'deposit' | 'withdraw'; bankId: string };

export interface PiggyBankUpdateRequest {
  bank: PiggyBank;
  changes: Pick<PiggyBankDraft, 'name' | 'targetCents'>;
}

export interface PiggyBankMoveRequest {
  bank: PiggyBank;
  /** Positive for a deposit, negative for a withdrawal. */
  amountCents: number;
  /** Local `yyyy-mm-dd` day of the movement. */
  date: string;
  /** How the matching transaction was paid, or `null` to record no transaction. */
  paymentMethod: PaymentMethod | null;
}

const RECORD_TRANSACTION_STORAGE_KEY = 'expense-io-piggy-record-transaction';
const SHOWN_MOVEMENTS = 8;

/**
 * The piggy banks dialog: the list with its progress bars, the form that creates or edits a
 * piggy bank, and the form for a deposit or a withdrawal. It only reports what the user
 * asked for; the dashboard saves it and moves `view` back to the list.
 */
@Component({
  selector: 'app-piggy-banks-dialog',
  imports: [
    DialogFocusDirective,
    DismissibleMessageComponent,
    IconComponent,
    ReactiveFormsModule,
  ],
  templateUrl: './piggy-banks-dialog.component.html',
  styleUrl: './piggy-banks-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PiggyBanksDialogComponent {
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly injector = inject(Injector);
  readonly language = inject(LanguageService);

  readonly banks = input.required<readonly PiggyBank[]>();
  /** Everything saved, in the base currency. */
  readonly totalSavedCents = input.required<number>();
  readonly baseCurrency = input.required<string>();
  readonly currencies = input.required<readonly string[]>();
  readonly paymentMethods = input.required<readonly PaymentMethod[]>();
  readonly defaultPaymentMethod = input<PaymentMethod | ''>('');
  readonly maxBanks = input.required<number>();
  /** Today's local `yyyy-mm-dd` day, the default date of a movement. */
  readonly today = input.required<string>();
  readonly busy = input(false);
  readonly error = input('');
  readonly view = model<PiggyBankDialogView>({ kind: 'list' });

  readonly closed = output<void>();
  readonly errorDismissed = output<void>();
  readonly create = output<PiggyBankDraft>();
  readonly update = output<PiggyBankUpdateRequest>();
  readonly remove = output<PiggyBank>();
  readonly move = output<PiggyBankMoveRequest>();

  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');

  readonly maxNameLength = MAX_PIGGY_BANK_NAME_LENGTH;
  readonly limitReached = computed(() => this.banks().length >= this.maxBanks());
  readonly selectedBank = computed(() => {
    const view = this.view();

    return view.kind === 'list' || view.kind === 'create'
      ? null
      : (this.banks().find((bank) => bank.id === view.bankId) ?? null);
  });
  /** The latest movements of the piggy bank being edited, newest first. */
  readonly latestMovements = computed<PiggyBankMovement[]>(() =>
    [...(this.selectedBank()?.movements ?? [])].reverse().slice(0, SHOWN_MOVEMENTS),
  );

  readonly bankForm = this.formBuilder.group({
    name: [
      '',
      [
        Validators.required,
        Validators.pattern(/\S/),
        Validators.maxLength(MAX_PIGGY_BANK_NAME_LENGTH),
      ],
    ],
    target: [
      null as number | null,
      [Validators.min(0.01), Validators.max(1_000_000_000)],
    ],
    currency: ['EUR', Validators.required],
  });

  readonly movementForm = this.formBuilder.group({
    amount: [
      null as number | null,
      [Validators.required, Validators.min(0.01), Validators.max(1_000_000_000)],
    ],
    date: ['', Validators.required],
    recordTransaction: [true],
    paymentMethod: ['' as PaymentMethod | ''],
  });

  constructor() {
    effect(() => {
      const view = this.view();

      // Only a change of view starts a form afresh, not new data arriving behind it.
      untracked(() => this.prepareForm(view));

      const dialog = this.dialog()?.nativeElement;

      if (dialog) {
        afterNextRender(
          () =>
            (
              dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog
            ).focus({ preventScroll: true }),
          { injector: this.injector },
        );
      }
    });
  }

  t(key: TranslationKey, parameters: Record<string, string | number> = {}): string {
    return this.language.t(key, parameters);
  }

  money(amountCents: number, currency: string): string {
    return formatMoney(amountCents, currency, this.language.locale());
  }

  symbol(currency: string): string {
    return currencySymbol(currency);
  }

  progress(bank: PiggyBank): number | null {
    return piggyBankProgressPercent(bank);
  }

  /** What the line under a piggy bank's name says about its goal. */
  goalLabel(bank: PiggyBank): string {
    const percent = piggyBankProgressPercent(bank);
    const remaining = piggyBankRemainingCents(bank);

    if (percent === null || remaining === null) {
      return this.t('piggy.noGoal');
    }

    return remaining === 0
      ? this.t('piggy.goalReached')
      : `${percent}% · ${this.t('piggy.remaining', {
          amount: this.money(remaining, bank.currency),
        })}`;
  }

  movementDate(movement: PiggyBankMovement): string {
    return formatDateKey(movement.date, this.language.locale());
  }

  movementAmount(movement: PiggyBankMovement, bank: PiggyBank): string {
    const sign = movement.amountCents > 0 ? '+' : '−';

    return `${sign}${this.money(Math.abs(movement.amountCents), bank.currency)}`;
  }

  requestClose(): void {
    if (!this.busy()) {
      this.closed.emit();
    }
  }

  showList(): void {
    if (!this.busy()) {
      this.view.set({ kind: 'list' });
    }
  }

  openCreate(): void {
    if (!this.limitReached()) {
      this.view.set({ kind: 'create' });
    }
  }

  open(kind: 'edit' | 'deposit' | 'withdraw', bank: PiggyBank): void {
    this.view.set({ kind, bankId: bank.id });
  }

  submitBank(): void {
    if (this.bankForm.invalid) {
      this.bankForm.markAllAsTouched();
      return;
    }

    const view = this.view();
    const bank = this.selectedBank();
    const { name, target, currency } = this.bankForm.getRawValue();
    const draft: PiggyBankDraft = {
      name: name.trim(),
      targetCents: target === null ? null : eurosToCents(target),
      currency,
    };

    if (view.kind === 'create') {
      this.create.emit(draft);
    } else if (view.kind === 'edit' && bank) {
      this.update.emit({
        bank,
        changes: { name: draft.name, targetCents: draft.targetCents },
      });
    }
  }

  /** Whether the withdrawal that is being entered asks for more than what is saved. */
  exceedsSaved(): boolean {
    const bank = this.selectedBank();
    const amount = this.movementForm.controls.amount.value;

    return (
      this.view().kind === 'withdraw' &&
      bank !== null &&
      amount !== null &&
      amount > 0 &&
      eurosToCents(amount) > bank.savedCents
    );
  }

  /** A transaction can only be recorded once it says how it was paid. */
  missingPaymentMethod(): boolean {
    const { recordTransaction, paymentMethod } = this.movementForm.getRawValue();

    return recordTransaction && !paymentMethod;
  }

  submitMovement(): void {
    const view = this.view();
    const bank = this.selectedBank();

    if (!bank || (view.kind !== 'deposit' && view.kind !== 'withdraw')) {
      return;
    }

    const { amount, date, recordTransaction, paymentMethod } =
      this.movementForm.getRawValue();

    if (
      this.movementForm.invalid ||
      amount === null ||
      this.exceedsSaved() ||
      this.missingPaymentMethod()
    ) {
      this.movementForm.markAllAsTouched();
      return;
    }

    const amountCents = eurosToCents(amount);

    this.rememberRecordTransaction(recordTransaction);
    this.move.emit({
      bank,
      amountCents: view.kind === 'deposit' ? amountCents : -amountCents,
      date,
      paymentMethod: recordTransaction && paymentMethod ? paymentMethod : null,
    });
  }

  private prepareForm(view: PiggyBankDialogView): void {
    if (view.kind === 'create') {
      this.bankForm.controls.currency.enable();
      this.bankForm.reset({
        name: '',
        target: null,
        currency: this.baseCurrency() || 'EUR',
      });
    } else if (view.kind === 'edit') {
      const bank = this.selectedBank();

      // What is saved is counted in the currency the piggy bank was created with.
      this.bankForm.controls.currency.disable();
      this.bankForm.reset({
        name: bank?.name ?? '',
        target: bank?.targetCents ? bank.targetCents / 100 : null,
        currency: bank?.currency ?? 'EUR',
      });
    } else if (view.kind === 'deposit' || view.kind === 'withdraw') {
      this.movementForm.reset({
        amount: null,
        date: this.today(),
        recordTransaction: this.rememberedRecordTransaction(),
        paymentMethod: this.defaultPaymentMethod(),
      });
    }
  }

  private rememberedRecordTransaction(): boolean {
    try {
      return window.localStorage.getItem(RECORD_TRANSACTION_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  }

  private rememberRecordTransaction(record: boolean): void {
    try {
      window.localStorage.setItem(RECORD_TRANSACTION_STORAGE_KEY, record ? '1' : '0');
    } catch {
      // The switch simply starts switched on next time.
    }
  }
}
