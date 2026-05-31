import { useMemo, useState, useRef, useEffect, useCallback, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { clearAuthSession, getStoredUser } from '../utils/authToken';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import WorkOutlineOutlinedIcon from '@mui/icons-material/WorkOutlineOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import Diversity3OutlinedIcon from '@mui/icons-material/Diversity3Outlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import TrackChangesOutlinedIcon from '@mui/icons-material/TrackChangesOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import './AppLayout.css';
import { resolveRoleDashboardRoute, isPresalesRole } from '../utils/roleRoutes';
import { usePageAccess } from '../contexts/PageAccessContext';
import { getPageNameFromRoute } from '../utils/pageAccess';
import QuickAdd from './QuickAdd';
import { searchApi } from '../services/search';
import { dealsApi } from '../services/deals';
import { addToRecentlyViewed } from '../utils/recentlyViewed';
import '../pages/PersonsList.css';
import '../pages/Teams.css';
import '../pages/Organizations.css';
import '../pages/Users.css';

interface NavItem {
  label: string;
  to: string;
  icon?: ReactNode;
}

const baseNavItems: NavItem[] = [
  { label: 'Brides', to: '/persons' , icon: <GroupsOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Deals', to: '/deals', icon: <WorkOutlineOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Calendar', to: '/calendar', icon: <CalendarMonthOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Teams', to: '/teams', icon: <Diversity3OutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Activities', to: '/activities', icon: <EventNoteOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Organizations', to: '/organizations', icon: <ApartmentOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Users', to: '/users', icon: <ManageAccountsOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
  { label: 'Targets', to: '/targets', icon: <TrackChangesOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
];

interface SearchResult {
  type: 'deal' | 'person' | 'organization' | 'activity';
  id: number;
  title: string;
  subtitle?: string;
  status?: string;
  value?: number;
  pipelineName?: string;
}

export default function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = getStoredUser();
  const dashboardRoute = resolveRoleDashboardRoute(user?.role);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [tooltipState, setTooltipState] = useState<{ label: string; x: number; y: number } | null>(null);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [pendingEditRequestCount, setPendingEditRequestCount] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const resultsDropdownRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const currentSearchQueryRef = useRef<string>('');

  // Get page title based on current route
  const getPageTitle = () => {
    const pathname = location.pathname;
    if (pathname === '/deals' || pathname.startsWith('/deals/')) return 'Deals';
    if (pathname === '/persons' || pathname.startsWith('/persons/')) return 'Brides';
    if (pathname === '/calendar') return 'Calendar';
    if (pathname === '/teams') return 'Teams';
    if (pathname === '/activities') return 'Activities';
    if (pathname === '/organizations') return 'Organizations';
    if (pathname === '/users') return 'Users';
    if (pathname === '/targets') return 'Target Dashboard';
    if (pathname === '/dashboard/admin') return 'Admin dashboard';
    if (pathname === '/dashboard/category-manager') return 'Category Manager Dashboard';
    if (pathname === '/dashboard/pre-sales') return 'Pre-Sales Dashboard';
    if (pathname === '/dashboard/sales') return 'Sales Dashboard';
    return null;
  };

  const pageTitle = getPageTitle();
  const isTeamsPage = location.pathname === '/teams';
  const isActivitiesPage = location.pathname === '/activities';
  const isOrganizationsPage = location.pathname === '/organizations';
  const isUsersPage = location.pathname === '/users';
  const isAdminDashboardPage = location.pathname === '/dashboard/admin';
  const isDealDetailPage = /^\/deals\/[^/]+$/.test(location.pathname);

  const { hasAccess } = usePageAccess();
  const isAdmin = (user?.role ?? '').toUpperCase() === 'ADMIN';

  useEffect(() => {
    if (!isAdmin || !isAdminDashboardPage) {
      setPendingEditRequestCount(0);
      return;
    }

    let mounted = true;
    const fetchPendingCount = async () => {
      try {
        const pending = await dealsApi.listPendingEditRequests();
        if (mounted) {
          setPendingEditRequestCount(Array.isArray(pending) ? pending.length : 0);
        }
      } catch (error) {
        console.warn('Failed to fetch pending edit request count:', error);
      }
    };

    void fetchPendingCount();
    const intervalId = window.setInterval(() => {
      void fetchPendingCount();
    }, 15000);

    return () => {
      mounted = false;
      window.clearInterval(intervalId);
    };
  }, [isAdmin, isAdminDashboardPage]);

  const navItems = useMemo(() => {
    const userRole = user?.role;
    const isPresales = userRole ? isPresalesRole(userRole) : false;
    const isSales = userRole?.toUpperCase() === 'SALES';
    
    // Filter out Organizations, Teams, and Users for pre-sales users
    // Filter out Users for sales users
    let filteredNavItems = baseNavItems;
    if (isPresales) {
      filteredNavItems = baseNavItems.filter(item => 
        item.to !== '/organizations' && 
        item.to !== '/teams' && 
        item.to !== '/users'
      );
    } else if (isSales) {
      filteredNavItems = baseNavItems.filter(item => 
        item.to !== '/users'
      );
    }
    
    // Filter by page access for normal pages
    filteredNavItems = filteredNavItems.filter(item => {
      const pageName = getPageNameFromRoute(item.to);
      if (!pageName) {
        return true;
      }
      return hasAccess(pageName);
    });
    
    // Add dashboard entry based on role route (always show if a dashboard route exists)
    let result = filteredNavItems;
    if (dashboardRoute) {
        result = [
          { label: 'Dashboard', to: dashboardRoute, icon: <DashboardOutlinedIcon sx={{ fontSize: 'inherit' }} /> },
          ...filteredNavItems,
        ];
    }
    
    // Add Page Access Management and Bride Details for admins, with Bride Details below Page Access
    if (isAdmin && hasAccess('page_access_management')) {
      result.push({ label: 'Page Access', to: '/page-access', icon: <LockOutlinedIcon sx={{ fontSize: 'inherit' }} /> });
      // Bride Details is an admin utility page; show it whenever the user is admin
      result.push({ label: 'Bride Details', to: '/bride-details', icon: <BarChartOutlinedIcon sx={{ fontSize: 'inherit' }} /> });
    }
    
    return result;
  }, [dashboardRoute, user?.role, hasAccess, isAdmin]);

  // Perform search using unified search API
  const performSearch = useCallback(async (query: string) => {
    const trimmedQuery = query.trim();
    
    // Require minimum 2 characters for search
    if (!trimmedQuery || trimmedQuery.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      setShowResults(false);
      currentSearchQueryRef.current = '';
      return;
    }

    // Cancel any previous search request
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    // Create new AbortController for this search
    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    
    // Update current search query ref
    currentSearchQueryRef.current = trimmedQuery;

    setIsSearching(true);
    setShowResults(true);
    try {
      const response = await searchApi.search(trimmedQuery, 10, abortController.signal);
      
      // Only update results if this is still the current search query
      // This prevents stale results from overwriting newer searches
      if (currentSearchQueryRef.current === trimmedQuery && !abortController.signal.aborted) {
        setSearchResults(response.results || []);
      }
    } catch (err: any) {
      // Ignore abort errors
      if (err.name === 'AbortError' || err.name === 'CanceledError') {
        return;
      }
      // Only update state if this is still the current search
      if (currentSearchQueryRef.current === trimmedQuery) {
        console.error('Search failed:', err);
        setSearchResults([]);
      }
    } finally {
      // Only update loading state if this is still the current search
      if (currentSearchQueryRef.current === trimmedQuery) {
        setIsSearching(false);
      }
    }
  }, []);

  // Debounced search - reduced delay for faster response
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      setShowResults(false);
      currentSearchQueryRef.current = '';
      // Cancel any pending search
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      return;
    }

    const timeoutId = setTimeout(() => {
      performSearch(searchQuery);
    }, 150); // Reduced from 300ms to 150ms for faster response

    return () => {
      clearTimeout(timeoutId);
      // Cancel pending request if query changes before timeout
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, [searchQuery, performSearch]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  // Handle result selection
  const handleSelectResult = useCallback((result: SearchResult) => {
    // Add to recently viewed
    addToRecentlyViewed({
      type: result.type,
      id: result.id,
      title: result.title,
      subtitle: result.subtitle,
      status: result.status,
      value: result.value,
    });

    // Navigate to the result
    let path = '';
    switch (result.type) {
      case 'deal':
        path = `/deals/${result.id}`;
        break;
      case 'person':
        path = `/persons/${result.id}`;
        break;
      case 'organization':
        path = `/organizations`;
        break;
      case 'activity':
        path = `/activities?activityId=${result.id}`;
        break;
    }

    if (path) {
      navigate(path);
      setSearchQuery('');
      setSearchResults([]);
      setShowResults(false);
      setSelectedIndex(-1);
    }
  }, [navigate]);

  // Handle keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const maxIndex = searchResults.length - 1;
      setSelectedIndex(prev => (prev < maxIndex ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev > 0 ? prev - 1 : -1));
    } else if (e.key === 'Enter' && selectedIndex >= 0 && searchResults[selectedIndex]) {
      e.preventDefault();
      handleSelectResult(searchResults[selectedIndex]);
    } else if (e.key === 'Escape') {
      setSearchQuery('');
      setSearchResults([]);
      setShowResults(false);
      setSelectedIndex(-1);
      searchInputRef.current?.blur();
    }
  };

  // Close results when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        searchWrapperRef.current && 
        !searchWrapperRef.current.contains(target) &&
        resultsDropdownRef.current &&
        !resultsDropdownRef.current.contains(target)
      ) {
        setShowResults(false);
      }
    };

    if (showResults) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showResults]);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedIndex >= 0 && resultsRef.current) {
      const selectedElement = resultsRef.current.children[selectedIndex] as HTMLElement;
      if (selectedElement) {
        selectedElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, [selectedIndex]);

  // Keyboard shortcut: Cmd/Ctrl+K to focus search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleLogout = () => {
    setIsProfileMenuOpen(false);
    clearAuthSession();
    navigate('/login', { replace: true });
  };

  useEffect(() => {
    setIsProfileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (sidebarExpanded) setTooltipState(null);
  }, [sidebarExpanded]);

  useEffect(() => {
    if (!isProfileMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = profileMenuRef.current;
      if (el && !el.contains(e.target as Node)) {
        setIsProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsProfileMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isProfileMenuOpen]);

  return (
    <div className={`app-shell${sidebarExpanded ? ' app-shell--sidebar-expanded' : ''}`}>
      <aside className={`app-shell-sidebar${sidebarExpanded ? ' app-shell-sidebar--expanded' : ''}`}>
        <button
          type="button"
          className="app-shell-brand"
          onClick={() => setSidebarExpanded((v) => !v)}
          aria-expanded={sidebarExpanded}
          aria-label={sidebarExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
        >
          <img 
            src="https://bridesideimages.blob.core.windows.net/tbs-website-images/heyueye.png" 
            alt="The Brideside Logo" 
            className="app-shell-logo"
          />
        </button>
        <nav className="app-shell-nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/persons'}
              className={({ isActive }) =>
                `app-shell-link${isActive ? ' active' : ''}`
              }
              onMouseEnter={(e) => {
                if (sidebarExpanded) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const centerY = rect.top + (rect.height / 2);
                const rightX = rect.right + 12;
                setTooltipState({ label: item.label, x: rightX, y: centerY });
              }}
              onMouseLeave={() => {
                setTooltipState(null);
              }}
            >
              {item.icon && <span className="app-shell-link-icon">{item.icon}</span>}
              <span className="app-shell-link-text">{item.label}</span>
            </NavLink>
          ))}
        </nav>
        {tooltipState && createPortal(
          <div
            className="app-shell-nav-tooltip-portal"
            style={{
              position: 'fixed',
              top: `${tooltipState.y}px`,
              left: `${tooltipState.x}px`,
              transform: 'translateY(-50%)',
              zIndex: 999999,
            }}
          >
            {tooltipState.label}
          </div>,
          document.body
        )}
      </aside>
      <main className="app-shell-content">
        <div className="app-shell-header">
          {pageTitle && (
            <h1 className="app-shell-page-title">{pageTitle}</h1>
          )}
          <div className="app-shell-header-center">
          <div className="app-shell-search-wrapper" ref={searchWrapperRef}>
            <div className="app-shell-search-input">
              <svg className="app-shell-search-icon" width="18" height="18" viewBox="0 0 20 20" fill="none">
                <path d="M9 17A8 8 0 1 0 9 1a8 8 0 0 0 0 16zM19 19l-4.35-4.35" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <input
                ref={searchInputRef}
                type="text"
                className="app-shell-search-input-field"
                placeholder="Search The Brideside"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSelectedIndex(-1);
                }}
                onKeyDown={handleKeyDown}
                onFocus={() => {
                  if (searchResults.length > 0 || searchQuery.trim()) {
                    setShowResults(true);
                  }
                }}
              />
              {searchQuery && (
                <button
                  className="app-shell-search-clear"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                    setShowResults(false);
                    setSelectedIndex(-1);
                    searchInputRef.current?.focus();
                  }}
                >
                  ×
                </button>
              )}
            </div>
            {showResults && (searchResults.length > 0 || isSearching) && createPortal(
              <div 
                ref={resultsDropdownRef}
                className="app-shell-search-results"
                style={{
                  position: 'fixed',
                  top: searchWrapperRef.current ? searchWrapperRef.current.getBoundingClientRect().bottom + 8 : 0,
                  left: searchWrapperRef.current ? searchWrapperRef.current.getBoundingClientRect().left : 0,
                  width: searchWrapperRef.current ? searchWrapperRef.current.offsetWidth : 'auto',
                }}
              >
                {isSearching && (
                  <div className="app-shell-search-loading">
                    <div className="app-shell-search-spinner"></div>
                    <span>Searching...</span>
                  </div>
                )}
                {!isSearching && searchResults.length === 0 && searchQuery.trim() && (
                  <div className="app-shell-search-empty">
                    <span>No results found for &quot;{searchQuery}&quot;</span>
                  </div>
                )}
                {!isSearching && searchResults.length > 0 && (
                  <div className="app-shell-search-results-list" ref={resultsRef}>
                    {searchResults.map((result, index) => (
                      <div
                        key={`${result.type}-${result.id}`}
                        className={`app-shell-search-result-item ${selectedIndex === index ? 'selected' : ''}`}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleSelectResult(result);
                        }}
                        onMouseEnter={() => setSelectedIndex(index)}
                      >
                        <div className="app-shell-search-result-icon">
                          {result.type === 'deal' && '$'}
                          {result.type === 'person' && '👤'}
                          {result.type === 'organization' && '🏢'}
                          {result.type === 'activity' && '📅'}
                        </div>
                        <div className="app-shell-search-result-content">
                          <div
                            className={`app-shell-search-result-title-row ${result.type === 'deal' ? 'app-shell-search-result-title-row--deal' : ''}`}
                          >
                            <span className="app-shell-search-result-title">{result.title}</span>
                            {result.type === 'deal' && (
                              <div className="app-shell-search-result-pipeline-cell">
                                {result.pipelineName ? (
                                  <span className="app-shell-search-result-pipeline" title={result.pipelineName}>
                                    {result.pipelineName}
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </div>
                          {result.subtitle && (
                            <div className="app-shell-search-result-subtitle">{result.subtitle}</div>
                          )}
                        </div>
                        {result.status && (
                          <div className={`app-shell-search-result-status ${result.status.toLowerCase()}`}>
                            {result.status}
                          </div>
                        )}
                        {result.value !== undefined && (
                          <div className="app-shell-search-result-value">
                            ₹{result.value.toLocaleString()}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>,
              document.body
            )}
            <div className="app-shell-header-actions">
              {isAdminDashboardPage && (
                <button
                  type="button"
                  className="app-shell-notification-btn"
                  title="Pending edit requests"
                  aria-label={`Pending edit requests: ${pendingEditRequestCount}`}
                  onClick={() => {
                    const params = new URLSearchParams(location.search);
                    params.set('editRequests', '1');
                    navigate({ pathname: location.pathname, search: `?${params.toString()}` });
                  }}
                >
                  <svg
                    className="app-shell-notification-icon"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      d="M15 18H5C4.44772 18 4 17.5523 4 17V16.4142C4 16.149 4.10536 15.8946 4.29289 15.7071L5 15V11C5 7.68629 7.68629 5 11 5C14.3137 5 17 7.68629 17 11V15L17.7071 15.7071C17.8946 15.8946 18 16.149 18 16.4142V17C18 17.5523 17.5523 18 17 18H15Z"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M9 18C9 19.1046 9.89543 20 11 20C12.1046 20 13 19.1046 13 18"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {pendingEditRequestCount > 0 && (
                    <span className="app-shell-notification-badge">
                      {pendingEditRequestCount > 99 ? '99+' : pendingEditRequestCount}
                    </span>
                  )}
                </button>
              )}
              <QuickAdd
                onAddPerson={() => navigate('/persons', { state: { openModal: true } })}
                onAddDeal={() => navigate('/deals', { state: { openModal: true } })}
                onAddOrganization={user?.role && !isPresalesRole(user.role) ? () => navigate('/organizations', { state: { openModal: true } }) : undefined}
                onAddActivity={() => navigate('/activities', { state: { openModal: true } })}
                onAddPipeline={isAdmin ? () => navigate('/pipelines', { state: { openModal: true } }) : undefined}
                onAddUser={user?.role && !isPresalesRole(user.role) && user.role.toUpperCase() !== 'SALES' ? () => navigate('/users', { state: { openModal: true } }) : undefined}
              />
              {isTeamsPage && (
                <div className="teams-actions" style={{ marginLeft: '10px' }}>
                  <button className="teams-action" onClick={() => navigate('/teams', { state: { openModal: true } })}>
                    + Team
                  </button>
                  <button className="teams-action" onClick={() => window.location.reload()}>
                    Refresh
                  </button>
                </div>
              )}
              {isActivitiesPage && (
                <button 
                  className="btn" 
                  onClick={() => navigate('/activities', { state: { openModal: true } })}
                  style={{
                    marginLeft: '10px',
                    background: '#ec4899',
                    color: 'white',
                    border: 'none',
                    fontWeight: 600,
                    padding: '10px 20px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                  }}
                >
                  + Activity
                </button>
              )}
              {isOrganizationsPage && (
                <div style={{ display: 'flex', gap: '12px', marginLeft: '10px', alignItems: 'center' }}>
                  <button 
                    className="organizations-add" 
                    onClick={() => navigate('/organizations', { state: { openModal: true } })}
                  >
                    + Organization
                  </button>
                  <button
                    className="organizations-refresh"
                    onClick={() => window.location.reload()}
                  >
                    Refresh
                  </button>
                </div>
              )}
              {isUsersPage && (
                <div className="users-actions" style={{ marginLeft: '10px' }}>
                  <button
                    className="users-refresh"
                    onClick={() => window.location.reload()}
                  >
                    Refresh
                  </button>
                  <button 
                    className="users-add" 
                    onClick={() => navigate('/users', { state: { openModal: true } })}
                  >
                    + Invite user
                  </button>
                </div>
              )}
            </div>
          </div>
          </div>
          <div className="app-shell-header-user-end">
            {user && (
              <div className="app-shell-profile-wrap" ref={profileMenuRef}>
                <button
                  type="button"
                  className="app-shell-header-user app-shell-header-user-trigger"
                  aria-expanded={isProfileMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Profile menu"
                  onClick={() => setIsProfileMenuOpen((open) => !open)}
                >
                  <div className="app-shell-avatar app-shell-avatar--header">
                    {(user.firstName?.[0] ?? user.email?.[0] ?? '?').toUpperCase()}
                  </div>
                </button>
                {isProfileMenuOpen && (
                  <div className="app-shell-profile-dropdown" role="menu">
                    <div className="app-shell-profile-dropdown-header">
                      <div className="app-shell-profile-dropdown-name">
                        {[user.firstName, user.lastName].filter(Boolean).join(' ') || 'User'}
                      </div>
                      <div className="app-shell-profile-dropdown-role">{user.role ?? 'Member'}</div>
                    </div>
                    <button
                      type="button"
                      className="app-shell-profile-dropdown-item"
                      role="menuitem"
                      onClick={() => handleLogout()}
                    >
                      <LogoutOutlinedIcon sx={{ fontSize: 20, color: '#7f1d1d' }} />
                      Logout
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className={`app-shell-scroll${isDealDetailPage ? ' app-shell-scroll--flush' : ''}`}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}


