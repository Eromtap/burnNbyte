import assert from 'node:assert/strict';
import test from 'node:test';
import { combineKrogerItems, krogerPurchaseSearch, suggestKrogerProduct } from '../src/lib/krogerMatching.mjs';
import { retailGroceryName } from '../src/lib/groceryPurchaseItems.mjs';

const item = (name, quantity, unit) => ({ name, quantity, unit });
const product = (name, size) => ({ name, size });

test('produce can use count, retail bunches or an estimated purchase weight', () => {
  const cases = [
    [item('banana', 3, 'medium'), product('Fresh Bunch of Bananas – 5-7 Bananas', '1 lb'), '1'],
    [item('avocado', 1, 'medium'), product('Fresh Medium Ripe Avocado', '1 each'), '1'],
    [item('onion', 1, 'medium'), product('Fresh Yellow Onion', '1 lb'), '1'],
    [item('zucchini', 1, 'medium'), product('Fresh Zucchini', '1 lb'), '1'],
    [item('romaine lettuce', 2, 'cup'), product('Romaine Lettuce', '1 ct'), '1'],
    [item('cucumber', 1, 'cup'), product('Fresh Cucumber', '1 each'), '1'],
    [item('tomatoes', 1, 'cup'), product('Fresh Roma Tomato', '1 ct'), '3'],
    [item('green onion', 2, 'tbsp'), product('Green Onions', '1 each'), '1'],
    [item('ginger', 1, 'tsp'), product('Fresh Ginger Root', '1 ea'), '1'],
    [item('berries', 100, 'g'), product('Fresh Raspberries', '6 oz'), '1'],
    [item('garlic', 6, 'cloves'), product('Garlic', '1 ct'), '1'],
  ];
  for (const [ingredient, candidate, expected] of cases) {
    assert.equal(suggestKrogerProduct(ingredient, [candidate])?.quantity, expected, ingredient.name);
  }
  assert.equal(suggestKrogerProduct(item('onion', 1, 'medium'), [product('Onion Rings', '12 ct')]), null);
  assert.equal(suggestKrogerProduct(item('ginger', 1, 'tsp'), [product('Ginger Ale', '12 fl oz')]), null);
  assert.equal(suggestKrogerProduct(item('zucchini', 1, 'medium'), [product('Bakery Fresh Zucchini Loaf Cake', '14 oz')]), null);
  assert.equal(suggestKrogerProduct(item('avocado', 1, 'medium'), [product('Fresh Jumbo Avocado', '1 each')]), null);
});

test('estimates as-sold weights for dry staples, spices, ketchup, and slices', () => {
  const cases = [
    [item('dry brown rice', 1, 'cup'), product('Brown Rice', '16 oz')],
    [item('cooked jasmine rice', 2, 'cup'), product('Jasmine Rice', '16 oz')],
    [item('cooked white rice', 2, 'cup'), product('White Rice', '16 oz')],
    [item('cooked quinoa', 2, 'cup'), product('Quinoa', '16 oz')],
    [item('cumin', 1, 'tsp'), product('Ground Cumin', '1.62 oz')],
    [item('chili powder', 1, 'tbsp'), product('Chili Powder', '1.5 oz')],
    [item('garlic powder', 1, 'tsp'), product('Garlic Powder', '1.5 oz')],
    [item('paprika', 1, 'tsp'), product('Paprika', '1.5 oz')],
    [item('ketchup', 15, 'ml'), product('Tomato Ketchup', '14 oz')],
    [item('whole grain bread', 4, 'slices'), product('Whole Grain Bread', '20 oz')],
  ];
  for (const [ingredient, candidate] of cases) {
    const match = suggestKrogerProduct(ingredient, [candidate]);
    assert.equal(match?.quantity, '1', ingredient.name);
    assert.match(match.purchaseNote, /Estimated/, ingredient.name);
  }
  const potatoes = item('cooked breakfast potatoes', 250, 'g');
  assert.equal(krogerPurchaseSearch(potatoes).term, 'potatoes');
  assert.equal(krogerPurchaseSearch(potatoes).needsQuantityReview, true);
  assert.equal(suggestKrogerProduct(potatoes, [product('Russet Potatoes', '1 lb')]), null);
  assert.equal(suggestKrogerProduct(item('dry brown rice', 1, 'cup'), [product('Ready Rice Brown Rice', '8.8 oz')]), null);
  assert.equal(suggestKrogerProduct(item('cooked quinoa', 2, 'cup'), [product('Quinoa & Brown Rice with Garlic', '8.5 oz')]), null);
});

test('combines equivalent recipe rows before rounding to whole packages', () => {
  const combined = combineKrogerItems([
    { ...item('Dry Whole Wheat Pasta', 241, 'g'), id: 'a' },
    { ...item('dry whole wheat pasta', 128, 'g'), id: 'b' },
    { ...item('Dry Whole Wheat Pasta', 1, 'lb'), id: 'c' },
    { ...item('Dry Whole Wheat Pasta', 1, 'g'), id: 'd', checked: true },
  ]);
  assert.deepEqual(combined.map(({ quantity }) => quantity), [369, 1]);
  assert.equal(suggestKrogerProduct(combined[0], [product('100% Whole Grain Rotini', '16 oz')])?.quantity, '1');
});

test('minimizes surplus after rounding, preferring fewer packages for equal amounts', () => {
  const rice = item('dry brown rice', 10, 'oz');
  const large = product('Brown Rice', '16 oz');
  const small = product('Brown Rice', '6 oz');
  const medium = product('Brown Rice', '12 oz');
  const undersized = product('Brown Rice', '4.9 oz');
  const best = suggestKrogerProduct(rice, [large, small, undersized]);
  assert.equal(best.product, small);
  assert.equal(best.quantity, '2');
  assert.equal(suggestKrogerProduct(rice, [small, medium]).product, medium);
  const exact = product('Brown Rice', '10 oz');
  assert.equal(suggestKrogerProduct(rice, [large, small, exact]).product, exact);
});

test('ranks the estimated cost of enough packages before surplus when prices are comparable', () => {
  const rice = item('dry brown rice', 10, 'oz');
  const large = { ...product('Brown Rice', '16 oz'), price: 3.99, soldBy: 'unit' };
  const small = { ...product('Brown Rice', '6 oz'), price: 2.25, soldBy: 'unit' };
  const cheaperSmall = { ...small, price: 1.75 };
  const tiedLarge = { ...large, price: 4.50 };
  assert.equal(suggestKrogerProduct(rice, [small, large]).product, large);
  assert.equal(suggestKrogerProduct(rice, [large, cheaperSmall]).quantity, '2');
  assert.equal(suggestKrogerProduct(rice, [small, tiedLarge]).product, small);
  assert.equal(suggestKrogerProduct(rice, [small, { ...large, soldBy: 'weight' }]).product, small);
  assert.equal(suggestKrogerProduct(rice, [{ ...small, price: undefined }, large]).quantity, '2');
});

test('drained bean amounts use drained yield and accept the chickpea alias', () => {
  const cases = [
    [item('black beans, drained', 260, 'g'), product('Black Beans', '15 oz')],
    [item('kidney beans, drained', 170, 'g'), product('Dark Red Kidney Beans', '15.5 oz')],
    [item('chickpeas, drained', 125, 'g'), product('Garbanzo Beans', '15 oz')],
  ];
  for (const [ingredient, candidate] of cases) {
    const match = suggestKrogerProduct(ingredient, [candidate]);
    assert.equal(match?.quantity, '1', ingredient.name);
    assert.match(match.purchaseNote, /drained/);
  }
  assert.equal(suggestKrogerProduct(item('black beans, drained', 400, 'g'), [cases[0][1]])?.quantity, '2');
  assert.equal(suggestKrogerProduct(cases[0][0], [product('Dry Black Beans Bag', '1 lb')]), null);
});

test('maintains meat type, lean percentage, egg size, and a specified pasta shape', () => {
  const beef = item('93% lean ground beef', 284, 'g');
  const correctBeef = product('93/7 Lean Ground Beef', 'net wt 16 oz (1 lb)');
  assert.equal(suggestKrogerProduct(beef, [
    product('93% Lean Ground Turkey', '16 oz'),
    product('85/15 Lean Ground Beef', '16 oz'),
    correctBeef,
  ]).product, correctBeef);
  const turkey = item('99% lean ground turkey', 680, 'g');
  assert.equal(krogerPurchaseSearch(turkey).term, '99% lean ground turkey');
  assert.equal(krogerPurchaseSearch(turkey).fallbackTerm, 'ground turkey 99/1');
  assert.equal(suggestKrogerProduct(turkey, [product('93/7 Ground Turkey', '16 oz')]), null);
  assert.equal(suggestKrogerProduct(turkey, [product('99% Lean Ground Turkey', '16 oz')])?.quantity, '2');

  const eggs = item('whole eggs', 5, 'large');
  assert.equal(suggestKrogerProduct(eggs, [product('Grade A Extra-Large Eggs', '6 ct'), product('Large White Eggs', '12 ct')]).product.size, '12 ct');
  const pasta = item('dry whole wheat pasta', 241, 'g');
  const penne = product('100% Whole Grain Penne Rigate', '16 oz');
  assert.equal(suggestKrogerProduct(pasta, [penne])?.quantity, '1');
  assert.equal(suggestKrogerProduct(item('dry whole wheat spaghetti', 128, 'g'), [penne]), null);
});

test('uses retail names for meat and seafood while preserving the uncooked purchase form', () => {
  assert.equal(retailGroceryName('Raw salmon fillet'), 'salmon fillet');
  assert.equal(retailGroceryName('Pork tenderloin (raw)'), 'Pork tenderloin');
  assert.equal(retailGroceryName('Raw 93% lean ground turkey'), '93% lean ground turkey');
  assert.equal(retailGroceryName('raw honey'), 'raw honey');
  assert.equal(retailGroceryName('raw almonds'), 'raw almonds');

  for (const [name, option, excluded] of [
    ['salmon fillet', 'Fresh Farm Raised Atlantic Salmon Fillet', 'Smoked Salmon Fillet'],
    ['cod fillet', 'Wild Caught Alaskan Cod Fillet', 'Breaded Cod Fillet'],
    ['pork tenderloin', 'Fresh Natural Pork Tenderloin', 'Sliced Pork Tenderloin Fully Cooked'],
    ['shrimp', 'Frozen Raw Shrimp', 'Frozen Cooked Shrimp'],
  ]) {
    const ingredient = item(`raw ${name}`, 220, 'g');
    assert.equal(krogerPurchaseSearch(ingredient).term, name);
    assert.equal(suggestKrogerProduct(ingredient, [product(option, '1 lb')])?.quantity, '1');
    assert.equal(suggestKrogerProduct(item(name, 220, 'g'), [product(excluded, '1 lb')]), null);
  }
});

test('matches whole produce with counts while excluding prepared or wrong-color products', () => {
  const cases = [
    [item('apple', 2, 'whole'), { ...product('Large Gala Apple - Each', '1 lb'), soldBy: 'weight' }, '2'],
    [item('avocado', 1.5, 'whole'), product('Fresh Medium Ripe Avocado', '1 each'), '2'],
    [item('red bell pepper', 3, 'whole'), product('Fresh Red Hothouse Bell Pepper', '1 ct'), '3'],
    [item('lime', 3, 'whole'), product('Fresh Large Limes - Each', '1 each'), '3'],
    [item('fresh ginger', 5, 'g'), product('Organic Ginger Root', '1 lb'), '1'],
    [item('yellow onion', 2.5, 'whole'),
      { ...product('Jumbo Yellow Onions', '1 lb'), soldBy: 'weight', categories: ['Produce'] }, '3'],
  ];
  for (const [ingredient, candidate, quantity] of cases) {
    assert.equal(suggestKrogerProduct(ingredient, [candidate])?.quantity, quantity, ingredient.name);
  }
  assert.equal(suggestKrogerProduct(item('red bell pepper', 1, 'whole'), [
    product('Fresh Green Bell Pepper', '1 ct'),
    product('Mild Roasted Red Bell Peppers', '16 oz'),
  ]), null);
  assert.equal(suggestKrogerProduct(item('apple', 1, 'whole'), [product('Premium Apple Cider', '1 ct')]), null);
  assert.equal(suggestKrogerProduct(item('baby spinach', 100, 'g'), [
    product('Pear Baby Spinach Pea Stage 2 Puree', '4 oz'),
    product('Fresh Baby Spinach', '6 oz'),
  ])?.product.name, 'Fresh Baby Spinach');
});

test('uses catalog wording and preserves exact ingredient requirements', () => {
  const berries = item('frozen mixed berries', 140, 'g');
  assert.equal(suggestKrogerProduct(berries, [
    product('Triple Berry Blend Frozen Fruit', '48 oz'),
  ])?.quantity, '1');
  assert.equal(suggestKrogerProduct(berries, [
    product('Triple Berry Blend Fresh Fruit', '12 oz'),
    product('Cherry Berry Blend Frozen Fruit', '32 oz'),
  ]), null);
  const flakes = item('red pepper flakes', 2, 'g');
  assert.equal(suggestKrogerProduct(flakes, [product('Crushed Red Pepper Shaker', '1.5 oz')])?.quantity, '1');
  assert.equal(suggestKrogerProduct(flakes, [product('Yellowfin Tuna with Crushed Red Peppers', '4.5 oz')]), null);
  const beans = item('canned black beans', 130, 'g');
  assert.equal(suggestKrogerProduct(beans, [
    { ...product('Black Beans', '15.25 oz'), categories: ['Canned & Packaged'] },
  ])?.quantity, '1');
  assert.equal(suggestKrogerProduct(beans, [product('Dry Black Beans', '1 lb')]), null);
  const couscous = item('dry whole wheat couscous', 100, 'g');
  assert.equal(krogerPurchaseSearch(couscous).fallbackTerm, 'couscous');
  assert.equal(suggestKrogerProduct(couscous, [product('Plain Couscous', '10 oz')]), null);
  const soy = item('low sodium soy sauce', 45, 'ml');
  assert.equal(suggestKrogerProduct(soy, [product('Less Sodium Soy Sauce', '10 fl oz')]), null);
});

test('matches grocery ingredients measured in recipe units to compatible Kroger packages', () => {
  const cases = [
    [item('cinnamon', 1, 'tsp'), product('Ground Cinnamon Shaker', '1.62 oz'), 'Cinnamon Sticks'],
    [item('bell pepper', 1, 'medium'), product('Fresh Yellow Bell Pepper', '1 ct'), 'Mini Bell Peppers'],
    [item('spinach', 2, 'cups'), product('Tender Baby Spinach Bag Salad', '10 oz'), 'Baby Spinach & Baby Kale'],
    [item('broccoli', 3, 'cups'), product('Broccoli Florets 12 Oz', '12 oz'), 'Broccoli Florets & Cauliflower'],
    [item('sesame seeds', 1, 'tsp'), product('Sesame Seed Shaker', '2.12 oz'), 'Everything Seasoning with Sesame Seeds'],
    [item('whey protein powder, chocolate', 2, 'scoops'), product('Whey Double Rich Chocolate Protein Powder', '1.5 lb'),
      'Chocolate Peanut Butter Whey Protein Powder'],
    [item('peanut butter', 2, 'tbsp'), product('Creamy Peanut Butter', '16 oz'), 'Powdered Peanut Butter'],
    [item('chia seeds', 1, 'tbsp'), product('Whole Black Chia Seeds', '12 oz'), 'Rice and Quinoa with Chia Seeds'],
    [item('peas', 1, 'cup'), product('Frozen Sweet Green Peas', '12 oz'), 'Frozen Green Peas and Carrots'],
    [item('celery', 1, 'cup'), product('Sleeved Celery', '1 ct'), 'Carrots Celery and Broccoli Snack Tray'],
    [item('whole grain crackers', 1, 'serving'), product('Original Whole Grain Wheat Crackers', '8.5 oz'),
      'Saltine Crackers with Whole Grain Wheat'],
    [item('marinara sauce', 1.5, 'cups'), product('Marinara Pasta Sauce', '24 oz'), 'Pizza Sauce'],
    [item('breadcrumbs', 0.25, 'cup'), product('Plain Style Bread Crumbs', '15 oz'), 'Italian Style Bread Crumbs'],
    [item('parmesan', 1, 'tbsp'), product('Grated Parmesan Cheese', '5 oz tub'), 'Grated Parmesan and Romano Blend'],
  ];
  for (const [ingredient, candidate, substitute] of cases) {
    const match = suggestKrogerProduct(ingredient, [candidate]);
    assert.equal(match?.quantity, '1', ingredient.name);
    assert.equal(suggestKrogerProduct(ingredient, [{ ...candidate, name: substitute }]), null, substitute);
  }
  assert.match(suggestKrogerProduct(cases[5][0], [cases[5][1]]).purchaseNote, /Check the package label/);
  assert.equal(suggestKrogerProduct(item('marinara sauce', 1.5, 'cups'), [product('Marinara Sauce', '12 oz')])?.quantity, '2');
});

test('requires the requested cheese fat label and exposes reduced-fat search options for review', () => {
  const cheese = item('low-fat shredded cheese', 1, 'oz');
  assert.equal(krogerPurchaseSearch(cheese).fallbackTerm, 'reduced fat shredded cheese');
  assert.match(krogerPurchaseSearch(cheese).reviewNote, /Check the label/);
  assert.equal(suggestKrogerProduct(cheese, [product('Reduced Fat Sharp Cheddar Shredded Cheese', '8 oz')]), null);
  assert.equal(suggestKrogerProduct(cheese, [product('Low Fat Shredded Cheddar Cheese', '8 oz')])?.quantity, '1');
});

test('counts tuna cans and multipacks using the requested net weight per can', () => {
  const tuna = { ...item('canned tuna in water, drained', 3, 'cans'), notes: '15 oz total' };
  const can = { ...product('Chunk Light Tuna in Water', '5 oz'), price: 1, soldBy: 'unit' };
  const multipack = { ...product('Chunk Light Tuna in Water Cans', '4 pk / 5 oz'), price: 2.5, soldBy: 'unit' };
  assert.equal(krogerPurchaseSearch(tuna).term, 'tuna in water');
  assert.equal(suggestKrogerProduct(tuna, [can])?.quantity, '3');
  assert.equal(suggestKrogerProduct(tuna, [can, multipack])?.product, multipack);
  assert.equal(suggestKrogerProduct(tuna, [can, multipack])?.quantity, '1');
  assert.equal(suggestKrogerProduct(tuna, [
    product('Chunk Light Tuna in Oil', '5 oz'),
    product('Chunk Light Tuna in Water Pouch', '5 oz'),
    product('Chunk Light Tuna in Water Cans', '12 oz'),
    product('Chunk Light Tuna in Water Cans', '3 pk / 3 oz'),
  ]), null);
  const largerCans = { ...tuna, notes: '36 oz total' };
  assert.equal(suggestKrogerProduct(largerCans, [
    can, product('Chunk Light Tuna in Water Can', '12 oz'),
  ])?.quantity, '3');
  const [combined] = combineKrogerItems([{ ...tuna, id: 'a' }, { ...tuna, id: 'b' }]);
  assert.equal(suggestKrogerProduct(combined, [can])?.quantity, '6');
});
