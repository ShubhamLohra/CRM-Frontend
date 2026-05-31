import axios from 'axios';
import { withApiBase } from '../config/api';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import type {
  DealEventTypeByDateMapping,
  VendorCalendarEvent,
  VendorCalendarEventFilters,
} from '../types/calendar';

const api = axios.create({
  baseURL: withApiBase('/api/calendar'),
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
      console.warn(`Unauthorized (${error?.response?.status}) when calling calendar API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

const unwrap = <T,>(payload: any): T => {
  if (payload && typeof payload === 'object') {
    if ('data' in payload && payload.data !== undefined) {
      return payload.data as T;
    }
    if ('success' in payload && 'data' in payload) {
      return payload.data as T;
    }
  }
  return payload as T;
};

export const calendarApi = {
  listVendorEvents: async (filters: VendorCalendarEventFilters = {}): Promise<VendorCalendarEvent[]> => {
    const response = await api.get('/vendor-events', {
      params: {
        organizationId: filters.organizationId,
        from: filters.from,
        to: filters.to,
      },
    });
    return unwrap<VendorCalendarEvent[]>(response.data);
  },

  getDealEventTypesByDate: async (dealId: number): Promise<DealEventTypeByDateMapping[]> => {
    const response = await api.get(`/deals/${dealId}/event-types-by-date`);
    return unwrap<DealEventTypeByDateMapping[]>(response.data);
  },

  upsertDealEventTypesByDate: async (
    dealId: number,
    mappings: DealEventTypeByDateMapping[],
  ): Promise<DealEventTypeByDateMapping[]> => {
    const normalize = (value: DealEventTypeByDateMapping): DealEventTypeByDateMapping => ({
      eventDate: (value.eventDate || '').trim(),
      eventType: (value.eventType || '').trim(),
      team: (value.team || '').trim(),
    });
    const keyOf = (value: DealEventTypeByDateMapping): string =>
      `${value.eventDate}|${value.eventType.toLowerCase()}`;

    // Remove empty rows and duplicates within the current request.
    const sanitizedIncoming = mappings
      .map(normalize)
      .filter((m) => m.eventDate && m.eventType && m.team);

    const dateSet = new Set<string>();
    for (const mapping of sanitizedIncoming) {
      if (dateSet.has(mapping.eventDate)) {
        throw new Error('Duplicate event date in same request is not allowed');
      }
      dateSet.add(mapping.eventDate);
    }
    const incomingMap = new Map<string, DealEventTypeByDateMapping>();
    for (const mapping of sanitizedIncoming) {
      incomingMap.set(keyOf(mapping), mapping);
    }
    const uniqueIncoming = Array.from(incomingMap.values());

    if (uniqueIncoming.length === 0) {
      return [];
    }

    // Backend expects an object DTO (not a raw array).
    // Send common key variants so the endpoint remains compatible with minor DTO naming differences.
    const payload = {
      items: uniqueIncoming,
      eventTypesByDate: uniqueIncoming,
      mappings: uniqueIncoming,
      data: uniqueIncoming,
    };
    const response = await api.post(`/deals/${dealId}/event-types-by-date`, payload);
    return unwrap<DealEventTypeByDateMapping[]>(response.data);
  },

  deleteVendorEventsByDealId: async (dealId: number): Promise<void> => {
    await api.delete(`/vendor-events/deals/${dealId}`);
  },
};



