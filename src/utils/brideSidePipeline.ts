import type { Deal, DealStageUpdateRequest, DealUpdateRequest } from '../types/deal';
import type { Pipeline, Stage } from '../types/pipeline';
import type { Team, TeamUser } from '../types/team';
import type { User } from '../types/user';
import { dealsApi } from '../services/deals';

/** "The Bride Side" sales pipeline — custom phone → stage routing, no Qualified auto-activities. */
export const THE_BRIDE_SIDE_PIPELINE_ID = 67;

/** Revaah — same presales automation bundle and post–Lead-in routing as The Bride Side (phone → Number Received). */
export const REVAAH_PIPELINE_ID = 58;

/** Pipelines that share owner preservation on stage moves and Prospect / deal-value gates. */
export const BRIDE_STYLE_PRESALES_PIPELINE_IDS: ReadonlySet<number> = new Set([
  REVAAH_PIPELINE_ID,
  THE_BRIDE_SIDE_PIPELINE_ID,
]);

export function isBridesidePipelineId(pipelineId: number | string | null | undefined): boolean {
  return Number(pipelineId) === THE_BRIDE_SIDE_PIPELINE_ID;
}

export function isRevaahPipelineId(pipelineId: number | string | null | undefined): boolean {
  return Number(pipelineId) === REVAAH_PIPELINE_ID;
}

export function isBrideStylePresalesPipelineId(pipelineId: number | string | null | undefined): boolean {
  const n = Number(pipelineId);
  return Number.isFinite(n) && BRIDE_STYLE_PRESALES_PIPELINE_IDS.has(n);
}

/** For a bride-style pipeline (58 / 67), returns the *other* one. Returns null otherwise. */
export function getCrossBrideStyleSiblingPipelineId(
  pipelineId: number | string | null | undefined,
): number | null {
  const n = Number(pipelineId);
  if (!Number.isFinite(n)) return null;
  if (n === THE_BRIDE_SIDE_PIPELINE_ID) return REVAAH_PIPELINE_ID;
  if (n === REVAAH_PIPELINE_ID) return THE_BRIDE_SIDE_PIPELINE_ID;
  return null;
}

/**
 * Pipeline whose deal we show on kanban / detail cards for the same person.
 * - Revaah (58) ↔ The Bride Side (67) when viewing either presales lane.
 * - Every other pipeline: surface The Bride Side (67) when that person has a deal there.
 */
/** Shown on deal cards when the linked person has no deal in The Bride Side (67) yet. */
export const MISSING_ON_TBS_CAPTION = 'Does not exist on TBS yet';

/** Shown when lookup pipeline is Revaah (58) and no sibling exists there. */
export const MISSING_ON_REVAAH_CAPTION = 'Does not exist on Revaah yet';

/** @deprecated Prefer {@link shouldShowCrossPipelineMissingCaption} for UI gating. */
export function getCrossPipelineMissingCaption(
  sourcePipelineId: number | string | null | undefined,
): string | null {
  const lookupId = getCrossPipelineStatusLookupPipelineId(sourcePipelineId);
  if (lookupId === THE_BRIDE_SIDE_PIPELINE_ID) return MISSING_ON_TBS_CAPTION;
  if (lookupId === REVAAH_PIPELINE_ID) return MISSING_ON_REVAAH_CAPTION;
  return null;
}

/**
 * Matches legacy `isMissingOnTbsForDeal` gating: only non-TBS pipelines looking up TBS (67),
 * with a linked person. Do not show "missing" on the TBS or Revaah boards themselves.
 */
export function shouldShowCrossPipelineMissingCaption(
  sourcePipelineId: number | string | null | undefined,
  personId: number | string | null | undefined,
): boolean {
  const pid = personId == null ? null : Number(personId);
  if (pid == null || !Number.isFinite(pid)) return false;
  const lookupId = getCrossPipelineStatusLookupPipelineId(sourcePipelineId);
  if (lookupId !== THE_BRIDE_SIDE_PIPELINE_ID) return false;
  const source = Number(sourcePipelineId);
  if (!Number.isFinite(source) || source === THE_BRIDE_SIDE_PIPELINE_ID) return false;
  return true;
}

export function getCrossPipelineStatusLookupPipelineId(
  sourcePipelineId: number | string | null | undefined,
): number | null {
  if (sourcePipelineId == null || sourcePipelineId === '') return null;
  const n = Number(sourcePipelineId);
  if (!Number.isFinite(n) || n <= 0) return null;
  const brideStyleSibling = getCrossBrideStyleSiblingPipelineId(n);
  if (brideStyleSibling != null) return brideStyleSibling;
  return THE_BRIDE_SIDE_PIPELINE_ID;
}

/**
 * Picks one sibling deal to display on the cross-pipeline (58 ↔ 67) lookup.
 * Preference: open deals first, then most recently updated. Returns null when no candidates.
 */
export function pickPrimaryCrossPipelineSibling(siblings: Deal[] | null | undefined): Deal | null {
  if (!siblings || siblings.length === 0) return null;
  const open = siblings.filter((d) => d.status === 'IN_PROGRESS');
  const pool = open.length > 0 ? open : siblings;
  return [...pool].sort((a, b) => {
    const aTime = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime();
    const bTime = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime();
    return bTime - aTime;
  })[0];
}

/** Same name normalization as findBrideSideNumberReceivedStage ("Number Received", etc.). */
export function isNumberReceivedStageName(stageName: string | null | undefined): boolean {
  const normalized = String(stageName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return normalized === 'numberreceived';
}

/** Post–Lead-in stage when a phone exists on Revaah (58) or The Bride Side (67); matches API names like "Number Received". */
export function findBrideSideNumberReceivedStage(
  stages: Stage[] | undefined | null,
): Stage | undefined {
  if (!stages?.length) return undefined;
  return stages.find((s) => isNumberReceivedStageName(s.name));
}

/** Post–phone on Revaah / TBS-style lanes — stage name e.g. "Number Captured". */
export function findNumberCapturedStage(stages: Stage[] | undefined | null): Stage | undefined {
  if (!stages?.length) return undefined;
  return stages.find((s) => {
    const normalized = String(s.name || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '');
    return normalized === 'numbercaptured';
  });
}

export function isProspectStageName(stageName: string | null | undefined): boolean {
  const normalized = String(stageName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return normalized === 'prospect';
}

function normalizeUserRoleKey(role: string | null | undefined): string {
  return String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

/** Admin users assignable as deal owner when pre-sales moves into Prospect on pipelines 58 / 67. */
export function isAdminUserRole(role: string | null | undefined): boolean {
  return normalizeUserRoleKey(role) === 'ADMIN';
}

/** Sales or admin — owner choices for the Bride Side / Revaah Prospect assignment modal. */
export function isBrideProspectOwnerAssignableRole(role: string | null | undefined): boolean {
  const key = normalizeUserRoleKey(role);
  return key === 'SALES' || key === 'ADMIN';
}

/** Minimal `User` from a team roster row (used when `/api/users` omits ADMIN for presales). */
export function teamLinkedUserToUser(linked: TeamUser): User {
  return {
    id: linked.id,
    email: linked.email ?? '',
    firstName: linked.firstName ?? '',
    lastName: linked.lastName ?? '',
    role: linked.role ?? '',
    active: true,
    passwordSet: true,
    managerId: null,
    managerName: null,
    createdAt: '',
    lastLoginAt: null,
  };
}

export function resolvePipelineTeamId(
  pipeline: Pick<Pipeline, 'teamId' | 'team'> | null | undefined,
): number | null {
  if (!pipeline) return null;
  const raw = pipeline.teamId ?? pipeline.team?.id ?? null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * ADMIN users on the pipeline's linked team (manager + members).
 * Presales often cannot list admins via `/api/users`, but team rosters include them.
 */
export function collectAdminUsersForPipelineTeam(
  teams: Team[],
  teamId: number | null | undefined,
): User[] {
  const n = Number(teamId);
  if (!Number.isFinite(n) || n <= 0) return [];

  const team = teams.find((row) => row.id === n);
  if (!team) return [];

  const byId = new Map<number, User>();
  const consider = (linked: TeamUser | null | undefined) => {
    if (!linked?.id || !isAdminUserRole(linked.role)) return;
    if (!byId.has(linked.id)) {
      byId.set(linked.id, teamLinkedUserToUser(linked));
    }
  };
  consider(team.manager);
  (team.members || []).forEach(consider);
  return Array.from(byId.values());
}

export function buildBrideProspectOwnerAssignOptions(input: {
  salesUsers: User[];
  adminUsers: User[];
  allUsersById?: Record<number, User>;
}): User[] {
  const byId = new Map<number, User>();
  const add = (user: User | undefined) => {
    if (!user || user.active === false || !isBrideProspectOwnerAssignableRole(user.role)) return;
    const fuller = input.allUsersById?.[user.id] ?? user;
    byId.set(user.id, fuller);
  };
  input.salesUsers.forEach(add);
  input.adminUsers.forEach(add);
  if (input.allUsersById) {
    Object.values(input.allUsersById).forEach((user) => {
      if (normalizeUserRoleKey(user.role) === 'SALES') add(user);
    });
  }
  return Array.from(byId.values()).sort((a, b) => {
    const labelA = [a.firstName, a.lastName].filter(Boolean).join(' ') || a.email || '';
    const labelB = [b.firstName, b.lastName].filter(Boolean).join(' ') || b.email || '';
    return labelA.localeCompare(labelB);
  });
}

/** Deal `value` is present and greater than 0 (handles string/decimal from API). */
export function bridesideDealRowHasPositiveValue(deal: Pick<Deal, 'value'>): boolean {
  const raw = deal.value;
  if (raw == null) return false;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0;
}

function coercePositiveOwnerId(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Resolved owner row for Bride Side moves (handles sparse PATCH bodies and snake_case remnants). */
export function bridesideDealRowOwnerId(deal: Deal): number | null {
  const raw = deal as unknown as Record<string, unknown>;
  return (
    coercePositiveOwnerId(deal.ownerId) ??
    coercePositiveOwnerId(deal.owner?.id) ??
    coercePositiveOwnerId(raw.managerId) ??
    coercePositiveOwnerId(raw.manager_id) ??
    coercePositiveOwnerId(raw.salesOwnerId) ??
    coercePositiveOwnerId(raw.sales_owner_id)
  );
}

export function mergeDealRowForBridesideOwner(patch: Deal, base: Deal): Deal {
  return {
    ...base,
    ...patch,
    pipelineId:
      patch.pipelineId != null && patch.pipelineId !== undefined
        ? patch.pipelineId
        : base.pipelineId,
  };
}

export function resolveBridesideStageMoveRequest(
  deal: Deal,
  request: DealStageUpdateRequest,
  options?: { mergeFrom?: Deal },
): { payload: DealStageUpdateRequest; preservedOwnerId: number | null } {
  const row = options?.mergeFrom ? mergeDealRowForBridesideOwner(deal, options.mergeFrom) : deal;
  if (!isBrideStylePresalesPipelineId(row.pipelineId)) {
    return { payload: request, preservedOwnerId: null };
  }

  const rawFromRequest =
    request.ownerId ?? request.newOwnerId ?? request.managerId ?? request.salesOwnerId;
  const fromReq =
    rawFromRequest != null &&
    Number(rawFromRequest) > 0 &&
    Number.isFinite(Number(rawFromRequest))
      ? Number(rawFromRequest)
      : null;
  const resolved = fromReq ?? bridesideDealRowOwnerId(row);
  if (resolved == null) {
    return { payload: request, preservedOwnerId: null };
  }

  return {
    payload: {
      ...request,
      ownerId: resolved,
      managerId: resolved,
      salesOwnerId: resolved,
      newOwnerId: resolved,
    },
    preservedOwnerId: resolved,
  };
}

/** If stage endpoint still reassigns owner, PATCH it back for pipelines 58 / 67. */
export async function rectifyBridesideDealOwnerIfNeeded(
  movedDeal: Deal,
  preservedOwnerId: number | null,
): Promise<Deal> {
  // Only non-null when resolveBridesideStageMoveRequest scoped to pipelines 58 / 67.
  if (preservedOwnerId == null) {
    return movedDeal;
  }
  const resolved = coercePositiveOwnerId(bridesideDealRowOwnerId(movedDeal));
  if (resolved != null && resolved === preservedOwnerId) {
    return movedDeal;
  }
  const payload: DealUpdateRequest = {
    ownerId: preservedOwnerId,
    managerId: preservedOwnerId,
    salesOwnerId: preservedOwnerId,
  };
  return dealsApi.update(movedDeal.id, payload);
}

/**
 * Some stage-move handlers omit owner fields; the API may then re-assign the deal owner
 * (e.g. round-robin). For Revaah / The Bride Side, keep the intentional owner across stage updates.
 *
 * Optionally pass `{ mergeFrom: fullDealRow }` when `deal` is a sparse PATCH response.
 */
export function withBridesideOwnerPreserve(
  deal: Deal,
  request: DealStageUpdateRequest,
  options?: { mergeFrom?: Deal },
): DealStageUpdateRequest {
  return resolveBridesideStageMoveRequest(deal, request, options).payload;
}
