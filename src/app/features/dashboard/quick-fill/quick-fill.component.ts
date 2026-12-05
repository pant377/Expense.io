import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import { formatMoney } from '../../../core/currency/format-money';
import { categoryColor } from '../../../core/expenses/category-color';
import { CategoryIconComponent } from '../../../core/expenses/category-icon.component';
import { ExpenseSuggestion } from '../../../core/expenses/expense-suggestions';
import { LanguageService } from '../../../core/i18n/language.service';
import { IconComponent } from '../../../core/ui/icon.component';

/**
 * One-tap choices at the top of the new-transaction form: the pinned templates and the
 * transactions that are entered again and again. Picking one fills in the form.
 */
@Component({
  selector: 'app-quick-fill',
  imports: [CategoryIconComponent, IconComponent],
  template: `
    @if (suggestions().length) {
      <span class="field-label" aria-hidden="true">{{ language.t('quickFill.title') }}</span>
      <div class="quick-fill-list" role="group" [attr.aria-label]="language.t('quickFill.aria')">
        @for (suggestion of suggestions(); track suggestion.key) {
          <button
            class="chip"
            type="button"
            [style.--cat]="color(suggestion)"
            [attr.title]="hint(suggestion)"
            (click)="pick.emit(suggestion)"
          >
            <span class="chip-icon" aria-hidden="true">
              <app-category-icon [category]="suggestion.category" />
            </span>
            <span class="chip-label">{{ suggestion.description }}</span>
            @if (suggestion.amountCents !== null) {
              <span class="quick-amount num">{{ money(suggestion) }}</span>
            }
            @if (suggestion.templateId) {
              <app-icon class="quick-pin" name="bookmark" />
            }
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      min-width: 0;
      gap: 0.4rem;
    }

    /* Phones scroll the choices sideways so they never push the form down. */
    .quick-fill-list {
      display: flex;
      min-width: 0;
      gap: 0.45rem;
      padding-bottom: 0.15rem;
      overflow-x: auto;
      scrollbar-width: none;
      overscroll-behavior-x: contain;
    }

    .quick-fill-list::-webkit-scrollbar {
      display: none;
    }

    .chip {
      max-width: 16rem;
      flex: none;
    }

    .quick-amount {
      color: var(--text-muted);
      font-weight: 500;
    }

    .quick-pin {
      width: 0.85rem;
      height: 0.85rem;
      color: var(--accent-strong);
    }

    @media (min-width: 641px) {
      .quick-fill-list {
        flex-wrap: wrap;
        padding-bottom: 0;
        overflow-x: visible;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickFillComponent {
  readonly language = inject(LanguageService);

  readonly suggestions = input.required<readonly ExpenseSuggestion[]>();

  readonly pick = output<ExpenseSuggestion>();

  color(suggestion: ExpenseSuggestion): string {
    return categoryColor(suggestion.category);
  }

  money(suggestion: ExpenseSuggestion): string {
    return formatMoney(
      suggestion.amountCents ?? 0,
      suggestion.currency,
      this.language.locale(),
    );
  }

  hint(suggestion: ExpenseSuggestion): string {
    return suggestion.templateId
      ? this.language.t('quickFill.pinned')
      : this.language.t('quickFill.frequent', { count: suggestion.count });
  }
}
