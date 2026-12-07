import prisma from '@/lib/prisma';
import policy from '@/lib/aiUsagePolicy.cjs';
import config from '@/lib/aiConfig.cjs';

const { monthWindow, usageCostMicros, estimateReservation, evaluateAllowance } = policy;
const { MODEL, PLAN_FEATURES, getLimits } = config;

export class AiUsageLimitError extends Error {
  constructor(message, code, resetAt) {
    super(message);
    this.name = 'AiUsageLimitError';
    this.code = code;
    this.status = 429;
    this.resetAt = resetAt?.toISOString();
  }
}

export function aiUsageErrorResponse(error) {
  if (!(error instanceof AiUsageLimitError)) return null;
  return Response.json({ error: error.message, code: error.code, resetAt: error.resetAt }, { status: 429 });
}

function monthlyLimitMicros(isAdmin) {
  const limits = getLimits();
  return Math.floor((isAdmin ? limits.adminMonthlyUsd : limits.monthlyUsd) * 1_000_000);
}

export async function getAiUsageSummary(userId) {
  const now = new Date();
  const { start, end } = monthWindow(now);
  const [user, totals] = await Promise.all([
    prisma.user.findUnique({ where: { id: String(userId) }, select: { isAdmin: true } }),
    prisma.aiUsageEvent.findMany({ where: { userId: String(userId), createdAt: { gte: start, lt: end } }, select: { costMicros: true, reservedMicros: true } }),
  ]);
  if (!user) throw new Error('User not found');
  const usedMicros = totals.reduce((total, row) => total + (row.costMicros ?? row.reservedMicros), 0);
  const limitMicros = monthlyLimitMicros(user.isAdmin);
  return { usedMicros, limitMicros, remainingMicros: Math.max(0, limitMicros - usedMicros), resetsAt: end.toISOString() };
}

export async function createAiCompletion(client, userId, feature, params, { background = false } = {}) {
  if (!userId) throw new Error('AI requests require a user');
  background = background || feature === 'grocery_refresh';
  const limits = getLimits();
  const maxOutputTokens = PLAN_FEATURES.includes(feature) ? limits.planMaxOutputTokens : limits.defaultMaxOutputTokens;
  const reservation = estimateReservation(params, maxOutputTokens);
  const featureName = String(feature || 'other').slice(0, 80);
  const event = await prisma.$transaction(async (tx) => {
    // All reservations for an account serialize on its existing user row.
    const locked = await tx.$queryRaw`SELECT "id", "isAdmin" FROM "User" WHERE "id" = ${String(userId)} FOR UPDATE`;
    if (!locked.length) throw new Error('User not found');
    const now = new Date();
    const { start, end } = monthWindow(now);
    const events = await tx.aiUsageEvent.findMany({
      where: { userId: String(userId), createdAt: { gte: new Date(Math.min(start.getTime(), now.getTime() - Math.max(limits.windowMs, limits.pendingLeaseMs))), lt: end } },
      select: { costMicros: true, reservedMicros: true, createdAt: true, status: true, feature: true },
    });
    const decision = evaluateAllowance(events, { now, start, reservation, limit: monthlyLimitMicros(locked[0].isAdmin), maxRecent: limits.requestsPerWindow, maxConcurrent: limits.maxConcurrent, windowMs: limits.windowMs, pendingLeaseMs: limits.pendingLeaseMs, background });
    if (decision.code === 'ai_monthly_limit') {
      throw new AiUsageLimitError(`There isn’t enough AI planning allowance left for this request. Your allowance resets on ${end.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' })} (UTC). You can still log food, use your plans, and track workouts.`, 'ai_monthly_limit', end);
    }
    if (decision.code === 'ai_rate_limit') {
      throw new AiUsageLimitError('You’ve made several AI requests in a short time. Please wait a few minutes and try again.', 'ai_rate_limit', decision.resetAt);
    }
    if (decision.code === 'ai_concurrency_limit') {
      throw new AiUsageLimitError('You already have AI requests running. Please wait for them to finish.', 'ai_concurrency_limit', new Date(now.getTime() + limits.pendingLeaseMs));
    }
    return tx.aiUsageEvent.create({ data: { userId: String(userId), feature: `${background ? 'background:' : ''}${featureName}`, model: MODEL, reservedMicros: reservation } });
  });

  try {
    // Disable SDK retries: each billable provider request must have its own reservation.
    const completion = await client.chat.completions.create({ ...params, model: MODEL, max_completion_tokens: maxOutputTokens }, { maxRetries: 0 });
    const reportedUsage = completion.usage;
    const usage = Number.isFinite(reportedUsage?.prompt_tokens) && Number.isFinite(reportedUsage?.completion_tokens)
      ? reportedUsage : null;
    await prisma.aiUsageEvent.update({ where: { id: event.id }, data: {
      status: usage ? 'completed' : 'unknown',
      costMicros: usage ? usageCostMicros(usage) : null,
      inputTokens: usage?.prompt_tokens ?? null,
      outputTokens: usage?.completion_tokens ?? null,
      cachedInputTokens: usage?.prompt_tokens_details?.cached_tokens ?? null,
      completedAt: new Date(),
    } });
    return completion;
  } catch (error) {
    // A timeout may still have consumed tokens. Keep that reservation conservatively.
    try {
      await prisma.aiUsageEvent.updateMany({ where: { id: event.id, status: 'pending' }, data: {
        status: 'failed', costMicros: error?.status >= 400 && error?.status < 500 ? 0 : null, completedAt: new Date(),
      } });
    } catch (settlementError) {
      console.error('AI usage settlement failed', settlementError);
    }
    throw error;
  }
}
