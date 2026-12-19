import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { NextRequest, NextResponse } from 'next/server.js';
import { decode, encode } from 'next-auth/jwt';
import * as cart from '../src/lib/krogerCart.mjs';
import * as dates from '../src/lib/groceryDates.mjs';

test('the Kroger web callback restores the grocery range after consent', async () => {
  const callback = 'https://burn-nbyte.vercel.app/api/groceries/kroger';
  const origin = new URL(callback).origin;
  const secret = 'test-only-kroger-session-secret';
  const codes = [];
  const context = vm.createContext({ URL });
  const imports = {
    'node:crypto': { randomUUID },
    'next-auth/jwt': { encode, decode },
    'next/server': { NextResponse },
    '@/lib/auth': { requireAppApiSession: async () => ({ session: { user: { id: 'test-user' } } }) },
    '@/lib/prisma': { default: {} },
    '@/lib/groceryDates.mjs': dates,
    '@/lib/krogerCart.mjs': cart,
    '@/lib/kroger': {
      krogerEnabled: () => true,
      krogerRedirectUri: () => callback,
      krogerSecret: () => secret,
      krogerAuthorize: (state) => `https://api.kroger.com/v1/connect/oauth2/authorize?state=${state}`,
      exchangeKrogerCode: async (code) => {
        codes.push(code);
        return { access_token: 'test-token', expires_in: 1200 };
      },
      addKrogerCartItems: () => assert.fail('The callback cannot transfer cart items'),
      krogerLocations: () => assert.fail('Unexpected store request'),
      krogerProducts: () => assert.fail('Unexpected product request'),
      KrogerCatalogRateLimitError: class extends Error {},
    },
  };
  const source = readFileSync(new URL('../src/app/api/groceries/kroger/route.js', import.meta.url), 'utf8');
  const route = new vm.SourceTextModule(source, { context });
  await route.link((name) => new vm.SyntheticModule(Object.keys(imports[name]), function () {
    for (const [key, value] of Object.entries(imports[name])) this.setExport(key, value);
  }, { context }));
  await route.evaluate();

  const from = '2026-12-19';
  const through = '2026-12-21';
  const authorization = await route.namespace.POST(new NextRequest(callback, {
    method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'connect', from, through }),
  }));
  assert.equal(authorization.status, 200);
  const state = new URL((await authorization.json()).url).searchParams.get('state');
  const pending = authorization.cookies.get('bn-kroger-state');
  const headers = { Cookie: `${pending.name}=${pending.value}` };

  const rejected = await route.namespace.GET(new NextRequest(`${callback}?code=bad&state=incorrect`, { headers }));
  assert.equal(new URL(rejected.headers.get('Location')).searchParams.get('kroger'), 'error');
  assert.equal(rejected.cookies.has('bn-kroger-cart'), false);
  assert.equal(codes.length, 0);

  const returned = await route.namespace.GET(new NextRequest(`${callback}?code=mock-code&state=${state}`, { headers }));
  assert.equal(returned.status, 307);
  assert.equal(returned.headers.get('Location'), `${origin}/groceries?from=${from}&through=${through}&kroger=connected`);
  assert.equal(returned.headers.get('Cache-Control'), 'no-store');
  assert.equal(returned.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal(returned.cookies.get('bn-kroger-state').maxAge, 0);
  assert.equal(returned.cookies.get('bn-kroger-cart').httpOnly, true);
  assert.deepEqual(codes, ['mock-code']);
});
