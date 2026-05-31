import axios from 'axios';
import {
  type Person,
  type PersonSummary,
  type PersonFilters,
  type PageResponse,
  type PersonFilterCondition,
  type SavedPersonFilter,
  type PersonOwner,
  type PersonLabelOption,
  type PersonSourceOption,
  type PersonRequest,
  type FilterMeta,
  type PersonCategory,
} from '../types/person';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';
import { organizationsApi } from './organizations';

const api = axios.create({
  baseURL: withApiBase('/api/persons'),
  headers: {
    'Content-Type': 'application/json',
  },
  paramsSerializer: {
    indexes: null,
  },
});

type RawPerson = Person & {
  organizationName?: string | null;
  ownerDisplayName?: string | null;
  leadDate?: string | null;
  label?: string | null;
  source?: string | null;
};

const normalizePerson = (raw: RawPerson): Person => ({
  ...raw,
  organization: raw.organizationName ?? raw.organization ?? null,
  manager: raw.ownerDisplayName ?? raw.manager ?? null,
  category: raw.categoryName ?? raw.label ?? raw.category ?? null, // Legacy: use categoryName for display
  categoryId: raw.categoryId ?? null,
  categoryName: raw.categoryName ?? null,
  createdDate: raw.leadDate ?? raw.createdDate ?? null,
  source: raw.source ?? null,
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
      console.warn(`Unauthorized (${error?.response?.status}) when calling persons API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

const buildParams = (filters: PersonFilters = {}): Record<string, string> => {
  const params: Record<string, string> = {};
  if (filters.q) params.q = filters.q;
  // Handle label as array or single value
  if (filters.label) {
    if (Array.isArray(filters.label)) {
      params.label = filters.label.join(',');
    } else {
      params.label = filters.label;
    }
  }
  if (filters.source) params.source = filters.source;
  if (filters.dealSource) params.dealSource = filters.dealSource;
  // Handle organizationId as array or single value
  if (filters.organizationId) {
    if (Array.isArray(filters.organizationId)) {
      params.organizationId = filters.organizationId.join(',');
    } else {
      params.organizationId = filters.organizationId.toString();
    }
  }
  // Handle ownerId as array or single value
  if (filters.ownerId) {
    if (Array.isArray(filters.ownerId)) {
      params.ownerId = filters.ownerId.join(',');
    } else {
      params.ownerId = filters.ownerId.toString();
    }
  }
  // Handle categoryId as array or single value
  if (filters.categoryId) {
    if (Array.isArray(filters.categoryId)) {
      params.categoryId = filters.categoryId.join(',');
    } else {
      params.categoryId = filters.categoryId.toString();
    }
  }
  // Handle pipelineId as array or single value
  if (filters.pipelineId) {
    if (Array.isArray(filters.pipelineId)) {
      params.pipelineId = filters.pipelineId.join(',');
    } else {
      params.pipelineId = filters.pipelineId.toString();
    }
  }
  // Legacy support: if category (string) is provided, try to use it (backend may handle it)
  if (filters.category && !filters.categoryId) params.category = filters.category;
  const leadFrom = filters.leadFrom || (filters as any).dateFrom;
  const leadTo = filters.leadTo || (filters as any).dateTo;
  if (leadFrom) params.leadFrom = leadFrom;
  if (leadTo) params.leadTo = leadTo;
  if (filters.eventDate) params.eventDate = filters.eventDate;
  if (filters.page !== undefined) params.page = filters.page.toString();
  if (filters.size !== undefined) params.size = filters.size.toString();
  if (filters.sort) params.sort = filters.sort;
  return params;
};

const normalizePage = (response: PageResponse<RawPerson>): PageResponse<Person> => ({
  ...response,
  content: response.content.map(normalizePerson),
});

export const personsApi = {
  list: async (filters: PersonFilters = {}): Promise<PageResponse<Person>> => {
    const response = await api.get<PageResponse<RawPerson>>('', { params: buildParams(filters) });
    return normalizePage(response.data);
  },

  /**
   * Search persons without role-based restrictions
   * Use this for person picker in create deal/activity pages
   * Endpoint: GET /api/persons/search
   */
  searchUnrestricted: async (
    query: string,
    options: { page?: number; size?: number; sort?: string } = {}
  ): Promise<PageResponse<Person>> => {
    const params: Record<string, string> = {};
    if (query) params.q = query;
    params.page = (options.page ?? 0).toString();
    params.size = (options.size ?? 50).toString();
    params.sort = options.sort || 'name,asc';
    
    const response = await api.get<PageResponse<RawPerson>>('/search', { params });
    return normalizePage(response.data);
  },

  get: async (id: number): Promise<Person> => {
    const response = await api.get<RawPerson>(`/${id}`);
    return normalizePerson(response.data);
  },

  getSummary: async (id: number): Promise<PersonSummary> => {
    const response = await api.get<PersonSummary>(`/${id}/summary`);
    return {
      ...response.data,
      person: normalizePerson(response.data.person as RawPerson),
    } as PersonSummary;
  },

  create: async (payload: PersonRequest): Promise<Person> => {
    const response = await api.post<RawPerson>('', payload);
    return normalizePerson(response.data);
  },

  update: async (id: number, payload: Partial<PersonRequest>): Promise<Person> => {
    const response = await api.put<RawPerson>(`/${id}`, payload);
    return normalizePerson(response.data);
  },

  delete: async (id: number): Promise<void> => {
    await api.delete(`/${id}`);
  },

  bulkDelete: async (ids: number[]): Promise<number> => {
    // Backend expects comma-separated IDs: ?ids=1,2,3
    const idsParam = ids.join(',');
    const response = await api.delete<number>('', { params: { ids: idsParam } });
    return response.data;
  },

  merge: async (targetId: number, duplicateIds: number[]): Promise<Person> => {
    const response = await api.post<RawPerson>(`/${targetId}/merge`, { duplicateIds });
    return normalizePerson(response.data);
  },

  // Check for duplicate persons by phone or Instagram ID
  // Backend endpoint: GET /api/persons?phone=...&instagramId=...&excludeId=...
  checkDuplicates: async (phone?: string, instagramId?: string, excludeId?: number): Promise<Person[]> => {
    const params: any = {};
    if (phone && phone.trim()) {
      params.phone = phone.trim();
    }
    if (instagramId && instagramId.trim()) {
      params.instagramId = instagramId.trim();
    }
    if (excludeId) {
      params.excludeId = excludeId;
    }
    
    // If no search criteria, return empty array
    if (!params.phone && !params.instagramId) {
      return [];
    }
    
    try {
      // Use backend duplicate check endpoint
      const response = await api.get<PageResponse<RawPerson>>('', { params });
      const duplicates = (response.data.content || []).map(normalizePerson);
      
      // Filter out excluded person in case backend doesn't respect excludeId parameter
      if (excludeId) {
        return duplicates.filter(p => p.id !== excludeId);
      }
      
      return duplicates;
    } catch (error) {
      console.error('Error checking for duplicates:', error);
      // Fallback: if backend endpoint fails, try listing all and filtering client-side
      // This should rarely be needed now that backend supports duplicate checking
      try {
        const allPersons = await personsApi.list({ page: 0, size: 10000 });
        return allPersons.content.filter((p) => {
          if (excludeId && p.id === excludeId) return false;
          if (phone && phone.trim() && p.phone && p.phone.trim() === phone.trim()) return true;
          if (instagramId && instagramId.trim() && p.instagramId && p.instagramId.trim().toLowerCase() === instagramId.trim().toLowerCase()) return true;
          return false;
        });
      } catch (fallbackError) {
        console.error('Fallback duplicate check also failed:', fallbackError);
        return [];
      }
    }
  },

  listCategories: async (): Promise<PersonCategory[]> => {
    const response = await api.get<{ success: boolean; message?: string; data: PersonCategory[] } | PersonCategory[]>('/categories');
    // Handle wrapped response: { success: true, data: [...] }
    if (response.data && typeof response.data === 'object' && 'data' in response.data && Array.isArray((response.data as any).data)) {
      return (response.data as any).data;
    }
    // Handle direct array response
    if (Array.isArray(response.data)) {
      return response.data;
    }
    return [];
  },

  getFilters: async (): Promise<FilterMeta> => {
    const [labelsResp, sourcesResp, ownersResp, categoriesResp, orgsResp] = await Promise.allSettled([
      api.get<PersonLabelOption[]>('/labels'),
      api.get<PersonSourceOption[]>('/sources'),
      api.get<PersonOwner[]>('/owners'),
      api.get<PersonCategory[]>('/categories').catch((err) => {
        console.warn('Failed to fetch categories from /api/persons/categories:', err);
        return Promise.reject(err);
      }),
      organizationsApi.list().catch((err) => {
        console.warn('Failed to fetch organizations:', err);
        return Promise.reject(err);
      }),
    ]);

    // Extract categories from response - show all categories from backend
    let categories: string[] = [];
    let categoryOptions: PersonCategory[] = [];
    if (categoriesResp.status === 'fulfilled') {
      // Handle both wrapped and direct array responses
      let categoriesData: PersonCategory[] = [];
      const respData = categoriesResp.value.data;
      
      if (Array.isArray(respData)) {
        categoriesData = respData;
      } else if (respData && typeof respData === 'object' && 'data' in respData && Array.isArray((respData as any).data)) {
        categoriesData = (respData as any).data;
      }
      
      if (Array.isArray(categoriesData)) {
        // PersonCategory has id and name
        categoryOptions = categoriesData;
        categories = categoriesData
          .map(cat => cat.name || '')
          .filter(name => name);
      }
    } else {
      console.warn('Categories fetch failed, using empty array');
    }

    // Extract organizations
    let organizations: string[] = [];
    let organizationOptions: Array<{ id: number; name: string; category?: string | null; ownerId?: number | null }> = [];
    if (orgsResp.status === 'fulfilled') {
      organizationOptions = orgsResp.value.map(org => ({ 
        id: org.id, 
        name: org.name || '',
        category: org.category || null,
        ownerId: org.owner?.id || null
      })).filter(org => org.name);
      organizations = organizationOptions.map(org => org.name);
    } else {
      console.warn('Organizations fetch failed, using empty array');
    }

    // Extract labels from response
    let labelOptions: PersonLabelOption[] = [];
    if (labelsResp.status === 'fulfilled') {
      const respData = labelsResp.value.data;
      if (Array.isArray(respData)) {
        labelOptions = respData;
      } else if (respData && typeof respData === 'object' && 'data' in respData && Array.isArray((respData as any).data)) {
        labelOptions = (respData as any).data;
      }
    } else {
      console.warn('Labels fetch failed, using empty array');
    }

    // Extract sources from response
    let sourceOptions: PersonSourceOption[] = [];
    if (sourcesResp.status === 'fulfilled') {
      const respData = sourcesResp.value.data;
      console.log('[getFilters] Sources response data:', respData);
      if (Array.isArray(respData)) {
        sourceOptions = respData;
      } else if (respData && typeof respData === 'object' && 'data' in respData && Array.isArray((respData as any).data)) {
        sourceOptions = (respData as any).data;
      } else {
        console.warn('[getFilters] Unexpected sources response structure:', respData);
      }
      console.log('[getFilters] Extracted sourceOptions:', sourceOptions);
    } else {
      console.warn('[getFilters] Sources fetch failed, using empty array. Error:', sourcesResp.reason);
    }

    // Extract owners from response
    let ownerOptions: PersonOwner[] = [];
    if (ownersResp.status === 'fulfilled') {
      const respData = ownersResp.value.data;
      if (Array.isArray(respData)) {
        ownerOptions = respData;
      } else if (respData && typeof respData === 'object' && 'data' in respData && Array.isArray((respData as any).data)) {
        ownerOptions = (respData as any).data;
      }
    } else {
      console.warn('Owners fetch failed, using empty array');
    }

    return {
      categories,
      categoryOptions,
      organizations,
      organizationOptions,
      managers: ownerOptions.map((owner) => owner.displayName || owner.email),
      venues: [],
      labelOptions,
      sourceOptions,
      ownerOptions,
    };
  },

  listCustomFilters: async (): Promise<SavedPersonFilter[]> => {
    // Import dynamically to avoid circular dependency
    const { customFiltersApi } = await import('./customFilters');
    const filters = await customFiltersApi.listCustomFilters('persons');
    return filters.map(filter => ({
      name: filter.name,
      conditions: filter.conditions,
    }));
  },

  saveCustomFilter: async (name: string, conditions: PersonFilterCondition[]): Promise<void> => {
    // Import dynamically to avoid circular dependency
    const { customFiltersApi } = await import('./customFilters');
    await customFiltersApi.saveCustomFilter('persons', name, conditions);
  },

  deleteCustomFilter: async (name: string): Promise<void> => {
    // Import dynamically to avoid circular dependency
    const { customFiltersApi } = await import('./customFilters');
    await customFiltersApi.deleteCustomFilter('persons', name);
  },

  applyCustomFilter: async (
    conditions: PersonFilterCondition[],
    pagination: Pick<PersonFilters, 'page' | 'size' | 'sort'> = {},
  ): Promise<PageResponse<Person>> => {
    const response = await api.post<PageResponse<RawPerson>>(
      '/apply-filter',
      { conditions },
      { params: buildParams(pagination) },
    );
    return normalizePage(response.data);
  },

  listOwners: async (): Promise<PersonOwner[]> => {
    const response = await api.get<PersonOwner[]>('/owners');
    return response.data;
  },

  listLabels: async (): Promise<PersonLabelOption[]> => {
    const response = await api.get<PersonLabelOption[]>('/labels');
    return response.data;
  },

  listSources: async (): Promise<PersonSourceOption[]> => {
    const response = await api.get<PersonSourceOption[]>('/sources');
    return response.data;
  },

  withDetails: async (filters: PersonFilters = {}): Promise<import('../types/person').PersonsWithDetailsResponse> => {
    const response = await api.get<import('../types/person').PersonsWithDetailsResponse>('/with-details', {
      params: buildParams(filters),
    });
    return response.data;
  },

  getWithDetails: async (id: number): Promise<import('../types/person').PersonWithDetailsResponse> => {
    const response = await api.get<import('../types/person').PersonWithDetailsResponse>(`/${id}/with-details`);
    return response.data;
  },
};
