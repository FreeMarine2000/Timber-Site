// Sign-in through the frontend's /api proxy, against a running frontend
// (`next start`) and backend. Run by CI (job "proxy"); locally:
//   E2E_FRONTEND_URL=http://localhost:3000 E2E_EMAIL=... E2E_PASSWORD=... npm run test:e2e
// The account must exist on the backend.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const FRONTEND = (process.env.E2E_FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
const { E2E_EMAIL: EMAIL, E2E_PASSWORD: PASSWORD } = process.env;

/** A tiny cookie jar, like a browser's for the frontend's host. */
const jar = new Map();

function parseSetCookie(header) {
  const [pair, ...attrs] = header.split(';').map((part) => part.trim());
  const [name, ...rest] = pair.split('=');
  const flags = Object.fromEntries(attrs.map((attr) => {
    const [key, ...value] = attr.split('=');
    return [key.toLowerCase(), value.join('=') || true];
  }));
  return { name, value: rest.join('='), flags };
}

/** Call the API the way the browser does: on the frontend's origin, with its Origin header. */
async function call(path, { method = 'GET', body, csrf, origin = FRONTEND } = {}) {
  const headers = { Accept: 'application/json', Origin: origin };
  if (jar.size) headers.Cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrf) headers['X-CSRFToken'] = csrf;
  const response = await fetch(`${FRONTEND}${path}`, {
    method, headers, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie().map(parseSetCookie);
  for (const cookie of cookies) jar.set(cookie.name, cookie.value);
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: response.status, headers: response.headers, cookies, json, text };
}

function assertFirstPartyCookie(cookie) {
  assert.ok(cookie, 'cookie was set');
  // No Domain attribute: the browser keeps it for the host it called, the frontend's.
  assert.equal(cookie.flags.domain, undefined, `${cookie.name} has no Domain`);
  assert.equal(cookie.flags.httponly, true, `${cookie.name} is HttpOnly`);
  assert.equal(String(cookie.flags.samesite).toLowerCase(), 'lax', `${cookie.name} is SameSite=Lax`);
}

test('sign-in and CSRF-protected requests work through the frontend proxy', async () => {
  assert.ok(EMAIL && PASSWORD, 'set E2E_EMAIL and E2E_PASSWORD');

  const csrf = await call('/api/auth/csrf/');
  assert.equal(csrf.status, 200, csrf.text);
  assert.equal(csrf.headers.get('cache-control'), 'no-store');
  assertFirstPartyCookie(csrf.cookies.find((c) => c.name === 'csrftoken'));

  // Trailing slash kept all the way to Django (a POST must not be redirected).
  const login = await call('/api/auth/login/', {
    method: 'POST', body: { email: EMAIL, password: PASSWORD }, csrf: csrf.json.csrfToken,
  });
  assert.equal(login.status, 200, login.text);
  assertFirstPartyCookie(login.cookies.find((c) => c.name === 'sessionid'));
  const token = login.json.csrfToken; // signing in rotates it

  const me = await call('/api/auth/me/');
  assert.equal(me.json.user?.email, EMAIL.toLowerCase());

  const noToken = await call('/api/auth/logout/', { method: 'POST', body: {} });
  assert.equal(noToken.status, 403);
  assert.match(noToken.json.detail, /CSRF/);

  const otherSite = await call('/api/auth/logout/', {
    method: 'POST', body: {}, csrf: token, origin: 'https://evil.example',
  });
  assert.equal(otherSite.status, 403);

  const logout = await call('/api/auth/logout/', { method: 'POST', body: {}, csrf: token });
  assert.equal(logout.status, 200, logout.text);
  assert.equal((await call('/api/auth/me/')).json.user, null);
});
