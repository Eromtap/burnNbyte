const { test } = require('node:test');
const assert = require('node:assert/strict');
const { monthWindow, usageCostMicros, estimateReservation, evaluateAllowance } = require('../src/lib/aiUsagePolicy.cjs');
const { MODEL, PRICING, getLimits } = require('../src/lib/aiConfig.cjs');

test('central settings default to GPT-5.4 and a $3 monthly user allowance', () => {
  assert.equal(MODEL, 'gpt-5.4');
  assert.deepEqual(PRICING, { input: 2.5, cachedInput: 0.25, output: 15 });
  assert.equal(getLimits().monthlyUsd, Number(process.env.AI_MONTHLY_LIMIT_USD) || 3);
});

test('usage cost includes uncached, cached, and output tokens', () => {
  assert.equal(usageCostMicros({ prompt_tokens: 1000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 400 } }), 4600);
  assert.equal(usageCostMicros({ prompt_tokens: 278, completion_tokens: 3931 }), 59660);
});

test('reservations, uncertain costs, and settled costs count against the monthly budget', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const events = [
    { createdAt: new Date('2026-12-10T00:00:00Z'), costMicros: 1000000, reservedMicros: 1200000, status: 'completed', feature: 'meal' },
    { createdAt: new Date('2026-12-11T00:00:00Z'), costMicros: null, reservedMicros: 1500000, status: 'failed', feature: 'meal' },
  ];
  const config = { now, start: monthWindow(now).start, limit: 3000000, maxRecent: 10, maxConcurrent: 2, background: false };
  assert.equal(evaluateAllowance(events, { ...config, reservation: 500000 }).code, null);
  assert.equal(evaluateAllowance(events, { ...config, reservation: 500001 }).code, 'ai_monthly_limit');
});

test('short-term and concurrent limits include requests from the previous month', () => {
  const now = new Date('2027-01-01T00:03:00Z');
  const event = { createdAt: new Date('2026-12-31T23:59:00Z'), costMicros: null, reservedMicros: 100, status: 'pending', feature: 'meal' };
  const config = { now, start: monthWindow(now).start, limit: 3000000, reservation: 100, maxRecent: 1, maxConcurrent: 2, background: false };
  assert.equal(evaluateAllowance([event], config).code, 'ai_rate_limit');
  assert.equal(evaluateAllowance([event], { ...config, maxRecent: 10, maxConcurrent: 1 }).code, 'ai_concurrency_limit');
  assert.equal(evaluateAllowance([event], { ...config, background: true }).code, null);
});

test('monthly allowance resets at the start of the next UTC month', () => {
  const { start, end } = monthWindow(new Date('2026-12-31T23:59:59Z'));
  assert.equal(start.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(end.toISOString(), '2027-01-01T00:00:00.000Z');
});

test('image data contributes a bounded reservation without counting base64 bytes as text', () => {
  const params = { messages: [{ content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,' + 'x'.repeat(1000) } }] }] };
  const withImage = estimateReservation(params, 1000);
  const withoutImage = estimateReservation({ messages: [] }, 1000);
  assert.ok(withImage - withoutImage > 50000);
  assert.ok(withImage - withoutImage < 51000);
});
