import axios from 'axios';
import type {
  PageAccess,
  PageAccessResponse,
  UserPageAccessSummary,
  UpdatePageAccessRequest,
  UpdateSinglePageAccessRequest,
  ApiResponse,
} from '../types/pageAccess';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';

const API_BASE_URL = withApiBase('/api');

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach Authorization header for protected endpoints
api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    (config.headers = config.headers || {}).Authorization = `Bearer ${token}`;
  }
  return config;
});

// Basic 401/403 handler
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      console.warn(`Unauthorized (${error?.response?.status}) when calling page access API. Logging out.`);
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

export const pageAccessApi = {
  /**
   * Get current user's page access
   * Called after login to determine which pages user can access
   */
  getCurrentUserPageAccess: async (): Promise<PageAccessResponse> => {
    const response = await api.get<ApiResponse<PageAccessResponse>>('/auth/page-access');
    const unwrapped = unwrap<PageAccessResponse>(response.data);
    
    // Debug logging
    if (import.meta.env.DEV) {
      console.log('Page access API response:', {
        rawResponse: response.data,
        unwrapped,
        pageAccess: unwrapped?.pageAccess,
      });
    }
    
    return unwrapped;
  },

  /**
   * Get page access for a specific user (Admin only)
   */
  getUserPageAccess: async (userId: number): Promise<PageAccessResponse> => {
    const response = await api.get<ApiResponse<PageAccessResponse>>(`/users/${userId}/page-access`);
    return unwrap<PageAccessResponse>(response.data);
  },

  /**
   * Update page access for a specific user (Admin only, bulk update)
   */
  updateUserPageAccess: async (
    userId: number,
    pageAccess: PageAccess
  ): Promise<PageAccessResponse> => {
    const payload: UpdatePageAccessRequest = { pageAccess };
    const response = await api.put<ApiResponse<PageAccessResponse>>(
      `/users/${userId}/page-access`,
      payload
    );
    return unwrap<PageAccessResponse>(response.data);
  },

  /**
   * Update single page access for a specific user (Admin only)
   */
  updateSinglePageAccess: async (
    userId: number,
    pageName: string,
    hasAccess: boolean
  ): Promise<{ userId: number; pageName: string; hasAccess: boolean }> => {
    const payload: UpdateSinglePageAccessRequest = { hasAccess };
    const response = await api.patch<ApiResponse<{ userId: number; pageName: string; hasAccess: boolean }>>(
      `/users/${userId}/page-access/${pageName}`,
      payload
    );
    return unwrap<{ userId: number; pageName: string; hasAccess: boolean }>(response.data);
  },

  /**
   * Get page access summary for all users (Admin only)
   */
  getAllUsersPageAccessSummary: async (): Promise<UserPageAccessSummary[]> => {
    const response = await api.get<ApiResponse<UserPageAccessSummary[]>>('/users/page-access-summary');
    return unwrap<UserPageAccessSummary[]>(response.data);
  },
};

