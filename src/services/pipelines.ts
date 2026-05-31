import axios from 'axios';
import {
  type Pipeline,
  type PipelineRequest,
  type PipelineUpdateRequest,
  type Stage,
  type StageOrderRequest,
  type StageRequest,
  type StageUpdateRequest,
} from '../types/pipeline';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';

const api = axios.create({
  baseURL: withApiBase('/api/pipelines'),
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    (config.headers = config.headers || {}).Authorization = `Bearer ${token}`;
  }
  
  // Log all requests to help debug
  if (import.meta.env.DEV) {
    console.log('[Pipelines API] Request:', {
      url: config.url,
      method: config.method,
      params: config.params,
      baseURL: config.baseURL,
      fullURL: `${config.baseURL}${config.url || ''}`,
    });
  }
  
  // Remove any invalid pipelineId parameters (like 'archived' string)
  // This prevents 'archived' from being sent as a query parameter
  if (config.params) {
    if (config.params.pipelineId !== undefined) {
      const pipelineId = config.params.pipelineId;
      // If pipelineId is a string that's not a valid number, remove it
      if (typeof pipelineId === 'string') {
        const lower = pipelineId.toLowerCase().trim();
        if (lower === 'archived' || lower === 'null' || lower === 'undefined' || lower === '' || isNaN(Number(pipelineId))) {
          console.warn('[Pipelines API] Removing invalid pipelineId from request params:', pipelineId);
          delete config.params.pipelineId;
        }
      } else if (typeof pipelineId === 'number' && (isNaN(pipelineId) || !isFinite(pipelineId) || pipelineId <= 0)) {
        console.warn('[Pipelines API] Removing invalid numeric pipelineId from request params:', pipelineId);
        delete config.params.pipelineId;
      }
    }
  }
  
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      console.warn(`Unauthorized (${error?.response?.status}) when calling pipelines API. Logging out.`);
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

export type PipelineNameCheckResult = {
  available: boolean;
  nameChecked: string;
};

export const pipelinesApi = {
  /** GET /api/pipelines/check-name?name=... (ADMIN). Optional live feedback before create. */
  checkName: async (name: string): Promise<PipelineNameCheckResult> => {
    const response = await api.get('/check-name', { params: { name } });
    const raw = response.data;
    const inner = raw && typeof raw === 'object' && 'data' in raw ? (raw as { data: unknown }).data : raw;
    if (inner && typeof inner === 'object' && 'available' in inner) {
      return inner as PipelineNameCheckResult;
    }
    return { available: true, nameChecked: name.trim() };
  },
  list: async (params: { active?: boolean; includeStages?: boolean } = {}): Promise<Pipeline[]> => {
    const query = {
      includeStages: true,
      ...params,
    };
    const response = await api.get('', { params: query });
    return unwrap<Pipeline[]>(response.data);
  },

  listArchived: async (params: { includeStages?: boolean } = {}): Promise<Pipeline[]> => {
    const query: Record<string, any> = {
      includeStages: true,
      ...params,
    };
    
    // Explicitly ensure no pipelineId is in the query params
    if (query.pipelineId !== undefined) {
      delete query.pipelineId;
    }
    
    // The backend route /api/pipelines/archived might be matching /api/pipelines/:pipelineId
    // Try using the base endpoint with a query parameter instead
    // First, try the /archived endpoint
    try {
      const response = await api.get('/archived', { 
        params: query,
      });
      return unwrap<Pipeline[]>(response.data);
    } catch (err: any) {
      // If we get an error about pipelineId='archived', the backend is treating it as a path param
      // Fallback: use query parameter approach
      if (err?.response?.data?.message?.includes("pipelineId") && err?.response?.data?.message?.includes("archived")) {
        console.warn('[Pipelines API] Backend treating /archived as pipelineId. Using query parameter fallback.');
        const fallbackQuery: Record<string, any> = {
          ...query,
          deleted: true, // Try deleted=true
        };
        delete fallbackQuery.pipelineId;
        const fallbackResponse = await api.get('', { params: fallbackQuery });
        return unwrap<Pipeline[]>(fallbackResponse.data);
      }
      // Re-throw if it's a different error
      throw err;
    }
  },

  listCategories: async (): Promise<string[]> => {
    const response = await api.get('/categories');
    return unwrap<string[]>(response.data);
  },

  get: async (pipelineId: number, includeStages = true): Promise<Pipeline> => {
    const response = await api.get(`/${pipelineId}`, {
      params: { includeStages },
    });
    return unwrap<Pipeline>(response.data);
  },

  create: async (payload: PipelineRequest): Promise<Pipeline> => {
    const response = await api.post('', payload);
    return unwrap<Pipeline>(response.data);
  },

  update: async (pipelineId: number, payload: PipelineUpdateRequest): Promise<Pipeline> => {
    const response = await api.patch(`/${pipelineId}`, payload);
    return unwrap<Pipeline>(response.data);
  },

  delete: async (pipelineId: number, hard?: boolean): Promise<void> => {
    await api.delete(`/${pipelineId}`, {
      params: hard ? { hard } : undefined,
    });
  },

  archive: async (pipelineId: number): Promise<Pipeline> => {
    const response = await api.patch(`/${pipelineId}/archive`);
    return unwrap<Pipeline>(response.data);
  },

  unarchive: async (pipelineId: number, includeStages = true): Promise<Pipeline> => {
    const response = await api.patch(`/${pipelineId}/unarchive`, null, {
      params: { includeStages },
    });
    return unwrap<Pipeline>(response.data);
  },

  createStage: async (pipelineId: number, payload: StageRequest): Promise<Stage> => {
    const response = await api.post<Stage>(`/${pipelineId}/stages`, payload);
    return unwrap<Stage>(response.data);
  },

  updateStage: async (pipelineId: number, stageId: number, payload: StageUpdateRequest): Promise<Stage> => {
    const response = await api.patch<Stage>(`/${pipelineId}/stages/${stageId}`, payload);
    return unwrap<Stage>(response.data);
  },

  deleteStage: async (pipelineId: number, stageId: number, hard?: boolean): Promise<void> => {
    await api.delete<void>(`/${pipelineId}/stages/${stageId}`, {
      params: hard ? { hard } : undefined,
    });
  },

  reorderStages: async (pipelineId: number, request: StageOrderRequest): Promise<void> => {
    await api.post<void>(`/${pipelineId}/stages/reorder`, request);
  },

  reorderPipelines: async (request: { orderedPipelineIds: number[] }): Promise<void> => {
    await api.post<void>('/reorder', request);
  },
};


