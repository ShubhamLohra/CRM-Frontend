/** Defaults align with backend `application.yml` / env TBS_USER_ONBOARD_ORG_* */

import type { TbsServiceType } from '../types/user';

function parseEnvInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const TBS_ONBOARD_ORG_IDS = {
  test: parseEnvInt(import.meta.env.VITE_TBS_USER_ONBOARD_ORG_TEST_ID, 117),
  revaah: parseEnvInt(import.meta.env.VITE_TBS_USER_ONBOARD_ORG_REVAAH_ID, 124),
  planning: parseEnvInt(import.meta.env.VITE_TBS_USER_ONBOARD_ORG_PLANNING_ID, 118),
  venue: parseEnvInt(import.meta.env.VITE_TBS_USER_ONBOARD_ORG_VENUE_ID, 119),
} as const;

/** Organizations selectable for `TBS_SVC_MANAGER` */
export const TBS_SVC_MANAGER_ORG_OPTIONS: Array<{ id: number; label: string }> = [
  { id: TBS_ONBOARD_ORG_IDS.revaah, label: 'Revaah decor test' },
  { id: TBS_ONBOARD_ORG_IDS.planning, label: 'TBS Planning' },
  { id: TBS_ONBOARD_ORG_IDS.venue, label: 'TBS Venue' },
];

/** Home org for each TBS Service Manager lane (must match backend allow-list). */
export function getTbsSvcManagerServiceTypeForOrgId(orgId: number): TbsServiceType | null {
  if (orgId === TBS_ONBOARD_ORG_IDS.revaah) return 'DECOR';
  if (orgId === TBS_ONBOARD_ORG_IDS.planning) return 'PLANNING';
  if (orgId === TBS_ONBOARD_ORG_IDS.venue) return 'VENUE';
  return null;
}

export function getTbsSvcManagerOrgIdForServiceType(serviceType: TbsServiceType): number | null {
  switch (serviceType) {
    case 'DECOR':
      return TBS_ONBOARD_ORG_IDS.revaah;
    case 'PLANNING':
      return TBS_ONBOARD_ORG_IDS.planning;
    case 'VENUE':
      return TBS_ONBOARD_ORG_IDS.venue;
    default:
      return null;
  }
}
