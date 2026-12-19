const proteinCut = /\b(?:ground (?:beef|turkey|chicken|pork)|(?:chicken|turkey) (?:breasts?|thighs?|drumsticks?|wings?)|pork (?:tenderloins?|chops?)|beef (?:tenderloins?|steaks?)|(?:salmon|cod|tilapia|haddock|trout) (?:filets?|fillets?)|shrimp)\b/i;
const preparedIngredient = /\b(?:cooked|precooked|roasted|rotisserie|canned|smoked|marinated|seasoned|breaded|stuffed|deli|with|salad|soup|cake|kit)\b/i;

export function isPlainGroceryProtein(name) {
  return proteinCut.test(name) && !preparedIngredient.test(name);
}

export function retailGroceryName(name) {
  if (!isPlainGroceryProtein(name)) return name;
  return name.replace(/\s*\(\s*(?:raw|uncooked)\s*\)/gi, '')
    .replace(/(?:,\s*)?\b(?:raw|uncooked)\b/gi, '').replace(/\s+/g, ' ').trim();
}

export function combinePurchaseItems(items) {
  const grouped = new Map();
  for (const item of items) {
    const quantity = Number(item.quantity);
    const compatible = Number.isFinite(quantity) && quantity > 0 && item.notes !== 'Added manually';
    const key = compatible
      ? JSON.stringify([
        item.name.toLowerCase().replace(/[(),]/g, ' ').replace(/\s+/g, ' ').trim(),
        item.unit?.trim().toLowerCase(),
        item.packageSize?.trim().toLowerCase(),
        item.notes,
      ])
      : Symbol();
    const group = grouped.get(key);
    if (group) {
      group.quantity += quantity;
      group.ids.push(item.id);
    } else {
      grouped.set(key, { item, quantity, ids: [item.id] });
    }
  }
  return [...grouped.values()].map(({ item, quantity, ids }) => ids.length > 1
    ? { ...item, quantity: Number(quantity.toPrecision(12)), id: JSON.stringify(ids.sort()) }
    : item);
}
