import axios from 'axios';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';

export interface FilterCondition {
  field: string;
  operator: string;
  value: string;
}

export interface SavedFilter {
  name: string;
  conditions: FilterCondition[];
}

const api = axios.create({
  baseURL: withApiBase('/api/custom-filters'),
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
      console.warn(`Unauthorized (${error?.response?.status}) when calling custom filters API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

export const customFiltersApi = {
  /**
   * Get all custom filters for a specific entity type
   * @param entityType - 'persons' or 'deals'
   */
  listCustomFilters: async (entityType: 'persons' | 'deals'): Promise<SavedFilter[]> => {
    const response = await api.get<Record<string, FilterCondition[]>>(`/${entityType}`);
    const map = response.data || {};
    return Object.entries(map).map(([name, conditions]) => ({ 
      name, 
      conditions: conditions ?? [] 
    }));
  },

  /**
   * Save a custom filter for a specific entity type
   * @param entityType - 'persons' or 'deals'
   * @param name - Filter name
   * @param conditions - Array of filter conditions
   */
  saveCustomFilter: async (
    entityType: 'persons' | 'deals',
    name: string,
    conditions: FilterCondition[]
  ): Promise<void> => {
    await api.post(`/${entityType}`, { name, conditions });
  },

  /**
   * Delete a custom filter for a specific entity type
   * @param entityType - 'persons' or 'deals'
   * @param name - Filter name (will be URL-encoded)
   */
  deleteCustomFilter: async (entityType: 'persons' | 'deals', name: string): Promise<void> => {
    // Trim the name to remove any leading/trailing whitespace
    const trimmedName = name.trim();
    
    // Ensure the name is properly encoded for URL
    // Note: encodeURIComponent handles spaces, special characters, etc.
    const encodedName = encodeURIComponent(trimmedName);
    const url = `/${entityType}/${encodedName}`;
    
    // Log for debugging
    if (import.meta.env.DEV) {
      console.log(`[CustomFilters] Deleting filter:`, {
        originalName: name,
        trimmedName: trimmedName,
        encodedName: encodedName,
        url: url,
        fullUrl: api.defaults.baseURL + url,
      });
    }
    
    try {
      // Use the URL directly - axios will handle the baseURL
      const response = await api.delete(url);
      if (import.meta.env.DEV) {
        console.log(`[CustomFilters] Delete successful for filter "${trimmedName}"`);
      }
      return response.data;
    } catch (error: any) {
      // Log detailed error information
      const errorDetails = {
        originalName: name,
        trimmedName: trimmedName,
        encodedName: encodedName,
        url: url,
        fullUrl: api.defaults.baseURL + url,
        status: error?.response?.status,
        statusText: error?.response?.statusText,
        data: error?.response?.data,
        message: error?.message,
      };
      
      console.error(`[CustomFilters] Delete failed for filter "${trimmedName}":`, errorDetails);
      
      // Re-throw with additional context
      const enhancedError = new Error(
        error?.response?.data?.message || 
        error?.message || 
        `Failed to delete filter "${trimmedName}"`
      );
      (enhancedError as any).details = errorDetails;
      throw enhancedError;
    }
  },
};
