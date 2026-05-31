import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { pageAccessApi } from '../services/pageAccess';
import { getStoredUser } from '../utils/authToken';
import type { PageAccess, PageName } from '../types/pageAccess';

interface PageAccessContextType {
  pageAccess: PageAccess;
  isLoading: boolean;
  error: string | null;
  hasAccess: (pageName: PageName | string) => boolean;
  refreshPageAccess: () => Promise<void>;
}

const PageAccessContext = createContext<PageAccessContextType | undefined>(undefined);

const PAGE_ACCESS_STORAGE_KEY = 'pageAccess';

export function PageAccessProvider({ children }: { children: ReactNode }) {
  const [pageAccess, setPageAccess] = useState<PageAccess>({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load page access from storage on mount
  useEffect(() => {
    const loadStoredPageAccess = () => {
      try {
        const stored = sessionStorage.getItem(PAGE_ACCESS_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as PageAccess;
          setPageAccess(parsed);
        }
      } catch (err) {
        console.warn('Failed to load stored page access', err);
      }
    };

    loadStoredPageAccess();
  }, []);

  // Fetch page access from API
  const fetchPageAccess = useCallback(async () => {
    const user = getStoredUser();
    if (!user) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const response = await pageAccessApi.getCurrentUserPageAccess();
      const access: PageAccess = { ...(response.pageAccess || {}) };
      // Sales users always get Teams (page + nav); backend may omit teams in pageAccess.
      if ((user.role ?? '').toUpperCase() === 'SALES') {
        access.teams = true;
      }

      // Debug logging
      if (import.meta.env.DEV) {
        console.log('Page access loaded:', {
          userId: response.userId,
          pageAccess: access,
          organizationsAccess: access['organizations'],
        });
      }
      
      setPageAccess(access);
      
      // Store in session storage
      try {
        sessionStorage.setItem(PAGE_ACCESS_STORAGE_KEY, JSON.stringify(access));
      } catch (err) {
        console.warn('Failed to store page access', err);
      }
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to load page access';
      setError(message);
      console.error('Failed to fetch page access:', err);
      
      // On error, try to use stored access or default to empty
      try {
        const stored = sessionStorage.getItem(PAGE_ACCESS_STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored) as PageAccess;
          setPageAccess(parsed);
        }
      } catch (storageErr) {
        // Ignore storage errors
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch page access on mount if user is logged in
  useEffect(() => {
    const user = getStoredUser();
    if (user) {
      fetchPageAccess();
    } else {
      setIsLoading(false);
      setPageAccess({});
    }
  }, [fetchPageAccess]);

  // Check if user has access to a page
  const hasAccess = useCallback(
    (pageName: PageName | string): boolean => {
      const user = getStoredUser();
      if (!user) {
        return false;
      }

      // Admin always has access to page access management
      if (pageName === 'page_access_management') {
        const isAdmin = (user.role ?? '').toUpperCase() === 'ADMIN';
        return isAdmin;
      }

      // Sales users always have Teams page access
      if (pageName === 'teams' && (user.role ?? '').toUpperCase() === 'SALES') {
        return true;
      }

      // Check page access - be explicit about the check
      const pageAccessValue = pageAccess[pageName];
      const hasPageAccess = pageAccessValue === true;
      
      // Debug logging
      console.log('🔵 hasAccess check:', {
        pageName,
        hasPageAccess,
        pageAccessValue,
        pageAccessValueType: typeof pageAccessValue,
        pageAccessKeys: Object.keys(pageAccess),
        fullPageAccess: pageAccess,
      });
      
      return hasPageAccess;
    },
    [pageAccess]
  );

  // Refresh page access
  const refreshPageAccess = useCallback(async () => {
    await fetchPageAccess();
  }, [fetchPageAccess]);

  const value: PageAccessContextType = {
    pageAccess,
    isLoading,
    error,
    hasAccess,
    refreshPageAccess,
  };

  return <PageAccessContext.Provider value={value}>{children}</PageAccessContext.Provider>;
}

export function usePageAccess(): PageAccessContextType {
  const context = useContext(PageAccessContext);
  if (context === undefined) {
    throw new Error('usePageAccess must be used within a PageAccessProvider');
  }
  return context;
}

