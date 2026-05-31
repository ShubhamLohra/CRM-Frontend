import type { User } from '../types/user';

export type AccelDealAutomationProfileOptions = {
  /** When false, automation is off until the viewer profile fetch completes (Deals page). */
  profileResolved?: boolean;
  /** JWT / login role when full user profile isn't loaded or failed to fetch */
  sessionRole?: string | null;
};

function truthyDbFlag(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

/** `users.is_tbs_user` / `User.isTbsUser` (camel or snake; tolerate string from API). */
export function isTbsUserByDbFlag(profile: User | null | undefined): boolean {
  if (!profile) return false;
  const p = profile as User & { is_tbs_user?: unknown };
  return truthyDbFlag(p.isTbsUser) || truthyDbFlag(p.is_tbs_user);
}

/**
 * Acceltancy-only automation must not run for TBS staff: DB flag and/or `TBS_*` role
 * (session role used when API profile is missing).
 */
export function isTbsStaffForAccelAutomation(
  profile: User | null | undefined,
  sessionRole?: string | null,
): boolean {
  if (isTbsUserByDbFlag(profile)) return true;
  const role = (profile?.role || sessionRole || '').toUpperCase();
  return role.startsWith('TBS_');
}

/**
 * Lead-in auto-advance and frontend-created Qualified tasks ("Make first call" / "Send Quotes")
 * are for Acceltancy users on non-TBS pipelines only.
 */
export function shouldApplyAccelDealStageAutomation(
  profile: User | null | undefined,
  options?: AccelDealAutomationProfileOptions,
): boolean {
  if (options?.profileResolved === false) return false;
  return !isTbsStaffForAccelAutomation(profile, options?.sessionRole ?? null);
}
