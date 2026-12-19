import { randomUUID } from 'node:crypto';
import { encode, decode } from 'next-auth/jwt';
import { NextResponse } from 'next/server';
import { requireAppApiSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { groceryDateRange, parseGroceryDate } from '@/lib/groceryDates.mjs';
import { isKrogerPackageQuantity, krogerCartItemLimit, krogerPackageLimit } from '@/lib/krogerCart.mjs';
import {
  addKrogerCartItems, exchangeKrogerCode, krogerAuthorize, krogerEnabled,
  krogerLocations, krogerProducts, krogerRedirectUri, krogerSecret, KrogerCatalogRateLimitError,
} from '@/lib/kroger';

const stateCookie = 'bn-kroger-state';
const cartCookie = 'bn-kroger-cart';
const path = '/api/groceries/kroger';

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function cookieOptions(maxAge) {
  return {
    path, maxAge, httpOnly: true, sameSite: 'lax',
    secure: new URL(krogerRedirectUri()).protocol === 'https:',
  };
}

async function readCookie(req, name, userId) {
  const value = req.cookies.get(name)?.value;
  if (!value) return null;
  const data = await decode({ token: value, secret: krogerSecret() }).catch(() => null);
  return data?.userId === userId && data.kind === name ? data : null;
}

async function setCookie(response, name, data, maxAge) {
  const value = await encode({ token: { ...data, kind: name }, secret: krogerSecret(), maxAge });
  response.cookies.set(name, value, cookieOptions(maxAge));
}

function mobileBrowserResult(ok) {
  const message = ok
    ? 'Kroger sign-in is complete. Return to BurnnByte and tap Check Kroger connection.'
    : 'Kroger sign-in could not be completed. Return to BurnnByte and try again.';
  return new NextResponse(message, {
    status: ok ? 200 : 400,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

async function completeMobileSignIn(query, state) {
  const db = prisma.krogerMobileConnection;
  const claimed = await db.updateMany({
    where: { state, status: 'pending', expiresAt: { gt: new Date() } },
    data: { status: 'processing' },
  });
  if (!claimed.count) return mobileBrowserResult(false);

  const code = query.get('code');
  const token = code && !query.has('error') ? await exchangeKrogerCode(code).catch(() => null) : null;
  const connection = await db.findUnique({ where: { state } });
  if (!connection) return mobileBrowserResult(false);
  const cartToken = token ? await encode({
    token: { kind: cartCookie, userId: connection.userId, accessToken: token.access_token },
    secret: krogerSecret(),
    maxAge: Math.min(Number(token.expires_in), 1800),
  }) : null;
  const saved = await db.updateMany({
    where: { state, status: 'processing', expiresAt: { gt: new Date() } },
    data: { status: cartToken ? 'connected' : 'failed', cartToken },
  });
  return mobileBrowserResult(Boolean(cartToken && saved.count));
}

export async function GET(req) {
  const query = req.nextUrl.searchParams;
  const state = query.get('state');
  if (krogerEnabled() && /^mobile-[a-f0-9-]{36}$/.test(state ?? '') && (query.has('code') || query.has('error'))) {
    return completeMobileSignIn(query, state).catch(() => mobileBrowserResult(false));
  }
  const auth = await requireAppApiSession();
  if (auth.response) return auth.response;
  if (!krogerEnabled()) return json({ error: 'Kroger shopping is unavailable.' }, 503);
  const userId = auth.session.user.id;

  if (query.has('code') || query.has('error')) {
    const pending = await readCookie(req, stateCookie, userId);
    const back = new URL('/groceries', krogerRedirectUri());
    if (pending?.from && pending?.through) {
      back.searchParams.set('from', pending.from);
      back.searchParams.set('through', pending.through);
    } else if (pending?.date) {
      back.searchParams.set('date', pending.date);
    }
    back.searchParams.set('kroger', 'error');
    let token;
    const code = query.get('code');
    if (pending?.state === query.get('state') && code && !query.has('error')) {
      token = await exchangeKrogerCode(code).catch(() => null);
    }
    if (token) back.searchParams.set('kroger', 'connected');
    const response = NextResponse.redirect(back, {
      headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
    response.cookies.set(stateCookie, '', cookieOptions(0));
    if (token) {
      await setCookie(response, cartCookie, { userId, accessToken: token.access_token },
        Math.min(Number(token.expires_in), 1800));
    }
    return response;
  }

  return json({ connected: Boolean(await readCookie(req, cartCookie, userId)) });
}

export async function POST(req) {
  const auth = await requireAppApiSession();
  if (auth.response) return auth.response;
  if (!krogerEnabled()) return json({ error: 'Kroger shopping is unavailable.' }, 503);
  if (req.headers.get('origin') !== new URL(krogerRedirectUri()).origin) {
    return json({ error: 'Invalid request origin.' }, 403);
  }
  const userId = auth.session.user.id;
  const body = await req.json().catch(() => null);
  try {
    switch (body?.action) {
      case 'connect': {
        if (body.mobile === true) {
          const state = 'mobile-' + randomUUID();
          const data = { state, status: 'pending', expiresAt: new Date(Date.now() + 600000), cartToken: null };
          await prisma.krogerMobileConnection.deleteMany({ where: { expiresAt: { lte: new Date() } } });
          await prisma.krogerMobileConnection.upsert({
            where: { userId }, create: { ...data, userId }, update: data,
          });
          const response = json({ url: krogerAuthorize(state) });
          await setCookie(response, stateCookie, { userId, state, mobile: true }, 600);
          return response;
        }
        const range = groceryDateRange(body.from, body.through);
        const selection = range ? { from: body.from, through: body.through }
          : parseGroceryDate(body.date) ? { date: body.date } : {};
        const state = randomUUID();
        const response = json({ url: krogerAuthorize(state) });
        await setCookie(response, stateCookie, { userId, state, ...selection }, 600);
        return response;
      }
      case 'finishMobile': {
        const pending = await readCookie(req, stateCookie, userId);
        if (!pending?.mobile) return json({ connected: false, pending: false });
        const where = { state: pending.state, userId, expiresAt: { gt: new Date() } };
        const connection = await prisma.krogerMobileConnection.findFirst({ where });
        if (!connection || connection.status === 'failed') return json({ connected: false, pending: false });
        if (!connection.cartToken) return json({ connected: false, pending: true });

        const token = await decode({ token: connection.cartToken, secret: krogerSecret() }).catch(() => null);
        const maxAge = token ? Math.floor(token.exp - Date.now() / 1000) : 0;
        if (maxAge <= 0) return json({ connected: false, pending: false });
        const consumed = await prisma.krogerMobileConnection.deleteMany({ where: { ...where, status: 'connected' } });
        if (!consumed.count) return json({ connected: false, pending: false });
        const response = json({ connected: true });
        response.cookies.set(cartCookie, connection.cartToken, cookieOptions(maxAge));
        response.cookies.set(stateCookie, '', cookieOptions(0));
        return response;
      }
      case 'locations': {
        if (typeof body.zip !== 'string' || !/^\d{5}$/.test(body.zip)) {
          return json({ error: 'Enter a five-digit ZIP code.' }, 400);
        }
        const locations = await krogerLocations(body.zip);
        return json({ locations: locations.map(({ locationId, name, address }) => ({
          id: locationId, name, address: [address?.addressLine1, address?.city].filter(Boolean).join(', '),
        })) });
      }
      case 'products': {
        if (typeof body.term !== 'string' || !body.term.trim() || body.term.length > 150
          || typeof body.locationId !== 'string' || !/^[a-z\d]{1,20}$/i.test(body.locationId)) {
          return json({ error: 'Choose a store and enter a grocery item.' }, 400);
        }
        return json({ products: await krogerProducts(body.term.trim(), body.locationId) });
      }
      case 'cart': {
        const session = await readCookie(req, cartCookie, userId);
        if (!session) return json({ error: 'Connect your Kroger account to add items.' }, 401);
        if (!Array.isArray(body.items) || !body.items.length || body.items.length > krogerCartItemLimit) {
          return json({ error: `Choose between 1 and ${krogerCartItemLimit} Kroger items.` }, 400);
        }
        const quantities = new Map();
        for (const item of body.items) {
          if (typeof item?.upc !== 'string' || !/^\d{8,14}$/.test(item.upc)
            || !isKrogerPackageQuantity(item.quantity)) {
            return json({ error: `Enter a whole package quantity between 1 and ${krogerPackageLimit}.` }, 400);
          }
          const quantity = (quantities.get(item.upc) ?? 0) + item.quantity;
          if (quantity > krogerPackageLimit) return json({ error: `Choose at most ${krogerPackageLimit} packages per product.` }, 400);
          quantities.set(item.upc, quantity);
        }
        const items = Array.from(quantities, ([upc, quantity]) => ({ upc, quantity }));
        const result = await addKrogerCartItems(session.accessToken, items);
        if (result.status === 401) {
          const response = json({ error: 'Your Kroger connection expired. Connect again to continue.' }, 401);
          response.cookies.set(cartCookie, '', cookieOptions(0));
          return response;
        }
        if (result.ok) return json({ added: true });
        if (result.status >= 500) throw new Error('Unconfirmed Kroger cart update');
        return json({ error: 'Kroger declined the cart update. Review your selections and Kroger cart.' }, 422);
      }
      default:
        return json({ error: 'Unknown Kroger action.' }, 400);
    }
  } catch (error) {
    if (error instanceof KrogerCatalogRateLimitError) {
      const response = json({ error: error.message }, 429);
      response.headers.set('Retry-After', String(error.retryAfterSeconds));
      return response;
    }
    return body?.action === 'cart'
      ? json({ error: 'Kroger did not confirm the update. Check your Kroger cart before adding again.', uncertain: true }, 502)
      : json({ error: 'Kroger is temporarily unavailable. Try again in a moment.' }, 502);
  }
}
