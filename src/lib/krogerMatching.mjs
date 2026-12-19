import { combinePurchaseItems, isPlainGroceryProtein, retailGroceryName } from './groceryPurchaseItems.mjs';
import { isKrogerPackageQuantity } from './krogerCart.mjs';

const units = {
  g: ['weight', 1], gram: ['weight', 1], kg: ['weight', 1000], kilogram: ['weight', 1000],
  oz: ['weight', 28.3495], ounce: ['weight', 28.3495], lb: ['weight', 453.592], pound: ['weight', 453.592],
  ml: ['volume', 1], milliliter: ['volume', 1], l: ['volume', 1000], liter: ['volume', 1000],
  'fl oz': ['volume', 29.5735], 'fluid ounce': ['volume', 29.5735],
  tsp: ['volume', 4.92892], teaspoon: ['volume', 4.92892],
  tbsp: ['volume', 14.78675], tablespoon: ['volume', 14.78675],
  cup: ['volume', 236.588], pint: ['volume', 473.176], quart: ['volume', 946.352],
  gallon: ['volume', 3785.408], pt: ['volume', 473.176], qt: ['volume', 946.352], gal: ['volume', 3785.408],
  ct: ['count', 1], count: ['count', 1], each: ['count', 1], ea: ['count', 1],
  piece: ['count', 1], dozen: ['count', 12], pack: ['count', 1], whole: ['count', 1],
};

function measure(quantity, unit) {
  const normalized = String(unit).toLowerCase().replace(/\./g, '').trim().replace(/\s+/g, ' ');
  const definition = units[normalized] ?? units[normalized.replace(/s$/, '')];
  if (!definition || !Number.isFinite(quantity) || quantity <= 0) return null;
  return { kind: definition[0], amount: quantity * definition[1] };
}

function packageContents(size) {
  const label = String(size || '').trim().replace(/^net (?:wt|weight)\.?\s*/i, '')
    .replace(/\s*\(\d+(?:\.\d+)?\s*[a-z.\s]+\)\s*$/i, '')
    .replace(/\s+(?:bags?|box(?:es)?|bottles?|cans?|jars?|tubs?)$/i, '');
  const parts = label.match(/^(?:(\d+)\s*(?:(?:pk|pack|ct)\s*)?[x×/]\s*)?(\d+(?:\.\d+)?)\s*([a-z.\s]+)$/i);
  if (!parts) return null;
  const count = Number(parts[1] ?? 1);
  const perPackage = measure(Number(parts[2]), parts[3]);
  return count > 0 && perPackage ? { count, perPackage } : null;
}

function packageMeasure(size) {
  const contents = packageContents(size);
  if (!contents) return null;
  const { count, perPackage } = contents;
  return { kind: perPackage.kind, amount: count * perPackage.amount };
}

function words(name) {
  return String(name).toLowerCase().match(/[a-z0-9]+/g)?.map((word) =>
    word.replace(/(ches|shes|atoes|oes)$/, (ending) => ending.slice(0, -2))
      .replace(/ie(s)$/, 'y').replace(/([^s])s$/, '$1')) ?? [];
}

const cookedMeasure = /\bcooked\b/i;
const preparedProduct = /\b(?:fully cooked|pre[- ]?cooked|ready[- ]to[- ](?:eat|heat|serve)|rotisserie|canned|deli)\b/i;
const cookAtHome = /^(?:(?:(?:white|brown|jasmine|basmati|wild|long[- ]grain|short[- ]grain) )*rice|(?:whole wheat )?(?:pasta|spaghetti|penne|macaroni)|quinoa|(?:(?:boneless|skinless) )*chicken breasts?|ground (?:beef|turkey|chicken))$/i;
const purchaseForm = /\b(?:raw|dry|uncooked)\b/gi;

// USDA Food Buying Guide purchase yields, except jasmine, which uses regular
// long-grain white rice as an estimate. One dry pound yields this many cooked cups.
const cookedCupsPerDryPound = { 'white rice': 7, 'jasmine rice': 7, quinoa: 6.6 };
const cannedBeans = {
  'black beans': 10.5 / 15.5,
  'kidney beans': 10 / 15.5,
  chickpeas: 9.6 / 15,
};
const cannedTunaInWater = /^(?:canned )?tuna in water(?: drained)?$/;
// Approximate edible grams per cup or per piece, based on USDA household portions.
// Counts are only used against catalog products sold by count.
const produce = {
  apple: {},
  banana: {},
  avocado: {},
  lemon: {},
  lime: {},
  onion: { gramsPerMediumPiece: 110 },
  'red onion': { gramsPerMediumPiece: 110 },
  'yellow onion': { gramsPerMediumPiece: 110 },
  zucchini: { gramsPerMediumPiece: 196 },
  'romaine lettuce': { gramsPerCup: 47, piecesPerCup: 0.5 },
  cucumber: { gramsPerCup: 119, piecesPerCup: 1 },
  tomato: { gramsPerCup: 180, piecesPerCup: 3 },
  'green onion': { gramsPerCup: 100, piecesPerCup: 4 },
  ginger: { gramsPerCup: 96, piecesPerCup: 6.4 },
};
const spinachExclusions = /\b(?:blends?|with|dip|pasta|tortillas?|creamed|souffl[eé]|spring mix|arugula|feta|kale)\b/;
// Household portions and package labels give approximate shopping weights.
const ingredientRules = {
  cinnamon: {
    term: 'ground cinnamon', gramsPerCup: 124.8, include: /\b(?:ground cinnamon|cinnamon ground)\b/,
    exclude: /\b(?:sugar|blend|mix|flavo[u]?r(?:ed)?)\b/,
  },
  'bell pepper': {
    term: 'bell pepper', fresh: 'bell pepper', gramsPerMediumPiece: 119, include: /\bbell peppers?\b/,
    exclude: /\b(?:mini|stuffed|roasted|sliced|chopped|diced|celery|onions?|seeds?|corn|with|blends?)\b/,
  },
  'low-fat shredded cheese': {
    term: 'low fat shredded cheese', fallbackTerm: 'reduced fat shredded cheese',
    include: /^(?=.*\blow[- ]fat\b)(?=.*\bshredded\b)(?=.*\bcheese\b)/,
    exclude: /\b(?:fat[- ]free|nonfat|vegan|plant[- ]based|dairy[- ]free|imitation)\b/,
    reviewNote: 'Check the label if choosing reduced-fat cheese.',
  },
  spinach: {
    term: 'fresh spinach', fallbackTerm: 'spinach', fresh: 'spinach', gramsPerCup: 30, include: /\bspinach\b/,
    exclude: spinachExclusions,
  },
  'baby spinach': {
    term: 'baby spinach', fallbackTerm: 'fresh spinach', fresh: 'spinach', gramsPerCup: 30,
    include: /\bbaby spinach\b/,
    exclude: spinachExclusions,
  },
  broccoli: {
    term: 'fresh broccoli florets', fallbackTerm: 'broccoli florets', fresh: 'broccoli',
    gramsPerCup: 453.592 / 7.125, include: /\bbroccoli florets?\b/,
    exclude: /\b(?:blends?|with|stir[- ]fry|cauliflower|carrots?|cheddar|seasoned)\b/,
  },
  'sesame seeds': {
    term: 'sesame seeds', gramsPerCup: 144, include: /\bsesame seeds?\b/,
    exclude: /\b(?:toasted|roasted|oil|paste|tahini|crackers?|chips?|bars?|toppings?|blends?|with|seasoning)\b/,
  },
  'whey protein powder chocolate': {
    term: 'chocolate whey protein powder', gramsPerServingUnit: { scoop: 47 },
    include: /^(?=.*\bwhey\b)(?=.*\bprotein\b)(?=.*\bchocolate\b)(?=.*\bpowder\b)/,
    exclude: /\b(?:ready[- ]to[- ]drink|shakes?|bars?|vegan|banana|peanut butter|cookies?|mint|strawberry|white chocolate|sample)\b/,
  },
  'peanut butter': {
    term: 'peanut butter', gramsPerCup: 256, include: /\bpeanut butter\b/,
    exclude: /\b(?:powder(?:ed)?|pretzels?|crackers?|cookies?|cand(?:y|ies)|cups?|cereal|bars?|flavo[u]?r(?:ed)?|chocolate|jelly|sauce|ice cream|dog|treats?)\b/,
  },
  'chia seeds': {
    term: 'chia seeds', gramsPerCup: 192, include: /\bchia seeds?\b/,
    exclude: /\b(?:with|ground|oil|powder|blends?|rice|quinoa|bagels?|cereal|bread|crackers?|pouch(?:es)?|bars?)\b/,
  },
  'frozen mixed berries': {
    term: 'frozen berry blend', fallbackTerm: 'frozen mixed berries', requiresFrozen: true,
    include: /\b(?:berry (?:blend|medley)|mixed berries)\b/,
    exclude: /\b(?:cherr(?:y|ies)|smoothies?|pops?|sandwiches|sauces?|desserts?|ice cream|yogurt|with|sweetened)\b/,
  },
  'red pepper flakes': {
    term: 'crushed red pepper', include: /\b(?:crushed red peppers?|red pepper flakes)\b/,
    exclude: /\b(?:with|tuna|salmon|oil|seasoning blend|sauces?|paste|mixed)\b/,
  },
  'low sodium soy sauce': {
    term: 'low sodium soy sauce', include: /^(?=.*\blow[- ]sodium\b)(?=.*\bsoy sauce\b)/,
    exclude: /\b(?:teriyaki|marinade|glaze)\b/,
    reviewNote: 'Kroger may label alternatives as less sodium. Check the bottle if you have a sodium requirement.',
  },
  'yukon gold potato': {
    term: 'Yukon Gold potatoes', fresh: 'yukon gold potato', include: /\byukon gold potatoes?\b/,
    exclude: /\b(?:seasoned|with|mashed|roasted|fries)\b/,
    reviewNote: 'Check the variety if choosing a package labeled gold potatoes.',
  },
  peas: {
    term: 'frozen green peas', fallbackTerm: 'green peas', gramsPerCup: 134,
    include: /\bgreen peas\b/,
    exclude: /\b(?:canned|dry|dried|split|snap|snow|carrots?|blends?|mix(?:ed)?|with|crunchy|roasted|wasabi|salted)\b/,
    frozenOrFreshPeas: true,
  },
  celery: {
    term: 'celery', fallbackTerm: 'fresh celery', fresh: 'celery',
    gramsPerCup: 101, piecesPerCup: 1 / 4, include: /\bcelery\b/,
    exclude: /\b(?:seeds?|roots?|flakes?|salt|tray|with|dip|carrots?|broccoli|peanut butter|cream)\b/,
  },
  'whole grain crackers': {
    term: 'whole grain crackers', gramsPerServingUnit: { serving: 30 },
    include: /^(?=.*\b(?:whole[- ]grain|100% whole[- ]wheat)\b)(?=.*\bcrackers?\b)/,
    exclude: /\b(?:with whole[- ]grain|sandwich|cheddar|peanut butter|sun[- ]?dried|rosemary|ranch|spicy)\b/,
  },
  'marinara sauce': {
    term: 'marinara sauce', gramsPerCup: 250, include: /\bmarinara\b.*\bsauce\b/,
    exclude: /\b(?:kit|meal|meatballs?|sausage|dipping cups?|pizza sauce)\b/,
  },
  breadcrumbs: {
    term: 'plain breadcrumbs', fallbackTerm: 'plain bread crumbs', gramsPerCup: 132,
    include: /\bbread[ -]?crumbs?\b/, exclude: /\b(?:italian|seasoned|panko|gluten[- ]free)\b/,
  },
  parmesan: {
    term: 'grated parmesan', gramsPerCup: 80,
    include: /^(?=.*\b(?:parmesan|parmigiano[- ]reggiano)\b)(?=.*\bgrated\b)/,
    exclude: /\b(?:blend|romano|asiago|shredded|crisps?|sauce|dressing|dairy[- ]free)\b/,
  },
};
const pantryGramsPerCup = {
  'brown rice': 453.592 / 2.125,
  'dry brown rice': 453.592 / 2.125,
  cumin: 100.8,
  'chili powder': 128,
  'garlic powder': 148.8,
  paprika: 110.4,
  ketchup: 272,
};
const dryPasta = /\bwhole wheat (?:pasta|spaghetti|penne|rotini|macaroni)\b/i;
const freshProduceExclusions = /\b(?:chips?|powder|dried|canned|paste|pur[eé]e|pickled|juice|smoothies?|seasoning|soup|sauce|noodles?|flavo[u]?r(?:ed)?|frozen|kits?|ale|beer|rings|cake|loaf|bread|muffins?|bakery|guacamole|spread|dressing|cider|vinegar|pies?|candied|caramel|fresh cut|diced|sliced|julienne)\b/i;
const matchingEggSize = /\b(?:small|medium|extra[- ]large|large|jumbo)\b/i;
const reheatableProduct = /\b(?:microwav(?:e)?able|ready rice|heat and serve|\d+[- ]seconds?)\b/i;
const preparedProtein = /\b(?:smoked|cured|marinated|seasoned|dry rub(?:bed)?|breaded|bread crumbs|glazed|stuffed|roasted|grilled|nuggets?|burgers?|patties|with|cat food|dog food)\b/i;

export function combineKrogerItems(items) {
  return combinePurchaseItems(items.filter((item) => !item.checked).map((item) => {
    const search = krogerTunaSearch(item);
    if (!search?.perCan) return item;
    // Store a per-can size before merging so repeated rows retain their original unit weight.
    const ounces = search.perCan.amount / units.oz[1];
    return { ...item, packageSize: `${Number(ounces.toFixed(2))} oz per can` };
  }));
}

function cleanName(name) {
  return name.toLowerCase().replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim();
}

function leanMeat(name) {
  const meat = name.match(/\bground (beef|turkey|chicken)\b/i)?.[0];
  const percent = name.match(/\b(\d{2})\s*%\s*lean\b/i) ?? name.match(/\b(\d{2})\s*\/\s*\d{1,2}\b/);
  return meat && percent ? { meat, lean: Number(percent[1]) } : null;
}

function krogerTunaSearch(item) {
  if (!cannedTunaInWater.test(cleanName(item.name)) || !/^cans?$/i.test(String(item.unit).trim())) return null;
  const statedSize = packageMeasure(String(item.packageSize ?? '').replace(/\s+per can$/i, ''));
  const totalLabel = [item.packageSize, item.notes].find((label) => /\s+total\s*$/i.test(label));
  const total = packageMeasure(totalLabel?.replace(/\s+total\s*$/i, ''));
  const count = Number(item.quantity);
  const perCan = statedSize?.kind === 'weight' ? statedSize
    : total?.kind === 'weight' && count > 0 ? { kind: 'weight', amount: total.amount / count } : null;
  return {
    term: 'tuna in water', fallbackTerm: 'tuna in water can', waterPackedTuna: true, perCan,
    include: /\btuna in water\b/,
    exclude: /\b(?:oil|pouch(?:es)?|packets?|kits?|salad|seasoned|flavo[u]?r(?:ed)?|vegan|plant[- ]based)\b/,
  };
}

export function krogerPurchaseSearch(item) {
  const retailName = retailGroceryName(item.name);
  const name = cleanName(retailName);
  const unit = String(item.unit).toLowerCase().trim();
  const staple = cleanName(name.replace(cookedMeasure, '').replace(/\bbreakfast potatoes\b/, 'potatoes'));
  const cooked = !preparedProduct.test(name)
    && ((cookedMeasure.test(name) && item.notes !== 'Added manually')
      || cookedMeasure.test(unit) || cookedMeasure.test(item.packageSize));
  const cookedVolume = cooked && measure(Number(item.quantity), unit.replace(cookedMeasure, ''));
  const cookedYield = cookedCupsPerDryPound[staple];
  const needsQuantityReview = cooked && !(cookedYield && cookedVolume?.kind === 'volume');
  if (cooked) {
    return {
      term: cookAtHome.test(staple) || staple === 'potatoes' ? staple : item.name,
      fallbackTerm: { 'white rice': 'long grain white rice', quinoa: 'dry quinoa' }[staple],
      needsQuantityReview,
      cookBeforeEating: Boolean(cookedYield),
      plainGrain: cookedYield ? staple : null,
      ...(needsQuantityReview ? {} : {
        target: measure(cookedVolume.amount / 236.588 / cookedYield, 'lb'),
        purchaseNote: 'Estimated dry amount from the cooked recipe quantity.',
      }),
    };
  }

  const meat = leanMeat(name);
  if (meat) {
    const ratioTerm = `${meat.meat} ${meat.lean}/${100 - meat.lean}`;
    return meat.meat === 'ground turkey' && meat.lean === 99
      ? { ...meat, term: '99% lean ground turkey', fallbackTerm: ratioTerm }
      : { ...meat, term: ratioTerm, fallbackTerm: meat.meat };
  }
  const bean = name.replace(/\b(?:canned|drained|rinsed)\b/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^garbanzo beans?$/, 'chickpeas');
  if (/\b(?:canned|drained)\b/.test(name) && Object.hasOwn(cannedBeans, bean)) {
    return { term: bean + ' canned', bean, drainedYield: /\bdrained\b/.test(name) ? cannedBeans[bean] : null };
  }
  if (dryPasta.test(name) && !preparedProduct.test(name)) return {
    term: name.replace(purchaseForm, '').trim(),
    pastaShape: name.match(/\b(?:spaghetti|penne|rotini|macaroni)\b/)?.[0] ?? '',
    wholeWheatPasta: true,
    cookBeforeEating: true,
  };
  if (/^(?:whole )?eggs?$/.test(name)) {
    const size = unit.match(matchingEggSize)?.[0].replace('-', ' ') || '';
    return { term: [size, 'eggs'].filter(Boolean).join(' '), eggSize: size };
  }
  const tuna = krogerTunaSearch(item);
  if (tuna) return tuna;
  const produceName = name.replace(/^fresh /, '');
  const bellPepper = produceName.match(/^(?:(red|green|yellow|orange) )?bell peppers?$/);
  if (bellPepper) {
    return { ...ingredientRules['bell pepper'], term: produceName, pepperColor: bellPepper[1] };
  }
  if (/^(?:dry )?whole wheat couscous$/.test(name)) {
    return { term: 'whole wheat couscous', fallbackTerm: 'couscous', cookBeforeEating: true, plainGrain: 'couscous',
      reviewNote: 'Check for whole wheat on the package.' };
  }
  const ingredientKey = {
    'bread crumbs': 'breadcrumbs', 'low fat shredded cheese': 'low-fat shredded cheese',
    'low-sodium soy sauce': 'low sodium soy sauce', 'yukon gold potatoes': 'yukon gold potato',
    'chocolate whey protein powder': 'whey protein powder chocolate',
  }[name] ?? name;
  if (Object.hasOwn(ingredientRules, ingredientKey)) {
    const rule = ingredientRules[ingredientKey];
    const grams = rule.gramsPerServingUnit?.[unit.replace(/s$/, '')];
    return grams ? { ...rule, target: measure(Number(item.quantity) * grams, 'g'),
      purchaseNote: `Shopping estimate of ${grams} g per ${unit.replace(/s$/, '')}. Check the package label.` } : rule;
  }
  const fresh = {
    apples: 'apple', avocados: 'avocado', bananas: 'banana', lemons: 'lemon', limes: 'lime',
    tomatoes: 'tomato', 'green onions': 'green onion', 'red onions': 'red onion', 'yellow onions': 'yellow onion',
  }[produceName] ?? produceName;
  if (Object.hasOwn(produce, fresh)) {
    return {
      term: fresh === 'avocado' && unit === 'medium' ? 'medium avocado'
        : { ginger: 'fresh ginger root', onion: 'fresh yellow onion', zucchini: 'zucchini squash' }[fresh] ?? item.name,
      fresh, ...produce[fresh],
    };
  }

  const unqualifiedName = name.replace(purchaseForm, '').replace(/\s+/g, ' ').trim();
  if (isPlainGroceryProtein(name)) {
    return { term: unqualifiedName, cookBeforeEating: true, plainProtein: true };
  }
  const cookBeforeEating = unqualifiedName !== name && cookAtHome.test(unqualifiedName);
  return {
    term: cookBeforeEating ? unqualifiedName : retailName,
    cookBeforeEating,
    plainGrain: cookBeforeEating && /\brice$/.test(unqualifiedName) ? unqualifiedName : null,
    gramsPerCup: pantryGramsPerCup[name],
  };
}

function productMatches(item, purchase, product) {
  const description = cleanName(product.name);
  if (purchase.cookBeforeEating && (cookedMeasure.test(description) || preparedProduct.test(description)
    || reheatableProduct.test(description))) return false;
  if (purchase.plainGrain && /\b(?:blends?|mix|flour|flakes|pouches?|seasoned|salad|stuffing|cakes?|fried|with)\b/.test(description)) return false;
  if (purchase.plainGrain === 'quinoa' && /\b(?:rice|lentils?|grains)\b/.test(description)) return false;
  if (purchase.plainProtein && (preparedProtein.test(description)
    || (/\bshrimp\b/.test(purchase.term) && !/\b(?:raw|uncooked)\b/.test(description)))) return false;
  if (purchase.meat) {
    return description.includes(purchase.meat) && leanMeat(description)?.lean === purchase.lean
      && !/\b(?:patties|burgers?|meatballs?|seasoned)\b/.test(description) && !preparedProduct.test(description);
  }
  if (purchase.bean) {
    if (/\b(?:dry|dried|refried|soup|roasted|frozen|bags?|chili style|seasoned|with)\b/.test(description)) return false;
    if (product.categories?.length && !product.categories.includes('Canned & Packaged')
      && !/\b(?:canned|cans?)\b/.test(description)) return false;
    return purchase.bean === 'chickpeas' ? /\b(?:chickpeas?|garbanzo beans?)\b/.test(description) : description.includes(purchase.bean);
  }
  if (purchase.wholeWheatPasta) {
    return /\bwhole (?:wheat|grain)\b/.test(description)
      && /\b(?:pasta|spaghetti|penne|rigatoni|rotini|macaroni|fusilli|linguine|fettuccine)\b/.test(description)
      && !/\b(?:gluten[- ]free|rice|chickpeas?|lentils?|corn|quinoa|ready)\b/.test(description)
      && (!purchase.pastaShape || description.includes(purchase.pastaShape));
  }
  if (purchase.eggSize !== undefined) {
    return /\beggs?\b/.test(description) && !/\b(?:liquid|whites|bites|substitute|boiled)\b/.test(description)
      && (!purchase.eggSize || description.match(matchingEggSize)?.[0].replace('-', ' ') === purchase.eggSize);
  }
  if ((purchase.fresh || /^(?:garlic|berries)$/.test(cleanName(item.name))) && freshProduceExclusions.test(description)) return false;
  if (purchase.fresh && product.categories?.length && !product.categories.includes('Produce')) return false;
  if (purchase.requiresFrozen && product.temperature !== 'Frozen' && !/\bfrozen\b/.test(description)) return false;
  if (purchase.frozenOrFreshPeas && !/\b(?:frozen|fresh)\b/.test(description)) return false;
  if (purchase.pepperColor && !words(description).includes(purchase.pepperColor)) return false;
  if (purchase.include) return purchase.include.test(description) && !purchase.exclude.test(description);
  if (purchase.fresh === 'avocado' && String(item.unit).toLowerCase().trim() === 'medium'
    && /\b(?:large|small|jumbo|mini)\b/.test(description)) return false;
  if (cleanName(item.name) === 'cumin' && /\b(?:whole|seeds?)\b/.test(description)) return false;
  if (purchase.fresh === 'green onion' && /\bbulbs?\b/.test(description)) return false;
  if (cleanName(item.name) === 'berries') return /\b(?:berries|strawberries|blueberries|raspberries|blackberries)\b/.test(description);
  if (purchase.fresh === 'green onion' && /\bscallions?\b/.test(description)) return true;
  const terms = words(purchase.cookBeforeEating ? purchase.term : purchase.fresh ?? item.name);
  const productTerms = words(description);
  return terms.length > 0 && terms.every((term) => productTerms.includes(term));
}

function comparableAmount(item, purchase, target, product, size) {
  const name = cleanName(item.name);
  const unit = String(item.unit).toLowerCase().trim();
  const count = Number(item.quantity);
  const countAmount = { kind: 'count', amount: count };
  const description = cleanName(product.name);

  if (purchase.waterPackedTuna) {
    const contents = packageContents(product.size);
    // A plain 5 oz water-packed tuna product is typically a can. Other formats
    // need a reliable can count and the requested net weight per can.
    const standardCan = measure(5, 'oz');
    const perCan = purchase.perCan ?? standardCan;
    const hasCanLabel = /\bcans?\b/.test(description);
    if (contents?.perPackage.kind !== 'weight'
      || (!hasCanLabel && Math.abs(perCan.amount - standardCan.amount) > 0.5)
      || Math.abs(contents.perPackage.amount - perCan.amount) > 0.5) return {};
    return { target: countAmount, size: { kind: 'count', amount: contents.count },
      purchaseNote: 'Package count uses net can weight. The drained weight will be lower.' };
  }

  if (purchase.fresh === 'banana' && /\bbunch\b/.test(description) && (!target || target.kind === 'count')) {
    const bunch = description.match(/\b(\d+)\s*[-–]\s*\d+\s+bananas\b/);
    if (bunch) return { target: countAmount, size: { kind: 'count', amount: Number(bunch[1]) },
      purchaseNote: 'Kroger lists this product as a bunch. The displayed price may be per pound.' };
  }
  if (!size) return {};
  if (purchase.drainedYield && target?.kind === 'weight' && size.kind === 'weight') {
    return { target, size: { ...size, amount: size.amount * purchase.drainedYield },
      purchaseNote: 'Estimated using the drained yield of canned beans.' };
  }
  if (purchase.eggSize !== undefined || (purchase.fresh && (target?.kind === 'count' || /^(?:small|medium|large)$/.test(unit)))) {
    const looseProduce = /^(?:apple|(?:red |yellow )?onion|zucchini)$/.test(purchase.fresh ?? '')
      && product.soldBy === 'weight' && !/\b(?:bags?|packs?|trays?|box(?:es)?|bunch(?:es)?)\b/.test(description);
    if (purchase.fresh && size.kind === 'weight' && (looseProduce || /\beach$/.test(description))) {
      return { target: target ?? countAmount, size: { kind: 'count', amount: 1 },
        purchaseNote: 'Kroger lists this item individually. The displayed price may be per pound.' };
    }
    if ((unit === 'medium' || target?.kind === 'count') && purchase.gramsPerMediumPiece && size.kind === 'weight') {
      return { target: measure(count * purchase.gramsPerMediumPiece, 'g'), size,
        purchaseNote: 'Estimated purchase weight from the produce count.' };
    }
    return { target: target ?? countAmount, size };
  }
  if (name === 'garlic' && /^cloves?$/.test(unit)) {
    if (size.kind === 'count' && !/\b(?:peeled|minced)\b/.test(description)) {
      return { target: { kind: 'count', amount: count / 6 }, size,
        purchaseNote: 'Estimated at six cloves per bulb.' };
    }
    if (size.kind === 'weight' && /\bpeeled\b/.test(description) && !/\bminced\b/.test(description)) {
      return { target: measure(count * 3, 'g'), size, purchaseNote: 'Estimated from the number of cloves.' };
    }
    return {};
  }
  if (/\bbread\b/.test(name) && /^slices?$/.test(unit) && size.kind === 'weight') {
    return { target: measure(count * 32, 'g'), size, purchaseNote: 'Estimated from the number of bread slices.' };
  }
  if (target?.kind === 'volume' && purchase.gramsPerCup && size.kind === 'weight') {
    return { target: measure(target.amount / 236.588 * purchase.gramsPerCup, 'g'), size,
      purchaseNote: 'Estimated purchase weight from the recipe volume.' };
  }
  if (target?.kind === 'volume' && purchase.piecesPerCup && size.kind === 'count') {
    return { target: { kind: 'count', amount: target.amount / 236.588 * purchase.piecesPerCup }, size,
      purchaseNote: 'Estimated produce count from the recipe volume.' };
  }
  return { target, size };
}

export function krogerTotalPriceCents(product, quantity) {
  if (product?.soldBy !== 'unit' || !Number.isFinite(product.price) || product.price <= 0
    || !isKrogerPackageQuantity(quantity)) return null;
  return Math.round(product.price * 100) * quantity;
}

export function suggestKrogerProduct(item, products) {
  const purchase = krogerPurchaseSearch(item);
  if (purchase.needsQuantityReview) return null;
  const count = Number(item.quantity);
  const packageSize = packageMeasure(item.packageSize);
  const direct = measure(count, item.unit);
  if (!Number.isFinite(count) || count <= 0) return null;
  const perPackage = packageSize && (!direct || direct.kind === 'count') ? packageSize.amount : null;
  const target = purchase.target ?? (perPackage ? { kind: packageSize.kind, amount: count * perPackage } : direct);

  const matches = products.flatMap((product, index) => {
    if (!productMatches(item, purchase, product)) return [];
    const amount = comparableAmount(item, purchase, target, product, packageMeasure(product.size));
    if (!amount.target || !amount.size || amount.size.kind !== amount.target.kind) return [];
    const ratio = amount.size.amount / amount.target.amount;
    const quantity = Math.ceil(1 / ratio - 0.000001);
    if (!isKrogerPackageQuantity(quantity)) return [];
    return [{
      product, quantity, index,
      totalPrice: krogerTotalPriceCents(product, quantity),
      extra: quantity * ratio - 1,
      purchaseNote: amount.purchaseNote ?? purchase.purchaseNote,
    }];
  });
  const comparePrices = matches.every(({ totalPrice }) => totalPrice !== null);
  matches.sort((a, b) => {
    if (comparePrices && a.totalPrice !== b.totalPrice) return a.totalPrice - b.totalPrice;
    const surplus = a.extra - b.extra;
    return Math.abs(surplus) > 0.000001 ? surplus : a.quantity - b.quantity || a.index - b.index;
  });
  const best = matches[0];
  return best ? { product: best.product, quantity: String(best.quantity), purchaseNote: best.purchaseNote } : null;
}
