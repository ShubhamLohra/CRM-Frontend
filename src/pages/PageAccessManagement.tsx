import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { pageAccessApi } from '../services/pageAccess';
import { usersApi } from '../services/users';
import { getStoredUser } from '../utils/authToken';
import { usePageAccess } from '../contexts/PageAccessContext';
import type { UserPageAccessSummary, PageAccess, PageName } from '../types/pageAccess';
import type { User } from '../types/user';
import { getAllPageNames } from '../utils/pageAccess';
import Loader from '../components/Loader';
import './PageAccessManagement.css';

// Page display names
const PAGE_DISPLAY_NAMES: Record<PageName, string> = {
  persons: 'Persons',
  deals: 'Deals',
  calendar: 'Calendar',
  teams: 'Teams',
  activities: 'Activities',
  organizations: 'Organizations',
  users: 'Users',
  targets: 'Targets',
  pipelines: 'Pipelines',
  dashboard_sales: 'Sales Dashboard',
  dashboard_admin: 'Admin Dashboard',
  dashboard_category_manager: 'Category Manager Dashboard',
  dashboard_pre_sales: 'Pre-Sales Dashboard',
  reports_deal_source: 'Deal Source Report',
  reports_deal_sub_source: 'Deal Sub Source Report',
  reports_deal_status: 'Deal Status Report',
  reports_deal_lost_reason: 'Deal Lost Reason Report',
  reports_deal_duration: 'Deal Duration Report',
  page_access_management: 'Page Access Management',
  bride_details: 'Bride Details',
};

export default function PageAccessManagement() {
  const navigate = useNavigate();
  const currentUser = getStoredUser();
  const { refreshPageAccess } = usePageAccess();
  const isAdmin = (currentUser?.role ?? '').toUpperCase() === 'ADMIN';

  const [users, setUsers] = useState<User[]>([]);
  const [pageAccessData, setPageAccessData] = useState<UserPageAccessSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | string>('ALL');
  const [savingUserId, setSavingUserId] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const allPageNames = getAllPageNames();

  // Check if user is admin
  useEffect(() => {
    if (!isAdmin) {
      navigate('/deals', { replace: true });
    }
  }, [isAdmin, navigate]);

  // Load users and page access data
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [usersData, accessData] = await Promise.all([
        usersApi.list(),
        pageAccessApi.getAllUsersPageAccessSummary(),
      ]);

      setUsers(usersData);
      setPageAccessData(accessData);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to load page access data.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Create a map of userId -> page access for quick lookup
  const pageAccessMap = useMemo(() => {
    const map = new Map<number, PageAccess>();
    pageAccessData.forEach((item) => {
      map.set(item.userId, item.pageAccess);
    });
    return map;
  }, [pageAccessData]);

  // Filter users based on search and role
  const filteredUsers = useMemo(() => {
    let filtered = users;

    // Filter by search
    if (search.trim()) {
      const searchLower = search.toLowerCase().trim();
      filtered = filtered.filter(
        (user) =>
          user.email?.toLowerCase().includes(searchLower) ||
          user.firstName?.toLowerCase().includes(searchLower) ||
          user.lastName?.toLowerCase().includes(searchLower) ||
          `${user.firstName} ${user.lastName}`.toLowerCase().includes(searchLower)
      );
    }

    // Filter by role
    if (roleFilter !== 'ALL') {
      filtered = filtered.filter((user) => user.role?.toUpperCase() === roleFilter.toUpperCase());
    }

    return filtered;
  }, [users, search, roleFilter]);

  // Get unique roles for filter
  const availableRoles = useMemo(() => {
    const roles = new Set<string>();
    users.forEach((user) => {
      if (user.role) {
        roles.add(user.role.toUpperCase());
      }
    });
    return Array.from(roles).sort();
  }, [users]);

  // Handle page access toggle
  const handleToggleAccess = (userId: number, pageName: PageName, currentAccess: boolean) => {
    const userAccess = pageAccessMap.get(userId) || {};
    const updatedAccess = {
      ...userAccess,
      [pageName]: !currentAccess,
    };

    // Update local state immediately for better UX
    setPageAccessData((prev) =>
      prev.map((item) =>
        item.userId === userId
          ? { ...item, pageAccess: updatedAccess }
          : item
      )
    );

    // If user doesn't exist in pageAccessData, add them
    if (!pageAccessMap.has(userId)) {
      const user = users.find((u) => u.id === userId);
      if (user) {
        setPageAccessData((prev) => [
          ...prev,
          {
            userId: user.id!,
            email: user.email || '',
            firstName: user.firstName || '',
            lastName: user.lastName || '',
            role: user.role || '',
            pageAccess: updatedAccess,
          },
        ]);
      }
    }
  };

  // Save page access for a user
  const handleSaveUserAccess = async (userId: number) => {
    const userAccess = pageAccessMap.get(userId) || {};
    
    setSavingUserId(userId);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      await pageAccessApi.updateUserPageAccess(userId, userAccess);
      setSaveSuccess('Page access updated successfully');
      
      // Reload data to ensure consistency
      await loadData();
      
      // If current user's access was updated, refresh their page access in context
      if (currentUser?.userId === userId) {
        await refreshPageAccess();
      }
      
      // Clear success message after 3 seconds
      setTimeout(() => setSaveSuccess(null), 3000);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to update page access.';
      setSaveError(message);
      
      // Reload data to revert changes
      await loadData();
    } finally {
      setSavingUserId(null);
    }
  };

  // Get user's page access
  const getUserPageAccess = (userId: number): PageAccess => {
    return pageAccessMap.get(userId) || {};
  };

  // Check if user has access to a page
  const hasAccess = (userId: number, pageName: PageName): boolean => {
    const access = getUserPageAccess(userId);
    return access[pageName] === true;
  };

  if (loading) {
    return <Loader />;
  }

  if (error) {
    return (
      <div className="page-access-error">
        <p>{error}</p>
        <button onClick={() => loadData()}>Retry</button>
      </div>
    );
  }

  return (
    <div className="page-access-management">
      <div className="page-access-header">
        <h1>Page Access Management</h1>
        <p>Control which pages each user can access</p>
      </div>

      <div className="page-access-filters">
        <div className="page-access-search">
          <input
            type="text"
            placeholder="Search users by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="page-access-search-input"
          />
        </div>
        <div className="page-access-role-filter">
          <label htmlFor="role-filter">Filter by Role:</label>
          <select
            id="role-filter"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="page-access-role-select"
          >
            <option value="ALL">All Roles</option>
            {availableRoles.map((role) => (
              <option key={role} value={role}>
                {role.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>
      </div>

      {saveError && (
        <div className="page-access-message page-access-error-message">
          {saveError}
        </div>
      )}

      {saveSuccess && (
        <div className="page-access-message page-access-success-message">
          {saveSuccess}
        </div>
      )}

      <div className="page-access-table-wrapper">
        <table className="page-access-table">
          <thead>
            <tr>
              <th className="page-access-user-col">User</th>
              <th className="page-access-role-col">Role</th>
              {allPageNames
                .filter((pageName) => pageName !== 'page_access_management') // Hide this from the table
                .map((pageName) => (
                  <th key={pageName} className="page-access-page-col">
                    {PAGE_DISPLAY_NAMES[pageName]}
                  </th>
                ))}
              <th className="page-access-actions-col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredUsers.length === 0 ? (
              <tr>
                <td colSpan={allPageNames.length + 3} className="page-access-empty">
                  No users found
                </td>
              </tr>
            ) : (
              filteredUsers.map((user) => {
                const isSaving = savingUserId === user.id;

                return (
                  <tr key={user.id}>
                    <td className="page-access-user-cell">
                      <div className="page-access-user-info">
                        <div className="page-access-user-avatar">
                          {[user.firstName, user.lastName]
                            .filter(Boolean)
                            .map((n) => n?.[0])
                            .join('')
                            .toUpperCase() || user.email?.[0]?.toUpperCase() || '?'}
                        </div>
                        <div>
                          <div className="page-access-user-name">
                            {[user.firstName, user.lastName].filter(Boolean).join(' ') || 'User'}
                          </div>
                          <div className="page-access-user-email">{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="page-access-role-cell">
                      {user.role?.replace(/_/g, ' ') || '—'}
                    </td>
                    {allPageNames
                      .filter((pageName) => pageName !== 'page_access_management')
                      .map((pageName) => {
                        const hasPageAccess = hasAccess(user.id!, pageName);
                        return (
                          <td key={pageName} className="page-access-checkbox-cell">
                            <label className="page-access-checkbox-label">
                              <input
                                type="checkbox"
                                checked={hasPageAccess}
                                onChange={() => handleToggleAccess(user.id!, pageName, hasPageAccess)}
                                disabled={isSaving}
                                className="page-access-checkbox"
                              />
                              <span className="page-access-checkbox-custom"></span>
                            </label>
                          </td>
                        );
                      })}
                    <td className="page-access-actions-cell">
                      <button
                        onClick={() => handleSaveUserAccess(user.id!)}
                        disabled={isSaving}
                        className="page-access-save-btn"
                      >
                        {isSaving ? 'Saving...' : 'Save'}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

