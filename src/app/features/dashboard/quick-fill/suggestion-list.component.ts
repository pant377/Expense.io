import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';

import { formatMoney } from '../../../core/currency/format-money';
import { categoryColor } from '../../../core/expenses/category-color';
import { CategoryIconComponent } from '../../../core/expenses/category-icon.component';
import { ExpenseSuggestion } from '../../../core/expenses/expense-suggestions';
import { LanguageService } from '../../../core/i18n/language.service';

/** Room kept under the list when it is scrolled into view. */
const LIST_END_GAP_PX = 8;

/**
 * The completions shown under a text field while a description is typed. The field stays in
 * charge of focus: it forwards its focus, blur and key presses here, and points its
 * `aria-controls`, `aria-expanded` and `aria-activedescendant` at this list.
 */
@Component({
  selector: 'app-suggestion-list',
  imports: [CategoryIconComponent],
  template: `
    @if (expanded()) {
      <ul class="suggestions" role="listbox" [id]="listId()" [attr.aria-label]="label()">
        @for (suggestion of suggestions(); track suggestion.key; let index = $index) {
          <li
            role="option"
            [id]="optionId(index)"
            [class.is-active]="index === activeIndex()"
            [attr.aria-selected]="index === activeIndex()"
            [style.--cat]="color(suggestion)"
            (mousedown)="$event.preventDefault()"
            (mouseenter)="activeIndex.set(index)"
            (click)="choose(suggestion)"
          >
            <span class="cat-tile cat-tile-sm" aria-hidden="true">
              <app-category-icon [category]="suggestion.category" />
            </span>
            <span class="suggestion-copy">
              <strong>{{ suggestion.description }}</strong>
              <small>{{ details(suggestion) }}</small>
            </span>
            @if (suggestion.amountCents !== null) {
              <span class="suggestion-amount num">{{ money(suggestion) }}</span>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    /* Takes no room in the field; the list floats over what follows it. */
    :host {
      position: relative;
      display: block;
      height: 0;
      margin-top: -0.4rem;
    }

    .suggestions {
      position: absolute;
      top: 0.3rem;
      right: 0;
      left: 0;
      z-index: 5;
      display: grid;
      gap: 2px;
      padding: 0.3rem;
      margin: 0;
      background: var(--surface);
      border: 1px solid var(--line-strong);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-lg);
      list-style: none;
      animation: fade-in var(--duration-fast) ease-out;
    }

    li {
      display: grid;
      min-width: 0;
      grid-template-columns: auto minmax(0, 1fr) auto;
      align-items: center;
      gap: 0.65rem;
      padding: 0.45rem 0.55rem;
      border-radius: var(--radius-md);
      cursor: pointer;
    }

    li.is-active {
      background: var(--hover);
    }

    .suggestion-copy {
      display: grid;
      min-width: 0;
    }

    .suggestion-copy > strong,
    .suggestion-copy > small {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .suggestion-copy > strong {
      font-size: 0.875rem;
      font-weight: 600;
    }

    .suggestion-copy > small {
      color: var(--text-muted);
      font-size: 0.75rem;
    }

    .suggestion-amount {
      color: var(--text-muted);
      font-size: 0.8125rem;
      font-weight: 600;
      white-space: nowrap;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SuggestionListComponent {
  private readonly language = inject(LanguageService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly suggestions = input.required<readonly ExpenseSuggestion[]>();
  /** The text the suggestions were found for. */
  readonly query = input.required<string>();
  readonly listId = input.required<string>();
  readonly label = input.required<string>();

  readonly pick = output<ExpenseSuggestion>();

  readonly activeIndex = signal(-1);
  private readonly focused = signal(false);
  /** The text for which the list was closed; typing something else opens it again. */
  private readonly dismissedQuery = signal<string | null>(null);

  readonly expanded = computed(
    () =>
      this.focused() &&
      this.suggestions().length > 0 &&
      this.dismissedQuery() !== this.query(),
  );
  /** The id of the highlighted option, for the field's `aria-activedescendant`. */
  readonly activeOptionId = computed(() => {
    const index = this.activeIndex();

    return this.expanded() && index >= 0 && index < this.suggestions().length
      ? this.optionId(index)
      : null;
  });

  constructor() {
    effect(() => {
      // A different list starts without a highlighted option.
      this.suggestions();
      this.activeIndex.set(-1);
    });

    effect(() => {
      // Also when the options change: a longer list reaches further down.
      this.suggestions();

      if (this.expanded()) {
        afterNextRender(() => this.revealList(), { injector: this.injector });
      }
    });
  }

  setFocused(focused: boolean): void {
    this.focused.set(focused);
  }

  /** Handles the keys of the text field. Returns after claiming the ones the list uses. */
  handleKeydown(event: KeyboardEvent): void {
    if (!this.expanded()) {
      return;
    }

    const count = this.suggestions().length;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.activeIndex.update((index) => (index + 1) % count);
        this.revealActiveOption();
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.activeIndex.update((index) => (index <= 0 ? count - 1 : index - 1));
        this.revealActiveOption();
        break;
      case 'Enter': {
        const suggestion = this.suggestions()[this.activeIndex()];

        if (suggestion) {
          // The key picks the option instead of submitting the form.
          event.preventDefault();
          this.choose(suggestion);
        }
        break;
      }
      case 'Escape':
        // Closes the list only, not the dialog around the field.
        event.preventDefault();
        event.stopPropagation();
        this.dismissedQuery.set(this.query());
        break;
    }
  }

  choose(suggestion: ExpenseSuggestion): void {
    // The field takes the description, so the list stays closed for that text.
    this.dismissedQuery.set(suggestion.description);
    this.pick.emit(suggestion);
  }

  optionId(index: number): string {
    return `${this.listId()}-option-${index}`;
  }

  /**
   * The list floats over what follows the field, so a scrolling area around it (the body of a
   * dialog) can cut it off. Shows it together with its field, so what is typed stays in view.
   */
  private revealList(): void {
    const list = this.host.nativeElement.querySelector('.suggestions');
    const field = this.host.nativeElement.parentElement;

    if (list && field) {
      revealVertically(
        list,
        field.getBoundingClientRect().top,
        list.getBoundingClientRect().bottom + LIST_END_GAP_PX,
      );
    }
  }

  /** Keeps the option that the arrow keys highlighted in view. */
  private revealActiveOption(): void {
    const option = this.host.nativeElement.querySelectorAll('[role="option"]')[
      this.activeIndex()
    ];

    if (option) {
      const { top, bottom } = option.getBoundingClientRect();

      revealVertically(option, top, bottom);
    }
  }

  color(suggestion: ExpenseSuggestion): string {
    return categoryColor(suggestion.category);
  }

  details(suggestion: ExpenseSuggestion): string {
    const category = this.language.category(suggestion.category);

    return suggestion.paymentMethod
      ? `${category} · ${this.language.paymentMethod(suggestion.paymentMethod)}`
      : category;
  }

  money(suggestion: ExpenseSuggestion): string {
    return formatMoney(
      suggestion.amountCents ?? 0,
      suggestion.currency,
      this.language.locale(),
    );
  }
}

/**
 * Scrolls the closest scrolling ancestor of `element`, and nothing else, just enough to show
 * what lies between `top` and `bottom` (viewport coordinates). The top wins when both do not
 * fit.
 */
function revealVertically(element: Element, top: number, bottom: number): void {
  const scroller = scrollingAncestor(element);

  if (!scroller) {
    return;
  }

  const viewTop = scroller.getBoundingClientRect().top + scroller.clientTop;
  const viewBottom = viewTop + scroller.clientHeight;

  if (bottom > viewBottom) {
    scroller.scrollTop += Math.min(bottom - viewBottom, top - viewTop);
  } else if (top < viewTop) {
    scroller.scrollTop -= viewTop - top;
  }
}

function scrollingAncestor(element: Element): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;

    if (
      (overflow === 'auto' || overflow === 'scroll') &&
      parent.scrollHeight > parent.clientHeight
    ) {
      return parent;
    }
  }

  return null;
}
