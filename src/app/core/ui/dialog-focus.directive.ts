import {
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  inject,
} from '@angular/core';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Keyboard focus management for modal dialogs and sheets.
 *
 * Moves focus into the dialog when it opens (to a `[data-autofocus]` descendant when one
 * exists), keeps Tab navigation inside it, and returns focus to the element that opened it
 * when the dialog closes.
 */
@Directive({
  selector: '[appDialogFocus]',
  host: {
    tabindex: '-1',
    '(keydown)': 'trapTab($event)',
  },
})
export class DialogFocusDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly previouslyFocused =
    typeof document === 'undefined' ? null : document.activeElement;

  constructor() {
    afterNextRender(() => {
      const target =
        this.host.querySelector<HTMLElement>('[data-autofocus]') ?? this.host;

      target.focus({ preventScroll: true });
    });

    inject(DestroyRef).onDestroy(() => {
      if (
        this.previouslyFocused instanceof HTMLElement &&
        this.previouslyFocused.isConnected
      ) {
        this.previouslyFocused.focus({ preventScroll: true });
      }
    });
  }

  trapTab(event: KeyboardEvent): void {
    if (event.key !== 'Tab') {
      return;
    }

    const focusable = [
      ...this.host.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ].filter((element) => element.getClientRects().length > 0);

    if (!focusable.length) {
      event.preventDefault();
      this.host.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (event.shiftKey && (active === first || active === this.host)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
