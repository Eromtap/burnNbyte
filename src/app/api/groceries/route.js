import { NextResponse } from 'next/server';
import { requireAppApiSession } from '@/lib/auth';
import { aiUsageErrorResponse } from '@/lib/aiUsage';
import { groceryDateAfter, groceryDateRange, groceryWindowDays, parseGroceryDate } from '@/lib/groceryDates.mjs';
import { loadGroceryIngredients, normalizeStoreItems, plannedGroceryRange, refreshStoreSummary } from '@/lib/grocerySummary';
import { getDayKeyInTimeZone, resolveTimeZone } from '@/lib/suggestions';

async function resolveRange(req, userId, { from, through, date }) {
  if (from !== undefined || through !== undefined) return groceryDateRange(from, through);
  if (date !== undefined) {
    const start = parseGroceryDate(date);
    if (!start) return null;
    start.setUTCDate(start.getUTCDate() - start.getUTCDay());
    return { start, end: groceryDateAfter(start, groceryWindowDays - 1) };
  }
  const timeZone = resolveTimeZone(req.headers.get('x-vercel-ip-timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone);
  const today = parseGroceryDate(getDayKeyInTimeZone(new Date(), timeZone));
  return plannedGroceryRange({ userId, today });
}

function invalidDates() {
  return NextResponse.json({ error: 'Choose a date range of up to seven days.' }, { status: 400 });
}

export async function GET(req) {
  try {
    const auth = await requireAppApiSession();
    if (auth.response) return auth.response;
    const userId = auth.session.user.id;
    const range = await resolveRange(req, userId, Object.fromEntries(req.nextUrl.searchParams));
    if (!range) return invalidDates();
    const { start, end } = range;
    const { rawItems } = await loadGroceryIngredients({ userId, ...range });
    return NextResponse.json({ start, end, days: Math.round((end - start) / 86400000) + 1, items: rawItems });
  } catch (error) {
    console.error('groceries GET failed', error);
    return NextResponse.json({ error: 'Could not load ingredients.' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const auth = await requireAppApiSession();
    if (auth.response) return auth.response;
    const body = (await req.json().catch(() => null)) || {};
    const userId = auth.session.user.id;
    const range = await resolveRange(req, userId, body);
    if (!range) return invalidDates();
    const { start, end } = range;
    const unitSystem = body.unitSystem === 'metric' ? 'metric' : 'imperial';
    const result = await refreshStoreSummary({
      userId, ...range, unitSystem, forceRefresh: body.refresh === true,
    });
    if (!result) {
      return NextResponse.json({ error: 'Your meal plan changed while preparing the list. Try again.' }, { status: 409 });
    }
    const { summary, cached } = result;
    return NextResponse.json({
      start, end, unitSystem, cached, items: normalizeStoreItems(summary.items, summary.id), note: summary.note,
    });
  } catch (error) {
    const usageError = aiUsageErrorResponse(error);
    if (usageError) return usageError;
    console.error('groceries POST failed', error);
    const timedOut = error?.name === 'APIConnectionTimeoutError';
    return NextResponse.json(
      { error: timedOut ? 'Preparing store purchases took too long. Try again.' : 'Could not prepare store purchases.' },
      { status: timedOut ? 504 : 500 },
    );
  }
}
