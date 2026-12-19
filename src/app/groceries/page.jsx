import { getSessionUserProfile, requireAppSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import GroceryListView from '@/components/GroceryListView';
import { groceryDateAfter, groceryDateRange, groceryWindowDays, parseGroceryDate } from '@/lib/groceryDates.mjs';
import { loadGroceryIngredients, matchesGroceryIngredients, normalizeStoreItems, plannedGroceryRange } from '@/lib/grocerySummary';
import { krogerEnabled } from '@/lib/kroger';
import { getDayKeyInTimeZone, resolveTimeZone } from '@/lib/suggestions';

const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export default async function GroceriesPage({ searchParams }) {
  const { session } = await requireAppSession();
  const profile = await getSessionUserProfile(session);
  if (!profile) redirect('/onboarding/1');

  const [params, requestHeaders] = await Promise.all([searchParams, headers()]);
  const timeZone = resolveTimeZone(requestHeaders.get('x-vercel-ip-timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone);
  const todayISO = getDayKeyInTimeZone(new Date(), timeZone);
  const legacyDate = parseGroceryDate(params?.date);
  const legacyRange = legacyDate && params.date >= todayISO
    ? { start: legacyDate, end: groceryDateAfter(legacyDate, groceryWindowDays - 1) } : null;
  const selectedRange = groceryDateRange(params?.from, params?.through) ?? legacyRange;
  const { start, end } = selectedRange ?? await plannedGroceryRange({
    userId: session.user.id, today: parseGroceryDate(todayISO),
  });
  const from = start.toISOString().slice(0, 10);
  const through = end.toISOString().slice(0, 10);

  const scope = { userId: session.user.id, start, end };
  const [{ rawItems, fingerprint }, cached] = await Promise.all([
    loadGroceryIngredients(scope),
    prisma.grocerySummary.findFirst({ where: scope, orderBy: { updatedAt: 'desc' } }),
  ]);
  const ready = matchesGroceryIngredients(cached, fingerprint);
  const summary = ready ? {
    ...cached,
    items: normalizeStoreItems(cached.items, cached.id),
    archivedItems: normalizeStoreItems(cached.archivedItems, cached.id),
  } : null;
  const displayRangeLabel = from === through ? dateLabel.format(start) : dateLabel.formatRange(start, end);

  return (
    <main className="bn-route-page bn-groceries-page">
      <div className="page-shell">
        <div className="stack">
          <section className="bn-route-intro">
            <div>
              <h1>Grocery list</h1>
              <p>Shop for the meals planned on the dates you choose.</p>
            </div>
            <aside>
              <span>Shopping dates</span>
              <strong>{displayRangeLabel}</strong>
              <small>{rawItems.length} raw ingredient{rawItems.length === 1 ? '' : 's'} in the plan</small>
            </aside>
          </section>
          <GroceryListView
            key={JSON.stringify([from, through, Boolean(selectedRange)])}
            from={from}
            through={through}
            rawItems={rawItems}
            rangeLabel={displayRangeLabel}
            usesPlannedDates={!selectedRange}
            summary={summary}
            unitSystem={cached?.unitSystem || 'imperial'}
            krogerEnabled={krogerEnabled()}
            pendingFingerprint={!ready && (cached || rawItems.length > 0) ? fingerprint : null}
          />
        </div>
      </div>
    </main>
  );
}
