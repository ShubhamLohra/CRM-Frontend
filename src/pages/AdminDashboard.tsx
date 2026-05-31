import { useEffect, useMemo, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import './RoleDashboards.css';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
  type ChartOptions,
  type TooltipItem,
} from 'chart.js';
import {
  adminDashboardApi,
  type WonDealsBySalesUserRow,
  type DealsStatusMonthlyRow,
  type UserActivitiesBySalesUserMonthlyResponse,
  type OrganizationDealsStatusResponse,
  type LostReasonsResponse,
  type DealDivertReportResponse,
  type DealDivertReportDealRow,
  type InstagramDealsByOrganizationResponse,
} from '../services/admin';
import { organizationsApi } from '../services/organizations';
import { usersApi } from '../services/users';
import { pipelinesApi } from '../services/pipelines';
import { personsApi } from '../services/api';
import {
  dealsApi,
  type AverageDealTimelineResponse,
  type AverageDealTimelineDivertedResponse,
  type LostByStageResponse,
} from '../services/deals';
import { teamsApi } from '../services/teams';
import type { OrganizationCategory, Organization } from '../types/organization';
import type { User } from '../types/user';
import type { Pipeline } from '../types/pipeline';
import type { PersonOwner } from '../types/person';
import type { Team } from '../types/team';
import { getStoredUser } from '../utils/authToken';
import {
  filterSelectableCategoryOptions,
  isPlanningAndDecorCategoryOption,
} from '../utils/organizationCategories';
import type { DealEditRequest } from '../types/deal';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, LineElement, PointElement, Tooltip, Legend);

interface UserStack {
  userId: number;
  name: string;
  color: string;
  monthlyDeals: number[]; // index 0 = Jan ... 11 = Dec
  totalDeals: number;
  totalValue: number;
  monthlyValues: number[];
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Format YYYY-MM (e.g. "2026-01") as "Jan 2026" for display. */
function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{1,2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = match[1];
  const monthNum = parseInt(match[2], 10);
  const monthName = MONTH_LABELS[monthNum - 1] ?? monthKey;
  return `${monthName} ${year}`;
}

// X-axis order for Average Deal Timeline graph
const DEAL_TIMELINE_STAGE_ORDER = [
  'Lead In',
  'Qualified',
  'Contact Made',
  'Follow Up',
  'Meeting Schedule',
  'Contract Shared',
  'Diversion',
];

// Shared palette for organization‑based charts (pie + stacked bar)
const ORG_PALETTE = [
  '#f59e0b',
  '#f97316',
  '#f97373',
  '#f973b6',
  '#a855f7',
  '#22c55e',
  '#0ea5e9',
  '#6366f1',
  '#facc15',
  '#e11d48',
  '#14b8a6',
  '#94a3b8',
];

export default function AdminDashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [totalRevenue, setTotalRevenue] = useState<number | null>(null);
  const [totalCommission, setTotalCommission] = useState<number | null>(null);
  const [dealCount, setDealCount] = useState<number | null>(null);
  const [userStacks, setUserStacks] = useState<UserStack[]>([]);
  const [year, setYear] = useState<number | null>(null);
  const [dealsStatusMonths, setDealsStatusMonths] = useState<DealsStatusMonthlyRow[]>([]);
  const [orgDealsStatus, setOrgDealsStatus] = useState<OrganizationDealsStatusResponse | null>(
    null,
  );
  const [lostReasons, setLostReasons] = useState<LostReasonsResponse | null>(null);
  const [dealDivertReport, setDealDivertReport] = useState<DealDivertReportResponse | null>(null);
  const [dealDivertReportAll, setDealDivertReportAll] =
    useState<DealDivertReportResponse | null>(null);
  const [isLoadingSales, setIsLoadingSales] = useState(true);
  const [isLoadingDeals, setIsLoadingDeals] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [metricFilter, setMetricFilter] = useState<
    'won' | 'lost' | 'all' | 'calls' | 'meeting' | 'activity' | 'incentive' | 'commission_ratio' | 'revenue'
  >('won');
  const [salesValueMetric, setSalesValueMetric] = useState<'deals' | 'amount'>('deals');
  const [dealsValueMetric, setDealsValueMetric] = useState<'deals' | 'amount'>('deals');
  const isActivityFilter =
    metricFilter === 'calls' || metricFilter === 'meeting' || metricFilter === 'activity';

  const [selectedYear] = useState<number>(new Date().getFullYear());
  const [orgSelectedMonth, setOrgSelectedMonth] = useState<number>(0); // 0 = all months; 1‑12 = specific month
  const [orgMetric, setOrgMetric] = useState<'count' | 'amount'>('amount');
  const [orgStatus, setOrgStatus] = useState<'won' | 'lost'>('won');
  const [orgCategoryFilter, setOrgCategoryFilter] = useState<string>('all');
  // Manager/owner filter for Organization performance charts.
  // 0 = All owners, otherwise ownerId.
  const [orgOwnerFilter, setOrgOwnerFilter] = useState<number>(0);

  // Won Divert Deals: 0 = all months (of selected year), 1-12 = specific month
  const [divertMonthFilter, setDivertMonthFilter] = useState<number>(0);
  const [divertDirection, setDivertDirection] = useState<'to' | 'from'>('to');
  // Won = only won diverted deals (deal-divert-report); All = all diverted deals (divert-count-by-user)
  const [divertDealFilter, setDivertDealFilter] = useState<'won' | 'all'>('won');
  const [selectedDivertUserId, setSelectedDivertUserId] = useState<number | null>(null);

  // Instagram Deals: 0 = all months (of selected year), 1-12 = specific month
  const [instagramDealsReport, setInstagramDealsReport] = useState<InstagramDealsByOrganizationResponse | null>(null);
  const [instagramMonthFilter, setInstagramMonthFilter] = useState<number>(0);
  const [instagramMetric, setInstagramMetric] = useState<'count' | 'amount'>('count');
  const [instagramStatusFilter, setInstagramStatusFilter] = useState<'all' | 'won' | 'lost'>('all');

  const [averageDealTimeline, setAverageDealTimeline] = useState<AverageDealTimelineResponse | null>(null);
  const [averageDealTimelineDiverted, setAverageDealTimelineDiverted] =
    useState<AverageDealTimelineDivertedResponse | null>(null);
  const [divertedTimelineStatus, setDivertedTimelineStatus] =
    useState<'all' | 'IN_PROGRESS' | 'WON' | 'LOST'>('LOST');
  const [lostByStage, setLostByStage] = useState<LostByStageResponse | null>(null);
  const [lostCategoryFilter, setLostCategoryFilter] = useState<string | 'all'>('all');
  const [selectedTimelineMonth, setSelectedTimelineMonth] = useState<string>(''); // YYYY-MM; '' = first month in data

  // Pending won‑deal edit requests (admin notifications)
  const [pendingEditRequests, setPendingEditRequests] = useState<DealEditRequest[]>([]);
  const [isLoadingPendingEditRequests, setIsLoadingPendingEditRequests] = useState(false);
  const [pendingEditRequestsError, setPendingEditRequestsError] = useState<string | null>(null);
  const [expandedEditRequestId, setExpandedEditRequestId] = useState<number | null>(null);

  // Filter states
  const [filterCategory, setFilterCategory] = useState<string | null>(null);
  const [filterManager, setFilterManager] = useState<number | null>(null);
  const [filterPipeline, setFilterPipeline] = useState<number | null>(null);
  const [datePreset, setDatePreset] = useState<'this_week' | 'last_week' | 'this_month' | 'last_month' | 'this_year' | 'custom'>('this_year');
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>(() => {
    // Initialize with "This Year" dates
    const now = new Date();
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear(), 11, 31);
    const formatDate = (date: Date): string => {
      const dd = String(date.getDate()).padStart(2, '0');
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const yyyy = date.getFullYear();
      return `${dd}/${mm}/${yyyy}`;
    };
    return {
      start: formatDate(start),
      end: formatDate(end),
    };
  });

  // Filter data
  const [categoryOptions, setCategoryOptions] = useState<Array<{ id: string; label: string; code: string }>>([]);
  const [managers, setManagers] = useState<PersonOwner[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);

  const loadPendingEditRequests = useCallback(async () => {
    try {
      setIsLoadingPendingEditRequests(true);
      setPendingEditRequestsError(null);
      const data = await dealsApi.listPendingEditRequests();
      setPendingEditRequests(data);
    } catch (err) {
      console.error('Failed to load pending won‑deal edit requests', err);
      setPendingEditRequestsError('Failed to load pending won‑deal edit requests.');
    } finally {
      setIsLoadingPendingEditRequests(false);
    }
  }, []);

  // Load filter data (categories, managers, pipelines)
  useEffect(() => {
    let cancelled = false;

    const loadFilters = async () => {
      try {
        const [categories, allUsersList, pipelineList, managersData, teamsData, orgsData] = await Promise.all([
          organizationsApi.listCategories(),
          usersApi.list(),
          pipelinesApi.list({ includeStages: true }),
          personsApi.listOwners(),
          teamsApi.list(),
          organizationsApi.list(),
        ]);

        if (cancelled) return;

        // Normalize categories - store both code and use code as id
        const normalized: Array<{ id: string; label: string; code: string }> = [];
        categories.forEach((category: OrganizationCategory) => {
          const code = String(category.code ?? '').trim();
          if (code.length === 0) return;
          const label = category.label ?? code;
          if (!normalized.some((option) => option.id === code)) {
            normalized.push({ id: code, label, code });
          }
        });
        setCategoryOptions(normalized);

        // Load managers from personsApi (same as Deals page)
        setManagers(managersData);
        
        // Load all users (needed for category-based manager filtering)
        setAllUsers(allUsersList);
        
        // Load teams (needed for getting team managers from pipelines)
        setTeams(teamsData);
        
        // Load organizations (needed for filtering pipelines by organization owner)
        setOrganizations(orgsData);

        setPipelines(pipelineList);
      } catch (err) {
        console.error('Failed to load filter data', err);
      }
    };

    loadFilters();

    return () => {
      cancelled = true;
    };
  }, []);

  // Load pending won‑deal edit requests on mount
  useEffect(() => {
    void loadPendingEditRequests();
  }, [loadPendingEditRequests]);

  const isEditRequestsModalOpen = searchParams.get('editRequests') === '1';

  useEffect(() => {
    if (isEditRequestsModalOpen) {
      void loadPendingEditRequests();
    }
  }, [isEditRequestsModalOpen, loadPendingEditRequests]);

  const closeEditRequestsModal = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('editRequests');
    setSearchParams(nextParams);
  };

  // Fetch revenue + sales performance (depends on filter)
  useEffect(() => {
    let cancelled = false;

    const fetchSalesData = async () => {
      try {
        setIsLoadingSales(true);
        setError(null);

        // Build filter params for monthly sales APIs (won/lost/activities).
        // These APIs still accept category / manager / pipeline filters.
        const revenueParams: {
          status?: 'WON';
          categoryId?: number;
          managerId?: number;
          pipelineId?: number;
          dateFrom?: string;
          dateTo?: string;
        } = {
          status: 'WON', // Always use WON status for revenue‑related calculations
        };

        if (filterManager) {
          revenueParams.managerId = filterManager;
        }

        if (filterPipeline) {
          revenueParams.pipelineId = filterPipeline;
        }

        // Convert date from DD/MM/YYYY to YYYY-MM-DD for APIs
        const revenueDateFrom = dateRange.start
          ? formatDateForInput(dateRange.start)
          : formatDateForInput(`01/01/${selectedYear}`);
        const revenueDateTo = dateRange.end
          ? formatDateForInput(dateRange.end)
          : formatDateForInput(`31/12/${selectedYear}`);

        revenueParams.dateFrom = revenueDateFrom;
        revenueParams.dateTo = revenueDateTo;

        // Resolve category to send to the monthly won/lost endpoints
        let categoryLabelFilter: string | undefined;
        if (filterCategory) {
          const selectedCategory = categoryOptions.find(
            (option) => option.id === filterCategory,
          );
          if (selectedCategory) {
            // Prefer human-readable label (e.g. "Photography"), fall back to code
            categoryLabelFilter = selectedCategory.label || selectedCategory.code;
          }
        }

        const [revenueSummary, commissionByPipeline, monthlyResponseRaw] = await Promise.all([
          // Fetch overall revenue summary for the date range only (no category / user / pipeline filters).
          // Additional filters are applied on the frontend using the breakdown arrays.
          adminDashboardApi.getRevenueSummary({
            dateFrom: revenueDateFrom,
            dateTo: revenueDateTo,
          }),
          adminDashboardApi.getCommissionByPipeline({
            dateFrom: revenueDateFrom,
            dateTo: revenueDateTo,
            category: categoryLabelFilter,
          }),
          (() => {
            if (metricFilter === 'lost') {
              const lostFilters = {
                ...revenueParams,
                ...(categoryLabelFilter ? { category: categoryLabelFilter } : {}),
              };
              return adminDashboardApi.getMonthlyLostDealsBySalesUser(selectedYear, lostFilters);
            }
            if (metricFilter === 'calls' || metricFilter === 'meeting' || metricFilter === 'activity') {
              return adminDashboardApi.getMonthlyUserActivitiesBySalesUser(selectedYear, revenueParams);
            }
            // For WON deals, use the new endpoint that accepts a `category` label
            // while still passing through the other numeric filters.
            const wonFilters = {
              ...revenueParams,
              ...(categoryLabelFilter ? { category: categoryLabelFilter } : {}),
            };
            return adminDashboardApi.getMonthlyWonDealsBySalesUser(selectedYear, wonFilters);
          })(),
        ]);

        if (cancelled) return;

        // Derive revenue totals based on selected filters from the summary response.
        let sum = revenueSummary.totalDealValue ?? 0;
        let count = revenueSummary.totalDeals ?? 0;

        // Apply filters in order of precedence: pipeline -> manager (user) -> category.
        if (filterPipeline && revenueSummary.pipelines?.length) {
          const pipelineRow = revenueSummary.pipelines.find(
            (p) => p.pipelineId === filterPipeline,
          );
          if (pipelineRow) {
            sum = pipelineRow.totalDealValue ?? 0;
            count = pipelineRow.totalDeals ?? 0;
          } else {
            sum = 0;
            count = 0;
          }
        } else if (filterManager && revenueSummary.users?.length) {
          const userRow = revenueSummary.users.find(
            (u) => u.userId === filterManager,
          );
          if (userRow) {
            sum = userRow.totalDealValue ?? 0;
            count = userRow.totalDeals ?? 0;
          } else {
            sum = 0;
            count = 0;
          }
        } else if (categoryLabelFilter && revenueSummary.categories?.length) {
          const categoryRow = revenueSummary.categories.find(
            (c) => c.category === categoryLabelFilter,
          );
          if (categoryRow) {
            sum = categoryRow.totalDealValue ?? 0;
            count = categoryRow.totalDeals ?? 0;
          } else {
            sum = 0;
            count = 0;
          }
        }

        // Derive commission totals using commission‑by‑pipeline response (independent of chart metric).
        let commissionTotal = 0;
        if (commissionByPipeline && Array.isArray(commissionByPipeline.pipelines)) {
          const allPipes = commissionByPipeline.pipelines;

          // If a specific pipeline is selected, show only that pipeline's commission.
          if (filterPipeline) {
            const row = allPipes.find((p) => p.pipelineId === filterPipeline);
            commissionTotal = row?.totalCommission ?? 0;
          } else if (filterManager) {
            // When a manager is selected and pipeline = All Pipelines,
            // sum commission only for that manager's pipelines.
            const allowedIds = new Set(filteredPipelines.map((p) => p.id));
            commissionTotal = allPipes
              .filter((p) => allowedIds.has(p.pipelineId))
              .reduce((acc, p) => acc + (p.totalCommission ?? 0), 0);
          } else {
            // No manager / pipeline filter: sum all pipelines.
            commissionTotal = allPipes.reduce(
              (acc, p) => acc + (p.totalCommission ?? 0),
              0,
            );
          }
        }

        // monthlyResponseRaw can be either deals or activities response; normalise to WonDealsBySalesUserRow-like shape
        const monthlyResponse = monthlyResponseRaw as UserActivitiesBySalesUserMonthlyResponse;

        const users: Array<WonDealsBySalesUserRow | any> = monthlyResponse.users ?? [];

        const palette = [
          '#0ea5e9',
          '#a855f7',
          '#f97316',
          '#22c55e',
          '#ec4899',
          '#6366f1',
          '#eab308',
          '#14b8a6',
        ];

        // For commission_ratio chart, pre-compute per‑month commission across all users.
        let totalCommissionByMonth: number[] | null = null;
        if (metricFilter === 'commission_ratio') {
          totalCommissionByMonth = new Array(12).fill(0);
          users.forEach((user) => {
            (user.months ?? []).forEach((m: any) => {
              const idx = (m.month ?? 0) - 1;
              if (idx < 0 || idx >= 12) return;
              const commission = m.totalDealCommission ?? 0;
              totalCommissionByMonth![idx] += commission;
            });
          });
        }

        const stacks: UserStack[] = users.map((user, index) => {
          const monthlyDeals = new Array(12).fill(0);
          const monthlyValues = new Array(12).fill(0);
          let totalValue = 0;

          (user.months ?? []).forEach((m: any) => {
            const idx = (m.month ?? 0) - 1;
            if (idx < 0 || idx >= 12) return;

            if (metricFilter === 'calls') {
              monthlyDeals[idx] = m.callCount ?? 0;
              monthlyValues[idx] = m.totalCallMinutes ?? 0;
              totalValue += m.totalCallMinutes ?? 0;
            } else if (metricFilter === 'meeting') {
              monthlyDeals[idx] = m.meetingCount ?? 0;
              monthlyValues[idx] = m.totalMeetingMinutes ?? 0;
              totalValue += m.totalMeetingMinutes ?? 0;
            } else if (metricFilter === 'activity') {
              const totalActivities = m.totalActivities ?? 0;
              const callCount = m.callCount ?? 0;
              const meetingCount = m.meetingCount ?? 0;
              const activityCountForMonth = Math.max(
                0,
                totalActivities - callCount - meetingCount,
              );
              monthlyDeals[idx] = activityCountForMonth;
              // No separate minutes value for generic activities; reuse count for amount metric
              monthlyValues[idx] = activityCountForMonth;
              totalValue += activityCountForMonth;
            } else if (metricFilter === 'commission_ratio') {
              const commission = m.totalDealCommission ?? 0;
              monthlyDeals[idx] = commission;
              if (totalCommissionByMonth) {
                const totalForMonth = totalCommissionByMonth[idx] ?? 0;
                const percentage =
                  totalForMonth > 0 ? (commission / totalForMonth) * 100 : 0;
                monthlyValues[idx] = percentage;
              } else {
                monthlyValues[idx] = 0;
              }
              // Sort users by total commission amount
              totalValue += commission;
            } else {
              // deals‑based metrics (won / lost / all / revenue)
              monthlyDeals[idx] = m.totalDeals ?? 0;
              monthlyValues[idx] = m.totalDealValue ?? 0;
              totalValue += m.totalDealValue ?? 0;
            }
          });

          const totalDeals = monthlyDeals.reduce((a, b) => a + b, 0);

          return {
            userId: user.userId,
            name: user.userName || user.email || `User #${user.userId}`,
            color: palette[index % palette.length],
            monthlyDeals,
            totalDeals,
            totalValue,
            monthlyValues,
          };
        });

        // Sort users so the one with max deals is first (tallest bars)
        stacks.sort((a, b) => b.totalDeals - a.totalDeals);

        setTotalRevenue(sum);
        setTotalCommission(commissionTotal);
        setDealCount(count);
        setUserStacks(stacks);
        setYear(monthlyResponse.year ?? selectedYear);
      } catch (err) {
        console.error('Failed to load admin dashboard data', err);
        if (!cancelled) {
          setError('Unable to load dashboard data');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingSales(false);
        }
      }
    };

    fetchSalesData();

    return () => {
      cancelled = true;
    };
  }, [metricFilter, selectedYear, filterCategory, filterManager, filterPipeline, dateRange.start, dateRange.end, categoryOptions]);

  // Function to get team manager from pipeline (same as Deals page)
  const getTeamManagerFromPipeline = useCallback((pipeline: Pipeline): number | null => {
    if (!pipeline.teamId) return null;
    
    // Find the team in the teams list
    const team = teams.find(t => t.id === pipeline.teamId);
    if (!team || !team.manager) return null;
    
    return team.manager.id;
  }, [teams]);

  // Category label map for filtering
  const categoryLabelById = useMemo(() => {
    const map = new Map<string, string>();
    categoryOptions.forEach((option) => map.set(option.id, option.label));
    return map;
  }, [categoryOptions]);

  const categoryFilterOptions = useMemo(
    () => filterSelectableCategoryOptions(categoryOptions),
    [categoryOptions],
  );

  const lostDealsCategoryFilterOptions = useMemo(
    () => filterSelectableCategoryOptions(categoryOptions, lostCategoryFilter === 'all' ? null : lostCategoryFilter),
    [categoryOptions, lostCategoryFilter],
  );

  // Get current user for role-based filtering
  const storedUser = getStoredUser();
  const isCategoryManager = (storedUser?.role || '').toUpperCase() === 'CATEGORY_MANAGER';

  // Filter managers based on selected category (same logic as Deals page)
  const filteredManagers = useMemo(() => {
    // For Category Managers: only show managers (Sales users) that report to them
    if (isCategoryManager && storedUser?.userId) {
      const categoryManagerUserId = storedUser.userId;
      // Find all Sales users that report to this Category Manager
      const salesUsersUnderManager = allUsers.filter(
        (user) => (user.role || '').toUpperCase() === 'SALES' && user.managerId === categoryManagerUserId
      );
      const salesUserIds = new Set(salesUsersUnderManager.map((user) => user.id));
      // Filter managers to only include those Sales users
      return managers.filter((manager) => salesUserIds.has(manager.id));
    }

    // For Admin: filter by category if selected
    if (!filterCategory) {
      return managers;
    }

    // Get the category label for comparison
    const categoryLabel = categoryLabelById.get(String(filterCategory));
    if (!categoryLabel) {
      console.warn('Category label not found for filterCategory:', filterCategory);
      return managers;
    }
    
    // Find managers related to the selected category
    const managerIds = new Set<number>();
    
    // Find all pipelines that match the selected category
    const matchingPipelines = pipelines.filter(pipeline => pipeline.category === categoryLabel);
    
    // Get team managers from pipelines that match the category
    matchingPipelines.forEach((pipeline) => {
      const teamManagerId = getTeamManagerFromPipeline(pipeline);
      if (teamManagerId) {
        managerIds.add(teamManagerId);
      }
    });
    
    // Filter managers to only include those found in matching pipelines
    return managers.filter(manager => managerIds.has(manager.id));
  }, [managers, filterCategory, categoryLabelById, pipelines, getTeamManagerFromPipeline, isCategoryManager, storedUser, allUsers]);

  // Filter pipelines based on selected manager (same logic as Deals page)
  const filteredPipelines = useMemo(() => {
    let result = pipelines;
    
    // Filter by category if selected
    if (filterCategory) {
      const categoryLabel = categoryLabelById.get(String(filterCategory));
      if (categoryLabel) {
        result = result.filter(pipeline => pipeline.category === categoryLabel);
      }
    }
    
    // Filter by manager if selected
    if (filterManager) {
      const pipelineIds = new Set<number>();
      
      // Method 1: Find pipelines where the team manager matches the selected manager
      result.forEach((pipeline) => {
        const teamManagerId = getTeamManagerFromPipeline(pipeline);
        if (teamManagerId === filterManager) {
          pipelineIds.add(pipeline.id);
        }
      });
      
      // Method 2: Find pipelines linked to organizations owned by the selected manager
      if (organizations.length > 0) {
        const accessibleOrgIds = new Set(
          organizations
            .filter((org) => org.owner && org.owner.id === filterManager)
            .map((org) => org.id)
        );
        
        result.forEach((pipeline) => {
          if (pipeline.organization?.id && accessibleOrgIds.has(pipeline.organization.id)) {
            pipelineIds.add(pipeline.id);
          }
        });
      }
      
      // Only include pipelines that match the manager (via team manager or organization owner)
      result = result.filter(pipeline => pipelineIds.has(pipeline.id));
    }
    
    return result;
  }, [pipelines, filterCategory, filterManager, categoryLabelById, getTeamManagerFromPipeline, organizations]);

  // Clear category filter if it was set to the removed "Planning and Decor" option
  useEffect(() => {
    if (filterCategory && isPlanningAndDecorCategoryOption({
      id: filterCategory,
      label: categoryLabelById.get(filterCategory) ?? filterCategory,
    })) {
      setFilterCategory(null);
    }
    if (lostCategoryFilter !== 'all' && isPlanningAndDecorCategoryOption({
      id: lostCategoryFilter,
      label: categoryLabelById.get(lostCategoryFilter) ?? lostCategoryFilter,
    })) {
      setLostCategoryFilter('all');
    }
  }, [filterCategory, lostCategoryFilter, categoryLabelById]);

  // Reset manager filter if selected manager is not in filtered list when category changes
  useEffect(() => {
    if (filterManager && filteredManagers.length > 0) {
      const managerExists = filteredManagers.some(m => m.id === filterManager);
      if (!managerExists) {
        setFilterManager(null);
      }
    }
  }, [filterManager, filteredManagers]);

  // Reset pipeline filter if selected pipeline is not in filtered list when category or manager changes
  useEffect(() => {
    if (filterPipeline && filteredPipelines.length > 0) {
      const pipelineExists = filteredPipelines.some(p => p.id === filterPipeline);
      if (!pipelineExists) {
        setFilterPipeline(null);
      }
    }
  }, [filterPipeline, filteredPipelines]);

  // Fetch deals status + organization performance + lost reasons
  // whenever the year or filters (category / manager / pipeline) change.
  useEffect(() => {
    let cancelled = false;

    const fetchDealsStatus = async () => {
      try {
        // Resolve category label for endpoints that accept a `category` query param.
        let categoryLabelFilter: string | undefined;
        if (filterCategory) {
          const label = categoryLabelById.get(String(filterCategory));
          if (label) {
            categoryLabelFilter = label;
          }
        }

        const lostReasonsFilters: {
          category?: string;
          userId?: number;
          pipelineId?: number;
        } = {};

        if (categoryLabelFilter) {
          lostReasonsFilters.category = categoryLabelFilter;
        }
        if (filterManager) {
          lostReasonsFilters.userId = filterManager;
        }
        if (filterPipeline) {
          lostReasonsFilters.pipelineId = filterPipeline;
        }

        const [
          statusResponse,
          orgResponse,
          lostReasonsResp,
          divertReportResp,
          averageTimelineResp,
          averageTimelineDivertedResp,
          lostByStageResp,
        ] = await Promise.all([
          adminDashboardApi.getDealsStatusMonthly(selectedYear),
          adminDashboardApi.getOrganizationDealsStatus(selectedYear),
          adminDashboardApi.getLostReasons(
            Object.keys(lostReasonsFilters).length ? lostReasonsFilters : undefined,
          ),
          adminDashboardApi.getDealDivertReport(selectedYear),
          dealsApi.getAverageDealTimeline().catch(() => null),
          dealsApi.getAverageDealTimelineDiverted().catch(() => null),
          dealsApi.getLostByStage().catch(() => null),
        ]);

        // Load "all diverted deals" report separately so that a failure here
        // does not break the rest of the deals status data.
        let divertReportAllResp: DealDivertReportResponse | null = null;
        try {
          divertReportAllResp = await adminDashboardApi.getDealDivertReportAll(selectedYear);
        } catch (err) {
          console.error('Failed to load all diverted deals report', err);
        }

        // Load Instagram deals report separately so that a failure here
        // does not break the rest of the deals status data.
        let instagramDealsResp: InstagramDealsByOrganizationResponse | null = null;
        try {
          instagramDealsResp = await adminDashboardApi.getInstagramDealsByOrganization(selectedYear);
        } catch (err) {
          console.error('Failed to load Instagram deals report', err);
        }

        if (cancelled) return;
        setDealsStatusMonths(statusResponse.months ?? []);
        setOrgDealsStatus(orgResponse);
        setLostReasons(lostReasonsResp);
        setDealDivertReport(divertReportResp);
        setAverageDealTimeline(averageTimelineResp ?? null);
        setAverageDealTimelineDiverted(averageTimelineDivertedResp ?? null);
        setLostByStage(lostByStageResp ?? null);
        if (divertReportAllResp) {
          setDealDivertReportAll(divertReportAllResp);
        }
        if (instagramDealsResp) {
          setInstagramDealsReport(instagramDealsResp);
        }
        setIsLoadingDeals(false);
      } catch (err) {
        console.error('Failed to load deals status data', err);
        setIsLoadingDeals(false);
      }
    };

    fetchDealsStatus();

    return () => {
      cancelled = true;
    };
  }, [selectedYear, filterCategory, filterManager, filterPipeline, categoryLabelById]);

  const formattedRevenue =
    totalRevenue !== null
      ? new Intl.NumberFormat('en-IN', {
          maximumFractionDigits: 0,
        }).format(totalRevenue)
      : isLoadingSales
        ? '…'
        : '--';

  const { chartData, maxYAxis } = useMemo(() => {
    if (!userStacks.length) {
      return {
        chartData: {
          labels: MONTH_LABELS,
          datasets: [],
        },
        maxYAxis: 0,
      };
    }

    // Standard stacked bar:
    // - each dataset = one user
    // - each bar segment height = that user's deals in that month
    // - total bar height = sum of all users' deals in that month
    const monthTotals: number[] = new Array(MONTH_LABELS.length).fill(0);
    userStacks.forEach((user) => {
      const series = salesValueMetric === 'deals' ? user.monthlyDeals : user.monthlyValues;
      series.forEach((d, idx) => {
        monthTotals[idx] += d || 0;
      });
    });
    const globalMax = Math.max(...monthTotals);

    const labels = MONTH_LABELS;

    const datasets = userStacks.map((user) => ({
      label: user.name,
      data:
        salesValueMetric === 'deals'
          ? user.monthlyDeals
          : user.monthlyValues,
      backgroundColor: user.color,
      stack: 'deals',
      borderRadius: 0,
      borderSkipped: false as const,
      maxBarThickness: 40,
    }));

    return {
      chartData: {
        labels,
        datasets,
      },
      maxYAxis: globalMax,
    };
  }, [userStacks, salesValueMetric]);

  const chartOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          // Hide side legend; details are shown in tooltip on hover
          display: false,
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          footerColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'bar'>) => {
              const val = ctx.parsed.y ?? 0;
              if (!val) return '';
              if (isActivityFilter) {
                if (salesValueMetric === 'deals') {
                  // Count of calls/meetings/activities – no "deals" label
                  return `${ctx.dataset.label || ''}: ${val}`;
                }
                // Minutes for calls/meetings
                return `${ctx.dataset.label || ''}: ${val} minutes`;
              }
              if (metricFilter === 'commission_ratio') {
                if (salesValueMetric === 'deals') {
                  // "Amount" metric → commission amount
                  return `${ctx.dataset.label || ''}: ₹${new Intl.NumberFormat(
                    'en-IN',
                    { maximumFractionDigits: 0 },
                  ).format(val)}`;
                }
                // "Percentage" metric
                return `${ctx.dataset.label || ''}: ${val.toFixed(1)}%`;
              }
              if (salesValueMetric === 'deals') {
                return `${ctx.dataset.label || ''}: ${val} deals`;
              }
              return `${ctx.dataset.label || ''}: ₹${
                formattedRevenue
                  ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(val)
                  : val
              }`;
            },
            footer: (items: TooltipItem<'bar'>[]) => {
              const total = items.reduce((sum: number, item: TooltipItem<'bar'>) => sum + (item.parsed.y ?? 0), 0); // sum of all users
              if (isActivityFilter) {
                if (salesValueMetric === 'deals') {
                  return `Total: ${total}`;
                }
                return `Total minutes: ${total}`;
              }
              if (metricFilter === 'commission_ratio') {
                if (salesValueMetric === 'deals') {
                  return `Total commission (all users): ₹${new Intl.NumberFormat(
                    'en-IN',
                    { maximumFractionDigits: 0 },
                  ).format(total)}`;
                }
                return `Total percentage (all users): ${total.toFixed(1)}%`;
              }
              if (salesValueMetric === 'deals') {
                return `Total deals (all users): ${total}`;
              }
              return `Total amount (all users): ₹${new Intl.NumberFormat('en-IN', {
                maximumFractionDigits: 0,
              }).format(total)}`;
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          barPercentage: 1,
          categoryPercentage: 1,
          title: {
            display: true,
            text: year ? `Months (${year})` : 'Months',
          },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          ticks: {
            precision: 0,
          },
          title: {
            display: true,
            text: isActivityFilter
              ? salesValueMetric === 'deals'
                ? 'Count'
                : 'Minutes'
              : metricFilter === 'commission_ratio'
                ? salesValueMetric === 'deals'
                  ? 'Commission (₹)'
                  : 'Commission (%)'
                : salesValueMetric === 'deals'
                  ? 'Deals'
                  : 'Amount (₹)',
          },
          suggestedMax: maxYAxis || undefined,
        },
      },
    }),
    [year, maxYAxis, salesValueMetric, formattedRevenue, metricFilter, isActivityFilter],
  );

  // Deals status (won / lost / open) chart data
  const { dealsChartData, dealsMaxYAxis } = useMemo(() => {
    if (!dealsStatusMonths.length) {
      return {
        dealsChartData: {
          labels: MONTH_LABELS,
          datasets: [],
        },
        dealsMaxYAxis: 0,
      };
    }

    // Start from raw months and then apply (in order of precedence):
    // 1) Pipeline filter (per‑pipeline breakdown)
    // 2) Manager filter (per‑user breakdown)
    // 3) Category filter (per‑category breakdown)
    const monthsForChart = (() => {
      // Pipeline filter: show only that pipeline's won/lost/open counts.
      if (filterPipeline) {
        return dealsStatusMonths.map((m) => {
          const pipeRow = m.pipelines?.find((p) => p.pipelineId === filterPipeline);
          if (!pipeRow) {
            return {
              ...m,
              wonCount: 0,
              wonValue: 0,
              lostCount: 0,
              lostValue: 0,
              inProgressCount: 0,
              inProgressValue: 0,
            };
          }
          return {
            ...m,
            wonCount: pipeRow.wonCount,
            wonValue: pipeRow.wonValue,
            lostCount: pipeRow.lostCount,
            lostValue: pipeRow.lostValue,
            inProgressCount: pipeRow.inProgressCount,
            inProgressValue: pipeRow.inProgressValue,
          };
        });
      }

      // Manager filter: show only that manager's won/lost/open counts.
      if (filterManager) {
        return dealsStatusMonths.map((m) => {
          const userRow = m.users?.find((u) => u.userId === filterManager);
          if (!userRow) {
            return {
              ...m,
              wonCount: 0,
              wonValue: 0,
              lostCount: 0,
              lostValue: 0,
              inProgressCount: 0,
              inProgressValue: 0,
            };
          }
          return {
            ...m,
            wonCount: userRow.wonCount,
            wonValue: userRow.wonValue,
            lostCount: userRow.lostCount,
            lostValue: userRow.lostValue,
            inProgressCount: userRow.inProgressCount,
            inProgressValue: userRow.inProgressValue,
          };
        });
      }

      // Category filter: use per-category breakdown.
      if (filterCategory) {
        const categoryLabel = categoryLabelById.get(String(filterCategory));
        if (!categoryLabel) {
          return dealsStatusMonths;
        }
        return dealsStatusMonths.map((m) => {
          const cat = m.categories?.find((c) => c.category === categoryLabel);
          if (!cat) {
            // No data for this category in this month – treat as zeros.
            return {
              ...m,
              wonCount: 0,
              wonValue: 0,
              lostCount: 0,
              lostValue: 0,
              inProgressCount: 0,
              inProgressValue: 0,
            };
          }
          return {
            ...m,
            wonCount: cat.wonCount,
            wonValue: cat.wonValue,
            lostCount: cat.lostCount,
            lostValue: cat.lostValue,
            inProgressCount: cat.inProgressCount,
            inProgressValue: cat.inProgressValue,
          };
        });
      }

      // No extra filter.
      return dealsStatusMonths;
    })();

    const wonSeries =
      dealsValueMetric === 'deals'
        ? monthsForChart.map((m) => m.wonCount || 0)
        : monthsForChart.map((m) => m.wonValue || 0);
    const lostSeries =
      dealsValueMetric === 'deals'
        ? monthsForChart.map((m) => m.lostCount || 0)
        : monthsForChart.map((m) => m.lostValue || 0);
    const openSeries =
      dealsValueMetric === 'deals'
        ? monthsForChart.map((m) => m.inProgressCount || 0)
        : monthsForChart.map((m) => m.inProgressValue || 0);

    const monthTotals = wonSeries.map(
      (v, idx) => v + (lostSeries[idx] || 0) + (openSeries[idx] || 0),
    );
    const max = Math.max(...monthTotals);

    return {
      dealsChartData: {
        labels: MONTH_LABELS,
        datasets: [
          {
            label: 'Won',
            data: wonSeries,
            backgroundColor: '#22c55e',
            stack: 'status',
            borderRadius: 0,
            borderSkipped: false as const,
            maxBarThickness: 40,
          },
          {
            label: 'Lost',
            data: lostSeries,
            backgroundColor: '#fb7185',
            stack: 'status',
            borderRadius: 0,
            borderSkipped: false as const,
            maxBarThickness: 40,
          },
          {
            label: 'Open',
            data: openSeries,
            backgroundColor: '#facc15',
            stack: 'status',
            borderRadius: 0,
            borderSkipped: false as const,
            maxBarThickness: 40,
          },
        ],
      },
      dealsMaxYAxis: max,
    };
  }, [dealsStatusMonths, dealsValueMetric, filterPipeline, filterManager, filterCategory, categoryLabelById]);

  // Average Deal Timeline: line chart — X = stage names, single month from dropdown
  const averageDealTimelineChartData = useMemo(() => {
    const byMonth = averageDealTimeline?.byMonth ?? [];
    if (!byMonth.length) return null;
    const monthKey = selectedTimelineMonth || byMonth[0]?.month;
    const monthObj = byMonth.find((m) => m.month === monthKey) ?? byMonth[0];
    const stages = monthObj?.byStageName ?? [];
    if (!stages.length) return null;

    const normalize = (name: string) => name.toLowerCase().trim();
    const stageByKey = new Map<string, { stageName: string; avgDaysInStage: number }>();
    for (const s of stages) {
      const key = normalize(s.stageName);
      if (!stageByKey.has(key)) stageByKey.set(key, { stageName: s.stageName, avgDaysInStage: s.avgDaysInStage });
    }

    const labels: string[] = [];
    const data: number[] = [];
    for (const orderLabel of DEAL_TIMELINE_STAGE_ORDER) {
      const key = normalize(orderLabel);
      const match = stageByKey.get(key) ?? (key === 'meeting schedule' ? stageByKey.get('meeting scheduled') : undefined);
      labels.push(orderLabel);
      data.push(match ? match.avgDaysInStage : 0);
    }

    return {
      labels,
      datasets: [
        {
          label: monthObj.month,
          data,
          borderColor: '#0ea5e9',
          backgroundColor: '#0ea5e920',
          borderWidth: 2,
          fill: true,
          tension: 0.2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#0ea5e9',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
        },
      ],
    };
  }, [averageDealTimeline, selectedTimelineMonth]);

  const averageDealTimelineChartOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'nearest',
          intersect: true,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'line'>) => {
              const stageIdx = ctx.dataIndex;
              const stageName = (ctx.chart.data.labels ?? [])[stageIdx] as string;
              const byMonth = averageDealTimeline?.byMonth ?? [];
              const monthKey = selectedTimelineMonth || byMonth[0]?.month;
              const monthObj = byMonth.find((m) => m.month === monthKey);
              const norm = (n: string) => n.toLowerCase().trim();
              const stage = monthObj?.byStageName?.find(
                (s) =>
                  norm(s.stageName) === norm(stageName) ||
                  (norm(stageName) === 'meeting schedule' && norm(s.stageName) === 'meeting scheduled'),
              );
              const avg = ctx.parsed.y ?? 0;
              const visits = stage?.visitCount ?? 0;
              return [`Avg: ${Number(avg).toFixed(2)} days`, `Visits: ${visits}`];
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Stage' },
          ticks: { maxRotation: 45, minRotation: 0 },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Avg days in stage' },
          ticks: { precision: 1 },
        },
      },
    }),
    [averageDealTimeline, selectedTimelineMonth],
  );

  // Average Deal Timeline (Diverted deals only, all time): line chart — X = stage names
  const averageDealTimelineDivertedChartData = useMemo(() => {
    const stages = averageDealTimelineDiverted?.byStageName ?? [];
    if (!stages.length) return null;

    const normalize = (name: string) => name.toLowerCase().trim();
    const stageByKey = new Map<string, { stageName: string; avgDaysInStage: number; visitCount: number }>();
    for (const s of stages) {
      const key = normalize(s.stageName);
      if (!stageByKey.has(key)) {
        let avg = s.avgDaysInStage;
        let visits = s.visitCount;
        if (divertedTimelineStatus !== 'all' && Array.isArray(s.byStatus)) {
          const breakdown = s.byStatus.find((b) => b.status === divertedTimelineStatus);
          if (breakdown) {
            avg = breakdown.avgDaysInStage;
            visits = breakdown.visitCount;
          } else {
            avg = 0;
            visits = 0;
          }
        }
        stageByKey.set(key, { stageName: s.stageName, avgDaysInStage: avg, visitCount: visits });
      }
    }

    const labels: string[] = [];
    const data: number[] = [];
    for (const orderLabel of DEAL_TIMELINE_STAGE_ORDER) {
      const key = normalize(orderLabel);
      const match =
        stageByKey.get(key) ??
        (key === 'meeting schedule' ? stageByKey.get('meeting scheduled') : undefined);
      labels.push(orderLabel);
      data.push(match ? match.avgDaysInStage : 0);
    }

    return {
      labels,
      datasets: [
        {
          label:
            divertedTimelineStatus === 'all'
              ? 'Diverted deals (all statuses)'
              : `Diverted deals – ${divertedTimelineStatus
                  .toLowerCase()
                  .replace('_', ' ')
                  .replace(/\b\w/g, (c) => c.toUpperCase())}`,
          data,
          borderColor: '#22c55e',
          backgroundColor: '#22c55e20',
          borderWidth: 2,
          fill: true,
          tension: 0.2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#22c55e',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
        },
      ],
    };
  }, [averageDealTimelineDiverted, divertedTimelineStatus]);

  const averageDealTimelineDivertedChartOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'nearest',
          intersect: true,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'line'>) => {
              const stageIdx = ctx.dataIndex;
              const stageName = (ctx.chart.data.labels ?? [])[stageIdx] as string;
              const norm = (n: string) => n.toLowerCase().trim();
              const stage = averageDealTimelineDiverted?.byStageName?.find(
                (s) =>
                  norm(s.stageName) === norm(stageName) ||
                  (norm(stageName) === 'meeting schedule' && norm(s.stageName) === 'meeting scheduled'),
              );
              const avg = ctx.parsed.y ?? 0;

              let visits = stage?.visitCount ?? 0;
              if (stage && divertedTimelineStatus !== 'all' && Array.isArray(stage.byStatus)) {
                const breakdown = stage.byStatus.find((b) => b.status === divertedTimelineStatus);
                if (breakdown) {
                  visits = breakdown.visitCount;
                } else {
                  visits = 0;
                }
              }

              const lines = [`Avg: ${Number(avg).toFixed(2)} days`, `Visits: ${visits}`];
              if (divertedTimelineStatus !== 'all') {
                lines.unshift(
                  `Status: ${divertedTimelineStatus
                    .toLowerCase()
                    .replace('_', ' ')
                    .replace(/\b\w/g, (c) => c.toUpperCase())}`,
                );
              }
              return lines;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Stage' },
          ticks: { maxRotation: 45, minRotation: 0 },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Avg days in stage' },
          ticks: { precision: 1 },
        },
      },
    }),
    [averageDealTimelineDiverted, divertedTimelineStatus],
  );

  // Lost deals by stage (all LOST deals, by current stage)
  const lostByStageChartData = useMemo(() => {
    const stages = lostByStage?.stages ?? [];
    if (!stages.length) return null;

    // Normalization helper: ignore case, spaces, underscores, punctuation and
    // treat "&" and "and" as equivalent so that e.g. "Planning & Decor" and
    // "Planning and Decor" both map to "planninganddecor".
    const normalize = (name: string) =>
      name
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/[^a-z0-9]/g, '');

    // Category to filter by:
    // - If a specific category is chosen in the Lost analysis card, use that.
    // - Otherwise, fall back to the global Category filter at the top of the page.
    const effectiveCategoryCode =
      lostCategoryFilter === 'all' ? (filterCategory ?? null) : lostCategoryFilter;

    const stageByKey = new Map<string, { count: number; totalDays: number }>();
    for (const s of stages) {
      const key = normalize(s.stageName);
      let count = s.lostCount;
      if (effectiveCategoryCode && Array.isArray(s.categories)) {
        const code = String(effectiveCategoryCode);
        const label = categoryLabelById.get(code);
        const normalizedCode = normalize(code);
        const normalizedLabel = label ? normalize(label) : null;

        const catRow = s.categories.find((c) => {
          const raw = c.category == null ? '' : String(c.category);
          const value = normalize(raw);
          return value === normalizedCode || (normalizedLabel !== null && value === normalizedLabel);
        });

        count = catRow ? catRow.lostCount : 0;
      }

      const prev = stageByKey.get(key) ?? { count: 0, totalDays: 0 };
      const newCount = prev.count + count;
      const avgDays = Number.isFinite(s.avgDaysToLost) ? s.avgDaysToLost : 0;
      const newTotalDays = prev.totalDays + count * avgDays;
      stageByKey.set(key, { count: newCount, totalDays: newTotalDays });
    }

    const labels: string[] = [];
    const counts: number[] = [];
    const avgDaysSeries: number[] = [];
    for (const orderLabel of DEAL_TIMELINE_STAGE_ORDER) {
      const key = normalize(orderLabel);
      const stats =
        stageByKey.get(key) ??
        (key === 'meeting schedule' ? stageByKey.get('meeting scheduled') : undefined);
      const count = stats?.count ?? 0;
      const avgDays =
        stats && stats.count > 0 ? stats.totalDays / stats.count : 0;
      labels.push(orderLabel);
      counts.push(count);
      avgDaysSeries.push(avgDays);
    }

    return {
      labels,
      datasets: [
        {
          label: (() => {
            if (!effectiveCategoryCode) {
              return 'Lost deals count';
            }
            const display =
              categoryLabelById.get(String(effectiveCategoryCode)) ?? String(effectiveCategoryCode);
            return `Lost deals – ${display}`;
          })(),
          data: counts,
          borderColor: '#ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.08)',
          borderWidth: 2,
          fill: true,
          tension: 0.2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#ef4444',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          yAxisID: 'y',
          order: 1,
        },
        {
          label: 'Avg days to lost',
          data: avgDaysSeries,
          borderColor: '#0ea5e9',
          backgroundColor: 'rgba(14, 165, 233, 0.18)',
          borderWidth: 2,
          fill: true,
          tension: 0.2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#0ea5e9',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          yAxisID: 'y1',
          order: 2,
        },
      ],
    };
  }, [lostByStage, lostCategoryFilter, filterCategory, categoryLabelById]);

  const lostByStageChartOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'nearest',
          intersect: true,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#fecaca',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'line'>) => {
              const value = ctx.parsed.y ?? 0;
              if (ctx.datasetIndex === 0) {
                return [`Lost deals: ${Number(value).toFixed(0)}`];
              }
              if (ctx.datasetIndex === 1) {
                return [`Avg days to lost: ${Number(value).toFixed(2)} days`];
              }
              return `${ctx.formattedValue}`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Stage' },
          ticks: { maxRotation: 45, minRotation: 0 },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Lost deals count' },
          ticks: { precision: 0 },
        },
        y1: {
          position: 'right',
          beginAtZero: true,
          title: { display: true, text: 'Avg days to lost' },
          grid: { drawOnChartArea: false },
        },
      },
    }),
    [],
  );

  const dealsChartOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          footerColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'bar'>) => {
              const val = ctx.parsed.y ?? 0;
              if (!val) return '';
              if (dealsValueMetric === 'deals') {
                return `${ctx.dataset.label || ''}: ${val} deals`;
              }
              return `${ctx.dataset.label || ''}: ₹${new Intl.NumberFormat('en-IN', {
                maximumFractionDigits: 0,
              }).format(val)}`;
            },
            footer: (items: TooltipItem<'bar'>[]) => {
              const total = items.reduce((sum: number, item: TooltipItem<'bar'>) => sum + (item.parsed.y ?? 0), 0);
              if (dealsValueMetric === 'deals') {
                return `Total deals: ${total}`;
              }
              return `Total amount: ₹${new Intl.NumberFormat('en-IN', {
                maximumFractionDigits: 0,
              }).format(total)}`;
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          barPercentage: 1,
          categoryPercentage: 1,
          title: {
            display: true,
            text: year ? `Months (${year})` : 'Months',
          },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          ticks: {
            precision: 0,
          },
          title: {
            display: true,
            text: dealsValueMetric === 'deals' ? 'Deals' : 'Amount (₹)',
          },
          suggestedMax: dealsMaxYAxis || undefined,
        },
      },
    }),
    [year, dealsMaxYAxis, dealsValueMetric],
  );

  // Organization performance pie chart, by org across selected metric/status/month/category
  const orgPieEntries = useMemo(() => {
    if (!orgDealsStatus || !orgDealsStatus.organizations?.length) {
      return [];
    }

    // Compute value per organization based on selected month:
    // 0 = full-year wonValueAll, otherwise use that month's wonValue
    const orgEntries = orgDealsStatus.organizations
      .filter((org) =>
        orgCategoryFilter === 'all' ||
        !org.organizationCategory ||
        org.organizationCategory === orgCategoryFilter,
      )
      // Optional manager (owner) filter: when an owner is selected in the
      // Organization performance card, only include organizations owned
      // by that manager. 0 = All owners.
      .filter((org) => orgOwnerFilter === 0 || org.ownerId === orgOwnerFilter)
      .map((org) => {
        let value = 0;

        if (orgSelectedMonth && orgSelectedMonth >= 1 && orgSelectedMonth <= 12) {
          const monthRow = org.months?.find((m) => m.month === orgSelectedMonth);
          if (orgStatus === 'won') {
            value = orgMetric === 'count' ? (monthRow?.wonCount ?? 0) : (monthRow?.wonValue ?? 0);
          } else {
            value = orgMetric === 'count' ? (monthRow?.lostCount ?? 0) : (monthRow?.lostValue ?? 0);
          }
        } else {
          if (orgStatus === 'won') {
            value = orgMetric === 'count' ? (org.wonCountAll ?? 0) : (org.wonValueAll ?? 0);
          } else {
            value = orgMetric === 'count' ? (org.lostCountAll ?? 0) : (org.lostValueAll ?? 0);
          }
        }

        return {
          organizationId: org.organizationId,
          organizationName: org.organizationName || `Org #${org.organizationId}`,
          value,
        };
      })
      .filter((e) => e.value > 0);

    if (!orgEntries.length) return [];

    // Highest value first for a readable legend
    return orgEntries.sort((a, b) => b.value - a.value);
  }, [orgDealsStatus, orgSelectedMonth, orgMetric, orgStatus, orgCategoryFilter, orgOwnerFilter]);

  const orgPieData = useMemo(() => {
    if (!orgPieEntries.length) return null;

    return {
      labels: orgPieEntries.map((e) => e.organizationName),
      datasets: [
        {
          data: orgPieEntries.map((e) => e.value),
          backgroundColor: orgPieEntries.map((_, idx) => ORG_PALETTE[idx % ORG_PALETTE.length]),
          borderColor: 'transparent',
          borderWidth: 0,
        },
      ],
    };
  }, [orgPieEntries]);

  // Organization stacked bar chart (months on X, organizations stacked) – memo kept for potential future use
  useMemo(() => {
    if (!orgDealsStatus || !orgDealsStatus.organizations?.length) {
      return {
        orgStackedData: {
          labels: MONTH_LABELS,
          datasets: [],
        },
        orgStackedMax: 0,
      };
    }

    const filteredOrgs = orgDealsStatus.organizations
      .filter(
        (org) =>
          orgCategoryFilter === 'all' ||
          !org.organizationCategory ||
          org.organizationCategory === orgCategoryFilter,
      )
      // Manager (owner) filter: only include orgs owned by the selected manager (0 = All)
      .filter((org) => orgOwnerFilter === 0 || org.ownerId === orgOwnerFilter);

    if (!filteredOrgs.length) {
      return {
        orgStackedData: {
          labels: MONTH_LABELS,
          datasets: [],
        },
        orgStackedMax: 0,
      };
    }

    const labels = MONTH_LABELS;

    const datasets = filteredOrgs.map((org, idx) => {
      const data = labels.map((_, monthIdx) => {
        const month = monthIdx + 1;
        const monthRow = org.months?.find((m) => m.month === month);
        if (!monthRow) return 0;
        if (orgStatus === 'won') {
          return orgMetric === 'count' ? monthRow.wonCount ?? 0 : monthRow.wonValue ?? 0;
        }
        // lost
        return orgMetric === 'count' ? monthRow.lostCount ?? 0 : monthRow.lostValue ?? 0;
      });

      return {
        label: org.organizationName || `Org #${org.organizationId}`,
        data,
        backgroundColor: ORG_PALETTE[idx % ORG_PALETTE.length],
        stack: 'orgs',
        borderRadius: 0,
        borderSkipped: false as const,
        maxBarThickness: 40,
      };
    });

    const monthTotals = labels.map((_, monthIdx) =>
      datasets.reduce(
        (sum, ds) => sum + ((ds.data[monthIdx] as number | undefined) || 0),
        0,
      ),
    );
    const max = Math.max(0, ...monthTotals);

    return {
      orgStackedMax: max,
    };
  }, [orgDealsStatus, orgMetric, orgStatus, orgCategoryFilter, orgOwnerFilter]);

  const orgPieOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'doughnut'>) => {
              const label = ctx.label || '';
              const val = ctx.parsed ?? 0;
              if (!val) return '';
              if (orgMetric === 'count') {
                // For count metric, just show the raw count (no currency)
                return `${label}: ${val}`;
              }
              return `${label}: ₹${new Intl.NumberFormat('en-IN', {
                maximumFractionDigits: 0,
              }).format(val)}`;
            },
          },
        },
      },
      cutout: '0%', // full pie
    }),
    [orgMetric],
  );

  // Lost reasons donut (percentage of lost deals by reason)
  const LOST_REASON_ORDER = useMemo(
    () => [
      'Slot Not Open',
      'Not Interested',
      'Date Postponed',
      'Not Available',
      'Ghosted',
      'Budget Issue',
      'Booked Someone Else',
    ],
    [],
  );

  const normalizedLostReasons = useMemo(() => {
    const apiReasons = lostReasons?.reasons ?? [];
    const byReason = new Map<string, number>();
    apiReasons.forEach((r) => {
      const key = (r.reason ?? '').trim();
      if (!key) return;
      byReason.set(key, (byReason.get(key) ?? 0) + (r.count ?? 0));
    });

    // Always show the canonical 7 (even if 0), then append any extra reasons from API.
    const ordered = LOST_REASON_ORDER.map((reason) => ({
      reason,
      count: byReason.get(reason) ?? 0,
    }));

    const extras = Array.from(byReason.entries())
      .filter(([reason]) => !LOST_REASON_ORDER.includes(reason))
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => ({ reason, count }));

    return [...ordered, ...extras];
  }, [lostReasons, LOST_REASON_ORDER]);

  const lostReasonsData = useMemo(() => {
    if (!lostReasons || !normalizedLostReasons.length) {
      return null;
    }

    const labels = normalizedLostReasons.map((r) => r.reason);
    const counts = normalizedLostReasons.map((r) => r.count);

    return {
      labels,
      datasets: [
        {
          data: counts,
          backgroundColor: labels.map((_, idx) => ORG_PALETTE[idx % ORG_PALETTE.length]),
          borderColor: 'transparent',
          borderWidth: 0,
        },
      ],
    };
  }, [lostReasons, normalizedLostReasons]);

  const lostReasonsOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'doughnut'>) => {
              const label = ctx.label || '';
              const val = ctx.parsed ?? 0;
              if (!val || !lostReasons?.totalLostDeals) return '';
              const pct = (val / lostReasons.totalLostDeals) * 100;
              return `${label}: ${val} (${pct.toFixed(1)}%)`;
            },
          },
        },
      },
      cutout: '60%',
    }),
    [lostReasons],
  );

  // Deals to use for Divert chart (won or all): from monthly (when year provided) filtered by month, or allTime
  const divertDealsForChart = useMemo(() => {
    const sourceReport =
      divertDealFilter === 'won' ? dealDivertReport : dealDivertReportAll;

    if (!sourceReport) {
      return [];
    }
    const { allTime, monthly } = sourceReport;

    if (monthly && Array.isArray(monthly.months)) {
      if (divertMonthFilter >= 1 && divertMonthFilter <= 12) {
        const monthRow = monthly.months.find((m) => m.month === divertMonthFilter);
        return monthRow?.deals ?? [];
      }
      // All months: aggregate
      return monthly.months.flatMap((m) => m.deals ?? []);
    }

    return allTime?.deals ?? [];
  }, [dealDivertReport, dealDivertReportAll, divertMonthFilter, divertDealFilter]);

  // Process deal divert report: rank users by diverted deals won (most to least),
  // grouped either by "to" (recipient) or "from" (who diverted) user
  const divertDealsByUser = useMemo(() => {
    if (!divertDealsForChart.length) {
      return [];
    }

    // Group deals by selected user dimension
    const userMap = new Map<number, { userId: number; userName: string; email: string; dealCount: number; totalValue: number }>();

    divertDealsForChart.forEach((deal) => {
      const isTo = divertDirection === 'to';
      const userId = isTo
        ? deal.divertedToUserId ?? deal.ownerId
        : deal.divertedByUserId ?? deal.ownerId;

      if (!userId) {
        return;
      }

      const userName =
        (isTo
          ? deal.divertedToUserName || deal.divertedToUserEmail
          : deal.divertedByUserName || deal.divertedByUserEmail) ||
        deal.ownerName ||
        deal.ownerEmail ||
        `User ${userId}`;

      const email =
        (isTo ? deal.divertedToUserEmail : deal.divertedByUserEmail) ||
        deal.ownerEmail ||
        '';

      const existing = userMap.get(userId);

      if (existing) {
        existing.dealCount += 1;
        existing.totalValue += deal.dealValue ?? 0;
      } else {
        userMap.set(userId, {
          userId,
          userName,
          email,
          dealCount: 1,
          totalValue: deal.dealValue ?? 0,
        });
      }
    });

    // Convert to array and sort by deal count (most to least)
    return Array.from(userMap.values()).sort((a, b) => b.dealCount - a.dealCount);
  }, [divertDealsForChart, divertDirection]);

  // Unified list for chart, derived from per-deal data (won or all)
  const divertByUserForChart = divertDealsByUser;
  const isDivertChartWon = divertDealFilter === 'won';

  // Deals for the selected user (when a bar is clicked) — same grouping as divertDealsByUser
  const selectedDivertUserDeals = useMemo((): DealDivertReportDealRow[] => {
    if (selectedDivertUserId == null || !divertDealsForChart.length) return [];
    const isTo = divertDirection === 'to';
    return divertDealsForChart.filter((deal) => {
      const userId = isTo ? deal.divertedToUserId ?? deal.ownerId : deal.divertedByUserId ?? deal.ownerId;
      return userId === selectedDivertUserId;
    });
  }, [selectedDivertUserId, divertDealsForChart, divertDirection]);

  const selectedDivertUserName = useMemo(() => {
    if (selectedDivertUserId == null) return null;
    const u = divertByUserForChart.find((u) => u.userId === selectedDivertUserId);
    return u?.userName ?? null;
  }, [selectedDivertUserId, divertByUserForChart]);

  // Chart data for divert deals by user (won or all)
  const divertDealsChartData = useMemo(() => {
    if (!divertByUserForChart.length) {
      return null;
    }

    // Take top 10 users
    const topUsers = divertByUserForChart.slice(0, 10);

    return {
      labels: topUsers.map((u) => u.userName),
      datasets: [
        {
          label: isDivertChartWon ? 'Diverted Deals Won' : 'Diverted Deals',
          data: topUsers.map((u) => u.dealCount),
          backgroundColor: topUsers.map((_, idx) => ORG_PALETTE[idx % ORG_PALETTE.length]),
        },
      ],
    };
  }, [divertByUserForChart, isDivertChartWon]);

  const divertDealsChartOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const, // Horizontal bar chart
      onClick: (_event, elements) => {
        if (elements.length > 0 && divertByUserForChart.length > 0) {
          const dataIndex = elements[0].index;
          if (dataIndex >= 0 && dataIndex < divertByUserForChart.length) {
            const user = divertByUserForChart[dataIndex];
            setSelectedDivertUserId(user.userId);
          }
        }
      },
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'bar'>) => {
              const val = ctx.parsed.x ?? 0;
              const user = divertByUserForChart[ctx.dataIndex];
              const totalValue = user?.totalValue ?? 0;
              if (totalValue > 0) {
                return `${val} deals (₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(totalValue)})`;
              }
              return `${val} deals`;
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: {
            precision: 0,
          },
          title: {
            display: true,
            text: isDivertChartWon ? 'Number of Diverted Deals Won' : 'Number of Diverted Deals',
          },
        },
        y: {
          title: {
            display: true,
            text: 'User',
          },
          ticks: {
            display: false,
          },
        },
      },
    }),
    [divertByUserForChart, isDivertChartWon],
  );

  const handleClearDivertSelection = useCallback(() => {
    setSelectedDivertUserId(null);
  }, []);

  useEffect(() => {
    setSelectedDivertUserId(null);
  }, [divertMonthFilter, divertDirection, divertDealFilter]);

  // Instagram Deals by Organization line chart data (organizations on X-axis)
  const instagramDealsChartData = useMemo(() => {
    if (!instagramDealsReport) {
      return null;
    }

    const { allTime, monthly } = instagramDealsReport;
    let orgs: typeof allTime.organizations = [];

    // If a specific month is selected, use monthly data for that month
    if (instagramMonthFilter >= 1 && instagramMonthFilter <= 12) {
      if (monthly && Array.isArray(monthly.months)) {
        const monthRow = monthly.months.find((m) => m.month === instagramMonthFilter);
        if (monthRow?.organizations && Array.isArray(monthRow.organizations)) {
          orgs = monthRow.organizations;
        }
      }
    } else {
      // For "All months" (instagramMonthFilter === 0), use allTime.organizations
      if (allTime?.organizations && Array.isArray(allTime.organizations)) {
        orgs = allTime.organizations;
      }
    }

    if (orgs.length === 0) {
      return null;
    }

    // Put "testing" and "CRM testing" at the end; keep others in original order
    const norm = (s: string) => s.toLowerCase().trim();
    const isTestingOrCrm = (name: string) => {
      const n = norm(name);
      return n === 'testing' || n === 'crm testing';
    };
    const rest = orgs.filter((o) => !isTestingOrCrm(o.organizationName));
    const testingOrgs = orgs.filter((o) => isTestingOrCrm(o.organizationName));
    const testingFirst = testingOrgs.sort((a, b) => {
      const aNorm = norm(a.organizationName);
      const bNorm = norm(b.organizationName);
      if (aNorm === 'testing' && bNorm === 'crm testing') return -1;
      if (aNorm === 'crm testing' && bNorm === 'testing') return 1;
      return 0;
    });
    const orderedOrgs = [...rest, ...testingFirst];

    // Extract organization names and values based on status filter
    const labels = orderedOrgs.map((org) => org.organizationName);
    const data = orderedOrgs.map((org) => {
      if (instagramStatusFilter === 'won') {
        return instagramMetric === 'count'
          ? (org.totalWonDeals ?? 0)
          : (org.totalWonValue ?? 0);
      } else if (instagramStatusFilter === 'lost') {
        return instagramMetric === 'count'
          ? (org.totalLostDeals ?? 0)
          : (org.totalLostValue ?? 0);
      } else {
        // 'all' - use total deals/value
        return instagramMetric === 'count' ? org.totalDeals : org.totalValue;
      }
    });

    // Determine label based on status filter
    let label = instagramMetric === 'count' ? 'Instagram Deals Count' : 'Instagram Deals Amount';
    if (instagramStatusFilter === 'won') {
      label = instagramMetric === 'count' ? 'Instagram Won Deals Count' : 'Instagram Won Deals Amount';
    } else if (instagramStatusFilter === 'lost') {
      label = instagramMetric === 'count' ? 'Instagram Lost Deals Count' : 'Instagram Lost Deals Amount';
    }

    return {
      labels,
      datasets: [
        {
          label,
          data,
          borderColor: '#a855f7', // Purple color
          backgroundColor: '#a855f720', // Light purple with transparency
          borderWidth: 2,
          fill: false,
          tension: 0.1, // Slight smoothing
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#a855f7',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
        },
      ],
    };
  }, [instagramDealsReport, instagramMetric, instagramStatusFilter, instagramMonthFilter]);

  const instagramDealsChartOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false, // Hide legend as shown in reference image
        },
        tooltip: {
          mode: 'nearest',
          intersect: true,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            title: (items) => {
              return items[0]?.label || '';
            },
            label: (ctx: TooltipItem<'line'>) => {
              const val = ctx.parsed.y ?? 0;
              if (instagramMetric === 'count') {
                return `${val} deals`;
              } else {
                return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(val)}`;
              }
            },
          },
        },
      },
      scales: {
        x: {
          title: {
            display: true,
            text: 'Organization',
            font: {
              size: 12,
              weight: 'bold',
            },
          },
          grid: {
            display: true,
            color: '#e5e7eb',
            borderDash: [5, 5], // Dashed lines
            drawBorder: false,
            drawOnChartArea: true,
          },
          ticks: {
            maxRotation: 45,
            minRotation: 45,
            font: {
              size: 10,
            },
          },
        },
        y: {
          beginAtZero: true,
          ticks: {
            precision: 0,
            font: {
              size: 10,
            },
          },
          title: {
            display: true,
            text: instagramMetric === 'count' ? 'Count' : 'Amount (₹)',
            font: {
              size: 12,
              weight: 'bold',
            },
          },
          grid: {
            color: '#e5e7eb',
            drawBorder: false,
          },
        },
      },
    }),
    [instagramMetric],
  );

  // Helper functions for date formatting
  const formatDateForInput = (dateStr: string): string => {
    // Convert DD/MM/YYYY to YYYY-MM-DD for input
    if (!dateStr) return '';
    const parts = dateStr.split('/');
    if (parts.length === 3) {
      const [dd, mm, yyyy] = parts;
      return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    }
    // If already in YYYY-MM-DD format, return as is
    if (dateStr.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return dateStr;
    }
    return dateStr;
  };

  const formatDateForDisplay = (date: Date): string => {
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  // Calculate date range based on preset
  const calculateDateRange = (preset: typeof datePreset): { start: string; end: string } => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    let start: Date;
    let end: Date;

    switch (preset) {
      case 'this_week': {
        // Start of week (Monday)
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Adjust when day is Sunday
        start = new Date(now.getFullYear(), now.getMonth(), diff);
        start.setHours(0, 0, 0, 0);
        // End of week (Sunday)
        end = new Date(start);
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        break;
      }
      case 'last_week': {
        // Start of last week (Monday)
        const day = now.getDay();
        const diff = now.getDate() - day + (day === 0 ? -6 : 1) - 7;
        start = new Date(now.getFullYear(), now.getMonth(), diff);
        start.setHours(0, 0, 0, 0);
        // End of last week (Sunday)
        end = new Date(start);
        end.setDate(start.getDate() + 6);
        end.setHours(23, 59, 59, 999);
        break;
      }
      case 'this_month': {
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        start.setHours(0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        end.setHours(23, 59, 59, 999);
        break;
      }
      case 'last_month': {
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        start.setHours(0, 0, 0, 0);
        end = new Date(now.getFullYear(), now.getMonth(), 0);
        end.setHours(23, 59, 59, 999);
        break;
      }
      case 'this_year': {
        start = new Date(now.getFullYear(), 0, 1);
        start.setHours(0, 0, 0, 0);
        end = new Date(now.getFullYear(), 11, 31);
        end.setHours(23, 59, 59, 999);
        break;
      }
      case 'custom':
      default:
        // Return current dateRange for custom
        return dateRange;
    }

    return {
      start: formatDateForDisplay(start),
      end: formatDateForDisplay(end),
    };
  };

  // Handle date preset change
  const handleDatePresetChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const preset = e.target.value as typeof datePreset;
    setDatePreset(preset);
    if (preset !== 'custom') {
      const newRange = calculateDateRange(preset);
      setDateRange(newRange);
    }
  };

  const handleDateFromChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setDateRange((prev) => ({
      ...prev,
      start: value ? formatDateForDisplay(new Date(value)) : '',
    }));
    // If custom dates are changed, set preset to custom
    if (datePreset !== 'custom') {
      setDatePreset('custom');
    }
  };

  const handleDateToChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setDateRange((prev) => ({
      ...prev,
      end: value ? formatDateForDisplay(new Date(value)) : '',
    }));
    // If custom dates are changed, set preset to custom
    if (datePreset !== 'custom') {
      setDatePreset('custom');
    }
  };

  const handleAcceptEditRequest = async (requestId: number) => {
    const confirmed = window.confirm('Accept this won‑deal edit request and update the deal?');
    if (!confirmed) return;

    try {
      await dealsApi.acceptEditRequest(requestId, {});
      await loadPendingEditRequests();
    } catch (err) {
      console.error('Failed to accept won‑deal edit request', err);
      window.alert('Failed to accept edit request. Please try again.');
    }
  };

  const handleRejectEditRequest = async (requestId: number) => {
    const confirmed = window.confirm('Reject this won‑deal edit request?');
    if (!confirmed) return;

    try {
      await dealsApi.rejectEditRequest(requestId, {});
      await loadPendingEditRequests();
    } catch (err) {
      console.error('Failed to reject won‑deal edit request', err);
      window.alert('Failed to reject edit request. Please try again.');
    }
  };

  const toggleEditRequestExpanded = (requestId: number) => {
    setExpandedEditRequestId((prev) => (prev === requestId ? null : requestId));
  };

  const prettyChangeValue = (value: unknown): string => {
    if (value === null || value === undefined || value === '') return '—';
    if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  };

  const editRequestFieldLabel = (key: string): string => {
    const labels: Record<string, string> = {
      name: 'Deal name',
      value: 'Value',
      venue: 'Venue',
      city: 'City',
      notes: 'Notes',
      phoneNumber: 'Phone',
      email: 'Email',
      source: 'Source',
      subSource: 'Sub source',
      commissionAmount: 'Commission',
      organizationId: 'Organization',
      pipelineId: 'Pipeline',
      stageId: 'Stage',
      ownerId: 'Owner',
      eventDate: 'Event date',
      eventDates: 'Event dates',
      eventDateDetails: 'Event date details',
      labelIds: 'Labels',
      labelId: 'Label',
      probability: 'Probability',
      expectedCloseDate: 'Expected close date',
      eventType: 'Event type',
    };
    return labels[key] ?? key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()).trim();
  };

  const getPreviousValueForChangeKey = (deal: DealEditRequest['currentDeal'], key: string): unknown => {
    if (!deal) return undefined;
    const d = deal as unknown as Record<string, unknown>;
    if (key === 'eventDates' && d.eventDates === undefined && d.eventDate !== undefined) {
      return d.eventDate;
    }
    return d[key];
  };

  const getRequestDiffRows = (req: DealEditRequest): Array<{ key: string; label: string; previous: string; next: string }> => {
    if (!req.changes || !req.currentDeal) return [];
    const rows: Array<{ key: string; label: string; previous: string; next: string }> = [];
    Object.entries(req.changes).forEach(([key, nextValue]) => {
      if (nextValue === null) return;
      const prevValue = getPreviousValueForChangeKey(req.currentDeal, key);
      const previous = prettyChangeValue(prevValue);
      const next = prettyChangeValue(nextValue);
      rows.push({
        key,
        label: editRequestFieldLabel(key),
        previous,
        next,
      });
    });
    return rows;
  };

  return (
    <div className="role-dashboard-page">
      {isEditRequestsModalOpen && (
        <div className="edit-requests-overlay" onClick={closeEditRequestsModal}>
          <div className="edit-requests-modal" onClick={(e) => e.stopPropagation()}>
            <div className="edit-requests-header">
              <div className="edit-requests-title-row">
                <span className="edit-requests-title">Won deal edit requests</span>
                <span
                  className={`edit-requests-count-badge ${
                    pendingEditRequests.length > 0 ? 'has-pending' : 'no-pending'
                  }`}
                >
                  {isLoadingPendingEditRequests ? 'Loading...' : `${pendingEditRequests.length} pending`}
                </span>
              </div>
              <div className="edit-requests-header-actions">
                <button
                  type="button"
                  onClick={() => void loadPendingEditRequests()}
                  className="edit-requests-secondary-btn"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={closeEditRequestsModal}
                  className="edit-requests-secondary-btn"
                >
                  Close
                </button>
              </div>
            </div>

            {pendingEditRequestsError && (
              <div className="edit-requests-error">
                {pendingEditRequestsError}
              </div>
            )}

            {!isLoadingPendingEditRequests && pendingEditRequests.length > 0 && (
              <div className="edit-requests-list">
                {pendingEditRequests.map((req) => (
                  <div key={req.id} className="edit-request-card">
                    <div className="edit-request-card-main">
                      <button
                        type="button"
                        onClick={() => toggleEditRequestExpanded(req.id)}
                        className="edit-request-toggle"
                      >
                        <div className="edit-request-deal-title">
                          <span
                            role="link"
                            tabIndex={0}
                            className="edit-request-deal-link"
                            title="Open deal in new tab"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.open(`/deals/${req.dealId}`, '_blank', 'noopener');
                            }}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter' && e.key !== ' ') return;
                              e.stopPropagation();
                              window.open(`/deals/${req.dealId}`, '_blank', 'noopener');
                            }}
                          >
                            <span className="edit-request-deal-id-pill">{req.dealId}</span>
                            <span className="edit-request-deal-name">{req.currentDeal?.name}</span>
                          </span>
                        </div>
                        <div className="edit-request-meta">
                          Requested by {req.requestedByName} on {new Date(req.createdAt).toLocaleString()}
                        </div>
                        <div className="edit-request-expand-hint">
                          {expandedEditRequestId === req.id ? 'Hide requested changes' : 'Click to view requested changes'}
                        </div>
                      </button>
                      {expandedEditRequestId === req.id && (
                        <>
                          {req.reason && (
                            <div className="edit-request-reason">
                              Reason: {req.reason}
                            </div>
                          )}
                          {(() => {
                            const diffRows = getRequestDiffRows(req);
                            if (diffRows.length === 0) {
                              return (
                                <div className="edit-request-empty-diff">
                                  Requested field changes are unavailable in this response.
                                </div>
                              );
                            }
                            return (
                              <div className="edit-request-diff-section">
                                <div className="edit-request-diff-title">
                                  Requested changes (previous → requested)
                                </div>
                                <div className="edit-request-diff-list">
                                  {diffRows.map((row) => (
                                    <div key={row.key} className="edit-request-diff-row">
                                      <div className="edit-request-diff-label">{row.label}</div>
                                      <div className="edit-request-diff-prev">{row.previous}</div>
                                      <div className="edit-request-diff-next">{row.next}</div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </>
                      )}
                    </div>
                    <div className="edit-request-card-actions">
                      <button
                        type="button"
                        onClick={() => void handleAcceptEditRequest(req.id)}
                        className="edit-request-accept-btn"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRejectEditRequest(req.id)}
                        className="edit-request-reject-btn"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!isLoadingPendingEditRequests && pendingEditRequests.length === 0 && !pendingEditRequestsError && (
              <div className="edit-requests-empty">
                No pending won-deal edit requests.
              </div>
            )}
          </div>
        </div>
      )}
      {/* Filter Section */}
      <div style={{ 
        marginBottom: '24px', 
        padding: '16px', 
        background: '#ffffff', 
        borderRadius: '8px',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.1)',
        display: 'flex',
        gap: '16px',
        flexWrap: 'wrap',
        alignItems: 'flex-end'
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '150px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Category</label>
          <select
            value={filterCategory || ''}
            onChange={(e) => setFilterCategory(e.target.value || null)}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer'
            }}
          >
            <option value="">All Categories</option>
            {categoryFilterOptions.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '150px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Manager</label>
          <select
            value={filterManager || ''}
            onChange={(e) => setFilterManager(e.target.value ? Number(e.target.value) : null)}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer'
            }}
          >
            <option value="">All Managers</option>
            {filteredManagers.map((manager) => {
              const displayName = manager.displayName || 
                `${manager.firstName || ''} ${manager.lastName || ''}`.trim() || 
                manager.email || 
                `Manager #${manager.id}`;
              return (
                <option key={manager.id} value={manager.id}>
                  {displayName}
                </option>
              );
            })}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '150px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Pipeline</label>
          <select
            value={filterPipeline || ''}
            onChange={(e) => setFilterPipeline(e.target.value ? Number(e.target.value) : null)}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer'
            }}
          >
            <option value="">All Pipelines</option>
            {filteredPipelines.map((pipeline) => (
              <option key={pipeline.id} value={pipeline.id}>
                {pipeline.name}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '150px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Date Range</label>
          <select
            value={datePreset}
            onChange={handleDatePresetChange}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer'
            }}
          >
            <option value="this_week">This Week</option>
            <option value="last_week">Last Week</option>
            <option value="this_month">This Month</option>
            <option value="last_month">Last Month</option>
            <option value="this_year">This Year</option>
            <option value="custom">Custom</option>
          </select>
        </div>

        {datePreset === 'custom' && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '120px' }}>
              <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Date From</label>
              <input
                type="date"
                value={dateRange.start ? formatDateForInput(dateRange.start) : ''}
                onChange={handleDateFromChange}
                style={{
                  padding: '8px 12px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  fontSize: '0.875rem',
                  background: '#ffffff'
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '120px' }}>
              <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Date To</label>
              <input
                type="date"
                value={dateRange.end ? formatDateForInput(dateRange.end) : ''}
                onChange={handleDateToChange}
                style={{
                  padding: '8px 12px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  fontSize: '0.875rem',
                  background: '#ffffff'
                }}
              />
            </div>
          </>
        )}

        <button
          onClick={() => {
            setFilterCategory(null);
            setFilterManager(null);
            setFilterPipeline(null);
            setDatePreset('this_year');
            const thisYearRange = calculateDateRange('this_year');
            setDateRange(thisYearRange);
          }}
          style={{
            padding: '8px 16px',
            border: '1px solid #d1d5db',
            borderRadius: '6px',
            fontSize: '0.875rem',
            background: '#ffffff',
            cursor: 'pointer',
            color: '#374151',
            fontWeight: 500
          }}
        >
          Clear Filters
        </button>
      </div>

      <section className="role-dashboard-grid admin-dashboard-grid">
        <article className="role-dashboard-card admin-revenue-card">
          <div className="admin-revenue-section admin-revenue-section-top">
            <header className="admin-revenue-header">
              <span className="admin-revenue-label">Business till date</span>
            </header>
            <div className="admin-revenue-value-wrapper">
              <span className="admin-revenue-value">{formattedRevenue}</span>
            </div>
            <div className="admin-revenue-meta">
              <span>Total value of all WON deals till today</span>
              {dealCount !== null && (
                <span className="admin-revenue-meta-sub">
                  ({dealCount} {dealCount === 1 ? 'deal' : 'deals'})
                </span>
              )}
            </div>
          </div>
          <div className="admin-revenue-divider" />
          <div className="admin-revenue-section admin-revenue-section-bottom">
            <header className="admin-revenue-header">
              <span className="admin-revenue-label">Revenue</span>
            </header>
            <div className="admin-revenue-value-wrapper">
              <span className="admin-revenue-value">
                {totalCommission !== null
                  ? `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(
                      totalCommission,
                    )}`
                  : '--'}
              </span>
            </div>
          </div>
          {error && (
            <div style={{ marginTop: 8, fontSize: '0.8rem', color: '#b91c1c' }}>
              {error}
            </div>
          )}
        </article>

        <article className="role-dashboard-card admin-sales-card">
          <header className="admin-sales-header">
            <div>
              <h2>Sales performance</h2>
            </div>
            <div className="admin-sales-toggle">
              <span className="admin-sales-filter-label">Filter</span>
              <select
                className="admin-sales-filter"
                value={metricFilter}
                onChange={(e) =>
                  setMetricFilter(e.target.value as typeof metricFilter)
                }
              >
                <option value="won">Won</option>
                <option value="lost">Lost</option>
                <option value="all">All</option>
                <option value="calls">Calls</option>
                <option value="meeting">Meeting</option>
                <option value="activity">Activity</option>
                <option value="incentive">Incentive</option>
                <option value="commission_ratio">Commission ratio</option>
                <option value="revenue">Revenue</option>
              </select>
              <div className="admin-sales-metric-toggle">
                <span>Metric:</span>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="valueMetric"
                    value="deals"
                    checked={salesValueMetric === 'deals'}
                    onChange={() => setSalesValueMetric('deals')}
                  />
                  {isActivityFilter
                    ? 'Count'
                    : metricFilter === 'commission_ratio'
                      ? 'Amount'
                      : 'Deals'}
                </label>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="valueMetric"
                    value="amount"
                    checked={salesValueMetric === 'amount'}
                    onChange={() => setSalesValueMetric('amount')}
                  />
                  {isActivityFilter
                    ? 'Minutes'
                    : metricFilter === 'commission_ratio'
                      ? 'Percentage'
                      : 'Deal amount'}
                </label>
              </div>
            </div>
          </header>

          {isLoadingSales && (
            <div className="analytics-empty">Loading sales performance…</div>
          )}

          {!isLoadingSales && !userStacks.length && !error && (
            <div className="analytics-empty">
              No won deals found for sales users yet in the selected year.
            </div>
          )}

          {!isLoadingSales && userStacks.length > 0 && (
            <div style={{ height: 'clamp(240px, 34vh, 320px)' }}>
              <Bar data={chartData} options={chartOptions} />
            </div>
          )}
        </article>

        <article className="role-dashboard-card admin-sales-card">
          <header className="admin-sales-header">
            <div>
              <h2>Deals</h2>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: '0.8rem', color: '#64748b' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '999px', background: '#22c55e' }} />
                  <span>Won</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '999px', background: '#fb7185' }} />
                  <span>Lost</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '999px', background: '#facc15' }} />
                  <span>Open</span>
                </div>
              </div>
              <div className="admin-sales-metric-toggle">
                <span>Metric:</span>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="valueMetricDeals"
                    value="deals"
                    checked={dealsValueMetric === 'deals'}
                    onChange={() => setDealsValueMetric('deals')}
                  />
                  Count
                </label>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="valueMetricDeals"
                    value="amount"
                    checked={dealsValueMetric === 'amount'}
                    onChange={() => setDealsValueMetric('amount')}
                  />
                  Amount
                </label>
              </div>
            </div>
          </header>

          {isLoadingDeals && (
            <div className="analytics-empty">Loading deals status…</div>
          )}

          {!isLoadingDeals && !dealsStatusMonths.length && !error && (
            <div className="analytics-empty">
              No deals found for the selected year.
            </div>
          )}

          {!isLoadingDeals && dealsStatusMonths.length > 0 && (
            <div style={{ height: 'clamp(240px, 34vh, 320px)' }}>
              <Bar data={dealsChartData} options={dealsChartOptions} />
            </div>
          )}
        </article>

        <article className="role-dashboard-card admin-sales-card">
          <header className="admin-sales-header">
            <div>
              <h2>Average deal timeline</h2>
            </div>
            {averageDealTimeline && (averageDealTimeline.byMonth?.length ?? 0) > 0 && (
              <div className="admin-sales-metric-toggle">
                <span>Month:</span>
                <select
                  className="admin-sales-filter"
                  value={selectedTimelineMonth || averageDealTimeline.byMonth[0]?.month || ''}
                  onChange={(e) => setSelectedTimelineMonth(e.target.value)}
                >
                  {averageDealTimeline.byMonth.map((m) => (
                    <option key={m.month} value={m.month}>
                      {formatMonthLabel(m.month)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </header>

          {isLoadingDeals && !averageDealTimelineChartData && (
            <div className="analytics-empty">Loading average deal timeline…</div>
          )}

          {!isLoadingDeals && !averageDealTimelineChartData && (
            <div className="analytics-empty">No average deal timeline data available.</div>
          )}

          {averageDealTimelineChartData && (
            <div style={{ height: 'clamp(240px, 34vh, 320px)' }}>
              <Line data={averageDealTimelineChartData} options={averageDealTimelineChartOptions} />
            </div>
          )}
        </article>

        <article className="role-dashboard-card admin-sales-card">
          <header className="admin-sales-header">
            <div>
              <h2>Organization performance</h2>
            </div>
            <div className="admin-sales-toggle">
              <div className="admin-sales-metric-toggle">
                <span>Metric:</span>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="orgMetric"
                    value="count"
                    checked={orgMetric === 'count'}
                    onChange={() => setOrgMetric('count')}
                  />
                  Count
                </label>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="orgMetric"
                    value="amount"
                    checked={orgMetric === 'amount'}
                    onChange={() => setOrgMetric('amount')}
                  />
                  Amount
                </label>
              </div>
              <div className="admin-sales-metric-toggle">
                <span>Manager:</span>
                <select
                  className="admin-sales-filter"
                  value={orgOwnerFilter}
                  onChange={(e) => setOrgOwnerFilter(Number(e.target.value))}
                >
                  <option value={0}>All</option>
                  {orgDealsStatus?.organizations &&
                    Array.from(
                      new Map(
                        orgDealsStatus.organizations
                          .filter((o) => o.ownerId)
                          .map((o) => [
                            o.ownerId as number,
                            o.ownerName || o.ownerEmail || `Owner #${o.ownerId}`,
                          ]),
                      ).entries(),
                    ).map(([ownerId, ownerName]) => (
                      <option key={ownerId} value={ownerId}>
                        {ownerName}
                      </option>
                    ))}
                </select>
              </div>
              <div className="admin-sales-metric-toggle">
                <span>Category:</span>
                <select
                  className="admin-sales-filter"
                  value={orgCategoryFilter}
                  onChange={(e) => setOrgCategoryFilter(e.target.value)}
                >
                  <option value="all">All</option>
                  {orgDealsStatus?.organizations &&
                    Array.from(
                      new Set(
                        orgDealsStatus.organizations
                          .map((o) => o.organizationCategory)
                          .filter((c): c is string => !!c),
                      ),
                    ).map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                </select>
              </div>
              <div className="admin-sales-metric-toggle">
                <span>Status:</span>
                <select
                  className="admin-sales-filter"
                  value={orgStatus}
                  onChange={(e) => setOrgStatus(e.target.value as 'won' | 'lost')}
                >
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                </select>
              </div>
              <div className="admin-sales-metric-toggle">
                <span>Month:</span>
                <select
                  className="admin-sales-filter"
                  value={orgSelectedMonth}
                  onChange={(e) => setOrgSelectedMonth(Number(e.target.value))}
                >
                  <option value={0}>All</option>
                  {MONTH_LABELS.map((label, idx) => (
                    <option key={label} value={idx + 1}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </header>

          {isLoadingDeals && !orgPieData && (
            <div className="analytics-empty">Loading organization summary…</div>
          )}

          {!isLoadingDeals && !orgPieData && (
            <div className="analytics-empty">
              No organization summary available for the selected year.
            </div>
          )}

          {orgPieData && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: 24,
                minHeight: 'clamp(240px, 32vh, 280px)',
              }}
            >
              <div style={{ flex: '0 1 200px', minWidth: 180, height: 'clamp(220px, 30vh, 260px)' }}>
                <Doughnut data={orgPieData} options={orgPieOptions} />
              </div>
              <div
                style={{
                  flex: '1 1 260px',
                  minWidth: 260,
                  maxHeight: 'clamp(160px, 26vh, 220px)',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  rowGap: 6,
                  fontSize: '0.8rem',
                  color: '#475569',
                }}
              >
                {orgPieEntries.map((e, idx) => (
                  <div
                    key={`${e.organizationId}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      maxWidth: '100%',
                      whiteSpace: 'normal',
                      overflowWrap: 'anywhere',
                    }}
                    title={e.organizationName}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '999px',
                        flexShrink: 0,
                        background: (orgPieData.datasets[0].backgroundColor as string[])[idx],
                      }}
                    />
                    <span style={{ flex: 1, minWidth: 0 }}>{e.organizationName}</span>
                    <span style={{ fontWeight: 600, color: '#0f172a', flexShrink: 0 }}>
                      {orgMetric === 'count'
                        ? e.value.toLocaleString('en-IN')
                        : `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(e.value)}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </article>

        <article className="role-dashboard-card admin-sales-card">
          <header className="admin-sales-header">
            <div>
              <h2>Lost reasons</h2>
            </div>
          </header>

          {isLoadingDeals && !lostReasonsData && (
            <div className="analytics-empty">Loading lost reasons…</div>
          )}

          {!isLoadingDeals && !lostReasonsData && (
            <div className="analytics-empty">No lost reasons data available.</div>
          )}

          {lostReasonsData && lostReasons && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 24,
                minHeight: 'clamp(240px, 32vh, 280px)',
              }}
            >
              <div style={{ flex: '0 1 200px', minWidth: 180, height: 'clamp(220px, 30vh, 260px)' }}>
                <Doughnut data={lostReasonsData} options={lostReasonsOptions} />
              </div>
              <div
                style={{
                  flex: '1 1 260px',
                  minWidth: 260,
                  maxHeight: 'clamp(160px, 26vh, 220px)',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  rowGap: 6,
                  fontSize: '0.8rem',
                  color: '#475569',
                }}
              >
                {normalizedLostReasons.map((r, idx) => (
                  <div
                    key={`${r.reason}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      maxWidth: '100%',
                      whiteSpace: 'normal',
                      overflowWrap: 'anywhere',
                    }}
                    title={r.reason}
                  >
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: '999px',
                        flexShrink: 0,
                        background: (lostReasonsData.datasets[0].backgroundColor as string[])[idx],
                      }}
                    />
                    <span>
                      {r.reason} – {r.count} (
                      {lostReasons.totalLostDeals
                        ? ((r.count / lostReasons.totalLostDeals) * 100).toFixed(1)
                        : '0.0'}
                      %)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </article>

        {/* Divert Deals Chart (Won or All) */}
        <article className="role-dashboard-card admin-sales-card">
          <header className="admin-sales-header">
            <div>
              <h2>{divertDealFilter === 'won' ? 'Won Divert Deals' : 'Divert Deals'}</h2>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div className="admin-sales-metric-toggle">
                <span>Filter:</span>
                <select
                  className="admin-sales-filter"
                  value={divertDealFilter}
                  onChange={(e) => setDivertDealFilter(e.target.value as 'won' | 'all')}
                >
                  <option value="won">Won</option>
                  <option value="all">All</option>
                </select>
              </div>

              {(divertDealFilter === 'won'
                ? dealDivertReport?.monthly
                : dealDivertReportAll?.monthly) && (
                <div className="admin-sales-metric-toggle">
                  <span>Month:</span>
                  <select
                    className="admin-sales-filter"
                    value={divertMonthFilter}
                    onChange={(e) => setDivertMonthFilter(Number(e.target.value))}
                  >
                    <option value={0}>All ({selectedYear})</option>
                    {MONTH_LABELS.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="admin-sales-metric-toggle">
                <span>Direction:</span>
                <select
                  className="admin-sales-filter"
                  value={divertDirection}
                  onChange={(e) => setDivertDirection(e.target.value as 'to' | 'from')}
                >
                  <option value="to">To</option>
                  <option value="from">From</option>
                </select>
              </div>
            </div>
          </header>

          {isLoadingDeals && !divertDealsChartData && (
            <div className="analytics-empty">Loading divert deals data…</div>
          )}

          {!isLoadingDeals && !divertDealsChartData && (
            <div className="analytics-empty">No diverted deals data available.</div>
          )}

          {divertDealsChartData && (
            <div style={{ height: 'clamp(300px, 40vh, 500px)' }}>
              <Bar data={divertDealsChartData} options={divertDealsChartOptions} />
            </div>
          )}
        </article>

        {/* Divert Deals — list box (only visible when a bar is clicked; spans 2 columns to fill empty space) */}
        {selectedDivertUserId != null && (
          <article className="role-dashboard-card admin-sales-card" style={{ gridColumn: 'span 2' }}>
            <header className="admin-sales-header">
              <div>
                <h2>
                  {selectedDivertUserName ?? 'User'} — Deals
                </h2>
              </div>
              <button
                type="button"
                onClick={handleClearDivertSelection}
                style={{ padding: '6px 12px', fontSize: '0.8125rem', border: '1px solid #e2e8f0', borderRadius: 6, background: '#fff', cursor: 'pointer', color: '#475569', fontWeight: 500 }}
              >
                Clear
              </button>
            </header>
            <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: 'clamp(300px, 45vh, 520px)' }}>
              <div style={{ marginBottom: 8, fontSize: '0.875rem', color: '#64748b' }}>
                {selectedDivertUserDeals.length} {selectedDivertUserDeals.length === 1 ? 'deal' : 'deals'}
              </div>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', overflowY: 'auto', flex: 1, minHeight: 0, border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff' }}>
                {selectedDivertUserDeals.map((deal) => (
                  <li
                    key={deal.dealId}
                    style={{
                      borderBottom: '1px solid #f1f5f9',
                      fontSize: '0.8125rem',
                    }}
                  >
                    <Link
                      to={`/deals/${deal.dealId}`}
                      style={{
                        display: 'block',
                        padding: '10px 12px',
                        color: 'inherit',
                        textDecoration: 'none',
                        cursor: 'pointer',
                      }}
                      className="divert-deal-list-link"
                    >
                      <div style={{ fontWeight: 500, color: '#0f172a' }}>{deal.dealName || `Deal #${deal.dealId}`}</div>
                      <div style={{ marginTop: 4, color: '#64748b' }}>
                        ₹{new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(deal.dealValue ?? 0)}
                        {deal.organizationName && ` · ${deal.organizationName}`}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </article>
        )}

        {/* Instagram Deals by Organization Chart */}
        <article className="role-dashboard-card admin-sales-card" style={{ gridColumn: 'span 3' }}>
          <header className="admin-sales-header">
            <div>
              <h2>Instagram Deals by Organization</h2>
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div className="admin-sales-metric-toggle">
                <span>Status:</span>
                <select
                  className="admin-sales-filter"
                  value={instagramStatusFilter}
                  onChange={(e) => setInstagramStatusFilter(e.target.value as 'all' | 'won' | 'lost')}
                >
                  <option value="all">All</option>
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                </select>
              </div>

              <div className="admin-sales-metric-toggle">
                <span>Metric:</span>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="instagramMetric"
                    value="count"
                    checked={instagramMetric === 'count'}
                    onChange={() => setInstagramMetric('count')}
                  />
                  Count
                </label>
                <label className="admin-sales-metric-option">
                  <input
                    type="radio"
                    name="instagramMetric"
                    value="amount"
                    checked={instagramMetric === 'amount'}
                    onChange={() => setInstagramMetric('amount')}
                  />
                  Amount
                </label>
              </div>

              {instagramDealsReport?.monthly && (
                <div className="admin-sales-metric-toggle">
                  <span>Month:</span>
                  <select
                    className="admin-sales-filter"
                    value={instagramMonthFilter}
                    onChange={(e) => setInstagramMonthFilter(Number(e.target.value))}
                  >
                    <option value={0}>All ({selectedYear})</option>
                    {MONTH_LABELS.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </header>

          {isLoadingDeals && !instagramDealsChartData && (
            <div className="analytics-empty">Loading Instagram deals data…</div>
          )}

          {!isLoadingDeals && !instagramDealsChartData && (
            <div className="analytics-empty">No Instagram deals data available.</div>
          )}

          {instagramDealsChartData && (
            <div style={{ height: 'clamp(300px, 40vh, 500px)' }}>
              <Line data={instagramDealsChartData} options={instagramDealsChartOptions} />
            </div>
          )}
        </article>
      </section>

      {/* Lost analysis section */}
      <section className="role-dashboard-grid admin-sales-grid" style={{ marginTop: 24 }}>
        {/* Section heading (applies to all lost‑focused graphs below) */}
        <div style={{ gridColumn: '1 / -1', marginBottom: 8 }}>
          <h2 style={{ color: '#b91c1c', fontSize: '1.1rem', fontWeight: 600 }}>Lost analysis</h2>
        </div>

        <article
          className="role-dashboard-card admin-sales-card"
          style={{ border: '1px solid #fecaca', backgroundColor: '#fef2f2', gridColumn: 'span 2' }}
        >
          <header
            className="admin-sales-header"
            style={{ borderBottom: '1px solid #fecaca', paddingBottom: 12 }}
          >
            <div>
              <h3 style={{ color: '#b91c1c' }}>Average diverted deal timeline</h3>
            </div>
            <div className="admin-sales-metric-toggle">
              <span>Status:</span>
              <select
                className="admin-sales-filter"
                value={divertedTimelineStatus}
                onChange={(e) =>
                  setDivertedTimelineStatus(
                    e.target.value as 'all' | 'IN_PROGRESS' | 'WON' | 'LOST',
                  )
                }
              >
                <option value="all">All</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="WON">Won</option>
                <option value="LOST">Lost</option>
              </select>
            </div>
          </header>

          {isLoadingDeals && !averageDealTimelineDivertedChartData && (
            <div className="analytics-empty">Loading diverted deals timeline…</div>
          )}

          {!isLoadingDeals && !averageDealTimelineDivertedChartData && (
            <div className="analytics-empty">No diverted deals timeline data available.</div>
          )}

          {averageDealTimelineDivertedChartData && (
            <div
              style={{
                marginTop: 12,
                paddingTop: 12,
                borderTop: '1px solid #fecaca',
                height: 'clamp(260px, 40vh, 460px)',
              }}
            >
              <Line
                data={averageDealTimelineDivertedChartData}
                options={averageDealTimelineDivertedChartOptions}
              />
            </div>
          )}
        </article>

        <article
          className="role-dashboard-card admin-sales-card"
          style={{ border: '1px solid #fecaca', backgroundColor: '#fef2f2', gridColumn: 'span 2' }}
        >
          <header
            className="admin-sales-header"
            style={{ borderBottom: '1px solid #fecaca', paddingBottom: 12 }}
          >
            <div>
              <h3 style={{ color: '#b91c1c' }}>Lost deals by stage</h3>
            </div>
            <div className="admin-sales-metric-toggle">
              <span>Category:</span>
              <select
                className="admin-sales-filter"
                value={lostCategoryFilter}
                onChange={(e) => setLostCategoryFilter(e.target.value || 'all')}
              >
                <option value="all">All categories</option>
                {lostDealsCategoryFilterOptions.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </header>

          {isLoadingDeals && !lostByStageChartData && (
            <div className="analytics-empty">Loading lost deals by stage…</div>
          )}

          {!isLoadingDeals && !lostByStageChartData && (
            <div className="analytics-empty">No lost deals by stage data available.</div>
          )}

          {lostByStageChartData && (
            <div
              style={{
                marginTop: 12,
                paddingTop: 12,
                borderTop: '1px solid #fecaca',
                height: 'clamp(260px, 40vh, 460px)',
              }}
            >
              <Line data={lostByStageChartData} options={lostByStageChartOptions} />
            </div>
          )}
        </article>
      </section>
    </div>
  );
}

