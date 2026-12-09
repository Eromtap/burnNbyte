function normalize(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function isExplicitlyIncluded(source, description) {
  const item = normalize(source);
  const text = normalize(description);
  if (!item) return false;
  let from = 0;
  while (from < text.length) {
    const index = text.indexOf(item, from);
    if (index < 0) return false;
    const before = text[index - 1] || '';
    const after = text[index + item.length] || '';
    const wordBoundary = !/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after);
    const precedingClause = text.slice(Math.max(0, index - 80), index).split(/[,;.!?]|\b(?:but|with|on|over|in|served|plus)\b/).pop();
    const negated = /\b(?:no|without|exclude|except|avoid|skip|hold|not|free of)\b/i.test(precedingClause) || /^\s*[- ]?free\b/i.test(text.slice(index + item.length));
    if (wordBoundary && !negated) return true;
    from = index + item.length;
  }
  return false;
}

function groundedTextEstimate(result, description, portionNote) {
  const components = result?.components;
  if (!Array.isArray(components) || !components.length) return null;
  const supplied = `${description}\n${portionNote || ''}`;
  const fields = ['calories', 'costPerServing', 'protein', 'carbs', 'fat'];
  if (new Set(components.map((item) => normalize(item.sourceText))).size !== components.length) return null;
  if (components.some((item) => !isExplicitlyIncluded(item.sourceText, supplied) || fields.some((field) => typeof item[field] !== 'number' || !Number.isFinite(item[field]) || item[field] < 0))) return null;
  const totals = Object.fromEntries(fields.map((field) => [field, Math.round(components.reduce((sum, item) => sum + item[field], 0) * 100) / 100]));
  return { ...totals, ingredients: components.map((item) => item.sourceText), recipe: '' };
}

module.exports = { isExplicitlyIncluded, groundedTextEstimate };
