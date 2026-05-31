export const CANONICAL_TBS_USER_ROLES = ['TBS_PRESALES', 'TBS_REL_MANAGER', 'TBS_SVC_MANAGER'] as const;

export type CanonicalTbsUserRole = (typeof CANONICAL_TBS_USER_ROLES)[number];

/** Backend may still return pre-migration role names until DB rows are renamed. */
export const LEGACY_TBS_ROLE_TO_CANONICAL: Record<string, CanonicalTbsUserRole> = {
  TBS_PRE_SALES: 'TBS_PRESALES',
  TBS_RELATIONSHIP_MANAGER: 'TBS_REL_MANAGER',
  TBS_SERVICE_MANAGER: 'TBS_SVC_MANAGER',
};

export function resolveCanonicalTbsUserRole(role: string | null | undefined): CanonicalTbsUserRole | null {
  const raw = (role || '').trim();
  if ((CANONICAL_TBS_USER_ROLES as readonly string[]).includes(raw)) {
    return raw as CanonicalTbsUserRole;
  }
  const legacy = LEGACY_TBS_ROLE_TO_CANONICAL[raw];
  if (legacy) return legacy;
  const underscored = raw.toUpperCase().replace(/\s+/g, '_');
  if ((CANONICAL_TBS_USER_ROLES as readonly string[]).includes(underscored)) {
    return underscored as CanonicalTbsUserRole;
  }
  return LEGACY_TBS_ROLE_TO_CANONICAL[underscored] ?? null;
}

/**
 * True when the user's role string refers to TBS Relationship Manager, including DB/API
 * variants that don't match legacy maps (extra spaces, mixed case, role display names).
 */
export function isTbsRelationshipManagerRoleLoose(role: string | null | undefined): boolean {
  if (resolveCanonicalTbsUserRole(role) === 'TBS_REL_MANAGER') return true;
  const letters = (role || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (!letters) return false;
  if (letters.includes('TBS') && letters.includes('RELATIONSHIP') && letters.includes('MANAGER')) return true;
  // e.g. "TBS Rel Manager" → TBSRELMANAGER
  if (letters.includes('TBSREL') && letters.includes('MANAGER') && !letters.includes('PRESALES')) return true;
  return false;
}
