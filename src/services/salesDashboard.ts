import axios from 'axios';
import { withApiBase } from '../config/api';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';

/**
 * Optional on every GET (unless an endpoint requires e.g. year).
 * Rules (backend): dateFrom + dateTo must both be sent or both omitted — only one → 400.
 * pipelineId must belong to your org — else 400.
 * Revenue: omit both dates → all-time WON (still filterable by pipelineId).
 * Activities: pipelineId is echoed only; does not filter activities.
 */
export interface SalesDashboardQuery {
  dateFrom?: string;
  dateTo?: string;
  pipelineId?: number;
  category?: string;
}

function toParams(q?: SalesDashboardQuery): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (!q) return params;
  const from = q.dateFrom?.trim() ?? '';
  const to = q.dateTo?.trim() ?? '';
  if (from && to) {
    params.dateFrom = from;
    params.dateTo = to;
  }
  // Never send a single date — avoids 400
  if (q.pipelineId != null && q.pipelineId > 0) params.pipelineId = q.pipelineId;
  if (q.category?.trim()) params.category = q.category.trim();
  return params;
}

// --- 1 SummaryResponse ---
export interface SummaryResponse {
  userId: number;
  userName: string;
  email: string;
  totalDeals: number;
  wonDeals: number;
  lostDeals: number;
  inProgressDeals: number;
  totalDealValue: number;
  wonDealValue: number;
  lostDealValue: number;
  inProgressDealValue: number;
  totalCommission: number;
  wonValueYtd: number;
  totalActivities: number;
  pendingActivities: number;
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
}

// --- 2 DealStatusMonthlyResponse ---
export interface DealStatusMonthlyMonth {
  month: number;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface DealStatusMonthlyResponse {
  year: number;
  months: DealStatusMonthlyMonth[];
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
}

// --- 3 RevenueResponse ---
export interface RevenuePipelineRow {
  pipelineId: number;
  pipelineName: string;
  totalDeals: number;
  totalDealValue: number;
  totalCommission: number;
}

export interface RevenueResponse {
  dateFrom: string | null;
  dateTo: string | null;
  totalDeals: number;
  totalDealValue: number;
  totalCommission: number;
  pipelineId: number | null;
  pipelines: RevenuePipelineRow[];
}

// --- 4 LostReasonsResponse ---
export interface LostReasonSlice {
  reason: string;
  count: number;
  percentage: number;
}

export interface LostReasonsResponse {
  totalLostDeals: number;
  category: string | null;
  pipelineId: number | null;
  dateFrom: string | null;
  dateTo: string | null;
  reasons: LostReasonSlice[];
}

// --- 5 LostReasonsByOrganizationResponse ---
export interface LostReasonsByOrganizationRow {
  organizationId: number;
  organizationName: string;
  organizationCategory: string | null;
  totalLostDeals: number;
  reasons: LostReasonSlice[];
}

export interface LostReasonsByOrganizationResponse {
  category: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
  organizations: LostReasonsByOrganizationRow[];
}

// --- 6 LostReasonsByPipelineResponse ---
export interface LostReasonsByPipelineRow {
  pipelineId: number;
  pipelineName: string;
  totalLostDeals: number;
  reasons: LostReasonSlice[];
}

export interface LostReasonsByPipelineResponse {
  category: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
  pipelines: LostReasonsByPipelineRow[];
}

// --- 7 LostDealsByStagePerOrganizationResponse ---
export interface LostDealsByStageRow {
  stageId: number | null;
  stageName: string;
  pipelineId: number;
  pipelineName: string;
  lostCount: number;
  lostValue: number;
}

export interface LostDealsByStageOrganizationRow {
  organizationId: number;
  organizationName: string;
  organizationCategory: string | null;
  totalLostDeals: number;
  totalLostValue: number;
  stages: LostDealsByStageRow[];
}

export interface LostDealsByStagePerOrganizationResponse {
  category: string | null;
  pipelineId: number | null;
  dateFrom: string | null;
  dateTo: string | null;
  organizations: LostDealsByStageOrganizationRow[];
}

// --- 8 LostDealsByStageResponse ---
export interface LostDealsByStageStageRow {
  stageId: number | null;
  stageName: string;
  pipelineId: number | null;
  pipelineName: string;
  lostCount: number;
  lostValue: number;
}

export interface LostDealsByStageResponse {
  category: string | null;
  pipelineId: number | null;
  totalLostDeals: number;
  totalLostValue: number;
  dateFrom: string | null;
  dateTo: string | null;
  stages: LostDealsByStageStageRow[];
}

// --- 9 ActivityMonthlyResponse ---
export interface ActivityMonthlyMonth {
  month: number;
  totalActivities: number;
  callCount: number;
  totalCallMinutes: number;
  meetingCount: number;
  totalMeetingMinutes: number;
}

export interface ActivityMonthlyResponse {
  year: number;
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
  months: ActivityMonthlyMonth[];
}

// --- 10 PipelinePerformanceResponse ---
export interface PipelinePerformanceRow {
  pipelineId: number;
  pipelineName: string;
  wonCount: number;
  wonValue: number;
  lostCount: number;
  lostValue: number;
  inProgressCount: number;
  inProgressValue: number;
}

export interface PipelinePerformanceResponse {
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
  pipelines: PipelinePerformanceRow[];
}

// --- 11 TargetVsAchievementResponse (sales + presales shape) ---
export type AchievedBasis = 'COMMISSION' | 'DEAL_COUNT';

export interface TargetVsAchievementRow {
  category: string;
  periodType: string;
  periodStart: string;
  month: number | null;
  year: number | null;
  targetAmount: number | null;
  achievedAmount: number;
  achievementPercentage: number | null;
  achievedBasis: AchievedBasis;
  incentivePercent: number;
  incentiveAmount: number;
  organizationNames: string[];
}

export interface TargetVsAchievementResponse {
  year: number;
  dateFrom: string | null;
  dateTo: string | null;
  pipelineId: number | null;
  targets: TargetVsAchievementRow[];
}

export function parseTargetVsAchievementRow(raw: Record<string, unknown>): TargetVsAchievementRow {
  const basis = raw.achievedBasis === 'DEAL_COUNT' ? 'DEAL_COUNT' : 'COMMISSION';
  return {
    category: String(raw.category ?? ''),
    periodType: String(raw.periodType ?? ''),
    periodStart: String(raw.periodStart ?? ''),
    month: raw.month != null ? Number(raw.month) : null,
    year: raw.year != null ? Number(raw.year) : null,
    targetAmount: raw.targetAmount != null && raw.targetAmount !== '' ? Number(raw.targetAmount) : null,
    achievedAmount: Number(raw.achievedAmount) || 0,
    achievementPercentage:
      raw.achievementPercentage != null && raw.achievementPercentage !== ''
        ? Number(raw.achievementPercentage)
        : null,
    achievedBasis: basis,
    incentivePercent: Number(raw.incentivePercent) || 0,
    incentiveAmount: Number(raw.incentiveAmount) || 0,
    organizationNames: Array.isArray(raw.organizationNames)
      ? (raw.organizationNames as string[]).map(String)
      : [],
  };
}

/** Aliases for existing SalesDashboard.tsx imports */
export type DashboardSummaryResponse = SummaryResponse;
export type DealStatusMonthlySummaryResponse = DealStatusMonthlyResponse;
export type ActivityMonthlySummaryResponse = ActivityMonthlyResponse;
export type RevenueSummaryResponse = RevenueResponse;
export type LostReasonsData = LostReasonsResponse;
export type LostReasonsByOrganizationData = LostReasonsByOrganizationResponse;
export type LostReasonsByPipelineData = LostReasonsByPipelineResponse;
export type LostDealsByStagePerOrganizationData = LostDealsByStagePerOrganizationResponse;

const api = axios.create({
  baseURL: withApiBase('/api/sales/dashboard'),
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) (config.headers = config.headers || {}).Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (error) => {
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

const unwrap = <T,>(payload: unknown): T => {
  if (payload && typeof payload === 'object' && 'data' in payload && (payload as { data: unknown }).data !== undefined) {
    return (payload as { data: T }).data;
  }
  return payload as T;
};

export const salesDashboardApi = {
  /** 1 GET /summary */
  getSummary: async (q?: SalesDashboardQuery): Promise<SummaryResponse> => {
    const { data } = await api.get('/summary', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      userId: Number(u.userId) || 0,
      userName: String(u.userName ?? ''),
      email: String(u.email ?? ''),
      totalDeals: Number(u.totalDeals) || 0,
      wonDeals: Number(u.wonDeals) || 0,
      lostDeals: Number(u.lostDeals) || 0,
      inProgressDeals: Number(u.inProgressDeals) || 0,
      totalDealValue: Number(u.totalDealValue) || 0,
      wonDealValue: Number(u.wonDealValue) || 0,
      lostDealValue: Number(u.lostDealValue) || 0,
      inProgressDealValue: Number(u.inProgressDealValue) || 0,
      totalCommission: Number(u.totalCommission) || 0,
      wonValueYtd: Number(u.wonValueYtd) || 0,
      totalActivities: Number(u.totalActivities) || 0,
      pendingActivities: Number(u.pendingActivities) || 0,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
    };
  },

  /** 2 GET /deals-status-monthly — year required */
  getDealsStatusMonthly: async (year: number, q?: SalesDashboardQuery): Promise<DealStatusMonthlyResponse> => {
    const y = Math.floor(Number(year));
    if (!Number.isFinite(y) || y < 1970 || y > 2100) throw new Error('Invalid year');
    const { data } = await api.get('/deals-status-monthly', {
      params: { year: y, ...toParams(q) },
    });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      year: Number(u.year) || y,
      months: Array.isArray(u.months) ? (u.months as DealStatusMonthlyMonth[]) : [],
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
    };
  },

  /** 3 GET /revenue — dates optional (all-time when omitted) */
  getRevenue: async (q?: SalesDashboardQuery): Promise<RevenueResponse> => {
    const { data } = await api.get('/revenue', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      totalDeals: Number(u.totalDeals) || 0,
      totalDealValue: Number(u.totalDealValue) || 0,
      totalCommission: Number(u.totalCommission) || 0,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      pipelines: Array.isArray(u.pipelines) ? (u.pipelines as RevenuePipelineRow[]) : [],
    };
  },

  /** 4 GET /lost-reasons */
  getLostReasons: async (q?: SalesDashboardQuery): Promise<LostReasonsResponse> => {
    const { data } = await api.get('/lost-reasons', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      totalLostDeals: Number(u.totalLostDeals) || 0,
      category: (u.category as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      reasons: Array.isArray(u.reasons) ? (u.reasons as LostReasonSlice[]) : [],
    };
  },

  /** 5 GET /lost-reasons-by-organization */
  getLostReasonsByOrganization: async (q?: SalesDashboardQuery): Promise<LostReasonsByOrganizationResponse> => {
    const { data } = await api.get('/lost-reasons-by-organization', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      category: (u.category as string) ?? null,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      organizations: Array.isArray(u.organizations) ? (u.organizations as LostReasonsByOrganizationRow[]) : [],
    };
  },

  /** 6 GET /lost-reasons-by-pipeline */
  getLostReasonsByPipeline: async (q?: SalesDashboardQuery): Promise<LostReasonsByPipelineResponse> => {
    const { data } = await api.get('/lost-reasons-by-pipeline', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      category: (u.category as string) ?? null,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      pipelines: Array.isArray(u.pipelines) ? (u.pipelines as LostReasonsByPipelineRow[]) : [],
    };
  },

  /** 7 GET /lost-deals-by-stage-per-organization */
  getLostDealsByStagePerOrganization: async (
    q?: SalesDashboardQuery,
  ): Promise<LostDealsByStagePerOrganizationResponse> => {
    const { data } = await api.get('/lost-deals-by-stage-per-organization', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      category: (u.category as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      organizations: Array.isArray(u.organizations) ? (u.organizations as LostDealsByStageOrganizationRow[]) : [],
    };
  },

  /** 8 GET /lost-deals-by-stage */
  getLostDealsByStage: async (q?: SalesDashboardQuery): Promise<LostDealsByStageResponse> => {
    const { data } = await api.get('/lost-deals-by-stage', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      category: (u.category as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      totalLostDeals: Number(u.totalLostDeals) || 0,
      totalLostValue: Number(u.totalLostValue) || 0,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      stages: Array.isArray(u.stages) ? (u.stages as LostDealsByStageStageRow[]) : [],
    };
  },

  /** 9 GET /activities-monthly — year required */
  getActivitiesMonthly: async (year: number, q?: SalesDashboardQuery): Promise<ActivityMonthlyResponse> => {
    const y = Math.floor(Number(year));
    if (!Number.isFinite(y) || y < 1970 || y > 2100) throw new Error('Invalid year');
    const { data } = await api.get('/activities-monthly', {
      params: { year: y, ...toParams(q) },
    });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      year: Number(u.year) || y,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      months: Array.isArray(u.months) ? (u.months as ActivityMonthlyMonth[]) : [],
    };
  },

  /** 10 GET /pipeline-performance */
  getPipelinePerformance: async (q?: SalesDashboardQuery): Promise<PipelinePerformanceResponse> => {
    const { data } = await api.get('/pipeline-performance', { params: toParams(q) });
    const u = unwrap<Record<string, unknown>>(data);
    return {
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      pipelines: Array.isArray(u.pipelines) ? (u.pipelines as PipelinePerformanceRow[]) : [],
    };
  },

  /**
   * 11 GET /target-vs-achievement — year required.
   * Optional dateFrom+dateTo, pipelineId — all omitted matches Target page (dashboard engine).
   */
  getTargetVsAchievement: async (year: number, q?: SalesDashboardQuery): Promise<TargetVsAchievementResponse> => {
    const y = Math.floor(Number(year));
    if (!Number.isFinite(y) || y < 1970 || y > 2100) throw new Error('Invalid year');
    const { data } = await api.get('/target-vs-achievement', {
      params: { year: y, ...toParams(q) },
    });
    const u = unwrap<Record<string, unknown>>(data);
    const targets = Array.isArray(u.targets)
      ? (u.targets as Record<string, unknown>[]).map(parseTargetVsAchievementRow)
      : [];
    return {
      year: Number(u.year) || y,
      dateFrom: (u.dateFrom as string) ?? null,
      dateTo: (u.dateTo as string) ?? null,
      pipelineId: u.pipelineId != null ? Number(u.pipelineId) : null,
      targets,
    };
  },
};
