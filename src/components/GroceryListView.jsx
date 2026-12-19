'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import RawGroceryList from '@/components/RawGroceryList';
import StoreReadyList from '@/components/StoreReadyList';

export default function GroceryListView({
  selectedISO,
  rawItems = [],
  rangeLabel,
  summary = null,
  shouldPrepare = false,
}) {
  const router = useRouter();
  const [view, setView] = useState('store');

  useEffect(() => {
    if (!rawItems.length) return undefined;
    // The meal action owns the AI job. Briefly revalidate its saved result so a
    // swap updates the visible list without a manual browser refresh.
    const refreshTimer = window.setInterval(() => router.refresh(), 8000);
    const stopTimer = window.setTimeout(() => window.clearInterval(refreshTimer), 120000);
    return () => {
      window.clearInterval(refreshTimer);
      window.clearTimeout(stopTimer);
    };
  }, [rawItems.length, router]);

  return (
    <section className="stack">
      <article className="card bn-route-stage">
        <header className="card-head">
          <div>
            <h3>Grocery list</h3>
            <div className="sub">Shop by store purchase or inspect the original recipe ingredients.</div>
          </div>
          <div className="grocery-list-toggle" role="group" aria-label="Grocery list view">
            <button
              type="button"
              className={view === 'store' ? 'active' : ''}
              onClick={() => setView('store')}
              aria-pressed={view === 'store'}
            >
              Store purchases
            </button>
            <button
              type="button"
              className={view === 'raw' ? 'active' : ''}
              onClick={() => setView('raw')}
              aria-pressed={view === 'raw'}
            >
              Raw ingredients
            </button>
          </div>
        </header>
      </article>

      {view === 'store' && summary && (
        <StoreReadyList
          summaryId={summary.id}
          items={summary.items}
          archivedItems={summary.archivedItems}
          unitSystem={summary.unitSystem}
          updatedAt={summary.updatedAt}
          clearedAt={summary.clearedAt}
          archivedAt={summary.archivedAt}
        />
      )}

      {view === 'store' && shouldPrepare && (
        <article className="card bn-route-stage"><div className="muted">Your store purchases are updating in the background. You can use the raw ingredient list while they finish.</div></article>
      )}

      {view === 'store' && !summary && !rawItems.length && (
        <article className="card bn-route-stage"><div className="muted">No meal ingredients are planned for this week yet.</div></article>
      )}

      {view === 'raw' && <RawGroceryList items={rawItems} rangeLabel={rangeLabel} />}

      <article className="card bn-route-stage grocery-integrations">
        <header className="card-head">
          <div>
            <div className="eyebrow">Coming soon</div>
            <h3>Shop directly from your list</h3>
          </div>
        </header>
        <p className="grocery-integrations-copy">
          We&apos;re working on sending your grocery list to the Kroger app, with Instacart and Walmart planned next.
        </p>
        <div className="grocery-integrations-stores" aria-label="Grocery app integration status">
          <span className="grocery-integration-store"><strong>Kroger</strong><span>In progress</span></span>
          <span className="grocery-integration-store"><strong>Instacart</strong><span>Planned</span></span>
          <span className="grocery-integration-store"><strong>Walmart</strong><span>Planned</span></span>
        </div>
      </article>
    </section>
  );
}
