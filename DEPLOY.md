# Deploying TimberCraft

| Part | Runs on | Address |
| --- | --- | --- |
| Frontend (Next.js) | Vercel | `https://<your-site>.vercel.app` |
| Backend (Django) | Render, free web service | `https://<your-api>.onrender.com` |
| Database (Postgres) | Neon, free plan | no public page |
| Email | Resend, HTTP API | no public page |
| Exchange rate, backups | GitHub Actions, on a schedule | no public page |

The browser only ever talks to the Vercel address. Vercel forwards `/api` and `/media`
to Render, so sign-in cookies are first-party (README, "Accounts and sign-in").

**Before you start: Vercel's Hobby plan.** Vercel's terms
(<https://vercel.com/legal/terms>, section 4) limit Hobby to personal or non-commercial
use. A shop that sells is commercial, so plan to move to Pro once the site takes real
orders.

## 1. Accounts, in order

Write each value down as you go. Each one is pasted somewhere in a later step.

### 1.1 Neon: the database

1. Sign up at <https://neon.com> and create a project.
   - **Name:** `timber`.
   - **Postgres version:** 17. CI tests on 17.
   - **Region:** AWS Asia Pacific (Singapore). This is where `render.yaml` puts the backend.
     If you pick another region, change `region:` in `render.yaml` to the closest Render
     region first.
2. On the project dashboard, click **Connect**.
3. **Turn "Connection pooling" off.** The string you need is the direct one: its host has
   no `-pooler`. Django, migrations and `pg_dump` all use it.
4. Copy the connection string. It looks like
   `postgresql://neondb_owner:…@ep-….ap-southeast-1.aws.neon.tech/neondb?sslmode=require…`.
   Keep the `sslmode=require` part.
   - **Value: `NEON_URL`**

### 1.2 Resend: email

1. Sign up at <https://resend.com> with the email address that should receive the shop's
   test emails.
2. Go to **API Keys**, then **Create API Key**.
   - **Name:** `timber-render`.
   - **Permission:** **Sending access**. Full access isn't needed.
3. Copy the key (`re_…`). Resend shows it only once.
   - **Value: `RESEND_KEY`**

Without a verified domain, the sender is `TimberCraft <onboarding@resend.dev>`, and Resend
delivers only to your own Resend account's address. See "Email without a domain" below.

### 1.3 Render: the backend

1. Sign up at <https://render.com> with GitHub. Allow access to `FreeMarine2000/Timber-Site`.
2. Click **New**, then **Blueprint**, then pick `Timber-Site`. Render reads `render.yaml`
   and shows one web service, `timber-api`, on the free plan.
3. Fill in the values it asks for:

   | Key | Value |
   | --- | --- |
   | `DATABASE_URL` | `NEON_URL` |
   | `FRONTEND_URL` | `https://<your-site>.vercel.app`: the address you'll give Vercel in 1.4 (the project name becomes the address). Fix it in step 1.4.6 if Vercel gives a different one. |
   | `DJANGO_ALLOWED_HOSTS` | `<your-site>.vercel.app` (no `https://`). The `onrender.com` host is added automatically. |
   | `RESEND_API_KEY` | `RESEND_KEY` |
   | `DEFAULT_FROM_EMAIL` | `TimberCraft <onboarding@resend.dev>` |
   | `ORDER_NOTIFY_EMAIL` | Your Resend account's email. It gets its own copy of every order email: this is how you hear about orders. |

4. Click **Apply**. The first build installs the backend, runs the database migrations on
   Neon and starts it. This takes a few minutes.
5. Copy the service's address from the top of its page, e.g.
   `https://timber-api.onrender.com`. It may have a suffix if the name is taken.
   - **Value: `RENDER_URL`**
6. Open `RENDER_URL/healthz`. It should say `ok`.

Later pushes to `main` deploy by themselves once CI passes (`autoDeployTrigger: checksPass`).

### 1.4 Vercel: the frontend

1. Sign up at <https://vercel.com> with GitHub.
2. Click **Add New…**, then **Project**, then **Import** next to `Timber-Site`.
3. **Project Name:** the `<your-site>` you used for `FRONTEND_URL`.
4. **Root Directory:** click **Edit**, choose `frontend` and confirm. The framework shows as
   Next.js. Leave the build settings as they are.
5. **Environment Variables:** add `BACKEND_ORIGIN` with the value `RENDER_URL` (no path,
   no trailing slash). Then click **Deploy**.
   - The build fails on purpose if `BACKEND_ORIGIN` is missing.
   - After changing it later, redeploy: Deployments, the latest one's menu, Redeploy.
6. Copy the production address (`https://<your-site>.vercel.app`).
   - **If it differs** from what you gave Render: in Render, open timber-api, then
     **Environment**, and set `FRONTEND_URL` and `DJANGO_ALLOWED_HOSTS` to the real one.
     Save, then **Save, rebuild and deploy**.

### 1.5 GitHub: secrets for the scheduled jobs

1. Make a backup passphrase and keep it in your password manager. **Without it, backups
   cannot be opened.**

   ```bash
   openssl rand -base64 32
   ```

2. Open the repository on GitHub, then **Settings**, then **Secrets and variables**, then
   **Actions**, then **New repository secret**. Add two secrets:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | `NEON_URL` |
   | `BACKUP_PASSPHRASE` | the passphrase from step 1 |

3. On the **Actions** tab, run each scheduled workflow once by hand: **Refresh exchange
   rate**, then **Run workflow**; and **Back up database**, then **Run workflow**. Both
   should finish green.

## 2. First run: data and an admin account

Render's free plan has no shell, so run these on your laptop against Neon. Copy
`NEON_URL` to the clipboard first, so it doesn't end up in your shell history:

```bash
cd backend
(
  export DATABASE_URL="$(pbpaste)" DJANGO_DEBUG=False DJANGO_SECRET_KEY="$(openssl rand -hex 40)"
  venv/bin/python manage.py migrate                 # already done by Render's build; harmless
  venv/bin/python manage.py loaddata catalogue      # 3 categories, 3 products: once only
  venv/bin/python manage.py refresh_exchange_rate   # today's USD -> INR rate
  venv/bin/python manage.py createsuperuser         # your admin login
)
```

- **What these do:** they write only to Neon. The parentheses keep those variables out of
  your terminal afterwards.
- **Why a throwaway secret key works:** these commands sign nothing with it.
- **Don't run `loaddata catalogue` again:** it would reset those products, stock included.
- **After that:** edit products, prices and stock in the admin at `RENDER_URL/admin/`.

## 3. Checks after deploying

1. **Backend:** `RENDER_URL/healthz` says `ok`. `RENDER_URL/admin/` shows a styled login
   page and accepts your superuser.
2. **Shop:** the Vercel address lists the 3 products. Prices show in rupees once the rate
   has been refreshed.
3. **Sign-in in Safari:**
   - Sign up with your Resend account's email. The confirmation email arrives; open its
     link.
   - Reload: you're still signed in.
   - Sign out and in again, and the same in a private Chrome window. Before the proxy,
     these were the browsers that lost the cookie.
4. **Order email:**
   - Place an order as that verified account. The "order received" email arrives, and so
     does the copy to `ORDER_NOTIFY_EMAIL`.
   - In the admin, use **Mark confirmed**. A status email arrives.
   - Then use **Cancel order** to give the stock back.
   - Place a guest order (signed out) with any other email address. Its customer email is
     refused while you have no domain, but the shop's copy must still reach
     `ORDER_NOTIFY_EMAIL`. Cancel it in the admin afterwards.
5. **Rate limit from two networks:** this checks that limits apply per visitor
   (`NUM_PROXIES=2`).
   - On your Wi-Fi, sign in 11 times in a minute with a wrong password and a different
     made-up email each time. The 11th says "Too many attempts".
   - Straight away, on your phone with Wi-Fi off, try one wrong sign-in. It must say the
     email or password is wrong, not "Too many attempts".
   - If the phone is blocked too, every visitor looks like one client: tell me what you
     saw.
6. **Backup:** download the artifact from the **Back up database** run and open it as in
   "Restoring a backup". You should get a `.dump` file.

## 4. Environment variables

### Render (backend), set by `render.yaml`

| Key | Value | Why |
| --- | --- | --- |
| `PYTHON_VERSION` | `3.13.5` | Render would default to 3.14. |
| `DJANGO_SECRET_KEY` | generated by Render | Signs sessions and links. Never share it. |
| `DJANGO_DEBUG` | `False` | Production settings. |
| `DJANGO_BEHIND_TLS_PROXY` | `True` | Render ends HTTPS; trust its `X-Forwarded-Proto`. |
| `NUM_PROXIES` | `2` | Visitor → Vercel → Render (README, "Accounts and sign-in"). |
| `CACHE_BACKEND` | `db` | Rate-limit counts shared by both gunicorn workers. The build creates the table. |
| `DATABASE_CONN_MAX_AGE` | `0` | A new Neon connection per request, so no idle connection keeps Neon's compute awake (free plan: 100 compute hours a month). |
| `SITE_NAME` | `TimberCraft` | Name in emails. |

### Render (backend), asked for when the Blueprint is created

| Key | Value |
| --- | --- |
| `DATABASE_URL` | Neon direct connection string, with `sslmode=require`. |
| `FRONTEND_URL` | `https://<your-site>.vercel.app`: links in emails, and the trusted CSRF origin. |
| `DJANGO_ALLOWED_HOSTS` | `<your-site>.vercel.app` |
| `RESEND_API_KEY` | Resend key with Sending access. |
| `DEFAULT_FROM_EMAIL` | `TimberCraft <onboarding@resend.dev>`, later an address on your domain. |
| `ORDER_NOTIFY_EMAIL` | Your address, for your own copy of every order email. |

Render also sets `RENDER_EXTERNAL_HOSTNAME`, which the backend adds to its allowed hosts.

To sign in on a Vercel preview deployment, add its address to a `CSRF_TRUSTED_ORIGINS`
variable, together with the production one, comma-separated, with `https://`.

### Vercel (frontend)

| Setting | Value |
| --- | --- |
| Root Directory | `frontend` |
| `BACKEND_ORIGIN` | `RENDER_URL`, e.g. `https://timber-api.onrender.com`. Read when building: redeploy after a change. |

Node.js 24 comes from `engines` in `frontend/package.json`.

### GitHub (repository secrets)

| Name | Used by | Value |
| --- | --- | --- |
| `DATABASE_URL` | Refresh exchange rate (daily), Back up database (weekly) | Neon direct connection string |
| `BACKUP_PASSPHRASE` | Back up database | The passphrase from 1.5 |

## 5. Limits of the free plans

| Service | Limit | What it means |
| --- | --- | --- |
| Render | Sleeps after 15 minutes without visitors; waking takes about a minute. | The first visitor after a quiet spell waits. Vercel waits up to 120 s for it. |
| Render | Disk is wiped on every deploy, restart and sleep. | **Don't upload product images in the admin:** they will disappear. The shop uses its built-in wood photos. |
| Render | 750 instance hours a month | One service fits. |
| Neon | 1 GB storage; 100 compute hours a month; sleeps after 5 minutes idle. | Plenty for this shop. `/healthz` never wakes the database. |
| Resend | 100 emails a day, 3,000 a month | Every sign-up, order and status change sends one. |
| GitHub | Scheduled workflows stop after 60 days without repository activity. | Re-enable them on the Actions tab if that happens. |
| Vercel Hobby | Personal or non-commercial use only. | See the top of this file. |

### Email without a domain

With Resend's test sender, email reaches only your own Resend address. So until you
verify a domain:

- **Customers get no emails.** They don't receive confirmation, password-reset or order
  emails. Each failure is logged on Render; sign-up and orders still succeed, and your
  shop copy (`ORDER_NOTIFY_EMAIL`) still arrives, so you can contact them yourself.
- **Customers with an account can't place orders.** Their account can't be verified, and
  verification is required to order. Guest checkout works for everyone.

**On the day you have a domain:**

1. In Resend, go to **Domains**, then **Add Domain**. Add the DNS records it lists at your
   domain registrar, and wait for **Verified**.
2. In Render, open timber-api, then **Environment**. Set `DEFAULT_FROM_EMAIL` to e.g.
   `TimberCraft <orders@yourdomain.com>`. Save, then redeploy.

No code changes.

## 6. Restoring a backup

Download the artifact from a **Back up database** run on the Actions tab. It's a zip
containing `timber-YYYY-MM-DD.dump.enc`. Then:

```bash
export BACKUP_PASSPHRASE='<the passphrase>'
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 \
  -pass env:BACKUP_PASSPHRASE -in timber-YYYY-MM-DD.dump.enc -out timber.dump
```

Restore into a database with Docker's Postgres 18 client, which is new enough for any
Neon version up to 18. **This replaces what is in the target database.** Prefer restoring
into a new Neon branch and checking it first.

```bash
docker run --rm -v "$PWD":/backup postgres:18 \
  pg_restore --clean --if-exists --no-owner --no-privileges \
  -d '<target database URL>' /backup/timber.dump
```

Neon also keeps 6 hours of history on the free plan, for undoing a recent mistake from its
dashboard.
