import type { Pipeline } from '../types/pipeline';
import type { Team } from '../types/team';

/**
 * Pipelines linked to teams where the user is a member.
 * Aligns with backend presales scope (union of pipelines for all member teams).
 */
export function pipelineIdsForTeamMemberTeams(
  userId: number,
  teams: Team[],
  pipelines: Pipeline[],
): Set<number> {
  const teamIds = new Set<number>();
  for (const team of teams) {
    if ((team.members ?? []).some((m) => m.id === userId)) {
      teamIds.add(team.id);
    }
  }
  const ids: number[] = [];
  for (const p of pipelines) {
    if (p.teamId != null && teamIds.has(p.teamId)) {
      ids.push(p.id);
    }
  }
  return new Set(ids);
}

/**
 * Client-side deal filter for presales report views.
 * Non–pre-sales users are unrestricted here (backend enforces their scope).
 */
export function presalesPipelineScopeAllowsDeal(
  dealPipelineId: number | null | undefined,
  accessiblePipelineIds: Set<number>,
  isPresales: boolean,
): boolean {
  if (!isPresales) {
    return true;
  }
  if (accessiblePipelineIds.size === 0) {
    return false;
  }
  return dealPipelineId != null && accessiblePipelineIds.has(dealPipelineId);
}
