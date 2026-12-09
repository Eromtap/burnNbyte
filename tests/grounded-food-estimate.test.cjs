const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isExplicitlyIncluded, groundedTextEstimate } = require('../src/lib/groundedFoodEstimate.cjs');

const component = (sourceText, calories, fat = 0) => ({ sourceText, calories, protein: 0, carbs: 0, fat, costPerServing: 0 });

test('a salad with vinegar cannot add oil as an extra component', () => {
  const input = 'salad with vinegar';
  assert.equal(groundedTextEstimate({ components: [component('salad', 20), component('vinegar', 5), component('oil', 240, 28)] }, input, ''), null);
  const accepted = groundedTextEstimate({ components: [component('salad', 20), component('vinegar', 5)] }, input, '');
  assert.equal(accepted.calories, 25);
  assert.deepEqual(accepted.ingredients, ['salad', 'vinegar']);
});

test('recognizable prepared dishes can be treated as a single stated food', () => {
  const result = groundedTextEstimate({ components: [component('lasagna', 450, 20)] }, 'A serving of lasagna', '');
  assert.equal(result.calories, 450);
  assert.deepEqual(result.ingredients, ['lasagna']);
});

test('excluded or partially matched foods are not accepted as ingredients', () => {
  assert.equal(isExplicitlyIncluded('oil', 'salad with vinegar, no oil'), false);
  assert.equal(isExplicitlyIncluded('oil', 'salad without cheese or oil'), false);
  assert.equal(isExplicitlyIncluded('oil', 'salad without cheese and oil'), false);
  assert.equal(isExplicitlyIncluded('oil', 'boiled egg'), false);
  assert.equal(isExplicitlyIncluded('olive oil', 'salad with olive oil'), true);
  assert.equal(isExplicitlyIncluded('salad', 'no oil on my salad'), true);
});
