import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareKrogerCart } from '../src/lib/krogerCart.mjs';

const choose = (upc, quantity, name = 'Kroger product') => ({ product: { upc, name }, quantity });

test('sends ready selections while a search and a package count are pending', () => {
  const items = ['still-searching', 'cooked-rice', 'pasta', 'skip'].map((id) => ({ id }));
  const selections = { 'cooked-rice': choose('0000000000001', ''), pasta: choose('0000000000002', '2'), skip: null };
  const cart = prepareKrogerCart(items, selections);
  assert.deepEqual(cart.batch.map(({ id }) => id), ['pasta']);
  assert.equal(cart.needsQuantity, 1);
  assert.equal(cart.readyCount, 1);
});

test('leaves the remaining items ready for a second explicit transfer', () => {
  const items = Array.from({ length: 74 }, (_, index) => ({ id: String(index) }));
  const selections = Object.fromEntries(items.map(({ id }) => [id, choose(id.padStart(13, '0'), '1')]));
  const first = prepareKrogerCart(items, selections);
  assert.equal(first.batch.length, 50);
  assert.equal(first.readyCount, 74);

  for (const { id } of first.batch) selections[id] = null;
  const second = prepareKrogerCart(items, selections);
  assert.deepEqual(second.batch.map(({ id }) => id), items.slice(50).map(({ id }) => id));
});

test('detects when equivalent selections exceed the per-product transfer limit', () => {
  const items = ['a', 'b'].map((id) => ({ id }));
  const selections = { a: choose('0000000000001', '60'), b: choose('0000000000001', '40') };
  assert.equal(prepareKrogerCart(items, selections).overLimitProduct, 'Kroger product');
  selections.b.quantity = '39';
  assert.equal(prepareKrogerCart(items, selections).overLimitProduct, null);
});

test('leaves unchecked products out of the transfer and keeps their saved quantities', () => {
  const items = ['a', 'b', 'review'].map((id) => ({ id }));
  const selections = {
    a: choose('0000000000001', '60'),
    b: choose('0000000000001', '40'),
    review: choose('0000000000002', ''),
  };
  const excluded = new Set(['b', 'review']);
  const cart = prepareKrogerCart(items, selections, excluded);
  assert.deepEqual(cart.batch.map(({ id }) => id), ['a']);
  assert.equal(cart.readyCount, 1);
  assert.equal(cart.needsQuantity, 0);
  assert.equal(cart.overLimitProduct, null);

  excluded.delete('b');
  const restored = prepareKrogerCart(items, selections, excluded);
  assert.deepEqual(restored.batch.map(({ id, quantity }) => [id, quantity]), [['a', '60'], ['b', '40']]);
  assert.equal(restored.overLimitProduct, 'Kroger product');
});
