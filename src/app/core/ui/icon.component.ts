import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'alert'
  | 'arrow-down-left'
  | 'arrow-right'
  | 'arrow-up-right'
  | 'bank'
  | 'bookmark'
  | 'calendar'
  | 'camera'
  | 'card'
  | 'cash'
  | 'chart'
  | 'check'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'close'
  | 'download'
  | 'edit'
  | 'eye'
  | 'eye-off'
  | 'file-import'
  | 'filter'
  | 'globe'
  | 'home'
  | 'info'
  | 'logout'
  | 'minus'
  | 'moon'
  | 'pause'
  | 'piggy-bank'
  | 'play'
  | 'plus'
  | 'repeat'
  | 'search'
  | 'settings'
  | 'shield'
  | 'sun'
  | 'target'
  | 'transactions'
  | 'trash'
  | 'trend-down'
  | 'trend-up'
  | 'upload'
  | 'user'
  | 'wallet'
  | 'zap';

@Component({
  selector: 'app-icon',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      @switch (name()) {
        @case ('alert') {
          <path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z"></path>
          <path d="M12 9v4M12 17h.01"></path>
        }
        @case ('arrow-down-left') {
          <path d="M17 7 7 17"></path>
          <path d="M16 17H7V8"></path>
        }
        @case ('arrow-right') {
          <path d="M5 12h14"></path>
          <path d="m13 6 6 6-6 6"></path>
        }
        @case ('arrow-up-right') {
          <path d="M7 17 17 7"></path>
          <path d="M8 7h9v9"></path>
        }
        @case ('bank') {
          <path d="M3 21h18M6 17v-6M10 17v-6M14 17v-6M18 17v-6"></path>
          <path d="m12 3 9 5H3Z"></path>
        }
        @case ('bookmark') {
          <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"></path>
        }
        @case ('calendar') {
          <rect x="3" y="4" width="18" height="17" rx="2.5"></rect>
          <path d="M16 2v4M8 2v4M3 10h18"></path>
        }
        @case ('camera') {
          <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"></path>
          <circle cx="12" cy="13" r="3.2"></circle>
        }
        @case ('card') {
          <rect x="2" y="5" width="20" height="14" rx="2.5"></rect>
          <path d="M2 10h20M6 15h3"></path>
        }
        @case ('cash') {
          <rect x="2" y="6" width="20" height="12" rx="2.5"></rect>
          <circle cx="12" cy="12" r="2.4"></circle>
          <path d="M6 12h.01M18 12h.01"></path>
        }
        @case ('chart') {
          <path d="M3 3v16a2 2 0 0 0 2 2h16"></path>
          <path d="M8 17v-4M13 17V6M18 17v-7"></path>
        }
        @case ('check') {
          <path d="M20 6 9 17l-5-5"></path>
        }
        @case ('chevron-down') {
          <path d="m6 9 6 6 6-6"></path>
        }
        @case ('chevron-left') {
          <path d="m15 18-6-6 6-6"></path>
        }
        @case ('chevron-right') {
          <path d="m9 18 6-6-6-6"></path>
        }
        @case ('close') {
          <path d="M18 6 6 18M6 6l12 12"></path>
        }
        @case ('download') {
          <path d="M12 3v12"></path>
          <path d="m7 10 5 5 5-5"></path>
          <path d="M5 21h14"></path>
        }
        @case ('edit') {
          <path d="M12 20h9"></path>
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path>
        }
        @case ('eye') {
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        }
        @case ('eye-off') {
          <path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3 3.9"></path>
          <path d="M6.6 6.6A17.3 17.3 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"></path>
          <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"></path>
        }
        @case ('file-import') {
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"></path>
          <path d="M14 2v6h6M12 18v-6"></path>
          <path d="m9 15 3 3 3-3"></path>
        }
        @case ('filter') {
          <path d="M3 6h18M7 12h10M10 18h4"></path>
        }
        @case ('globe') {
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M3 12h18"></path>
          <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"></path>
        }
        @case ('home') {
          <path d="m3 10.5 9-7.5 9 7.5"></path>
          <path d="M5 9.5V19a2 2 0 0 0 2 2h3v-6h4v6h3a2 2 0 0 0 2-2V9.5"></path>
        }
        @case ('info') {
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 16v-4M12 8h.01"></path>
        }
        @case ('logout') {
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path>
          <path d="m10 17 5-5-5-5"></path>
          <path d="M15 12H3"></path>
        }
        @case ('minus') {
          <path d="M5 12h14"></path>
        }
        @case ('moon') {
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>
        }
        @case ('pause') {
          <rect x="6" y="5" width="4" height="14" rx="1"></rect>
          <rect x="14" y="5" width="4" height="14" rx="1"></rect>
        }
        @case ('piggy-bank') {
          <path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2Z"></path>
          <path d="M2 9v1a2 2 0 0 0 2 2h1M16 11h.01"></path>
        }
        @case ('play') {
          <path d="m7 4 12 8-12 8Z"></path>
        }
        @case ('plus') {
          <path d="M12 5v14M5 12h14"></path>
        }
        @case ('repeat') {
          <path d="m17 2 4 4-4 4"></path>
          <path d="M3 11v-1a4 4 0 0 1 4-4h14"></path>
          <path d="m7 22-4-4 4-4"></path>
          <path d="M21 13v1a4 4 0 0 1-4 4H3"></path>
        }
        @case ('search') {
          <circle cx="11" cy="11" r="7"></circle>
          <path d="m20 20-3.6-3.6"></path>
        }
        @case ('settings') {
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.09a2 2 0 0 1 1 1.74v.5a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z"></path>
          <circle cx="12" cy="12" r="3"></circle>
        }
        @case ('shield') {
          <path d="M20 13c0 5-3.5 7.5-7.7 9a1 1 0 0 1-.6 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.2-2.7a1.2 1.2 0 0 1 1.6 0C14.5 3.8 17 5 19 5a1 1 0 0 1 1 1Z"></path>
          <path d="m9 12 2 2 4-4"></path>
        }
        @case ('sun') {
          <circle cx="12" cy="12" r="4"></circle>
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"></path>
        }
        @case ('target') {
          <circle cx="12" cy="12" r="9"></circle>
          <circle cx="12" cy="12" r="5"></circle>
          <circle cx="12" cy="12" r="1"></circle>
        }
        @case ('transactions') {
          <path d="m8 3-4 4 4 4"></path>
          <path d="M4 7h16"></path>
          <path d="m16 21 4-4-4-4"></path>
          <path d="M20 17H4"></path>
        }
        @case ('trash') {
          <path d="M3 6h18M8 6V4h8v2"></path>
          <path d="m6 6 1 15h10l1-15"></path>
          <path d="M10 11v6M14 11v6"></path>
        }
        @case ('trend-down') {
          <path d="m3 7 6 6 4-4 8 8"></path>
          <path d="M15 17h6v-6"></path>
        }
        @case ('trend-up') {
          <path d="m3 17 6-6 4 4 8-8"></path>
          <path d="M15 7h6v6"></path>
        }
        @case ('upload') {
          <path d="M12 15V3"></path>
          <path d="m7 8 5-5 5 5"></path>
          <path d="M5 21h14"></path>
        }
        @case ('user') {
          <path d="M20 21a8 8 0 0 0-16 0"></path>
          <circle cx="12" cy="7" r="4"></circle>
        }
        @case ('wallet') {
          <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v3"></path>
          <path d="M3 5v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3"></path>
          <path d="M21 12h-4a2 2 0 0 0 0 4h4Z"></path>
        }
        @case ('zap') {
          <path d="M13 2 4 14h7l-1 8 9-12h-7Z"></path>
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: inline-grid;
      width: 1.25rem;
      height: 1.25rem;
      flex: none;
      place-items: center;
    }

    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: currentColor;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 1.9;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconComponent {
  readonly name = input.required<IconName>();
}
