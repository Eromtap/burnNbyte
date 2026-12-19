const dayMs = 24 * 60 * 60 * 1000;
export const groceryWindowDays = 7;

export function parseGroceryDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function groceryDateAfter(date, days) {
  return new Date(date.getTime() + days * dayMs);
}

export function groceryDateRange(from, through) {
  const start = parseGroceryDate(from);
  const end = parseGroceryDate(through);
  if (!start || !end || end < start || end >= groceryDateAfter(start, groceryWindowDays)) return null;
  return { start, end };
}
