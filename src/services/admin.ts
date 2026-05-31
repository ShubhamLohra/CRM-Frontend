import axios from 'axios';
import { withApiBase } from '../config/api';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';

export interface WonDealsBySalesUserMonthRow {
  month: number; // 1-12
  totalDeals: number;
  totalDealValue: number;
  /**
   * Optional total commission amount for the deals in this month
   * (used for the "Commission ratio" filter in Sales performance).
   */
  totalDealCommission?: number;
}

export interface WonDealsBySalesUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  months?: WonDealsBySalesUserMonthRow[];
}

export interface WonDealsBySalesUserMonthlyResponse {
  year?: number;
  /**
   * Optional category label returned by the backend (e.g. "Photography").
   * Not currently used in the UI but kept for completeness.
   */
  category?: string;
  users: WonDealsBySalesUserRow[];
}

export interface DealsStatusMonthlyCategoryRow {
  category: string;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealsStatusMonthlyUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealsStatusMonthlyPipelineRow {
  pipelineId: number;
  pipelineName?: string | null;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealsStatusMonthlyRow {
  month: number; // 1-12
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
  /**
   * Optional per-category breakdown for this month. When a category
   * filter is applied on the frontend we recompute the series using
   * these values.
   */
  categories?: DealsStatusMonthlyCategoryRow[];
  /**
   * Optional per-user breakdown for this month. When a manager filter
   * is applied on the frontend we recompute the series using the
   * matching user's values.
   */
  users?: DealsStatusMonthlyUserRow[];
  /**
   * Optional per-pipeline breakdown for this month. When a pipeline
   * filter is applied on the frontend we recompute the series using
   * the matching pipeline's values.
   */
  pipelines?: DealsStatusMonthlyPipelineRow[];
}

export interface DealsStatusMonthlyResponse {
  year?: number;
  months: DealsStatusMonthlyRow[];
}

export interface UserActivitiesBySalesUserMonthRow {
  month: number; // 1-12
  totalActivities: number;
  callCount: number;
  totalCallMinutes: number;
  meetingCount: number;
  totalMeetingMinutes: number;
}

export interface UserActivitiesBySalesUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  months?: UserActivitiesBySalesUserMonthRow[];
}

export interface UserActivitiesBySalesUserMonthlyResponse {
  year?: number;
  users: UserActivitiesBySalesUserRow[];
}

export interface OrganizationDealsStatusMonthRow {
  month: number; // 1-12
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface OrganizationDealsStatusOrganizationRow {
  organizationId: number;
  organizationName?: string | null;
  organizationCategory?: string | null;
  /**
   * Optional owner / manager information for the organization.
   * These fields are populated by the updated backend response
   * and are used for the "Manager (owner)" filter in the
   * Organization performance charts.
   */
  ownerId?: number | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  wonCountAll: number;
  wonValueAll: number;
  lostCountAll: number;
  lostValueAll: number;
  inProgressCountAll: number;
  inProgressValueAll: number;
  months?: OrganizationDealsStatusMonthRow[];
}

export interface OrganizationDealsStatusResponse {
  year?: number;
  organizations: OrganizationDealsStatusOrganizationRow[];
}

export interface LostReasonRow {
  reason: string;
  count: number;
  percentage: number;
}

export interface LostReasonsResponse {
  totalLostDeals: number;
  /**
   * Optional category label returned by the backend when a category
   * filter is applied (e.g. "Photography").
   */
  category?: string | null;
  reasons: LostReasonRow[];
}

export interface DealDivertReportDealRow {
  dealId: number;
  dealName: string;
  dealValue: number;
  wonAt: string;
  divertedFromPipelineId: number;
  divertedFromPipelineName: string;
  divertedToPipelineId: number;
  divertedToPipelineName: string;
  ownerId: number;
  ownerName: string;
  ownerEmail: string;
  organizationName: string;
  referencedDealId: number;
  divertedByUserId?: number;
  divertedByUserName?: string;
  divertedByUserEmail?: string;
  divertedToUserId?: number;
  divertedToUserName?: string;
  divertedToUserEmail?: string;
}

export interface DealDivertReportAllTime {
  deals: DealDivertReportDealRow[];
  totalCount: number;
  totalValue: number;
}

export interface DealDivertReportMonthRow {
  month: number;
  deals: DealDivertReportDealRow[];
  count: number;
  value: number;
}

export interface DealDivertReportMonthly {
  year: number;
  months: DealDivertReportMonthRow[];
}

export interface DealDivertReportResponse {
  allTime: DealDivertReportAllTime;
  monthly?: DealDivertReportMonthly | null;
}

export interface InstagramDealsByOrganizationRow {
  organizationId: number;
  organizationName: string;
  organizationCategory?: string | null;
  totalDeals: number;
  totalValue: number;
  totalWonDeals?: number;
  totalWonValue?: number;
  totalLostDeals?: number;
  totalLostValue?: number;
}

export interface InstagramDealsByOrganizationMonthRow {
  month: number; // 1-12
  organizations: InstagramDealsByOrganizationRow[];
  totalCount: number;
  totalValue: number;
}

export interface InstagramDealsByOrganizationAllTime {
  organizations: InstagramDealsByOrganizationRow[];
  totalCount: number;
  totalValue: number;
  totalWonDeals?: number;
  totalWonValue?: number;
  totalLostDeals?: number;
  totalLostValue?: number;
}

export interface InstagramDealsByOrganizationMonthly {
  year: number;
  months: InstagramDealsByOrganizationMonthRow[];
}

export interface InstagramDealsByOrganizationResponse {
  allTime: InstagramDealsByOrganizationAllTime;
  monthly?: InstagramDealsByOrganizationMonthly | null;
}

/** Per-user divert count from GET /api/admin/dashboard/divert-count-by-user (all diverted deals, not just won). */
export interface DivertCountByUserRow {
  userId: number;
  userName: string;
  divertCount: number;
  rank: number;
}

export interface DivertCountByUserMonthRow {
  month: number;
  users: DivertCountByUserRow[];
  totalDivertedDeals: number;
}

export interface DivertCountByUserMonthly {
  year: number;
  months: DivertCountByUserMonthRow[];
}

export interface DivertCountByUserResponse {
  users: DivertCountByUserRow[];
  totalDivertedDeals: number;
  monthly?: {
    year: number;
    months: DivertCountByUserMonthRow[];
  } | null;
}

export interface RevenueSummaryCategoryRow {
  category: string;
  totalDeals: number;
  totalDealValue: number;
}

export interface RevenueSummaryUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  totalDeals: number;
  totalDealValue: number;
}

export interface RevenueSummaryPipelineRow {
  pipelineId: number;
  pipelineName?: string | null;
  totalDeals: number;
  totalDealValue: number;
}

export interface CommissionByPipelineRow {
  pipelineId: number;
  pipelineName: string;
  totalDeals: number;
  totalDealValue: number;
  totalCommission: number;
}

export interface CommissionByPipelineResponse {
  category: string | null;
  dateFrom: string;
  dateTo: string;
  pipelines: CommissionByPipelineRow[];
}

export interface RevenueSummaryResponse {
  dateFrom?: string;
  dateTo?: string;
  totalDeals: number;
  totalDealValue: number;
  categories?: RevenueSummaryCategoryRow[];
  users?: RevenueSummaryUserRow[];
  pipelines?: RevenueSummaryPipelineRow[];
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

const api = axios.create({
  baseURL: withApiBase('/api/admin'),
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    (config.headers = config.headers || {}).Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      console.warn(`Unauthorized (${error?.response?.status}) when calling admin API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

const unwrap = <T,>(payload: any): T => {
  if (payload && typeof payload === 'object' && 'data' in payload && payload.data !== undefined) {
    return payload.data as T;
  }
  return payload as T;
};

export const adminDashboardApi = {
  /**
   * Simple per-user aggregation (total across all time or backend's default range).
   * Kept for potential future use.
   */
  getWonDealsBySalesUser: async (): Promise<WonDealsBySalesUserRow[]> => {
    const response = await api.get<
      ApiResponse<{ users: WonDealsBySalesUserRow[] }> | { users: WonDealsBySalesUserRow[] } | WonDealsBySalesUserRow[]
    >('/dashboard/won-deals-by-sales-user');

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return unwrapped.users as WonDealsBySalesUserRow[];
    }
    if (Array.isArray(unwrapped)) {
      return unwrapped as WonDealsBySalesUserRow[];
    }
    return [];
  },

  /**
   * Revenue summary across all won deals in the given date range.
   * Backend endpoint:
   *   GET /api/admin/dashboard/revenue?dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
   *
   * The backend always returns overall totals plus optional breakdowns
   * by category, user, and pipeline. Frontend applies additional
   * filters by looking up values in these breakdown arrays instead of
   * sending category/user/pipeline as query params.
   */
  getRevenueSummary: async (paramsIn: { dateFrom: string; dateTo: string }): Promise<RevenueSummaryResponse> => {
    const params: Record<string, string> = {
      dateFrom: paramsIn.dateFrom,
      dateTo: paramsIn.dateTo,
    };

    const response = await api.get<
      ApiResponse<RevenueSummaryResponse> | RevenueSummaryResponse
    >('/dashboard/revenue', {
      params,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object') {
      return {
        dateFrom: unwrapped.dateFrom ?? paramsIn.dateFrom,
        dateTo: unwrapped.dateTo ?? paramsIn.dateTo,
        totalDeals: unwrapped.totalDeals ?? 0,
        totalDealValue: unwrapped.totalDealValue ?? 0,
        categories: Array.isArray(unwrapped.categories)
          ? (unwrapped.categories as RevenueSummaryCategoryRow[])
          : [],
        users: Array.isArray(unwrapped.users)
          ? (unwrapped.users as RevenueSummaryUserRow[])
          : [],
        pipelines: Array.isArray(unwrapped.pipelines)
          ? (unwrapped.pipelines as RevenueSummaryPipelineRow[])
          : [],
      };
    }

    return {
      dateFrom: paramsIn.dateFrom,
      dateTo: paramsIn.dateTo,
      totalDeals: 0,
      totalDealValue: 0,
      categories: [],
      users: [],
      pipelines: [],
    };
  },

  /**
   * Commission per pipeline for a given date range (and optional category).
   * Backend endpoint:
   *   GET /api/admin/dashboard/commission-by-pipeline
   */
  getCommissionByPipeline: async (paramsIn: {
    dateFrom: string;
    dateTo: string;
    category?: string;
  }): Promise<CommissionByPipelineResponse> => {
    const params: Record<string, string> = {
      dateFrom: paramsIn.dateFrom,
      dateTo: paramsIn.dateTo,
    };
    if (paramsIn.category) {
      params.category = paramsIn.category;
    }

    const response = await api.get<
      ApiResponse<CommissionByPipelineResponse> | CommissionByPipelineResponse
    >('/dashboard/commission-by-pipeline', {
      params,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object') {
      return {
        category: unwrapped.category ?? null,
        dateFrom: unwrapped.dateFrom ?? paramsIn.dateFrom,
        dateTo: unwrapped.dateTo ?? paramsIn.dateTo,
        pipelines: Array.isArray(unwrapped.pipelines)
          ? (unwrapped.pipelines as CommissionByPipelineRow[])
          : [],
      };
    }

    return {
      category: null,
      dateFrom: paramsIn.dateFrom,
      dateTo: paramsIn.dateTo,
      pipelines: [],
    };
  },

  /**
   * Month-wise won deals grouped by sales user.
   * Backend endpoint: GET /api/admin/dashboard/won-deals-by-sales-user/monthly
   * Example:
   *   /api/admin/dashboard/won-deals-by-sales-user/monthly?year=2026&dateFrom=2026-01-01&dateTo=2026-12-31&category=Photography
   */
  getMonthlyWonDealsBySalesUser: async (
    year?: number,
    filters?: {
      categoryId?: number;
      /**
       * Optional category label string expected by the backend
       * (e.g. "Photography").
       */
      category?: string;
      managerId?: number;
      pipelineId?: number;
      dateFrom?: string;
      dateTo?: string;
    }
  ): Promise<WonDealsBySalesUserMonthlyResponse> => {
    const params: Record<string, number | string> = {};
    if (typeof year === 'number' && Number.isFinite(year)) {
      params.year = year;
    }
    if (filters) {
      if (filters.categoryId !== undefined) {
        params.categoryId = filters.categoryId;
      }
      if (filters.category !== undefined) {
        params.category = filters.category;
      }
      if (filters.managerId !== undefined) {
        params.managerId = filters.managerId;
      }
      if (filters.pipelineId !== undefined) {
        params.pipelineId = filters.pipelineId;
      }
      if (filters.dateFrom) {
        params.dateFrom = filters.dateFrom;
      }
      if (filters.dateTo) {
        params.dateTo = filters.dateTo;
      }
    }

    const response = await api.get<
      ApiResponse<{ year?: number; users: WonDealsBySalesUserRow[] }> | { year?: number; users: WonDealsBySalesUserRow[] } | WonDealsBySalesUserRow[]
    >('/dashboard/won-deals-by-sales-user/monthly', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        year: unwrapped.year,
        users: unwrapped.users as WonDealsBySalesUserRow[],
      };
    }

    if (Array.isArray(unwrapped)) {
      return {
        year: year,
        users: unwrapped as WonDealsBySalesUserRow[],
      };
    }

    return { year, users: [] };
  },

  /**
   * Month-wise LOST deals grouped by sales user.
   * Backend endpoint: GET /api/admin/dashboard/lost-deals-by-sales-user/monthly
   * Example:
   *   /api/admin/dashboard/lost-deals-by-sales-user/monthly?year=2026&dateFrom=2026-01-01&dateTo=2026-12-31&category=Photography
   */
  getMonthlyLostDealsBySalesUser: async (
    year?: number,
    filters?: {
      categoryId?: number;
      /**
       * Optional category label string expected by the backend
       * (e.g. "Photography").
       */
      category?: string;
      managerId?: number;
      pipelineId?: number;
      dateFrom?: string;
      dateTo?: string;
    }
  ): Promise<WonDealsBySalesUserMonthlyResponse> => {
    const params: Record<string, number | string> = {};
    if (typeof year === 'number' && Number.isFinite(year)) {
      params.year = year;
    }
    if (filters) {
      if (filters.categoryId !== undefined) {
        params.categoryId = filters.categoryId;
      }
      if (filters.category !== undefined) {
        params.category = filters.category;
      }
      if (filters.managerId !== undefined) {
        params.managerId = filters.managerId;
      }
      if (filters.pipelineId !== undefined) {
        params.pipelineId = filters.pipelineId;
      }
      if (filters.dateFrom) {
        params.dateFrom = filters.dateFrom;
      }
      if (filters.dateTo) {
        params.dateTo = filters.dateTo;
      }
    }

    const response = await api.get<
      ApiResponse<{ year?: number; users: WonDealsBySalesUserRow[] }> | { year?: number; users: WonDealsBySalesUserRow[] } | WonDealsBySalesUserRow[]
    >('/dashboard/lost-deals-by-sales-user/monthly', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        year: unwrapped.year,
        users: unwrapped.users as WonDealsBySalesUserRow[],
      };
    }

    if (Array.isArray(unwrapped)) {
      return {
        year: year,
        users: unwrapped as WonDealsBySalesUserRow[],
      };
    }

    return { year, users: [] };
  },

  /**
   * Deals status per month (won / lost / in progress).
   * Backend endpoint: GET /api/admin/dashboard/deals-status-monthly?year=YYYY
   */
  getDealsStatusMonthly: async (year?: number): Promise<DealsStatusMonthlyResponse> => {
    const params: Record<string, number> = {};
    if (typeof year === 'number' && Number.isFinite(year)) {
      params.year = year;
    }

    const response = await api.get<
      ApiResponse<{ year?: number; months: DealsStatusMonthlyRow[] }> | { year?: number; months: DealsStatusMonthlyRow[] } | DealsStatusMonthlyRow[]
    >('/dashboard/deals-status-monthly', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.months)) {
      return {
        year: unwrapped.year,
        months: unwrapped.months as DealsStatusMonthlyRow[],
      };
    }

    if (Array.isArray(unwrapped)) {
      return {
        year,
        months: unwrapped as DealsStatusMonthlyRow[],
      };
    }

    return { year, months: [] };
  },

  /**
   * Month-wise activities grouped by sales user.
   * Backend endpoint: GET /api/admin/dashboard/user-activities-monthly?year=YYYY&categoryId=X&managerId=Y&pipelineId=Z&dateFrom=...&dateTo=...
   */
  getMonthlyUserActivitiesBySalesUser: async (
    year?: number,
    filters?: {
      categoryId?: number;
      managerId?: number;
      pipelineId?: number;
      dateFrom?: string;
      dateTo?: string;
    }
  ): Promise<UserActivitiesBySalesUserMonthlyResponse> => {
    const params: Record<string, number | string> = {};
    if (typeof year === 'number' && Number.isFinite(year)) {
      params.year = year;
    }
    if (filters) {
      if (filters.categoryId !== undefined) {
        params.categoryId = filters.categoryId;
      }
      if (filters.managerId !== undefined) {
        params.managerId = filters.managerId;
      }
      if (filters.pipelineId !== undefined) {
        params.pipelineId = filters.pipelineId;
      }
      if (filters.dateFrom) {
        params.dateFrom = filters.dateFrom;
      }
      if (filters.dateTo) {
        params.dateTo = filters.dateTo;
      }
    }

    const response = await api.get<
      ApiResponse<{ year?: number; users: UserActivitiesBySalesUserRow[] }> | { year?: number; users: UserActivitiesBySalesUserRow[] } | UserActivitiesBySalesUserRow[]
    >('/dashboard/user-activities-monthly', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        year: unwrapped.year,
        users: unwrapped.users as UserActivitiesBySalesUserRow[],
      };
    }

    if (Array.isArray(unwrapped)) {
      return {
        year,
        users: unwrapped as UserActivitiesBySalesUserRow[],
      };
    }

    return { year, users: [] };
  },

  /**
   * Organization deals status (won / lost / in progress) aggregated for the year,
   * with per‑month breakdowns.
   * Backend endpoint: GET /api/admin/dashboard/organization-deals-status?year=YYYY
   */
  getOrganizationDealsStatus: async (year?: number): Promise<OrganizationDealsStatusResponse> => {
    const params: Record<string, number> = {};
    if (typeof year === 'number' && Number.isFinite(year)) {
      params.year = year;
    }

    const response = await api.get<
      ApiResponse<{ year?: number; organizations: OrganizationDealsStatusOrganizationRow[] }> |
      { year?: number; organizations: OrganizationDealsStatusOrganizationRow[] } |
      OrganizationDealsStatusOrganizationRow[]
    >('/dashboard/organization-deals-status', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.organizations)) {
      return {
        year: unwrapped.year,
        organizations: unwrapped.organizations as OrganizationDealsStatusOrganizationRow[],
      };
    }

    if (Array.isArray(unwrapped)) {
      return {
        year,
        organizations: unwrapped as OrganizationDealsStatusOrganizationRow[],
      };
    }

    return { year, organizations: [] };
  },

  /**
   * Lost reasons summary for lost deals.
   * Backend endpoint: GET /api/admin/dashboard/lost-reasons
   * Examples:
   *   /api/admin/dashboard/lost-reasons?category=Photography
   *   /api/admin/dashboard/lost-reasons?userId=12
   *   /api/admin/dashboard/lost-reasons?pipelineId=101
   *   /api/admin/dashboard/lost-reasons?category=Photography&userId=12&pipelineId=101
   */
  getLostReasons: async (filters?: {
    category?: string;
    userId?: number;
    pipelineId?: number;
  }): Promise<LostReasonsResponse> => {
    const params: Record<string, string | number> = {};
    if (filters?.category) {
      params.category = filters.category;
    }
    if (filters?.userId !== undefined) {
      params.userId = filters.userId;
    }
    if (filters?.pipelineId !== undefined) {
      params.pipelineId = filters.pipelineId;
    }

    const response = await api.get<
      ApiResponse<LostReasonsResponse> | LostReasonsResponse
    >('/dashboard/lost-reasons', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (
      unwrapped &&
      typeof unwrapped === 'object' &&
      Array.isArray(unwrapped.reasons)
    ) {
      return {
        totalLostDeals: unwrapped.totalLostDeals ?? 0,
        category: unwrapped.category ?? null,
        reasons: unwrapped.reasons as LostReasonRow[],
      };
    }

    return {
      totalLostDeals: 0,
      category: null,
      reasons: [],
    };
  },

  getDealDivertReport: async (year?: number): Promise<DealDivertReportResponse> => {
    const params = year != null && Number.isFinite(year) ? { year } : undefined;
    const response = await api.get<
      ApiResponse<DealDivertReportResponse> | DealDivertReportResponse
    >('/dashboard/deal-divert-report', { params });

    const unwrapped = unwrap<any>(response.data);

    if (!unwrapped || typeof unwrapped !== 'object') {
      return {
        allTime: { deals: [], totalCount: 0, totalValue: 0 },
        monthly: null,
      };
    }

    const allTime = unwrapped.allTime;
    const allTimeDeals = allTime && Array.isArray(allTime.deals) ? allTime.deals : [];
    const allTimeTotalCount = allTime?.totalCount ?? allTimeDeals.length;
    const allTimeTotalValue = allTime?.totalValue ?? allTimeDeals.reduce((s: number, d: DealDivertReportDealRow) => s + (d.dealValue ?? 0), 0);

    let monthly: DealDivertReportMonthly | null = null;
    if (unwrapped.monthly && typeof unwrapped.monthly === 'object' && Array.isArray(unwrapped.monthly.months)) {
      monthly = {
        year: unwrapped.monthly.year ?? year ?? new Date().getFullYear(),
        months: unwrapped.monthly.months as DealDivertReportMonthRow[],
      };
    }

    return {
      allTime: {
        deals: allTimeDeals as DealDivertReportDealRow[],
        totalCount: allTimeTotalCount,
        totalValue: allTimeTotalValue,
      },
      monthly: monthly ?? null,
    };
  },

  /**
   * All diverted deals report (won + not‑won), with the same shape as
   * `getDealDivertReport` but hitting the `/deal-divert-report/all`
   * endpoint.
   *
   * Backend endpoint:
   *   GET /api/admin/dashboard/deal-divert-report/all?year=YYYY
   */
  getDealDivertReportAll: async (year?: number): Promise<DealDivertReportResponse> => {
    const params = year != null && Number.isFinite(year) ? { year } : undefined;
    const response = await api.get<
      ApiResponse<DealDivertReportResponse> | DealDivertReportResponse
    >('/dashboard/deal-divert-report/all', { params });

    const unwrapped = unwrap<any>(response.data);

    if (!unwrapped || typeof unwrapped !== 'object') {
      return {
        allTime: { deals: [], totalCount: 0, totalValue: 0 },
        monthly: null,
      };
    }

    const allTime = unwrapped.allTime;
    const allTimeDeals = allTime && Array.isArray(allTime.deals) ? allTime.deals : [];
    const allTimeTotalCount = allTime?.totalCount ?? allTimeDeals.length;
    const allTimeTotalValue = allTime?.totalValue ?? allTimeDeals.reduce((s: number, d: DealDivertReportDealRow) => s + (d.dealValue ?? 0), 0);

    let monthly: DealDivertReportMonthly | null = null;
    if (unwrapped.monthly && typeof unwrapped.monthly === 'object' && Array.isArray(unwrapped.monthly.months)) {
      monthly = {
        year: unwrapped.monthly.year ?? year ?? new Date().getFullYear(),
        months: unwrapped.monthly.months as DealDivertReportMonthRow[],
      };
    }

    return {
      allTime: {
        deals: allTimeDeals as DealDivertReportDealRow[],
        totalCount: allTimeTotalCount,
        totalValue: allTimeTotalValue,
      },
      monthly: monthly ?? null,
    };
  },

  /**
   * Divert count by user (all diverted deals, not just won).
   * Backend endpoint: GET /api/admin/dashboard/divert-count-by-user?year=YYYY
   */
  getDivertCountByUser: async (year?: number): Promise<DivertCountByUserResponse> => {
    const params = year != null && Number.isFinite(year) ? { year } : undefined;
    const response = await api.get<
      ApiResponse<DivertCountByUserResponse> | DivertCountByUserResponse
    >('/dashboard/divert-count-by-user', { params });

    const unwrapped = unwrap<any>(response.data);

    if (!unwrapped || typeof unwrapped !== 'object') {
      return {
        users: [],
        totalDivertedDeals: 0,
        monthly: null,
      };
    }

    const users = Array.isArray(unwrapped.users) ? (unwrapped.users as DivertCountByUserRow[]) : [];
    const totalDivertedDeals = Number(unwrapped.totalDivertedDeals) || 0;
    let monthly: DivertCountByUserResponse['monthly'] = null;
    if (unwrapped.monthly && typeof unwrapped.monthly === 'object' && Array.isArray(unwrapped.monthly.months)) {
      monthly = {
        year: unwrapped.monthly.year ?? year ?? new Date().getFullYear(),
        months: unwrapped.monthly.months as DivertCountByUserMonthRow[],
      };
    }

    return {
      users,
      totalDivertedDeals,
      monthly,
    };
  },

  /**
   * Instagram deals by organization (deals with subSource = "Instagram").
   * Backend endpoint: GET /api/admin/dashboard/instagram-deals-by-organization?year=YYYY
   */
  getInstagramDealsByOrganization: async (year?: number): Promise<InstagramDealsByOrganizationResponse> => {
    const params = year != null && Number.isFinite(year) ? { year } : undefined;
    const response = await api.get<
      ApiResponse<InstagramDealsByOrganizationResponse> | InstagramDealsByOrganizationResponse
    >('/dashboard/instagram-deals-by-organization', { params });

    const unwrapped = unwrap<any>(response.data);

    if (!unwrapped || typeof unwrapped !== 'object') {
      return {
        allTime: { organizations: [], totalCount: 0, totalValue: 0 },
        monthly: null,
      };
    }

    const allTime = unwrapped.allTime;
    const allTimeOrgs = allTime && Array.isArray(allTime.organizations) ? allTime.organizations : [];
    const allTimeTotalCount = allTime?.totalCount ?? allTimeOrgs.reduce((s: number, o: InstagramDealsByOrganizationRow) => s + (o.totalDeals ?? 0), 0);
    const allTimeTotalValue = allTime?.totalValue ?? allTimeOrgs.reduce((s: number, o: InstagramDealsByOrganizationRow) => s + (o.totalValue ?? 0), 0);

    let monthly: InstagramDealsByOrganizationMonthly | null = null;
    if (unwrapped.monthly && typeof unwrapped.monthly === 'object' && Array.isArray(unwrapped.monthly.months)) {
      monthly = {
        year: unwrapped.monthly.year ?? year ?? new Date().getFullYear(),
        months: unwrapped.monthly.months as InstagramDealsByOrganizationMonthRow[],
      };
    }

    return {
      allTime: {
        organizations: allTimeOrgs as InstagramDealsByOrganizationRow[],
        totalCount: allTimeTotalCount,
        totalValue: allTimeTotalValue,
      },
      monthly: monthly ?? null,
    };
  },
};

