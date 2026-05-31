import { useState, useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { usePageAccess } from '../contexts/PageAccessContext';
import { getPageNameFromRoute } from '../utils/pageAccess';
import { resolveRoleDashboardRoute } from '../utils/roleRoutes';
import { getStoredUser } from '../utils/authToken';

interface RequirePageAccessProps {
  children: JSX.Element;
  pageName?: string;
}

/**
 * Component that protects routes based on page access permissions
 * If user doesn't have access to the page, redirects to their default dashboard or /deals
 */
export function RequirePageAccess({ children, pageName }: RequirePageAccessProps) {
  const location = useLocation();
  const { isLoading, pageAccess } = usePageAccess();
  const user = getStoredUser();
  const [allowRenderAfterTimeout, setAllowRenderAfterTimeout] = useState(false);

  // Allow component to render after 500ms even if page access is still loading
  // This prevents blocking if page access API is slow (backend will enforce access anyway)
  useEffect(() => {
    if (isLoading) {
      const timer = setTimeout(() => {
        setAllowRenderAfterTimeout(true);
      }, 500);
      return () => clearTimeout(timer);
    } else {
      setAllowRenderAfterTimeout(false);
    }
  }, [isLoading]);

  // Determine page name from route if not provided
  const routePageName = pageName || getPageNameFromRoute(location.pathname);

  // If route doesn't map to a page, allow access (for routes like /login, etc.)
  if (!routePageName) {
    return children;
  }

  // Show loading state while checking access, but only for a very short time (500ms)
  // Then allow component to render - backend will enforce access
  if (isLoading && !allowRenderAfterTimeout) {
    return (
      <div style={{ 
        display: 'flex', 
        justifyContent: 'center', 
        alignItems: 'center', 
        height: '100vh',
        flexDirection: 'column',
        gap: '16px'
      }}>
        <div style={{ 
          width: '40px', 
          height: '40px', 
          border: '4px solid #f3f3f3',
          borderTop: '4px solid #3498db',
          borderRadius: '50%',
          animation: 'spin 1s linear infinite'
        }} />
        <div>Loading...</div>
        <style>{`
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  // Check if user has access
  const pageAccessEmpty = Object.keys(pageAccess).length === 0;
  const pageAccessValue = pageAccess[routePageName];
  
  // Debug logging - ALWAYS log to help debug
  console.log('🔵 RequirePageAccess check:', {
    routePageName,
    pageAccessEmpty,
    pageAccessValue,
    pageAccessValueType: typeof pageAccessValue,
    pageAccessValueIsTrue: pageAccessValue === true,
    pageAccessValueIsFalse: pageAccessValue === false,
    fullPageAccess: pageAccess,
    userRole: user?.role,
    isLoading,
    allowRenderAfterTimeout,
  });
  
  // STRATEGY: Be very permissive - only block if we're 100% certain user doesn't have access
  // This ensures the component always renders and API calls can proceed
  // Backend will enforce access anyway
  
  // ALWAYS allow if:
  // 1. Page access is empty (not loaded yet)
  // 2. Still loading
  // 3. Page access value is undefined (not set for this page)
  // 4. Page access value is true
  if (pageAccessEmpty || isLoading || pageAccessValue === undefined || pageAccessValue === true) {
    console.log('🔵 Allowing access - permissive check passed', {
      reason: pageAccessEmpty ? 'empty' : isLoading ? 'loading' : pageAccessValue === undefined ? 'undefined' : 'true',
    });
    return children;
  }
  
  // ONLY block if pageAccessValue is explicitly false
  if (pageAccessValue === false) {
    console.log('🔴 Blocking access - pageAccess explicitly set to false');
    const dashboardRoute = user?.role ? resolveRoleDashboardRoute(user.role) : null;
    const redirectTo = dashboardRoute || '/deals';
    
    return <Navigate to={redirectTo} replace state={{ from: location }} />;
  }

  // Fallback: allow access (shouldn't reach here, but be safe)
  console.log('🔵 Allowing access - fallback (should not reach here)');
  return children;
}

