#!/usr/bin/env node
/**
 * Seeds the LOCAL Firebase emulators with two demo accounts: one with two years of realistic
 * transactions, limits and recurring schedules, and one without any data.
 *
 * It only ever talks to 127.0.0.1 and the fixed `demo-expense-io` project, so it cannot
 * touch a real Firebase project. Start the emulators first:
 *
 *   npm run firebase:emulators
 *   npm run firebase:seed-emulators
 *
 * Re-running replaces the data of both demo accounts.
 */

const PROJECT_ID = 'demo-expense-io';
const AUTH_HOST = 'http://127.0.0.1:9099';
const FIRESTORE_HOST = 'http://127.0.0.1:8080';
const API_KEY = 'demo-api-key';

// Emulator-only demo accounts. These values never reach a real Firebase project.
const DEMO_EMAIL = 'demo@example.com';
const DEMO_PASSWORD = 'demo-emulator-only';
const DEMO_NAME = 'Alex Morgan';
// A second account without any data, to see what a brand-new user sees.
const EMPTY_EMAIL = 'empty@example.com';
const EMPTY_NAME = 'Sam Rivera';

const documentsRoot = `${FIRESTORE_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const ownerHeaders = {
  Authorization: 'Bearer owner',
  'Content-Type': 'application/json',
};

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(20261203);
const between = (min, max) => min + random() * (max - min);
const pick = (items) => items[Math.floor(random() * items.length)];
const cents = (min, max) => Math.round(between(min, max) * 100);

function toValue(value) {
  if (value === null) {
    return { nullValue: null };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(toValue) } };
  }
  return { mapValue: { fields: toFields(value) } };
}

function toFields(data) {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, toValue(value)]),
  );
}

async function request(url, options, label) {
  const response = await fetch(url, options);

  if (!response.ok) {
    throw new Error(`${label} failed (${response.status}): ${await response.text()}`);
  }

  return response.status === 204 ? null : response.json();
}

async function ensureUser(email, displayName) {
  const signIn = await fetch(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: DEMO_PASSWORD,
        returnSecureToken: true,
      }),
    },
  );

  if (signIn.ok) {
    return (await signIn.json()).localId;
  }

  const created = await request(
    `${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password: DEMO_PASSWORD,
        displayName,
        returnSecureToken: true,
      }),
    },
    `Creating ${email}`,
  );

  return created.localId;
}

async function deleteUserData(userPath) {
  const stale = [
    ...(await listDocumentNames(`${userPath}/expenses`)),
    ...(await listDocumentNames(`${userPath}/recurring-expenses`)),
    ...(await listDocumentNames(`${userPath}/settings`)),
  ];

  await commit(stale.map((name) => ({ delete: name })));
}

async function listDocumentNames(collectionPath) {
  const names = [];
  let pageToken = '';

  do {
    const query = new URLSearchParams({ pageSize: '300' });
    if (pageToken) {
      query.set('pageToken', pageToken);
    }

    const page = await request(
      `${documentsRoot}/${collectionPath}?${query}`,
      { headers: ownerHeaders },
      `Listing ${collectionPath}`,
    );

    names.push(...(page.documents ?? []).map((document) => document.name));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);

  return names;
}

async function commit(writes) {
  for (let index = 0; index < writes.length; index += 400) {
    await request(
      `${documentsRoot}:commit`,
      {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ writes: writes.slice(index, index + 400) }),
      },
      'Committing documents',
    );
  }
}

function documentName(path) {
  return `projects/${PROJECT_ID}/databases/(default)/documents/${path}`;
}

function at(year, month, day, hour = 12) {
  return new Date(year, month, day, hour);
}

function buildTransactions(today) {
  const transactions = [];
  const add = (date, description, amountCents, category, paymentMethod, type = 'expense') => {
    if (date > today) {
      return;
    }

    transactions.push({
      description,
      amountCents,
      category,
      transactionType: type,
      paymentMethod,
      currency: 'EUR',
      occurredAt: date,
    });
  };

  const groceries = ['Weekly groceries', 'Supermarket', 'Farmers market', 'Bakery', 'Butcher'];
  const eatingOut = ['Lunch with team', 'Coffee', 'Souvlaki night', 'Brunch', 'Pizza delivery', 'Taverna dinner'];
  const leisure = ['Cinema tickets', 'Concert', 'Bookstore', 'Board game cafe', 'Weekend trip', 'Museum'];
  const health = ['Pharmacy', 'Dentist', 'Physiotherapy', 'Vitamins'];
  const other = ['Phone case', 'Haircut', 'Dry cleaning', 'Hardware store', 'Stationery'];
  const gifts = ['Birthday gift', 'Wedding gift', 'Flowers', 'Name day gift'];

  const startYear = today.getFullYear() - 1;

  for (let year = startYear; year <= today.getFullYear(); year += 1) {
    for (let month = 0; month < 12; month += 1) {
      if (at(year, month, 1) > today) {
        break;
      }

      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const day = () => 1 + Math.floor(random() * daysInMonth);
      const salary = year === startYear ? 215000 : 232000;

      add(at(year, month, 1, 9), 'Salary', salary, 'Other', 'bankTransfer', 'income');
      if (random() > 0.55) {
        add(at(year, month, day()), 'Freelance project', cents(180, 620), 'Other', 'bankTransfer', 'income');
      }
      if (month === 11 || month === 5) {
        add(at(year, month, 20), 'Bonus', cents(450, 900), 'Other', 'bankTransfer', 'income');
      }

      add(at(year, month, 2), 'Rent', 62000, 'Home', 'bankTransfer');
      add(at(year, month, 3), 'Gym membership', 3500, 'Health', 'card');
      add(at(year, month, 5), 'Index fund', 15000, 'Investments', 'bankTransfer');
      add(at(year, month, 8), 'Internet', 2990, 'Subscriptions', 'card');
      add(at(year, month, 12), 'Netflix', 1399, 'Subscriptions', 'card');
      add(at(year, month, 15), 'Spotify', 799, 'Subscriptions', 'card');
      add(at(year, month, 9), 'Electricity bill', cents(48, 132), 'Home', 'bankTransfer');
      add(at(year, month, 18), 'Metro pass', 3000, 'Transport', 'card');
      add(at(year, month, 28), 'Account fee', 250, 'FinancialExpenses', 'bankTransfer');

      for (let index = 0; index < 7; index += 1) {
        add(at(year, month, day()), pick(groceries), cents(14, 92), 'Food', pick(['card', 'card', 'cash']));
      }
      for (let index = 0; index < 6; index += 1) {
        add(at(year, month, day()), pick(eatingOut), cents(3.2, 46), 'Food', pick(['card', 'cash']));
      }
      for (let index = 0; index < 2; index += 1) {
        add(at(year, month, day()), 'Fuel', cents(38, 72), 'Vehicle', 'card');
      }
      for (let index = 0; index < 3; index += 1) {
        add(at(year, month, day()), pick(leisure), cents(9, 88), 'Leisure', pick(['card', 'cash']));
      }
      if (random() > 0.35) {
        add(at(year, month, day()), pick(health), cents(7, 64), 'Health', 'card');
      }
      if (random() > 0.4) {
        add(at(year, month, day()), pick(other), cents(6, 55), 'Other', pick(['card', 'cash']));
      }
      if (random() > 0.6 || month === 11) {
        add(at(year, month, day()), pick(gifts), cents(18, 95), 'Gift', 'card');
      }
      if (random() > 0.8) {
        add(at(year, month, day()), 'Car service', cents(120, 310), 'Vehicle', 'card');
      }
    }
  }

  // Make "today" and the days around it feel alive regardless of the random draw.
  const year = today.getFullYear();
  const month = today.getMonth();
  const dayOfMonth = today.getDate();
  add(at(year, month, dayOfMonth, 8), 'Coffee', 380, 'Food', 'card');
  add(at(year, month, dayOfMonth, 13), 'Lunch with team', 1450, 'Food', 'card');
  add(at(year, month, dayOfMonth, 18), 'Weekly groceries', 2890, 'Food', 'card');
  if (dayOfMonth > 1) {
    add(at(year, month, dayOfMonth - 1, 20), 'Cinema tickets', 1800, 'Leisure', 'cash');
  }

  return transactions;
}

async function main() {
  const today = new Date();
  const now = new Date();
  const userId = await ensureUser(DEMO_EMAIL, DEMO_NAME);
  const userPath = `users/${userId}`;
  const emptyUserPath = `users/${await ensureUser(EMPTY_EMAIL, EMPTY_NAME)}`;

  await deleteUserData(userPath);
  await deleteUserData(emptyUserPath);

  const transactions = buildTransactions(today);
  const writes = transactions.map((transaction, index) => ({
    update: {
      name: documentName(`${userPath}/expenses/demo_${String(index).padStart(4, '0')}`),
      fields: toFields({
        ...transaction,
        createdAt: transaction.occurredAt,
        updatedAt: transaction.occurredAt,
      }),
    },
  }));

  const baselineDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const baselineKey = [
    baselineDate.getFullYear(),
    String(baselineDate.getMonth() + 1).padStart(2, '0'),
    String(baselineDate.getDate()).padStart(2, '0'),
  ].join('-');
  // Next occurrence of a day of the month that is still in the future.
  const nextOn = (day) =>
    at(
      today.getFullYear(),
      today.getMonth() + (day > today.getDate() ? 0 : 1),
      day,
    );

  const documents = {
    [emptyUserPath]: {
      displayName: EMPTY_NAME,
      email: EMPTY_EMAIL,
      createdAt: now,
      updatedAt: now,
    },
    [`${emptyUserPath}/settings/exchange-rates`]: {
      rates: { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.96, JPY: 168, CAD: 1.48, AUD: 1.62 },
      updatedAt: now,
    },
    [userPath]: {
      displayName: DEMO_NAME,
      email: DEMO_EMAIL,
      createdAt: now,
      updatedAt: now,
    },
    [`${userPath}/settings/spending-limits`]: {
      showOnDashboard: true,
      dailyLimitCents: 6000,
      monthlyLimitCents: 180000,
      excludeIncome: true,
      emailAlertsEnabled: false,
      alertThresholds: [],
      baseCurrency: 'EUR',
      updatedAt: now,
    },
    [`${userPath}/settings/balance-baseline`]: {
      amountCents: 482000,
      currency: 'EUR',
      effectiveDate: baselineKey,
      source: 'manual',
      institution: null,
      updatedAt: now,
    },
    [`${userPath}/settings/exchange-rates`]: {
      rates: { EUR: 1, USD: 1.08, GBP: 0.85, CHF: 0.96, JPY: 168, CAD: 1.48, AUD: 1.62 },
      updatedAt: now,
    },
    [`${userPath}/settings/custom-categories`]: {
      categories: ['Pets', 'Education'],
      updatedAt: now,
    },
    [`${userPath}/recurring-expenses/demo_rent`]: {
      description: 'Rent',
      amountCents: 62000,
      category: 'Home',
      transactionType: 'expense',
      paymentMethod: 'bankTransfer',
      frequency: 'monthly',
      currency: 'EUR',
      startDate: at(today.getFullYear() - 1, 0, 2),
      nextOccurrenceAt: nextOn(2),
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    [`${userPath}/recurring-expenses/demo_netflix`]: {
      description: 'Netflix',
      amountCents: 1399,
      category: 'Subscriptions',
      transactionType: 'expense',
      paymentMethod: 'card',
      frequency: 'monthly',
      currency: 'EUR',
      startDate: at(today.getFullYear() - 1, 0, 12),
      nextOccurrenceAt: nextOn(12),
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    [`${userPath}/recurring-expenses/demo_salary`]: {
      description: 'Salary',
      amountCents: 232000,
      category: 'Other',
      transactionType: 'income',
      paymentMethod: 'bankTransfer',
      frequency: 'monthly',
      currency: 'EUR',
      startDate: at(today.getFullYear() - 1, 0, 1),
      nextOccurrenceAt: nextOn(1),
      active: false,
      createdAt: now,
      updatedAt: now,
    },
  };

  for (const [path, data] of Object.entries(documents)) {
    writes.push({ update: { name: documentName(path), fields: toFields(data) } });
  }

  await commit(writes);

  console.log(`Seeded ${transactions.length} transactions for ${DEMO_EMAIL}.`);
  console.log(`Reset ${EMPTY_EMAIL} to an account without data.`);
  console.log('Sign in at http://localhost:4200 with either address and the DEMO_PASSWORD from this file.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  console.error('Are the Firebase emulators running? (npm run firebase:emulators)');
  process.exitCode = 1;
});
