import OpenAI from 'openai';
import { createHash, randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { createAiCompletion } from '@/lib/aiUsage';
import { combinePurchaseItems, retailGroceryName } from './groceryPurchaseItems.mjs';
import { groceryDateAfter, groceryWindowDays, parseGroceryDate } from './groceryDates.mjs';

const groceryMeal = {
  includeInGroceries: true,
  isCompleted: false,
  ingredients: { isEmpty: false },
};

export async function plannedGroceryRange({ userId, today }) {
  const where = { userId, meals: { some: groceryMeal } };
  const first = await prisma.mealPlan.findFirst({
    where: { ...where, date: { gte: today } },
    orderBy: { date: 'asc' },
    select: { date: true },
  });
  if (!first) return { start: today, end: groceryDateAfter(today, groceryWindowDays - 1) };

  const start = parseGroceryDate(first.date.toISOString().slice(0, 10));
  const last = await prisma.mealPlan.findFirst({
    where: { ...where, date: { gte: start, lt: groceryDateAfter(start, groceryWindowDays) } },
    orderBy: { date: 'desc' },
    select: { date: true },
  });
  return { start, end: last ? parseGroceryDate(last.date.toISOString().slice(0, 10)) : start };
}

export function normalizeStoreItems(items = [], summaryId) {
  return (Array.isArray(items) ? items : []).map((item, index) => ({
    id: item?.id || `${summaryId || 'item'}-${index}`,
    name: item?.notes === 'Added manually' ? (item.name || `Item ${index + 1}`)
      : retailGroceryName(item?.name || `Item ${index + 1}`),
    quantity: typeof item?.quantity === 'number' ? item.quantity : Number(item?.quantity) || 0,
    unit: item?.unit || '',
    packageSize: item?.packageSize || '',
    notes: item?.notes || '',
    checked: Boolean(item?.checked),
  }));
}

export async function loadGroceryIngredients({ userId, start, end }) {
  const plans = await prisma.mealPlan.findMany({
    where: { userId, date: { gte: start, lt: groceryDateAfter(end, 1) } },
    select: { meals: {
      where: groceryMeal,
      select: { ingredients: true, cookServings: true, recipeYield: true },
    } },
  });
  const raw = new Map();
  const scaled = new Map();
  for (const { meals } of plans) {
    for (const meal of meals) {
      const multiplier = Math.max(1, Number(meal.cookServings) || 1) / Math.max(1, Number(meal.recipeYield) || 1);
      for (const ingredient of meal.ingredients) {
        const line = ingredient.trim().replace(/\s+/g, ' ');
        if (!line) continue;
        const key = line.toLowerCase();
        raw.set(key, { item: line, count: (raw.get(key)?.count ?? 0) + 1 });
        const scaledLine = multiplier === 1 ? key : `${key} (scale recipe quantity × ${multiplier})`;
        scaled.set(scaledLine, (scaled.get(scaledLine) ?? 0) + 1);
      }
    }
  }
  const entries = [...scaled.entries()].sort();
  return {
    rawItems: [...raw.values()].sort((a, b) => a.item.localeCompare(b.item)),
    inputLines: entries.map(([line, count]) => count > 1 ? `${line} (used in ${count} recipes)` : line),
    fingerprint: createHash('sha256').update(JSON.stringify(entries)).digest('hex'),
  };
}

export function matchesGroceryIngredients(summary, fingerprint) {
  return summary?.sourceFingerprint === fingerprint;
}

const SHOP_SCHEMA = {
  name: 'shopping_list',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['items'],
    properties: {
        items: {
          type: 'array',
          maxItems: 80,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'quantity', 'unit', 'packageSize', 'notes'],
          properties: {
            name: { type: 'string' },
            quantity: { anyOf: [{ type: 'number' }, { type: 'integer' }] },
            unit: { type: 'string' },
            packageSize: { type: 'string' },
            notes: { type: 'string' },
          },
        },
      },
    },
  },
};

async function generateStoreItems({ userId, unitSystem, inputLines }) {
  if (!inputLines.length) return [];
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 45000, maxRetries: 0 });
  if (!openai.apiKey) throw new Error('Missing OPENAI_API_KEY server env var');

  const completion = await createAiCompletion(openai, userId, 'grocery_refresh', {
    max_completion_tokens: 2500,
    messages: [{
      role: 'user',
      content: `You are a grocery planner. Convert recipe ingredient lines into a consolidated list of products to purchase. Respect the requested unit system (${unitSystem}). Apply each serving multiplier and count a line marked “used in N recipes” N times.

Input lines:
${inputLines.map((line) => `- ${line}`).join('\n')}

Guidelines:
- Give the product name as sold at a grocery store. For meat and seafood the shopper will cook, use the cut and weight before cooking, and omit the words "raw" and "uncooked" from the product name. Use names like "boneless skinless chicken breast" or "salmon fillet". Keep "raw" when it identifies a specific retail product, such as raw honey. Use the dry product for grains and pasta.
- Carry forward quantities already expressed as purchased. Apply the serving multiplier, but do not apply a cooked yield to a raw or dry amount or a draining yield to the net weight of a can.
- Convert cooked recipe amounts to raw or dry amounts using a yield appropriate to the food, cut, and preparation. Grains can gain weight and volume while meat can lose weight. Never copy a cooked amount into a raw or dry purchase.
- Preserve the required retail form of items explicitly bought ready to eat, precooked, rotisserie, canned, or frozen.
- When a yield is estimated, use notes to give the original cooked amount and say that the purchase amount is estimated. When information is insufficient to estimate a yield, keep the amount explicitly marked as cooked in the unit (for example, "oz cooked"), leave packageSize empty, and note that the purchase amount needs review.
- Combine matching purchase forms across all meals before rounding. Keep unconverted cooked amounts separate from purchase amounts. Use weight for products sold by weight, including meat, dry rice, and dry pasta, even if the recipe uses cups. After a conversion, keep the unit field to a plain measurement unit and the product name to its retail form. Only supply a package size if the quantity counts packages of that size.
- Use retail forms and units for common ingredients. Convert medium produce to counts, garlic cloves to bulbs, bread slices to a loaf or purchase weight, and drained beans to the weight or number of cans to buy before draining. Preserve stated dietary and product requirements such as whole wheat and the lean percentage of ground meat.
- Keep recipe preparation instructions such as finely chopped, diced after purchase, or for garnish out of the retail name. Keep descriptors that identify the required product as sold, such as ground cinnamon, shredded cheese, or tuna packed in water.
- Use one canonical retail name and measurement unit for each purchase form. For foods sold by weight, such as dry spices, spreads, grated cheese, and chopped produce, express recipe volumes as a purchase weight when you have a reliable food-specific conversion. Use volume for products sold by volume and a count for items sold individually. If the recipe gives scoops or servings, only convert when a reliable weight or volume per scoop or serving is supplied. Keep the original measure when a reliable conversion is unavailable.
- Record the original recipe amount in notes when estimating a purchase weight. Leave packageSize empty for an amount of food so the retailer can use actual catalog sizes to determine the number of packages.
- Preserve partial quantities through consolidation. A recipe using part of a can, bulb, or loaf contributes only that amount. Do not round each recipe to a purchase package. Leave the final package rounding to the retailer matcher when the purchase amount can be represented by weight, volume, or count.
- Keep names generic unless a specific product is required. Return no more than 80 store items.
Respond only with JSON matching the schema.`,
    }],
    response_format: { type: 'json_schema', json_schema: SHOP_SCHEMA },
    temperature: 0.2,
  });

  let content = completion.choices?.[0]?.message?.content ?? '';
  if (content.trim().startsWith('```')) {
    content = content.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  }
  const parsed = JSON.parse(content);
  if (!Array.isArray(parsed.items)) throw new Error('Invalid grocery summary');
  return combinePurchaseItems(normalizeStoreItems(parsed.items));
}

const pendingSummaries = new Map();

export async function refreshStoreSummary({ userId, start, end, unitSystem = 'imperial', forceRefresh = false }) {
  const scope = { userId, start, end, unitSystem };
  const where = { userId_start_end_unitSystem: scope };
  const [ingredients, existing] = await Promise.all([
    loadGroceryIngredients(scope),
    prisma.grocerySummary.findUnique({ where }),
  ]);
  const { fingerprint, inputLines } = ingredients;
  if (!forceRefresh && matchesGroceryIngredients(existing, fingerprint)) return { summary: existing, cached: true };
  if (!forceRefresh && existing?.clearedAt && !existing.sourceFingerprint) {
    const saved = await prisma.grocerySummary.updateMany({
      where: { id: existing.id, updatedAt: existing.updatedAt },
      data: { sourceFingerprint: fingerprint },
    });
    return saved.count ? { summary: { ...existing, sourceFingerprint: fingerprint }, cached: true } : null;
  }

  const key = JSON.stringify([scope, fingerprint]);
  const pending = pendingSummaries.get(key);
  if (pending) return pending;
  const preparation = (async () => {
    const generated = await generateStoreItems({ userId, unitSystem, inputLines });
    if ((await loadGroceryIngredients(scope)).fingerprint !== fingerprint) return null;

    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await prisma.grocerySummary.findUnique({ where });
      if ((!forceRefresh || current?.updatedAt.getTime() !== existing?.updatedAt.getTime())
        && matchesGroceryIngredients(current, fingerprint)) return { summary: current, cached: true };
      const previous = normalizeStoreItems(current?.items, current?.id);
      const manual = previous.filter(({ notes }) => notes === 'Added manually');
      const itemKey = ({ name, quantity, unit, packageSize }) => JSON.stringify([name.toLowerCase(), quantity, unit, packageSize]);
      const byItem = new Map(previous.filter(({ notes }) => notes !== 'Added manually').map((item) => [itemKey(item), item]));
      const items = [...generated.map((item) => {
        const matchKey = itemKey(item);
        const prior = byItem.get(matchKey);
        byItem.delete(matchKey);
        return { ...item, id: prior?.id ?? randomUUID(), checked: prior?.checked ?? false };
      }), ...manual];
      const data = { items, sourceFingerprint: fingerprint, note: items.length ? null : 'No ingredients found', clearedAt: null };
      const saved = current
        ? await prisma.grocerySummary.updateMany({ where: { id: current.id, updatedAt: current.updatedAt }, data })
        : await prisma.grocerySummary.createMany({ data: { ...scope, ...data }, skipDuplicates: true });
      if (saved.count) return { summary: await prisma.grocerySummary.findUnique({ where }), cached: false };
    }
    return null;
  })();
  pendingSummaries.set(key, preparation);
  try {
    return await preparation;
  } finally {
    pendingSummaries.delete(key);
  }
}

export async function refreshStoreSummariesForDates({ userId, dates }) {
  const changedDays = (dates ?? []).map((value) => value instanceof Date
    ? parseGroceryDate(value.toISOString().slice(0, 10))
    : parseGroceryDate(String(value).slice(0, 10))).filter(Boolean);
  if (!changedDays.length) return;
  // Prepare the last-used saved range. Other ranges are prepared when opened.
  const summary = await prisma.grocerySummary.findFirst({
    where: { userId, OR: changedDays.map((date) => ({ start: { lte: date }, end: { gte: date } })) },
    orderBy: { updatedAt: 'desc' },
    select: { start: true, end: true, unitSystem: true },
  });
  if (summary) await refreshStoreSummary({ userId, ...summary });
}
