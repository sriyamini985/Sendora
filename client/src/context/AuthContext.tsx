import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import type { AdminUser, GmailConnectionStatus } from '../types';

interface AuthContextValue {
  admin: AdminUser | null;
  loading: boolean;
  allowRegistration: boolean;
  gmailStatus: GmailConnectionStatus | null;
  refreshAuth: () => Promise<void>;
  refreshGmailStatus: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [gmailStatus, setGmailStatus] = useState<GmailConnectionStatus | null>(null);
  const [allowRegistration, setAllowRegistration] = useState(true);
  const [loading, setLoading] = useState(true);

  const refreshGmailStatus = useCallback(async () => {
    try {
      const status = await apiRequest<GmailConnectionStatus>('/gmail/status');
      setGmailStatus(status);
    } catch {
      setGmailStatus(null);
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    setLoading(true);
    try {
      try {
        const cfg = await apiRequest<{ allowRegistration: boolean }>('/auth/config');
        setAllowRegistration(cfg.allowRegistration);
      } catch {
        // Ignore config fallback
      }
      const res = await apiRequest<{ admin: AdminUser }>('/auth/me');
      setAdmin(res.admin);
      await refreshGmailStatus();
    } catch {
      setAdmin(null);
      setGmailStatus(null);
    } finally {
      setLoading(false);
    }
  }, [refreshGmailStatus]);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ admin: AdminUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAdmin(res.admin);
    await refreshGmailStatus();
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await apiRequest<{ admin: AdminUser }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    setAdmin(res.admin);
    await refreshGmailStatus();
  };

  const logout = async () => {
    await apiRequest('/auth/logout', { method: 'POST' });
    setAdmin(null);
    setGmailStatus(null);
  };

  return (
    <AuthContext.Provider
      value={{
        admin,
        loading,
        allowRegistration,
        gmailStatus,
        refreshAuth,
        refreshGmailStatus,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
