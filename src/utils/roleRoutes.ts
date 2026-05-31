export const resolveRoleDashboardRoute = (role?: string | null): string | null => {
  if (!role) return null;
  switch (role.toUpperCase()) {
    case 'ADMIN':
      return '/dashboard/admin';
    case 'SALES':
      return '/dashboard/sales';
    case 'CATEGORY_MANAGER':
      return '/dashboard/category-manager';
    case 'PRESALES':
    case 'PRE_SALES':
    case 'PRE-SALES':
      return '/dashboard/pre-sales';
    default:
      return null;
  }
};

export const isPresalesRole = (role?: string | null): boolean => {
  if (!role) return false;
  const roleUpper = role.toUpperCase();
  return roleUpper === 'PRESALES' || roleUpper === 'PRE_SALES' || roleUpper === 'PRE-SALES';
};


