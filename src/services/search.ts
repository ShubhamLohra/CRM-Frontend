import axios from 'axios';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';
import { pipelinesApi } from './pipelines';

const api = axios.create({
  baseURL: withApiBase('/api/search'),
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
      console.warn(`Unauthorized (${error?.response?.status}) when calling search API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

export interface SearchResult {
  type: 'deal' | 'person' | 'organization' | 'activity';
  id: number;
  title: string;
  subtitle?: string;
  status?: string;
  value?: number;
  /** Deal only: pipeline label shown in search row */
  pipelineName?: string;
}

// API Response types matching backend structure
interface PersonDTO {
  id: number;
  name: string;
  instagramId?: string | null;
  phone?: string | null;
  email?: string | null;
  organizationId?: number | null;
  organizationName?: string | null;
  ownerId?: number | null;
  ownerDisplayName?: string | null;
  [key: string]: any; // Allow other fields
}

interface DealResponse {
  id: number;
  name: string;
  value?: number | null;
  personId?: number | null;
  personName?: string | null;
  phoneNumber?: string | null;
  venue?: string | null;
  organizationId?: number | null;
  organizationName?: string | null;
  pipelineId?: number | null;
  pipelineName?: string | null;
  stageId?: number | null;
  status: string;
  [key: string]: any; // Allow other fields
}

interface GlobalSearchData {
  persons: PersonDTO[];
  deals: DealResponse[];
  personsCount: number;
  dealsCount: number;
  totalCount: number;
}

interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface SearchResponse {
  results: SearchResult[];
}

// Transform API response to SearchResult format
function transformSearchResults(
  data: GlobalSearchData,
  pipelineNameById: Map<number, string>,
): SearchResult[] {
  const results: SearchResult[] = [];

  // Transform persons
  data.persons.forEach((person) => {
    const subtitleParts: string[] = [];
    if (person.organizationName) subtitleParts.push(person.organizationName);
    if (person.phone) subtitleParts.push(person.phone);
    if (person.email) subtitleParts.push(person.email);
    if (person.instagramId) subtitleParts.push(`@${person.instagramId}`);

    results.push({
      type: 'person',
      id: person.id,
      title: person.name,
      subtitle: subtitleParts.length > 0 ? subtitleParts.join(' · ') : undefined,
    });
  });

  // Transform deals (subtitle: person / phone / venue — pipeline shown as badge in UI)
  data.deals.forEach((deal) => {
    const subtitleParts: string[] = [];
    if (deal.personName) subtitleParts.push(deal.personName);
    if (deal.phoneNumber) subtitleParts.push(deal.phoneNumber);
    if (deal.venue) subtitleParts.push(deal.venue);

    const pipelineName =
      deal.pipelineName ||
      (typeof deal.pipeline === 'object' && deal.pipeline?.name) ||
      (deal.pipelineId != null ? pipelineNameById.get(deal.pipelineId) : undefined);

    results.push({
      type: 'deal',
      id: deal.id,
      title: deal.name,
      subtitle: subtitleParts.length > 0 ? subtitleParts.join(' · ') : undefined,
      status: deal.status,
      value: deal.value || undefined,
      pipelineName: pipelineName || undefined,
    });
  });

  return results;
}

export const searchApi = {
  search: async (query: string, limit: number = 10, signal?: AbortSignal): Promise<SearchResponse> => {
    if (!query || query.trim().length === 0) {
      throw new Error('Search query cannot be empty');
    }

    // Check if token exists before making request (authentication is now required)
    const token = getStoredToken();
    if (!token) {
      throw new Error('Authentication required. Please login again.');
    }

    try {
      const response = await api.get<ApiResponse<GlobalSearchData>>('', {
        params: {
          q: query.trim(),
          limit: limit > 0 ? limit : 10,
        },
        signal, // Support request cancellation
      });

      if (!response.data.success) {
        throw new Error(response.data.message || 'Search failed');
      }

      const pipelineNameById = new Map<number, string>();
      try {
        const [active, archived] = await Promise.all([
          pipelinesApi.list({ active: true }).catch(() => [] as { id: number; name: string }[]),
          pipelinesApi.listArchived().catch(() => [] as { id: number; name: string }[]),
        ]);
        [...active, ...archived].forEach((p) => {
          if (p?.id != null && p?.name) pipelineNameById.set(p.id, p.name);
        });
      } catch {
        // Pipelines optional — deal rows still work if API sends pipelineName
      }

      const results = transformSearchResults(response.data.data, pipelineNameById);
      
      return {
        results,
      };
    } catch (error: any) {
      // Handle axios errors with better messages
      if (error.response) {
        // Server responded with error status
        if (error.response.status === 401) {
          throw new Error('Session expired. Please login again.');
        } else if (error.response.status === 403) {
          throw new Error('Access denied. You do not have permission to perform this action.');
        } else if (error.response.data?.message) {
          throw new Error(error.response.data.message);
        }
      } else if (error.request) {
        // Request was made but no response received
        throw new Error('Network error. Please check your connection and try again.');
      }
      // Re-throw if it's already a proper Error object
      throw error;
    }
  },
};

