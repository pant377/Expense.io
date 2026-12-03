import { ChangeDetectionStrategy, Component, inject } from '@angular/core';

import { LanguageService } from './language.service';

@Component({
  selector: 'app-language-toggle',
  template: `
    <button
      class="language-toggle"
      type="button"
      [attr.aria-label]="language.t('language.switch')"
      [attr.title]="language.t('language.switch')"
      (click)="language.toggle()"
    >
      {{ language.current() === 'en' ? 'ΕΛ' : 'EN' }}
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LanguageToggleComponent {
  readonly language = inject(LanguageService);
}
