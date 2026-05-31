import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { targetsApi } from '../services/targets';
import { usersApi } from '../services/users';
import type {
  DashboardResponse,
  FiltersResponse,
  TargetCategory,
  TimePreset,
  CategoryTable,
  DealSummary,
  TargetRow,
  SalesUserWithOrganizations,
  TargetResponse,
  CategoryMonthlyBreakdownResponse,
} from '../types/target';
import { TARGET_CATEGORY_LABELS, TARGET_CATEGORY_ORDER } from '../types/target';
import type { User } from '../types/user';
import './Targets.css';
import { getStoredUser } from '../utils/authToken';
import SetTargetModal from '../components/SetTargetModal';
import EditTargetModal from '../components/EditTargetModal';
import Loader from '../components/Loader';

type ViewMode = 'USERS' | 'MONTHLY_TOTALS' | 'MONTHLY_GRID';
type TargetLayer = 'SALES' | 'PRESALES';

const VIEW_MODE_OPTIONS: Array<{
  value: ViewMode;
  label: string;
  requiresBreakdown: boolean;
}> = [
  { value: 'USERS', label: 'Users', requiresBreakdown: false },
  { value: 'MONTHLY_TOTALS', label: 'Monthly Totals', requiresBreakdown: true },
  { value: 'MONTHLY_GRID', label: 'Monthly Grid', requiresBreakdown: true },
];

const UsersIcon = () => (
  <svg
    viewBox="0 0 24 24"
    role="img"
    aria-hidden="true"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="8" cy="8" r="3" />
    <circle cx="16" cy="8" r="3" />
    <path d="M4 18c0-2.21 1.79-4 4-4h0c2.21 0 4 1.79 4 4" />
    <path d="M12 18c0-2.21 1.79-4 4-4h0c2.21 0 4 1.79 4 4" />
  </svg>
);

const TotalsIcon = () => (
  <svg
    viewBox="0 0 24 24"
    role="img"
    aria-hidden="true"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
  >
    <path d="M5 19V9" />
    <path d="M10 19V5" />
    <path d="M15 19v-7" />
    <path d="M20 19v-4" />
  </svg>
);

const GridIcon = () => (
  <svg
    viewBox="0 0 24 24"
    role="img"
    aria-hidden="true"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="4" y="4" width="6" height="6" rx="1" />
    <rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" />
    <rect x="14" y="14" width="6" height="6" rx="1" />
  </svg>
);

const VIEW_MODE_ICONS: Record<ViewMode, () => JSX.Element> = {
  USERS: UsersIcon,
  MONTHLY_TOTALS: TotalsIcon,
  MONTHLY_GRID: GridIcon,
};

const HIDDEN_TIME_PRESETS: TimePreset[] = ['NEXT_MONTH'];

// Helper groups for deciding which presets are "single month" vs
// "multi-month" when choosing the default view for Pre-Sales.
const SINGLE_MONTH_PRESETS: TimePreset[] = ['THIS_MONTH', 'PREVIOUS_MONTH', 'CUSTOM_MONTH'];
const MULTI_MONTH_PRESETS: TimePreset[] = [
  'THIS_QUARTER',
  'HALF_YEAR',
  'THIS_YEAR',
  'CUSTOM_RANGE',
  'ALL_MONTHS_FOR_CATEGORY',
];

interface DashboardFilterParams {
  timePreset: TimePreset;
  category?: TargetCategory;
  month?: number;
  year?: number;
  fromMonth?: number;
  fromYear?: number;
  toMonth?: number;
  toYear?: number;
}

// Unused function - kept for potential future use
// const formatMonthLabel = (month: number, year: number): string => {
//   return new Intl.DateTimeFormat('en-US', {
//     month: 'long',
//     year: 'numeric',
//   }).format(new Date(year, month - 1));
// };

const formatMonthName = (month: number): string => {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
  }).format(new Date(2000, month - 1));
};

const formatShortMonth = (month: number): string => {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
  }).format(new Date(2000, month - 1));
};

const isApril2026OrLater = (month: number, year: number): boolean => {
  return year > 2026 || (year === 2026 && month >= 4);
};

const chunkArray = <T,>(items: T[], chunkSize: number): T[][] => {
  if (chunkSize <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
};

const filterRowsByTargetLayer = (rows: TargetRow[], layer: TargetLayer): TargetRow[] => {
  return rows.filter((row) => {
    // If backend hasn't started sending userRole yet, treat such rows as SALES-only
    if (!row.userRole) {
      return layer === 'SALES';
    }
    return row.userRole === layer;
  });
};

export default function Targets() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<DashboardResponse | null>(null);
  const [filtersMeta, setFiltersMeta] = useState<FiltersResponse | null>(null);
  const [isSetTargetModalOpen, setIsSetTargetModalOpen] = useState(false);
  const [isEditTargetModalOpen, setIsEditTargetModalOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<TargetResponse | null>(null);
  const [salesUsers, setSalesUsers] = useState<SalesUserWithOrganizations[]>([]);
  const [preSalesUsers, setPreSalesUsers] = useState<User[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('USERS');
  const [targetLayer, setTargetLayer] = useState<TargetLayer>('SALES');
  const [hasUserChangedViewMode, setHasUserChangedViewMode] = useState(false);
  const [categoryBreakdownCache, setCategoryBreakdownCache] = useState<Record<string, CategoryMonthlyBreakdownResponse>>({});
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  
  // Filter state
  const [selectedCategory, setSelectedCategory] = useState<TargetCategory | 'all'>('all');
  const [selectedTimePreset, setSelectedTimePreset] = useState<TimePreset>('THIS_MONTH');
  const [customMonth, setCustomMonth] = useState<number>(new Date().getMonth() + 1);
  const [customYear, setCustomYear] = useState<number>(new Date().getFullYear());
  const [fromMonth, setFromMonth] = useState<number>(1);
  const [fromYear, setFromYear] = useState<number>(new Date().getFullYear());
  const [toMonth, setToMonth] = useState<number>(12);
  const [toYear, setToYear] = useState<number>(new Date().getFullYear());

  const user = getStoredUser();
  const userRole = user?.role;
  const isAdmin = userRole === 'ADMIN';
  const isSales = userRole === 'SALES';
  const isPreSales = userRole === 'PRESALES';
  const isCategoryManager = userRole === 'CATEGORY_MANAGER';

  // Auto-derived category for a category manager, based on which Sales users report
  // to them and which category tables those Sales users appear in.
  const [autoCategoryForCategoryManager, setAutoCategoryForCategoryManager] =
    useState<TargetCategory | null>(null);
  // Auto-derived category for a Sales user, based on where they have targets.
  const [autoCategoryForSales, setAutoCategoryForSales] =
    useState<TargetCategory | null>(null);
  // Auto-derived category for a Pre-Sales user, based on where they have targets.
  const [autoCategoryForPreSales, setAutoCategoryForPreSales] =
    useState<TargetCategory | null>(null);

  /**
   * For category managers, the backend can optionally restrict the dashboard to a single
   * category via `dashboardData.filters.category`. When this happens we treat that category
   * as fixed:
   * - Only that category table is shown.
   * - The Category filter dropdown is locked to that category.
   * - The "All Users" selector is automatically scoped to users within that category
   *   (via `filteredCategoryTables` further down).
   */
  const restrictedCategoryForCategoryManager: TargetCategory | null =
    isCategoryManager && !isAdmin
      ? autoCategoryForCategoryManager || (dashboardData?.filters?.category ?? null)
      : null;

  const restrictedCategoryForSales: TargetCategory | null =
    isSales && !isAdmin ? autoCategoryForSales : null;

  const restrictedCategoryForPreSales: TargetCategory | null =
    isPreSales && !isAdmin ? autoCategoryForPreSales : null;

  const categoryOrder: TargetCategory[] = [...TARGET_CATEGORY_ORDER];

  // When viewing the Pre-Sales layer we currently only support the
  // Photography category. Force the effective category to PHOTOGRAPHY
  // so that filters, tables, and breakdowns all stay aligned.
  //
  // For all other cases, when a category manager, sales, or pre-sales
  // user has a derived / backend-enforced category, always use that in
  // place of the user-selectable category state.
  const effectiveSelectedCategory: TargetCategory | 'all' =
    targetLayer === 'PRESALES'
      ? 'PHOTOGRAPHY'
      : restrictedCategoryForCategoryManager ??
        restrictedCategoryForSales ??
        restrictedCategoryForPreSales ??
        selectedCategory;

  const availableTimePresets = useMemo(
    () => filtersMeta?.presets.filter((preset) => !HIDDEN_TIME_PRESETS.includes(preset.code)) ?? [],
    [filtersMeta],
  );

  const filterParams = useMemo<DashboardFilterParams>(() => {
    const params: DashboardFilterParams = {
      timePreset: selectedTimePreset,
    };

    if (effectiveSelectedCategory !== 'all') {
      params.category = effectiveSelectedCategory;
    }

    if (selectedTimePreset === 'CUSTOM_MONTH') {
      params.month = customMonth;
      params.year = customYear;
    } else if (selectedTimePreset === 'CUSTOM_RANGE') {
      params.fromMonth = fromMonth;
      params.fromYear = fromYear;
      params.toMonth = toMonth;
      params.toYear = toYear;
    }

    return params;
  }, [
    selectedTimePreset,
    effectiveSelectedCategory,
    customMonth,
    customYear,
    fromMonth,
    fromYear,
    toMonth,
    toYear,
  ]);

  const hasCategorySelected = effectiveSelectedCategory !== 'all';
  // When a category is selected, always show breakdown (all months with targets); no time filter needed
  const canUseCategoryBreakdown = hasCategorySelected;
  const isCategoryOnlyMode = hasCategorySelected;

  // Show Year dropdown only when time preset explicitly needs it (Custom month/range). For "This month", "Prev month", etc., year is implicit.
  const showCategoryBreakdownYear =
    hasCategorySelected &&
    (selectedTimePreset === 'CUSTOM_MONTH' || selectedTimePreset === 'CUSTOM_RANGE');

  // Category breakdown: when category selected, call API. Use customYear only when user is shown the year dropdown; otherwise use current year.
  const categoryBreakdownParams = useMemo(() => {
    if (!canUseCategoryBreakdown || !filterParams.category) return null;
    const year = showCategoryBreakdownYear ? customYear : new Date().getFullYear();
    return {
      category: filterParams.category as TargetCategory,
      year,
    };
  }, [canUseCategoryBreakdown, filterParams.category, customYear, showCategoryBreakdownYear]);
  const categoryBreakdownCacheKey = categoryBreakdownParams ? JSON.stringify(categoryBreakdownParams) : null;
  const categoryBreakdownData: CategoryMonthlyBreakdownResponse | null = categoryBreakdownCacheKey
    ? categoryBreakdownCache[categoryBreakdownCacheKey] || null
    : null;

  useEffect(() => {
    loadFilters();
    loadSalesUsers();
    loadPreSalesUsers();
  }, []);

  useEffect(() => {
    if (filtersMeta) {
      loadDashboard();
    }
  }, [filterParams, filtersMeta]);

  useEffect(() => {
    // Navigate to the per‑user breakdown page when a user is selected from the
    // "All Users" dropdown. Access rules:
    // - ADMIN & CATEGORY_MANAGER: can open any user they can see.
    // - SALES: can open their own Sales detail page and Pre‑Sales users under them.
    // - PRESALES: can open their own Pre‑Sales detail page.
    if (!selectedUserId || selectedUserId === '') {
      return;
    }

    const canNavigate = isAdmin || isCategoryManager || isSales || isPreSales;
    if (!canNavigate) {
      return;
    }

    if (targetLayer === 'SALES') {
      navigate(`/targets/users/${selectedUserId}`);
    } else if (targetLayer === 'PRESALES') {
      navigate(`/targets/pre-sales/${selectedUserId}`);
    }
  }, [selectedUserId, targetLayer, navigate, isAdmin, isCategoryManager, isSales, isPreSales]);

  useEffect(() => {
    // Reset selected user when switching between Sales and Pre-Sales
    setSelectedUserId('');
  }, [targetLayer]);

  // When switching to the Pre-Sales layer, default the visible category
  // to Photography so that the Category dropdown shows "Photography"
  // instead of "All Categories". When switching back to Sales, fall
  // back to "all" so the normal multi-category behavior is restored.
  useEffect(() => {
    if (targetLayer === 'PRESALES') {
      setSelectedCategory('PHOTOGRAPHY');
    } else if (targetLayer === 'SALES') {
      setSelectedCategory('all');
    }
  }, [targetLayer]);

  useEffect(() => {
    if (HIDDEN_TIME_PRESETS.includes(selectedTimePreset)) {
      setSelectedTimePreset('THIS_MONTH');
    }
  }, [selectedTimePreset]);

  // When the time preset or target layer changes, clear any manual view
  // mode override so that the automatic defaults for that combination
  // can apply again.
  useEffect(() => {
    setHasUserChangedViewMode(false);
  }, [selectedTimePreset, targetLayer]);

  // For the Pre-Sales layer, choose the default view mode based on the
  // selected time preset:
  // - Single-month presets (This month, Previous month, Selected month)
  //   → show the per-user "Users" table.
  // - Multi-month presets (This quarter, Half yearly, This year, Custom range)
  //   → show the Monthly Grid so that each month has its own table.
  useEffect(() => {
    if (targetLayer !== 'PRESALES') return;
    if (hasUserChangedViewMode) return;

    if (MULTI_MONTH_PRESETS.includes(selectedTimePreset)) {
      if (canUseCategoryBreakdown && viewMode !== 'MONTHLY_GRID') {
        setViewMode('MONTHLY_GRID');
      }
    } else if (SINGLE_MONTH_PRESETS.includes(selectedTimePreset)) {
      if (viewMode !== 'USERS') {
        setViewMode('USERS');
      }
    }
  }, [targetLayer, selectedTimePreset, canUseCategoryBreakdown, viewMode, hasUserChangedViewMode]);

  useEffect(() => {
    if (!canUseCategoryBreakdown && viewMode !== 'USERS') {
      setViewMode('USERS');
    }
  }, [canUseCategoryBreakdown, viewMode]);

  // When user switches to a category on the Sales layer, show all months
  // in grid by default. For the Pre-Sales layer we keep the default
  // "Users" view so that the per-user table is shown first.
  const prevCategoryRef = useRef<TargetCategory | 'all'>(effectiveSelectedCategory);
  useEffect(() => {
    const prev = prevCategoryRef.current;
    prevCategoryRef.current = effectiveSelectedCategory;
    if (targetLayer === 'SALES' && prev === 'all' && effectiveSelectedCategory !== 'all') {
      setViewMode('MONTHLY_GRID');
    }
  }, [effectiveSelectedCategory, targetLayer]);

  useEffect(() => {
    if (viewMode === 'USERS') {
      setBreakdownError(null);
    }
  }, [viewMode]);

  // For Pre-Sales users, always stay on the Pre-Sales layer.
  useEffect(() => {
    if (isPreSales && !isAdmin && targetLayer !== 'PRESALES') {
      setTargetLayer('PRESALES');
    }
  }, [isPreSales, isAdmin, targetLayer]);

  useEffect(() => {
    if (!categoryBreakdownParams || !categoryBreakdownCacheKey) {
      setBreakdownLoading(false);
      return;
    }

    if (categoryBreakdownCache[categoryBreakdownCacheKey]) {
      return;
    }

    let isCancelled = false;
    setBreakdownLoading(true);
    setBreakdownError(null);

    const typedParams = {
      ...categoryBreakdownParams,
      category: categoryBreakdownParams.category as TargetCategory,
    };

    targetsApi
      .getCategoryBreakdown(typedParams)
      .then((data) => {
        if (isCancelled) return;
        setCategoryBreakdownCache((prev) => ({
          ...prev,
          [categoryBreakdownCacheKey]: data,
        }));
      })
      .catch((err: any) => {
        if (isCancelled) return;
        console.error('Failed to load category breakdown', err);
        setBreakdownError(err?.response?.data?.message || err?.message || 'Failed to load category breakdown.');
      })
      .finally(() => {
        if (!isCancelled) {
          setBreakdownLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [categoryBreakdownParams, categoryBreakdownCacheKey, categoryBreakdownCache, viewMode]);

  const loadFilters = async () => {
    try {
      const data = await targetsApi.getFilters();
      setFiltersMeta(data);
      // Set default year to current year
      const currentYear = new Date().getFullYear();
      setCustomYear(currentYear);
      setFromYear(currentYear);
      setToYear(currentYear);
    } catch (err: any) {
      console.error('Failed to load filters', err);
      setError(err?.response?.data?.message || err?.message || 'Failed to load filters.');
    }
  };

  const loadSalesUsers = async () => {
    try {
      const users = await targetsApi.getSalesUsers();
      // Backend may send an isAccessibleForTargets flag; when present, use it to
      // restrict the list, otherwise include all users for backwards compatibility.
      const filtered = users.filter((u: any) => {
        const flag = (u as any)?.isAccessibleForTargets;
        return flag === undefined || !!flag;
      });
      setSalesUsers(filtered);
    } catch (err: any) {
      console.error('🔴 Failed to load sales users from targets API:', {
        error: err,
        status: err?.response?.status,
        message: err?.response?.data?.message || err?.message,
        responseData: err?.response?.data,
      });
      
      // Check if access is denied (403, 401) or if response has success: false
      const isAccessDenied = 
        err?.response?.status === 403 || 
        err?.response?.status === 401 ||
        err?.response?.data?.success === false ||
        err?.response?.data?.message?.toLowerCase().includes('access denied') ||
        err?.response?.data?.message?.toLowerCase().includes('permission');
      
      if (isAccessDenied) {
        console.log('🔵 Access denied to /api/targets/sales-users, trying users API as fallback...');
        try {
          // Fallback: Get all users and filter for sales users
          const allUsers = await usersApi.list();
          const salesUsersFromList: SalesUserWithOrganizations[] = allUsers
            .filter((u: User) => u.role === 'SALES')
            .map((u: User) => ({
              userId: u.id,
              userName: `${u.firstName} ${u.lastName}`.trim() || u.email,
              organizations: [], // Empty organizations array as fallback
            }));
          
          console.log('✅ Using sales users from users API fallback:', salesUsersFromList.length, 'users');
          setSalesUsers(salesUsersFromList);
        } catch (fallbackErr: any) {
          console.error('🔴 Fallback to users API also failed:', fallbackErr);
          // Set empty array so page doesn't break
          setSalesUsers([]);
        }
      } else {
        // For other errors (network, server errors, etc.), set empty array
        console.warn('🔵 Non-permission error, setting empty sales users array');
        setSalesUsers([]);
      }
    }
  };

  const loadPreSalesUsers = async () => {
    try {
      const users = await usersApi.list();
      // Apply isAccessibleForTargets when provided by backend.
      const accessibleUsers = users.filter((u: any) => {
        const flag = (u as any)?.isAccessibleForTargets;
        return flag === undefined || !!flag;
      });
      const presales = accessibleUsers.filter((u) => u.role === 'PRESALES');
      setPreSalesUsers(presales);
      setAllUsers(accessibleUsers);
    } catch (err: any) {
      console.error('Failed to load pre-sales users', err);
    }
  };

  const loadDashboard = async () => {
    if (!filtersMeta) return;
    
    setLoading(true);
    setError(null);
    try {
      const data = await targetsApi.getDashboard(filterParams);
      setDashboardData(data);
    } catch (err: any) {
      console.error('Failed to load dashboard', err);
      setError(err?.response?.data?.message || err?.message || 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (amount: number): string => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const safeNumber = (value?: number | null): number => {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      return 0;
    }
    return value;
  };

  const formatPercent = (value?: number): string => {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      return '0.0%';
    }
    return `${value.toFixed(1)}%`;
  };

  const formatCurrencyOrDash = (value?: number, showDashForZero = false): string => {
    const amount = safeNumber(value);
    if (showDashForZero && amount === 0) {
      return '-';
    }
    return formatCurrency(amount);
  };

  const formatPercentOrDash = (value?: number, showDashForZero = false): string => {
    if ((value === undefined || Number.isNaN(value) || value === 0) && showDashForZero) {
      return '-';
    }
    return formatPercent(value);
  };

  const formatDealCountOrDash = (value?: number | null): string => {
    if (value == null || Number.isNaN(value)) return '—';
    return String(Math.round(value));
  };

  /** Sales-only: show Count when any dashboard month in the current filter is April 2026 or later */
  const showSalesDealCountColumn = useMemo(() => {
    if (!dashboardData?.months?.length) return false;
    return dashboardData.months.some((m) => isApril2026OrLater(m.month, m.year));
  }, [dashboardData?.months]);

  const formatDate = (dateString?: string): string => {
    if (!dateString) return '-';
    try {
      const date = new Date(dateString);
      return new Intl.DateTimeFormat('en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(date);
    } catch {
      return dateString;
    }
  };

  const getCategoryLabel = (category: TargetCategory): string =>
    TARGET_CATEGORY_LABELS[category] ?? category;

  const getSalesRowTotals = (
    rows: TargetRow[],
  ): {
    totalTarget: number;
    achieved: number;
    totalDeals: number;
    incentiveAmount: number;
    preSalesIncentiveAmount: number;
    totalTargetDealCount: number | null;
  } => {
    let targetDealCountSum: number | null = null;
    for (const row of rows) {
      const v = row.targetDealCount;
      if (v != null && !Number.isNaN(v)) {
        targetDealCountSum = (targetDealCountSum ?? 0) + v;
      }
    }
    const base = rows.reduce(
      (acc, row) => ({
        totalTarget: acc.totalTarget + safeNumber(row.totalTarget),
        achieved: acc.achieved + safeNumber(row.achieved),
        totalDeals: acc.totalDeals + safeNumber(row.totalDeals),
        incentiveAmount: acc.incentiveAmount + safeNumber(row.incentiveAmount),
        preSalesIncentiveAmount:
          acc.preSalesIncentiveAmount + safeNumber(row.preSalesIncentiveAmount),
      }),
      { totalTarget: 0, achieved: 0, totalDeals: 0, incentiveAmount: 0, preSalesIncentiveAmount: 0 },
    );
    return { ...base, totalTargetDealCount: targetDealCountSum };
  };

  const getPreSalesRowTotals = (rows: TargetRow[]) => {
    return rows.reduce(
      (acc, row) => ({
        totalTarget: acc.totalTarget + safeNumber(row.totalTarget),
        achieved: acc.achieved + safeNumber(row.achieved),
        incentiveAmount: acc.incentiveAmount + safeNumber(row.incentiveAmount),
        directDeals: acc.directDeals + safeNumber(row.directDeals),
        diversionDeals: acc.diversionDeals + safeNumber(row.diversionDeals),
        totalDeals: acc.totalDeals + safeNumber(row.totalDeals),
      }),
      {
        totalTarget: 0,
        achieved: 0,
        incentiveAmount: 0,
        directDeals: 0,
        diversionDeals: 0,
        totalDeals: 0,
      },
    );
  };

  // Group deals by category (used for the Sales "Won Deals - {category}" tables)
  const dealsByCategory = useMemo((): Partial<Record<TargetCategory, DealSummary[]>> => {
    if (!dashboardData) return {};
    const grouped = {} as Record<TargetCategory, DealSummary[]>;
    TARGET_CATEGORY_ORDER.forEach((k) => {
      grouped[k] = [];
    });
    dashboardData.deals.forEach((deal) => {
      if (grouped[deal.category]) {
        grouped[deal.category].push(deal);
      }
    });
    return grouped;
  }, [dashboardData]);

  // Get category tables from dashboard data.
  // - When category is selected: sum per user for that category (time-period filtered via dashboard months).
  // - When All Categories + multi-month preset (this year/quarter/half/custom): sum per user per category across those months.
  const getCategoryTables = (): CategoryTable[] => {
    // When category is selected: use category breakdown, optionally filtered by time period from dashboard.
    if (categoryBreakdownData && categoryBreakdownParams?.category) {
      const monthsInRange = new Set<string>();
      if (dashboardData?.months?.length) {
        dashboardData.months.forEach((m) => monthsInRange.add(`${m.year}-${m.month}`));
      }
      const monthBlocksToAggregate =
        monthsInRange.size > 0
          ? categoryBreakdownData.months.filter((m) => monthsInRange.has(`${m.year}-${m.month}`))
          : categoryBreakdownData.months;

      const aggregatedUsers = new Map<number, TargetRow>();
      monthBlocksToAggregate.forEach((monthBlock) => {
        monthBlock.users.forEach((userRow) => {
          const existing = aggregatedUsers.get(userRow.userId);
          if (!existing) {
            aggregatedUsers.set(userRow.userId, { ...userRow });
          } else {
            existing.totalTarget = safeNumber(existing.totalTarget) + safeNumber(userRow.totalTarget);
            existing.achieved = safeNumber(existing.achieved) + safeNumber(userRow.achieved);
            existing.totalDeals = safeNumber(existing.totalDeals) + safeNumber(userRow.totalDeals);
            existing.incentiveAmount =
              safeNumber(existing.incentiveAmount) + safeNumber(userRow.incentiveAmount);
            existing.preSalesIncentiveAmount =
              safeNumber(existing.preSalesIncentiveAmount) + safeNumber(userRow.preSalesIncentiveAmount);
            let dcSum: number | null = null;
            const addDc = (v: number | null | undefined) => {
              if (v != null && !Number.isNaN(v)) dcSum = (dcSum ?? 0) + v;
            };
            addDc(existing.targetDealCount);
            addDc(userRow.targetDealCount);
            existing.targetDealCount = dcSum;
          }
        });
      });

      const rows: TargetRow[] = Array.from(aggregatedUsers.values()).map((row) => {
        const totalTarget = safeNumber(row.totalTarget);
        const achieved = safeNumber(row.achieved);
        const achievementPercent = totalTarget > 0 ? (achieved / totalTarget) * 100 : 0;
        return { ...row, totalTarget, achieved, achievementPercent };
      });

      const category = categoryBreakdownParams.category as TargetCategory;
      return [{ category, categoryLabel: getCategoryLabel(category), rows }];
    }

    // No category selected: use dashboard data. If multiple months, aggregate per user per category.
    if (!dashboardData) return [];

    const monthBlocks = dashboardData.months ?? [];
    if (monthBlocks.length === 0) return [];

    const hasAnyRows = monthBlocks[0].categories?.some((c) => c.rows?.length > 0);
    if (!hasAnyRows) return [];

    if (monthBlocks.length === 1) {
      return monthBlocks[0].categories ?? [];
    }

    // Multi-month preset (this year, this quarter, half yearly, custom range): sum per user per category.
    const aggregatedByCategory = new Map<TargetCategory, Map<number, TargetRow>>();

    monthBlocks.forEach((monthBlock) => {
      (monthBlock.categories ?? []).forEach((catTable) => {
        const cat = catTable.category;
        if (!aggregatedByCategory.has(cat)) {
          aggregatedByCategory.set(cat, new Map());
        }
        const userMap = aggregatedByCategory.get(cat)!;
        (catTable.rows ?? []).forEach((userRow) => {
          const existing = userMap.get(userRow.userId);
          if (!existing) {
            userMap.set(userRow.userId, { ...userRow });
          } else {
            existing.totalTarget = safeNumber(existing.totalTarget) + safeNumber(userRow.totalTarget);
            existing.achieved = safeNumber(existing.achieved) + safeNumber(userRow.achieved);
            existing.totalDeals = safeNumber(existing.totalDeals) + safeNumber(userRow.totalDeals);
            existing.incentiveAmount =
              safeNumber(existing.incentiveAmount) + safeNumber(userRow.incentiveAmount);
            existing.preSalesIncentiveAmount =
              safeNumber(existing.preSalesIncentiveAmount) + safeNumber(userRow.preSalesIncentiveAmount);
            let dcSum: number | null = null;
            const addDc = (v: number | null | undefined) => {
              if (v != null && !Number.isNaN(v)) dcSum = (dcSum ?? 0) + v;
            };
            addDc(existing.targetDealCount);
            addDc(userRow.targetDealCount);
            existing.targetDealCount = dcSum;
          }
        });
      });
    });

    return categoryOrder
      .filter((cat) => aggregatedByCategory.has(cat))
      .map((category) => {
        const userMap = aggregatedByCategory.get(category)!;
        const rows: TargetRow[] = Array.from(userMap.values()).map((row) => {
          const totalTarget = safeNumber(row.totalTarget);
          const achieved = safeNumber(row.achieved);
          const achievementPercent = totalTarget > 0 ? (achieved / totalTarget) * 100 : 0;
          return { ...row, totalTarget, achieved, achievementPercent };
        });
        return { category, categoryLabel: getCategoryLabel(category), rows };
      });
  };

  // Get current month and year from dashboard data
  const getCurrentMonthYear = () => {
    if (!dashboardData || dashboardData.months.length === 0) {
      return { month: new Date().getMonth() + 1, year: new Date().getFullYear() };
    }
    const firstMonth = dashboardData.months[0];
    return { month: firstMonth.month, year: firstMonth.year };
  };

  // Handle row click to edit target
  const handleRowClick = async (row: TargetRow, category: TargetCategory) => {
    if (!isAdmin) return; // Only admins can edit
    
    const { month, year } = getCurrentMonthYear();
    
    try {
      // Fetch target records for this category and time period
      const allTargets = await targetsApi.list({
        category,
        month,
        year,
      });

      // Filter by userId client-side (since API doesn't support userId filter)
      const userTargets = allTargets.filter((target) => target.userId === row.userId);

      // If multiple targets exist, we'll edit the first one (or aggregate them)
      // For now, let's edit the first target found
      if (userTargets.length > 0) {
        setEditingTarget(userTargets[0]);
        setIsEditTargetModalOpen(true);
      } else {
        // No target found, show error with a timeout to auto-clear
        const errorMsg = `No target found for ${row.userName} in ${getCategoryLabel(category)} for ${month}/${year}. Please create a new target.`;
        setError(errorMsg);
        setTimeout(() => setError(null), 5000);
      }
    } catch (err: any) {
      console.error('Failed to load target for editing', err);
      setError(err?.response?.data?.message || err?.message || 'Failed to load target for editing.');
    }
  };

  const handleViewModeChange = (mode: ViewMode) => {
    if (mode === viewMode) return;
    if (mode !== 'USERS' && !canUseCategoryBreakdown) return;
    setViewMode(mode);
    setHasUserChangedViewMode(true);
  };

  const categoryTables = getCategoryTables();

  // For User table title: show "Category - Jan" when This month / Previous month is selected.
  const userTableMonthForTitle = useMemo(() => {
    if (selectedTimePreset !== 'THIS_MONTH' && selectedTimePreset !== 'PREVIOUS_MONTH') return null;
    const fromDashboard = dashboardData?.months?.[0];
    if (fromDashboard) return fromDashboard.month;
    const d = new Date();
    if (selectedTimePreset === 'PREVIOUS_MONTH') {
      d.setMonth(d.getMonth() - 1);
    }
    return d.getMonth() + 1;
  }, [selectedTimePreset, dashboardData?.months]);

  // For SALES users, compute the set of pre‑sales user IDs that report to them.
  const managedPreSalesIds = useMemo(() => {
    if (!isSales || !user?.userId) return new Set<number>();
    const ids = preSalesUsers
      .filter((u) => u.managerId === user.userId)
      .map((u) => u.id);
    return new Set<number>(ids);
  }, [isSales, user, preSalesUsers]);

  const filteredCategoryTables = useMemo(() => {
    const applyRowFilters = (rows: TargetRow[]): TargetRow[] => {
      // First filter by Sales vs Pre‑Sales layer
      let result = filterRowsByTargetLayer(rows, targetLayer);

      // Then apply role-based scoping
      if (!isAdmin && isSales && user?.userId) {
        if (targetLayer === 'SALES') {
          // Sales tab: show only the logged‑in sales user
          result = result.filter((row) => row.userId === user.userId);
        } else {
          // Pre‑Sales tab: show only pre‑sales who report to this sales user
          result = result.filter((row) => managedPreSalesIds.has(row.userId));
        }
      }
      if (!isAdmin && isPreSales && user?.userId) {
        // Pre-Sales users always see only their own row
        result = result.filter((row) => row.userId === user.userId);
      }

      return result;
    };

    if (effectiveSelectedCategory === 'all') {
      // Return all categories in order
      return categoryOrder.map((cat) => {
        const table = categoryTables.find((t) => t.category === cat);
        if (!table) {
          return { category: cat, categoryLabel: getCategoryLabel(cat), rows: [] };
        }
        const filteredRows = applyRowFilters(table.rows);
        return { ...table, rows: filteredRows };
      });
    }

    const table = categoryTables.find((t) => t.category === effectiveSelectedCategory);
    if (!table) return [];
    const filteredRows = applyRowFilters(table.rows);
    return [{ ...table, rows: filteredRows }];
  }, [
    categoryTables,
    effectiveSelectedCategory,
    targetLayer,
    isAdmin,
    isSales,
    user,
    managedPreSalesIds,
    categoryOrder,
  ]);

  // For category manager, sales, and pre-sales users, restrict user dropdown to users that belong
  // to their visible category rows. For others, keep full list but append "- me"
  // to their own name where applicable.
  const currentUserOptions = useMemo(() => {
    const isScopedByVisibleRows = !isAdmin && (isCategoryManager || isSales || isPreSales);

    // Collect userIds that are visible in the current tables (for the active layer)
    const visibleUserIds = new Set<number>();
    filteredCategoryTables.forEach((categoryTable) => {
      categoryTable.rows.forEach((row) => {
        visibleUserIds.add(row.userId);
      });
    });

    // For non-admins we always scope by visible rows. Additionally, for the
    // Pre-Sales layer we want the "All Users" dropdown to only include
    // Pre-Sales users that actually appear in the current category table
    // (e.g. Photography).
    const shouldFilterByVisibleIds =
      isScopedByVisibleRows || (targetLayer === 'PRESALES' && effectiveSelectedCategory !== 'all');

    const mapSalesUserName = (name: string, id: number | string) => {
      if (!user?.userId) return name;
      const currentId = user.userId.toString();
      return id.toString() === currentId && (isSales || isPreSales)
        ? `${name} - me`
        : name;
    };

    // For category managers and sales users, build the user list directly from the
    // visible table rows, so that the "All Users" dropdown always reflects the same
    // people shown in the table, even if /sales-users or /users endpoints are
    // filtered differently.
    if (isScopedByVisibleRows) {
      const uniqueUsers = new Map<number, { id: number; name: string }>();

      filteredCategoryTables.forEach((categoryTable) => {
        categoryTable.rows.forEach((row) => {
          // filteredCategoryTables is already scoped by targetLayer,
          // so we don't have to check userRole here.
          if (!uniqueUsers.has(row.userId)) {
            uniqueUsers.set(row.userId, {
              id: row.userId,
              name: mapSalesUserName(row.userName, row.userId),
            });
          }
        });
      });

      return Array.from(uniqueUsers.values());
    }

    if (targetLayer === 'PRESALES') {
      return preSalesUsers
        .filter((u) => !shouldFilterByVisibleIds || visibleUserIds.has(u.id))
        .map((u) => {
          const baseName = `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email;
          return {
            id: u.id,
            name: mapSalesUserName(baseName, u.id),
          };
        });
    }

    return salesUsers
      .filter((u) => !isScopedByVisibleRows || visibleUserIds.has(u.userId))
      .map((u) => ({
        id: u.userId,
        name: mapSalesUserName(u.userName, u.userId),
      }));
  }, [
    targetLayer,
    preSalesUsers,
    salesUsers,
    filteredCategoryTables,
    isCategoryManager,
    isSales,
    isAdmin,
    isPreSales,
    user,
    effectiveSelectedCategory,
  ]);

  // For non-admins (including category managers), if backend has already restricted the
  // dashboard to a specific category, use that as the initial selected category so their
  // own category shows by default.
  useEffect(() => {
    if (
      !isAdmin &&
      dashboardData?.filters?.category &&
      selectedCategory === 'all'
    ) {
      setSelectedCategory(dashboardData.filters.category);
    }
  }, [dashboardData?.filters?.category, isAdmin, selectedCategory]);

  /**
   * Filter and recompute monthly breakdown data based on targetLayer.
   * When targetLayer === 'PRESALES', we only aggregate Pre-Sales users.
   * This ensures we show real database data, not mixed Sales + Pre-Sales totals.
   */
  const sortedBreakdownMonths = useMemo(() => {
    if (!categoryBreakdownData?.months) return [];
    
    const months = categoryBreakdownData.months.map((monthBlock) => {
      // Filter users by targetLayer
      const filteredUsers = filterRowsByTargetLayer(monthBlock.users, targetLayer);
      
      if (filteredUsers.length === 0) {
        // No users for this layer in this month - return zeros
        return {
          ...monthBlock,
          totalTarget: 0,
          achieved: 0,
          achievementPercent: 0,
          totalDeals: 0,
          totalTargetDealCount: null,
          incentiveAmount: 0,
          preSalesIncentiveAmount: 0,
          users: [],
        };
      }
      
      // Recompute totals from filtered users only
      const totals = filteredUsers.reduce(
        (acc, user) => ({
          totalTarget: acc.totalTarget + safeNumber(user.totalTarget),
          achieved: acc.achieved + safeNumber(user.achieved),
          totalDeals: acc.totalDeals + safeNumber(user.totalDeals),
          incentiveAmount: acc.incentiveAmount + safeNumber(user.incentiveAmount),
          preSalesIncentiveAmount:
            acc.preSalesIncentiveAmount + safeNumber(user.preSalesIncentiveAmount),
          directDeals: acc.directDeals + safeNumber(user.directDeals ?? 0),
          diversionDeals: acc.diversionDeals + safeNumber(user.diversionDeals ?? 0),
        }),
        {
          totalTarget: 0,
          achieved: 0,
          totalDeals: 0,
          incentiveAmount: 0,
          preSalesIncentiveAmount: 0,
          directDeals: 0,
          diversionDeals: 0,
        },
      );

      let totalTargetDealCount: number | null = null;
      for (const u of filteredUsers) {
        const v = u.targetDealCount;
        if (v != null && !Number.isNaN(v)) {
          totalTargetDealCount = (totalTargetDealCount ?? 0) + v;
        }
      }
      
      const achievementPercent =
        totals.totalTarget > 0 ? (totals.achieved / totals.totalTarget) * 100 : 0;
      
      return {
        ...monthBlock,
        totalTarget: totals.totalTarget,
        achieved: totals.achieved,
        achievementPercent,
        totalDeals: totals.totalDeals,
        totalTargetDealCount,
        incentiveAmount: totals.incentiveAmount,
        preSalesIncentiveAmount: totals.preSalesIncentiveAmount,
        directDeals: totals.directDeals,
        diversionDeals: totals.diversionDeals,
        users: filteredUsers,
      };
    });
    
    return months.sort((a, b) => {
      if (a.year === b.year) {
        return a.month - b.month;
      }
      return a.year - b.year;
    });
  }, [categoryBreakdownData, targetLayer]);

  /** Category breakdown / monthly views: show Count when Sales and range includes April 2026+ */
  const showBreakdownDealCountColumn = useMemo(
    () =>
      targetLayer === 'SALES' &&
      sortedBreakdownMonths.some((m) => isApril2026OrLater(m.month, m.year)),
    [sortedBreakdownMonths, targetLayer],
  );
  
  /**
   * Recompute overall totals from filtered monthly data.
   */
  const recomputedTotals = useMemo(() => {
    if (sortedBreakdownMonths.length === 0) {
      return categoryBreakdownData?.totals || {
        totalTarget: 0,
        achieved: 0,
        achievementPercent: 0,
        totalDeals: 0,
        totalTargetDealCount: null as number | null,
        incentivePercent: 0,
        incentiveAmount: 0,
      };
    }
    
    const totals = sortedBreakdownMonths.reduce(
      (acc, month) => ({
        totalTarget: acc.totalTarget + safeNumber(month.totalTarget),
        achieved: acc.achieved + safeNumber(month.achieved),
        totalDeals: acc.totalDeals + safeNumber(month.totalDeals),
        incentiveAmount: acc.incentiveAmount + safeNumber(month.incentiveAmount),
        preSalesIncentiveAmount:
          acc.preSalesIncentiveAmount + safeNumber((month as any).preSalesIncentiveAmount),
        directDeals: acc.directDeals + safeNumber((month as any).directDeals),
        diversionDeals: acc.diversionDeals + safeNumber((month as any).diversionDeals),
      }),
      {
        totalTarget: 0,
        achieved: 0,
        totalDeals: 0,
        incentiveAmount: 0,
        preSalesIncentiveAmount: 0,
        directDeals: 0,
        diversionDeals: 0,
      },
    );

    let totalTargetDealCount: number | null = null;
    for (const month of sortedBreakdownMonths) {
      const v = month.totalTargetDealCount;
      if (v != null && !Number.isNaN(v)) {
        totalTargetDealCount = (totalTargetDealCount ?? 0) + v;
      }
    }
    
    const achievementPercent =
      totals.totalTarget > 0 ? (totals.achieved / totals.totalTarget) * 100 : 0;
    
    return {
      totalTarget: totals.totalTarget,
      achieved: totals.achieved,
      achievementPercent,
      totalDeals: totals.totalDeals,
      totalTargetDealCount,
      incentivePercent: 0, // Not used in display
      incentiveAmount: totals.incentiveAmount,
      preSalesIncentiveAmount: totals.preSalesIncentiveAmount,
      directDeals: totals.directDeals,
      diversionDeals: totals.diversionDeals,
    };
  }, [sortedBreakdownMonths, categoryBreakdownData]);

  // Category-only: ≤3 months → one per row (vertical), >3 → 2 per row. Else use preset-based layout.
  const gridRowSize =
    isCategoryOnlyMode
      ? sortedBreakdownMonths.length <= 3
        ? 1
        : 2
      : selectedTimePreset === 'THIS_QUARTER'
        ? 1
        : 2;
  const gridMonthsWithIndex = useMemo(() => {
    const isPreSalesGrid = targetLayer === 'PRESALES' && viewMode === 'MONTHLY_GRID';

    if (!isPreSalesGrid) {
      // Default ordering (typically chronological) for non Pre-Sales grids.
      return sortedBreakdownMonths.map((block, index) => ({ block, index }));
    }

    // For Pre-Sales grid view, only show months where at least one
    // Pre-Sales target/user exists (i.e., targets are actually set).
    const monthsWithTargets = sortedBreakdownMonths.filter(
      (block) => block.users && block.users.length > 0,
    );

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;

    const ordered = [...monthsWithTargets].sort((a, b) => {
      const isCurrentA = a.year === currentYear && a.month === currentMonth;
      const isCurrentB = b.year === currentYear && b.month === currentMonth;
      if (isCurrentA && !isCurrentB) return -1;
      if (!isCurrentA && isCurrentB) return 1;

      // For all other months, show most recent month first
      const valueA = a.year * 12 + a.month;
      const valueB = b.year * 12 + b.month;
      return valueB - valueA;
    });

    return ordered.map((block, index) => ({ block, index }));
  }, [sortedBreakdownMonths, targetLayer, viewMode]);

  const gridRows = useMemo(() => {
    if (!gridMonthsWithIndex.length) return [];
    return chunkArray(gridMonthsWithIndex, gridRowSize);
  }, [gridMonthsWithIndex, gridRowSize]);

  // Derive the category for a category manager based on which Sales users report to them
  // and which category tables those Sales users appear in. We only lock to a category
  // when exactly one such category can be determined.
  useEffect(() => {
    if (!isCategoryManager || isAdmin) return;
    if (autoCategoryForCategoryManager) return;
    if (!dashboardData || !dashboardData.months || dashboardData.months.length === 0) return;
    if (!allUsers.length || !user?.userId) return;

    const managerId = user.userId;
    const managedSalesIds = new Set(
      allUsers
        .filter((u) => u.role === 'SALES' && u.managerId === managerId)
        .map((u) => u.id),
    );

    if (managedSalesIds.size === 0) {
      return;
    }

    const tables = getCategoryTables();
    const categoriesForManager = new Set<TargetCategory>();

    tables.forEach((table) => {
      const hasManagedSales = table.rows.some(
        (row) =>
          managedSalesIds.has(row.userId) &&
          // When userRole is present, ensure we are looking at Sales rows only
          (!row.userRole || row.userRole === 'SALES'),
      );
      if (hasManagedSales) {
        categoriesForManager.add(table.category);
      }
    });

    if (categoriesForManager.size === 1) {
      const onlyCategory = Array.from(categoriesForManager)[0];
      setAutoCategoryForCategoryManager(onlyCategory);
      setSelectedCategory((prev) => (prev === 'all' ? onlyCategory : prev));
    }
  }, [
    isCategoryManager,
    isAdmin,
    autoCategoryForCategoryManager,
    dashboardData,
    allUsers,
    user,
  ]);

  // Derive the category for a Sales user based on where they have targets.
  useEffect(() => {
    if (!isSales || isAdmin) return;
    if (autoCategoryForSales) return;
    if (!dashboardData || !dashboardData.months || dashboardData.months.length === 0) return;
    if (!user?.userId) return;

    const categoriesForSales = new Set<TargetCategory>();
    dashboardData.months.forEach((monthBlock) => {
      (monthBlock.categories || []).forEach((categoryTable) => {
        (categoryTable.rows || []).forEach((row) => {
          if (
            row.userId === user.userId &&
            // When userRole is present, ensure we are looking at Sales rows only
            (!row.userRole || row.userRole === 'SALES')
          ) {
            categoriesForSales.add(categoryTable.category);
          }
        });
      });
    });

    if (categoriesForSales.size === 1) {
      const onlyCategory = Array.from(categoriesForSales)[0];
      setAutoCategoryForSales(onlyCategory);
      setSelectedCategory((prev) => (prev === 'all' ? onlyCategory : prev));
    }
  }, [isSales, isAdmin, autoCategoryForSales, dashboardData, user]);

  // Derive the category for a Pre-Sales user based on where they have targets.
  useEffect(() => {
    if (!isPreSales || isAdmin) return;
    if (autoCategoryForPreSales) return;
    if (!dashboardData || !dashboardData.months || dashboardData.months.length === 0) return;
    if (!user?.userId) return;

    const categoriesForPreSales = new Set<TargetCategory>();
    dashboardData.months.forEach((monthBlock) => {
      (monthBlock.categories || []).forEach((categoryTable) => {
        (categoryTable.rows || []).forEach((row) => {
          if (
            row.userId === user.userId &&
            // When userRole is present, ensure we are looking at Pre-Sales rows only
            (!row.userRole || row.userRole === 'PRESALES')
          ) {
            categoriesForPreSales.add(categoryTable.category);
          }
        });
      });
    });

    if (categoriesForPreSales.size === 1) {
      const onlyCategory = Array.from(categoriesForPreSales)[0];
      setAutoCategoryForPreSales(onlyCategory);
      setSelectedCategory((prev) => (prev === 'all' ? onlyCategory : prev));
    }
  }, [isPreSales, isAdmin, autoCategoryForPreSales, dashboardData, user]);

  if (loading && !dashboardData) {
    return <Loader message="Loading targets..." size="large" />;
  }

  return (
    <div className="targets-page">

      {/* Filters */}
      <div className="targets-filters-row">
        <div className="targets-filters">
          <div className="targets-filter-group">
            <label htmlFor="user-filter">Select Users</label>
            <select
              id="user-filter"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="targets-filter-select"
            >
              <option value="">All Users</option>
              {currentUserOptions.map((user) => (
                <option key={user.id} value={user.id.toString()}>
                  {user.name}
                </option>
              ))}
            </select>
          </div>

          <div className="targets-filter-group">
            <label htmlFor="category-filter">Category</label>
            <select
              id="category-filter"
              value={effectiveSelectedCategory}
              onChange={(e) => {
                if (
                  restrictedCategoryForCategoryManager ||
                  restrictedCategoryForSales ||
                  restrictedCategoryForPreSales
                ) {
                  // When the backend or auto-derivation has locked the category for
                  // a category manager, sales user, or pre-sales user, ignore manual changes.
                  return;
                }
                const value = e.target.value as TargetCategory | 'all';
                setSelectedCategory(value);
                if (value === 'all') setSelectedTimePreset('THIS_MONTH');
              }}
              className="targets-filter-select"
              disabled={
                !!restrictedCategoryForCategoryManager ||
                !!restrictedCategoryForSales ||
                !!restrictedCategoryForPreSales
              }
            >
              {targetLayer !== 'PRESALES' &&
                !restrictedCategoryForCategoryManager &&
                !restrictedCategoryForSales &&
                !restrictedCategoryForPreSales && <option value="all">All Categories</option>}
              {filtersMeta?.categories
                .filter((cat) => {
                  if (targetLayer === 'PRESALES') {
                    // For Pre-Sales view, only show Photography
                    return cat.code === 'PHOTOGRAPHY';
                  }
                  if (restrictedCategoryForCategoryManager) {
                    return cat.code === restrictedCategoryForCategoryManager;
                  }
                  if (restrictedCategoryForSales) {
                    return cat.code === restrictedCategoryForSales;
                  }
                  if (restrictedCategoryForPreSales) {
                    return cat.code === restrictedCategoryForPreSales;
                  }
                  return true;
                })
                .map((cat) => (
                  <option key={cat.code} value={cat.code}>
                    {cat.label}
                  </option>
                ))}
            </select>
          </div>

          <div className="targets-filter-group">
            <label htmlFor="time-preset-filter">Time Period</label>
            <select
              id="time-preset-filter"
              value={selectedTimePreset}
              onChange={(e) => setSelectedTimePreset(e.target.value as TimePreset)}
              className="targets-filter-select"
            >
              {availableTimePresets.map((preset) => (
                <option key={preset.code} value={preset.code}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>

          {showCategoryBreakdownYear && (
            <div className="targets-filter-group">
              <label htmlFor="category-breakdown-year">Year</label>
              <select
                id="category-breakdown-year"
                value={customYear}
                onChange={(e) => setCustomYear(Number(e.target.value))}
                className="targets-filter-select"
              >
                {Array.from({ length: 10 }, (_, i) => (filtersMeta?.minYear ?? new Date().getFullYear()) + i).map(
                  (year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  )
                )}
              </select>
            </div>
          )}

          {selectedTimePreset === 'CUSTOM_MONTH' && (
            <>
              <div className="targets-filter-group">
                <label htmlFor="custom-month">Month</label>
                <select
                  id="custom-month"
                  value={customMonth}
                  onChange={(e) => setCustomMonth(Number(e.target.value))}
                  className="targets-filter-select"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                    <option key={month} value={month}>
                      {new Date(2000, month - 1).toLocaleString('en-US', { month: 'long' })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="targets-filter-group">
                <label htmlFor="custom-year">Year</label>
                <select
                  id="custom-year"
                  value={customYear}
                  onChange={(e) => setCustomYear(Number(e.target.value))}
                  className="targets-filter-select"
                >
                  {Array.from({ length: 10 }, (_, i) => filtersMeta!.minYear + i).map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {selectedTimePreset === 'CUSTOM_RANGE' && (
            <>
              <div className="targets-filter-group">
                <label htmlFor="from-month">From Month</label>
                <select
                  id="from-month"
                  value={fromMonth}
                  onChange={(e) => setFromMonth(Number(e.target.value))}
                  className="targets-filter-select"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                    <option key={month} value={month}>
                      {new Date(2000, month - 1).toLocaleString('en-US', { month: 'long' })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="targets-filter-group">
                <label htmlFor="from-year">From Year</label>
                <select
                  id="from-year"
                  value={fromYear}
                  onChange={(e) => setFromYear(Number(e.target.value))}
                  className="targets-filter-select"
                >
                  {Array.from({ length: 10 }, (_, i) => filtersMeta!.minYear + i).map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>
              <div className="targets-filter-group">
                <label htmlFor="to-month">To Month</label>
                <select
                  id="to-month"
                  value={toMonth}
                  onChange={(e) => setToMonth(Number(e.target.value))}
                  className="targets-filter-select"
                >
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                    <option key={month} value={month}>
                      {new Date(2000, month - 1).toLocaleString('en-US', { month: 'long' })}
                    </option>
                  ))}
                </select>
              </div>
              <div className="targets-filter-group">
                <label htmlFor="to-year">To Year</label>
                <select
                  id="to-year"
                  value={toYear}
                  onChange={(e) => setToYear(Number(e.target.value))}
                  className="targets-filter-select"
                >
                  {Array.from({ length: 10 }, (_, i) => filtersMeta!.minYear + i).map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </div>
        <div className="targets-actions">
          <div className="targets-actions-main">
            {isAdmin && targetLayer === 'SALES' && (
              <button
                type="button"
                className="targets-set-target-btn"
                onClick={() => setIsSetTargetModalOpen(true)}
                disabled={!filtersMeta}
              >
                <span className="targets-set-target-plus">+</span>
                <span>Set Target</span>
              </button>
            )}
            <div
              className="targets-view-toggle targets-view-toggle-icons"
              role="group"
              aria-label="Select target view mode"
            >
              {VIEW_MODE_OPTIONS.map((option) => {
                const disabled = option.requiresBreakdown && !canUseCategoryBreakdown;
                const Icon = VIEW_MODE_ICONS[option.value];
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`targets-view-toggle-btn targets-view-toggle-icon-btn ${
                      viewMode === option.value ? 'active' : ''
                    }`}
                    onClick={() => handleViewModeChange(option.value)}
                    disabled={disabled}
                    aria-label={option.label}
                  >
                    <span className="targets-view-toggle-icon">
                      <Icon />
                    </span>
                    <span className="targets-view-toggle-icon-label">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {!isPreSales && (
            <div className="targets-layer-toggle">
              <div className="targets-view-toggle">
                <button
                  type="button"
                  className={`targets-view-toggle-btn ${targetLayer === 'SALES' ? 'active' : ''}`}
                  onClick={() => setTargetLayer('SALES')}
                >
                  Sales
                </button>
                <button
                  type="button"
                  className={`targets-view-toggle-btn ${targetLayer === 'PRESALES' ? 'active' : ''}`}
                  onClick={() => setTargetLayer('PRESALES')}
                >
                  Pre-Sales
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="targets-error">
          {error}
        </div>
      )}

      {viewMode === 'USERS' ? (
        <>
          {targetLayer === 'SALES' && (
            <div className="targets-tables-container">
              {filteredCategoryTables.map((categoryTable) => {
                const salesTotals = getSalesRowTotals(categoryTable.rows);
                const salesTotalPercent =
                  salesTotals.totalTarget > 0 ? (salesTotals.achieved / salesTotals.totalTarget) * 100 : 0;
                const salesColCount = 7 + (showSalesDealCountColumn ? 1 : 0);
                return (
                <div key={categoryTable.category} className="targets-category-section">
                  {/* Category Table - Sales */}
                  <div className="targets-table-wrapper">
                    <table className="targets-table">
                      <thead>
                        <tr className="targets-table-category-header">
                          <th colSpan={salesColCount} className="targets-category-title">
                            {userTableMonthForTitle != null
                              ? `${categoryTable.categoryLabel} - ${formatShortMonth(userTableMonthForTitle)}`
                              : categoryTable.categoryLabel}
                          </th>
                        </tr>
                        <tr className="targets-table-header-row">
                          <th className="targets-table-header">Name</th>
                          <th className="targets-table-header">Target</th>
                          <th className="targets-table-header">Achieved</th>
                          <th className="targets-table-header">%</th>
                          {showSalesDealCountColumn && (
                            <th className="targets-table-header">Target deals</th>
                          )}
                          <th className="targets-table-header">Total Deals</th>
                          <th className="targets-table-header">Incentive</th>
                          <th className="targets-table-header">Pre-Sales Incentive</th>
                        </tr>
                      </thead>
                      <tbody>
                        {categoryTable.rows.length === 0 ? (
                          <tr>
                            <td colSpan={salesColCount} className="targets-table-empty">
                              No targets set for this category
                            </td>
                          </tr>
                        ) : (
                          categoryTable.rows.map((row) => (
                            <tr
                              key={row.userId}
                              className={`targets-table-row ${isAdmin ? 'targets-table-row-editable' : ''}`}
                              onClick={() => isAdmin && handleRowClick(row, categoryTable.category)}
                              style={isAdmin ? { cursor: 'pointer' } : {}}
                            >
                              <td className="targets-table-cell targets-cell-name">{row.userName}</td>
                              <td className="targets-table-cell targets-cell-target">
                                {formatCurrency(row.totalTarget)}
                              </td>
                              <td className="targets-table-cell targets-cell-achieved">
                                {formatCurrency(row.achieved)}
                              </td>
                              <td className="targets-table-cell targets-cell-percent">
                                {formatPercent(row.achievementPercent)}
                              </td>
                              {showSalesDealCountColumn && (
                                <td className="targets-table-cell targets-cell-deals">
                                  {formatDealCountOrDash(row.targetDealCount)}
                                </td>
                              )}
                              <td className="targets-table-cell targets-cell-deals">
                                {row.totalDeals}
                              </td>
                              <td className="targets-table-cell targets-cell-incentive">
                                {formatCurrency(row.incentiveAmount)}
                              </td>
                              <td className="targets-table-cell targets-cell-incentive">
                                {formatCurrencyOrDash(row.preSalesIncentiveAmount, true)}
                              </td>
                            </tr>
                          ))
                        )}
                        {categoryTable.rows.length > 0 && (
                          <tr className="targets-table-row targets-table-row-total">
                            <td className="targets-table-cell targets-cell-name">Total</td>
                            <td className="targets-table-cell targets-cell-target">
                              {formatCurrency(salesTotals.totalTarget)}
                            </td>
                            <td className="targets-table-cell targets-cell-achieved">
                              {formatCurrency(salesTotals.achieved)}
                            </td>
                            <td className="targets-table-cell targets-cell-percent">
                              {formatPercent(salesTotalPercent)}
                            </td>
                            {showSalesDealCountColumn && (
                              <td className="targets-table-cell targets-cell-deals">
                                {formatDealCountOrDash(salesTotals.totalTargetDealCount)}
                              </td>
                            )}
                            <td className="targets-table-cell targets-cell-deals">
                              {salesTotals.totalDeals}
                            </td>
                            <td className="targets-table-cell targets-cell-incentive">
                              {formatCurrency(salesTotals.incentiveAmount)}
                            </td>
                            <td className="targets-table-cell targets-cell-incentive">
                              {formatCurrencyOrDash(salesTotals.preSalesIncentiveAmount, true)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Deals List for this Category (Sales only) */}
                  {dealsByCategory[categoryTable.category] &&
                    (dealsByCategory[categoryTable.category]?.length ?? 0) > 0 && (
                      <div className="targets-deals-section">
                        <h3 className="targets-deals-title">
                          Won Deals - {categoryTable.categoryLabel}
                        </h3>
                        <div className="targets-deals-table-wrapper">
                          <table className="targets-deals-table">
                            <thead>
                              <tr className="targets-deals-header-row">
                                <th className="targets-deals-header">Deal Name</th>
                                <th className="targets-deals-header">Salesperson</th>
                                <th className="targets-deals-header">Instagram ID</th>
                                <th className="targets-deals-header">Deal Value</th>
                                <th className="targets-deals-header">Commission</th>
                                <th className="targets-deals-header">Source</th>
                                <th className="targets-deals-header">Organization</th>
                                <th className="targets-deals-header">Wedding Date</th>
                                <th className="targets-deals-header">Wedding Venue</th>
                                <th className="targets-deals-header">Phone</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(dealsByCategory[categoryTable.category] || []).map(
                                (deal: DealSummary) => (
                                  <tr key={deal.dealId} className="targets-deals-row">
                                    <td className="targets-deals-cell">{deal.dealName}</td>
                                    <td className="targets-deals-cell">
                                      {deal.userName || '-'}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {deal.instagramId || '-'}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {formatCurrency(deal.dealValue)}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {formatCurrency(deal.commissionAmount)}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {deal.dealSource || deal.personSource || '-'}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {deal.organization || '-'}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {formatDate(deal.eventDate)}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {deal.venue || '-'}
                                    </td>
                                    <td className="targets-deals-cell">
                                      {deal.phoneNumber || '-'}
                                    </td>
                                  </tr>
                                ),
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                </div>
              );
              })}
            </div>
          )}

          {targetLayer === 'PRESALES' && (
            <div className="targets-tables-container targets-tables-container-presales">
              {filteredCategoryTables.map((categoryTable) => {
                const preSalesTotals = getPreSalesRowTotals(categoryTable.rows);
                return (
                <div
                  key={categoryTable.category}
                  className="targets-category-section targets-category-section-presales"
                >
                  {/* Category Table for Pre-Sales */}
                  <div className="targets-table-wrapper">
                    <table className="targets-table">
                      <thead>
                        <tr className="targets-table-category-header">
                          <th colSpan={8} className="targets-category-title">
                            {userTableMonthForTitle != null
                              ? `${categoryTable.categoryLabel} - ${formatShortMonth(userTableMonthForTitle)} - Pre-Sales`
                              : `${categoryTable.categoryLabel} - Pre-Sales`}
                          </th>
                        </tr>
                        <tr className="targets-table-header-row">
                          <th className="targets-table-header">Name</th>
                          <th className="targets-table-header">Target</th>
                          <th className="targets-table-header">Achieved</th>
                          <th className="targets-table-header">%</th>
                          <th className="targets-table-header">Incentive</th>
                          <th className="targets-table-header">Direct</th>
                          <th className="targets-table-header">Divert</th>
                          <th className="targets-table-header">Total Deals</th>
                        </tr>
                      </thead>
                      <tbody>
                        {categoryTable.rows.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="targets-table-empty">
                              No pre-sales users for this category
                            </td>
                          </tr>
                        ) : (
                          categoryTable.rows.map((row) => (
                            <tr
                              key={row.userId}
                              className={`targets-table-row ${isAdmin ? 'targets-table-row-editable' : ''}`}
                              onClick={() => isAdmin && handleRowClick(row, categoryTable.category)}
                              style={isAdmin ? { cursor: 'pointer' } : {}}
                            >
                              <td className="targets-table-cell targets-cell-name">{row.userName}</td>
                              <td className="targets-table-cell targets-cell-target">
                                {formatCurrency(row.totalTarget)}
                              </td>
                              <td className="targets-table-cell targets-cell-achieved">
                                {formatCurrency(row.achieved)}
                              </td>
                              <td className="targets-table-cell targets-cell-percent">
                                {formatPercent(row.achievementPercent)}
                              </td>
                              <td className="targets-table-cell targets-cell-incentive">
                                {formatCurrency(row.incentiveAmount)}
                              </td>
                              <td className="targets-table-cell targets-cell-deals">
                                {row.directDeals ?? 0}
                              </td>
                              <td className="targets-table-cell targets-cell-deals">
                                {row.diversionDeals ?? 0}
                              </td>
                              <td className="targets-table-cell targets-cell-deals">
                                {row.totalDeals}
                              </td>
                            </tr>
                          ))
                        )}
                        {categoryTable.rows.length > 0 && (
                          <tr className="targets-table-row targets-table-row-total">
                            <td className="targets-table-cell targets-cell-name">Total</td>
                            <td className="targets-table-cell targets-cell-target">
                              {formatCurrency(preSalesTotals.totalTarget)}
                            </td>
                            <td className="targets-table-cell targets-cell-achieved">
                              {formatCurrency(preSalesTotals.achieved)}
                            </td>
                            <td className="targets-table-cell targets-cell-percent">
                              {formatPercent(
                                preSalesTotals.totalTarget > 0
                                  ? (preSalesTotals.achieved / preSalesTotals.totalTarget) * 100
                                  : 0,
                              )}
                            </td>
                            <td className="targets-table-cell targets-cell-incentive">
                              {formatCurrency(preSalesTotals.incentiveAmount)}
                            </td>
                            <td className="targets-table-cell targets-cell-deals">
                              {preSalesTotals.directDeals}
                            </td>
                            <td className="targets-table-cell targets-cell-deals">
                              {preSalesTotals.diversionDeals}
                            </td>
                            <td className="targets-table-cell targets-cell-deals">
                              {preSalesTotals.totalDeals}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="targets-breakdown-container">
          {breakdownError && (
            <div className="targets-error targets-breakdown-error">
              {breakdownError}
            </div>
          )}

          {breakdownLoading && !categoryBreakdownData && (
            <Loader message="Loading category breakdown..." size="medium" />
          )}

          {!breakdownLoading && !categoryBreakdownData && (
            <div className="targets-breakdown-empty">
              Select a category to view monthly insights.
            </div>
          )}

          {categoryBreakdownData && viewMode === 'MONTHLY_TOTALS' && (
            <div className="targets-breakdown-table-wrapper">
              <table className="targets-breakdown-table">
                <thead>
                  <tr className="targets-breakdown-header-row">
                    <th>Month</th>
                    {targetLayer === 'PRESALES' ? (
                      <>
                        <th>Incentive</th>
                        <th>Direct</th>
                        <th>Divert</th>
                        <th>Total Deals</th>
                      </>
                    ) : (
                      <>
                        <th>Target</th>
                        <th>Achieved</th>
                        <th>%</th>
                        {showBreakdownDealCountColumn && <th>Target deals</th>}
                        <th>Total Deals</th>
                        <th>Incentive</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sortedBreakdownMonths.length === 0 ? (
                    <tr>
                      <td
                        colSpan={targetLayer === 'PRESALES' ? 5 : 6 + (showBreakdownDealCountColumn ? 1 : 0)}
                        className="targets-breakdown-empty-row"
                      >
                        No monthly data available for this selection.
                      </td>
                    </tr>
                  ) : (
                    sortedBreakdownMonths.map((monthBlock) => {
                      const monthData = monthBlock as any;
                      const showCountForRow =
                        showBreakdownDealCountColumn &&
                        isApril2026OrLater(monthBlock.month, monthBlock.year);
                      return (
                        <tr key={`${monthBlock.year}-${monthBlock.month}`}>
                          <td className="targets-breakdown-cell targets-breakdown-cell-month">
                            {formatMonthName(monthBlock.month)}
                          </td>
                          {targetLayer === 'PRESALES' ? (
                            <>
                              <td className="targets-breakdown-cell targets-breakdown-cell-incentive">
                                {formatCurrencyOrDash(monthBlock.incentiveAmount)}
                              </td>
                              <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                                {safeNumber(monthData.directDeals)}
                              </td>
                              <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                                {safeNumber(monthData.diversionDeals)}
                              </td>
                              <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                                {safeNumber(monthBlock.totalDeals)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="targets-breakdown-cell targets-breakdown-cell-target">
                                {formatCurrencyOrDash(monthBlock.totalTarget, true)}
                              </td>
                              <td className="targets-breakdown-cell targets-breakdown-cell-achieved">
                                {formatCurrency(safeNumber(monthBlock.achieved))}
                              </td>
                              <td className="targets-breakdown-cell targets-breakdown-cell-percent">
                                {formatPercentOrDash(monthBlock.achievementPercent, true)}
                              </td>
                              {showBreakdownDealCountColumn && (
                                <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                                  {showCountForRow
                                    ? formatDealCountOrDash(monthBlock.totalTargetDealCount)
                                    : '—'}
                                </td>
                              )}
                              <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                                {safeNumber(monthBlock.totalDeals)}
                              </td>
                              <td className="targets-breakdown-cell targets-breakdown-cell-incentive">
                                {formatCurrencyOrDash(monthBlock.incentiveAmount)}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {recomputedTotals && (
                  <tfoot>
                    <tr className="targets-breakdown-row-total">
                      <td className="targets-breakdown-cell targets-breakdown-cell-month">Total</td>
                      {targetLayer === 'PRESALES' ? (
                        <>
                          <td className="targets-breakdown-cell targets-breakdown-cell-incentive">
                            {formatCurrencyOrDash(recomputedTotals.incentiveAmount)}
                          </td>
                          <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                            {safeNumber((recomputedTotals as any).directDeals)}
                          </td>
                          <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                            {safeNumber((recomputedTotals as any).diversionDeals)}
                          </td>
                          <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                            {safeNumber(recomputedTotals.totalDeals)}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="targets-breakdown-cell targets-breakdown-cell-target">
                            {formatCurrencyOrDash(recomputedTotals.totalTarget)}
                          </td>
                          <td className="targets-breakdown-cell targets-breakdown-cell-achieved">
                            {formatCurrencyOrDash(recomputedTotals.achieved)}
                          </td>
                          <td className="targets-breakdown-cell targets-breakdown-cell-percent">
                            {formatPercentOrDash(recomputedTotals.achievementPercent)}
                          </td>
                          {showBreakdownDealCountColumn && (
                            <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                              {formatDealCountOrDash(recomputedTotals.totalTargetDealCount)}
                            </td>
                          )}
                          <td className="targets-breakdown-cell targets-breakdown-cell-deals">
                            {safeNumber(recomputedTotals.totalDeals)}
                          </td>
                          <td className="targets-breakdown-cell targets-breakdown-cell-incentive">
                            {formatCurrencyOrDash(recomputedTotals.incentiveAmount)}
                          </td>
                        </>
                      )}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}

          {categoryBreakdownData && viewMode === 'MONTHLY_GRID' && sortedBreakdownMonths.length > 0 && (
            <div className="targets-grid">
              {gridRows.map((row, rowIndex) => (
                <div className="targets-grid-row" key={`grid-row-${rowIndex}`}>
                  {row.map(({ block: monthBlock }) => {
                    const gridMonthIsApr2026Plus = isApril2026OrLater(monthBlock.month, monthBlock.year);
                    const salesGridColSpan = targetLayer === 'PRESALES' ? 8 : gridMonthIsApr2026Plus ? 8 : 6;
                    return (
                    <div className="targets-grid-card" key={`${monthBlock.year}-${monthBlock.month}`}>
                      <div className="targets-table-wrapper targets-grid-card-table-wrapper">
                        <table className="targets-table">
                          <thead>
                            <tr className="targets-table-category-header">
                              <th
                                colSpan={salesGridColSpan}
                                className="targets-category-title"
                              >
                                {isCategoryOnlyMode
                                  ? `${getCategoryLabel(effectiveSelectedCategory as TargetCategory)}-${formatShortMonth(monthBlock.month)}`
                                  : formatMonthName(monthBlock.month)}
                              </th>
                            </tr>
                            <tr className="targets-table-header-row">
                              <th className="targets-table-header">Name</th>
                              {targetLayer === 'PRESALES' ? (
                                <>
                                  <th className="targets-table-header">Target</th>
                                  <th className="targets-table-header">Achieved</th>
                                  <th className="targets-table-header">%</th>
                                  <th className="targets-table-header">Incentive</th>
                                  <th className="targets-table-header">Direct</th>
                                  <th className="targets-table-header">Divert</th>
                                  <th className="targets-table-header">Total Deals</th>
                                </>
                              ) : (
                                <>
                                  <th className="targets-table-header">Target</th>
                                  <th className="targets-table-header">Achieved</th>
                                  <th className="targets-table-header">%</th>
                                  {gridMonthIsApr2026Plus && (
                                    <th className="targets-table-header">Target deals</th>
                                  )}
                                  <th className="targets-table-header">Total Deals</th>
                                  <th className="targets-table-header">Incentive</th>
                                  {gridMonthIsApr2026Plus && (
                                    <th className="targets-table-header">Pre-Sales Incentive</th>
                                  )}
                                </>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {monthBlock.users.length === 0 ? (
                              <tr>
                                <td
                                  colSpan={salesGridColSpan}
                                  className="targets-table-empty"
                                >
                                  No users for this month.
                                </td>
                              </tr>
                            ) : (
                              filterRowsByTargetLayer(monthBlock.users, targetLayer).map((userRow) => (
                                <tr
                                  key={`${monthBlock.year}-${monthBlock.month}-${userRow.userId}`}
                                  className={`targets-table-row ${isAdmin ? 'targets-table-row-editable' : ''}`}
                                  onClick={() =>
                                    isAdmin &&
                                    effectiveSelectedCategory !== 'all' &&
                                    handleRowClick(userRow, effectiveSelectedCategory as TargetCategory)
                                  }
                                  style={isAdmin ? { cursor: 'pointer' } : {}}
                                >
                                  <td className="targets-table-cell targets-cell-name">{userRow.userName}</td>
                                  {targetLayer === 'PRESALES' ? (
                                    <>
                                      <td className="targets-table-cell targets-cell-target">
                                        {formatCurrency(userRow.totalTarget)}
                                      </td>
                                      <td className="targets-table-cell targets-cell-achieved">
                                        {formatCurrency(userRow.achieved)}
                                      </td>
                                      <td className="targets-table-cell targets-cell-percent">
                                        {formatPercent(userRow.achievementPercent)}
                                      </td>
                                      <td className="targets-table-cell targets-cell-incentive">
                                        {formatCurrency(userRow.incentiveAmount)}
                                      </td>
                                      <td className="targets-table-cell targets-cell-deals">
                                        {userRow.directDeals ?? 0}
                                      </td>
                                      <td className="targets-table-cell targets-cell-deals">
                                        {userRow.diversionDeals ?? 0}
                                      </td>
                                      <td className="targets-table-cell targets-cell-deals">
                                        {userRow.totalDeals}
                                      </td>
                                    </>
                                  ) : (
                                    <>
                                      <td className="targets-table-cell targets-cell-target">
                                        {formatCurrency(userRow.totalTarget)}
                                      </td>
                                      <td className="targets-table-cell targets-cell-achieved">
                                        {formatCurrency(userRow.achieved)}
                                      </td>
                                      <td className="targets-table-cell targets-cell-percent">
                                        {formatPercent(userRow.achievementPercent)}
                                      </td>
                                      {gridMonthIsApr2026Plus && (
                                        <td className="targets-table-cell targets-cell-deals">
                                          {formatDealCountOrDash(userRow.targetDealCount)}
                                        </td>
                                      )}
                                      <td className="targets-table-cell targets-cell-deals">{userRow.totalDeals}</td>
                                      <td className="targets-table-cell targets-cell-incentive">
                                        {formatCurrency(userRow.incentiveAmount)}
                                      </td>
                                      {gridMonthIsApr2026Plus && (
                                        <td className="targets-table-cell targets-cell-incentive">
                                          {formatCurrencyOrDash(userRow.preSalesIncentiveAmount, true)}
                                        </td>
                                      )}
                                    </>
                                  )}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          {categoryBreakdownData &&
            viewMode === 'MONTHLY_GRID' &&
            sortedBreakdownMonths.length === 0 && (
              <div className="targets-breakdown-empty">
                No users found for the selected filters.
              </div>
            )}
        </div>
      )}

      {isAdmin && (
        <>
          <SetTargetModal
            isOpen={isSetTargetModalOpen}
            onClose={() => setIsSetTargetModalOpen(false)}
            onCreated={async () => {
              await loadDashboard();
            }}
            categories={filtersMeta?.categories ?? []}
            defaultAssigneeType={targetLayer === 'PRESALES' ? 'PRE_SALES' : 'SALES'}
          />
          {editingTarget && (
            <EditTargetModal
              isOpen={isEditTargetModalOpen}
              onClose={() => {
                setIsEditTargetModalOpen(false);
                setEditingTarget(null);
                setError(null);
              }}
              onUpdated={async () => {
                await loadDashboard();
              }}
              target={editingTarget}
              categories={filtersMeta?.categories ?? []}
            />
          )}
        </>
      )}
    </div>
  );
}

