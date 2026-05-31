import axios from 'axios';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';
import {
  parseTargetVsAchievementRow,
  type TargetVsAchievementResponse,
} from './salesDashboard';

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
}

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
  months: ActivityMonthlyMonth[];
}

/** GET /api/presales/dashboard/summary */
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
  totalActivities: number;
  pendingActivities: number;
}

/** GET /api/presales/dashboard/lost-deals-by-stage */
export interface LostDealStageRow {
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
  stages: LostDealStageRow[];
}

const api = axios.create({
  baseURL: withApiBase('/api/presales'),
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    (config.headers = config.headers || {}).Authorization = `Bearer ${token}`;
  }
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

const unwrap = <T,>(payload: any): T => {
  if (payload && typeof payload === 'object' && 'data' in payload && payload.data !== undefined) {
    return payload.data as T;
  }
  return payload as T;
};

/** GET /api/presales/dashboard/target-vs-achievement — year required; optional dateFrom+dateTo, pipelineId */
function presalesTargetParams(q?: {
  dateFrom?: string;
  dateTo?: string;
  pipelineId?: number;
}): Record<string, string | number> {
  const params: Record<string, string | number> = {};
  if (!q) return params;
  const from = q.dateFrom?.trim() ?? '';
  const to = q.dateTo?.trim() ?? '';
  if (from && to) {
    params.dateFrom = from;
    params.dateTo = to;
  }
  if (q.pipelineId != null && q.pipelineId > 0) params.pipelineId = q.pipelineId;
  return params;
}

export const presalesApi = {
  getTargetVsAchievement: async (
    year: number,
    q?: { dateFrom?: string; dateTo?: string; pipelineId?: number },
  ): Promise<TargetVsAchievementResponse> => {
    const y = Math.floor(Number(year));
    if (!Number.isFinite(y) || y < 1970 || y > 2100) throw new Error('Invalid year');
    const response = await api.get('/dashboard/target-vs-achievement', {
      params: { year: y, ...presalesTargetParams(q) },
    });
    const body = response.data;
    const u =
      body && typeof body === 'object' && 'data' in body && body.data !== undefined
        ? (body.data as Record<string, unknown>)
        : (body as Record<string, unknown>);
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

  getDealsStatusMonthly: async (year: number): Promise<DealStatusMonthlyResponse> => {
    const y = Math.floor(Number(year));
    if (!Number.isFinite(y) || y < 1970 || y > 2100) {
      throw new Error('Invalid year');
    }
    const response = await api.get('/dashboard/deals-status-monthly', {
      params: { year: y },
    });
    return unwrap<DealStatusMonthlyResponse>(response.data);
  },

  getActivitiesMonthly: async (year: number): Promise<ActivityMonthlyResponse> => {
    const y = Math.floor(Number(year));
    if (!Number.isFinite(y) || y < 1970 || y > 2100) {
      throw new Error('Invalid year');
    }
    const response = await api.get('/dashboard/activities-monthly', {
      params: { year: y },
    });
    return unwrap<ActivityMonthlyResponse>(response.data);
  },

  getDashboardSummary: async (): Promise<SummaryResponse> => {
    const response = await api.get('/dashboard/summary');
    return unwrap<SummaryResponse>(response.data);
  },

  getLostDealsByStage: async (): Promise<LostDealsByStageResponse> => {
    const response = await api.get('/dashboard/lost-deals-by-stage');
    const body = response.data;
    if (body && typeof body === 'object' && 'data' in body && body.data !== undefined) {
      return body.data as LostDealsByStageResponse;
    }
    return unwrap<LostDealsByStageResponse>(body);
  },
};
