import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createKrogerProductSearch } from '../src/lib/krogerProductSearch.mjs';

test('shares Kroger searches at the same store and expires results after two minutes', async () => {
  let time = 0;
  const calls = [];
  const search = createKrogerProductSearch(async (location, term) => {
    calls.push([location, term]);
    return [location, term];
  }, () => time);

  const first = search('a', ' ground  cinnamon ');
  assert.equal(first, search('a', 'GROUND CINNAMON'));
  assert.deepEqual(await first, ['a', 'ground cinnamon']);
  time = 119_999;
  await search('a', 'ground cinnamon');
  await search('b', 'ground cinnamon');
  assert.deepEqual(calls, [['a', 'ground cinnamon'], ['b', 'ground cinnamon']]);
  time = 120_000;
  await search('a', 'ground cinnamon');
  assert.equal(calls.length, 3);
});

test('respects Kroger Retry-After while allowing already loaded searches', async () => {
  let time = 0;
  const calls = [];
  const search = createKrogerProductSearch(async (location, term) => {
    calls.push([location, term]);
    if (term === 'peas' && time === 0) {
      throw Object.assign(new Error('Kroger rate limit'), { status: 429, retryAfterSeconds: 90 });
    }
    return [];
  }, () => time);

  await search('a', 'spinach');
  await assert.rejects(search('a', 'peas'), /Kroger rate limit/);
  await search('a', 'spinach');
  await assert.rejects(search('b', 'celery'), /rate limited/);
  assert.equal(calls.length, 2);
  time = 90_000;
  await search('a', 'peas');
  assert.equal(calls.length, 3);
});

test('allows an ordinary failed request to be tried again', async () => {
  let attempts = 0;
  const search = createKrogerProductSearch(async () => {
    attempts++;
    if (attempts === 1) throw new Error('Temporary failure');
    return [];
  });

  await assert.rejects(search('a', 'peas'), /Temporary failure/);
  assert.deepEqual(await search('a', 'peas'), []);
  assert.equal(attempts, 2);
});

test('backs off upstream product requests without blocking store lookups or counting suppressed calls', async () => {
  let time = 0;
  const requests = [];
  const logged = [];
  const context = vm.createContext({
    AbortSignal, Buffer, URL, URLSearchParams,
    Date: class extends Date { static now() { return time; } },
    process: { env: {} },
    console: { info(event, { endpoint, status }) { logged.push([event, endpoint, status]); } },
    fetch: async (url) => {
      const { pathname } = new URL(url);
      requests.push(pathname);
      if (pathname.endsWith('/token')) {
        return Response.json({ access_token: 'mock-token', expires_in: 3600 });
      }
      if (pathname.endsWith('/products') && time === 0) {
        return new Response(null, { status: 429, headers: { 'Retry-After': '90' } });
      }
      return Response.json({ data: [] });
    },
  });
  const source = readFileSync(new URL('../src/lib/kroger.js', import.meta.url), 'utf8');
  const krogerModule = new vm.SourceTextModule(source, { context });
  await krogerModule.link(() => new vm.SyntheticModule([], () => {}, { context }));
  await krogerModule.evaluate();
  const { krogerProducts, krogerLocations, KrogerCatalogRateLimitError } = krogerModule.namespace;
  const isRateLimit = (error) => error instanceof KrogerCatalogRateLimitError && error.retryAfterSeconds === 90;

  await assert.rejects(krogerProducts('peas', 'a'), isRateLimit);
  await assert.rejects(krogerProducts('spinach', 'b'), isRateLimit);
  await krogerLocations('45202');
  time = 90_000;
  await krogerProducts('spinach', 'b');
  assert.deepEqual(requests, ['/v1/connect/oauth2/token', '/v1/products', '/v1/locations', '/v1/products']);
  assert.deepEqual(logged, [
    ['kroger_api_request', '/v1/connect/oauth2/token', 200],
    ['kroger_api_request', '/v1/products', 429],
    ['kroger_api_request', '/v1/locations', 200],
    ['kroger_api_request', '/v1/products', 200],
  ]);
});
