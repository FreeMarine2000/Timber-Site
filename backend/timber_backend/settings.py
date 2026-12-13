"""
Django settings for the Timber backend.

One file for every environment: everything that differs between a laptop and
production comes from environment variables (or backend/.env, read by
python-decouple). See backend/.env.example for the full list.

DJANGO_DEBUG=True gives a local development setup. With it off (the default)
the production checks and security settings below apply.
"""
from pathlib import Path
from urllib.parse import urlsplit

import dj_database_url
from decouple import Csv, config
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

# --- Core -------------------------------------------------------------------

# Off unless explicitly turned on, so a missing variable never exposes debug pages.
DEBUG = config("DJANGO_DEBUG", default=False, cast=bool)

SECRET_KEY = config("DJANGO_SECRET_KEY", default="")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is off.")
    # Local development only: a fixed, clearly insecure key so a fresh checkout boots.
    SECRET_KEY = "django-insecure-local-development-key-do-not-use-in-production"

# Comma-separated host names, e.g. "api.example.com,example.com".
ALLOWED_HOSTS = config("DJANGO_ALLOWED_HOSTS", default="localhost,127.0.0.1", cast=Csv())
# Render sets this to the service's own onrender.com host name.
if RENDER_HOST := config("RENDER_EXTERNAL_HOSTNAME", default=""):
    ALLOWED_HOSTS.append(RENDER_HOST)

# --- Applications -----------------------------------------------------------

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',

    # Third party apps
    'rest_framework',

    # Our apps
    'products',
]

MIDDLEWARE = [
    # First: answers /healthz before the host check and HTTPS redirect.
    'products.middleware.HealthCheckMiddleware',
    'django.middleware.security.SecurityMiddleware',
    # Serves collected static files (the admin's CSS and JS) from gunicorn.
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    # API responses carry personal data: never let a CDN or browser cache them.
    'products.middleware.NoStoreApiMiddleware',
]

ROOT_URLCONF = 'timber_backend.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'timber_backend.wsgi.application'

# --- Database ---------------------------------------------------------------

# Any URL dj-database-url understands, e.g. postgres://user:pass@host:5432/db.
# Defaults to the local SQLite file. Postgres uses psycopg (in requirements.txt).
# Read through decouple so a value in backend/.env works as well as a real env var.
# An empty value (as in .env.example) also means the local SQLite file.
DATABASES = {
    'default': dj_database_url.parse(
        config("DATABASE_URL", default="") or f"sqlite:///{BASE_DIR / 'db.sqlite3'}",
        conn_max_age=config("DATABASE_CONN_MAX_AGE", default=0, cast=int),
        conn_health_checks=True,
    )
}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

# --- Cache (rate-limit counters) --------------------------------------------

# Rate limits count requests in the cache. The default, "locmem", keeps a
# separate count in each server process. "db" shares counts between processes
# and needs `python manage.py createcachetable` once.
CACHE_BACKEND = config("CACHE_BACKEND", default="locmem")
if CACHE_BACKEND == "db":
    CACHES = {"default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "django_cache",
    }}
elif CACHE_BACKEND == "locmem":
    CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
else:
    raise ImproperlyConfigured('CACHE_BACKEND must be "locmem" or "db".')

# --- Internationalisation ---------------------------------------------------

LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
USE_I18N = True
USE_TZ = True

# --- Static and media files -------------------------------------------------

STATIC_URL = 'static/'
# Where `manage.py collectstatic` gathers files; WhiteNoise serves them.
STATIC_ROOT = BASE_DIR / 'staticfiles'
STORAGES = {
    # Uploaded files (product images) on local disk. On Render's free plan the
    # disk is wiped on every deploy and restart: see DEPLOY.md.
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    # In production, hashed and compressed copies that browsers may cache
    # forever (needs collectstatic). In development, files as they are.
    "staticfiles": {"BACKEND": (
        "django.contrib.staticfiles.storage.StaticFilesStorage" if DEBUG
        else "whitenoise.storage.CompressedManifestStaticFilesStorage"
    )},
}

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# --- Frontend, CSRF and cookies ---------------------------------------------

# The browser never calls this backend directly. It calls /api on the
# frontend's own origin, and Next.js forwards the request here (see
# frontend/src/lib/apiUrl.mjs). So the sign-in cookie is set on, and only ever
# sent to, the frontend's host: a first-party cookie, even though this backend
# runs on another site (*.onrender.com behind *.vercel.app). No CORS is needed.
# The Django admin is used on this backend's own address, also same-origin.

# The frontend's address, for links in emails and as the trusted origin below.
FRONTEND_URL = config("FRONTEND_URL", default="http://localhost:3000").rstrip("/")
_frontend = urlsplit(FRONTEND_URL)
FRONTEND_ORIGIN = f"{_frontend.scheme}://{_frontend.netloc}"

# Origins allowed to send POSTs with the cookie (scheme://host[:port]). The
# browser's Origin header is the frontend's, while the request reaches Django
# with the backend's Host, so Django can't match them itself. Defaults to the
# frontend's origin, also when set but empty. The admin is same-origin and
# needs no entry.
CSRF_TRUSTED_ORIGINS = config("CSRF_TRUSTED_ORIGINS", default="", cast=Csv()) or [FRONTEND_ORIGIN]

# Host-only cookies (no Domain attribute): they belong to the host the browser
# talked to, the frontend's, and to nothing else. SameSite=Lax: the frontend's
# pages are the same site as its /api, so they're always sent; a POST from
# another site never carries them.
SESSION_COOKIE_DOMAIN = None
CSRF_COOKIE_DOMAIN = None
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_HTTPONLY = True
# JavaScript never reads the CSRF cookie: the frontend gets the token from
# GET /api/auth/csrf/ and keeps it in memory.
CSRF_COOKIE_HTTPONLY = True
# Answer CSRF failures with JSON, not Django's HTML page.
CSRF_FAILURE_VIEW = "products.auth_views.csrf_failure"
SESSION_COOKIE_AGE = config("SESSION_COOKIE_AGE", default=60 * 60 * 24 * 14, cast=int)

# --- REST framework ---------------------------------------------------------

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        # The session cookie set at login. DRF checks CSRF on every unsafe
        # request it authenticates this way.
        'rest_framework.authentication.SessionAuthentication',
    ],
    # JSON only: an HTML form on another site cannot post to the API.
    'DEFAULT_PARSER_CLASSES': ['rest_framework.parsers.JSONParser'],
    # Rate limits key on the client address. With 0, the socket address is used
    # (right locally: Next's dev proxy adds no X-Forwarded-For). Otherwise the
    # address this many entries from the end of X-Forwarded-For, or its first
    # entry if it has fewer. Production (visitor -> Vercel -> Render -> Django):
    # Vercel sets X-Forwarded-For to the visitor's address, Render may append
    # Vercel's; 2 finds the visitor either way. See the README.
    'NUM_PROXIES': config("NUM_PROXIES", default=0, cast=int),
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticatedOrReadOnly',
    ],
    # Per-client limits for the endpoints anyone can post to.
    'DEFAULT_THROTTLE_RATES': {
        'orders': '20/hour',
        'quotes': '120/min',
        # Accounts (see products/throttles.py). Per client address:
        'auth': '10/min',               # sign-up, email verification
        'login': '10/min',
        'password_reset': '5/hour',     # asking for a reset email
        'password_reset_confirm': '10/hour',
        'verify_resend': '3/hour',      # per signed-in account
        # Per email address, whatever the client:
        'login_email': '20/hour',
        'password_reset_email': '3/hour',
    },
}

# --- Email ------------------------------------------------------------------

# How emails leave, first match wins:
# - RESEND_API_KEY set: Resend's HTTP API (via django-anymail). Use this on
#   Render, whose free plan blocks outgoing SMTP.
# - EMAIL_HOST set: SMTP.
# - neither: printed to the server console (development).
RESEND_API_KEY = config("RESEND_API_KEY", default="")
EMAIL_HOST = config("EMAIL_HOST", default="")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
EMAIL_TIMEOUT = 10
if RESEND_API_KEY:
    EMAIL_BACKEND = "anymail.backends.resend.EmailBackend"
    ANYMAIL = {
        "RESEND_API_KEY": RESEND_API_KEY,
        # Emails are sent while the customer waits; don't hang on Resend.
        "REQUESTS_TIMEOUT": EMAIL_TIMEOUT,
    }
elif EMAIL_HOST:
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
else:
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
# The sender of every email. With Resend it must be on a domain verified in
# Resend, or Resend's test sender (onboarding@resend.dev) until you have one.
# Adding a domain later means changing only this value.
DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default="orders@localhost")
# Sender of error emails Django itself sends (none are configured today).
SERVER_EMAIL = DEFAULT_FROM_EMAIL
# Optional: the shop's own address. Gets its own copy of every order email
# (a separate message, so a refused customer address never blocks it).
ORDER_NOTIFY_EMAIL = config("ORDER_NOTIFY_EMAIL", default="")
SITE_NAME = config("SITE_NAME", default="TimberCraft")
# Links in emails use FRONTEND_URL (above).
# How long a password-reset link stays valid, in seconds (default 3 hours).
PASSWORD_RESET_TIMEOUT = config("PASSWORD_RESET_TIMEOUT", default=60 * 60 * 3, cast=int)
# How long the email-verification link sent at sign-up stays valid (default 3 days).
EMAIL_VERIFICATION_TIMEOUT = config("EMAIL_VERIFICATION_TIMEOUT", default=60 * 60 * 24 * 3, cast=int)

# --- Production security ----------------------------------------------------

# Behind a proxy that terminates TLS (Render, Heroku, a load balancer), trust its
# X-Forwarded-Proto header so Django knows the request was HTTPS. Only turn this
# on when such a proxy is always in front; otherwise clients could spoof it.
if config("DJANGO_BEHIND_TLS_PROXY", default=False, cast=bool):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

SECURE_SSL_REDIRECT = config("DJANGO_SECURE_SSL_REDIRECT", default=not DEBUG, cast=bool)
SESSION_COOKIE_SECURE = config("SESSION_COOKIE_SECURE", default=not DEBUG, cast=bool)
CSRF_COOKIE_SECURE = config("CSRF_COOKIE_SECURE", default=not DEBUG, cast=bool)
# Browsers remember HSTS for this many seconds; start small and raise it once
# HTTPS is known to work everywhere (e.g. 31536000 for a year).
SECURE_HSTS_SECONDS = config("DJANGO_SECURE_HSTS_SECONDS", default=0 if DEBUG else 3600, cast=int)
# Covers only hosts under this one (e.g. *.your-api.onrender.com): none exist.
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
SILENCED_SYSTEM_CHECKS = [
    # HSTS preload: a host under the shared onrender.com domain can't be
    # submitted to browsers' preload list, so the setting would mean nothing.
    "security.W021",
]
SECURE_CONTENT_TYPE_NOSNIFF = True

# --- Logging ----------------------------------------------------------------

# Everything to the console, which Render shows as the service's logs. Without
# this, Django sends 500 errors only by email to ADMINS (none are set).
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(levelname)s %(name)s: %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": "INFO"},
    "loggers": {
        # Request errors (500s, refused hosts) at WARNING and up; the access log
        # comes from gunicorn.
        "django": {"handlers": ["console"], "level": "WARNING", "propagate": False},
    },
}
