import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  booleanAttribute,
  computed,
  inject,
  input,
  output,
} from '@angular/core';

import { categoryColor } from '../../../core/expenses/category-color';
import { CategoryIconComponent } from '../../../core/expenses/category-icon.component';
import { Expense } from '../../../core/expenses/expense.model';
import { LanguageService } from '../../../core/i18n/language.service';
import { IconComponent } from '../../../core/ui/icon.component';

/**
 * One transaction in a list. Interactive rows open the transaction when pressed and reveal
 * edit and delete shortcuts on devices that can hover.
 */
@Component({
  selector: 'app-transaction-row',
  imports: [
    CategoryIconComponent,
    CurrencyPipe,
    DatePipe,
    IconComponent,
    NgTemplateOutlet,
  ],
  templateUrl: './transaction-row.component.html',
  styleUrl: './transaction-row.component.css',
  host: {
    '[class.is-interactive]': 'interactive()',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TransactionRowComponent {
  readonly language = inject(LanguageService);

  readonly expense = input.required<Expense>();
  readonly photoUrl = input('');
  readonly interactive = input(false, { transform: booleanAttribute });
  readonly showDate = input(false, { transform: booleanAttribute });

  readonly edit = output<void>();
  readonly remove = output<void>();

  readonly isIncome = computed(() => this.expense().transactionType === 'income');
  readonly color = computed(() => categoryColor(this.expense().category));
  readonly categoryLabel = computed(() =>
    this.language.category(this.expense().category),
  );
  readonly paymentLabel = computed(() =>
    this.language.paymentMethod(this.expense().paymentMethod),
  );
  readonly occurredAt = computed(() => this.expense().occurredAt.toDate());
}
