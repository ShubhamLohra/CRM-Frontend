export type PageName =
  | 'persons'
  | 'deals'
  | 'calendar'
  | 'teams'
  | 'activities'
  | 'organizations'
  | 'users'
  | 'targets'
  | 'pipelines'
  | 'dashboard_admin'
  | 'dashboard_sales'
  | 'dashboard_category_manager'
  | 'dashboard_pre_sales'
  | 'reports_deal_source'
  | 'reports_deal_sub_source'
  | 'reports_deal_status'
  | 'reports_deal_lost_reason'
  | 'reports_deal_duration'
  | 'page_access_management'
  | 'bride_details';

export interface PageAccess {
  [key: string]: boolean;
}

export interface PageAccessResponse {
  userId: number;
  pageAccess: PageAccess;
}

export interface UserPageAccessSummary {
  userId: number;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  pageAccess: PageAccess;
}

export interface UpdatePageAccessRequest {
  pageAccess: PageAccess;
}

export interface UpdateSinglePageAccessRequest {
  hasAccess: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T | null;
}

// Page name constants for easy reference
export const PAGE_NAMES: Record<string, PageName> = {
  PERSONS: 'persons',
  DEALS: 'deals',
  CALENDAR: 'calendar',
  TEAMS: 'teams',
  ACTIVITIES: 'activities',
  ORGANIZATIONS: 'organizations',
  USERS: 'users',
  TARGETS: 'targets',
  PIPELINES: 'pipelines',
  DASHBOARD_ADMIN: 'dashboard_admin',
  DASHBOARD_SALES: 'dashboard_sales',
  DASHBOARD_CATEGORY_MANAGER: 'dashboard_category_manager',
  DASHBOARD_PRE_SALES: 'dashboard_pre_sales',
  REPORTS_DEAL_SOURCE: 'reports_deal_source',
  REPORTS_DEAL_SUB_SOURCE: 'reports_deal_sub_source',
  REPORTS_DEAL_STATUS: 'reports_deal_status',
  REPORTS_DEAL_LOST_REASON: 'reports_deal_lost_reason',
  REPORTS_DEAL_DURATION: 'reports_deal_duration',
  PAGE_ACCESS_MANAGEMENT: 'page_access_management',
  BRIDE_DETAILS: 'bride_details',
};

