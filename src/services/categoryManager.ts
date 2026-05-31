import axios from 'axios';
import { withApiBase } from '../config/api';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';

export interface SummaryResponse {
  salesManagersCount: number;
  presalesCount: number;
  totalTeamSize: number;
  totalWonDeals: number;
  totalLostDeals: number;
  totalInProgressDeals: number;
  totalWonValue: number;
  totalWonValueYtd: number;
}

export interface RevenueByCategoryRow {
  category: string;
  totalDeals: number;
  totalDealValue: number;
}

export interface RevenueByUserRow {
  userId: number;
  userName: string;
  email: string;
  totalDeals: number;
  totalDealValue: number;
}

export interface RevenueByPipelineRow {
  pipelineId: number;
  pipelineName: string;
  totalDeals: number;
  totalDealValue: number;
}

export interface RevenueSummaryResponse {
  dateFrom: string;
  dateTo: string;
  totalDeals: number;
  totalDealValue: number;
  categories: RevenueByCategoryRow[];
  users: RevenueByUserRow[];
  pipelines: RevenueByPipelineRow[];
}

// Mapping of sales users to the pipelines they own
export interface SalesPipelineInfoRow {
  userId: number;
  userName: string;
  email: string;
  pipelines: {
    pipelineId: number;
    pipelineName: string;
  }[];
}

export interface SalesPipelinesResponse {
  users: SalesPipelineInfoRow[];
}

export interface SalesUserDealsRow {
  userId: number;
  userName: string;
  email: string;
  totalDeals: number;
  totalDealValue: number;
}

export interface WonDealsBySalesUserResponse {
  users: SalesUserDealsRow[];
}

export interface LostDealsBySalesUserResponse {
  users: SalesUserDealsRow[];
}

export interface DealStatusCategoryRow {
  category: string;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealStatusMonthlyUserRow {
  userId: number;
  userName: string;
  email: string;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealStatusPipelineRow {
  pipelineId: number;
  pipelineName: string;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealStatusMonthlyRow {
  month: number;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
  categories?: DealStatusCategoryRow[];
  users?: DealStatusMonthlyUserRow[];
  pipelines?: DealStatusPipelineRow[];
}

export interface DealStatusMonthlySummaryResponse {
  year: number;
  months: DealStatusMonthlyRow[];
}

export interface DealStatusMonthlyByUserMonthRow {
  month: number;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealStatusMonthlyByUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  months?: DealStatusMonthlyByUserMonthRow[];
}

export interface DealStatusMonthlyByUserResponse {
  year?: number;
  users: DealStatusMonthlyByUserRow[];
}

export interface DealStatusMonthlyByPipelineMonthRow {
  month: number;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealStatusMonthlyByPipelineRow {
  pipelineId: number;
  pipelineName?: string | null;
  months?: DealStatusMonthlyByPipelineMonthRow[];
}

export interface DealStatusMonthlyByPipelineResponse {
  year?: number;
  pipelines: DealStatusMonthlyByPipelineRow[];
}

export interface LostReasonRow {
  reason: string;
  count: number;
  percentage: number;
}

export interface LostReasonSummaryResponse {
  totalLostDeals: number;
  category: string | null;
  userId: number | null;
  pipelineId: number | null;
  reasons: LostReasonRow[];
}

export interface LostReasonsByPipelineRow {
  pipelineId: number;
  pipelineName?: string | null;
  totalLostDeals: number;
  reasons: LostReasonRow[];
}

export interface LostReasonsByPipelineResponse {
  category: string | null;
  pipelines: LostReasonsByPipelineRow[];
}

export interface LostReasonsByUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  totalLostDeals: number;
  reasons: LostReasonRow[];
}

export interface LostReasonsByUserResponse {
  category: string | null;
  users: LostReasonsByUserRow[];
}

export interface UserActivitiesBySalesUserMonthRow {
  month: number;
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

// Monthly WON deals by sales user with commission information (for Sales performance commission ratio)
export interface MonthlyWonDealsBySalesUserMonthRow {
  month: number; // 1-12
  totalDeals: number;
  totalDealValue: number;
  totalDealCommission?: number;
}

export interface MonthlyWonDealsBySalesUserRow {
  userId: number;
  userName?: string | null;
  email?: string | null;
  months?: MonthlyWonDealsBySalesUserMonthRow[];
}

export interface MonthlyWonDealsBySalesUserResponse {
  year?: number;
  category?: string | null;
  users: MonthlyWonDealsBySalesUserRow[];
}

export interface OrganizationDealsStatusMonthRow {
  month: number;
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

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

const api = axios.create({
  baseURL: withApiBase('/api/category-manager/dashboard'),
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
      console.warn(`Unauthorized (${error?.response?.status}) when calling category manager API. Logging out.`);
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

export const categoryManagerDashboardApi = {
  getSummary: async (): Promise<SummaryResponse> => {
    const response = await api.get<ApiResponse<SummaryResponse> | SummaryResponse>('/summary');
    const unwrapped = unwrap<any>(response.data);
    return {
      salesManagersCount: unwrapped.salesManagersCount ?? 0,
      presalesCount: unwrapped.presalesCount ?? 0,
      totalTeamSize: unwrapped.totalTeamSize ?? 0,
      totalWonDeals: unwrapped.totalWonDeals ?? 0,
      totalLostDeals: unwrapped.totalLostDeals ?? 0,
      totalInProgressDeals: unwrapped.totalInProgressDeals ?? 0,
      totalWonValue: unwrapped.totalWonValue ?? 0,
      totalWonValueYtd: unwrapped.totalWonValueYtd ?? 0,
    };
  },

  getRevenueSummary: async (params: { dateFrom: string; dateTo: string }): Promise<RevenueSummaryResponse> => {
    const response = await api.get<ApiResponse<RevenueSummaryResponse> | RevenueSummaryResponse>('/revenue', {
      params: {
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
      },
    });
    const unwrapped = unwrap<any>(response.data);
    return {
      dateFrom: unwrapped.dateFrom ?? params.dateFrom,
      dateTo: unwrapped.dateTo ?? params.dateTo,
      totalDeals: unwrapped.totalDeals ?? 0,
      totalDealValue: unwrapped.totalDealValue ?? 0,
      categories: Array.isArray(unwrapped.categories) ? unwrapped.categories : [],
      users: Array.isArray(unwrapped.users) ? unwrapped.users : [],
      pipelines: Array.isArray(unwrapped.pipelines) ? unwrapped.pipelines : [],
    };
  },

  getWonDealsBySalesUser: async (): Promise<WonDealsBySalesUserResponse> => {
    const response = await api.get<ApiResponse<WonDealsBySalesUserResponse> | WonDealsBySalesUserResponse>('/won-deals-by-sales-user');
    const unwrapped = unwrap<any>(response.data);
    return {
      users: Array.isArray(unwrapped.users) ? unwrapped.users : [],
    };
  },

  getLostDealsBySalesUser: async (): Promise<LostDealsBySalesUserResponse> => {
    const response = await api.get<ApiResponse<LostDealsBySalesUserResponse> | LostDealsBySalesUserResponse>('/lost-deals-by-sales-user');
    const unwrapped = unwrap<any>(response.data);
    return {
      users: Array.isArray(unwrapped.users) ? unwrapped.users : [],
    };
  },

  getDealsStatusMonthly: async (year: number): Promise<DealStatusMonthlySummaryResponse> => {
    const response = await api.get<ApiResponse<DealStatusMonthlySummaryResponse> | DealStatusMonthlySummaryResponse>('/deals-status-monthly', {
      params: { year },
    });
    const unwrapped = unwrap<any>(response.data);
    return {
      year: unwrapped.year ?? year,
      months: Array.isArray(unwrapped.months) ? unwrapped.months : [],
    };
  },

  getDealsStatusMonthlyByUser: async (year: number): Promise<DealStatusMonthlyByUserResponse> => {
    const response = await api.get<
      ApiResponse<DealStatusMonthlyByUserResponse> | DealStatusMonthlyByUserResponse
    >('/deals-status-monthly-by-user', {
      params: { year },
    });
    const unwrapped = unwrap<any>(response.data);
    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        year: unwrapped.year ?? year,
        users: unwrapped.users as DealStatusMonthlyByUserRow[],
      };
    }
    if (Array.isArray(unwrapped)) {
      return { year, users: unwrapped as DealStatusMonthlyByUserRow[] };
    }
    return { year, users: [] };
  },

  getDealsStatusMonthlyByPipeline: async (year: number): Promise<DealStatusMonthlyByPipelineResponse> => {
    const response = await api.get<
      ApiResponse<DealStatusMonthlyByPipelineResponse> | DealStatusMonthlyByPipelineResponse
    >('/deals-status-monthly-by-pipeline', {
      params: { year },
    });
    const unwrapped = unwrap<any>(response.data);
    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.pipelines)) {
      return {
        year: unwrapped.year ?? year,
        pipelines: unwrapped.pipelines as DealStatusMonthlyByPipelineRow[],
      };
    }
    return { year, pipelines: [] };
  },

  getLostReasons: async (filters?: {
    category?: string;
    userId?: number;
    pipelineId?: number;
  }): Promise<LostReasonSummaryResponse> => {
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

    const response = await api.get<ApiResponse<LostReasonSummaryResponse> | LostReasonSummaryResponse>('/lost-reasons', {
      params: Object.keys(params).length ? params : undefined,
    });
    const unwrapped = unwrap<any>(response.data);
    return {
      totalLostDeals: unwrapped.totalLostDeals ?? 0,
      category: unwrapped.category ?? null,
      userId: unwrapped.userId ?? null,
      pipelineId: unwrapped.pipelineId ?? null,
      reasons: Array.isArray(unwrapped.reasons) ? unwrapped.reasons : [],
    };
  },

  getLostReasonsByPipeline: async (filters?: { category?: string }): Promise<LostReasonsByPipelineResponse> => {
    const params: Record<string, string> = {};
    if (filters?.category) {
      params.category = filters.category;
    }
    const response = await api.get<
      ApiResponse<LostReasonsByPipelineResponse> | LostReasonsByPipelineResponse
    >('/lost-reasons-by-pipeline', {
      params: Object.keys(params).length ? params : undefined,
    });
    const unwrapped = unwrap<any>(response.data);
    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.pipelines)) {
      return {
        category: unwrapped.category ?? null,
        pipelines: unwrapped.pipelines as LostReasonsByPipelineRow[],
      };
    }
    return { category: null, pipelines: [] };
  },

  getLostReasonsByUser: async (filters?: { category?: string }): Promise<LostReasonsByUserResponse> => {
    const params: Record<string, string> = {};
    if (filters?.category) {
      params.category = filters.category;
    }
    const response = await api.get<
      ApiResponse<LostReasonsByUserResponse> | LostReasonsByUserResponse
    >('/lost-reasons-by-user', {
      params: Object.keys(params).length ? params : undefined,
    });
    const unwrapped = unwrap<any>(response.data);
    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        category: unwrapped.category ?? null,
        users: unwrapped.users as LostReasonsByUserRow[],
      };
    }
    return { category: null, users: [] };
  },

  getMonthlyUserActivitiesBySalesUser: async (
    year: number,
  ): Promise<UserActivitiesBySalesUserMonthlyResponse> => {
    const response = await api.get<
      | ApiResponse<{ year?: number; users: UserActivitiesBySalesUserRow[] }>
      | { year?: number; users: UserActivitiesBySalesUserRow[] }
      | UserActivitiesBySalesUserRow[]
    >('/user-activities-monthly', {
      params: { year },
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        year: unwrapped.year ?? year,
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

  getOrganizationDealsStatus: async (year: number): Promise<OrganizationDealsStatusResponse> => {
    const response = await api.get<ApiResponse<OrganizationDealsStatusResponse> | OrganizationDealsStatusResponse>('/organization-deals-status', {
      params: { year },
    });
    const unwrapped = unwrap<any>(response.data);
    return {
      year: unwrapped.year ?? year,
      organizations: Array.isArray(unwrapped.organizations) ? unwrapped.organizations : [],
    };
  },

  getSalesPipelines: async (): Promise<SalesPipelinesResponse> => {
    const response = await api.get<ApiResponse<SalesPipelinesResponse> | SalesPipelinesResponse>(
      '/sales-pipelines',
    );
    const unwrapped = unwrap<any>(response.data);
    return {
      users: Array.isArray(unwrapped?.users) ? (unwrapped.users as SalesPipelineInfoRow[]) : [],
    };
  },

  getMonthlyWonDealsBySalesUser: async (
    year: number,
    filters?: {
      category?: string;
      dateFrom?: string;
      dateTo?: string;
    },
  ): Promise<MonthlyWonDealsBySalesUserResponse> => {
    const params: Record<string, string | number> = { year };
    if (filters?.category) {
      params.category = filters.category;
    }
    if (filters?.dateFrom) {
      params.dateFrom = filters.dateFrom;
    }
    if (filters?.dateTo) {
      params.dateTo = filters.dateTo;
    }

    const response = await api.get<
      | ApiResponse<{ year?: number; users: MonthlyWonDealsBySalesUserRow[] }>
      | { year?: number; users: MonthlyWonDealsBySalesUserRow[] }
      | MonthlyWonDealsBySalesUserRow[]
    >('/won-deals-by-sales-user/monthly', {
      params: Object.keys(params).length ? params : undefined,
    });

    const unwrapped = unwrap<any>(response.data);

    if (unwrapped && typeof unwrapped === 'object' && Array.isArray(unwrapped.users)) {
      return {
        year: unwrapped.year ?? year,
        category: unwrapped.category ?? null,
        users: unwrapped.users as MonthlyWonDealsBySalesUserRow[],
      };
    }

    if (Array.isArray(unwrapped)) {
      return {
        year,
        category: null,
        users: unwrapped as MonthlyWonDealsBySalesUserRow[],
      };
    }

    return { year, category: null, users: [] };
  },
};
