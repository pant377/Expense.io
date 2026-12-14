# Expense.io

A private expense tracker built with Angular 20, Firebase Authentication and Cloud Firestore.
Each account can only access data stored under its own Firebase user ID. The hosted app is designed
to use Firebase's no-cost Spark plan within its published quotas.

## Features

- Email/password and Google authentication
- Guarded user dashboard
- Real-time Firestore expense stream
- Per-user data isolation with Firestore Security Rules
- Currency-safe amounts stored as integer cents
- Firebase Local Emulator Suite configuration
- Firebase Hosting configuration
- English and Greek, with light and dark themes
- Guest mode with browser-local data and account migration

## Local development

Requirements:

- Node.js 20.19+ or Node.js 22.12+
- Java 21+ for the Firestore emulator

Install dependencies:

```bash
npm install
```

Create your local Firebase configuration:

```bash
cp .env.example .env
```

Fill the five `FIREBASE_*` values in `.env`. The generated Angular configuration, `.env`,
`.firebaserc`, service-account keys and OAuth client files are excluded from Git.

To develop against the real Firebase project:

```bash
npm start
```

To use Firebase Auth and Firestore emulators instead:

```bash
npm run firebase:emulators
```

In another terminal, start Angular:

```bash
npm run start:emulators
```

The emulator and test commands use the fixed safe demo configuration in
`environment.emulator.ts` and do not require `.env`.

The application runs at `http://localhost:4200` and the Emulator Suite UI runs at
`http://localhost:4000`.

The emulator environment uses the safe demo project ID `demo-expense-io`. Demo project IDs cannot
accidentally connect to production Firebase resources.

To fill the running emulators with demo data, run this in a third terminal:

```bash
npm run firebase:seed-emulators
```

It creates two emulator-only accounts: one with two years of transactions, spending limits and
recurring schedules, and one without any data. Their sign-in details are at the top of
`scripts/seed-emulator-demo.mjs`. The script only talks to the local emulators.

## Application structure

The signed-in application has four views that share one live data stream:

| URL             | View         | Purpose                                                    |
| --------------- | ------------ | ---------------------------------------------------------- |
| `/`             | Home         | Month balance, limits, spending snapshot, recent activity  |
| `/transactions` | Transactions | Search, filter, edit, export, import and recurring entries |
| `/analytics`    | Analytics    | Charts, comparisons and category breakdown                 |
| `/settings`     | Settings     | Profile, theme, language, balance, limits, categories      |

Wide screens show a sidebar. Phones show a bottom tab bar with a central button that opens the
new-transaction sheet. Pressing `N` on a keyboard opens the same sheet.

Shared design tokens (colors, type, spacing, light and dark themes) and reusable building blocks
live in `src/styles/`; `src/styles.css` only imports them.

## Connect a real Firebase project

Copy `firebase.project.example.json` to `.firebaserc` and replace the placeholder project ID.
Enable Email/Password and Google Authentication in Firebase Console.

Google sign-in also requires an active Web OAuth client whose authorized redirect URI includes:

```text
https://YOUR_PROJECT_ID.firebaseapp.com/__/auth/handler
```

Deploy the rules, indexes and application:

```bash
npm run firebase:deploy
```

To deploy only Hosting, use the guarded script so the Angular application is rebuilt first:

```bash
npm run firebase:deploy:hosting
```

Running `firebase deploy --only hosting` directly uploads the existing `dist/expense-io/browser`
directory and can publish an old build.

Firebase Web App configuration is public in the compiled browser application by design, but it is
kept out of source control here. User data is protected by Authentication and the rules in
`firestore.rules`; never replace those rules with unrestricted access.

## Keeping hosting within the no-cost plan

This repository no longer deploys Cloud Functions or uses Cloud Storage. Firebase requires a
billing-enabled Blaze plan for those products, so they are not part of this app's deployment.
The guarded deploy command publishes only Firestore rules/indexes and Hosting:

```bash
npm run firebase:deploy
```

Firebase Authentication, Firestore and Hosting have no-cost usage allowances, not unlimited
service. To prevent usage charges, keep the Firebase project on the Spark plan and within the
current quotas shown on the [Firebase pricing page](https://firebase.google.com/pricing/). Check
the Firebase Console for old deployed functions, existing Storage files and billing settings:
removing a product from this repository does not remove cloud resources that were already deployed.
Back up any needed receipt photos before removing old Storage data. Password-reset emails remain
part of Firebase Authentication and use its built-in email flow. Currency reference rates come
from the free, no-key [Frankfurter API](https://frankfurter.dev/) and are cached locally/per account.

## Data model

```text
users/{uid}
users/{uid}/expenses/{expenseId}
```

Expense documents contain:

```text
description, amountCents, category, transactionType, paymentMethod,
occurredAt, createdAt, updatedAt
```

## Verification

```bash
npm run build
npm test
```
