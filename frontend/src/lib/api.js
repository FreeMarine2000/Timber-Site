import axios from 'axios';
import { API_URL } from '@/lib/apiUrl.mjs';

const TOKEN_KEY = 'timberToken';

export const api = axios.create({
  baseURL: API_URL,
  // Send and receive the httpOnly session cookie. JavaScript never sees a
  // login token; see backend/products/auth_views.py.
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// --- CSRF ---
// Unsafe requests (POST, ...) carry a CSRF token in a header. It is not a
// credential (useless without the cookie) and lives only in memory.
let csrfToken = '';
let csrfRequest = null;
const UNSAFE = new Set(['post', 'put', 'patch', 'delete']);

export const rememberCsrfToken = (token) => {
  if (token) csrfToken = token;
};

const fetchCsrfToken = () => {
  csrfRequest ??= api.get('/auth/csrf/')
    .then((response) => rememberCsrfToken(response.data.csrfToken))
    .finally(() => { csrfRequest = null; });
  return csrfRequest;
};

api.interceptors.request.use(async (config) => {
  if (UNSAFE.has((config.method || 'get').toLowerCase())) {
    if (!csrfToken) await fetchCsrfToken();
    config.headers['X-CSRFToken'] = csrfToken;
  }
  return config;
});

// Every auth response carries the current token (signing in rotates it).
// A CSRF failure (stale token after signing in elsewhere) refreshes it once.
api.interceptors.response.use((response) => {
  rememberCsrfToken(response.data?.csrfToken);
  return response;
}, async (error) => {
  const { config, response } = error;
  const csrfFailed = response?.status === 403 && /csrf/i.test(response.data?.detail || '');
  if (csrfFailed && config && !config.csrfRetried) {
    csrfToken = '';
    await fetchCsrfToken();
    return api.request({ ...config, csrfRetried: true });
  }
  return Promise.reject(error);
});

// Browsers from before sessions still hold a login token in storage: drop it.
if (typeof window !== 'undefined') {
  try {
    localStorage.removeItem('timberToken');
  } catch {
    // Storage unavailable: nothing to drop.
  }
}

/** Turn an API error into one sentence a customer can read. */
export const apiErrorMessage = (error, fallback = 'Something went wrong. Please try again.') => {
  if (error?.response?.status === 429) return 'Too many attempts. Please wait a little and try again.';
  const data = error?.response?.data;
  if (!data) return error?.response ? fallback : 'Could not reach the server. Check your connection and try again.';
  if (typeof data === 'string') return fallback;
  if (typeof data.detail === 'string') return data.detail;
  const first = Object.values(data)[0];
  const message = Array.isArray(first) ? first[0] : first;
  return typeof message === 'string' ? message : fallback;
};

// --- Catalogue ---
export const getProducts = async (filters = {}) => {
  const params = new URLSearchParams(filters);
  const response = await api.get(`/products/?${params}`);
  return response.data;
};

export const getProduct = async (id) => {
  const response = await api.get(`/products/${id}/`);
  return response.data;
};

export const getCategories = async () => {
  const response = await api.get('/categories/');
  return response.data;
};

// Catalogue prices come back as Money in `currency` (converted by the server).
export const getSpecies = async (currency = 'USD') => {
  const response = await api.get('/species/', { params: { currency } });
  return response.data;
};

// --- Orders (the server sets every price) ---
export const quoteOrder = async (items, currency) => {
  const response = await api.post('/orders/quote/', { items, currency });
  return response.data;
};

export const createOrder = async (order) => {
  const response = await api.post('/orders/', order);
  return response.data;
};

export const getOrder = async (reference) => {
  const response = await api.get(`/orders/${encodeURIComponent(reference)}/`);
  return response.data;
};

export const getMyOrders = async () => {
  const response = await api.get('/orders/mine/');
  return response.data;
};

// --- Accounts ---
// Each returns { user } (null when signed out); the session itself is a cookie.
export const registerAccount = async ({ name, email, password }) => {
  const response = await api.post('/auth/register/', { name, email, password });
  return response.data;
};

export const loginAccount = async ({ email, password }) => {
  const response = await api.post('/auth/login/', { email, password });
  return response.data;
};

export const logoutAccount = async () => {
  const response = await api.post('/auth/logout/');
  return response.data;
};

export const getSession = async () => {
  const response = await api.get('/auth/me/');
  return response.data;
};

export const requestPasswordReset = async (email) => {
  const response = await api.post('/auth/password-reset/', { email });
  return response.data;
};

export const confirmPasswordReset = async ({ uid, token, password }) => {
  const response = await api.post('/auth/password-reset/confirm/', { uid, token, password });
  return response.data;
};

export const verifyEmail = async ({ uid, token }) => {
  const response = await api.post('/auth/verify-email/', { uid, token });
  return response.data;
};

export const resendVerification = async () => {
  const response = await api.post('/auth/verify-email/resend/');
  return response.data;
};

// --- Currency ---
export const getLocationCurrency = async (location = {}) => {
  const headers = {};
  if (location.countryCode) headers['X-Country-Code'] = location.countryCode;
  if (location.timezone) headers['X-Timezone'] = location.timezone;
  if (location.locale) headers['X-Locale'] = location.locale;

  const response = await api.get('/location/currency/', { headers });
  return response.data;
};
