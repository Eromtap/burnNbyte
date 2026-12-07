const { PRICING, getLimits } = require('./aiConfig.cjs');

function monthWindow(now = new Date()) {
  return {
    start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

function usageCostMicros(usage) {
  const input = Math.max(0, Number(usage?.prompt_tokens) || 0);
  const output = Math.max(0, Number(usage?.completion_tokens) || 0);
  const cached = Math.min(input, Math.max(0, Number(usage?.prompt_tokens_details?.cached_tokens) || 0));
  return Math.ceil((input - cached) * PRICING.input + cached * PRICING.cachedInput + output * PRICING.output);
}

function estimateReservation(params, maxOutputTokens) {
  let images = 0;
  const text = JSON.stringify(params, (key, value) => {
    if (key === 'url' && typeof value === 'string' && value.startsWith('data:image/')) {
      images += 1;
      return '[image]';
    }
    return value;
  });
  const inputBound = Buffer.byteLength(text, 'utf8') + images * getLimits().estimatedTokensPerImage;
  return Math.ceil(inputBound * PRICING.input + maxOutputTokens * PRICING.output);
}

function evaluateAllowance(events, { now, start, reservation, limit, maxRecent, maxConcurrent, background, windowMs = getLimits().windowMs, pendingLeaseMs = getLimits().pendingLeaseMs }) {
  const spent = events.filter((item) => item.createdAt >= start)
    .reduce((total, item) => total + (item.costMicros ?? item.reservedMicros), 0);
  if (spent + reservation > limit) return { code: 'ai_monthly_limit' };
  const recent = events.filter((item) => item.createdAt.getTime() > now.getTime() - windowMs && !item.feature.startsWith('background:'));
  if (!background && recent.length >= maxRecent) {
    return { code: 'ai_rate_limit', resetAt: new Date(Math.min(...recent.map((item) => item.createdAt.getTime())) + windowMs) };
  }
  const pending = events.filter((item) => item.status === 'pending' && item.createdAt.getTime() > now.getTime() - pendingLeaseMs);
  if (pending.length >= maxConcurrent) return { code: 'ai_concurrency_limit' };
  return { code: null };
}

module.exports = { monthWindow, usageCostMicros, estimateReservation, evaluateAllowance };
