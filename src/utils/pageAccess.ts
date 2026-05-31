import type { PageName } from '../types/pageAccess';

/**
 * Maps route paths to page names for access control
 */
const routeToPageNameMap: Record<string, PageName> = {
  '/persons': 'persons',
  '/activities': 'activities',
  '/pipelines': 'pipelines',
  '/teams': 'teams',
  '/calendar': 'calendar',
  '/organizations': 'organizations',
  '/deals': 'deals',
  '/users': 'users',
  '/targets': 'targets',
  '/dashboard/admin': 'dashboard_admin',
  '/dashboard/sales': 'dashboard_sales',
  '/dashboard/category-manager': 'dashboard_category_manager',
  '/dashboard/pre-sales': 'dashboard_pre_sales',
  '/reports/deal-source': 'reports_deal_source',
  '/reports/deal-sub-source': 'reports_deal_sub_source',
  '/reports/deal-status': 'reports_deal_status',
  '/reports/deal-lost-reason': 'reports_deal_lost_reason',
  '/reports/deal-duration': 'reports_deal_duration',
  '/page-access': 'page_access_management',
  '/bride-details': 'bride_details',
};

/**
 * Get page name from a route path
 * Handles dynamic routes like /persons/:id, /deals/:id, etc.
 */
export function getPageNameFromRoute(route: string): PageName | null {
  // Remove query params and hash
  const path = route.split('?')[0].split('#')[0];
  
  // Check exact matches first
  if (routeToPageNameMap[path]) {
    return routeToPageNameMap[path];
  }
  
  // Handle dynamic routes
  if (path.startsWith('/persons/')) {
    return 'persons';
  }
  if (path.startsWith('/deals/') && path !== '/deals') {
    return 'deals';
  }
  if (path.startsWith('/targets/users/')) {
    return 'targets';
  }
  if (path.startsWith('/targets/pre-sales/')) {
    return 'targets';
  }
  
  return null;
}

/**
 * Check if a route is accessible based on page access
 */
export function isRouteAccessible(route: string, pageAccess: Record<string, boolean>): boolean {
  const pageName = getPageNameFromRoute(route);
  if (!pageName) {
    // If route doesn't map to a page, allow access (for routes like /login, etc.)
    return true;
  }
  return pageAccess[pageName] === true;
}

/**
 * Get all available page names
 */
export function getAllPageNames(): PageName[] {
  const pageNames = new Set<PageName>(Object.values(routeToPageNameMap));
  // Add page_access_management if not already in the map
  pageNames.add('page_access_management');
  return Array.from(pageNames).sort();
}

