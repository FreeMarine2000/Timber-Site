# Timber

Timber (branded **TimberCraft**) is an online timber shop. Customers design custom-cut
pieces in a 3D log configurator, size parts with a board-foot calculator, and send an
order that the shop confirms by email. No payment is taken online yet: the shop contacts
the customer to arrange payment and delivery.

- **Backend:** Django 6 + Django REST Framework (`backend/`). Prices every order on the
  server from the wood-species catalogue, converts USD to INR with a cached live rate,
  emails order confirmations, and handles customer accounts (session cookies, email
  verification, password reset).
- **Frontend:** Next.js 16 + React 19 + Tailwind + three.js (`frontend/`). Pages: home and
  configurator (`/`), calculator (`/calculator`), cart and checkout (`/cart`), order
  confirmation, sign-up, login, account (order history), forgot/reset password and email
  confirmation.

## Requirements

- Python 3.13 (3.12+ should work)
- Node.js 24 (the version in `frontend/.nvmrc`, which CI uses; 20 or newer should work)

## Run it locally

Run the backend and the frontend in two terminals.

### Backend (http://localhost:8000)

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate                 # again after every pull
python manage.py refresh_exchange_rate   # stores today's USD -> INR rate
python manage.py createsuperuser         # optional: for the admin at /admin/
python manage.py runserver
```

The example `.env` is enough to boot: debug mode, SQLite (`backend/db.sqlite3`) and emails
printed to the console (that is where the sign-up confirmation and password-reset links
appear). Without `refresh_exchange_rate` the site still works, but shows prices in USD only.

### Frontend (http://localhost:3000)

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

## Prices

The backend is the only place prices are worked out. The frontend sends the cart (or the
calculator's cut list, or the configurator's design) to `POST /api/orders/quote/` and shows
what comes back; it never calculates a price itself. Every amount on the wire is
`{"amount": "12.34", "currency": "INR"}`, an exact decimal string.

All prices live in the database and are edited in the Django admin (`/admin/`):

- **Wood species:** price per board foot (USD) for custom cuts.
- **Products:** price per unit (USD) for stock items.
- **Shipping rules:** a USD amount, optionally from a minimum order subtotal. The first
  active rule (by sort order) that matches is charged; with none, orders are refused rather
  than shipped free. Sort orders start at 0, so to put a rule such as "free over $200" ahead
  of the flat rate, give the flat rate a higher number.
- **Pricing settings:** the tax rate (charged on the subtotal) and how many hours the
  exchange rate may age before it is shown as stale.

Migrations seed the values used so far: placeholder species prices, $18 flat shipping and 7%
tax. Catalogue prices are in USD and converted per line for customers shown INR.

### Exchange rate

The USD -> INR rate is stored in the database and only `python manage.py
refresh_exchange_rate` updates it. Requests never fetch it. If the refresh fails, the command
exits with an error and the stored rate is kept. A rate older than the max age is still
used but marked stale, and the cart says so. With no stored rate, INR prices are
unavailable and the site shows USD. In production, run the command on a schedule (for
example a daily Render cron job).

## Orders, statuses and stock

- **Statuses.** An order is *received* when placed, then *confirmed*, *ready* and
  *completed*. It can be *cancelled* until it is completed. Completed and cancelled are
  final. The allowed changes are `OrderSnapshot.TRANSITIONS` in `products/models.py`.
- **Changing a status.** In the admin, open *Order snapshots*, tick the orders and choose
  *Mark confirmed*, *Mark ready*, *Mark completed* or *Cancel order*. Orders the change
  does not apply to are skipped with a warning. The status can't be edited on the order form,
  and orders can't be deleted: cancel them instead. Each order page lists its changes
  (who, when, whether the email went out). In code, use
  `order.transition_to(status, by=user, note="...")`. Writing `status` directly (for example
  `queryset.update(status=...)`) skips the checks, the history, the emails and the stock.
- **Emails.** Each change to confirmed, ready, completed or cancelled emails the customer
  (with a separate copy to `ORDER_NOTIFY_EMAIL`), with a link to the order page and the change's note
  if there is one. A mail failure never undoes the change.
- **Stock.** Each product's stock is the number of units left to sell. Placing an order
  takes stock for its products, all or nothing; if any product is short, the order is
  refused and the cart shows how many are left. Cancelling gives the stock back; completing
  keeps it taken. Custom cuts and logs are cut to order and have no stock. Orders placed
  before stock tracking hold no stock, so cancelling them returns none.
- **Restocking.** A new product's starting stock is set when it is added in the admin.
  After that, the product page shows stock read-only and has a *Change stock by* field:
  enter `20` after a delivery or `-2` for damaged boards. The change is applied to the stock
  as it is when you save, so orders placed while the page was open are kept.

## Accounts and sign-in

- **Sessions, not tokens.** Signing in sets Django's session cookie: httpOnly (JavaScript
  cannot read it), `SameSite=Lax`, and `Secure` when debug is off. Unsafe requests also
  send a CSRF token, which the frontend gets from `GET /api/auth/csrf/` and keeps in memory;
  the CSRF cookie is httpOnly too. The API accepts JSON bodies only.
- **The browser only talks to the frontend.** API calls go to `/api/...` on the
  frontend's own address, and Next.js forwards them to the backend (rewrites in
  `frontend/next.config.mjs`, target `BACKEND_ORIGIN`; `/media/...` too). So the cookies
  are set on the frontend's host and are first-party, even with the backend on another
  site (`*.onrender.com` behind `*.vercel.app`): Safari and private windows, which drop
  third-party cookies, stay signed in. The cookies have no `Domain` attribute and are
  `SameSite=Lax`, fixed in `settings.py`. No CORS is involved. Locally the same happens
  with `localhost:3000` forwarding to `localhost:8000`.
- **CSRF.** The browser's `Origin` is the frontend's, so `CSRF_TRUSTED_ORIGINS` must hold
  the frontend's origin. It defaults to the origin of `FRONTEND_URL`. A Vercel preview
  deployment has its own address: add it to `CSRF_TRUSTED_ORIGINS` to sign in there. The
  Django admin is used directly on the backend's address and needs no entry.
- **Client address.** Rate limits count per client address, read from `X-Forwarded-For`
  as `NUM_PROXIES` says. Locally it's `0` (Next's proxy adds no `X-Forwarded-For`). In
  production the chain is visitor → Vercel → Render: Vercel sets `X-Forwarded-For` to the
  visitor's address, and Render may append Vercel's. `NUM_PROXIES=2` finds the visitor in
  both cases. The backend's own `onrender.com` address is public, so a client calling it
  directly can put a made-up address in that header and get round the per-address limits;
  the per-email limits on sign-in and password reset still apply.
- **Email verification.** Sign-up emails a link to `/verify-email`. Until it is opened, the
  account can browse and get quotes but cannot place orders. Guest checkout (no account) is
  not affected. Accounts created before verification existed were marked verified.
  Verification can be set by hand in the admin (Account profiles).
- **Password reset.** `/forgot-password` emails a link to `/reset-password`, valid for 3
  hours and only once. Changing the password signs the account out everywhere.
- **Rate limits** (per client address, and per email address for sign-in and reset emails)
  are listed in `REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]` in `settings.py`. They count in
  the cache, so with more than one server process set `CACHE_BACKEND=db` and run
  `python manage.py createcachetable` once.

### Production

Vercel (frontend), Render (backend, from `render.yaml`), Neon (Postgres) and Resend
(email). [DEPLOY.md](DEPLOY.md) has every setting, the account steps, the first-run
commands and the checks after deploying.

Vercel gives a proxied request 120 seconds
([limits](https://vercel.com/docs/limits)), enough for a free Render service waking from
sleep (about a minute, [Render](https://render.com/docs/free)). API responses are sent
`Cache-Control: no-store`, so Vercel's CDN never caches one visitor's answer for another.

## Tests

```bash
cd backend && venv/bin/python manage.py test products
```

`products/test_quote_snapshots.py` pins the exact prices of a few known carts against the
JSON files in `products/snapshots/`. After a deliberate price change, regenerate them and
review the diff:

```bash
cd backend && UPDATE_SNAPSHOTS=1 venv/bin/python manage.py test products.test_quote_snapshots
```

```bash
cd frontend && npm test
```

Lint the frontend with `npm run lint` (warnings fail it too), and check a production build
with `npm run build`.

### Continuous integration

Every push runs `.github/workflows/ci.yml` on GitHub Actions. You can also start it by hand
from the Actions tab. Its checks are:

- **backend (sqlite)** and **backend (postgres)**: `manage.py check`, no missing migrations
  (`makemigrations --check --dry-run`), and all backend tests. They run once on SQLite and
  once on Postgres 18, the version of the production database on Neon. Python 3.13, with
  `DJANGO_DEBUG=True` as locally. Then `collectstatic` and `check --deploy` with production settings (debug off).
- **frontend**: `npm ci`, lint, tests and a production build, on the Node version in
  `frontend/.nvmrc`.
- **proxy**: starts the backend and a production build of the frontend, then signs in
  through the frontend's `/api` (`frontend/e2e/proxy.test.mjs`): the cookies come back
  first-party, and a CSRF-protected POST works only with the token and the frontend's
  `Origin`.

Two more workflows run on a schedule against the production database (DEPLOY.md): **Refresh
exchange rate** (daily) and **Back up database** (weekly, encrypted).

To run what CI runs before pushing:

```bash
cd backend && venv/bin/python manage.py check && venv/bin/python manage.py makemigrations --check --dry-run && venv/bin/python manage.py test products
```

```bash
cd frontend && npm run lint && npm test && npm run build
```

## Environment variables

Every environment-specific value comes from environment variables. Locally they live in
`backend/.env` and `frontend/.env.local`. Both are git-ignored; copy them from the
`.env.example` files, which document every variable. Real environment variables override
the files.

### Backend (`backend/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `DJANGO_DEBUG` | `False` | `True` for local development. Production settings apply when off. |
| `DJANGO_SECRET_KEY` | none | Required when debug is off; the app refuses to start without it. Empty in development uses a fixed insecure key. |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1` | Comma-separated host names the backend answers to. |
| `DATABASE_URL` | SQLite file | Any database URL, e.g. `postgres://user:pass@host:5432/timber?sslmode=require`. |
| `DATABASE_CONN_MAX_AGE` | `0` | Seconds to keep database connections open. |
| `CSRF_TRUSTED_ORIGINS` | the origin of `FRONTEND_URL` | Origins allowed to send POSTs with the cookie (with scheme). Add Vercel preview addresses here to sign in on them. |
| `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE` | on when debug is off | Send the cookies over HTTPS only. |
| `SESSION_COOKIE_AGE` | `1209600` (2 weeks) | How long a sign-in lasts, in seconds. |
| `PASSWORD_RESET_TIMEOUT` | `10800` (3 hours) | How long a password-reset link works, in seconds. |
| `EMAIL_VERIFICATION_TIMEOUT` | `259200` (3 days) | How long a sign-up confirmation link works, in seconds. |
| `NUM_PROXIES` | `0` | How far from the end of `X-Forwarded-For` the client address is, so rate limits see the visitor: `0` locally, `2` behind Vercel and Render (see Accounts). |
| `CACHE_BACKEND` | `locmem` | `db` shares rate-limit counts between server processes; needs `createcachetable`. |
| `RESEND_API_KEY` | empty | Send email through Resend's HTTP API (used on Render, which blocks SMTP). Wins over `EMAIL_HOST`. |
| `EMAIL_HOST` | empty | SMTP host. With neither this nor `RESEND_API_KEY`, emails are printed to the console. |
| `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS` | `587`, empty, empty, `True` | SMTP connection. |
| `DEFAULT_FROM_EMAIL` | `orders@localhost` | Sender of every email. With Resend: an address on a verified domain, or `onboarding@resend.dev` until then. |
| `ORDER_NOTIFY_EMAIL` | empty | Optional shop address. Gets its own copy of every order email. |
| `SITE_NAME` | `TimberCraft` | Name used in emails. |
| `FRONTEND_URL` | `http://localhost:3000` | The frontend's address: links in emails, and the default trusted CSRF origin. |
| `DJANGO_BEHIND_TLS_PROXY` | `False` | Set `True` when a TLS-terminating proxy (e.g. Render) is always in front, so HTTPS is detected. |
| `DJANGO_SECURE_SSL_REDIRECT` | on when debug is off | Redirect HTTP to HTTPS. |
| `DJANGO_SECURE_HSTS_SECONDS` | `3600` when debug is off | HSTS lifetime; raise once HTTPS is known to work. |

With debug off, Django also sends session and CSRF cookies over HTTPS only. Check a
production configuration with `python manage.py check --deploy`.

### Frontend (`frontend/.env.local`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `BACKEND_ORIGIN` | `http://localhost:8000` | Where the backend runs (`scheme://host[:port]`, no path). `/api` and `/media` on the frontend are forwarded there. Server-side only and read at build time, so a change needs a rebuild. Required on Vercel. |

## Project layout

```
render.yaml                    Render Blueprint for the backend (DEPLOY.md)
.github/workflows/             CI, daily exchange rate, weekly backup
backend/
  timber_backend/settings.py   all settings, driven by environment variables
  products/                    models, pricing, money, exchange rates, API views, emails, tests
  products/auth_views.py       sign-up, sign-in, verification, password reset
  products/throttles.py        rate limits for the account endpoints
  products/stock.py            taking and returning product stock
  products/middleware.py       /healthz, and no-store on API responses
  products/fixtures/           starter catalogue (loaddata catalogue)
frontend/
  src/app/                     pages (Next.js app router)
  src/components/              configurator, header, shared layout
  src/Context/                 cart, currency and auth state
  src/lib/                     API client, quotes, money formatting, board-foot geometry, tests
```
