import axios from 'axios';
import type { Label, LabelCreateRequest, LabelUpdateRequest } from '../types/label';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';

const api = axios.create({
  baseURL: withApiBase('/api/labels'),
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
      console.warn(`Unauthorized (${error?.response?.status}) when calling labels API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

export const labelsApi = {
  /**
   * Get all labels, optionally filtered by search term
   */
  list: async (search?: string): Promise<Label[]> => {
    const params = search ? { search } : {};
    const response = await api.get<Label[]>('', { params });
    return response.data;
  },

  /**
   * Get a single label by ID
   */
  get: async (id: number): Promise<Label> => {
    const response = await api.get<Label>(`/${id}`);
    return response.data;
  },

  /**
   * Create a new label
   */
  create: async (payload: LabelCreateRequest): Promise<Label> => {
    const response = await api.post<Label>('', payload);
    return response.data;
  },

  /**
   * Update an existing label
   */
  update: async (id: number, payload: LabelUpdateRequest): Promise<Label> => {
    const response = await api.put<Label>(`/${id}`, payload);
    return response.data;
  },

  /**
   * Delete a label
   */
  delete: async (id: number): Promise<void> => {
    await api.delete(`/${id}`);
  },
};

