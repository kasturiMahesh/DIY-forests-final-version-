# DIY Forests (diy-forests-next)

Next.js 15 (App Router) / React 19 / TypeScript / Tailwind frontend. Run the site with `npm install` then `npm run dev`
(http://localhost:3000). The frontend works without any of the backend setup below.

Deploying to AWS: **Amazon Lightsail** (one server with Docker and Caddy, a managed PostgreSQL database, SES) is the
main path, see [docs/DEPLOYMENT-LIGHTSAIL.md](docs/DEPLOYMENT-LIGHTSAIL.md). ECS Express Mode with RDS is an
alternative for more traffic: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Backend setup

Backend pieces so far: local PostgreSQL, Prisma with a `User` table, Auth.js v5 (Credentials, JWT sessions, role in the
token) and customer accounts (sign-up, sign-in, My bookings). Booking the webinar requires an account; there is no
Booking table yet and the checkout itself is still a demo. The video email gate is separate: it still uses its own
localStorage mock and needs no account.

Requires Docker Desktop running.

### 1. Environment

```bash
cp .env.example .env.local
```

Generate a secret and paste it into `NEXTAUTH_SECRET` in `.env.local`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`.env.local` is gitignored. Never commit it.

### 2. Start / stop local Postgres

```bash
docker compose -f docker-compose.dev.yml up -d      # start (also: npm run db:up)
docker compose -f docker-compose.dev.yml down       # stop, data is kept (also: npm run db:down)
docker compose -f docker-compose.dev.yml down -v    # stop AND delete all data
```

Container `diyforests-postgres`, PostgreSQL 16, database `diyforests_next`, named volume `diyforests-next-pg-data`,
port 5432 on localhost. If 5432 is taken, change the left side of the port mapping in `docker-compose.dev.yml`
(for example `5433:5432`) and the port in `DATABASE_URL`.

### 3. Migrations

```bash
npm run db:migrate -- --name <migration_name>   # create + apply during development
npm run db:deploy                               # apply existing migrations only
npm run db:generate                             # regenerate the Prisma client
```

These scripts load `DATABASE_URL` from `.env.local` (Prisma's own CLI only reads `.env`).

### 4. Create the first admin user (CLI only)

```bash
npx tsx scripts/create-admin.ts      # or: npm run admin:create
```

It asks for an email, optional name and a password (minimum 12 characters), then creates a user with role `ADMIN`. If the email already has an account, it makes that account an `ADMIN`
and sets the new password instead (signing out its existing sessions), so it is safe to re-run.
With `ADMIN_EMAIL`, `ADMIN_PASSWORD` and optionally `ADMIN_NAME` set, it asks nothing (used in the Docker image,
see [docs/DEPLOYMENT-LIGHTSAIL.md](docs/DEPLOYMENT-LIGHTSAIL.md#first-admin-and-two-step-sign-in), or
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#creating-the-first-admin) on ECS).

`npm run admin:list` lists the admin accounts. `ADMIN_EMAIL=... npm run admin:remove` turns that admin back into a
customer and signs out its sessions (it refuses to remove the last admin). See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#listing-and-removing-admins).

Admins sign in with a password and, when `ADMIN_TWO_STEP=on` (off by default for now), a code from an authenticator
app: the first admin sign-in then shows a setup page (QR code, then 10 one-time recovery codes). `ADMIN_EMAIL=... npm run admin:reset-2fa` clears it for an admin who lost
their phone. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#admin-two-step-sign-in).

What admins do (sign-ins, refunds, session and support changes) is recorded; **Admin → Activity** shows the latest 200.
This is the only way to create an admin: no HTTP route or UI can create or promote a user.

### Customer accounts

- Pages: `/account/sign-up`, `/account/sign-in`, `/account/bookings` (signed-in only). Both forms accept
  `?redirect=/some/path` (same-site paths only) to return the visitor to where they came from.
- Sign-up is `POST /api/account/sign-up` and always creates a `CUSTOMER`. Only the CLI script above can create an admin.
- Forgot password: `/account/forgot-password` emails a single-use link (30 minutes) to `/account/reset-password`.
  The answer is the same whether or not the email has an account. Only a SHA-256 of the token is stored. Changing the
  password sets `User.passwordChangedAt`, which signs out every session that signed in before it. The link uses
  `NEXTAUTH_URL`.
- Change password: `/account/change-password` (account menu, and the admin portal's sidebar) needs the current password,
  follows the same rules as a reset, and is rate-limited like a reset (20 attempts per IP per 15 minutes) plus 10 per
  account. It also sets `passwordChangedAt`, so other devices are signed out; the page signs this device back in with
  the new password. Handled by `POST /api/account/change-password` (`lib/password-change.ts`).
- Reserving a seat, opening checkout and submitting checkout each re-check the session and send signed-out visitors to
  sign-in.

## Razorpay Test Mode (real payments, fake money)

1. In the Razorpay dashboard switch to **Test Mode**, create API keys, and put them in `.env.local`:

   ```
   PAYMENT_GATEWAY_MODE="razorpay"
   RAZORPAY_KEY_ID="rzp_test_..."
   RAZORPAY_KEY_SECRET="..."
   RAZORPAY_WEBHOOK_SECRET="<any long random string; you enter the same one in the dashboard>"
   ```

   Live keys (`rzp_live_`) are accepted only with `RAZORPAY_ALLOW_LIVE="true"`, and that switch then requires a
   live key: a mismatch either way stops the server from starting. The server logs the active mode once at startup
   (`payments: simulated | razorpay test | razorpay live`). In production `PAYMENT_GATEWAY_MODE` must be `razorpay`
   or the server will not start.

2. Restart `npm run dev`. Checkout now opens the real Razorpay popup instead of the simulated screen.
3. **Webhooks need a public URL.** Razorpay cannot reach `localhost`, so run a tunnel to port 3000, for example
   `ngrok http 3000` (or `cloudflared tunnel --url http://localhost:3000`).
4. In Dashboard -> Settings -> Webhooks -> Add New Webhook (Test Mode):
   - **Webhook URL:** `https://<your-tunnel-host>/api/webhooks/razorpay`
   - **Secret:** the same value as `RAZORPAY_WEBHOOK_SECRET`
   - **Active events:** `payment.captured`, `payment.failed`, `refund.created`, `refund.processed` and `refund.failed`
5. Pay with Razorpay's published test cards (any future expiry, any CVV), for example `4111 1111 1111 1111`. Use the
   dashboard's test options to make a payment fail.

A booking becomes CONFIRMED only from Razorpay's own answer, never from the browser. Three things ask Razorpay, so a lost
or late webhook does not leave a paid booking pending (`lib/payment-verification.ts`):

- the signed webhook;
- Checkout's success handler sends Razorpay's payment id, order id and signature to
  `POST /api/bookings/[id]/verify-payment`, which checks the signature (HMAC-SHA256 of `order_id|payment_id` with
  `RAZORPAY_KEY_SECRET`) and then fetches the payment from Razorpay (`GET /v1/payments/{id}`);
- while a booking is unpaid, the checkout's status poll asks Razorpay for the order's payments at most once every 15
  seconds per booking, and every 5 minutes the server checks every unpaid booking from the last 24 hours the same way.

Whichever finds a captured payment first records it through `processPaymentEvent()` with the event id
`verify_<payment_id>_captured`; the rest change nothing. Refunds are confirmed by Razorpay too: cancelling starts the refund, but it is marked processed or failed only by the `refund.*` webhook. USD
orders need "International Payments" enabled on the Razorpay account.

## Cancellations and refunds

Customers cancel a CONFIRMED booking from My bookings. The refund comes from `lib/refund-policy.ts` (10+ days before
the start: 100%, 5 to 10 days: 50%, less: 0%), decided on the server. The refund is sent to the gateway after the
cancellation is saved. Every refund attempt is a `BookingRefund` row whose id is the Razorpay receipt, so webhooks
match the exact attempt. Creating an attempt checks, under the booking lock, that PENDING + PROCESSED attempts never
exceed the refund amount.

- **Refused outright** (a 4xx): the attempt is FAILED and the booking is flagged.
- **Timeout or other unclear error:** the attempt stays PENDING, because the refund may exist.

"Retry refund" on the booking page asks Razorpay first, using `GET /v1/refunds/{id}` (or the payment's refund list
when no id came back, at least 10 minutes after the attempt). It makes a new attempt only if Razorpay says the current
one failed or never existed. A pending refund is never retried.

Admins can also "Cancel and refund everyone" for a whole session (100% each). The bookings are cancelled at once;
the refunds and emails are sent in the background and the session's admin page shows the progress.

Every 10 minutes (and at startup) the server checks for refund attempts that never got a Razorpay refund id, for
example because the server stopped mid-refund. If Razorpay has the refund it is recorded; if not, the attempt is
marked failed and the booking flagged for "Retry refund". This check never sends a refund. Admin, Webinar bookings has
"Refund failed" and "Refund stuck" (pending over an hour) filters, and the dashboard counts both.
In simulated mode the refund is instant and a simulated `refund.processed` event goes through the same processor.
