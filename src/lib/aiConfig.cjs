// Keep the model and its prices together. Update both when changing models.
// Prices are USD per million tokens, numerically equal to microdollars per token.
const MODEL = 'gpt-5.4';
const PRICING = { input: 2.5, cachedInput: 0.25, output: 15 };

function positiveSetting(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function getLimits() {
  return {
    monthlyUsd: positiveSetting('AI_MONTHLY_LIMIT_USD', 3),
    adminMonthlyUsd: positiveSetting('AI_ADMIN_MONTHLY_LIMIT_USD', 10),
    requestsPerWindow: positiveSetting('AI_ACTIONS_PER_10_MINUTES', 10),
    maxConcurrent: positiveSetting('AI_MAX_CONCURRENT_REQUESTS', 2),
    windowMs: 10 * 60 * 1000,
    pendingLeaseMs: 10 * 60 * 1000,
    defaultMaxOutputTokens: 8192,
    planMaxOutputTokens: 24000,
    estimatedTokensPerImage: 20000,
  };
}

const PLAN_FEATURES = ['generate_meal_plan', 'generate_workout', 'pantry_generate_meal_plan', 'pantry_plan'];

module.exports = { MODEL, PRICING, PLAN_FEATURES, getLimits };
