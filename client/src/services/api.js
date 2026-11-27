import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

// Free hosting tiers can take close to a minute to wake up.
const api = axios.create({ baseURL: API_BASE, timeout: 60000 });

export const TOKEN_KEY = 'cityfix_token';
export const USER_KEY = 'cityfix_user';
export const SESSION_EXPIRED_EVENT = 'cityfix:session-expired';

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const sent = err.config?.headers?.Authorization;
    if (err.response?.status === 401 && sent && sent === `Bearer ${localStorage.getItem(TOKEN_KEY)}`) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    return Promise.reject(err);
  }
);

export const errorText = (err, fallback) =>
  err.response?.data?.message || (!err.response ? 'Cannot reach the server. Check your connection.' : fallback);

export const resolveMediaUrl = (url) => {
  if (!url) return '';
  if (/^(https?:|data:|blob:)/.test(url)) return url;
  const root = API_BASE.endsWith('/api') ? API_BASE.slice(0, -4) : '';
  return `${root}${url}`;
};

export default api;
