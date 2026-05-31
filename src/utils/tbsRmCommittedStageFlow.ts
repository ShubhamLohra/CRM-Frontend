import type { User } from '../types/user';
import type { Pipeline } from '../types/pipeline';
import { resolveCanonicalTbsUserRole, isTbsRelationshipManagerRoleLoose } from './tbsRoles';

const SPECIAL_FIELDS_ORGANIZATION_ID = 117;

export function isPipelineDefaultBoardForTbsRelationshipManager(
  pipelineId: number | null | undefined,
  usersById: Record<number, User> | undefined,
): boolean {
  if (pipelineId == null || !usersById) return false;
  return Object.values(usersById).some((u) => {
    if (resolveCanonicalTbsUserRole(u.role) !== 'TBS_REL_MANAGER') return false;
    return Number(u.tbsDefaultPipelineId) === Number(pipelineId);
  });
}

/**
 * Kanban boards for TBS Relationship Managers: "RM TBS User", "{Name} RM user", etc.
 * Uses word tokens so "CRM" does not false-positive on substring "rm".
 */
export function isTbsRelationshipManagerPipelineName(
  pipeline: Pick<Pipeline, 'name' | 'organization'> | null | undefined,
): boolean {
  if (!pipeline?.name?.trim()) return false;
  const tokens = pipeline.name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (!tokens.includes('rm')) return false;
  if (tokens.some((t) => t.includes('tbs'))) return true;
  if (tokens.includes('user')) {
    return pipeline.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;
  }
  return false;
}

/**
 * Committed requirements vs deal-value modal: TBS Relationship Manager role (loose match),
 * RM board naming, or a pipeline that is some user's `tbsDefaultPipelineId` for `TBS_REL_MANAGER`.
 */
export function shouldUseTbsRmCommittedStageFlow(
  profile: User | null,
  storedUser: { role?: string } | null,
  boardPipeline: Pick<Pipeline, 'name' | 'id' | 'organization'> | null | undefined,
  opts?: {
    dealPipeline?: Pick<Pipeline, 'name' | 'id' | 'organization'> | null;
    usersById?: Record<number, User>;
  },
): boolean {
  const role = profile?.role ?? storedUser?.role ?? null;
  if (isTbsRelationshipManagerRoleLoose(role)) return true;
  if (isTbsRelationshipManagerPipelineName(boardPipeline)) return true;
  const dealPipeline = opts?.dealPipeline;
  if (dealPipeline && isTbsRelationshipManagerPipelineName(dealPipeline)) return true;
  const pid =
    dealPipeline?.id ??
    (boardPipeline && typeof (boardPipeline as Pipeline).id === 'number'
      ? (boardPipeline as Pipeline).id
      : undefined);
  if (isPipelineDefaultBoardForTbsRelationshipManager(pid, opts?.usersById)) return true;
  return false;
}

export function isTargetCommittedStageName(stageNameLower: string): boolean {
  if (stageNameLower === 'committed' || stageNameLower === 'commited' || stageNameLower === 'comitted') {
    return true;
  }
  const letters = stageNameLower.replace(/[^a-z]/g, '');
  return letters === 'committed' || letters === 'commited';
}
