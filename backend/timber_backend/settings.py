"""
Django settings for the Timber backend.

One file for every environment: everything that differs between a laptop and
production comes from environment variables (or backend/.env, read by
python-decouple). See backend/.env.example for the full list.

DJANGO_DEBUG=True gives a local development setup. With it off (the default)
the production checks and security settings below apply.
"""
from pathlib import Path

import dj_database_url
from corsheaders.defaults import default_headers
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
    'corsheaders',

    # Our apps
    'products',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',  # must come first
    'django.middleware.security.SecurityMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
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
# Where `manage.py collectstatic` gathers files for production serving.
STATIC_ROOT = BASE_DIR / 'staticfiles'

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# --- CORS and CSRF ----------------------------------------------------------

# Signing in sets an httpOnly session cookie on the API's host; the frontend
# sends it with `credentials: include`. The browser only does that when the
# frontend and API are the same *site* (same registrable domain, e.g.
# example.com and api.example.com; or localhost on any port), because the
# cookie is SameSite=Lax. So in development use localhost for both, never
# localhost for one and 127.0.0.1 for the other.

# Origins (scheme://host[:port]) of the frontend that may call the API.
CORS_ALLOWED_ORIGINS = config(
    "CORS_ALLOWED_ORIGINS",
    default="http://localhost:3000",
    cast=Csv(),
)
# Let the browser send and receive the session cookie on cross-origin calls.
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = (
    *default_headers,
    "x-country-code",
    "x-timezone",
    "x-locale",
)
# Let the browser read how long to wait after a rate limit (429).
CORS_EXPOSE_HEADERS = ["Retry-After"]
# Origins allowed to make unsafe (POST, ...) requests with the session cookie:
# the frontend, plus the API's own origin for the admin. With scheme.
# Defaults to the CORS origins, also when set but empty.
CSRF_TRUSTED_ORIGINS = config("CSRF_TRUSTED_ORIGINS", default="", cast=Csv()) or list(CORS_ALLOWED_ORIGINS)

# --- Session and CSRF cookies -----------------------------------------------

# Empty means the cookie belongs to the API host alone (api.example.com), which
# is all the frontend needs. Set ".example.com" only to share it with sibling
# subdomains.
SESSION_COOKIE_DOMAIN = config("SESSION_COOKIE_DOMAIN", default="") or None
CSRF_COOKIE_DOMAIN = config("CSRF_COOKIE_DOMAIN", default="") or None
# Lax: sent on requests from the same site (the frontend's subdomain), not
# from other sites. "None" would be needed only if the frontend lived on a
# different registrable domain, and then requires Secure.
SESSION_COOKIE_SAMESITE = config("SESSION_COOKIE_SAMESITE", default="Lax")
CSRF_COOKIE_SAMESITE = config("CSRF_COOKIE_SAMESITE", default="Lax")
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
    # How many proxies sit in front and append to X-Forwarded-For (1 on Render).
    # Rate limits key on the client address; with 0 the socket address is used.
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

# Without EMAIL_HOST, messages are printed to the server console.
EMAIL_HOST = config("EMAIL_HOST", default="")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=True, cast=bool)
EMAIL_TIMEOUT = 10
EMAIL_BACKEND = (
    "django.core.mail.backends.smtp.EmailBackend"
    if EMAIL_HOST
    else "django.core.mail.backends.console.EmailBackend"
)
DEFAULT_FROM_EMAIL = config("DEFAULT_FROM_EMAIL", default="orders@localhost")
# Optional: the shop's own address, blind-copied on every order email.
ORDER_NOTIFY_EMAIL = config("ORDER_NOTIFY_EMAIL", default="")
SITE_NAME = config("SITE_NAME", default="TimberCraft")
# Used for links in emails.
FRONTEND_URL = config("FRONTEND_URL", default="http://localhost:3000").rstrip("/")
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
SECURE_CONTENT_TYPE_NOSNIFF = True
