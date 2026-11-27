import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api, { TOKEN_KEY, USER_KEY, SESSION_EXPIRED_EVENT } from '../services/api';
import { clearSnapshot } from '../services/offlineStore';

const AuthContext = createContext(null);

const readStoredUser = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) ? JSON.parse(localStorage.getItem(USER_KEY) || 'null') : null;
  } catch {
    return null;
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUserState] = useState(readStoredUser);
  // A cached profile renders immediately, so the app also opens offline or while the server wakes.
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem(TOKEN_KEY)) && !readStoredUser());

  const setUser = useCallback((next) => {
    if (next) localStorage.setItem(USER_KEY, JSON.stringify(next));
    setUserState(next);
  }, []);

  const logout = useCallback(() => {
    const current = readStoredUser();
    if (current) clearSnapshot(current.id);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setUserState(null);
  }, []);

  const startSession = useCallback((data) => {
    localStorage.setItem(TOKEN_KEY, data.token);
    setUser(data.user);
    return data.user;
  }, [setUser]);

  const refreshUser = useCallback(async () => {
    if (!localStorage.getItem(TOKEN_KEY)) return;
    const res = await api.get('/auth/me');
    setUser(res.data.user);
  }, [setUser]);

  useEffect(() => {
    window.addEventListener(SESSION_EXPIRED_EVENT, logout);
    refreshUser()
      .catch(() => {})
      .finally(() => setLoading(false));
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, logout);
  }, [logout, refreshUser]);

  const login = async (email, password) => startSession((await api.post('/auth/login', { email, password })).data);
  const adminLogin = async (email, password) => startSession((await api.post('/auth/admin/login', { email, password })).data);
  const register = async (formData) => (await api.post('/auth/register', formData)).data;
  const verifyEmailOtp = async (email, otp) => startSession((await api.post('/auth/verify-otp', { email, otp })).data);
  const resendEmailOtp = async (email) => (await api.post('/auth/resend-otp', { email })).data;
  const forgotPassword = async (email) => (await api.post('/auth/forgot-password', { email })).data;
  const resetPassword = async (email, otp, password) => (await api.post('/auth/reset-password', { email, otp, password })).data;

  const changePassword = async (currentPassword, newPassword) => {
    const res = await api.patch('/auth/password', { currentPassword, newPassword });
    localStorage.setItem(TOKEN_KEY, res.data.token);
    return res.data;
  };

  const updateLocality = async (primaryLocality) => {
    const res = await api.patch('/auth/locality', { primaryLocality });
    setUser(res.data.user);
    return res.data;
  };

  return (
    <AuthContext.Provider
      value={{
        user, loading, setUser, refreshUser, login, adminLogin, register, verifyEmailOtp, resendEmailOtp,
        forgotPassword, resetPassword, changePassword, updateLocality, logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
