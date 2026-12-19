import 'server-only';

const api = 'https://api.kroger.com/v1';
const oauth = api + '/connect/oauth2';
let catalogToken;
let catalogRequest;
const catalogRetryAt = new Map();

export class KrogerCatalogRateLimitError extends Error {
  constructor(retryAt) {
    super('Kroger catalog search is temporarily rate limited. Try again later.');
    this.retryAfterSeconds = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
  }
}

export const krogerSecret = () => process.env.NEXTAUTH_SECRET;
export const krogerRedirectUri = () => process.env.KROGER_REDIRECT_URI;

export function krogerEnabled() {
  return Boolean(process.env.KROGER_CLIENT_ID && process.env.KROGER_CLIENT_SECRET
    && krogerRedirectUri() && krogerSecret());
}

export function krogerAuthorize(state) {
  const query = new URLSearchParams({
    client_id: process.env.KROGER_CLIENT_ID,
    redirect_uri: krogerRedirectUri(),
    response_type: 'code',
    scope: 'cart.basic:write',
    state,
  });
  return oauth + '/authorize?' + query;
}

async function request(url, options) {
  let status = null;
  try {
    const response = await fetch(url, { ...options, cache: 'no-store', signal: AbortSignal.timeout(10000) });
    status = response.status;
    return response;
  } finally {
    console.info('kroger_api_request', { endpoint: new URL(url).pathname, status });
  }
}

async function catalogFetch(url, options) {
  const path = new URL(url).pathname;
  const retryAt = catalogRetryAt.get(path);
  if (retryAt > Date.now()) throw new KrogerCatalogRateLimitError(retryAt);

  const response = await request(url, options);
  if (response.status !== 429) return response;
  const header = response.headers.get('retry-after');
  const seconds = /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
  const nextAttempt = Date.now() + (Number.isFinite(seconds) ? Math.max(1, seconds) : 60) * 1000;
  catalogRetryAt.set(path, Math.max(catalogRetryAt.get(path) ?? 0, nextAttempt));
  throw new KrogerCatalogRateLimitError(catalogRetryAt.get(path));
}

async function token(params) {
  const credentials = Buffer.from(process.env.KROGER_CLIENT_ID + ':' + process.env.KROGER_CLIENT_SECRET).toString('base64');
  const send = params.grant_type === 'client_credentials' ? catalogFetch : request;
  const response = await send(oauth + '/token', {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + credentials,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params),
  });
  if (!response.ok) throw new Error('Kroger token request failed');
  const data = await response.json();
  if (!data.access_token || !(Number(data.expires_in) > 0)) throw new Error('Invalid Kroger token');
  return data;
}

export function exchangeKrogerCode(code) {
  return token({ grant_type: 'authorization_code', code, redirect_uri: krogerRedirectUri() });
}

async function catalog(path, params) {
  if (!catalogToken || catalogToken.expiresAt <= Date.now()) {
    catalogRequest ??= token({ grant_type: 'client_credentials', scope: 'product.compact' })
      .then((data) => {
        catalogToken = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) - 30) * 1000 };
      })
      .finally(() => { catalogRequest = undefined; });
    await catalogRequest;
  }
  const response = await catalogFetch(api + path + '?' + new URLSearchParams(params), {
    headers: { Authorization: 'Bearer ' + catalogToken.value },
  });
  if (response.status === 401) catalogToken = undefined;
  if (!response.ok) throw new Error('Kroger catalog request failed');
  return (await response.json()).data ?? [];
}

export function krogerLocations(zip) {
  return catalog('/locations', {
    'filter.zipCode.near': zip, 'filter.chain': 'Kroger', 'filter.limit': '10',
  });
}

export async function krogerProducts(term, locationId) {
  const products = await catalog('/products', {
    'filter.term': term, 'filter.locationId': locationId,
    'filter.fulfillment': 'dth', 'filter.limit': '8',
  });
  return products.flatMap((product) => {
    const item = product.items?.find((entry) => entry.fulfillment?.delivery !== false
      && entry.inventory?.stockLevel !== 'TEMPORARILY_OUT_OF_STOCK');
    if (!item || !/^\d{8,14}$/.test(product.upc) || !product.description) return [];
    const front = product.images?.find(({ perspective }) => perspective === 'front') ?? product.images?.[0];
    const image = ['medium', 'large', 'small', 'thumbnail']
      .map((size) => front?.sizes?.find((candidate) => candidate.size === size))
      .find((candidate) => /^https:\/\/(?:[\w-]+\.)*kroger\.com\//i.test(candidate?.url || ''));
    return [{
      upc: product.upc,
      name: product.description,
      size: item.size || '',
      categories: Array.isArray(product.categories) ? product.categories : [],
      temperature: typeof product.temperature?.indicator === 'string' ? product.temperature.indicator : null,
      soldBy: typeof item.soldBy === 'string' ? item.soldBy.toLowerCase() : null,
      imageUrl: image?.url ?? null,
      price: item.price?.promo > 0 ? item.price.promo : item.price?.regular,
    }];
  });
}

export function addKrogerCartItems(accessToken, items) {
  return request(api + '/cart/add', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: items.map((item) => ({ ...item, modality: 'DELIVERY' })) }),
  });
}
