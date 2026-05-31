import axios from 'axios';
import {
  type Deal,
  type DealCategory,
  type DealCreateRequest,
  type DealDetailResponse,
  type DealEditRequest,
  type DealEditRequestCreatePayload,
  type DealRelationshipManagerDealSummary,
  type DealServiceAssignment,
  type ServiceCommercialStatusUpdate,
  type DealServiceDealSummary,
  type DealSource,
  type DealStageUpdateRequest,
  type DealStatus,
  type DealStatusUpdateRequest,
  type DealUpdateRequest,
  type CrossPipelineSiblingSummary,
} from '../types/deal';
import type { Pipeline } from '../types/pipeline';
import type { Person } from '../types/person';
import type { Activity } from '../services/activities';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';

const api = axios.create({
  baseURL: withApiBase('/api/deals'),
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
    if (error?.response?.status === 401) {
      console.warn('Unauthorized (401) when calling deals API. Logging out.');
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

/** Helpers for normalizing nested deal payloads from API. */
function pickDealNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function pickDealBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const lower = v.trim().toLowerCase();
    if (lower === 'true' || lower === '1') return true;
    if (lower === 'false' || lower === '0' || lower === '') return false;
  }
  return false;
}

function pickOptionalTrimmedString(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/** Nested persons from `/api/deals` list may use snake_case phone fields. */
function normalizePersonFromDealList(raw: unknown): Person {
  if (!raw || typeof raw !== 'object') return raw as Person;
  const r = raw as Record<string, unknown>;
  const next: Record<string, unknown> = { ...r };

  const existingPhone = pickOptionalTrimmedString(next.phone);
  if (!existingPhone && next.phone_number != null) {
    next.phone = pickOptionalTrimmedString(next.phone_number);
  }
  if (!pickOptionalTrimmedString(next.phone) && next.mobile != null) {
    next.phone = pickOptionalTrimmedString(next.mobile);
  }
  if (!pickOptionalTrimmedString(next.phone) && next.mobile_number != null) {
    next.phone = pickOptionalTrimmedString(next.mobile_number);
  }

  if (!pickOptionalTrimmedString(next.phone) && next.contact_number != null) {
    next.phone = pickOptionalTrimmedString(next.contact_number);
  }
  if (!pickOptionalTrimmedString(next.phone) && next.contact_phone != null) {
    next.phone = pickOptionalTrimmedString(next.contact_phone);
  }
  if (!pickOptionalTrimmedString(next.phone) && next.contactPhone != null) {
    next.phone = pickOptionalTrimmedString(next.contactPhone);
  }

  delete next.phone_number;
  delete next.mobile_number;
  delete next.contact_number;

  return next as unknown as Person;
}

function normalizeServiceAssignment(raw: Record<string, unknown>): DealServiceAssignment {
  return {
    assignmentId: pickDealNum(raw.assignmentId ?? raw.assignment_id) ?? 0,
    serviceType: String(raw.serviceType ?? raw.service_type ?? ''),
    serviceManagerId: pickDealNum(raw.serviceManagerId ?? raw.service_manager_id) ?? 0,
    serviceManagerName:
      raw.serviceManagerName != null || raw.service_manager_name != null
        ? String(raw.serviceManagerName ?? raw.service_manager_name)
        : null,
    serviceManagerPipelineId:
      pickDealNum(raw.serviceManagerPipelineId ?? raw.service_manager_pipeline_id) ?? null,
    serviceManagerPipelineName:
      raw.serviceManagerPipelineName != null || raw.service_manager_pipeline_name != null
        ? String(raw.serviceManagerPipelineName ?? raw.service_manager_pipeline_name)
        : null,
    status: String(raw.status ?? ''),
    commercialWon: pickDealBool(raw.commercialWon ?? raw.commercial_won),
    commercialWonAt:
      raw.commercialWonAt != null || raw.commercial_won_at != null
        ? String(raw.commercialWonAt ?? raw.commercial_won_at)
        : null,
    commercialLost: pickDealBool(raw.commercialLost ?? raw.commercial_lost),
    commercialLostAt:
      raw.commercialLostAt != null || raw.commercial_lost_at != null
        ? String(raw.commercialLostAt ?? raw.commercial_lost_at)
        : null,
  };
}

function normalizeServiceDealSummary(raw: Record<string, unknown>): DealServiceDealSummary {
  return {
    dealId: pickDealNum(raw.dealId ?? raw.deal_id) ?? 0,
    serviceType: String(raw.serviceType ?? raw.service_type ?? ''),
    serviceManagerId: pickDealNum(raw.serviceManagerId ?? raw.service_manager_id) ?? null,
    serviceManagerName:
      raw.serviceManagerName != null || raw.service_manager_name != null
        ? String(raw.serviceManagerName ?? raw.service_manager_name)
        : null,
    pipelineId: pickDealNum(raw.pipelineId ?? raw.pipeline_id) ?? null,
    pipelineName:
      raw.pipelineName != null || raw.pipeline_name != null
        ? String(raw.pipelineName ?? raw.pipeline_name)
        : null,
    stageId: pickDealNum(raw.stageId ?? raw.stage_id) ?? null,
    stageName:
      raw.stageName != null || raw.stage_name != null ? String(raw.stageName ?? raw.stage_name) : null,
    status: raw.status != null ? String(raw.status) : null,
  };
}

function normalizeRelationshipManagerDealSummary(raw: Record<string, unknown>): DealRelationshipManagerDealSummary {
  return {
    dealId: pickDealNum(raw.dealId ?? raw.deal_id) ?? 0,
    serviceType:
      raw.serviceType != null || raw.service_type != null ? String(raw.serviceType ?? raw.service_type) : null,
    ownerId: pickDealNum(raw.ownerId ?? raw.owner_id) ?? null,
    ownerDisplayName:
      raw.ownerDisplayName != null || raw.owner_display_name != null
        ? String(raw.ownerDisplayName ?? raw.owner_display_name)
        : null,
    pipelineId: pickDealNum(raw.pipelineId ?? raw.pipeline_id) ?? null,
    pipelineName:
      raw.pipelineName != null || raw.pipeline_name != null
        ? String(raw.pipelineName ?? raw.pipeline_name)
        : null,
    stageId: pickDealNum(raw.stageId ?? raw.stage_id) ?? null,
    stageName:
      raw.stageName != null || raw.stage_name != null ? String(raw.stageName ?? raw.stage_name) : null,
    status: raw.status != null ? String(raw.status) : null,
  };
}

/** Map snake_case deal fields from API to camelCase used in the app. */
function normalizeDealFromApi(raw: unknown): Deal {
  if (!raw || typeof raw !== 'object') return raw as Deal;
  const r = raw as Record<string, unknown>;
  const next: Record<string, unknown> = { ...r };
  if (next.ownerId == null && next.owner_id != null) {
    next.ownerId = pickDealNum(next.owner_id) ?? null;
    delete next.owner_id;
  }
  if (next.ownerDisplayName == null && next.owner_display_name != null) {
    next.ownerDisplayName = pickOptionalTrimmedString(next.owner_display_name);
    delete next.owner_display_name;
  }
  if (next.ownerName == null && next.owner_name != null) {
    next.ownerName = pickOptionalTrimmedString(next.owner_name);
    delete next.owner_name;
  }
  if (next.pipelineName == null && next.pipeline_name != null) {
    next.pipelineName = pickOptionalTrimmedString(next.pipeline_name);
    delete next.pipeline_name;
  }
  if (next.stageName == null && next.stage_name != null) {
    next.stageName = pickOptionalTrimmedString(next.stage_name);
    delete next.stage_name;
  }
  if (next.previousPresalesOwnerId == null && next.previous_presales_owner_id != null) {
    const v = next.previous_presales_owner_id;
    next.previousPresalesOwnerId =
      typeof v === 'number' || typeof v === 'string' ? Number(v) : null;
  }
  const interestPairs = [
    ['interestedInPlanning', 'interested_in_planning'],
    ['interestedInDecor', 'interested_in_decor'],
    ['interestedInVenue', 'interested_in_venue'],
  ] as const;
  for (const [camel, snake] of interestPairs) {
    if (next[camel] == null && next[snake] != null && next[snake] !== undefined) {
      const v = next[snake];
      if (typeof v === 'boolean') next[camel] = v;
      else if (v === 'true') next[camel] = true;
      else if (v === 'false') next[camel] = false;
      else if (typeof v === 'number') next[camel] = v !== 0;
    }
  }

  const assignSrc = Array.isArray(next.serviceAssignments)
    ? next.serviceAssignments
    : Array.isArray(next.service_assignments)
      ? next.service_assignments
      : null;
  if (assignSrc) {
    next.serviceAssignments = (assignSrc as unknown[])
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => normalizeServiceAssignment(x));
    delete next.service_assignments;
  }

  const dealsSrc = Array.isArray(next.serviceDeals)
    ? next.serviceDeals
    : Array.isArray(next.service_deals)
      ? next.service_deals
      : null;
  if (dealsSrc) {
    next.serviceDeals = (dealsSrc as unknown[])
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => normalizeServiceDealSummary(x));
    delete next.service_deals;
  }

  const rmDealsSrc = Array.isArray(next.relationshipManagerDeals)
    ? next.relationshipManagerDeals
    : Array.isArray(next.relationship_manager_deals)
      ? next.relationship_manager_deals
      : null;
  if (rmDealsSrc) {
    next.relationshipManagerDeals = (rmDealsSrc as unknown[])
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => normalizeRelationshipManagerDealSummary(x));
    delete next.relationship_manager_deals;
  }

  if (next.parentRmDealId == null && next.parent_rm_deal_id != null) {
    next.parentRmDealId = pickDealNum(next.parent_rm_deal_id) ?? null;
    delete next.parent_rm_deal_id;
  }
  if (next.parentPresalesDealId == null && next.parent_presales_deal_id != null) {
    next.parentPresalesDealId = pickDealNum(next.parent_presales_deal_id) ?? null;
    delete next.parent_presales_deal_id;
  }
  if (next.previousRelationshipManagerId == null && next.previous_relationship_manager_id != null) {
    next.previousRelationshipManagerId = pickDealNum(next.previous_relationship_manager_id) ?? null;
    delete next.previous_relationship_manager_id;
  }
  if (next.tbsServiceType == null && next.tbs_service_type != null) {
    next.tbsServiceType = String(next.tbs_service_type);
    delete next.tbs_service_type;
  }

  const existingDealPhone = pickOptionalTrimmedString(next.phoneNumber);
  if (!existingDealPhone) {
    const fromSnake =
      pickOptionalTrimmedString(next.phone_number) ??
      pickOptionalTrimmedString(next.contact_number) ??
      pickOptionalTrimmedString(next.contactNumber) ??
      pickOptionalTrimmedString(next.mobile) ??
      pickOptionalTrimmedString(next.mobile_number) ??
      pickOptionalTrimmedString(next.mobileNumber) ??
      pickOptionalTrimmedString(next.contact_phone) ??
      pickOptionalTrimmedString(next.contactPhone) ??
      pickOptionalTrimmedString(next.primary_phone) ??
      pickOptionalTrimmedString(next.primaryPhone);
    if (fromSnake) next.phoneNumber = fromSnake;
  }
  delete next.phone_number;
  delete next.contact_number;

  if ('crossPipelineSibling' in r || 'cross_pipeline_sibling' in r) {
    const rawSibling = r.crossPipelineSibling ?? r.cross_pipeline_sibling;
    next.crossPipelineSibling =
      rawSibling == null ? null : normalizeCrossPipelineSiblingSummary(rawSibling);
    delete next.cross_pipeline_sibling;
  }

  return next as unknown as Deal;
}

function normalizeCrossPipelineSiblingSummary(raw: unknown): CrossPipelineSiblingSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const dealId = pickDealNum(r.dealId ?? r.deal_id ?? r.id);
  const pipelineId = pickDealNum(r.pipelineId ?? r.pipeline_id);
  if (dealId == null || pipelineId == null) return null;
  return {
    dealId,
    pipelineId,
    pipelineName: pickOptionalTrimmedString(r.pipelineName ?? r.pipeline_name),
    stageId: pickDealNum(r.stageId ?? r.stage_id) ?? null,
    stageName: pickOptionalTrimmedString(r.stageName ?? r.stage_name),
    value: pickDealNum(r.value) ?? 0,
    status: (String(r.status ?? 'IN_PROGRESS') as DealStatus),
    ownerId: pickDealNum(r.ownerId ?? r.owner_id) ?? null,
    ownerDisplayName: pickOptionalTrimmedString(r.ownerDisplayName ?? r.owner_display_name),
  };
}

const statusEndpointMap: Record<DealStatus, string> = {
  WON: '/won',
  LOST: '/lost',
  IN_PROGRESS: '/inprogress',
};

export type DealSortField = 
  | 'nextActivity'
  | 'name'
  | 'value'
  | 'personName'
  | 'organizationName'
  | 'eventDate'
  | 'createdAt'
  | 'updatedAt'
  | 'completedActivitiesCount'
  | 'pendingActivitiesCount'
  | 'productsCount'
  | 'ownerName';

export type SortDirection = 'asc' | 'desc';

export interface DealListParams {
  sort?: DealSortField;
  direction?: SortDirection;
  pipelineId?: number;
  personId?: number;
  stageId?: number; // Filter by stage ID
  status?: DealStatus | 'all';
  organizationId?: number;
  categoryId?: number;
  managerId?: number;
  dateFrom?: string; // YYYY-MM-DD format
  dateTo?: string; // YYYY-MM-DD format
  search?: string;
  source?: DealSource; // Filter by deal source
  /** Legacy two-request flow: filter by previous presales owner only. Prefer `includeHandedOffForPreviousPresalesOwner`. */
  previousPresalesOwnerId?: number;
  /**
   * Single-request presales board: requires `pipelineId`. Server returns
   * deals in that pipeline OR deals where `previous_presales_owner_id` is the authenticated user.
   */
  includeHandedOffForPreviousPresalesOwner?: boolean;
  limit?: number; // Number of deals per page (default: 100)
  offset?: number; // Number of deals to skip (for pagination)
}

export interface DealsListResponse {
  deals: Deal[];
  totalCount: number;
  persons?: Person[];      // NEW: All persons linked to the returned deals
  activities?: Activity[]; // NEW: All activities linked to the returned deals
}

export interface StageTotal {
  stageId: number;
  stageName: string;
  dealCount: number;
  totalValue: number;
}

export interface StageTotalsResponse {
  stageTotals: StageTotal[];
  unassigned: {
    dealCount: number;
    totalValue: number;
  };
}

export const dealsApi = {
  list: async (params?: DealListParams): Promise<DealsListResponse> => {
    const queryParams: Record<string, string> = {};
    if (params?.sort) {
      queryParams.sort = `${params.sort},${params.direction || 'asc'}`;
    }
    if (params?.pipelineId !== undefined) {
      // Validate that pipelineId is a valid number, not a string like 'archived'
      const pipelineId = params.pipelineId;
      if (typeof pipelineId === 'number' && !isNaN(pipelineId) && isFinite(pipelineId)) {
        queryParams.pipelineId = String(pipelineId);
      } else if (typeof pipelineId === 'string') {
        // Try to parse it as a number
        const parsed = Number(pipelineId);
        if (!isNaN(parsed) && isFinite(parsed)) {
          queryParams.pipelineId = String(parsed);
        }
        // If it's not a valid number (like 'archived'), don't add it to query params
      }
    }
    if (params?.stageId !== undefined) {
      queryParams.stageId = String(params.stageId);
    }
    if (params?.personId !== undefined) {
      queryParams.personId = String(params.personId);
    }
    if (params?.status && params.status !== 'all') {
      queryParams.status = params.status;
    }
    if (params?.organizationId !== undefined) {
      queryParams.organizationId = String(params.organizationId);
    }
    if (params?.categoryId !== undefined) {
      queryParams.categoryId = String(params.categoryId);
    }
    if (params?.managerId !== undefined) {
      queryParams.managerId = String(params.managerId);
    }
    if (params?.dateFrom) {
      queryParams.dateFrom = params.dateFrom;
    }
    if (params?.dateTo) {
      queryParams.dateTo = params.dateTo;
    }
    if (params?.search) {
      queryParams.search = params.search;
    }
    if (params?.source) {
      queryParams.source = params.source;
    }
    if (params?.previousPresalesOwnerId !== undefined) {
      queryParams.previousPresalesOwnerId = String(params.previousPresalesOwnerId);
    }
    if (params?.includeHandedOffForPreviousPresalesOwner === true) {
      queryParams.includeHandedOffForPreviousPresalesOwner = 'true';
    }
    // Add pagination parameters
    if (params?.limit !== undefined) {
      queryParams.limit = String(params.limit);
    }
    if (params?.offset !== undefined) {
      queryParams.offset = String(params.offset);
    }
    const response = await api.get('', { params: queryParams });
    const data = unwrap<any>(response.data);
    
    // Handle both old format (array) and new format (object with deals, totalCount, persons, activities)
    if (Array.isArray(data)) {
      // Backward compatibility: if response is array, wrap it
      const deals = data.map(normalizeDealFromApi);
      return {
        deals,
        totalCount: deals.length,
        persons: [],
        activities: []
      };
    }
    
    // New format: object with deals, totalCount, persons, and activities
    return {
      deals: (data.deals || []).map(normalizeDealFromApi),
      totalCount: data.totalCount || 0,
      persons: (data.persons || []).map(normalizePersonFromDealList),
      activities: data.activities || []
    };
  },

  listCategories: async (): Promise<DealCategory[]> => {
    const response = await api.get('/categories');
    return unwrap<DealCategory[]>(response.data);
  },

  listByStatus: async (status: DealStatus): Promise<Deal[]> => {
    const endpoint = statusEndpointMap[status];
    const response = await api.get(endpoint);
    return unwrap<Deal[]>(response.data);
  },

  getRevenueTotal: async (params?: {
    status?: DealStatus | 'all';
    categoryId?: number;
    managerId?: number;
    pipelineId?: number;
    organizationId?: number;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
    source?: DealSource;
    stageId?: number;
  }): Promise<{ totalRevenue: number; dealCount: number; currency: string }> => {
    const queryParams: Record<string, string> = {};
    
    // Status parameter (default to WON for revenue calculation)
    if (params?.status) {
      queryParams.status = params.status;
    } else {
      queryParams.status = 'WON'; // Default to WON for revenue
    }
    
    if (params?.categoryId !== undefined) {
      queryParams.categoryId = String(params.categoryId);
    }
    if (params?.managerId !== undefined) {
      queryParams.managerId = String(params.managerId);
    }
    if (params?.pipelineId !== undefined) {
      queryParams.pipelineId = String(params.pipelineId);
    }
    if (params?.organizationId !== undefined) {
      queryParams.organizationId = String(params.organizationId);
    }
    if (params?.dateFrom) {
      queryParams.dateFrom = params.dateFrom;
    }
    if (params?.dateTo) {
      queryParams.dateTo = params.dateTo;
    }
    if (params?.search) {
      queryParams.search = params.search;
    }
    if (params?.source) {
      queryParams.source = params.source;
    }
    if (params?.stageId !== undefined) {
      queryParams.stageId = String(params.stageId);
    }
    
    const response = await api.get('/revenue', { params: queryParams });
    const unwrapped = unwrap<any>(response.data);
    
    // Handle the new response format: { success: true, data: { totalRevenue, dealCount, currency } }
    if (unwrapped && typeof unwrapped === 'object') {
      // Check if it's the wrapped ApiResponse format
      if ('success' in unwrapped && unwrapped.success && 'data' in unwrapped) {
        const data = unwrapped.data;
        return {
          totalRevenue: parseFloat(data?.totalRevenue || '0') || 0,
          dealCount: parseInt(data?.dealCount || '0') || 0,
          currency: data?.currency || 'INR',
        };
      }
      // Fallback: if data is directly in response
      if ('totalRevenue' in unwrapped) {
        return {
          totalRevenue: parseFloat(unwrapped.totalRevenue || '0') || 0,
          dealCount: parseInt(unwrapped.dealCount || '0') || 0,
          currency: unwrapped.currency || 'INR',
        };
      }
    }
    
    // Default fallback
    return {
      totalRevenue: 0,
      dealCount: 0,
      currency: 'INR',
    };
  },

  get: async (id: number): Promise<DealDetailResponse> => {
    const response = await api.get(`/${id}`);
    const raw = unwrap<DealDetailResponse>(response.data);
    return {
      ...raw,
      deal: normalizeDealFromApi(raw.deal),
    };
  },

  create: async (payload: DealCreateRequest): Promise<Deal> => {
    const response = await api.post('', payload);
    return unwrap<Deal>(response.data);
  },

  moveToStage: async (id: number, request: DealStageUpdateRequest): Promise<Deal> => {
    const response = await api.put(`/${id}/stage`, request);
    return normalizeDealFromApi(unwrap<Deal>(response.data));
  },

  updateStatus: async (id: number, request: DealStatusUpdateRequest): Promise<Deal> => {
    const response = await api.patch(`/${id}/status`, request);
    return unwrap<Deal>(response.data);
  },

  updateServiceCommercialStatus: async (
    id: number,
    updates: ServiceCommercialStatusUpdate[],
  ): Promise<Deal> => {
    const response = await api.post(`/${id}/service-commercial-status`, { updates });
    return normalizeDealFromApi(unwrap<Deal>(response.data));
  },

  update: async (id: number, payload: DealUpdateRequest): Promise<Deal> => {
    const response = await api.patch(`/${id}`, payload);
    return normalizeDealFromApi(unwrap<Deal>(response.data));
  },

  remove: async (id: number): Promise<void> => {
    await api.delete(`/${id}`);
  },

  getAvailablePipelines: async (dealId: number): Promise<Pipeline[]> => {
    const response = await api.get(`/${dealId}/available-pipelines`);
    return unwrap<Pipeline[]>(response.data);
  },

  listSources: async (): Promise<Array<{ code: string; label: string }>> => {
    const response = await api.get('/sources');
    return unwrap<Array<{ code: string; label: string }>>(response.data);
  },

  listSubSources: async (): Promise<Array<{ code: string; label: string }>> => {
    const response = await api.get('/sub-sources');
    return unwrap<Array<{ code: string; label: string }>>(response.data);
  },

  getStageDurations: async (dealId: number): Promise<Record<number, number>> => {
    const response = await api.get(`/${dealId}/stage-durations`);
    return unwrap<Record<number, number>>(response.data);
  },

  getCurrentStageDuration: async (dealId: number): Promise<number> => {
    const response = await api.get(`/${dealId}/current-stage-duration`);
    return unwrap<number>(response.data);
  },

  getStageTotals: async (params?: DealListParams): Promise<StageTotalsResponse> => {
    const queryParams: Record<string, string> = {};
    
    // pipelineId is required for stage totals
    if (params?.pipelineId !== undefined) {
      const pipelineId = params.pipelineId;
      if (typeof pipelineId === 'number' && !isNaN(pipelineId) && isFinite(pipelineId)) {
        queryParams.pipelineId = String(pipelineId);
      } else if (typeof pipelineId === 'string') {
        const parsed = Number(pipelineId);
        if (!isNaN(parsed) && isFinite(parsed)) {
          queryParams.pipelineId = String(parsed);
        }
      }
    }
    
    // Add filter parameters (same as list endpoint)
    if (params?.status && params.status !== 'all') {
      queryParams.status = params.status;
    }
    if (params?.organizationId !== undefined) {
      queryParams.organizationId = String(params.organizationId);
    }
    if (params?.categoryId !== undefined) {
      queryParams.categoryId = String(params.categoryId);
    }
    if (params?.managerId !== undefined) {
      queryParams.managerId = String(params.managerId);
    }
    if (params?.dateFrom) {
      queryParams.dateFrom = params.dateFrom;
    }
    if (params?.dateTo) {
      queryParams.dateTo = params.dateTo;
    }
    if (params?.search) {
      queryParams.search = params.search;
    }
    if (params?.source) {
      queryParams.source = params.source;
    }
    
    const response = await api.get('/stage-totals', { params: queryParams });
    return unwrap<StageTotalsResponse>(response.data);
  },

  getAverageDealTimeline: async (): Promise<AverageDealTimelineResponse> => {
    const response = await api.get('/average-deal-timeline');
    return unwrap<AverageDealTimelineResponse>(response.data);
  },

  // Diverted deals only (deal_source = 'DIVERT'), across all time
  getAverageDealTimelineDiverted: async (): Promise<AverageDealTimelineDivertedResponse> => {
    const response = await api.get('/average-deal-timeline-diverted');
    return unwrap<AverageDealTimelineDivertedResponse>(response.data);
  },

  // All LOST deals by current stage (non‑deleted)
  getLostByStage: async (): Promise<LostByStageResponse> => {
    const response = await api.get('/lost-by-stage');
    return unwrap<LostByStageResponse>(response.data);
  },

  // Won Deal Edit Requests
  createEditRequest: async (dealId: number, payload: DealEditRequestCreatePayload): Promise<DealEditRequest> => {
    const response = await api.post(`/${dealId}/edit-requests`, payload);
    return unwrap<DealEditRequest>(response.data);
  },

  listPendingEditRequests: async (): Promise<DealEditRequest[]> => {
    const response = await api.get('/edit-requests/pending');
    return unwrap<DealEditRequest[]>(response.data);
  },

  acceptEditRequest: async (
    requestId: number,
    payload?: { adminComment?: string },
  ): Promise<DealEditRequest> => {
    const response = await api.post(`/edit-requests/${requestId}/accept`, payload ?? {});
    return unwrap<DealEditRequest>(response.data);
  },

  rejectEditRequest: async (
    requestId: number,
    payload?: { adminComment?: string },
  ): Promise<DealEditRequest> => {
    const response = await api.post(`/edit-requests/${requestId}/reject`, payload ?? {});
    return unwrap<DealEditRequest>(response.data);
  },

  getCrossPipelineSibling: async (dealId: number): Promise<CrossPipelineSiblingSummary | null> => {
    const response = await api.get(`/${dealId}/cross-pipeline-sibling`);
    const payload = response.data;
    const inner =
      payload && typeof payload === 'object' && 'data' in payload && payload.data !== undefined
        ? (payload as { data: unknown }).data
        : payload;
    if (!inner || typeof inner !== 'object') return null;
    const siblingRaw = (inner as Record<string, unknown>).sibling;
    if (siblingRaw == null) return null;
    return normalizeCrossPipelineSiblingSummary(siblingRaw);
  },
};

export interface AverageDealTimelineStageStatusBreakdown {
  status: DealStatus;
  avgDaysInStage: number;
  visitCount: number;
}

export interface AverageDealTimelineStage {
  stageName: string;
  avgDaysInStage: number;
  visitCount: number;
  byStatus?: AverageDealTimelineStageStatusBreakdown[];
}

export interface AverageDealTimelineMonth {
  month: string;
  byStageName: AverageDealTimelineStage[];
}

export interface AverageDealTimelineResponse {
  byMonth: AverageDealTimelineMonth[];
}

// Diverted deals: average number of days diverted deals spend in each stage (all time)
export interface AverageDealTimelineDivertedResponse {
  byStageName: AverageDealTimelineStage[];
}

export interface LostByStageCategoryBreakdown {
  category: string | null;
  lostCount: number;
}

export interface LostByStageRow {
  stageId: number;
  stageName: string;
  lostCount: number;
  categories?: LostByStageCategoryBreakdown[];
  avgDaysToLost: number;
}

export interface LostByStageResponse {
  stages: LostByStageRow[];
}

