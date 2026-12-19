'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ListChecks, Truck } from 'lucide-react';
import { KrogerCartLink } from '@/components/KrogerShopping';
import RawGroceryList from '@/components/RawGroceryList';
import StoreReadyList from '@/components/StoreReadyList';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';
import { groceryDateAfter, groceryDateRange, groceryWindowDays, parseGroceryDate } from '@/lib/groceryDates.mjs';

const shoppingModes = [
  { mode: 'store', label: 'Store-ready list', description: 'Shop in person', Icon: ListChecks },
  { mode: 'delivery', label: 'Order delivery', description: 'Groceries to your door', Icon: Truck },
];

export default function GroceryListView({
  from,
  through,
  rawItems = [],
  rangeLabel,
  usesPlannedDates,
  summary = null,
  unitSystem,
  krogerEnabled = false,
  pendingFingerprint,
}) {
  const router = useRouter();
  const [shoppingMode, setShoppingMode] = useState('store');
  const [showRaw, setShowRaw] = useState(false);
  const view = showRaw ? 'raw' : shoppingMode;
  const emptyDeliveryCart = view === 'delivery' && krogerEnabled && !summary;
  const showDelivery = useCallback(() => {
    setShoppingMode('delivery');
    setShowRaw(false);
  }, []);
  const [startDate, setStartDate] = useState(from);
  const [endDate, setEndDate] = useState(through);
  const [dateError, setDateError] = useState('');
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const attempted = useRef(null);
  const lastDate = parseGroceryDate(startDate);
  const maxThrough = lastDate ? groceryDateAfter(lastDate, groceryWindowDays - 1).toISOString().slice(0, 10) : undefined;

  const prepare = useCallback(async () => {
    setPreparing(true);
    setError('');
    try {
      const response = await fetchWithTimeout('/api/groceries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, through, unitSystem }),
      }, 60000);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not prepare store purchases.');
      router.refresh();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setPreparing(false);
    }
  }, [from, through, unitSystem, router]);

  useEffect(() => {
    if (view === 'raw' || !pendingFingerprint || attempted.current === pendingFingerprint || preparing) return;
    attempted.current = pendingFingerprint;
    prepare();
  }, [view, pendingFingerprint, prepare, preparing]);

  function applyDates(event) {
    event.preventDefault();
    if (!groceryDateRange(startDate, endDate)) {
      setDateError('Choose a date range of up to seven days.');
      return;
    }
    setDateError('');
    const query = new URLSearchParams({ from: startDate, through: endDate });
    router.push(`/groceries?${query}`);
  }

  return (
    <section className="stack">
      {krogerEnabled && (
        <div className="grocery-shopping-toggle" role="group" aria-label="How to shop">
          {shoppingModes.map(({ mode, label, description, Icon }) => (
            <button
              key={mode}
              type="button"
              className="grocery-shopping-option"
              aria-pressed={view === mode}
              onClick={() => {
                setShoppingMode(mode);
                setShowRaw(false);
              }}
            >
              <Icon size={23} aria-hidden="true" />
              <span>
                <strong>{label}</strong>
                <small>{description}</small>
              </span>
              {view === mode && <Check className="grocery-shopping-selected" size={18} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
      <article className="card bn-route-stage">
        <header className="card-head">
          <h3>Shopping dates</h3>
          <button type="button" className={`btn ${showRaw ? 'btn-secondary' : 'btn-ghost'}`}
            aria-pressed={showRaw} onClick={() => setShowRaw((current) => !current)}>
            Raw ingredients
          </button>
        </header>
        <form className="grocery-date-range" onSubmit={applyDates}>
          <label>
            From
            <input type="date" value={startDate} required onChange={(event) => {
              const date = event.target.value;
              setStartDate(date);
              if (date && !groceryDateRange(date, endDate)) setEndDate(date);
            }} />
          </label>
          <label>
            Through
            <input type="date" value={endDate} min={startDate || undefined} max={maxThrough}
              required onChange={(event) => setEndDate(event.target.value)} />
          </label>
          <button className="btn btn-primary" type="submit">Apply dates</button>
          <Link className="btn btn-ghost" href="/groceries" onClick={() => {
            if (!usesPlannedDates) return;
            setStartDate(from);
            setEndDate(through);
            setDateError('');
          }}>Use planned dates</Link>
          {dateError && <p role="alert">{dateError}</p>}
        </form>
      </article>

      {summary && (
        <StoreReadyList
          key={summary.id}
          summaryId={summary.id}
          items={summary.items}
          archivedItems={summary.archivedItems}
          unitSystem={summary.unitSystem}
          updatedAt={summary.updatedAt}
          clearedAt={summary.clearedAt}
          archivedAt={summary.archivedAt}
          view={view}
          onDeliveryReturn={showDelivery}
          krogerRange={krogerEnabled ? { from, through } : null}
        />
      )}

      {view !== 'raw' && pendingFingerprint && (
        <article className="card bn-route-stage stack">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button className="btn btn-outline" type="button" onClick={prepare}>Try again</button>
            </>
          ) : <p className="muted" role="status">Preparing store purchases for the selected dates.</p>}
          {emptyDeliveryCart && <KrogerCartLink />}
        </article>
      )}

      {view !== 'raw' && !summary && !pendingFingerprint && (
        <article className="card bn-route-stage stack">
          <div className="muted">No meal ingredients are planned for these dates.</div>
          {emptyDeliveryCart && <KrogerCartLink />}
        </article>
      )}

      {view === 'raw' && <RawGroceryList items={rawItems} rangeLabel={rangeLabel} />}

      {!krogerEnabled && (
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
      )}
    </section>
  );
}
