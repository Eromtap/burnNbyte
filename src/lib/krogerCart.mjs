export const krogerCartItemLimit = 50;
export const krogerPackageLimit = 99;

export function isKrogerPackageQuantity(quantity) {
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= krogerPackageLimit;
}

export function prepareKrogerCart(items, selections, excludedIds) {
  const ready = [];
  let needsQuantity = 0;
  for (const { id } of items) {
    const selection = selections[id];
    if (!selection || excludedIds?.has(id)) continue;
    if (!isKrogerPackageQuantity(Number(selection.quantity))) {
      needsQuantity++;
      continue;
    }
    ready.push({ ...selection, id });
  }
  const batch = ready.slice(0, krogerCartItemLimit);
  const quantities = new Map();
  let overLimitProduct = null;
  for (const { product, quantity } of batch) {
    const total = (quantities.get(product.upc) ?? 0) + Number(quantity);
    quantities.set(product.upc, total);
    if (total > krogerPackageLimit) overLimitProduct ??= product.name;
  }
  return { batch, readyCount: ready.length, needsQuantity, overLimitProduct };
}
