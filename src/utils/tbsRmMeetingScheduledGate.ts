import type { Deal } from '../types/deal';
import type { User } from '../types/user';
import { resolveCanonicalTbsUserRole } from './tbsRoles';

/** Normalize stage labels for comparisons (handles spaces and hyphens). */
export function collapseStageKey(name: string | null | undefined): string {
  return (name || '').toLowerCase().trim().replace(/-/g, '').replace(/\s+/g, '');
}

export function isEnquiryAssignedStage(name: string | null | undefined): boolean {
  return collapseStageKey(name) === 'enquiryassigned';
}

export function isRmEarlyFollowupStage(name: string | null | undefined): boolean {
  return collapseStageKey(name) === 'followup';
}

export function isMeetingScheduledStage(name: string | null | undefined): boolean {
  const k = collapseStageKey(name);
  // Pipelines differ: "Meeting Scheduled" vs "Meeting Schedule" (see CategoryManagerDashboard mapping).
  return k === 'meetingscheduled' || k === 'meetingschedule';
}

/** True when `pipelineId` is some user's configured default Relationship Manager pipeline. */
export function isPipelineDefaultForTbsRelManager(
  pipelineId: number | null | undefined,
  usersById: Record<number, User>,
): boolean {
  if (pipelineId == null) return false;
  return Object.values(usersById).some((user) => {
    if (resolveCanonicalTbsUserRole(user.role) !== 'TBS_REL_MANAGER') return false;
    return Number(user.tbsDefaultPipelineId) === Number(pipelineId);
  });
}

/** Already captured interest via explicit flags or legacy budget/value fields. */
export function dealAlreadyHasRmServiceInterest(deal: Deal): boolean {
  if (deal.interestedInPlanning === true || deal.interestedInDecor === true || deal.interestedInVenue === true) {
    return true;
  }
  if (deal.planningBudget != null || deal.planningValue != null) return true;
  if (deal.decorBudget != null || deal.decorValue != null) return true;
  if (deal.venueBudget != null || deal.venueValue != null) return true;
  return false;
}

export function shouldPromptRmMeetingScheduledServiceSelection(args: {
  pipelineId: number | null | undefined;
  deal: Deal;
  currentStage: { id: number; name?: string | null; order: number };
  targetStage: { id: number; name?: string | null; order: number };
  /** All stages on this pipeline (same ordering as server `order` field). */
  pipelineStages: readonly { name?: string | null; order: number }[];
  allUsersById: Record<number, User>;
}): boolean {
  const { pipelineId, deal, currentStage, targetStage, pipelineStages, allUsersById } = args;
  if (pipelineId == null || deal.pipelineId == null || Number(deal.pipelineId) !== Number(pipelineId)) {
    return false;
  }
  if (!isPipelineDefaultForTbsRelManager(pipelineId, allUsersById)) return false;
  if (currentStage.id === targetStage.id) return false;
  if (dealAlreadyHasRmServiceInterest(deal)) return false;

  const meetingScheduled = pipelineStages.find((s) => isMeetingScheduledStage(s.name));
  const movingToMeetingScheduledFromEarly =
    isMeetingScheduledStage(targetStage.name) &&
    (isEnquiryAssignedStage(currentStage.name) || isRmEarlyFollowupStage(currentStage.name));

  const movingToStageAfterMeetingScheduled =
    meetingScheduled != null && targetStage.order > meetingScheduled.order;

  return movingToMeetingScheduledFromEarly || movingToStageAfterMeetingScheduled;
}
