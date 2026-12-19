## BurnnByte

BurnnByte is a Next.js app with a Prisma/Postgres backend and a Capacitor mobile wrapper in `apps/mobile`.

## Local Development

Install dependencies, make sure your `.env` is configured, then run:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Admin Bootstrap

Admin access is database-backed through `User.isAdmin`.

To promote an existing user to admin:

```bash
npm run admin:grant -- you@example.com
```

Notes:
- The user must already exist in the database.
- You do not need to start the app before running this command.
- If the user is already signed in, sign out and back in after granting admin so the session picks up the new flag.

Admins can open `/admin/access` to search for users and grant or revoke manual full access.

## Access Model

Current access rules:
- New users get 14 days of full app access.
- After 14 days, users need an active subscription or a manual full-access grant.
- Specific users can be comped through the admin access UI.
- Admin users bypass app-access enforcement automatically.

### AI usage limits

All text and image-understanding generation uses GPT-5.4; OpenAI's moderation model is still used for safety checks. AI requests are metered by account, including automatic grocery refreshes. By default users have an estimated $3 USD allowance per UTC calendar month and admins have $10. Profile shows the percentage used and reset date; Admin access shows an account's estimated cost.

The model, token prices, default limits, and request caps live together in `src/lib/aiConfig.cjs`. Change the model and its prices together, and verify that a replacement model supports the existing image inputs, structured outputs, and request parameters. You can override the monthly and burst limits per deployment with `AI_MONTHLY_LIMIT_USD`, `AI_ADMIN_MONTHLY_LIMIT_USD`, `AI_ACTIONS_PER_10_MINUTES`, and `AI_MAX_CONCURRENT_REQUESTS`; defaults are 3, 10, 10, and 2 respectively. There is no per-user override. Image input reservations are estimates. Charges from the provider may differ, and a request with an uncertain outcome keeps its reservation so costs are not silently missed. Reservations mean that a large request can be denied before the displayed allowance reaches 100%.

Deploy the `20261207120000_add_ai_usage` database migration before deploying the code that uses it. Prisma client generation is required when installing or updating dependencies. Normal food and workout tracking remains available when AI requests are limited; automatic grocery refreshes can be skipped until the allowance resets.

On December 7, 2026, a synthetic GPT-5.4 test generated seven days of three meals plus four workouts for approximately $0.0791 in model charges ($0.0597 meals, $0.0194 workouts). This used representative prompts rather than the full application workflow; grocery refreshes, retries, images, larger profiles, and other actions add cost.

Manual full-access grants are managed through the internal admin page and stored in the database.

## Useful Commands

```bash
npm run dev
npm run lint
npm run migrate:deploy
npm run admin:grant -- you@example.com
```

## Stripe web billing

Web subscriptions use Stripe Checkout and the Stripe customer portal. Configure these server-only values in `.env` (never expose the secret key in browser code):

```bash
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
STRIPE_PRICE_MONTHLY=price_1U85ZX2ORNaK6on1HHSNfq3i
APP_URL=https://your-domain.example
```

Register `https://your-domain.example/api/stripe/webhook` as a Stripe webhook destination and select `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`.

## Email verification

New accounts must verify their email before signing in, and their 14-day trial begins when verification succeeds. Transactional email is sent through Resend; its free tier currently includes 3,000 emails per month, with a 100-email daily limit. Set these server-only values in `.env`:

```bash
RESEND_EMAIL_API_KEY=re_...
EMAIL_FROM="BurnnByte <verify@auth.your-domain.example>"
EMAIL_REPLY_TO=support@your-domain.example
APP_URL=https://your-domain.example
```

Add and verify the sending domain (a dedicated subdomain such as `auth.your-domain.example` is recommended) in Resend, then add its DNS records at your DNS host. This can coexist with Proton Mail: leave existing Proton MX records unchanged and add only the records Resend requests. `EMAIL_REPLY_TO` can point to the Proton inbox that should receive customer replies. Deploy the migrations with `npm run migrate:deploy`.

## Kroger delivery

Register BurnnByte in the [Kroger Developer Portal](https://developer.kroger.com/) for the public Products, Locations, and Cart APIs. Register the exact callback URL for the BurnnByte web environment you are configuring and set these server-side variables alongside the app's existing `NEXTAUTH_SECRET`.

```dotenv
KROGER_CLIENT_ID=your-client-id
KROGER_CLIENT_SECRET=your-client-secret
KROGER_REDIRECT_URI=https://burn-nbyte.vercel.app/api/groceries/kroger
```

The integration uses `product.compact` for catalog lookup and `cart.basic:write` for customer-authorized cart updates. The Prisma migrations add the Capacitor sign-in handoff and a fingerprint for saved grocery lists.

For production, use the public HTTPS domain that serves the BurnnByte app on Vercel, with `/api/groceries/kroger` appended. The app can use its Vercel production domain or a custom app subdomain connected to the Vercel project. Register the full URL in Kroger Developers and set that exact URL as the production `KROGER_REDIRECT_URI`. Set the client credentials in the production server environment and use the same HTTPS origin for web and Capacitor. Deploy the code and run `npm run migrate:deploy` against the database used by that deployment before testing native sign-in.

Open **Groceries → Order delivery** on the web or in the Capacitor app. Enter a U.S. delivery ZIP code and choose a nearby Kroger store. When all eligible products have a comparable per-package price, BurnnByte suggests the purchase that covers the requested amount at the lowest estimated total. Equal prices and products with incomparable prices use least surplus, then fewest packages. Review the products and package counts, and clear **Include in cart** for items you want to leave out.

On the web, Kroger sign-in returns the shopper to the BurnnByte grocery list. In the Capacitor app, Kroger sign-in opens in the device browser. After authorizing, return to BurnnByte and tap **Check Kroger connection**.

BurnnByte sends up to 50 selected items at a time. If more are ready, use **Add next** to send another batch. **Open Kroger cart to check out** opens Kroger's web cart. Kroger confirms delivery availability for the customer's full address and handles scheduling and payment.

## Mobile Wrapper

The mobile app lives in `apps/mobile` and wraps the hosted web app with Capacitor.

Useful commands:

```bash
npm run mobile:add:android
npm run mobile:add:ios
npm run mobile:sync
```

Set `CAPACITOR_SERVER_URL` in `apps/mobile/.env` to the same public HTTPS origin used by production `APP_URL`. Verification and password-reset links open safely in a desktop or mobile browser and update the shared account in the database; mobile users can then return to the app and sign in.
