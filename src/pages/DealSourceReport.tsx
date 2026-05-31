import { useEffect, useMemo, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { dealsApi } from '../services/deals';
import { organizationsApi } from '../services/organizations';
import { pipelinesApi } from '../services/pipelines';
import { teamsApi } from '../services/teams';
import { usersApi } from '../services/users';
import { personsApi } from '../services/api';
import type { Deal } from '../types/deal';
import type { Organization } from '../types/organization';
import type { Pipeline } from '../types/pipeline';
import type { Team } from '../types/team';
import type { Person } from '../types/person';
import { getStoredUser } from '../utils/authToken';
import { pipelineIdsForTeamMemberTeams, presalesPipelineScopeAllowsDeal } from '../utils/pipelineTeamAccess';
import './DealSourceReport.css';

type BarCategory = { key: string; label: string };
type Series = { key: string; label: string; color: string; values: Record<string, number> };
type PieSlice = { key: string; label: string; value: number; color: string };
type ChartView = 'vertical' | 'horizontal' | 'pie';

const chartPalette = ['#4FB6B2', '#E3B04B', '#5DA9E9', '#8E6BBF', '#f472b6', '#6A7FDB', '#F28C7D'];

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value || 0);
};

const formatDate = (dateString?: string | null) => {
  if (!dateString) return '-';
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

const formatCount = (value: number): string => value.toLocaleString();

const buildNiceTicks = (maxValue: number): number[] => {
  if (!maxValue || maxValue <= 0) return [0, 100];
  const niceMax = Math.max(100, Math.ceil(maxValue / 100) * 100);
  const ticks: number[] = [];
  for (let v = 0; v <= niceMax; v += 100) {
    ticks.push(v);
  }
  return ticks;
};

const parseIsoDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const isWithinRange = (date: Date | null, start: Date, end: Date): boolean => {
  if (!date) return false;
  return date >= start && date <= end;
};

export default function DealSourceReport() {
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [deals, setDeals] = useState<Deal[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [, setUsers] = useState<{ id: number; name: string }[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);

  // Filters
  const [selectedSource, setSelectedSource] = useState<string[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<string[]>([]);
  const [selectedOrgIds, setSelectedOrgIds] = useState<number[]>([]);
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [chartView, setChartView] = useState<ChartView>('vertical');
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const orgMenuRef = useRef<HTMLDivElement | null>(null);
  const [orgSearch, setOrgSearch] = useState('');
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const sourceMenuRef = useRef<HTMLDivElement | null>(null);
  const [sourceSearch, setSourceSearch] = useState('');
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const statusMenuRef = useRef<HTMLDivElement | null>(null);
  const [statusSearch, setStatusSearch] = useState('');

  const storedUser = getStoredUser();

  // Initialize date range from URL params or default to current year
  useEffect(() => {
    const fromParam = searchParams.get('dateFrom');
    const toParam = searchParams.get('dateTo');
    const sourceParam = searchParams.get('source');
    const statusParam = searchParams.get('status');
    const orgParam = searchParams.get('organizationId');

    if (fromParam) setDateFrom(fromParam);
    if (toParam) setDateTo(toParam);
    if (sourceParam) {
      const sources = sourceParam.split(',').map(s => s.trim()).filter(s => s);
      setSelectedSource(sources);
    }
    if (statusParam) {
      const statuses = statusParam.split(',').map(s => s.trim()).filter(s => s);
      setSelectedStatus(statuses);
    }
    if (orgParam) {
      const orgIds = orgParam.split(',').map(id => parseInt(id.trim(), 10)).filter(id => !isNaN(id));
      setSelectedOrgIds(orgIds);
    }

    // Initialize dates to current year if not provided
    if (!fromParam || !toParam) {
      const now = new Date();
      const start = new Date(now.getFullYear(), 0, 1);
      const end = new Date(now.getFullYear(), 11, 31);
      const formatDate = (date: Date): string => {
        const dd = String(date.getDate()).padStart(2, '0');
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const yyyy = date.getFullYear();
        return `${dd}/${mm}/${yyyy}`;
      };
      if (!fromParam) setDateFrom(formatDate(start));
      if (!toParam) setDateTo(formatDate(end));
    }
  }, [searchParams]);

  useEffect(() => {
    const controller = new AbortController();

    const fetchData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [dealsResponse, orgListPrimary, pipelineList, teamsList, userList, personsPage] = await Promise.all([
          dealsApi.list().catch(() => ({ deals: [], totalCount: 0 })),
          organizationsApi.listAccessibleForCurrentUser().catch(() => []),
          pipelinesApi.list({ includeStages: true }).catch(() => []),
          teamsApi.list().catch(() => []),
          usersApi.list().catch(() => []),
          personsApi.list({ page: 0, size: 100 }).catch(() => ({ content: [] })),
        ]);

        // For pre-sales users: filter organizations to only those owned by their sales manager
        let orgList = orgListPrimary && orgListPrimary.length > 0 ? orgListPrimary : [];
        
        if (storedUser?.userId && userList && userList.length > 0) {
          const currentUser = userList.find((u: any) => u.id === storedUser.userId);
          if (currentUser) {
            const userRole = (currentUser.role || '').toUpperCase();
            const presalesRoleCodes = ['PRESALES', 'PRE_SALES', 'PRE-SALES'];
            const isPresales = presalesRoleCodes.includes(userRole);
            
            if (isPresales && currentUser.managerId) {
              // Pre-sales user: only show organizations owned by their sales manager
              const allOrgs = await organizationsApi.list().catch(() => []);
              orgList = allOrgs.filter((org) => org.owner && org.owner.id === currentUser.managerId);
            } else if (orgList.length === 0) {
              // Fallback: if accessible orgs is empty (role mismatch), try full list
              orgList = await organizationsApi.list().catch(() => []);
            }
          } else if (orgList.length === 0) {
            // Fallback: if accessible orgs is empty, try full list
            orgList = await organizationsApi.list().catch(() => []);
          }
        } else if (orgList.length === 0) {
          // Fallback: if accessible orgs is empty, try full list
          orgList = await organizationsApi.list().catch(() => []);
        }

        const dealsArray = Array.isArray(dealsResponse) ? dealsResponse : (dealsResponse?.deals || []);
        setDeals(dealsArray);
        setOrganizations(orgList || []);
        setPipelines(pipelineList || []);
        setTeams(teamsList || []);
        setAllUsers(userList || []);
        setUsers(
          (userList || []).map((u: any) => {
            const baseName =
              `${(u.firstName || '').trim()} ${(u.lastName || '').trim()}`.trim() || u.email || `User #${u.id}`;
            const name = storedUser?.userId === u.id ? `${baseName} - me` : baseName;
            return { id: u.id, name };
          }),
        );
        setPersons(personsPage.content || []);
      } catch (err: any) {
        if (controller.signal.aborted) return;
        console.error('Failed to load deal source report data', err);
        setError('Unable to load data right now. Please try again.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    fetchData();
    return () => controller.abort();
  }, []);

  // Calculate date range
  const dateRange = useMemo(() => {
    if (!dateFrom || !dateTo) {
      // Default to current year
      const now = new Date();
      const start = new Date(now.getFullYear(), 0, 1);
      const end = new Date(now.getFullYear(), 11, 31);
      return { from: start, to: end };
    }

    // Parse DD/MM/YYYY format
    const parseDate = (dateStr: string): Date | null => {
      const parts = dateStr.split('/');
      if (parts.length !== 3) return null;
      const [dd, mm, yyyy] = parts.map(Number);
      if (Number.isNaN(dd) || Number.isNaN(mm) || Number.isNaN(yyyy)) return null;
      return new Date(yyyy, mm - 1, dd);
    };

    const from = parseDate(dateFrom) || new Date();
    const to = parseDate(dateTo) || new Date();
    from.setHours(0, 0, 0, 0);
    to.setHours(23, 59, 59, 999);
    return { from, to };
  }, [dateFrom, dateTo]);

  // Check if current user is pre-sales
  const isPresalesUser = useMemo(() => {
    const storedUser = getStoredUser();
    if (!storedUser?.userId || !allUsers.length) return false;
    const currentUser = allUsers.find((u: any) => u.id === storedUser.userId);
    if (!currentUser) return false;
    const userRole = (currentUser.role || '').toUpperCase();
    const presalesRoleCodes = ['PRESALES', 'PRE_SALES', 'PRE-SALES'];
    return presalesRoleCodes.includes(userRole);
  }, [allUsers]);

  // Pre-sales: pipelines for teams where the user is a member (backend is source of truth; this matches reports to list payloads).
  const accessiblePipelineIds = useMemo(() => {
    const storedUser = getStoredUser();
    if (!storedUser?.userId || !allUsers.length || !pipelines.length) {
      return new Set<number>();
    }

    const currentUser = allUsers.find((u: any) => u.id === storedUser.userId);
    if (!currentUser) return new Set<number>();

    const userRole = (currentUser.role || '').toUpperCase();
    const presalesRoleCodes = ['PRESALES', 'PRE_SALES', 'PRE-SALES'];
    if (!presalesRoleCodes.includes(userRole)) {
      return new Set<number>();
    }

    return pipelineIdsForTeamMemberTeams(currentUser.id, teams, pipelines);
  }, [allUsers, teams, pipelines]);

  // Filter deals - using same logic as PreSalesDashboard, with org fallback when no pipelines are resolved
  const filteredDeals = useMemo(() => {
    return deals.filter((deal) => {
      const created = parseIsoDate(deal.createdAt);
      const inRange = isWithinRange(created, dateRange.from, dateRange.to);

      const pipelineAllowed = presalesPipelineScopeAllowsDeal(
        deal.pipelineId,
        accessiblePipelineIds,
        isPresalesUser,
      );

      // Also check organization filter if selected (for additional filtering)
      const orgFilterOk =
        selectedOrgIds.length === 0 || (deal.organizationId ? selectedOrgIds.includes(deal.organizationId) : false);

      // Source filter
      const sourceMatch =
        selectedSource.length === 0 || selectedSource.includes(deal.source || 'Direct');

      // Status filter
      const statusMatch = selectedStatus.length === 0 || selectedStatus.includes(deal.status);

      return inRange && pipelineAllowed && orgFilterOk && sourceMatch && statusMatch;
    });
  }, [accessiblePipelineIds, isPresalesUser, deals, dateRange, selectedOrgIds, selectedSource, selectedStatus]);

  // Build chart data
  const dealSourceCategories: BarCategory[] = useMemo(() => {
    const sources = ['Direct', 'Divert', 'Planner', 'Reference', 'TBS'];
    return sources.map((source) => ({ key: source, label: source }));
  }, []);

  const orgEntries = useMemo(() => {
    const entries = new Map<number, string>();
    organizations.forEach((org) => entries.set(org.id, org.name || 'Untitled org'));
    filteredDeals.forEach((deal) => {
      if (deal.organizationId && !entries.has(deal.organizationId)) {
        const org = organizations.find((o) => o.id === deal.organizationId);
        if (org) entries.set(deal.organizationId, org.name || 'Untitled org');
      }
    });
    return Array.from(entries.entries()).map(([id, name]) => ({ id, name }));
  }, [filteredDeals, organizations]);

  const colorByOrg = useMemo(() => {
    const map = new Map<number, string>();
    orgEntries.forEach((entry, idx) => {
      map.set(entry.id, chartPalette[idx % chartPalette.length]);
    });
    return map;
  }, [orgEntries]);

  // For simple bar chart, we don't need organization breakdown - just total counts per category
  const simpleBarData = useMemo(() => {
    const counts: Record<string, number> = {};
    // Always calculate counts for all categories
    dealSourceCategories.forEach((cat) => {
      counts[cat.key] = filteredDeals.filter((deal) => {
        const sourceMatch = (deal.source || 'Direct') === cat.key;
        return sourceMatch;
      }).length;
    });
    return counts;
  }, [dealSourceCategories, filteredDeals]);

  const chartSeries: Series[] = useMemo(() => {
    return orgEntries.map((entry) => {
      const values: Record<string, number> = {};
      dealSourceCategories.forEach((cat) => {
        values[cat.key] = filteredDeals.filter((deal) => {
          const orgMatch = deal.organizationId === entry.id;
          const sourceMatch = (deal.source || 'Direct') === cat.key;
          return orgMatch && sourceMatch;
        }).length;
      });
      return {
        key: String(entry.id),
        label: entry.name,
        color: colorByOrg.get(entry.id) || chartPalette[0],
        values,
      };
    });
  }, [orgEntries, dealSourceCategories, filteredDeals, colorByOrg]);

  const seriesByOrgId = useMemo(() => {
    const map = new Map<number, Series>();
    chartSeries.forEach((series) => {
      const orgId = Number(series.key);
      if (!Number.isNaN(orgId)) {
        map.set(orgId, series);
      }
    });
    return map;
  }, [chartSeries]);

  const pieSlices: PieSlice[] = useMemo(() => {
    const counts = new Map<number, number>();
    filteredDeals.forEach((deal) => {
      const orgId = deal.organizationId;
      if (!orgId) return;
      if (selectedOrgIds.length > 0 && !selectedOrgIds.includes(orgId)) return;
      counts.set(orgId, (counts.get(orgId) || 0) + 1);
    });
    return Array.from(counts.entries()).map(([orgId, value]) => {
      const org = organizations.find((o) => o.id === orgId);
      const label = org?.name || `Org #${orgId}`;
      const color = colorByOrg.get(orgId) || '#4FB6B2';
      return { key: String(orgId), label, value, color };
    });
  }, [filteredDeals, organizations, selectedOrgIds, colorByOrg]);

  const totals = useMemo(
    () =>
      dealSourceCategories.map((cat) => simpleBarData[cat.key] || 0),
    [dealSourceCategories, simpleBarData],
  );

  // Determine date range type and set fixed max height based on range
  const getMaxHeightForDateRange = useMemo(() => {
    if (!dateFrom || !dateTo) return 100; // Default to year (100)
    
    const parseDate = (dateStr: string): Date | null => {
      const parts = dateStr.split('/');
      if (parts.length !== 3) return null;
      const [dd, mm, yyyy] = parts.map(Number);
      if (Number.isNaN(dd) || Number.isNaN(mm) || Number.isNaN(yyyy)) return null;
      return new Date(yyyy, mm - 1, dd);
    };

    const from = parseDate(dateFrom);
    const to = parseDate(dateTo);
    if (!from || !to) return 100;

    const diffTime = to.getTime() - from.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1; // +1 to include both start and end days

    // Determine range type
    if (diffDays === 1) {
      return 5; // Today
    } else if (diffDays <= 7) {
      return 10; // This week
    } else if (diffDays <= 31) {
      return 50; // Month
    } else {
      return 100; // Year or longer
    }
  }, [dateFrom, dateTo]);

  // Calculate maxTotal - use fixed max based on date range, but ensure it's at least the actual max value
  const actualMaxTotal = totals.length > 0 ? Math.max(...totals) : 0;
  const maxTotal = Math.max(actualMaxTotal, getMaxHeightForDateRange);
  const ticks = useMemo(() => buildNiceTicks(maxTotal), [maxTotal]);
  const gridTicks = useMemo(() => ticks.filter((t) => t > 0), [ticks]);

  // Get person Instagram ID
  const getPersonInstagramId = (personId?: number | null): string => {
    if (!personId) return '-';
    const person = persons.find((p) => p.id === personId);
    return person?.instagramId || '-';
  };

  // Get organization name
  const getOrganizationName = (orgId?: number | null): string => {
    if (!orgId) return '-';
    const org = organizations.find((o) => o.id === orgId);
    return org?.name || '-';
  };

  const filteredOrgs = useMemo(() => {
    if (!orgSearch.trim()) return organizations;
    const q = orgSearch.toLowerCase();
    return organizations.filter((o) => (o.name || '').toLowerCase().includes(q));
  }, [organizations, orgSearch]);

  const dealSourceOptions = ['Direct', 'Divert', 'Planner', 'Reference', 'TBS'];
  const statusOptions = [
    { value: 'IN_PROGRESS', label: 'Open' },
    { value: 'WON', label: 'Won' },
    { value: 'LOST', label: 'Lost' },
  ];

  const filteredSources = useMemo(() => {
    if (!sourceSearch.trim()) return dealSourceOptions;
    const q = sourceSearch.toLowerCase();
    return dealSourceOptions.filter((s) => s.toLowerCase().includes(q));
  }, [sourceSearch]);

  const filteredStatuses = useMemo(() => {
    if (!statusSearch.trim()) return statusOptions;
    const q = statusSearch.toLowerCase();
    return statusOptions.filter((s) => s.label.toLowerCase().includes(q) || s.value.toLowerCase().includes(q));
  }, [statusSearch]);

  const sourceLabel = useMemo(() => {
    if (selectedSource.length === 0) return 'All Deal Sources';
    return selectedSource.join(', ');
  }, [selectedSource]);

  const statusLabel = useMemo(() => {
    if (selectedStatus.length === 0) return 'All Status';
    return selectedStatus.map(s => {
      const option = statusOptions.find(o => o.value === s);
      return option ? option.label : s;
    }).join(', ');
  }, [selectedStatus]);

  const toggleOrgSelection = (id: number) => {
    setSelectedOrgIds((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  };

  const toggleSourceSelection = (source: string) => {
    setSelectedSource((prev) => (prev.includes(source) ? prev.filter((v) => v !== source) : [...prev, source]));
  };

  const toggleStatusSelection = (status: string) => {
    setSelectedStatus((prev) => (prev.includes(status) ? prev.filter((v) => v !== status) : [...prev, status]));
  };

  useEffect(() => {
    const handleClickAway = (e: MouseEvent) => {
      const target = e.target as Node;
      if (orgMenuRef.current && !orgMenuRef.current.contains(target)) {
        setOrgMenuOpen(false);
      }
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(target)) {
        setSourceMenuOpen(false);
      }
      if (statusMenuRef.current && !statusMenuRef.current.contains(target)) {
        setStatusMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickAway);
    return () => document.removeEventListener('mousedown', handleClickAway);
  }, []);

  const formatDateForInput = (dateStr: string): string => {
    // Convert DD/MM/YYYY to YYYY-MM-DD for input
    const parts = dateStr.split('/');
    if (parts.length === 3) {
      const [dd, mm, yyyy] = parts;
      return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
    return dateStr;
  };

  const formatDateForDisplay = (dateStr: string): string => {
    // Convert YYYY-MM-DD to DD/MM/YYYY for display
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      const [yyyy, mm, dd] = parts;
      return `${dd}/${mm}/${yyyy}`;
    }
    return dateStr;
  };

  const handleDateFromChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (value) {
      setDateFrom(formatDateForDisplay(value));
    } else {
      setDateFrom('');
    }
  };

  const handleDateToChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (value) {
      setDateTo(formatDateForDisplay(value));
    } else {
      setDateTo('');
    }
  };

  if (loading) {
    return (
      <div className="deal-source-report-page">
        <div className="deal-source-report-loading">Loading...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="deal-source-report-page">
        <div className="deal-source-report-error">{error}</div>
      </div>
    );
  }

  return (
    <div className="deal-source-report-page">
      <header className="deal-source-report-header">
        <h1 style={{ color: '#be185d' }}>Deal Source Report</h1>
      </header>

      {/* Filters Section */}
      <div className="deal-source-filters">
        <div className="deal-source-filter-row">
          <div className="deal-source-filter-group" ref={sourceMenuRef}>
            <label>Deal Source:</label>
            <button
              type="button"
              className="deal-source-org-button"
              onClick={() => setSourceMenuOpen((v) => !v)}
            >
              {sourceLabel}
              <span className="caret">▾</span>
            </button>
            {sourceMenuOpen && (
              <div className="deal-source-org-menu">
                <div className="deal-source-org-menu-header">
                  <span>All Deal Sources</span>
                  {selectedSource.length > 0 && (
                    <button type="button" onClick={() => setSelectedSource([])}>
                      Clear
                    </button>
                  )}
                </div>
                <div className="deal-source-org-menu-list">
                  <input
                    type="text"
                    className="deal-source-org-search"
                    placeholder="Search sources"
                    value={sourceSearch}
                    onChange={(e) => setSourceSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className={`deal-source-org-option${selectedSource.length === 0 ? ' selected' : ''}`}
                    onClick={() => setSelectedSource([])}
                  >
                    All Deal Sources
                  </button>
                  {filteredSources.map((source) => (
                    <button
                      key={source}
                      type="button"
                      className={`deal-source-org-option${selectedSource.includes(source) ? ' selected' : ''}`}
                      onClick={() => toggleSourceSelection(source)}
                    >
                      {source}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="deal-source-filter-group" ref={statusMenuRef}>
            <label>Status:</label>
            <button
              type="button"
              className="deal-source-org-button"
              onClick={() => setStatusMenuOpen((v) => !v)}
            >
              {statusLabel}
              <span className="caret">▾</span>
            </button>
            {statusMenuOpen && (
              <div className="deal-source-org-menu">
                <div className="deal-source-org-menu-header">
                  <span>All Status</span>
                  {selectedStatus.length > 0 && (
                    <button type="button" onClick={() => setSelectedStatus([])}>
                      Clear
                    </button>
                  )}
                </div>
                <div className="deal-source-org-menu-list">
                  <input
                    type="text"
                    className="deal-source-org-search"
                    placeholder="Search status"
                    value={statusSearch}
                    onChange={(e) => setStatusSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className={`deal-source-org-option${selectedStatus.length === 0 ? ' selected' : ''}`}
                    onClick={() => setSelectedStatus([])}
                  >
                    All Status
                  </button>
                  {filteredStatuses.map((status) => (
                    <button
                      key={status.value}
                      type="button"
                      className={`deal-source-org-option${selectedStatus.includes(status.value) ? ' selected' : ''}`}
                      onClick={() => toggleStatusSelection(status.value)}
                    >
                      {status.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="deal-source-filter-group">
            <label>Date Range:</label>
            <div className="deal-source-date-inputs">
              <input
                type="date"
                value={dateFrom ? formatDateForInput(dateFrom) : ''}
                onChange={handleDateFromChange}
                className="deal-source-date-input"
              />
              <span>to</span>
              <input
                type="date"
                value={dateTo ? formatDateForInput(dateTo) : ''}
                onChange={handleDateToChange}
                className="deal-source-date-input"
              />
            </div>
          </div>

          <div className="deal-source-filter-group" ref={orgMenuRef}>
            <label>Organization:</label>
            <button
              type="button"
              className="deal-source-org-button"
              onClick={() => setOrgMenuOpen(!orgMenuOpen)}
            >
              {selectedOrgIds.length === 0
                ? 'All Organizations'
                : `${selectedOrgIds.length} selected`}
              <span className="caret">▾</span>
            </button>
            {orgMenuOpen && (
              <div className="deal-source-org-menu">
                <div className="deal-source-org-menu-header">
                  <span>All Organizations</span>
                  {selectedOrgIds.length > 0 && (
                    <button type="button" onClick={() => setSelectedOrgIds([])}>
                      Clear
                    </button>
                  )}
                </div>
                <div className="deal-source-org-menu-list">
                  <input
                    type="text"
                    className="deal-source-org-search"
                    placeholder="Search organizations"
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                  />
                  <button
                    type="button"
                    className={`deal-source-org-option${selectedOrgIds.length === 0 ? ' selected' : ''}`}
                    onClick={() => setSelectedOrgIds([])}
                  >
                    All Organizations
                  </button>
                  {filteredOrgs.map((org) => (
                    <button
                      key={org.id}
                      type="button"
                      className={`deal-source-org-option${selectedOrgIds.includes(org.id) ? ' selected' : ''}`}
                      onClick={() => toggleOrgSelection(org.id)}
                    >
                      {org.name || `Org #${org.id}`}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Organization Dots */}
        {selectedOrgIds.length > 0 && (
          <div className="deal-source-org-dots">
            {selectedOrgIds.map((orgId) => {
              const org = organizations.find((o) => o.id === orgId);
              const color = colorByOrg.get(orgId) || chartPalette[0];
              return (
                <div key={orgId} className="deal-source-org-dot">
                  <div className="deal-source-org-dot-color" style={{ backgroundColor: color }} />
                  <span>{org?.name || `Org #${orgId}`}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Chart Section */}
      <div className="deal-source-chart-section">
        <div className="deal-source-chart-header">
          <h2>Deal Source Distribution</h2>
          {selectedOrgIds.length > 0 && (
            <div className="deal-source-chart-org-legend">
              {selectedOrgIds.map((orgId) => {
                const org = organizations.find((o) => o.id === orgId);
                const color = colorByOrg.get(orgId) || chartPalette[0];
                return (
                  <div key={orgId} className="deal-source-org-dot">
                    <div className="deal-source-org-dot-color" style={{ backgroundColor: color }} />
                    <span>{org?.name || `Org #${orgId}`}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="deal-source-chart-views">
            <button
              type="button"
              className={`deal-source-view-btn${chartView === 'vertical' ? ' active' : ''}`}
              onClick={() => setChartView('vertical')}
              title="Vertical Bar Chart"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <rect x="3" y="8" width="3" height="8" fill="currentColor" />
                <rect x="8" y="5" width="3" height="11" fill="currentColor" />
                <rect x="13" y="2" width="3" height="14" fill="currentColor" />
              </svg>
            </button>
            <button
              type="button"
              className={`deal-source-view-btn${chartView === 'horizontal' ? ' active' : ''}`}
              onClick={() => setChartView('horizontal')}
              title="Horizontal Bar Chart"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <rect x="2" y="3" width="8" height="3" fill="currentColor" />
                <rect x="2" y="8" width="11" height="3" fill="currentColor" />
                <rect x="2" y="13" width="14" height="3" fill="currentColor" />
              </svg>
            </button>
            <button
              type="button"
              className={`deal-source-view-btn${chartView === 'pie' ? ' active' : ''}`}
              onClick={() => setChartView('pie')}
              title="Pie Chart"
            >
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="2" />
                <path d="M10 2 L10 10 L18 10 A8 8 0 0 0 10 2 Z" fill="currentColor" />
              </svg>
            </button>
          </div>
        </div>

        <div className="deal-source-chart-container">
          {chartView === 'pie' ? (
            <div className="deal-source-pie-chart">
              <div className="deal-source-pie-visual">
                {(() => {
                  const total = pieSlices.reduce((sum, slice) => sum + slice.value, 0);
                  if (total === 0) {
                    return <div className="deal-source-pie-empty">No data</div>;
                  }
                  let current = 0;
                  const parts: string[] = [];
                  pieSlices.forEach((slice) => {
                    const angle = (slice.value / total) * 360;
                    const next = current + angle;
                    // Highlight selected slice with darker color
                    const color = selectedSource.length > 0 && selectedSource.includes(slice.key)
                      ? '#64748b' 
                      : slice.color;
                    parts.push(`${color} ${current}deg ${next}deg`);
                    current = next;
                  });
                  const gradient = `conic-gradient(${parts.join(', ')})`;
                  return (
                    <div 
                      className="deal-source-pie-circle" 
                      style={{ 
                        backgroundImage: gradient,
                        cursor: 'pointer'
                      }}
                      onClick={() => {
                        // Clicking on pie chart resets filter
                        if (selectedSource.length > 0) {
                          setSelectedSource([]);
                        }
                      }}
                      title="Click to show all sources"
                    />
                  );
                })()}
              </div>
              <div className="deal-source-pie-legend">
                {pieSlices.map((slice) => {
                  const total = pieSlices.reduce((sum, s) => sum + s.value, 0);
                  const percent = total ? Math.round((slice.value / total) * 100) : 0;
                  const isSelected = selectedSource.includes(slice.key);
                  return (
                    <div 
                      key={slice.key} 
                      className="deal-source-pie-legend-item"
                      style={{ 
                        cursor: 'pointer',
                        opacity: selectedSource.length > 0 && !isSelected ? 0.4 : 1
                      }}
                      onClick={() => {
                        toggleSourceSelection(slice.key);
                      }}
                      title={`${slice.label}: ${slice.value} (${percent}%) - Click to filter`}
                    >
                      <div 
                        className="deal-source-pie-legend-dot" 
                        style={{ 
                          backgroundColor: slice.color,
                          border: isSelected ? '2px solid #2563eb' : 'none'
                        }} 
                      />
                      <div className="deal-source-pie-legend-content">
                        <div className="deal-source-pie-legend-label">{slice.label}</div>
                        <div className="deal-source-pie-legend-value">{slice.value} ({percent}%)</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : chartView === 'horizontal' ? (
            <div className="deal-source-horizontal-chart">
              <div className="deal-source-horizontal-bars">
                {(selectedSource.length > 0
                  ? dealSourceCategories.filter((cat) => selectedSource.includes(cat.key))
                  : dealSourceCategories
                ).map((cat) => {
                  const orgIdsForStack =
                    selectedOrgIds.length > 0
                      ? selectedOrgIds
                      : orgEntries.map((o) => o.id);
                  const perOrgValues = orgIdsForStack.map((orgId) => {
                    const series = seriesByOrgId.get(orgId);
                    return series ? series.values[cat.key] || 0 : 0;
                  });
                  const totalForCat = perOrgValues.reduce((sum, v) => sum + v, 0);
                  const width =
                    maxTotal > 0 && totalForCat > 0
                      ? (totalForCat / maxTotal) * 100
                      : 0;
                  const shouldShowBar = totalForCat > 0 && maxTotal > 0;

                  return (
                    <div key={cat.key} className="deal-source-horizontal-bar-row">
                      <div className="deal-source-horizontal-bar-label">{cat.label}</div>
                      <div className="deal-source-horizontal-bar-container">
                        {shouldShowBar ? (
                          <div
                            className="deal-source-horizontal-bar-simple"
                            style={{
                              width: `${width}%`,
                              display: 'flex',
                              cursor: 'pointer',
                              overflow: 'hidden',
                            }}
                            title={`${cat.label}: ${formatCount(totalForCat)} - Click to filter`}
                            onClick={() => {
                              toggleSourceSelection(cat.key);
                            }}
                          >
                            {perOrgValues.map((value, idx) => {
                              if (value <= 0 || totalForCat <= 0) return null;
                              const orgId = orgIdsForStack[idx];
                              const color =
                                colorByOrg.get(orgId) || chartPalette[idx % chartPalette.length];
                              const segmentWidth = (value / totalForCat) * 100;
                              return (
                                <div
                                  key={`${cat.key}-${orgId}`}
                                  style={{
                                    width: `${segmentWidth}%`,
                                    backgroundColor: color,
                                  }}
                                />
                              );
                            })}
                          </div>
                        ) : null}
                        <div className="deal-source-horizontal-bar-value">{formatCount(totalForCat)}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="deal-source-vertical-chart">
              <div className="deal-source-chart-wrapper">
                <div className="deal-source-y-axis">
                  <div className="deal-source-y-axis-label"></div>
                  <div className="deal-source-y-axis-ticks">
                    {ticks.map((tick) => (
                      <div key={tick} className="deal-source-y-axis-tick">
                        <span></span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="deal-source-chart-area">
                  <div className="deal-source-chart-plot">
                    <div className="deal-source-chart-grid">
                      {gridTicks.map((tick) => (
                        <div key={tick} className="deal-source-chart-grid-line" />
                      ))}
                    </div>
                    <div className="deal-source-chart-bars">
                      {(selectedSource.length > 0
                        ? dealSourceCategories.filter((cat) => selectedSource.includes(cat.key))
                        : dealSourceCategories
                      ).map((cat) => {
                        const orgIdsForStack =
                          selectedOrgIds.length > 0
                            ? selectedOrgIds
                            : orgEntries.map((o) => o.id);
                        const perOrgValues = orgIdsForStack.map((orgId) => {
                          const series = seriesByOrgId.get(orgId);
                          return series ? series.values[cat.key] || 0 : 0;
                        });
                        const totalForCat = perOrgValues.reduce((sum, v) => sum + v, 0);
                        const shouldShowBar = totalForCat > 0 && maxTotal > 0;
                        const totalHeight = shouldShowBar
                          ? (totalForCat / maxTotal) * 100
                          : 0;

                        return (
                          <div key={cat.key} className="deal-source-chart-bar">
                            {shouldShowBar ? (
                              <div
                                className="deal-source-chart-bar-simple"
                                style={{
                                  height: `${totalHeight}%`,
                                  display: 'flex',
                                  flexDirection: 'column-reverse',
                                  cursor: 'pointer',
                                  overflow: 'hidden',
                                }}
                                title={`${cat.label}: ${formatCount(totalForCat)} - Click to filter`}
                                onClick={() => {
                                  toggleSourceSelection(cat.key);
                                }}
                              >
                                {perOrgValues.map((value, idx) => {
                                  if (value <= 0 || totalForCat <= 0) return null;
                                  const orgId = orgIdsForStack[idx];
                                  const color =
                                    colorByOrg.get(orgId) || chartPalette[idx % chartPalette.length];
                                  const segHeight = (value / totalForCat) * 100;
                                  return (
                                    <div
                                      key={`${cat.key}-${orgId}`}
                                      style={{
                                        height: `${segHeight}%`,
                                        backgroundColor: color,
                                      }}
                                    />
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                    <div className="deal-source-chart-x-axis">
                      <div className="deal-source-chart-x-axis-line" />
                    </div>
                  </div>
                  <div className="deal-source-chart-labels">
                    {(selectedSource.length > 0
                      ? dealSourceCategories.filter(cat => selectedSource.includes(cat.key))
                      : dealSourceCategories
                    ).map((cat) => {
                      const totalForCat = simpleBarData[cat.key] || 0;
                      const isSelected = selectedSource.includes(cat.key);
                      return (
                        <div 
                          key={cat.key} 
                          className="deal-source-chart-label"
                          style={{ 
                            cursor: 'pointer',
                            opacity: selectedSource.length > 0 && !isSelected ? 0.4 : 1
                          }}
                          onClick={() => {
                            toggleSourceSelection(cat.key);
                          }}
                          title={`${cat.label}: ${formatCount(totalForCat)} - Click to filter`}
                        >
                          <span className="deal-source-chart-label-text">{cat.label}</span>
                          <span className="deal-source-chart-label-count">{formatCount(totalForCat)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Deal Summary Table */}
      <div className="deal-source-table-section">
        <h2 className="deal-source-table-title">Deal Summary</h2>
        <div className="deal-source-table-wrapper">
          <table className="deal-source-table">
            <thead>
              <tr className="deal-source-table-header-row">
                <th className="deal-source-table-header">Deal Name</th>
                <th className="deal-source-table-header">Instagram ID</th>
                <th className="deal-source-table-header">Deal Value</th>
                <th className="deal-source-table-header">Source</th>
                <th className="deal-source-table-header">Organization</th>
                <th className="deal-source-table-header">Wedding Date</th>
                <th className="deal-source-table-header">Wedding Venue</th>
                <th className="deal-source-table-header">Phone</th>
                <th className="deal-source-table-header">Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredDeals.length === 0 ? (
                <tr>
                  <td colSpan={9} className="deal-source-table-empty">
                    No deals found
                  </td>
                </tr>
              ) : (
                filteredDeals.map((deal) => (
                  <tr key={deal.id} className="deal-source-table-row">
                    <td className="deal-source-table-cell">{deal.name || '-'}</td>
                    <td className="deal-source-table-cell">{getPersonInstagramId(deal.personId)}</td>
                    <td className="deal-source-table-cell">{formatCurrency(deal.value || 0)}</td>
                    <td className="deal-source-table-cell">{deal.source || 'Direct'}</td>
                    <td className="deal-source-table-cell">{getOrganizationName(deal.organizationId)}</td>
                    <td className="deal-source-table-cell">{formatDate(deal.eventDate)}</td>
                    <td className="deal-source-table-cell">{deal.venue || '-'}</td>
                    <td className="deal-source-table-cell">{deal.phoneNumber || '-'}</td>
                    <td className="deal-source-table-cell">
                      {deal.status === 'WON' ? (
                        <span className="deal-status-badge deal-status-won">Won</span>
                      ) : deal.status === 'LOST' ? (
                        <span className="deal-status-badge deal-status-lost">Lost</span>
                      ) : (
                        <span className="deal-status-badge deal-status-open">Open</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

