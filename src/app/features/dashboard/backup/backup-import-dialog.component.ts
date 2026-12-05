import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  model,
  output,
} from '@angular/core';

import {
  BackupData,
  BackupImportMode,
  countBackupRecords,
  isBackupDataEmpty,
} from '../../../core/backup/backup.model';
import { LanguageService } from '../../../core/i18n/language.service';
import { TranslationKey } from '../../../core/i18n/translations';
import { DismissibleMessageComponent } from '../../../core/messages/dismissible-message.component';
import { DialogFocusDirective } from '../../../core/ui/dialog-focus.directive';
import { IconComponent } from '../../../core/ui/icon.component';

/** A backup file that was read and is waiting for the user to confirm the import. */
export interface BackupImportReview {
  fileName: string;
  data: BackupData;
  /** When the file was exported, as an ISO date, when the file says so. */
  exportedAt: string | null;
  /** Records the file holds that could not be read. */
  skipped: number;
}

interface CountRow {
  label: TranslationKey;
  count: number;
}

/**
 * Shows what a backup file holds and asks how to import it: added to the current data, or
 * in place of it.
 */
@Component({
  selector: 'app-backup-import-dialog',
  imports: [DialogFocusDirective, DismissibleMessageComponent, IconComponent],
  template: `
    <div class="modal-backdrop" (click)="requestClose()">
      <section
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-import-title"
        appDialogFocus
        (click)="$event.stopPropagation()"
      >
        <header class="modal-header">
          <div>
            <p class="eyebrow">{{ t('backup.reviewEyebrow') }}</p>
            <h2 id="backup-import-title" class="modal-title">{{ t('backup.reviewTitle') }}</h2>
            <p class="modal-description file-name">
              {{ review().fileName }}
              @if (exportedOn(); as date) {
                &middot; {{ t('backup.exportedOn', { date }) }}
              }
            </p>
          </div>
          <button
            class="icon-btn"
            type="button"
            [attr.aria-label]="t('common.close')"
            (click)="requestClose()"
          >
            <app-icon name="close" />
          </button>
        </header>

        <div class="modal-body">
          <section class="contents" aria-labelledby="backup-contents-title">
            <h3 id="backup-contents-title" class="field-label">{{ t('backup.contents') }}</h3>
            <dl>
              @for (row of rows(); track row.label) {
                <div>
                  <dt>{{ t(row.label) }}</dt>
                  <dd class="num">{{ row.count }}</dd>
                </div>
              }
              <div>
                <dt>{{ t('backup.countSettings') }}</dt>
                <dd>{{ includesSettings() ? t('backup.included') : t('backup.notIncluded') }}</dd>
              </div>
            </dl>
          </section>

          @if (review().skipped) {
            <p class="notice">{{ t('backup.skipped', { count: review().skipped }) }}</p>
          }

          @if (isEmpty()) {
            <p class="notice">{{ t('backup.emptyFile') }}</p>
          } @else {
            <fieldset class="modes">
              <legend class="field-label">{{ t('backup.mode') }}</legend>
              <label class="mode" [class.is-selected]="mode() === 'merge'">
                <input
                  class="sr-only"
                  type="radio"
                  name="backup-import-mode"
                  data-autofocus
                  [checked]="mode() === 'merge'"
                  [disabled]="busy()"
                  (change)="mode.set('merge')"
                >
                <span class="mode-mark" aria-hidden="true"></span>
                <span class="switch-copy">
                  <strong>{{ t('backup.modeMerge') }}</strong>
                  <small>{{ t('backup.modeMergeDescription') }}</small>
                </span>
              </label>
              <label class="mode is-danger" [class.is-selected]="mode() === 'replace'">
                <input
                  class="sr-only"
                  type="radio"
                  name="backup-import-mode"
                  [checked]="mode() === 'replace'"
                  [disabled]="busy()"
                  (change)="mode.set('replace')"
                >
                <span class="mode-mark" aria-hidden="true"></span>
                <span class="switch-copy">
                  <strong>{{ t('backup.modeReplace') }}</strong>
                  <small>{{ t('backup.modeReplaceDescription') }}</small>
                </span>
              </label>
            </fieldset>
          }

          @if (error()) {
            <app-dismissible-message
              [message]="error()"
              [dismissLabel]="t('common.dismissMessage')"
              (dismissed)="errorDismissed.emit()"
            />
          }
        </div>

        <footer class="modal-footer">
          <button
            class="btn btn-secondary"
            type="button"
            [disabled]="busy()"
            (click)="requestClose()"
          >
            {{ t('common.cancel') }}
          </button>
          <button
            class="btn"
            type="button"
            [class.btn-primary]="mode() === 'merge'"
            [class.btn-danger]="mode() === 'replace'"
            [disabled]="busy() || isEmpty()"
            (click)="confirmed.emit()"
          >
            @if (busy()) {
              <span class="spinner" aria-hidden="true"></span>
            }
            <span>
              {{
                busy()
                  ? t('backup.importing')
                  : mode() === 'replace'
                    ? t('backup.replaceAction')
                    : t('backup.importAction')
              }}
            </span>
          </button>
        </footer>
      </section>
    </div>
  `,
  styles: `
    .file-name {
      overflow-wrap: anywhere;
    }

    .contents {
      display: grid;
      gap: 0.4rem;
    }

    dl {
      display: grid;
      padding: 0.2rem 0.9rem;
      margin: 0;
      background: var(--surface-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
    }

    dl > div {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.55rem 0;
      font-size: 0.875rem;
    }

    dl > div + div {
      border-top: 1px solid var(--line);
    }

    dt {
      color: var(--text-muted);
    }

    dd {
      margin: 0;
      font-weight: 700;
      text-align: right;
    }

    .modes {
      display: grid;
      min-width: 0;
      gap: 0.5rem;
      padding: 0;
      margin: 0;
      border: 0;
    }

    .modes > legend {
      padding: 0;
      margin-bottom: 0.4rem;
    }

    .mode {
      position: relative;
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      padding: 0.8rem 0.9rem;
      background: var(--surface-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      cursor: pointer;
      transition:
        border-color var(--duration-fast) ease,
        background-color var(--duration-fast) ease;
    }

    .mode.is-selected {
      background: var(--primary-soft);
      border-color: var(--primary);
    }

    .mode.is-danger.is-selected {
      background: var(--negative-soft);
      border-color: var(--negative);
    }

    .mode:has(input:focus-visible) {
      outline: 2px solid var(--primary);
      outline-offset: 2px;
    }

    .mode-mark {
      display: grid;
      width: 20px;
      height: 20px;
      flex: none;
      place-items: center;
      margin-top: 0.1rem;
      background: var(--surface);
      border: 1.5px solid var(--line-strong);
      border-radius: 50%;
    }

    .mode.is-selected > .mode-mark {
      border-color: var(--primary);
    }

    .mode.is-selected > .mode-mark::after {
      width: 10px;
      height: 10px;
      background: var(--primary);
      border-radius: 50%;
      content: "";
    }

    .mode.is-danger.is-selected > .mode-mark {
      border-color: var(--negative);
    }

    .mode.is-danger.is-selected > .mode-mark::after {
      background: var(--negative);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackupImportDialogComponent {
  private readonly language = inject(LanguageService);

  readonly review = input.required<BackupImportReview>();
  readonly busy = input(false);
  readonly error = input('');
  readonly mode = model<BackupImportMode>('merge');

  readonly closed = output<void>();
  readonly confirmed = output<void>();
  readonly errorDismissed = output<void>();

  readonly isEmpty = computed(() => isBackupDataEmpty(this.review().data));
  readonly includesSettings = computed(() => {
    const { spendingLimits, balanceBaseline } = this.review().data.settings;

    return spendingLimits !== null || balanceBaseline !== null;
  });
  readonly rows = computed<CountRow[]>(() => {
    const counts = countBackupRecords(this.review().data);

    return [
      { label: 'nav.transactions', count: counts.expenses },
      { label: 'backup.countRecurring', count: counts.recurringExpenses },
      { label: 'piggy.title', count: counts.piggyBanks },
      { label: 'backup.countTemplates', count: counts.templates },
      { label: 'settings.customCategories', count: counts.customCategories },
    ];
  });
  readonly exportedOn = computed(() => {
    const exportedAt = this.review().exportedAt;

    return exportedAt
      ? new Intl.DateTimeFormat(this.language.locale(), { dateStyle: 'long' }).format(
          new Date(exportedAt),
        )
      : '';
  });

  t(key: TranslationKey, parameters: Record<string, string | number> = {}): string {
    return this.language.t(key, parameters);
  }

  requestClose(): void {
    if (!this.busy()) {
      this.closed.emit();
    }
  }
}
