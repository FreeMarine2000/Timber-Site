# Timber

Timber (branded **TimberCraft**) is an online timber shop. Customers design custom-cut
pieces in a 3D log configurator, size parts with a board-foot calculator, and send an
order that the shop confirms by email. No payment is taken online yet: the shop contacts
the customer to arrange payment and delivery.

- **Backend:** Django 6 + Django REST Framework (`backend/`). Prices every order on the
  server from the wood-species catalogue, converts USD to INR with a cached live rate,
  emails order confirmations, and handles customer accounts.
- **Frontend:** Next.js 16 + React 19 + Tailwind + three.js (`frontend/`). Pages: home and
  configurator (`/`), calculator (`/calculator`), cart and checkout (`/cart`), order
  confirmation, sign-up, login and account (order history).

## Requirements

- Python 3.13 (3.12+ should work)
- Node.js 20 or newer (developed on Node 24)

## Run it locally

Run the backend and the frontend in two terminals.

### Backend (http://127.0.0.1:8000)

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py createsuperuser   # optional: for the admin at /admin/
python manage.py runserver
```

The example `.env` is enough to boot: debug mode, SQLite (`backend/db.sqlite3`) and emails
printed to the console. Migrations seed ten wood species with placeholder prices; set real
prices in the Django admin.

### Frontend (http://localhost:3000)

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

## Tests

```bash
cd backend && venv/bin/python manage.py test products
```

```bash
cd frontend && npm test
```

Lint the frontend with `npm run lint`, and check a production build with `npm run build`.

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
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Frontend origins allowed to call the API. |
| `CSRF_TRUSTED_ORIGINS` | empty | Origins trusted for CSRF-protected requests, with scheme. |
| `USD_TO_INR_RATE` | `83.00` | Fallback rate until a live USD/INR rate has been fetched. |
| `EMAIL_HOST` | empty | SMTP host. Empty prints emails to the console. |
| `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS` | `587`, empty, empty, `True` | SMTP connection. |
| `DEFAULT_FROM_EMAIL` | `orders@localhost` | Sender of order emails. |
| `ORDER_NOTIFY_EMAIL` | empty | Optional shop address, blind-copied on every order email. |
| `SITE_NAME` | `TimberCraft` | Name used in emails. |
| `FRONTEND_URL` | `http://localhost:3000` | Used for links in emails. |
| `DJANGO_BEHIND_TLS_PROXY` | `False` | Set `True` when a TLS-terminating proxy (e.g. Render) is always in front, so HTTPS is detected. |
| `DJANGO_SECURE_SSL_REDIRECT` | on when debug is off | Redirect HTTP to HTTPS. |
| `DJANGO_SECURE_HSTS_SECONDS` | `3600` when debug is off | HSTS lifetime; raise once HTTPS is known to work. |

With debug off, Django also sends session and CSRF cookies over HTTPS only. Check a
production configuration with `python manage.py check --deploy`.

### Frontend (`frontend/.env.local`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://127.0.0.1:8000/api` | Backend API base URL, read only in `src/lib/apiUrl.mjs`. Built into the bundle, so a change needs a rebuild. Product images are allowed from the same host. |

## Project layout

```
backend/
  timber_backend/settings.py   all settings, driven by environment variables
  products/                    models, pricing, API views, emails, tests
frontend/
  src/app/                     pages (Next.js app router)
  src/components/              configurator, header, shared layout
  src/Context/                 cart, currency and auth state
  src/lib/                     API client, pricing mirror, helpers and their tests
```
