'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CircleMinus, ExternalLink, MapPin, Package, ShieldCheck, ShoppingCart } from 'lucide-react';
import { isKrogerPackageQuantity, krogerPackageLimit, prepareKrogerCart } from '@/lib/krogerCart.mjs';
import { combineKrogerItems, krogerPurchaseSearch, krogerTotalPriceCents, suggestKrogerProduct } from '@/lib/krogerMatching.mjs';
import { createKrogerProductSearch } from '@/lib/krogerProductSearch.mjs';
import styles from './KrogerShopping.module.css';

const endpoint = '/api/groceries/kroger';
const cartUrl = 'https://www.kroger.com/cart';
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const searchLanes = Array(4).fill(Promise.resolve());
let nextLane = 0;

async function krogerRequest(action, data, signal) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...data }),
    signal,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'Kroger is temporarily unavailable.');
    error.status = response.status;
    error.uncertain = result.uncertain || response.status >= 500;
    if (response.status === 429) error.retryAfterSeconds = Number(response.headers.get('Retry-After'));
    throw error;
  }
  return result;
}

function ProductPhoto({ product, className }) {
  return (
    <div className={className} aria-hidden="true">
      <Package size={26} className={styles.photoPlaceholder} />
      {product?.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={product.imageUrl} src={product.imageUrl} alt="" width={160} height={160}
          loading="lazy" referrerPolicy="no-referrer"
          onError={(event) => { event.currentTarget.hidden = true; }} />
      )}
    </div>
  );
}

function productDetails(product) {
  return [product.size, Number.isFinite(product.price)
    ? `${money.format(product.price)} ${product.soldBy === 'unit' ? 'per package' : 'catalog price'}` : '']
    .filter(Boolean).join(' · ');
}

export function KrogerCartLink({ variant = 'secondary', children = 'Open Kroger cart' }) {
  return (
    <a className={styles[variant]} href={cartUrl} target="_blank" rel="noopener noreferrer" onClick={(event) => {
      if (window.Capacitor?.isNativePlatform?.()) {
        event.preventDefault();
        window.location.assign(cartUrl);
      }
    }}>
      {children} <ExternalLink size={16} aria-hidden="true" />
    </a>
  );
}

function ProductMatch({ item, locationId, selection, included, onInclude, searchProducts, onSelect, onSuggest, onSearched, disabled, hidden }) {
  const { term: purchaseTerm, fallbackTerm, needsQuantityReview, reviewNote } = krogerPurchaseSearch(item);
  const [term, setTerm] = useState(purchaseTerm.slice(0, 150));
  const [products, setProducts] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [previouslyReviewed] = useState(selection !== undefined);
  const options = Array.from(new Map(
    (products ?? (selection ? [selection.product] : [])).map((product) => [product.upc, product])
  ).values());
  const editButton = useRef(null);
  const { id, name, quantity, unit, packageSize, notes } = item;

  useEffect(() => {
    if (previouslyReviewed) return;
    if (needsQuantityReview) {
      onSearched(locationId, id);
      return;
    }
    const controller = new AbortController();
    const lane = nextLane++ % searchLanes.length;
    setLoading(true);
    searchLanes[lane] = searchLanes[lane].then(async () => {
      if (controller.signal.aborted) return;
      try {
        const specification = { name, quantity, unit, packageSize, notes };
        const primary = await searchProducts(locationId, purchaseTerm);
        if (controller.signal.aborted) return;
        setProducts(primary);
        let match = suggestKrogerProduct(specification, primary);
        if (fallbackTerm && !match) {
          const fallback = await searchProducts(locationId, fallbackTerm);
          if (controller.signal.aborted) return;
          const combined = [...primary, ...fallback];
          setProducts(combined);
          match = suggestKrogerProduct(specification, combined);
        }
        if (match) onSuggest(id, match);
      } catch (error) {
        if (!controller.signal.aborted) setError(error.message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          onSearched(locationId, id);
        }
      }
    });
    return () => controller.abort();
  }, [id, name, quantity, unit, packageSize, notes, purchaseTerm, fallbackTerm, locationId, previouslyReviewed,
    needsQuantityReview, searchProducts, onSuggest, onSearched]);

  async function findProducts(query) {
    setLoading(true);
    setError('');
    try {
      setProducts(await searchProducts(locationId, query));
    } catch (error) {
      setError(error.message);
    } finally {
      setLoading(false);
    }
  }

  function chooseProduct(next) {
    onSelect(next);
    setEditing(false);
    editButton.current?.focus({ preventScroll: true });
  }

  const product = selection?.product;
  const packageCount = Number(selection?.quantity);
  const packageCountIsValid = isKrogerPackageQuantity(packageCount);
  const totalPrice = krogerTotalPriceCents(product, packageCount);
  return (
    <li className={styles.match} hidden={hidden}>
      <div className={styles.matchMain}>
        <ProductPhoto product={product} className={styles.thumbnail} />
        <div className={styles.matchCopy}>
          <span className={styles.hint}>{[item.name, item.quantity, item.unit, item.packageSize].filter(Boolean).join(' · ')}</span>
          <strong>{product?.name || (loading ? 'Searching Kroger…' : selection === null ? 'Skipped'
            : needsQuantityReview ? 'Purchase amount needs review' : 'No automatic match')}</strong>
          {product && <span className={styles.hint}>{productDetails(product)}</span>}
          {packageCount > 1 && totalPrice !== null && (
            <span className={styles.hint}>{money.format(totalPrice / 100)} estimated for {packageCount} packages</span>
          )}
          {selection?.purchaseNote && <span className={styles.hint}>{selection.purchaseNote}</span>}
          {reviewNote && !loading && selection === undefined && options.length > 0 && (
            <span className={styles.hint}>{reviewNote}</span>
          )}
          {needsQuantityReview && selection !== null && (
            <span className={styles.hint}>Your list gives a cooked amount. Check how much to buy and enter the package count.</span>
          )}
          {!needsQuantityReview && notes && notes !== 'Added manually' && <span className={styles.hint}>{notes}</span>}
          {!product && !loading && options.length > 0 && (
            <span className={styles.hint}>{options.length} Kroger {options.length === 1 ? 'option' : 'options'} to review</span>
          )}
        </div>
        <button ref={editButton} type="button" className={styles.textButton}
          disabled={disabled || (loading && !editing)} aria-expanded={editing}
          onClick={() => {
            setEditing(!editing);
            if (!editing && products === null && (previouslyReviewed || needsQuantityReview)) findProducts(term);
          }}>
          {editing ? 'Done' : product ? 'Change product' : 'Find a match'}
        </button>
      </div>
      {(selection || (selection !== null && !included)) && (
        <div className={styles.matchControls}>
          <label className={styles.includeItem}>
            <input type="checkbox" checked={included} disabled={disabled}
              aria-label={`Include ${item.name} in Kroger cart`}
              onChange={(event) => onInclude(id, event.target.checked)} />
            Include in cart
          </label>
          {selection && (
            <label className={styles.quantity}>
              Packages
              <input aria-label={`Packages for ${item.name}`} aria-invalid={included && !packageCountIsValid} type="number"
                min="1" max={krogerPackageLimit} step="1"
                disabled={disabled} value={selection.quantity} placeholder={needsQuantityReview ? 'Enter' : undefined}
                onChange={(event) => onSelect({ ...selection, quantity: event.target.value })} />
              {included && !packageCountIsValid && <span className={styles.hint}>Enter 1–{krogerPackageLimit}</span>}
            </label>
          )}
        </div>
      )}
      {error && <p className={styles.notice} role="alert">{error}</p>}
      {editing && (
        <fieldset className={styles.editor} disabled={disabled}>
          <legend className={styles.visuallyHidden}>Choose a Kroger product for {item.name}</legend>
          <form onSubmit={(event) => {
            event.preventDefault();
            findProducts(term);
          }} className={styles.inline}>
            <input aria-label={`Search Kroger for ${item.name}`} value={term} maxLength={150}
              disabled={loading} onChange={(event) => setTerm(event.target.value)} />
            <button className={styles.secondary} disabled={loading || !term.trim()}>Search Kroger</button>
          </form>
          <div role="status" className={styles.hint}>
            {loading ? 'Searching Kroger…' : products?.length === 0
              ? 'No delivery products found. Try a different search.'
              : options.length > 0 ? `${options.length} ${options.length === 1 ? 'product' : 'products'}` : null}
          </div>
          {options.length > 0 && (
            <ul className={styles.productGrid}>
              {options.map((option) => {
                const selected = option.upc === product?.upc;
                return (
                  <li key={option.upc}>
                    <button type="button" className={styles.productCard} disabled={loading} aria-pressed={selected}
                      onClick={() => chooseProduct(selected ? selection
                        : suggestKrogerProduct(item, [option]) ?? { product: option, quantity: needsQuantityReview ? '' : '1' })}>
                      <ProductPhoto product={option} className={styles.optionPhoto} />
                      <strong>{option.name}</strong>
                      <span className={styles.hint}>{productDetails(option)}</span>
                      <span className={styles.choiceLabel}>{selected ? 'Selected' : 'Choose product'}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {selection !== null && (
            <button type="button" className={styles.textButton} onClick={() => {
              onInclude(id, false);
              chooseProduct(null);
            }}>
              {selection ? 'Remove product' : 'Skip this item'}
            </button>
          )}
        </fieldset>
      )}
    </li>
  );
}

export default function KrogerShopping({ range, summaryId, items, active, onReturn }) {
  const [zip, setZip] = useState('');
  const [locations, setLocations] = useState(null);
  const [locationId, setLocationId] = useState('');
  const [selections, setSelections] = useState({});
  const [excludedIds, setExcludedIds] = useState(() => new Set());
  const [searched, setSearched] = useState({});
  const [connected, setConnected] = useState(null);
  const [waitingForBrowser, setWaitingForBrowser] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [transferUncertain, setTransferUncertain] = useState(false);
  const [cartItems, setCartItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [searchProducts] = useState(() => createKrogerProductSearch(async (locationId, term) => {
    const result = await krogerRequest('products', { locationId, term });
    return result.products;
  }));
  const headerRef = useRef(null);
  const receiptRef = useRef(null);
  const focusAfterSignIn = useRef(false);
  const draftKey = `burnnbyte:kroger:${summaryId}`;
  const sentIds = new Set(cartItems.map(({ id }) => id));
  const sentCount = sentIds.size;
  const remainingItems = combineKrogerItems(items).filter(({ id }) => !sentIds.has(id));
  const { batch, readyCount, overLimitProduct } = prepareKrogerCart(remainingItems, selections, excludedIds);
  const groups = [
    { label: 'Needs review', filter: 'review', items: [] },
    { label: 'Ready to add', filter: 'ready', items: [] },
    { label: 'Searching Kroger', items: [] },
    { label: 'Left out of your Kroger cart', filter: 'excluded', items: [] },
  ];
  const [unmatched, matched, pending, excluded] = groups;
  for (const item of remainingItems) {
    const selection = selections[item.id];
    if (excludedIds.has(item.id) || selection === null) {
      excluded.items.push(item);
    } else if (selection) {
      const group = isKrogerPackageQuantity(Number(selection.quantity)) ? matched : unmatched;
      group.items.push(item);
    }
    else if (searched[`${locationId}:${item.id}`]) unmatched.items.push(item);
    else pending.items.push(item);
  }
  const remainingCount = remainingItems.length - excluded.items.length;
  function setItemIncluded(id, included) {
    setExcludedIds((current) => {
      const next = new Set(current);
      if (included) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const applySuggestion = useCallback((id, match) => {
    setSelections((current) => Object.hasOwn(current, id) ? current : { ...current, [id]: match });
  }, []);
  const markSearched = useCallback((location, id) => {
    setSearched((current) => ({ ...current, [`${location}:${id}`]: true }));
  }, []);

  async function finishBrowserSignIn() {
    setBusy('connect');
    setError('');
    try {
      const status = await krogerRequest('finishMobile');
      if (status.connected) focusAfterSignIn.current = true;
      setConnected(Boolean(status.connected));
      if (status.connected || !status.pending) {
        setWaitingForBrowser(false);
        sessionStorage.removeItem(draftKey);
      }
      if (!status.connected) setError(status.pending
        ? 'Finish signing in to Kroger in your browser, then check again.'
        : 'Kroger sign-in expired or was canceled. Connect again to continue.');
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy('');
    }
  }

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get('kroger');
    let restoredMobile = false;
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) || 'null');
      restoredMobile = Boolean(draft?.mobile && draft.expiresAt > Date.now());
      if (draft && (result || restoredMobile)) {
        setZip(draft.zip);
        setLocations(draft.locations);
        setLocationId(draft.locationId);
        setSelections(draft.selections);
        setExcludedIds(new Set(draft.excludedIds));
        if (Array.isArray(draft.cartItems)) setCartItems(draft.cartItems);
      }
      if (!restoredMobile) sessionStorage.removeItem(draftKey);
    } catch {}
    if (!result && !restoredMobile) return;
    focusAfterSignIn.current = true;
    onReturn();
    if (restoredMobile) setWaitingForBrowser(true);
    if (result === 'error') setError('Kroger sign-in could not be completed. Try connecting again.');
    url.searchParams.delete('kroger');
    window.history.replaceState(window.history.state, '', url);
  }, [draftKey, onReturn]);

  useEffect(() => {
    if (!active) return;
    if (sentCount || transferUncertain) {
      receiptRef.current?.focus();
    } else if (focusAfterSignIn.current) {
      headerRef.current?.focus();
    }
    focusAfterSignIn.current = false;
  }, [active, connected, sentCount, transferUncertain]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      setConnected(false);
    }, 12000);
    fetch(endpoint, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Could not check the Kroger connection.');
        return response.json();
      })
      .then((status) => {
        if (!controller.signal.aborted) setConnected(Boolean(status.connected));
      })
      .catch(() => {
        if (!controller.signal.aborted) setConnected(false);
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [active]);

  async function findStores(event) {
    event.preventDefault();
    setBusy('stores');
    setError('');
    try {
      const result = await krogerRequest('locations', { zip });
      const nextLocationId = result.locations[0]?.id || '';
      setLocations(result.locations);
      if (nextLocationId !== locationId) {
        setLocationId(nextLocationId);
        setSelections({});
        setSearched({});
        setFilter('all');
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy('');
    }
  }

  async function connect() {
    setBusy('connect');
    setError('');
    try {
      const draft = { zip, locations, locationId, selections, excludedIds: [...excludedIds], cartItems };
      if (window.Capacitor?.isNativePlatform?.()) {
        const { url } = await krogerRequest('connect', { mobile: true });
        sessionStorage.setItem(draftKey, JSON.stringify({
          ...draft, mobile: true, expiresAt: Date.now() + 600000,
        }));
        setWaitingForBrowser(true);
        setBusy('');
        window.location.assign(url);
        return;
      }
      sessionStorage.setItem(draftKey, JSON.stringify(draft));
      const { url } = await krogerRequest('connect', range);
      window.location.assign(url);
    } catch (error) {
      setError(error.message);
      setBusy('');
    }
  }

  async function addToCart() {
    if (busy || transferUncertain || !batch.length || overLimitProduct) return;
    setBusy('cart');
    setError('');
    try {
      const result = await krogerRequest('cart', {
        items: batch.map(({ product, quantity }) => ({ upc: product.upc, quantity: Number(quantity) })),
      });
      if (!result.added) throw new Error('Kroger did not confirm the update.');
      setCartItems((current) => [...current, ...batch]);
      setSelections((current) => ({
        ...current, ...Object.fromEntries(batch.map(({ id }) => [id, null])),
      }));
      setFilter('all');
    } catch (error) {
      if (error.status === 401) setConnected(false);
      if (error.uncertain || !error.status) setTransferUncertain(true);
      setError(error.uncertain || error.status ? error.message
        : 'Kroger did not confirm the update. Check your Kroger cart before adding again.');
    } finally {
      setBusy('');
    }
  }

  const locked = Boolean(busy || transferUncertain);
  const showReceipt = sentCount > 0 || transferUncertain;
  const showReview = !transferUncertain && remainingItems.length > 0;
  const packages = batch.reduce((total, item) => total + Number(item.quantity), 0);
  const prices = batch.map(({ product, quantity }) => krogerTotalPriceCents(product, Number(quantity)));
  const estimatedTotal = prices.length && prices.every((price) => price !== null)
    ? prices.reduce((total, price) => total + price, 0) / 100 : null;
  const visibleCount = filter === 'all' ? remainingItems.length : groups.find((group) => group.filter === filter)?.items.length ?? 0;
  const addAction = sentCount ? 'Add next' : readyCount > batch.length ? 'Add first' : 'Add';
  const addLabel = batch.length ? `${addAction} ${batch.length} ${batch.length === 1 ? 'item' : 'items'} to Kroger cart` : 'Add to Kroger cart';
  const transferControls = (
    <div className={sentCount ? `${styles.actions} ${styles.nextBatch}` : styles.actions}>
      {error && <p className={styles.actionError} role="alert">{error}</p>}
      <div className={styles.cartSummary} role="status">
        {waitingForBrowser ? <strong>Finish Kroger sign-in in your browser</strong> : (
          <>
            <strong>{packages} {packages === 1 ? 'package' : 'packages'} ready to add</strong>
            {estimatedTotal !== null && <span className={styles.hint}>Est. item total {money.format(estimatedTotal)}</span>}
            {readyCount > batch.length && <span className={styles.hint}>{readyCount - batch.length} items ready for a later transfer</span>}
            {overLimitProduct && <span className={styles.hint}>Reduce {overLimitProduct} to {krogerPackageLimit} packages or fewer.</span>}
          </>
        )}
      </div>
      {waitingForBrowser ? (
        <div className={styles.connectionActions}>
          <button type="button" className={styles.primary} disabled={locked} onClick={finishBrowserSignIn}>
            Check Kroger connection
          </button>
          <button type="button" className={styles.textButton} disabled={locked} onClick={() => {
            sessionStorage.removeItem(draftKey);
            setWaitingForBrowser(false);
          }}>
            Restart sign-in
          </button>
        </div>
      ) : (
        <button type="button" className={styles.primary}
          disabled={locked || connected === null || (connected && (!batch.length || Boolean(overLimitProduct)))}
          onClick={connected ? addToCart : connect}>
          {busy === 'cart' ? 'Adding to Kroger cart…' : connected === null ? 'Checking Kroger connection…'
            : connected ? addLabel : 'Continue to Kroger sign-in'}
          {connected ? <ShoppingCart size={16} aria-hidden="true" /> : <ExternalLink size={16} aria-hidden="true" />}
        </button>
      )}
    </div>
  );
  return (
    <article className={styles.panel} hidden={!active}>
      <header ref={headerRef} tabIndex={-1} className={styles.header}>
        <div className={styles.mark}><ShoppingCart size={23} aria-hidden="true" /></div>
        <div className={styles.heading}>
          <h3>Kroger delivery</h3>
        </div>
        {!showReceipt && <KrogerCartLink />}
      </header>
      {!remainingItems.length && !showReceipt ? (
        <div className={styles.body}>
          <p className={styles.empty}>No unchecked grocery items to shop for.</p>
        </div>
      ) : (
        <div className={styles.body}>
          <div className={styles.trust}>
            <ShieldCheck size={19} aria-hidden="true" />
            <span>Sign-in, delivery scheduling, and payment happen on Kroger’s website.</span>
            <span className={connected ? styles.connected : styles.account} role="status">
              {connected ? 'Kroger account connected' : connected === null ? 'Checking connection…' : 'Kroger account not connected'}
            </span>
          </div>
          {connected && !showReceipt && remainingCount > 0 && (
            <p className={styles.checkoutSteps}>
              Review and add your items to the Kroger cart. Then open the cart to schedule delivery and check out.
            </p>
          )}
          {error && (!locationId || !showReview || (sentCount > 0 && remainingCount === 0))
            && <p className={styles.notice} role="alert">{error}</p>}
          {showReceipt && (
            <div ref={receiptRef} tabIndex={-1} className={styles.receipt}>
              <h4 role="status">
                {transferUncertain ? 'Check your Kroger cart' : (
                  <><CheckCircle2 size={20} aria-hidden="true" />
                    {sentCount} {sentCount === 1 ? 'item' : 'items'} added to your Kroger cart</>
                )}
              </h4>
              {showReview && remainingCount > 0 && (
                <>
                  <div className={styles.remainingCount} role="status">
                    <strong>{remainingCount} {remainingCount === 1 ? 'item' : 'items'} still to add</strong>
                    <span>{readyCount} ready to send
                      {unmatched.items.length > 0 && ` · ${unmatched.items.length} to review`}
                      {pending.items.length > 0 && ` · ${pending.items.length} matching`}
                    </span>
                  </div>
                  {locationId && transferControls}
                </>
              )}
              <KrogerCartLink variant={showReview && remainingCount > 0 ? 'secondary' : 'primary'}>
                {transferUncertain ? 'Review Kroger cart' : remainingCount > 0 ? 'Open Kroger cart' : 'Open Kroger cart to check out'}
              </KrogerCartLink>
              {sentCount > 0 && (
                <details className={styles.receiptDetails}>
                  <summary>Items already sent ({sentCount})</summary>
                  <ul className={styles.receiptList}>
                    {cartItems.map(({ id, product, quantity }) => (
                      <li key={id}><span>{product.name}</span><strong>×{quantity}</strong></li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          {showReview && (
            <>
              <div className={styles.store}>
              <form className={styles.inline} onSubmit={findStores}>
                <label>
                  Delivery ZIP code
                  <input value={zip} placeholder="Enter ZIP code" inputMode="numeric" autoComplete="postal-code" pattern="[0-9]{5}"
                    maxLength={5} required disabled={locked} onChange={(event) => {
                      setZip(event.target.value);
                      setLocations(null);
                      setLocationId('');
                      setSelections({});
                      setSearched({});
                    }} />
                </label>
                <button className={styles.secondary} disabled={locked}>
                  <MapPin size={16} aria-hidden="true" /> {busy === 'stores' ? 'Searching Kroger…' : 'Find Kroger stores'}
                </button>
              </form>
              {locations?.length === 0 && <p>No Kroger stores found near this ZIP code. Try another delivery ZIP code.</p>}
              {locationId && (
                <label>
                  Kroger store
                  <select value={locationId} disabled={locked} onChange={(event) => {
                    setLocationId(event.target.value);
                    setSelections({});
                    setSearched({});
                    setFilter('all');
                  }}>
                    {locations.map((location) => (
                      <option key={location.id} value={location.id}>{location.name} · {location.address}</option>
                    ))}
                  </select>
                </label>
              )}
              </div>
              {locationId && (
                <>
                  <div className={styles.sectionHead}>
                    <h4>{sentCount > 0 ? 'Remaining Kroger products' : 'Review Kroger products'}</h4>
                    {pending.items.length > 0 && <p className={styles.hint} role="status">Matching {pending.items.length}…</p>}
                  </div>
                  <div className={styles.filters} role="group" aria-label="Filter grocery products">
                    {[
                      { value: 'all', label: 'All items', count: remainingItems.length },
                      { value: 'review', label: 'Needs review', count: unmatched.items.length },
                      { value: 'ready', label: 'Ready', count: readyCount },
                      { value: 'excluded', label: 'Left out', count: excluded.items.length },
                    ].map(({ value, label, count }) => (
                      <button key={value} type="button" className={styles.filter}
                        aria-pressed={filter === value} onClick={() => setFilter(value)}>
                        {label} <span>{count}</span>
                      </button>
                    ))}
                  </div>
                  {visibleCount === 0 && (
                    <p className={styles.empty} role="status">{filter === 'review'
                      ? 'No items need review right now.' : filter === 'excluded'
                        ? 'No items left out.' : 'No items ready to add yet.'}</p>
                  )}
                  <ul className={styles.matches} hidden={visibleCount === 0}>
                    {groups.filter(({ items }) => items.length > 0).flatMap(({ label, filter: groupFilter, items }) => [
                      groupFilter === 'excluded' ? (
                        <li key={label} hidden={filter !== 'all' && filter !== 'excluded'} className={styles.excludedHeading}>
                          <h5>
                            <CircleMinus size={19} aria-hidden="true" />
                            {label}
                            <span className={styles.excludedCount}>{items.length} {items.length === 1 ? 'item' : 'items'}</span>
                          </h5>
                          <p>Check <strong>Include in cart</strong> to add a matched item back.</p>
                        </li>
                      ) : (
                        <li key={label} hidden={filter !== 'all'} className={styles.groupHeading}><h5>{label}</h5></li>
                      ),
                      ...items.map((item) => (
                        <ProductMatch key={`${locationId}:${item.id}:${item.name}`} item={item} locationId={locationId}
                          selection={selections[item.id]} disabled={locked} searchProducts={searchProducts}
                          included={!excludedIds.has(item.id)} onInclude={setItemIncluded}
                          hidden={filter !== 'all' && filter !== groupFilter}
                          onSuggest={applySuggestion} onSearched={markSearched}
                          onSelect={(selection) => setSelections((current) => ({ ...current, [item.id]: selection }))} />
                      )),
                    ])}
                  </ul>
                  {!sentCount && transferControls}
                </>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
}
