import axios from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000/api';
const TOKEN_KEY = 'timberToken';

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// --- Login token ---
export const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

export const setToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage can be unavailable (private mode); the session then lasts one page.
  }
};

api.interceptors.request.use((config) => {
  const token = typeof window !== 'undefined' ? getToken() : '';
  if (token && !config.skipAuth) config.headers.Authorization = `Token ${token}`;
  return config;
});

// An expired token makes every request fail with 401, even public ones.
// Drop it, tell the app, and retry the request once as a guest.
api.interceptors.response.use(undefined, (error) => {
  const config = error.config;
  if (error.response?.status === 401 && config?.headers?.Authorization && !config.retriedAsGuest) {
    setToken('');
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('timber-auth-expired'));
    const headers = { ...config.headers };
    delete headers.Authorization;
    return api.request({ ...config, headers, skipAuth: true, retriedAsGuest: true });
  }
  return Promise.reject(error);
});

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

export const getSpecies = async () => {
  const response = await api.get('/species/');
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
export const registerAccount = async ({ name, email, password }) => {
  const response = await api.post('/auth/register/', { name, email, password }, { skipAuth: true });
  return response.data;
};

export const loginAccount = async ({ email, password }) => {
  const response = await api.post('/auth/login/', { email, password }, { skipAuth: true });
  return response.data;
};

export const logoutAccount = async () => {
  await api.post('/auth/logout/');
};

export const getMe = async () => {
  const response = await api.get('/auth/me/');
  return response.data;
};

// Legacy order call, still used by the old cart page until checkout is rewritten.
export const createOrderSnapshot = async (payload, location = {}) => {
  const headers = {};
  if (location.countryCode) headers['X-Country-Code'] = location.countryCode;
  if (location.timezone) headers['X-Timezone'] = location.timezone;
  if (location.locale) headers['X-Locale'] = location.locale;

  const response = await api.post('/orders/', payload, { headers });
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
