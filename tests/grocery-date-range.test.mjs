import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as crypto from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';
import * as dates from '../src/lib/groceryDates.mjs';
import * as purchaseItems from '../src/lib/groceryPurchaseItems.mjs';

test('grocery ranges use inclusive calendar dates across the week boundary', () => {
  const today = dates.parseGroceryDate('2026-12-19');
  assert.equal(dates.groceryDateAfter(today, dates.groceryWindowDays - 1).toISOString(), '2026-12-25T00:00:00.000Z');
  assert.ok(dates.groceryDateRange('2026-12-19', '2026-12-19'));
  assert.equal(dates.groceryDateRange('2026-12-20', '2026-12-19'), null);
  assert.equal(dates.groceryDateRange('2026-12-19', '2026-12-26'), null);
  assert.equal(dates.groceryDateRange('2026-02-30', '2026-03-03'), null);
});

test('store purchases use the selected dates and reuse a summary only for the same meal ingredients', async () => {
  const plans = [
    { date: new Date('2026-12-18T00:00:00Z'), meals: [{ ingredients: ['1 old apple'] }] },
    { date: new Date('2026-12-19T00:00:00Z'), meals: [
      { ingredients: ['1 cup oats'], recipeYield: 1, cookServings: 2 },
      { ingredients: ['1 finished orange'], isCompleted: true },
      { ingredients: ['1 excluded mango'], includeInGroceries: false },
    ] },
    { date: new Date('2026-12-21T20:00:00Z'), meals: [{ ingredients: ['2 carrots'] }] },
    { date: new Date('2026-12-22T00:00:00Z'), meals: [{ ingredients: ['3 later pears'] }] },
    { date: new Date('2026-12-23T00:00:00Z'), meals: [{ ingredients: ['1 finished banana'], isCompleted: true }] },
    { date: new Date('2026-12-24T00:00:00Z'), meals: [{ ingredients: ['1 excluded lime'], includeInGroceries: false }] },
    { date: new Date('2026-12-25T00:00:00Z'), meals: [{ ingredients: [] }] },
    { date: new Date('2026-12-26T00:00:00Z'), meals: [{ ingredients: ['2 apples'] }] },
  ];
  const saved = new Map();
  const inputs = [];
  const eligibleMeals = (meals) => meals.filter((meal) => meal.includeInGroceries !== false
    && !meal.isCompleted && meal.ingredients.length > 0);
  const assertMealFilter = (where) => {
    assert.equal(where.includeInGroceries, true);
    assert.equal(where.isCompleted, false);
    assert.equal(where.ingredients.isEmpty, false);
  };
  const prisma = {
    mealPlan: {
      findFirst: async ({ where, orderBy }) => {
        assert.equal(where.userId, 'user-a');
        assertMealFilter(where.meals.some);
        const matches = plans.filter(({ date, meals }) => date >= where.date.gte
          && (!where.date.lt || date < where.date.lt) && eligibleMeals(meals).length > 0);
        return (orderBy.date === 'asc' ? matches[0] : matches.at(-1)) ?? null;
      },
      findMany: async ({ where, select }) => {
        assert.equal(where.userId, 'user-a');
        assertMealFilter(select.meals.where);
        return plans.filter(({ date }) => date >= where.date.gte && date < where.date.lt)
          .map(({ meals }) => ({ meals: eligibleMeals(meals) }));
      },
    },
    grocerySummary: {
      findUnique: async ({ where }) => saved.get(JSON.stringify(where.userId_start_end_unitSystem)),
      createMany: async ({ data }) => {
        const { userId, start, end, unitSystem } = data;
        const key = JSON.stringify({ userId, start, end, unitSystem });
        if (saved.has(key)) return { count: 0 };
        saved.set(key, { ...data, id: String(saved.size + 1), updatedAt: new Date() });
        return { count: 1 };
      },
      updateMany: async ({ where, data }) => {
        for (const [key, value] of saved) {
          if (value.id !== where.id || value.updatedAt !== where.updatedAt) continue;
          saved.set(key, { ...value, ...data, updatedAt: new Date() });
          return { count: 1 };
        }
        return { count: 0 };
      },
    },
  };
  const context = vm.createContext({ process: { env: { OPENAI_API_KEY: 'mock' } } });
  const imports = {
    openai: { default: class { apiKey = 'mock'; } },
    'node:crypto': crypto,
    '@/lib/prisma': { default: prisma },
    '@/lib/aiUsage': {
      createAiCompletion: async (_client, _userId, _feature, { messages }) => {
        inputs.push(messages[0].content);
        const items = messages[0].content.includes('2 carrots')
          ? [{ name: 'Carrots', quantity: 2, unit: 'each' }] : [{ name: 'Oats', quantity: 2, unit: 'cup' }];
        return { choices: [{ message: { content: JSON.stringify({ items }) } }] };
      },
    },
    './groceryDates.mjs': dates,
    './groceryPurchaseItems.mjs': purchaseItems,
  };
  const source = readFileSync(new URL('../src/lib/grocerySummary.js', import.meta.url), 'utf8');
  const groceryModule = new vm.SourceTextModule(source, { context });
  await groceryModule.link((name) => new vm.SyntheticModule(Object.keys(imports[name]), function () {
    for (const [key, value] of Object.entries(imports[name])) this.setExport(key, value);
  }, { context }));
  await groceryModule.evaluate();
  const { loadGroceryIngredients, plannedGroceryRange, refreshStoreSummary } = groceryModule.namespace;

  async function plannedDates(today) {
    const { start, end } = await plannedGroceryRange({ userId: 'user-a', today: dates.parseGroceryDate(today) });
    return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)];
  }
  assert.deepEqual(await plannedDates('2026-12-19'), ['2026-12-19', '2026-12-22']);
  assert.deepEqual(await plannedDates('2026-12-20'), ['2026-12-21', '2026-12-26']);
  assert.deepEqual(await plannedDates('2026-12-23'), ['2026-12-26', '2026-12-26']);
  assert.deepEqual(await plannedDates('2026-12-27'), ['2026-12-27', '2027-01-02']);

  const scope = { userId: 'user-a', ...dates.groceryDateRange('2026-12-19', '2026-12-21') };
  const { rawItems } = await loadGroceryIngredients(scope);
  assert.equal(Array.from(rawItems, ({ item }) => item).join('|'), '1 cup oats|2 carrots');
  const first = await refreshStoreSummary(scope);
  const same = await refreshStoreSummary(scope);
  assert.equal(same.summary.id, first.summary.id);
  assert.equal(same.cached, true);
  assert.equal(inputs.length, 1);
  assert.match(inputs[0], /1 cup oats \(scale recipe quantity × 2\)/);
  assert.doesNotMatch(inputs[0], /apple|orange|mango|pears/);

  const singleDay = await refreshStoreSummary({ ...scope, end: scope.start });
  assert.notEqual(singleDay.summary.id, first.summary.id);
  assert.equal(singleDay.summary.items[0].name, 'Oats');
  assert.doesNotMatch(inputs[1], /carrots/);

  first.summary.items.push({ id: 'manual', name: 'Paper towels', quantity: 1, notes: 'Added manually' });
  plans[2].meals[0].isCompleted = true;
  const updated = await refreshStoreSummary(scope);
  assert.equal(updated.summary.id, first.summary.id);
  assert.equal(Array.from(updated.summary.items, ({ name }) => name).join('|'), 'Oats|Paper towels');
  assert.doesNotMatch(inputs[2], /carrots/);
});
