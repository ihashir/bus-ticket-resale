import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEFAULT_API_BASE_URL, MarketplaceApiClient } from '../api/MarketplaceApiClient';
import { DemoPassenger } from '../types/marketplace';

const FALLBACK_DEMO_USERS: DemoPassenger[] = [
  { passengerId: 'P-001', name: 'Ali Hassan', mobile: '0300-1112233', cnic: '61101-1111111-1' },
  { passengerId: 'P-002', name: 'Bilal Ahmed', mobile: '0321-4445566', cnic: '61101-2222222-2' },
  { passengerId: 'P-003', name: 'Ayesha Khan', mobile: '0333-7778899', cnic: '61101-3333333-3' },
];

interface SessionContextValue {
  apiBaseUrl: string;
  setApiBaseUrl: (url: string) => void;
  demoUsers: DemoPassenger[];
  activeUser: DemoPassenger;
  setActiveUserId: (passengerId: string) => void;
  api: MarketplaceApiClient;
  unreadCount: number;
  refreshUnreadCount: () => Promise<void>;
  refreshDemoUsers: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(DEFAULT_API_BASE_URL);
  const [demoUsers, setDemoUsers] = useState<DemoPassenger[]>(FALLBACK_DEMO_USERS);
  const [activeUserId, setActiveUserId] = useState<string>('P-001');
  const [unreadCount, setUnreadCount] = useState<number>(0);

  const activeUser = useMemo(() => {
    return demoUsers.find((u) => u.passengerId === activeUserId) ?? demoUsers[0];
  }, [demoUsers, activeUserId]);

  const api = useMemo(() => {
    return new MarketplaceApiClient(apiBaseUrl, activeUser.passengerId);
  }, [apiBaseUrl, activeUser.passengerId]);

  const refreshDemoUsers = useCallback(async () => {
    try {
      const users = await api.getDemoUsers();
      if (users.length > 0) {
        setDemoUsers(users);
      }
    } catch {
      // Keep fallback demo accounts when server is initially offline
    }
  }, [api]);

  const refreshUnreadCount = useCallback(async () => {
    try {
      const list = await api.getNotifications();
      setUnreadCount(list.filter((item) => !item.isRead).length);
    } catch {
      setUnreadCount(0);
    }
  }, [api]);

  useEffect(() => {
    void refreshDemoUsers();
  }, [refreshDemoUsers]);

  useEffect(() => {
    void refreshUnreadCount();
  }, [refreshUnreadCount]);

  const value = useMemo<SessionContextValue>(
    () => ({
      apiBaseUrl,
      setApiBaseUrl,
      demoUsers,
      activeUser,
      setActiveUserId,
      api,
      unreadCount,
      refreshUnreadCount,
      refreshDemoUsers,
    }),
    [apiBaseUrl, demoUsers, activeUser, api, unreadCount, refreshUnreadCount, refreshDemoUsers]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error('useSession must be used inside SessionProvider');
  }
  return ctx;
}
