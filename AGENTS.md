# Expense.io Agent Guide

Use this file as the first map of the repository. Read the files relevant to a task before
editing; keep changes focused and follow the existing standalone Angular patterns.

## Project Summary

Expense.io is a private expense tracker built with Angular 20, TypeScript, Firebase
Authentication, Cloud Firestore, and Firebase Hosting.

Key behavior:

- Email/password and Google authentication
- Per-user expenses, income, recurring transactions, and spending limits
- A monthly limit that can roll over: what is left, or overspent, moves into the next month
- Piggy banks (savings goals), quick-fill templates and suggestions from past transactions
- Use without an account: a guest's data stays in the browser and can move into an account
- Export of everything to a JSON backup, and import of a backup
- English and Greek UI
- Light and dark themes
- Firebase Auth and Firestore emulator support

## Quick Start

Requirements:

- Node.js 20.19+ or 22.12+
- Java 21+ when running the Firestore emulator

Install dependencies:

```bash
npm ci
```

For development against a real Firebase project, copy `.env.example` to `.env`, fill in
all six `FIREBASE_*` values, and run:

```bash
npm start
```

For local emulators, use two terminals:

```bash
npm run firebase:emulators
npm run start:emulators
```

The application runs at `http://localhost:4200`; the Emulator Suite UI runs at
`http://localhost:4000`.

With the emulators running, `npm run firebase:seed-emulators` creates two emulator-only demo
accounts (one with two years of data, one empty). Their sign-in details are at the top of
`scripts/seed-emulator-demo.mjs`.

## Verification Commands

Run the checks that match the change:

```bash
npm test
npm run build
npm run build:emulators
```

- `npm test` uses `environment.emulator.ts` and does not require `.env`.
- `npm run build` is a production build and generates Firebase config from `.env`.
- `npm run build:emulators` is useful when no real Firebase config is available.
- `npm run firebase:deploy` builds, verifies the production project ID, and deploys.
- `npm run firebase:deploy:hosting` deploys the web app only. A change to `firestore.rules` or
  `functions/` is not live until `npm run firebase:deploy` runs, and a web app that writes a
  field or a path the deployed rules do not know gets `permission-denied`.
- `npm --prefix functions run build` type-checks the Cloud Function.

## Repository Map

### Application shell

- `src/main.ts`: bootstraps the standalone Angular application.
- `src/app/app.config.ts`: global providers and Greek locale registration.
- `src/app/app.routes.ts`: lazy routes and authentication guards. One matcher route serves
  `/`, `/transactions`, `/analytics`, and `/settings`.
- `src/app/app.component.*`: root router outlet and theme initialization.

### Feature UI

- `src/app/features/auth/`: sign-in, registration, Google auth, password reset, and the way
  into the app without an account.
- `src/app/features/about/`: public page about the project.
- `src/app/features/dashboard/`: the application itself, for an account or a guest.
  - `dashboard.component.*`: shell (sidebar, mobile tab bar), the Transactions, Analytics, and
    Settings views, most dialogs, and all feature orchestration and stored state.
  - `dashboard-view.ts`: the view names, their URL paths, and the route matcher.
  - `home/`: presentational Home view. It receives the view model and emits user intents.
  - `transaction-row/`: presentational row shared by every transaction list.
  - `piggy-banks/`: the piggy banks dialog: the list, the create/edit form, and the deposit
    or withdrawal form. It reports what the user asked for; the dashboard saves it.
  - `quick-fill/`: the one-tap chips and the description completions of the new-transaction
    form.
  - `templates/`: the Settings list of pinned quick-fill templates.
  - `backup/`: the dialog that reviews a backup file before it is imported.

The dashboard has four views (`home`, `activity`, `analytics`, `settings`). Switching views is a
router navigation that reuses the dashboard component, so its live streams stay subscribed.
Wide screens navigate with the sidebar; screens below 1024px use the bottom tab bar, whose
central button opens the new-transaction sheet.

The dashboard component is still large. Keep a tightly scoped UI change in its component,
template, and stylesheet. Put reusable calculations or data transformations in a focused pure
helper under `core` and cover them with a nearby spec. Prefer a small presentational component
(inputs in, outputs out) for new self-contained UI instead of growing the dashboard template.

### Core domain and infrastructure

- `src/app/core/auth/`: Firebase auth service and route guards. `AuthService.user$` emits an
  `AppUser`: a signed-in account, or the guest (`isGuest`) while the app is used without one.
- `src/app/core/local/`: guest mode. `LOCAL_USER_ID` stands in for a Firebase uid, and
  `LocalDataService` keeps everything a guest owns in local storage, in the backup format.
- `src/app/core/backup/`: `backup.model.ts` is the one JSON shape for everything a user owns:
  the exported file, the import source, and the guest's local-storage state. It parses and
  validates within the limits the security rules enforce, and merges two sets of data.
  `BackupService` exports and imports for an account (batched Firestore writes) or a guest.
- `src/app/core/account/`: deletion of everything a user owns, in Firestore or local storage.
- `src/app/core/firebase/`: Firebase app initialization and emulator connections.
- `src/app/core/expenses/`: expense models, Firestore services, recurring transactions,
  analytics, filtering, day grouping, chart scales, category colors and icons, CSV export, and
  their unit tests. Quick fill lives here too: `expense-suggestions.ts` learns suggestions from
  past transactions and ranks completions, and `transaction-template.*` holds the templates a
  user pinned.
- `src/app/core/limits/`: spending-limit model, calculations, and Firestore service. Rollover
  is computed, not stored month by month: the limits keep the month it started in and the
  amount carried into that month, and `buildRolloverCarryCents` adds every finished month
  since. `nextRolloverState` decides where counting restarts when the limits are saved.
- `src/app/core/piggy-banks/`: piggy bank model, Firestore service, and local-storage changes.
  A deposit or withdrawal can save a matching transaction (category `Savings`, id prefix
  `piggy_`) in the same Firestore transaction.
- `src/app/core/balance/`: balance baseline model and Firestore service.
- `src/app/core/currency/`: exchange rates and money formatting. Rates are European Central
  Bank reference rates from the Frankfurter v2 API, saved per user in
  `users/{uid}/settings/exchange-rates`. `exchange-rates.ts` holds the pure parsing and the
  refresh decision (at most one attempt per hour per account, refresh after a day); keep that
  guard, because saving the rates emits a new snapshot that would otherwise trigger the next
  refresh. Account deletion pauses the sync first (`pauseRatesSync`): the deleted rates
  document looks like rates that were never fetched, and would be saved again.
- `src/app/core/i18n/`: typed English/Greek translations and locale-aware labels.
- `src/app/core/theme/`: persisted light/dark theme state.
- `src/app/core/ui/`: shared UI primitives: the `app-icon` icon set and the dialog focus
  directive (focus on open, Tab trapping, focus restore on close).
- `src/app/core/pagination/`: pure pagination helper.
- `src/app/core/errors/`: user-facing Firebase error mapping.

### Guest mode

Every data service takes a user id and starts with `if (isLocalUserId(userId))`: for the guest
it reads and writes `LocalDataService` instead of Firestore, usually through a pure helper
(`recurring-expense.local.ts`, `piggy-bank.local.ts`). The rest of the app does not know the
difference, so a feature that stores something new needs both branches, plus its place in
`BackupData`. Receipt photos and email alerts need an account and are hidden for a guest.
When an account signs in on a browser that still holds guest data, the dashboard offers to
move it into the account; that is a merge import followed by clearing the local data.

### Styles

- `src/styles.css`: global entry point; it only imports the partials in `src/styles/`.
- `src/styles/tokens.css`: every color, radius, shadow, font, and motion value, for the light
  and dark themes. Components must use these variables instead of literal colors, so a theme
  is a token swap and never a per-component override.
- `src/styles/base.css`, `controls.css`, `surfaces.css`, `overlays.css`, `data.css`: reset and
  typography, buttons and form controls, cards and messages, dialogs and sheets, charts.
- Category colors come from `categoryColor()` and reach CSS through the `--cat` custom property.
- `src/favicon.svg` is the brand mark. In the app it is the background image of `.brand-logo`
  and `.project-logo`, referenced from CSS so the build fingerprints its file name; never point
  an `<img>` at `favicon.svg`, because that URL does not change and browsers keep showing the
  old file. `favicon.ico`, `favicon.png`, and `apple-touch-icon.png` are rasterized from it, so
  regenerate them when the mark changes and bump the `?v=` query of the icon links in
  `src/index.html`.
- The Android launcher icon and splash screens are drawn from the same shapes, kept as SVG
  sources in `assets/`: `logo.svg` (adaptive-icon foreground: the E and dot at 90%),
  `icon-background.svg` (the tile gradient), `icon-only.svg` (legacy icon), and `splash.svg` /
  `splash-dark.svg`. When the mark changes, copy the new shapes into them and run
  `npm run android:assets`, which regenerates `android/app/src/main/res/mipmap-*` and
  `drawable*/splash.png`. Two quirks of `@capacitor/assets` 3.0.5 shape these files: only the
  source named `logo` is rendered at the full adaptive-icon size (an `icon-foreground` source
  comes out at the 36-192px legacy sizes), and both icon layers get a 16.7% inset, so each
  image maps onto the visible icon and the launcher mask is its inscribed circle.

### Configuration and backend contract

- `src/environments/environment.ts`: real Firebase development environment.
- `src/environments/environment.prod.ts`: real Firebase production environment.
- `src/environments/environment.emulator.ts`: fixed safe demo project for tests/emulators.
- `src/environments/firebase.generated.ts`: generated local file; never edit or commit it.
- `firestore.rules`: authorization, allowed fields, types, and value constraints.
- `firestore.indexes.json`: Firestore indexes.
- `functions/src/index.ts`: the `checkSpendingLimits` Cloud Function, which emails an alert
  when a new expense crosses a limit threshold. It repeats the limit and rollover arithmetic
  of `core/limits`, so change both together. It skips expenses of an earlier month, which a
  backup or statement import creates in bulk. It imports `Timestamp` from
  `firebase-admin/firestore`: the Functions emulator hands out `admin.firestore` without its
  static members, so `admin.firestore.Timestamp` is undefined there.
- `firebase.json`: hosting and emulator configuration. Hosting serves the fingerprinted build
  output (`*.js`, `*.css`, `media/**`) as immutable and everything else, including the HTML
  shell, with `no-cache`, so a deploy is visible on the next page load.
- `scripts/generate-firebase-config.mjs`: creates `firebase.generated.ts` from `.env`.
- `scripts/verify-production-build.mjs`: rejects emulator config in production output.
- `scripts/seed-test-expenses.mjs`: writes test records to a real Firestore project. Verify its
  `--project` and `--uid` arguments before running it.
- `scripts/seed-emulator-demo.mjs`: fills the local emulators with demo accounts. It only talks
  to `127.0.0.1` and the `demo-expense-io` project.

The old `src/app/components/` and `src/app/sevice/` directories are empty. Do not place new
code there; use `features` and `core`.

## Data Model

Firestore paths:

```text
users/{uid}
users/{uid}/expenses/{expenseId}
users/{uid}/recurring-expenses/{scheduleId}
users/{uid}/piggy-banks/{bankId}
users/{uid}/settings/spending-limits
users/{uid}/settings/transaction-templates
```

A guest has no Firestore data. The same records live in the browser's local storage under the
`expense-io-local-data` key, as one `BackupData` object with ISO date strings.

Money is stored as integer cents. Do not store floating-point currency values.

Expense fields:

```text
description, amountCents, category, transactionType, paymentMethod,
occurredAt, createdAt, updatedAt
```

Recurring transaction fields:

```text
description, amountCents, category, transactionType, paymentMethod,
frequency, startDate, nextOccurrenceAt, active, createdAt, updatedAt
```

Piggy bank fields (`movements` keeps the latest 50 as `{ amountCents, date, linked }`):

```text
name, targetCents, savedCents, currency, movements, createdAt, updatedAt
```

Rollover fields of `settings/spending-limits`, optional in the rules:

```text
rolloverEnabled, rolloverStartMonth, rolloverCarryCents
```

`settings/transaction-templates` holds `templates` (at most 30) and `updatedAt`.

When changing stored data:

1. Update the TypeScript model and normalization logic.
2. Update the Firestore service read/write path, and its local-storage branch for a guest.
3. Update `firestore.rules`; its `hasOnly` and `hasAll` checks reject undeclared fields.
4. Update account deletion when adding a new user-owned collection or document.
5. Update the backup format in `core/backup`, so export, import and guest mode include it.
6. Add or update focused tests for validation and pure behavior.

Never weaken per-user authorization. All user data must remain under `users/{uid}`, and access
must require `request.auth.uid == uid`.

## Coding Conventions

- TypeScript and Angular template checking are strict.
- Use standalone components, `inject()`, `ChangeDetectionStrategy.OnPush`, signals for local
  UI state, RxJS for Firebase streams, and reactive forms.
- Keep Firebase SDK calls in services, not in templates or pure domain helpers.
- Wrap Firebase observer callbacks in `NgZone` as the existing services do.
- Prefer pure functions for analytics, filtering, pagination, export, date recurrence, and
  money conversion.
- Keep `createdAt` immutable on updates; use `serverTimestamp()` for persisted audit fields.
- Follow `.editorconfig`: two-space indentation and single quotes in TypeScript.
- Add user-visible text through `src/app/core/i18n/translations.ts` in both English and Greek.
- Put shared design tokens and reusable building blocks in the `src/styles/` partials; keep
  feature-specific styles beside the feature component. Use the token variables for every
  color so both themes keep working.
- Do not hand-edit generated output in `dist/`, `.angular/`, or `firebase.generated.ts`.
- Never commit `.env`, `.firebaserc`, service-account files, OAuth secrets, or private keys.

## Testing Expectations

- Add `*.spec.ts` beside pure helpers and models when behavior changes.
- Cover currency rounding, date boundaries, recurrence, filtering, and income-versus-expense
  behavior explicitly when those areas are touched.
- Run `npm test` for logic changes.
- Run the appropriate build after TypeScript, templates, styles, routes, environments, or
  Firebase integration changes.
- For Firestore schema changes, validate both client writes and matching security rules.

## Definition of Done

- The requested behavior works in the affected real or emulator flow.
- Strict TypeScript and Angular template compilation pass.
- Relevant unit tests pass and new behavior has focused coverage.
- Models, services, translations, account cleanup, and Firestore rules remain synchronized.
- No generated files, credentials, build output, or unrelated changes are included.
