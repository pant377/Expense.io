import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';

import { formatMoney } from '../../../core/currency/format-money';
import { categoryColor } from '../../../core/expenses/category-color';
import { CategoryIconComponent } from '../../../core/expenses/category-icon.component';
import { ExpenseSuggestion } from '../../../core/expenses/expense-suggestions';
import {
  ExpenseCategory,
  PaymentMethod,
  TransactionType,
} from '../../../core/expenses/expense.model';
import { TransactionTemplate } from '../../../core/expenses/transaction-template.model';
import { LanguageService } from '../../../core/i18n/language.service';
import { TranslationKey } from '../../../core/i18n/translations';
import { IconComponent } from '../../../core/ui/icon.component';

/** What a template and a suggestion from the history have in common on screen. */
interface TemplateLine {
  description: string;
  amountCents: number | null;
  category: ExpenseCategory;
  transactionType: TransactionType;
  paymentMethod: PaymentMethod | null;
  currency: string;
}

/**
 * The body of the quick-fill templates card in Settings: the saved templates, and the
 * transactions from the history that could become one.
 */
@Component({
  selector: 'app-template-settings',
  imports: [CategoryIconComponent, IconComponent],
  template: `
    @if (templates().length) {
      <ul class="template-list">
        @for (template of templates(); track template.id) {
          <li [style.--cat]="color(template)">
            <span class="cat-tile cat-tile-sm" aria-hidden="true">
              <app-category-icon [category]="template.category" />
            </span>
            <span class="template-copy">
              <strong>{{ template.description }}</strong>
              <small>{{ details(template) }}</small>
            </span>
            <span
              class="template-amount num"
              [class.text-positive]="template.transactionType === 'income'"
              [class.is-open]="template.amountCents === null"
            >
              {{ amount(template) }}
            </span>
            <button
              class="icon-btn icon-btn-sm icon-btn-danger"
              type="button"
              [disabled]="busy()"
              [attr.aria-label]="t('templates.removeAria', { description: template.description })"
              [attr.title]="t('recurring.remove')"
              (click)="remove.emit(template)"
            >
              <app-icon name="close" />
            </button>
          </li>
        }
      </ul>
    } @else {
      <p class="template-empty">
        {{ candidates().length ? t('templates.empty') : t('templates.emptyNoHistory') }}
      </p>
    }

    @if (limitReached()) {
      <p class="field-hint">{{ t('templates.limit', { count: limit() }) }}</p>
    }

    @if (candidates().length) {
      <div class="template-history">
        <div>
          <h3>{{ t('templates.fromHistory') }}</h3>
          <p class="field-hint">{{ t('templates.fromHistoryDescription') }}</p>
        </div>
        <ul class="template-list">
          @for (suggestion of candidates(); track suggestion.key) {
            <li [style.--cat]="color(suggestion)">
              <span class="cat-tile cat-tile-sm" aria-hidden="true">
                <app-category-icon [category]="suggestion.category" />
              </span>
              <span class="template-copy">
                <strong>{{ suggestion.description }}</strong>
                <small>
                  {{ details(suggestion) }} &middot;
                  {{ t('templates.timesEntered', { count: suggestion.count }) }}
                </small>
              </span>
              <span
                class="template-amount num"
                [class.text-positive]="suggestion.transactionType === 'income'"
                [class.is-open]="suggestion.amountCents === null"
              >
                {{ amount(suggestion) }}
              </span>
              <button
                class="btn btn-soft btn-sm"
                type="button"
                [disabled]="busy() || limitReached()"
                [attr.aria-label]="t('templates.pinAria', { description: suggestion.description })"
                (click)="pin.emit(suggestion)"
              >
                <app-icon name="bookmark" />
                <span>{{ t('templates.pin') }}</span>
              </button>
            </li>
          }
        </ul>
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      min-width: 0;
      gap: 0.9rem;
      container-type: inline-size;
    }

    .template-list {
      display: grid;
      gap: 0.15rem;
      padding: 0;
      margin: 0;
      list-style: none;
    }

    .template-list > li {
      display: grid;
      min-width: 0;
      grid-template-columns: auto minmax(0, 1fr) auto auto;
      align-items: center;
      gap: 0.75rem;
      padding: 0.45rem 0;
    }

    .template-list > li + li {
      border-top: 1px solid var(--line);
    }

    .template-copy {
      display: grid;
      min-width: 0;
    }

    .template-copy > strong,
    .template-copy > small {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .template-copy > strong {
      font-size: 0.875rem;
      font-weight: 600;
    }

    .template-copy > small {
      color: var(--text-muted);
      font-size: 0.78rem;
    }

    .template-amount {
      font-size: 0.875rem;
      font-weight: 700;
      white-space: nowrap;
    }

    .template-amount.is-open {
      color: var(--text-muted);
      font-size: 0.78rem;
      font-weight: 500;
    }

    .template-empty {
      color: var(--text-muted);
      font-size: 0.875rem;
      line-height: 1.5;
    }

    .template-history {
      display: grid;
      gap: 0.5rem;
      padding-top: 0.9rem;
      border-top: 1px solid var(--line);
    }

    .template-history h3 {
      font-family: var(--font-sans);
      font-size: 0.875rem;
      font-weight: 700;
    }

    /* Narrow cards move the amount under the description to keep the button reachable. */
    @container (max-width: 420px) {
      .template-list > li {
        grid-template-columns: auto minmax(0, 1fr) auto;
      }

      .template-amount {
        grid-column: 2;
        grid-row: 2;
        margin-top: -0.35rem;
      }

      .template-list > li > :last-child {
        grid-column: 3;
        grid-row: 1 / span 2;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TemplateSettingsComponent {
  private readonly language = inject(LanguageService);

  readonly templates = input.required<readonly TransactionTemplate[]>();
  /** Frequent transactions from the history that are not templates yet. */
  readonly candidates = input.required<readonly ExpenseSuggestion[]>();
  readonly limit = input.required<number>();
  readonly busy = input(false);

  readonly pin = output<ExpenseSuggestion>();
  readonly remove = output<TransactionTemplate>();

  readonly limitReached = computed(() => this.templates().length >= this.limit());

  t(key: TranslationKey, parameters: Record<string, string | number> = {}): string {
    return this.language.t(key, parameters);
  }

  color(line: TemplateLine): string {
    return categoryColor(line.category);
  }

  details(line: TemplateLine): string {
    const category = this.language.category(line.category);

    return line.paymentMethod
      ? `${category} · ${this.language.paymentMethod(line.paymentMethod)}`
      : category;
  }

  amount(line: TemplateLine): string {
    if (line.amountCents === null) {
      return this.t('templates.anyAmount');
    }

    const sign = line.transactionType === 'income' ? '+' : '−';

    return `${sign}${formatMoney(line.amountCents, line.currency, this.language.locale())}`;
  }
}
