import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  fetchCurrentUser,
  getStoredToken,
  login as loginApi,
  setStoredToken,
  signup as signupApi,
} from '../services/api';
import { cleanupBrowserPushOnLogout } from '../hooks/usePushNotifications';
import type { AuthUser } from '../types/api';

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  login: (input: { email: string; password: string }) => Promise<void>;
  signup: (input: { name: string; email: string; password: string }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  useEffect(() => {
    let active = true;
    const existingToken = getStoredToken();
    if (!existingToken) {
      setIsLoading(false);
      return;
    }

    fetchCurrentUser()
      .then((res) => {
        if (active) {
          setUser(res.user);
        }
      })
      .catch(() => {
        if (active) {
          setStoredToken(null);
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (input: { email: string; password: string }) => {
    const res = await loginApi(input);
    queryClient.removeQueries({ queryKey: ['my-predictions'] });
    queryClient.removeQueries({ queryKey: ['chat-live'] });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
  }, [queryClient]);

  const signup = useCallback(async (input: { name: string; email: string; password: string }) => {
    const res = await signupApi(input);
    queryClient.removeQueries({ queryKey: ['my-predictions'] });
    queryClient.removeQueries({ queryKey: ['chat-live'] });
    setStoredToken(res.token);
    setToken(res.token);
    setUser(res.user);
  }, [queryClient]);

  const logout = useCallback(() => {
    void cleanupBrowserPushOnLogout(getStoredToken());
    queryClient.removeQueries({ queryKey: ['my-predictions'] });
    queryClient.removeQueries({ queryKey: ['chat-live'] });
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, [queryClient]);

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
