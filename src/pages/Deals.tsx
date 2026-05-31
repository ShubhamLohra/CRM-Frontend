import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, startTransition, type ChangeEvent, type FormEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import './Deals.css';
import { dealsApi, type DealSortField, type SortDirection } from '../services/deals';
import { customFiltersApi } from '../services/customFilters';
import type { Deal, DealStatus, DealSource, DealSubSource, DealCreateRequest, DealUpdateRequest } from '../types/deal';
import type { OrganizationCategory } from '../types/organization';
import { organizationsApi } from '../services/organizations';
import type { Organization } from '../types/organization';
import { pipelinesApi } from '../services/pipelines';
import type { Pipeline, Stage } from '../types/pipeline';
import { personsApi } from '../services/api';
import type { Person, PersonOwner } from '../types/person';
import ActivityModal, { type ActivityFormValues } from '../components/ActivityModal';
import AddPersonModal from '../components/AddPersonModal';
import { activitiesApi, type Activity } from '../services/activities';
import DivertDealModal from '../components/DivertDealModal';
import MarkAsLostModal from '../components/MarkAsLostModal';
import DivertConfirmationModal from '../components/DivertConfirmationModal';
import DealValueModal from '../components/DealValueModal';
import VenueModal from '../components/VenueModal';
import CommittedStageRequirementsModal from '../components/CommittedStageRequirementsModal';
import RmMeetingScheduledServicesModal from '../components/RmMeetingScheduledServicesModal';
import TransferServiceModal from '../components/TransferServiceModal';
import PipelineModal from '../components/PipelineModal';
import ReorderPipelinesModal from '../components/ReorderPipelinesModal';
import Loader from '../components/Loader';
import CityAutocomplete from '../components/CityAutocomplete';
import type { PipelineRequest, PipelineUpdateRequest } from '../types/pipeline';
import { usersApi } from '../services/users';
import type { User } from '../types/user';
import { teamsApi } from '../services/teams';
import type { Team } from '../types/team';
import { labelsApi } from '../services/labels';
import { calendarApi } from '../services/calendar';
import type { Label } from '../types/label';
import { getStoredUser } from '../utils/authToken';
import { exportDealsToExcel } from '../utils/exportDealsToExcel';
import { getFirstEventDate } from '../utils/dealDates';
import FilterModal, { type FilterCondition } from '../components/FilterModal';
import { withApiBase } from '../config/api';
import { resolveCanonicalTbsUserRole } from '../utils/tbsRoles';
import { shouldUseTbsRmCommittedStageFlow, isTargetCommittedStageName } from '../utils/tbsRmCommittedStageFlow';
import { shouldPromptRmMeetingScheduledServiceSelection } from '../utils/tbsRmMeetingScheduledGate';
import { formatDealApiErrorMessage } from '../utils/dealApiError';
import {
  REVAAH_PIPELINE_ID,
  THE_BRIDE_SIDE_PIPELINE_ID,
  findBrideSideNumberReceivedStage,
  getCrossPipelineStatusLookupPipelineId,
  isBrideStylePresalesPipelineId,
  isNumberReceivedStageName,
  isProspectStageName,
  buildBrideProspectOwnerAssignOptions,
  collectAdminUsersForPipelineTeam,
  resolvePipelineTeamId,
  bridesideDealRowHasPositiveValue,
  rectifyBridesideDealOwnerIfNeeded,
  resolveBridesideStageMoveRequest,
} from '../utils/brideSidePipeline';
import { BRIDESIDE_MAKE_FIRST_CALL_SUBJECT, dealBlocksForwardBridesideMakeFirstCall } from '../utils/bridesideMakeFirstCallGate';
import CrossPipelineSiblingBlock from '../components/CrossPipelineSiblingBlock';
import { isTbsStaffForAccelAutomation, shouldApplyAccelDealStageAutomation } from '../utils/accelDealAutomation';
import { resolveDealContactPhone, resolvePersonContactPhone, isLeadInStageName } from '../utils/dealContact';
import { preventNumberInputScroll } from '../utils/numberInput';
import {
  filterSelectableCategoryOptions,
  isPlanningAndDecorCategoryOption,
} from '../utils/organizationCategories';
import { TBS_ONBOARD_ORG_IDS, getTbsSvcManagerServiceTypeForOrgId } from '../config/tbsOnboarding';

const getManagerDisplayLabel = (manager: PersonOwner): string =>
  manager.displayName?.trim() || manager.email;

const userToPersonOwner = (user: User): PersonOwner => {
  const displayName = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email;
  return {
    id: user.id,
    email: user.email,
    displayName,
    firstName: user.firstName,
    lastName: user.lastName,
  };
};

const sortManagersAlphabetically = (list: PersonOwner[]): PersonOwner[] =>
  [...list].sort((a, b) =>
    getManagerDisplayLabel(a).localeCompare(getManagerDisplayLabel(b), undefined, { sensitivity: 'base' }),
  );

// Helper function to format date as YYYY-MM-DD
const formatDateYYYYMMDD = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Calculate months difference between today and the provided date
const calculateMonthsDifference = (dateValue?: string | null): number | null => {
  if (!dateValue) return null;

  let targetDate: Date | null = null;
  if (/^\d{4}-\d{2}-\d{2}/.test(dateValue)) {
    targetDate = new Date(dateValue);
  } else if (dateValue.includes('/')) {
    const parts = dateValue.split('/');
    if (parts.length === 3) {
      const [d, m, y] = parts;
      targetDate = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
    }
  } else {
    const parsed = new Date(dateValue);
    if (!Number.isNaN(parsed.getTime())) {
      targetDate = parsed;
    }
  }

  if (!targetDate || Number.isNaN(targetDate.getTime())) {
    return null;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  targetDate.setHours(0, 0, 0, 0);

  // Calculate difference in months
  const yearDiff = targetDate.getFullYear() - today.getFullYear();
  const monthDiff = targetDate.getMonth() - today.getMonth();
  const totalMonths = yearDiff * 12 + monthDiff;

  return totalMonths;
};

type DealFilterStatus = 'all' | DealStatus;
const SPECIAL_FIELDS_ORGANIZATION_ID = 117;
const HIDDEN_STAGE_NAME_FOR_SPECIAL_ORG = 'negotiation';
const CONTACT_MADE_OWNER_PIPELINE_IDS = new Set([REVAAH_PIPELINE_ID, THE_BRIDE_SIDE_PIPELINE_ID]);

function normalizeRoleKey(role: string | null | undefined): string {
  return String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function isPresalesRole(role: string | null | undefined): boolean {
  const normalized = normalizeRoleKey(role);
  return (
    normalized === 'PRESALES' ||
    normalized === 'PRE_SALES' ||
    resolveCanonicalTbsUserRole(role) === 'TBS_PRESALES'
  );
}

function isSalesRole(role: string | null | undefined): boolean {
  return normalizeRoleKey(role) === 'SALES';
}

function isContactMadeStageName(stageName: string | null | undefined): boolean {
  const normalized = String(stageName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return normalized === 'contactmade';
}

function isPreContactSalesHiddenStage(stageName: string | null | undefined): boolean {
  const normalized = String(stageName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return normalized === 'leadin' || normalized === 'qualified';
}

function getDealOwnerId(deal: Deal): number | null {
  const raw = deal.ownerId ?? deal.owner?.id ?? null;
  if (raw == null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function getUserDisplayLabel(user: User): string {
  const name = [user.firstName, user.lastName]
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .join(' ');
  return name || user.email || `User #${user.id}`;
}

/** TBS RM org (117) + Service Manager lanes — same per-service budget/value kanban card as RM. */
function dealShowsTbsKanbanServiceBreakdown(deal: Pick<Deal, 'organizationId'>): boolean {
  const id = Number(deal.organizationId);
  if (!Number.isFinite(id)) return false;
  return (
    id === SPECIAL_FIELDS_ORGANIZATION_ID ||
    id === TBS_ONBOARD_ORG_IDS.revaah ||
    id === TBS_ONBOARD_ORG_IDS.planning ||
    id === TBS_ONBOARD_ORG_IDS.venue
  );
}

type TbsServiceBreakdownType = 'PLANNING' | 'DECOR' | 'VENUE';

const ALL_TBS_SERVICE_BREAKDOWN_TYPES: readonly TbsServiceBreakdownType[] = ['PLANNING', 'DECOR', 'VENUE'];

function getServiceManagerServiceTypeForOrganizationId(
  organizationId: number | string | null | undefined,
): TbsServiceBreakdownType | null {
  const id = Number(organizationId);
  if (!Number.isFinite(id)) return null;
  return getTbsSvcManagerServiceTypeForOrgId(id);
}

function getVisibleTbsServiceTypesForKanbanCard(
  pipeline?: Pick<Pipeline, 'organization'> | null,
  deal?: Pick<
    Deal,
    | 'interestedInPlanning'
    | 'interestedInDecor'
    | 'interestedInVenue'
    | 'planningBudget'
    | 'decorBudget'
    | 'venueBudget'
    | 'planningValue'
    | 'decorValue'
    | 'venueValue'
    | 'serviceAssignments'
    | 'serviceDeals'
    | 'relationshipManagerDeals'
  > | null,
): readonly TbsServiceBreakdownType[] {
  const pipelineServiceType = getServiceManagerServiceTypeForOrganizationId(pipeline?.organization?.id);
  if (pipelineServiceType) return [pipelineServiceType];

  const selectedServiceTypes = getSelectedTbsServiceTypesForDeal(deal);
  if (selectedServiceTypes.length > 0) return selectedServiceTypes;

  return ALL_TBS_SERVICE_BREAKDOWN_TYPES;
}

interface DealFormState {
  name: string;
  value: string;
  status: DealStatus;
  personName: string; // Changed from personId to personName for input field
  personPhone: string; // For searching / displaying selected person's phone
  personInstagramId: string; // For searching / displaying selected person's Instagram
  personId: string; // Keep for internal use when person is found
  pipelineId: string;
  stageId: string;
  organizationId: string;
  categoryId: string;
  label: string;
  source: string;
  subSource: string;
  eventType: string;
  venue: string;
  eventDate: string;
  eventDates: string[];
  eventDateTypes: string[];
  referencedDealId: string; // For diverted deals
  city: string;
  includePlanning: boolean;
  includeDecor: boolean;
  includeVenue: boolean;
  includeTotal: boolean;
  planningBudget: string;
  decorBudget: string;
  venueBudget: string;
  planningValue: string;
  decorValue: string;
  venueValue: string;
  totalBudget: string;
  totalValue: string;
}

const initialFormState: DealFormState = {
  name: '',
  value: '',
  status: 'IN_PROGRESS',
  personName: '',
  personPhone: '',
  personInstagramId: '',
  personId: '',
  pipelineId: '',
  stageId: '',
  organizationId: '',
  categoryId: '',
  label: '',
  source: '',
  subSource: '',
  eventType: '',
  venue: '',
  eventDate: '',
  eventDates: [],
  eventDateTypes: [],
  referencedDealId: '',
  city: '',
  includePlanning: false,
  includeDecor: false,
  includeVenue: false,
  includeTotal: false,
  planningBudget: '',
  decorBudget: '',
  venueBudget: '',
  planningValue: '',
  decorValue: '',
  venueValue: '',
  totalBudget: '',
  totalValue: '',
};

// Source and Sub-Source constants
const DEAL_SOURCE_OPTIONS: Array<{ value: DealSource; label: string }> = [
  { value: 'Direct', label: 'Direct' },
  { value: 'Divert', label: 'Divert' },
  { value: 'Reference', label: 'Reference' },
  { value: 'Planner', label: 'Planner' },
  { value: 'TBS', label: 'TBS' },
];

const DEAL_SUB_SOURCE_OPTIONS: Array<{ value: DealSubSource; label: string }> = [
  { value: 'Instagram', label: 'Instagram' },
  { value: 'Whatsapp', label: 'Whatsapp' },
  { value: 'Landing Page', label: 'Landing Page' },
  { value: 'Email', label: 'Email' },
];
// Acceltancy viewers only (`users.is_tbs_user` ≠ true): auto-move Lead In when phone appears
// (Qualified on normal pipelines, Number Captured on TBS-marked pipelines). TBS users skip this entirely.
// Concurrent-move guard + debounced effect prevent tight loops; pagination skips during append.
const ENABLE_DEALS_AUTO_STAGE_MOVE = true;
// Temporary safety guard: pipeline auto-switch effects can trigger repeated reload loops.
const ENABLE_PIPELINE_AUTO_SWITCH_EFFECTS = false;
// Temporary safety guard: disable global 5000-deal stats fetch to avoid
// repeated heavy requests while debugging pagination issues.
const ENABLE_PERSON_OPEN_DEALS_STATS = false;

// Keep "Meeting Done" as-is for TBS, Revaah, and The Bride Side; non–bride-style pipelines keep legacy "Contract Shared" label.
const getDisplayStageName = (
  stageName: string | null | undefined,
  options?: { isTbsPipeline?: boolean; pipelineId?: number | null },
): string => {
  if (!stageName) return '';
  const useCanonicalName =
    options?.isTbsPipeline === true || isBrideStylePresalesPipelineId(options?.pipelineId);
  if (!useCanonicalName && stageName.toLowerCase().trim() === 'meeting done') {
    return 'Contract Shared';
  }
  return stageName;
};

function shouldHideTbsServiceBoxOnKanbanStage(stageName: string | null | undefined): boolean {
  const normalized = String(stageName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

  return (
    normalized === 'leadin' ||
    normalized === 'numbercaptured' ||
    normalized === 'callattempted' ||
    normalized === 'contactreattempted'
  );
}

/** Session user id, with profile id fallback (must match authenticated user for presales handoff API). */
function getViewerUserIdForDeals(
  storedUser: { userId?: number | string } | null | undefined,
  profile: User | null,
): number | undefined {
  const sid = storedUser?.userId;
  const pid = profile?.id;
  if (sid != null) return Number(sid);
  if (pid != null) return Number(pid);
  return undefined;
}

/** True when the viewer is TBS presales on their default pipeline board (downstream RM/SM deals may appear in the list). */
function shouldIncludePresalesHandedOffMirrors(
  profile: User | null,
  viewerUserId: number | undefined,
  selectedPipelineId: number | null,
): boolean {
  if (!profile || viewerUserId == null || selectedPipelineId == null) return false;
  if (resolveCanonicalTbsUserRole(profile.role) !== 'TBS_PRESALES') return false;
  if (profile.isTbsUser === false) return false;
  return Number(profile.tbsDefaultPipelineId) === Number(selectedPipelineId);
}

function isPresalesHandoffMirrorDeal(
  deal: Deal,
  viewerUserId: number | undefined,
  selectedPipelineId: number | null,
): boolean {
  if (viewerUserId == null || selectedPipelineId == null) return false;
  if (deal.previousPresalesOwnerId == null) return false;
  if (Number(deal.previousPresalesOwnerId) !== Number(viewerUserId)) return false;
  return Number(deal.pipelineId) !== Number(selectedPipelineId);
}

function presalesHandoffProfileKey(profile: User | null): string {
  if (!profile) return '';
  const tbs = profile.isTbsUser === true ? '1' : profile.isTbsUser === false ? '0' : '';
  return `${profile.id}|${profile.tbsDefaultPipelineId ?? ''}|${resolveCanonicalTbsUserRole(profile.role) ?? ''}|${tbs}`;
}

function formatTbsServiceType(value: string | null | undefined): string {
  if (value === 'PLANNING') return 'Planning';
  if (value === 'DECOR') return 'Decor';
  if (value === 'VENUE') return 'Venue';
  return value || 'Service';
}

function getCommercialServiceOutcome(assignment: NonNullable<Deal['serviceAssignments']>[number]): 'WON' | 'LOST' | 'OPEN' {
  if (assignment.commercialWon) return 'WON';
  if (assignment.commercialLost) return 'LOST';
  return 'OPEN';
}

function hasServiceAssignments(deal: Deal): boolean {
  return Boolean(deal.serviceAssignments && deal.serviceAssignments.length > 0);
}

function hasServiceOutcome(deal: Deal, target: 'OPEN' | 'WON' | 'LOST'): boolean {
  const assignments = deal.serviceAssignments || [];
  if (assignments.length === 0) return false;
  return assignments.some((assignment) => getCommercialServiceOutcome(assignment) === target);
}

function normalizeTbsServiceTypeKey(raw: string | null | undefined): 'PLANNING' | 'DECOR' | 'VENUE' | null {
  const u = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (u === 'PLANNING') return 'PLANNING';
  if (u === 'DECOR') return 'DECOR';
  if (u === 'VENUE') return 'VENUE';
  return null;
}

function childDealStatusToServiceFilterOutcome(
  status: DealStatus | string | null | undefined,
): 'OPEN' | 'WON' | 'LOST' | null {
  const s = String(status ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
  if (s === '') return null;
  if (s === 'WON' || s === 'CLOSED_WON') return 'WON';
  if (s === 'LOST' || s === 'CLOSED_LOST') return 'LOST';
  if (
    s === 'IN_PROGRESS' ||
    s === 'INPROGRESS' ||
    s === 'OPEN' ||
    s === 'ACTIVE' ||
    s === 'PENDING'
  ) {
    return 'OPEN';
  }
  return null;
}

function getSelectedTbsServiceTypesForDeal(
  deal?: Pick<
    Deal,
    | 'interestedInPlanning'
    | 'interestedInDecor'
    | 'interestedInVenue'
    | 'planningBudget'
    | 'decorBudget'
    | 'venueBudget'
    | 'planningValue'
    | 'decorValue'
    | 'venueValue'
    | 'serviceAssignments'
    | 'serviceDeals'
    | 'relationshipManagerDeals'
  > | null,
): readonly TbsServiceBreakdownType[] {
  if (!deal) return [];

  const explicitServices = new Set<TbsServiceBreakdownType>();
  if (deal.interestedInPlanning === true) explicitServices.add('PLANNING');
  if (deal.interestedInDecor === true) explicitServices.add('DECOR');
  if (deal.interestedInVenue === true) explicitServices.add('VENUE');
  if (deal.planningBudget != null || deal.planningValue != null) explicitServices.add('PLANNING');
  if (deal.decorBudget != null || deal.decorValue != null) explicitServices.add('DECOR');
  if (deal.venueBudget != null || deal.venueValue != null) explicitServices.add('VENUE');
  for (const assignment of deal.serviceAssignments || []) {
    const serviceType = normalizeTbsServiceTypeKey(assignment.serviceType);
    if (serviceType) explicitServices.add(serviceType);
  }
  for (const serviceDeal of deal.serviceDeals || []) {
    const serviceType = normalizeTbsServiceTypeKey(serviceDeal.serviceType);
    if (serviceType) explicitServices.add(serviceType);
  }
  for (const rmDeal of deal.relationshipManagerDeals || []) {
    const serviceType = normalizeTbsServiceTypeKey(rmDeal.serviceType);
    if (serviceType) explicitServices.add(serviceType);
  }

  return ALL_TBS_SERVICE_BREAKDOWN_TYPES.filter((serviceType) => explicitServices.has(serviceType));
}

/** Per-service status when no row in serviceAssignments (same as kanban service pill fallback). */
function getVirtualServiceCardStatusForFilter(
  deal: Deal,
  serviceType: 'PLANNING' | 'DECOR' | 'VENUE',
): 'OPEN' | 'WON' | 'LOST' {
  const assignment = deal.serviceAssignments?.find((item) => item.serviceType === serviceType);
  if (assignment) {
    return getCommercialServiceOutcome(assignment);
  }
  if (deal.status === 'WON') return 'WON';
  if (deal.status === 'LOST') return 'LOST';
  return 'OPEN';
}

function collectPerServiceOutcomesForFilter(deal: Deal): Map<'PLANNING' | 'DECOR' | 'VENUE', 'OPEN' | 'WON' | 'LOST'> {
  const m = new Map<'PLANNING' | 'DECOR' | 'VENUE', 'OPEN' | 'WON' | 'LOST'>();

  for (const sd of deal.serviceDeals || []) {
    const t = normalizeTbsServiceTypeKey(sd.serviceType);
    if (!t) continue;
    const o = childDealStatusToServiceFilterOutcome(sd.status as DealStatus);
    if (o) {
      m.set(t, o);
    } else if (sd.dealId != null && Number(sd.dealId) > 0) {
      // Child lane exists but status is missing or not a terminal value — treat as open so "Open" tab is any-lane open, not parent-only.
      m.set(t, 'OPEN');
    }
  }

  for (const a of deal.serviceAssignments || []) {
    const t = normalizeTbsServiceTypeKey(a.serviceType);
    if (t) m.set(t, getCommercialServiceOutcome(a));
  }

  if (dealShowsTbsKanbanServiceBreakdown(deal)) {
    for (const t of ['PLANNING', 'DECOR', 'VENUE'] as const) {
      if (!m.has(t)) {
        m.set(t, getVirtualServiceCardStatusForFilter(deal, t));
      }
    }
  }

  return m;
}

function dealMatchesServiceAwareStatusFilter(deal: Deal, filterStatus: DealFilterStatus): boolean {
  if (filterStatus === 'all') return true;

  const perService = collectPerServiceOutcomesForFilter(deal);
  if (perService.size > 0) {
    const outcomes = [...perService.values()];
    if (filterStatus === 'IN_PROGRESS') {
      return outcomes.some((o) => o === 'OPEN');
    }
    if (filterStatus === 'WON') {
      return outcomes.some((o) => o === 'WON');
    }
    if (filterStatus === 'LOST') {
      return outcomes.some((o) => o === 'LOST');
    }
  }

  if (hasServiceAssignments(deal)) {
    if (filterStatus === 'IN_PROGRESS') return hasServiceOutcome(deal, 'OPEN');
    if (filterStatus === 'WON') return hasServiceOutcome(deal, 'WON');
    if (filterStatus === 'LOST') return hasServiceOutcome(deal, 'LOST');
  }

  return deal.status === filterStatus;
}

function pipelineUsesServiceLevelStatusFiltering(
  pipeline: Pick<Pipeline, 'organization'> | null | undefined,
): boolean {
  return dealShowsTbsKanbanServiceBreakdown({ organizationId: pipeline?.organization?.id ?? null });
}

/** Match Deals Open/Won/Lost tab to session + parent deal status only (no per-lane service merge). */
function dealMatchesLegacyStatusFilter(deal: Deal, filterStatus: DealFilterStatus): boolean {
  if (filterStatus === 'all') return true;
  if (hasServiceAssignments(deal)) {
    if (filterStatus === 'IN_PROGRESS') return hasServiceOutcome(deal, 'OPEN');
    if (filterStatus === 'WON') return hasServiceOutcome(deal, 'WON');
    if (filterStatus === 'LOST') return hasServiceOutcome(deal, 'LOST');
  }
  return deal.status === filterStatus;
}

/** Per-service Open/Won/Lost + API `status=all` on TBS multi-service org pipelines (RM board orgs); client filters by lane. */
function dealsPageUsesServiceLevelStatusFiltering(
  pipeline: Pick<Pipeline, 'organization'> | null | undefined,
): boolean {
  return pipelineUsesServiceLevelStatusFiltering(pipeline);
}

/** Hover text on RM Kanban cards: soft assignments + child service deals from API. */
function tbsRmServicePipelineHover(deal: Deal): string | undefined {
  const parts: string[] = [];
  if (deal.relationshipManagerDeals?.length) {
    parts.push(
      'RM status:\n' +
        deal.relationshipManagerDeals
          .map(
            (d) =>
              `${d.ownerDisplayName ?? 'Relationship Manager'} — ${d.pipelineName ?? 'RM Pipeline'} · ${d.stageName ?? '—'} (${d.status ?? '—'})`,
          )
          .join('\n'),
    );
  }
  if (deal.serviceAssignments?.length) {
    parts.push(
      'Soft assignments:\n' +
        deal.serviceAssignments
          .map(
            (a) =>
              `${formatTbsServiceType(a.serviceType)}: ${a.serviceManagerName ?? 'Service Manager'} — ${a.serviceManagerPipelineName ?? 'Pipeline'} (${getCommercialServiceOutcome(a)})`,
          )
          .join('\n'),
    );
  }
  if (deal.serviceDeals?.length) {
    parts.push(
      'Service status:\n' +
        deal.serviceDeals
          .map(
            (d) =>
              `${formatTbsServiceType(d.serviceType)}: ${d.serviceManagerName ?? 'Service Manager'} — ${d.pipelineName ?? 'Pipeline'} · ${d.stageName ?? '—'} (${d.status ?? '—'})`,
          )
          .join('\n'),
    );
  }
  return parts.length ? parts.join('\n\n') : undefined;
}

/** Presales board downstream rows (RM or SM child): location + owner + service status lines. */
function presalesDownstreamDealHover(deal: Deal, pipelineLabel: string, stageLabel: string): string {
  const lines: string[] = [
    'Downstream (handed off from presales)',
    `Current: ${pipelineLabel} · ${stageLabel}`,
  ];
  if (deal.ownerDisplayName) lines.push(`Owner: ${deal.ownerDisplayName}`);
  if (deal.parentRmDealId != null) lines.push(`Service lane · Parent RM deal #${deal.parentRmDealId}`);
  const rmSvc = tbsRmServicePipelineHover(deal);
  if (rmSvc) lines.push(rmSvc);
  return lines.join('\n\n');
}

// Unused - kept for potential future use
// const statusColors: Record<DealStatus, string> = {
//   WON: '#ec4899',
//   LOST: '#ef4444',
//   IN_PROGRESS: '#8b5cf6',
// };

const Deals = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [deals, setDeals] = useState<Deal[]>([]);
  // Pagination state
  const [totalDealsCount, setTotalDealsCount] = useState<number>(0);
  const [, setCurrentPage] = useState<number>(0);
  const [hasMoreDeals, setHasMoreDeals] = useState<boolean>(true);
  const [loadingMoreDeals, setLoadingMoreDeals] = useState<boolean>(false);
  const DEALS_PER_PAGE = 100;
  // Track the max page successfully loaded to prevent duplicate page requests while React state updates lag
  const maxLoadedPageRef = useRef<number>(0);
  // Removed allDealsForOrgMap state - using filtered deals directly to avoid unnecessary API calls
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  /** Pipelines not in the user's list (e.g. RM/SM) fetched so downstream deal labels resolve on presales board. */
  const [extraPipelinesById, setExtraPipelinesById] = useState<Record<number, Pipeline>>({});
  // Pipeline names for diverted deals: when source pipeline is not in user's pipeline list (e.g. other category), we fetch by ID so the card shows name instead of "Pipeline 45"
  const [referencedPipelineNames, setReferencedPipelineNames] = useState<Record<number, string>>({});
  const [persons, setPersons] = useState<Person[]>([]);
  const [managers, setManagers] = useState<PersonOwner[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [allUsersById, setAllUsersById] = useState<Record<number, User>>({});
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [showErrorToast, setShowErrorToast] = useState(false);
  const [activitiesByDealId, setActivitiesByDealId] = useState<Map<number, Activity[]>>(new Map());
  // Stage totals from API (accurate totals for all deals, not just loaded ones)
  const [apiStageTotals, setApiStageTotals] = useState<Map<number | 'unassigned', { total: number; count: number }>>(new Map());
  // Loading and error states for stage totals (reserved for future UI enhancements)
  const [_loadingStageTotals, setLoadingStageTotals] = useState<boolean>(false);
  const [_stageTotalsError, setStageTotalsError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<DealFilterStatus>(() => {
    const saved = localStorage.getItem('dealsFilterStatus');
    // Default to 'IN_PROGRESS' (Open Deals) if nothing is saved or if 'all' is saved
    if (!saved || saved === 'all') {
      return 'IN_PROGRESS';
    }
    return (saved as DealFilterStatus);
  });
  const [filterOrganization, _setFilterOrganization] = useState<number | null>(() => {
    const saved = localStorage.getItem('dealsFilterOrganization');
    return saved ? Number(saved) : null;
  });
  const [filterCategory, setFilterCategory] = useState<string | null>(() => {
    const saved = localStorage.getItem('dealsFilterCategory');
    return saved || null;
  });
  const [filterManager, setFilterManager] = useState<number | null>(() => {
    const saved = localStorage.getItem('dealsFilterManager');
    return saved ? Number(saved) : null;
  });
  const [filterDealOwner, setFilterDealOwner] = useState<number | null>(() => {
    const saved = localStorage.getItem('dealsFilterDealOwner');
    return saved ? Number(saved) : null;
  });
  const [filterSource, setFilterSource] = useState<DealSource | null>(() => {
    const saved = localStorage.getItem('dealsFilterSource');
    return (saved as DealSource) || null;
  });
  const [searchQuery, _setSearchQuery] = useState<string>('');
  const [diversionSearchQuery, setDiversionSearchQuery] = useState<string>('');
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [showSuccessConfirmation, setShowSuccessConfirmation] = useState<boolean>(false);
  const [createdDealName, setCreatedDealName] = useState<string>('');
  const [createdDealId, setCreatedDealId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'pipeline' | 'list'>('pipeline');
  const [selectedPipelineId, setSelectedPipelineId] = useState<number | null>(() => {
    const saved = localStorage.getItem('selectedPipelineId');
    if (!saved) return null;
    const parsed = Number(saved);
    // Validate that it's a valid number and not NaN
    return !isNaN(parsed) && isFinite(parsed) ? parsed : null;
  });
  const [isViewDropdownOpen, setIsViewDropdownOpen] = useState<boolean>(false);
  const [isPipelineDropdownOpen, setIsPipelineDropdownOpen] = useState<boolean>(false);
  const [pipelineSearchQuery, setPipelineSearchQuery] = useState<string>('');
  const [isManagerDropdownOpen, setIsManagerDropdownOpen] = useState<boolean>(false);
  const [managerSearchQuery, setManagerSearchQuery] = useState<string>('');
  const [isDealOwnerDropdownOpen, setIsDealOwnerDropdownOpen] = useState<boolean>(false);
  const [dealOwnerSearchQuery, setDealOwnerSearchQuery] = useState<string>('');
  const [isPipelineModalOpen, setIsPipelineModalOpen] = useState<boolean>(false);
  const [isReorderPipelinesModalOpen, setIsReorderPipelinesModalOpen] = useState<boolean>(false);
  const [dealValueModalDealId, setDealValueModalDealId] = useState<number | null>(null);
  const [committedStageModalState, setCommittedStageModalState] = useState<{
    dealId: number;
    stageId: number;
    mode: 'committed' | 'qualified';
  } | null>(null);
  const [rmMeetingScheduledModalState, setRmMeetingScheduledModalState] = useState<{
    dealId: number;
    stageId: number;
  } | null>(null);
  const [wonModalEventMappings, setWonModalEventMappings] = useState<Array<{ eventDate: string; eventType: string; team: string }>>([]);
  const [venueModalDealId, setVenueModalDealId] = useState<number | null>(null);
  const [pendingStageChange, setPendingStageChange] = useState<{ dealId: number; stageId: number } | null>(null);
  const pendingStageChangeRef = useRef<{ dealId: number; stageId: number } | null>(null);
  const [contactMadeOwnerStageChange, setContactMadeOwnerStageChange] = useState<{ dealId: number; stageId: number; ownerId: string } | null>(null);
  const [contactMadeOwnerId, setContactMadeOwnerId] = useState<string>('');
  const contactMadeOwnerIdRef = useRef<string>('');
  const pipelineSearchInputRef = useRef<HTMLInputElement>(null);
  const managerSearchInputRef = useRef<HTMLInputElement>(null);
  const dealOwnerSearchInputRef = useRef<HTMLInputElement>(null);
  const [sortField, setSortField] = useState<DealSortField>(() => {
    const saved = localStorage.getItem('dealsSortField');
    return (saved as DealSortField) || 'nextActivity';
  });
  const [sortDirection, setSortDirection] = useState<SortDirection>(() => {
    const saved = localStorage.getItem('dealsSortDirection');
    return (saved as SortDirection) || 'asc';
  });
  const [isSortDropdownOpen, setIsSortDropdownOpen] = useState<boolean>(false);
  const sortDropdownRef = useRef<HTMLDivElement>(null);
  const [isDateRangeModalOpen, setIsDateRangeModalOpen] = useState(false);
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>(() => {
    // Default to "All" (no date filter)
    return {
      start: '',
      end: '',
    };
  });
  const [selectedDateRangeOption, setSelectedDateRangeOption] = useState<string>('All');
  const [isDateRangeDropdownOpen, setIsDateRangeDropdownOpen] = useState(false);
  const dateRangeDropdownRef = useRef<HTMLDivElement>(null);
  // Person ID -> open (IN_PROGRESS) deals count and pipeline IDs (for "Active +n" and pipeline names in tooltip)
  const [personOpenDealsInfo, setPersonOpenDealsInfo] = useState<Record<number, { count: number; pipelineIds: number[] }> | null>(null);
  /** Person ID -> organization names aggregated from deals API + person with-details. */
  const [personOrgNamesByPersonId, setPersonOrgNamesByPersonId] = useState<Record<number, string[]>>(
    {},
  );
  const personOrgNamesInflightRef = useRef<Set<number>>(new Set());
  const personOrgDetailsLoadedRef = useRef<Set<number>>(new Set());
  const hoveredDealIdRef = useRef<number | null>(null);

  // Get user role for conditional filter rendering
  const storedUser = getStoredUser();
  const storedUserId = storedUser?.userId != null ? Number(storedUser.userId) : undefined;
  const userRole = storedUser?.role?.toUpperCase();
  const isAdmin = userRole === 'ADMIN';
  const isCategoryManager = userRole === 'CATEGORY_MANAGER';

  // Handler for creating a new pipeline
  const handleCreatePipeline = useCallback(async (payload: PipelineRequest | PipelineUpdateRequest) => {
    try {
      await pipelinesApi.create(payload as PipelineRequest);
      // Reload pipelines
      const pipelineData = await pipelinesApi.list({ includeStages: true });
      setPipelines(pipelineData);
      setIsPipelineModalOpen(false);
      // Navigate to pipelines page to see the created pipeline details
      navigate('/pipelines');
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to create pipeline.';
      setError(message);
      throw err;
    }
  }, [navigate]);

  // Handler for reordering pipelines - open modal
  const handleReorderPipelines = useCallback(() => {
    setIsPipelineDropdownOpen(false);
    setIsReorderPipelinesModalOpen(true);
  }, []);

  // Handler for successful pipeline reorder
  const handlePipelinesReordered = useCallback(() => {
    // The order is stored in localStorage, so we just need to trigger a re-render
    // by updating the pipelines state (even with the same data, it will reorder)
    setPipelines([...pipelines]);
  }, [pipelines]);
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState<boolean>(false);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [savedFilters, setSavedFilters] = useState<Array<{ name: string; conditions: FilterCondition[] }>>(() => {
    try {
      const stored = localStorage.getItem('deals-custom-filters');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [activeFilterName, setActiveFilterName] = useState<string | null>(null);
  const [customFilterAllConditions, setCustomFilterAllConditions] = useState<FilterCondition[]>([]);
  const [customFilterAnyConditions, setCustomFilterAnyConditions] = useState<FilterCondition[]>([]);
  const [isSummaryOpen, setIsSummaryOpen] = useState<boolean>(false);
  const infoIconRef = useRef<HTMLSpanElement>(null);
  const viewDropdownRef = useRef<HTMLDivElement>(null);
  const pipelineDropdownRef = useRef<HTMLDivElement>(null);
  const managerDropdownRef = useRef<HTMLDivElement>(null);
  const dealOwnerDropdownRef = useRef<HTMLDivElement>(null);
  const filterDropdownRef = useRef<HTMLDivElement>(null);
  const [formData, setFormData] = useState<DealFormState>(initialFormState);
  const [currentUserProfile, setCurrentUserProfile] = useState<User | null>(null);
  const [currentUserProfileLoaded, setCurrentUserProfileLoaded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionInFlight, setActionInFlight] = useState<{ dealId: number; type: 'status' | 'stage' } | null>(null);
  const [deleteLoadingId, setDeleteLoadingId] = useState<number | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [selectedDealIds, setSelectedDealIds] = useState<Set<number>>(new Set());
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [categoryOptions, setCategoryOptions] = useState<Array<{ id: string; label: string }>>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [categoriesFetched, setCategoriesFetched] = useState(false);
  const [_hoveredDealId, setHoveredDealId] = useState<number | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ top: number; left: number; organizationName: string | null; personName: string | null; pipelineNames?: string[] } | null>(null);
  const [hoveredButtonDealId, setHoveredButtonDealId] = useState<number | null>(null);
  const [buttonTooltipPosition, setButtonTooltipPosition] = useState<{ top: number; left: number } | null>(null);
  const [openDropdownDealId, setOpenDropdownDealId] = useState<number | null>(null);
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [activityDealId, setActivityDealId] = useState<number | null>(null);
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);
  const [showActivityConfirmation, setShowActivityConfirmation] = useState(false);
  const [showDoneConfirmation, setShowDoneConfirmation] = useState(false);
  const [scheduleActivityAfterDoneDealId, setScheduleActivityAfterDoneDealId] = useState<number | null>(null);
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number } | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [isDivertModalOpen, setIsDivertModalOpen] = useState(false);
  const [divertDealId, setDivertDealId] = useState<number | null>(null);
  const [transferDealId, setTransferDealId] = useState<number | null>(null);
  const [selectedTransferService, setSelectedTransferService] = useState<'Planning' | 'Decor' | 'Venue' | null>(null);
  const [transferRequirementsState, setTransferRequirementsState] = useState<{ dealId: number; service: 'Planning' | 'Decor' | 'Venue' } | null>(null);
  const [markAsLostDealId, setMarkAsLostDealId] = useState<number | null>(null);
  const [showDivertConfirmation, setShowDivertConfirmation] = useState(false);
  const [divertConfirmationDealId, setDivertConfirmationDealId] = useState<number | null>(null);
  const [showPersonSuggestions, setShowPersonSuggestions] = useState(false);
  const [filteredPersons, setFilteredPersons] = useState<Person[]>([]);
  const [personSuggestionsLimit, setPersonSuggestionsLimit] = useState(10);
  const [isSearchingPersons, setIsSearchingPersons] = useState(false);
  const personInputRef = useRef<HTMLInputElement>(null);
  const personSuggestionsRef = useRef<HTMLDivElement>(null);
  const personSearchAbortControllerRef = useRef<AbortController | null>(null);
  const currentPersonSearchQueryRef = useRef<string>('');
  const [isAddPersonModalOpen, setIsAddPersonModalOpen] = useState(false);
  const [newPersonName, setNewPersonName] = useState<string>('');
  const [pendingDoneActivity, setPendingDoneActivity] = useState<Activity | null>(null);
  const [pendingDoneValue, setPendingDoneValue] = useState(false);
  const [pendingDurationValue, setPendingDurationValue] = useState('');
  const [pendingNoteValue, setPendingNoteValue] = useState('');
  const [pendingAttachmentFile, setPendingAttachmentFile] = useState<File | null>(null);
  const [pendingAttachmentPreview, setPendingAttachmentPreview] = useState<string | null>(null);
  const [pendingUploading, setPendingUploading] = useState(false);
  const [_pendingDialogPosition, setPendingDialogPosition] = useState<{ top: number; left: number } | null>(null);
  const [durationEntries, setDurationEntries] = useState<Record<number, string>>({});
  const [screenshotViewerActivity, setScreenshotViewerActivity] = useState<Activity | null>(null);
  const [screenshotViewerImageUrl, setScreenshotViewerImageUrl] = useState<string | null>(null);
  const [screenshotReplacementFile, setScreenshotReplacementFile] = useState<File | null>(null);
  const [screenshotReplacementPreview, setScreenshotReplacementPreview] = useState<string | null>(null);
  const [screenshotReplacing, setScreenshotReplacing] = useState(false);
  const venueInputRef = useRef<HTMLInputElement>(null);
  const [venueSuggestions, setVenueSuggestions] = useState<Array<{ 
    description: string; 
    placeId: string; 
    mainText: string; 
    secondaryText: string; 
    distanceMeters?: number;
  }>>([]);
  const [showVenueSuggestions, setShowVenueSuggestions] = useState(false);
  const venueSuggestionsRef = useRef<HTMLDivElement>(null);
  const [draggedDealId, setDraggedDealId] = useState<number | null>(null);
  const [isDragOverDeleteZone, setIsDragOverDeleteZone] = useState(false);
  const [isDragOverWonZone, setIsDragOverWonZone] = useState(false);
  const [isDragOverLostZone, setIsDragOverLostZone] = useState(false);
  const dealsPageRef = useRef<HTMLDivElement>(null);
  const dealsHeaderRef = useRef<HTMLDivElement>(null);
  const kanbanBoardRef = useRef<HTMLDivElement>(null);
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const autoScrollAnimationRef = useRef<number | null>(null);
  const [deleteConfirmDeal, setDeleteConfirmDeal] = useState<Deal | null>(null);
  const deleteModalJustOpened = useRef(false);
  const deleteModalRef = useRef<HTMLDivElement>(null);
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedLabelIds, setSelectedLabelIds] = useState<number[]>([]);
  const [labelsDropdownOpen, setLabelsDropdownOpen] = useState(false);
  const [newLabelModalOpen, setNewLabelModalOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#FFC107');
  const [labelSearchQuery, setLabelSearchQuery] = useState('');

  // Keep kanban column headers visible by offsetting their sticky "top" below the Deals toolbar.
  // (Needed because the Deals toolbar itself is sticky, so stage headers would otherwise hide behind it.)
  useLayoutEffect(() => {
    // On the initial render we may return early with a Loader, so refs won't exist yet.
    // Re-run once loading completes to correctly set the sticky offset.
    if (loading) return;

    const pageEl = dealsPageRef.current;
    const headerEl = dealsHeaderRef.current;
    if (!pageEl || !headerEl) return;

    const setVar = () => {
      const height = Math.ceil(headerEl.getBoundingClientRect().height);
      pageEl.style.setProperty('--deals-sticky-header-height', `${height}px`);
    };

    setVar();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => setVar());
      ro.observe(headerEl);
    }

    window.addEventListener('resize', setVar);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', setVar);
    };
  }, [loading]);

  // Debug: Check if modal should render
  useEffect(() => {
    if (deleteConfirmDeal) {
      console.log('Delete confirm deal is set:', deleteConfirmDeal);
      setTimeout(() => {
        const modal = document.querySelector('[data-delete-modal]');
        console.log('Modal element found:', modal);
        if (modal) {
          const styles = window.getComputedStyle(modal);
          console.log('Modal display:', styles.display);
          console.log('Modal visibility:', styles.visibility);
          console.log('Modal opacity:', styles.opacity);
          console.log('Modal z-index:', styles.zIndex);
        }
      }, 200);
    }
  }, [deleteConfirmDeal]);

  // Focus management for delete modal
  useEffect(() => {
    if (deleteConfirmDeal && deleteModalRef.current) {
      // Focus the cancel button initially (first focusable element)
      const cancelButton = deleteModalRef.current.querySelector('button[type="button"]:not([disabled])') as HTMLButtonElement;
      if (cancelButton) {
        setTimeout(() => cancelButton.focus(), 100);
      }

      // Handle focus trapping
      const handleTabKey = (e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;
        
        const focusableElements = deleteModalRef.current?.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) as NodeListOf<HTMLElement>;
        
        if (!focusableElements || focusableElements.length === 0) return;
        
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        
        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      };

      deleteModalRef.current.addEventListener('keydown', handleTabKey);
      return () => {
        deleteModalRef.current?.removeEventListener('keydown', handleTabKey);
      };
    }
  }, [deleteConfirmDeal]);

  // Note: Activities are now loaded from deals API response
  // This function is kept for backward compatibility but activities should come from deals API
  // For newly created activities, we may need to reload deals to get updated activities
  const loadActivities = useCallback(async () => {
    // Activities are now included in deals API response
    // If we need to refresh activities, reload deals instead
    // This ensures we get activities related to the currently loaded deals
    console.log('[loadActivities] Activities are now loaded from deals API response. Use loadDeals() to refresh.');
  }, []);

  // Helper function to normalize category label
  const normalizeCategoryLabel = useCallback((cat?: string | null): 'Activity' | 'Call' | 'Meeting scheduler' => {
    if (!cat) return 'Activity';
    if (cat === 'CALL') return 'Call';
    if (cat === 'MEETING_SCHEDULER') return 'Meeting scheduler';
    return 'Activity';
  }, []);

  // Helper function to parse time string to minutes
  const parseTimeToMinutes = useCallback((time?: string | null): number | null => {
    if (!time) return null;
    const [hoursStr, minutesStr] = time.split(':');
    const hours = Number(hoursStr);
    const minutes = Number(minutesStr);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
    return hours * 60 + minutes;
  }, []);

  // Helper function to parse duration input to minutes
  const parseDurationInputToMinutes = useCallback((value: string): number | null => {
    const trimmed = value?.trim();
    if (!trimmed) return null;

    if (trimmed.includes(':')) {
      const parts = trimmed.split(':').map((p) => p.trim());
      if (parts.length < 2 || parts.length > 3) {
        return null;
      }
      const [hoursStr, minutesStr, secondsStr] = parts;
      const hours = Number(hoursStr);
      const minutes = Number(minutesStr);
      const seconds = parts.length === 3 ? Number(secondsStr) : 0;
      if ([hours, minutes, seconds].some((n) => Number.isNaN(n))) {
        return null;
      }
      return hours * 60 + minutes + Math.floor(seconds / 60);
    }

    const numericMinutes = Number(trimmed);
    if (Number.isNaN(numericMinutes)) {
      return null;
    }
    return numericMinutes;
  }, []);

  // Helper function to format minutes to HH:MM
  const formatMinutesToHHMM = useCallback((minutes: number): string => {
    const safeMinutes = Math.max(0, minutes);
    const hours = Math.floor(safeMinutes / 60);
    const remainingMinutes = safeMinutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(remainingMinutes).padStart(2, '0')}`;
  }, []);

  // Handle pending attachment input
  const handlePendingAttachmentInput = useCallback((files?: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    
    // Validate file type
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file');
      return;
    }
    
    // Validate file size (10MB = 10 * 1024 * 1024 bytes)
    const maxSize = 10 * 1024 * 1024;
    if (file.size > maxSize) {
      alert('File size must be less than 10MB');
      return;
    }
    
    setPendingAttachmentFile(file);
    // Create preview URL
    const previewUrl = URL.createObjectURL(file);
    setPendingAttachmentPreview(previewUrl);
  }, []);

  // Handle pending done cancel
  const handlePendingDoneCancel = useCallback(() => {
    // Clean up preview URL if it exists
    if (pendingAttachmentPreview && pendingAttachmentPreview.startsWith('blob:')) {
      URL.revokeObjectURL(pendingAttachmentPreview);
    }
    setPendingDoneActivity(null);
    setPendingDoneValue(false);
    setPendingDurationValue('');
    setPendingNoteValue('');
    setPendingAttachmentFile(null);
    setPendingAttachmentPreview(null);
    setPendingUploading(false);
    setPendingDialogPosition(null);
  }, [pendingAttachmentPreview]);

  // Complete toggle done (without opening the schedule modal directly)
  const completeToggleDone = useCallback(async (id: number, value: boolean, durationMinutes?: number) => {
    try {
      // First, find the activity and its dealId from current state before updating
      let completedDealId: number | null = null;
      for (const [dealId, activities] of activitiesByDealId.entries()) {
        const activity = activities.find(a => a.id === id);
        if (activity) {
          // Use the activity's dealId property directly, fallback to map key
          completedDealId = activity.dealId ?? dealId;
          break;
        }
      }

      await activitiesApi.markDone(id, value, durationMinutes);

      // Update the activity in activitiesByDealId state directly instead of reloading all deals
      setActivitiesByDealId(prev => {
        const updated = new Map(prev);
        for (const [dealId, activities] of updated.entries()) {
          const activityIndex = activities.findIndex(a => a.id === id);
          if (activityIndex !== -1) {
            const updatedActivities = [...activities];
            updatedActivities[activityIndex] = { ...updatedActivities[activityIndex], done: value };
            updated.set(dealId, updatedActivities);
            break;
          }
        }
        return updated;
      });

      // When marking as done, immediately open the Schedule Activity modal
      // so the user can add a follow‑up activity for that deal
      if (value && completedDealId !== null) {
        // Close any open dropdowns before opening the modal
        setOpenDropdownDealId(null);
        setDropdownPosition(null);
        
        // Use setTimeout to ensure state updates are processed
        setTimeout(() => {
          setScheduleActivityAfterDoneDealId(completedDealId);
          // Don't show the generic "done" confirmation popup here,
          // as it would cover the scheduling modal.
          setShowDoneConfirmation(false);
        }, 100);
      } else if (value) {
        // Fallback: if for some reason we couldn't resolve the deal,
        // at least show the generic confirmation.
        setShowDoneConfirmation(true);
      }

      // After marking activity as done, check if both required activities are completed
      // and if deal is in Qualified stage without deal value, show modal
      if (value) {
        // Use setTimeout to ensure state is updated
        setTimeout(async () => {
          try {
            // Get the activity from activitiesByDealId
            let completedActivity: Activity | undefined;
            for (const [, activities] of activitiesByDealId.entries()) {
              const found = activities.find(a => a.id === id);
              if (found) {
                completedActivity = found;
                break;
              }
            }
            
            if (completedActivity && completedActivity.dealId) {
              // Don't open activity modal when marking as done from deals page
              
              // Get the deal from current deals state (it should be up to date)
              const deal = deals.find((d: Deal) => d.id === completedActivity.dealId);
              
              if (deal && deal.pipelineId) {
                const pipeline = pipelines.find(p => p.id === deal.pipelineId);
                if (pipeline) {
                  const currentStage = pipeline.stages.find(s => s.id === deal.stageId);
                  if (currentStage) {
                    const stageName = currentStage.name.toLowerCase().trim();
                    const isQualified = stageName === 'qualified';
                    
                    if (isQualified) {
                      // Check if both required activities are completed
                      const dealActivities = activitiesByDealId.get(deal.id) || [];
                      const requiredActivities = ['Make first call', 'Send Quotes'];
                      const completedRequiredActivities = dealActivities.filter(a => 
                        requiredActivities.includes(a.subject || '') && a.done
                      );
                      
                      // If both activities are completed and deal has no value, show modal to enter value and move to next stage
                      if (completedRequiredActivities.length === 2) {
                        const hasDealValue = deal.value != null && deal.value > 0;
                        if (!hasDealValue && !dealValueModalDealId) {
                          // Find the next stage after Qualified
                          const stages = pipeline.stages.sort((a, b) => a.order - b.order);
                          const currentStageIndex = stages.findIndex(s => s.id === currentStage.id);
                          const nextStage = stages[currentStageIndex + 1];
                          
                          if (nextStage) {
                            const nextName = nextStage.name.toLowerCase().trim();
                            const su = getStoredUser();
                            const boardP =
                              selectedPipelineId != null
                                ? pipelines.find((p) => p.id === selectedPipelineId)
                                : null;
                            const tbsRmFlow = shouldUseTbsRmCommittedStageFlow(
                              currentUserProfile,
                              su,
                              boardP,
                              {
                                dealPipeline: pipeline,
                                usersById: allUsersById,
                              },
                            );
                            if (isTargetCommittedStageName(nextName) && tbsRmFlow) {
                              setCommittedStageModalState({
                                dealId: deal.id,
                                stageId: nextStage.id,
                                mode: 'committed',
                              });
                            } else if (!tbsRmFlow) {
                              const pending = { dealId: deal.id, stageId: nextStage.id };
                              pendingStageChangeRef.current = pending;
                              setPendingStageChange(pending);
                              setDealValueModalDealId(deal.id);
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          } catch (checkErr) {
            console.warn('Failed to check if deal value modal should be shown:', checkErr);
          }
        }, 500);
      }
    } catch (e) {
      console.error('Failed to toggle done', e);
    }
  }, [deals, pipelines, activitiesByDealId, currentUserProfile, selectedPipelineId, allUsersById]);

  // Handle pending done confirm
  const handlePendingDoneConfirm = useCallback(async () => {
    if (!pendingDoneActivity) return;
    const duration = pendingDurationValue.trim();
    if (!duration) {
      alert('Please enter a duration.');
      return;
    }
    const durationMinutes = parseDurationInputToMinutes(duration);
    if (durationMinutes === null || durationMinutes <= 0) {
      alert('Please enter a valid duration (e.g., 15 or 00:15:00).');
      return;
    }
    
    setPendingUploading(true);
    
    try {
      // Upload screenshot if a new file is selected
      if (pendingAttachmentFile) {
        try {
          await activitiesApi.uploadScreenshot(pendingDoneActivity.id, pendingAttachmentFile);
        } catch (error: any) {
          console.error('Failed to upload screenshot:', error);
          alert(`Failed to upload screenshot: ${error?.message || 'Unknown error'}`);
          setPendingUploading(false);
          return;
        }
      }
      
      const existingStartMinutes = parseTimeToMinutes(pendingDoneActivity.startTime);
      const startMinutes = existingStartMinutes ?? 0;
      const endMinutes = startMinutes + durationMinutes;
      const startTimeFormatted =
        existingStartMinutes !== null && pendingDoneActivity.startTime
          ? pendingDoneActivity.startTime
          : formatMinutesToHHMM(startMinutes);
      const endTimeFormatted = formatMinutesToHHMM(endMinutes);
      
      const updatedActivity = await activitiesApi.update(pendingDoneActivity.id, {
        startTime: startTimeFormatted,
        endTime: endTimeFormatted,
        notes: pendingNoteValue.trim() || null,
      });
      if (updatedActivity) {
        await loadActivities();
      }
      
      const durationDisplay = duration.includes(':')
        ? duration
        : formatMinutesToHHMM(durationMinutes);
      setDurationEntries((prev) => ({ ...prev, [pendingDoneActivity.id]: durationDisplay }));
      
      // Get dealId from activity before calling completeToggleDone
      const activityDealId = pendingDoneActivity.dealId;
      
      await completeToggleDone(pendingDoneActivity.id, pendingDoneValue, durationMinutes);
      handlePendingDoneCancel();
      
      // Ensure the schedule activity modal opens after marking as done
      if (pendingDoneValue && activityDealId) {
        setTimeout(() => {
          setScheduleActivityAfterDoneDealId(activityDealId);
          setShowDoneConfirmation(false);
        }, 150);
      }
    } catch (error: any) {
      console.error('Failed to save call duration:', error);
      alert(
        `Failed to save call duration: ${
          error?.response?.data?.message || error?.message || 'Unknown error'
        }`,
      );
      setPendingUploading(false);
    }
  }, [pendingDoneActivity, pendingDurationValue, pendingNoteValue, pendingAttachmentFile, pendingDoneValue, parseDurationInputToMinutes, parseTimeToMinutes, formatMinutesToHHMM, completeToggleDone, handlePendingDoneCancel, loadActivities]);

  // Toggle done with call activity check
  const toggleDone = useCallback(async (activity: Activity, value: boolean, clickPosition?: { top: number; left: number }) => {
    // Check if it's a call activity being marked as done
    const category = normalizeCategoryLabel(activity.category);
    if (category === 'Call' && value) {
      // Close any open dropdown menus before opening the duration modal
      // This prevents overlap between the dropdown menu and the duration/screenshot modal
      setOpenDropdownDealId(null);
      setPendingDoneActivity(activity);
      setPendingDoneValue(value);
      setPendingDurationValue(durationEntries[activity.id] ?? '');
      setPendingNoteValue(activity.notes || '');
      setPendingAttachmentFile(null);
      // If activity already has an attachment URL, use it as preview
      setPendingAttachmentPreview(activity.attachmentUrl || null);
      setPendingDialogPosition(clickPosition || null);
      return;
    }
    await completeToggleDone(activity.id, value);
  }, [normalizeCategoryLabel, durationEntries, completeToggleDone]);

  // Open screenshot viewer
  const openScreenshotViewer = useCallback((activity: Activity) => {
    if (activity.attachmentUrl) {
      setScreenshotViewerActivity(activity);
      setScreenshotViewerImageUrl(activity.attachmentUrl);
      setScreenshotReplacementFile(null);
      setScreenshotReplacementPreview(null);
    }
  }, []);

  // Close screenshot viewer
  const closeScreenshotViewer = useCallback(() => {
    // Clean up preview URL if it exists
    if (screenshotReplacementPreview && screenshotReplacementPreview.startsWith('blob:')) {
      URL.revokeObjectURL(screenshotReplacementPreview);
    }
    setScreenshotViewerActivity(null);
    setScreenshotViewerImageUrl(null);
    setScreenshotReplacementFile(null);
    setScreenshotReplacementPreview(null);
    setScreenshotReplacing(false);
  }, [screenshotReplacementPreview]);

  // Handle screenshot replacement file input
  const handleScreenshotReplacementInput = useCallback((files?: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    
    // Validate file type
    if (!file.type.startsWith('image/')) {
      alert('Please select an image file');
      return;
    }
    
    // Validate file size (10MB = 10 * 1024 * 1024 bytes)
    const maxSize = 10 * 1024 * 1024;
    if (file.size > maxSize) {
      alert('File size must be less than 10MB');
      return;
    }
    
    setScreenshotReplacementFile(file);
    // Create preview URL
    const previewUrl = URL.createObjectURL(file);
    setScreenshotReplacementPreview(previewUrl);
  }, []);

  // Handle screenshot replacement
  const handleScreenshotReplacement = useCallback(async () => {
    if (!screenshotViewerActivity || !screenshotReplacementFile) return;
    
    setScreenshotReplacing(true);
    
    try {
      const newImageUrl = await activitiesApi.uploadScreenshot(screenshotViewerActivity.id, screenshotReplacementFile);
      // Update the image URL
      setScreenshotViewerImageUrl(newImageUrl);
      // Clean up old preview
      if (screenshotReplacementPreview && screenshotReplacementPreview.startsWith('blob:')) {
        URL.revokeObjectURL(screenshotReplacementPreview);
      }
      setScreenshotReplacementFile(null);
      setScreenshotReplacementPreview(null);
      // Reload activities to get updated data
      await loadActivities();
      alert('Screenshot replaced successfully!');
    } catch (error: any) {
      console.error('Failed to replace screenshot:', error);
      alert(`Failed to replace screenshot: ${error?.message || 'Unknown error'}`);
    } finally {
      setScreenshotReplacing(false);
    }
  }, [screenshotViewerActivity, screenshotReplacementFile, screenshotReplacementPreview, loadActivities]);

  type DealActivityIndicators = {
    warning: boolean;
    overdue: boolean;
    today: boolean;
    futureOnly: boolean;
    topActivity: Activity | null;
  };

  // Precompute activity indicators per deal to avoid re-parsing dates repeatedly during rendering
  const activityIndicatorsByDealId = useMemo(() => {
    const map = new Map<number, DealActivityIndicators>();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayTs = today.getTime();

    const parseActivityDateTs = (activity: Activity): number | null => {
      let activityDateStr: string | null = null;
      if (activity.dateTime) {
        activityDateStr = activity.dateTime.split('T')[0];
      } else {
        activityDateStr = activity.date || activity.dueDate || null;
      }
      if (!activityDateStr) return null;

      // Parse date (matches existing helper logic used in the callbacks below)
      let year: number, month: number, day: number;
      const isoFormat = activityDateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (isoFormat) {
        year = parseInt(isoFormat[1], 10);
        month = parseInt(isoFormat[2], 10) - 1;
        day = parseInt(isoFormat[3], 10);
      } else if (activityDateStr.match(/^\d{2}\/\d{2}\/\d{4}$/)) {
        const parts = activityDateStr.split('/');
        day = parseInt(parts[0], 10);
        month = parseInt(parts[1], 10) - 1;
        year = parseInt(parts[2], 10);
      } else {
        const date = new Date(activityDateStr);
        if (isNaN(date.getTime())) {
          return null;
        }
        date.setHours(0, 0, 0, 0);
        return date.getTime();
      }

      const activityDate = new Date(year, month, day);
      activityDate.setHours(0, 0, 0, 0);
      return activityDate.getTime();
    };

    for (const [dealId, dealActivities] of activitiesByDealId.entries()) {
      const activities = dealActivities || [];

      const warning = activities.length === 0 || activities.every(a => a.done === true);

      const undoneActivities = activities.filter(a => !a.done);
      if (undoneActivities.length === 0) {
        map.set(dealId, {
          warning,
          overdue: false,
          today: false,
          futureOnly: false,
          topActivity: null,
        });
        continue;
      }

      let overdue = false;
      let todayFlag = false;
      let futureOnly = true;

      let bestPriority = Infinity;
      let bestTs = Infinity;
      let topActivity: Activity | null = null;

      for (const activity of undoneActivities) {
        const ts = parseActivityDateTs(activity);
        if (ts == null) {
          // hasFutureActivities returns false if an undone activity has no valid date
          futureOnly = false;
          continue;
        }

        if (ts < todayTs) overdue = true;
        if (ts === todayTs) todayFlag = true;
        if (ts <= todayTs) futureOnly = false;

        // top scheduled activity logic: overdue first, then today, then future; then earliest date
        let priority = 2;
        if (ts < todayTs) priority = 0;
        else if (ts === todayTs) priority = 1;

        if (
          priority < bestPriority ||
          (priority === bestPriority && ts < bestTs)
        ) {
          bestPriority = priority;
          bestTs = ts;
          topActivity = activity;
        }
      }

      // Match existing hasFutureActivities behavior: if all undone are future, return true; otherwise false
      // (and it returns false when there are no undone activities, handled above)
      map.set(dealId, {
        warning,
        overdue,
        today: todayFlag,
        futureOnly,
        topActivity,
      });
    }

    return map;
  }, [activitiesByDealId]);

  // Check if a deal should show the warning icon (no activities or all completed)
  const shouldShowWarningIcon = useCallback((dealId: number): boolean => {
    return activityIndicatorsByDealId.get(dealId)?.warning ?? true;
  }, [activityIndicatorsByDealId]);

  // Get the top scheduled activity for a deal (prioritize overdue, then today, then future)
  const getTopScheduledActivity = useCallback((dealId: number): Activity | null => {
    return activityIndicatorsByDealId.get(dealId)?.topActivity ?? null;
  }, [activityIndicatorsByDealId]);

  // Format activity date for display
  const formatActivityDate = useCallback((activity: Activity): string => {
    let activityDateStr = null;
    
    if (activity.dateTime) {
      activityDateStr = activity.dateTime.split('T')[0];
    } else {
      activityDateStr = activity.date || activity.dueDate || null;
    }
    
    if (!activityDateStr) {
      return '';
    }

    // Parse and format date
    let year: number, month: number, day: number;
    const isoFormat = activityDateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoFormat) {
      year = parseInt(isoFormat[1], 10);
      month = parseInt(isoFormat[2], 10) - 1;
      day = parseInt(isoFormat[3], 10);
    } else if (activityDateStr.match(/^\d{2}\/\d{2}\/\d{4}$/)) {
      const parts = activityDateStr.split('/');
      day = parseInt(parts[0], 10);
      month = parseInt(parts[1], 10) - 1;
      year = parseInt(parts[2], 10);
    } else {
      const date = new Date(activityDateStr);
      if (isNaN(date.getTime())) {
        return activityDateStr;
      }
      year = date.getFullYear();
      month = date.getMonth();
      day = date.getDate();
    }
    
    const activityDate = new Date(year, month, day);
    activityDate.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    
    // Format as "Today" if it's today
    if (activityDate.getTime() === today.getTime()) {
      return 'Today';
    }
    
    // Format as "Tomorrow" if it's tomorrow, otherwise format as "DD MMM" or "DD MMM YYYY"
    if (activityDate.getTime() === tomorrow.getTime()) {
      return 'Tomorrow';
    }
    
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dayStr = day.toString();
    const monthStr = months[month];
    const yearStr = year.toString();
    
    // If same year, don't show year
    if (year === today.getFullYear()) {
      return `${dayStr} ${monthStr}`;
    }
    
    return `${dayStr} ${monthStr} ${yearStr}`;
  }, []);

  // Check if a deal has overdue activities (undone activities from previous dates)
  const hasOverdueActivities = useCallback((dealId: number): boolean => {
    return activityIndicatorsByDealId.get(dealId)?.overdue ?? false;
  }, [activityIndicatorsByDealId]);

  // Check if a deal has activities scheduled for today
  const hasTodayActivities = useCallback((dealId: number): boolean => {
    return activityIndicatorsByDealId.get(dealId)?.today ?? false;
  }, [activityIndicatorsByDealId]);

  // Check if a deal has ONLY future activities (all undone activities are in the future, not today or past)
  const hasFutureActivities = useCallback((dealId: number): boolean => {
    return activityIndicatorsByDealId.get(dealId)?.futureOnly ?? false;
  }, [activityIndicatorsByDealId]);

  // Map frontend field names to backend field names
  // According to the API docs examples, backend accepts prefixed field names like "deal.status", "deal.name"
  // However, some fields may need special handling (e.g., pipeline name -> pipelineId)
  // Note: Backend seems to have a bug where it incorrectly treats "deal.source" as a date field
  // We'll map it to just "source" to work around this issue
  const mapFieldToBackend = useCallback((frontendField: string): string => {
    // Special case: deal.pipeline should map to pipelineId, but we need the ID, not the name
    // This will be handled when converting the value
    if (frontendField === 'deal.pipeline') {
      return 'pipelineId';
    }
    
    // Special case: deal.owner should map to managerId
    if (frontendField === 'deal.owner') {
      return 'managerId';
    }
    
    // Special case: person.owner should map to managerId  
    if (frontendField === 'person.owner') {
      return 'managerId';
    }
    
    // Workaround for backend bug: backend incorrectly treats "deal.source" as a date field
    // Map to "source" without prefix to avoid this issue
    if (frontendField === 'deal.source') {
      return 'source';
    }
    
    // For all other fields, keep the prefixed format as shown in documentation examples
    // The backend appears to accept: deal.name, deal.status, deal.eventDate, etc.
    return frontendField;
  }, []);

  // Helper function to convert field values (e.g., names to IDs, date formatting)
  const normalizeConditionValue = useCallback((field: string, value: string): string => {
    if (!value) return value;
    
    // Convert pipeline name to pipelineId
    if (field === 'deal.pipeline') {
      const pipeline = pipelines.find(p => p.name === value);
      if (pipeline && pipeline.id) {
        return pipeline.id.toString();
      }
      // If not found, return original value (backend validation will catch it)
      return value;
    }
    
    // Convert owner/manager name to managerId
    if (field === 'deal.owner' || field === 'person.owner') {
      const manager = managers.find(m => (m.displayName || m.email) === value);
      if (manager && manager.id) {
        return manager.id.toString();
      }
      // If not found, return original value
      return value;
    }
    
    // Convert organization name to organizationId
    if (field === 'deal.organization' || field === 'person.organization') {
      const org = organizations.find(o => o.name === value);
      if (org && org.id) {
        return org.id.toString();
      }
      // If not found, return original value
      return value;
    }
    
    // Explicitly handle non-date string fields to ensure they're not treated as dates
    // These are categorical/string fields that should never be formatted as dates
    const stringFields = [
      'deal.name', 'deal.value', 'deal.status', 'deal.source', 'deal.subSource', 
      'deal.stage', 'deal.venue',
      'person.name', 'person.phone', 'person.email', 'person.instagramId', 
      'person.label', 'person.source', 'person.venue',
      'activity.subject', 'activity.category', 'activity.status', 'activity.callType', 'activity.priority'
    ];
    if (stringFields.includes(field)) {
      // Return as-is for string fields - no date formatting
      return value;
    }
    
    // For date fields, ensure proper formatting if needed
    const dateFields = ['deal.eventDate', 'deal.createdAt', 'deal.updatedAt',
                        'person.leadDate', 'person.eventDate', 'activity.dueDate', 'activity.date'];
    if (dateFields.includes(field)) {
      // Date fields - ensure YYYY-MM-DD format for deals, DD/MM/YYYY for persons/activities
      if (value.includes('-')) {
        // Already in date format, return as is
        return value;
      }
      // If not in date format, return as-is (might be invalid, but let backend validate)
      return value;
    }
    
    // For any other fields, return as-is
    return value;
  }, [pipelines, managers, organizations]);

  // Convert FilterCondition to backend format
  const toBackendConditions = useCallback((conditions: FilterCondition[]): Array<{ field: string; operator: string; value: string }> => {
    return conditions
      .filter(condition => condition.field && condition.value)
      .map(condition => {
        const backendField = mapFieldToBackend(condition.field);
        return {
          field: backendField,
          operator: condition.operator,
          value: normalizeConditionValue(condition.field, condition.value),
        };
      });
  }, [mapFieldToBackend, normalizeConditionValue]);

  // Load saved filters from database
  const loadSavedFilters = useCallback(async () => {
    // Helper function to map backend field names back to frontend field names
    const mapBackendToFrontend = (backendField: string): string => {
      // Reverse mapping of mapFieldToBackend
      if (backendField === 'pipelineId') return 'deal.pipeline';
      if (backendField === 'managerId') return 'deal.owner';
      if (backendField === 'source') return 'deal.source'; // Backend stores as "source", frontend expects "deal.source"
      // For all other fields, check if they already have the prefix
      if (backendField.startsWith('deal.') || backendField.startsWith('person.')) {
        return backendField;
      }
      // If no prefix, assume it's a deal field
      return `deal.${backendField}`;
    };
    try {
      const filters = await customFiltersApi.listCustomFilters('deals');
      // Convert backend format to FilterCondition format
      const convertedFilters = filters.map(filter => ({
        name: filter.name,
        conditions: filter.conditions.map(cond => ({
          id: `${cond.field}-${cond.operator}-${cond.value}`,
          field: mapBackendToFrontend(cond.field), // Convert backend field name to frontend format
          operator: cond.operator,
          value: cond.value,
        })) as FilterCondition[],
      }));
      setSavedFilters(convertedFilters);
    } catch (error) {
      console.error('Failed to load saved filters:', error);
      // Fallback to localStorage if API fails
      try {
        const stored = localStorage.getItem('deals-custom-filters');
        if (stored) {
          const filters = JSON.parse(stored);
          setSavedFilters(filters);
        }
      } catch (localError) {
        console.error('Failed to load filters from localStorage:', localError);
      }
    }
  }, []);

  // Apply filter conditions to deals
  const applyFilterConditions = useCallback((allConditions: FilterCondition[], anyConditions: FilterCondition[]) => {
    setCustomFilterAllConditions(allConditions);
    setCustomFilterAnyConditions(anyConditions);
    // The filtering will be applied in the filteredDeals useMemo
  }, []);

  // Handle save filter
  const handleSaveFilter = useCallback(async (allConditions: FilterCondition[], anyConditions: FilterCondition[], filterName: string, _visibility?: string) => {
    // Combine all and any conditions for backend
    const allConditionsPayload = toBackendConditions(allConditions);
    const anyConditionsPayload = toBackendConditions(anyConditions);
    const payload = [...allConditionsPayload, ...anyConditionsPayload];
    
    if (payload.length === 0) return;

    try {
      await customFiltersApi.saveCustomFilter('deals', filterName, payload);
      setActiveFilterName(filterName);
      applyFilterConditions(allConditions, anyConditions);
      // Reload saved filters to include the new one
      await loadSavedFilters();
    } catch (error: any) {
      console.error('Failed to save custom filter:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Unknown error';
      console.error('Error details:', {
        status: error?.response?.status,
        data: error?.response?.data,
        payload: payload,
      });
      alert(`Failed to save filter: ${errorMessage}. Please check the console for details.`);
    }
  }, [toBackendConditions, applyFilterConditions, loadSavedFilters]);

  // Handle select/deselect saved filter (click again to deselect without deleting)
  const handleSelectSavedFilter = useCallback((filter: { name: string; conditions: FilterCondition[] }) => {
    if (activeFilterName === filter.name) {
      setActiveFilterName(null);
      applyFilterConditions([], []);
      setIsFilterDropdownOpen(false);
      return;
    }
    setActiveFilterName(filter.name);
    // For saved filters, we don't have separate all/any conditions, so treat all as "all" conditions
    applyFilterConditions(filter.conditions, []);
    setIsFilterDropdownOpen(false);
  }, [activeFilterName, applyFilterConditions]);

  // Handle delete filter
  const handleDeleteFilter = useCallback(async (filterName: string) => {
    if (!confirm(`Are you sure you want to delete the filter "${filterName}"?`)) {
      return;
    }

    try {
      // Verify the filter exists in the current list before attempting deletion
      const filterExists = savedFilters.some(f => f.name === filterName);
      if (!filterExists) {
        console.warn(`Filter "${filterName}" not found in current filter list. Attempting deletion anyway...`);
      }

      await customFiltersApi.deleteCustomFilter('deals', filterName);
      
      // If the deleted filter was active, clear it
      if (activeFilterName === filterName) {
        setActiveFilterName(null);
        setCustomFilterAllConditions([]);
        setCustomFilterAnyConditions([]);
        // Reset filters - reload deals without custom filter
        // Note: loadDeals will be called via useEffect when filters change
      }
      
      // Reload saved filters to reflect the deletion
      await loadSavedFilters();
    } catch (error: any) {
      console.error('Failed to delete filter:', error);
      const errorMessage = error?.message || error?.response?.data?.message || 'Unknown error';
      const status = error?.response?.status;
      const errorDetails = error?.details || {};
      
      // Log detailed error information
      console.error('Delete filter error details:', {
        filterName,
        trimmedName: filterName.trim(),
        encodedName: encodeURIComponent(filterName.trim()),
        status,
        errorMessage,
        response: error?.response?.data,
        url: error?.config?.url || errorDetails.url,
        fullUrl: errorDetails.fullUrl,
        availableFilters: savedFilters.map(f => f.name),
      });
      
      // Provide more specific error message
      if (status === 404) {
        const availableFilterNames = savedFilters.map(f => `"${f.name}"`).join(', ');
        alert(
          `Filter "${filterName}" not found on the server. ` +
          `It may have already been deleted, or the name doesn't match exactly. ` +
          `Available filters: ${availableFilterNames || 'none'}. ` +
          `Please refresh the page and try again.`
        );
        // Reload filters in case there's a mismatch
        await loadSavedFilters();
      } else if (status === 401 || status === 403) {
        alert('You do not have permission to delete this filter.');
      } else {
        alert(`Failed to delete filter: ${errorMessage}. Please check the console for details.`);
      }
    }
  }, [activeFilterName, loadSavedFilters, savedFilters]);

  // Load saved filters on mount
  useEffect(() => {
    loadSavedFilters();
  }, [loadSavedFilters]);

  // Comprehensive field list for Deal, Person, and Activity
  const availableFilterFields = useMemo(() => {
    const dealFields = [
      { value: 'deal.name', label: 'Deal Name', type: 'text' as const },
      { value: 'deal.value', label: 'Deal Value', type: 'text' as const },
      { value: 'deal.status', label: 'Deal Status', type: 'select' as const },
      { value: 'deal.source', label: 'Deal Source', type: 'select' as const },
      { value: 'deal.subSource', label: 'Deal Sub Source', type: 'select' as const },
      { value: 'deal.stage', label: 'Deal Stage', type: 'select' as const },
      { value: 'deal.venue', label: 'Deal Venue', type: 'text' as const },
      { value: 'deal.eventDate', label: 'Deal Event Date', type: 'date' as const },
      { value: 'deal.createdAt', label: 'Deal Created', type: 'date' as const },
    ];

    const personFields = [
      { value: 'person.name', label: 'Person Name', type: 'text' as const },
      { value: 'person.phone', label: 'Phone Number', type: 'text' as const },
      { value: 'person.instagramId', label: 'Instagram', type: 'text' as const },
    ];

    return [...dealFields, ...personFields];
  }, []);

  // Field options for select fields
  const fieldOptions = useMemo(() => {
    const options: Record<string, string[]> = {
      'deal.status': ['IN_PROGRESS', 'WON', 'LOST'],
      'deal.source': DEAL_SOURCE_OPTIONS.map(opt => opt.value),
      'deal.subSource': DEAL_SUB_SOURCE_OPTIONS.map(opt => opt.value),
      'deal.stage': pipelines.flatMap(p => p.stages?.map(s => s.name || '') || []).filter(Boolean),
    };
    return options;
  }, [pipelines]);

  // Ref to prevent concurrent API calls
  const isLoadingDealsRef = useRef(false);
  // Monotonic request id so we can ignore stale responses when filters change quickly
  const loadDealsRequestIdRef = useRef(0);
  // Ref to track if we're currently appending deals (pagination mode)
  const isAppendingDealsRef = useRef(false);
  // Latest checkAndMoveDeals — used after pagination append (effects skip while appending)
  const checkAndMoveDealsRef = useRef<() => Promise<void>>(async () => {});
  // Ref to track which page is currently being loaded to prevent duplicate calls
  const loadingPageRef = useRef<number | null>(null);

  const loadDeals = useCallback(async (preserveDealId?: number | null, append: boolean = false, page: number = 0, pipelineIdOverride?: number | null) => {
    // Use pipelineIdOverride if provided, otherwise use current selectedPipelineId
    // This ensures we always use the latest pipeline ID when called from effects
    const currentPipelineId = pipelineIdOverride !== undefined ? pipelineIdOverride : selectedPipelineId;
    
    // If filters change while a previous request is in-flight, we DO want to start the new request immediately.
    // We use a request id to ensure only the latest response updates state.
    const requestId = append ? null : ++loadDealsRequestIdRef.current;
    
    // If appending, use loadingMoreDeals state instead
    if (append) {
      // Check if we're already loading this specific page
      if (loadingPageRef.current === page) {
        console.log(`[loadDeals] Already loading page ${page}, skipping duplicate call`);
        return;
      }
      if (loadingMoreDeals) {
        console.log('[loadDeals] Already loading more deals, skipping');
        return;
      }
      isAppendingDealsRef.current = true; // Mark that we're appending
      loadingPageRef.current = page; // Track which page we're loading
      setLoadingMoreDeals(true);
    } else {
      isAppendingDealsRef.current = false; // Not appending
      isLoadingDealsRef.current = true;
      setLoading(true);
    }
    
    try {
      // Build filter parameters for API call
      const apiParams: Parameters<typeof dealsApi.list>[0] = {
        sort: sortField,
        direction: sortDirection,
        limit: DEALS_PER_PAGE,
        offset: page * DEALS_PER_PAGE,
      };
      const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
      const currentUserIsSales = isSalesRole(userRole || currentUserProfile?.role);
      let enforceLoggedInSalesOwner = false;
      
      // Add pipeline filter if selected (validate it's a valid number)
      // Use currentPipelineId to ensure we use the latest value
      if (currentPipelineId !== null && currentPipelineId !== undefined) {
        const pipelineIdNum = typeof currentPipelineId === 'number' 
          ? currentPipelineId 
          : Number(currentPipelineId);
        
        if (!isNaN(pipelineIdNum) && isFinite(pipelineIdNum) && pipelineIdNum > 0) {
          apiParams.pipelineId = pipelineIdNum;
          enforceLoggedInSalesOwner =
            currentUserIsSales &&
            viewerDealUserId != null &&
            CONTACT_MADE_OWNER_PIPELINE_IDS.has(pipelineIdNum);
          if (enforceLoggedInSalesOwner && viewerDealUserId != null) {
            apiParams.managerId = viewerDealUserId;
          }
          if (
            shouldIncludePresalesHandedOffMirrors(
              currentUserProfile,
              viewerDealUserId,
              pipelineIdNum,
            )
          ) {
            // Optional on newer backends (they include downstream deals by default); kept for older APIs.
            apiParams.includeHandedOffForPreviousPresalesOwner = true;
          }
        } else {
          // Log warning if invalid pipelineId detected
          console.warn('Invalid pipelineId detected, skipping API filter:', currentPipelineId);
        }
      }
      
      // Status is filtered client-side to support mixed RM service outcomes
      // (same deal can belong to both Won and Lost views).
      
      // Add organization filter
      if (filterOrganization !== null) {
        apiParams.organizationId = filterOrganization;
      }
      
      // Don't send categoryId to API - filter client-side instead
      // This is because deals might not have categoryId set directly and rely on pipeline.category
      // Client-side filtering in filteredDeals handles both deal.categoryId and pipeline.category
      
      if (
        !enforceLoggedInSalesOwner &&
        filterManager !== null &&
        !isBrideStylePresalesPipelineId(currentPipelineId)
      ) {
        apiParams.managerId = filterManager;
      }
      
      // Add date range filter
      if (dateRange.start && dateRange.end) {
        apiParams.dateFrom = dateRange.start;
        apiParams.dateTo = dateRange.end;
      }
      
      // Add search query filter
      if (searchQuery.trim()) {
        apiParams.search = searchQuery.trim();
      }
      
      // Add source filter
      if (filterSource) {
        apiParams.source = filterSource;
      }

      const shouldLoadStageWise =
        viewMode === 'pipeline' &&
        currentPipelineId !== null &&
        currentPipelineId !== undefined &&
        Number.isFinite(Number(currentPipelineId)) &&
        Number(currentPipelineId) > 0;

      const response = shouldLoadStageWise
        ? await (async () => {
            const pipelineIdNum = Number(currentPipelineId);
            const pipelineForLoad =
              pipelines.find((p) => p.id === pipelineIdNum) ?? null;
            const omitDealLevelStatusOnApi =
              filterStatus !== 'all' && dealsPageUsesServiceLevelStatusFiltering(pipelineForLoad);

            const stageTotalsParams: Parameters<typeof dealsApi.getStageTotals>[0] = {
              pipelineId: pipelineIdNum,
            };
            const stageTotalsOwnerId =
              currentUserIsSales && CONTACT_MADE_OWNER_PIPELINE_IDS.has(pipelineIdNum)
                ? viewerDealUserId
                : undefined;

            if (filterStatus !== 'all') {
              stageTotalsParams.status = omitDealLevelStatusOnApi ? 'all' : filterStatus;
            }
            if (filterOrganization !== null) {
              stageTotalsParams.organizationId = filterOrganization;
            }
            if (stageTotalsOwnerId != null) {
              stageTotalsParams.managerId = stageTotalsOwnerId;
            } else if (filterManager !== null && !isBrideStylePresalesPipelineId(pipelineIdNum)) {
              stageTotalsParams.managerId = filterManager;
            }
            if (dateRange.start && dateRange.end) {
              stageTotalsParams.dateFrom = dateRange.start;
              stageTotalsParams.dateTo = dateRange.end;
            }
            if (searchQuery.trim()) {
              stageTotalsParams.search = searchQuery.trim();
            }
            if (filterSource) {
              stageTotalsParams.source = filterSource;
            }

            const stageTotalsResponse = await dealsApi.getStageTotals(stageTotalsParams);
            if (!append && requestId !== loadDealsRequestIdRef.current) {
              return { deals: [], totalCount: 0, persons: [], activities: [] };
            }

            const totalsMap = new Map<number | 'unassigned', { total: number; count: number }>();
            stageTotalsResponse.stageTotals.forEach((stageTotal) => {
              totalsMap.set(stageTotal.stageId, {
                total: stageTotal.totalValue,
                count: stageTotal.dealCount,
              });
            });
            totalsMap.set('unassigned', {
              total: stageTotalsResponse.unassigned.totalValue,
              count: stageTotalsResponse.unassigned.dealCount,
            });
            setApiStageTotals(totalsMap);

            const offset = page * DEALS_PER_PAGE;
            const stagesToFetch = stageTotalsResponse.stageTotals.filter(
              (stageTotal) => stageTotal.dealCount > offset,
            );

            if (stagesToFetch.length === 0) {
              return {
                deals: [],
                totalCount:
                  stageTotalsResponse.stageTotals.reduce((sum, stageTotal) => sum + stageTotal.dealCount, 0) +
                  stageTotalsResponse.unassigned.dealCount,
                persons: [],
                activities: [],
                hasMoreStageDeals: false,
              };
            }

            const baseStageParams: Parameters<typeof dealsApi.list>[0] = {
              ...apiParams,
              pipelineId: pipelineIdNum,
              limit: DEALS_PER_PAGE,
              offset,
            };
            if (filterStatus !== 'all') {
              baseStageParams.status = omitDealLevelStatusOnApi ? 'all' : filterStatus;
            }

            const stageResponses = await Promise.all(
              stagesToFetch.map((stageTotal) =>
                dealsApi.list({
                  ...baseStageParams,
                  stageId: stageTotal.stageId,
                }),
              ),
            );

            return {
              deals: stageResponses.flatMap((stageResponse) => stageResponse.deals),
              totalCount:
                stageTotalsResponse.stageTotals.reduce((sum, stageTotal) => sum + stageTotal.dealCount, 0) +
                stageTotalsResponse.unassigned.dealCount,
              persons: stageResponses.flatMap((stageResponse) => stageResponse.persons || []),
              activities: stageResponses.flatMap((stageResponse) => stageResponse.activities || []),
              hasMoreStageDeals: stageTotalsResponse.stageTotals.some(
                (stageTotal) => stageTotal.dealCount > offset + DEALS_PER_PAGE,
              ),
            };
          })()
        : await dealsApi.list(apiParams);
      // If a newer non-append request started while we awaited, ignore this stale response
      if (!append && requestId !== loadDealsRequestIdRef.current) {
        if (import.meta.env.DEV) {
          console.log('[loadDeals] Stale response ignored', { requestId, latest: loadDealsRequestIdRef.current });
        }
        return;
      }
      const newDeals = response.deals;
      const fetchedDealsCount = newDeals.length;
      const totalCount = response.totalCount;
      const newPersons = response.persons || [];
      const newActivities = response.activities || [];
      const hasMoreStageDeals =
        shouldLoadStageWise && 'hasMoreStageDeals' in response
          ? Boolean(response.hasMoreStageDeals)
          : null;

      // Handed-off mirror deals: included in the same list when `includeHandedOffForPreviousPresalesOwner` is set on apiParams (see above).
      
      // When appending, only update deals array and pagination - skip other state updates to avoid full page reload
      if (append) {
        // Mark this page as loaded immediately (state updates below may be deferred)
        maxLoadedPageRef.current = Math.max(maxLoadedPageRef.current, page);
        // Use startTransition to mark this as a non-urgent update
        // This prevents React from blocking the UI and allows it to batch updates efficiently
        // React will prioritize keeping the UI responsive over immediately showing the new deals
        startTransition(() => {
          // Just append the new deals - minimal state update
          // Prevent duplicates by checking if deal ID already exists
          setDeals(prev => {
            const existingIds = new Set(prev.map(d => d.id));
            const uniqueNewDeals = newDeals.filter(d => !existingIds.has(d.id));
            const updated = [...prev, ...uniqueNewDeals];
            // Update pagination state based on updated deals
            const nextOffset = page * DEALS_PER_PAGE + fetchedDealsCount;
            // If backend returns repeated rows for later offsets (common with unstable sort fields),
            // stop paginating once a page contributes no new unique deals.
            const noProgress = uniqueNewDeals.length === 0;
            const reachedOffsetEnd = nextOffset >= totalCount;
            setHasMoreDeals(
              hasMoreStageDeals !== null
                ? hasMoreStageDeals && !noProgress
                : !(reachedOffsetEnd || noProgress),
            );
            setCurrentPage(page);
            setTotalDealsCount(totalCount);
            return updated;
          });
          
          // Merge persons (avoid duplicates by ID)
          setPersons(prev => {
            const personMap = new Map(prev.map(p => [p.id, p]));
            newPersons.forEach(p => personMap.set(p.id, p));
            return Array.from(personMap.values());
          });
          
          // Merge activities and update activitiesByDealId
          setActivitiesByDealId(prev => {
            const activityMap = new Map<number, Activity[]>();
            // Get all activities from previous state and new activities
            const allActivities = [...(prev ? Array.from(prev.values()).flat() : []), ...newActivities];
            // Remove duplicates by activity ID
            const uniqueActivities = Array.from(
              new Map(allActivities.map(a => [a.id, a])).values()
            );
            uniqueActivities.forEach(activity => {
              if (activity.dealId) {
                if (!activityMap.has(activity.dealId)) {
                  activityMap.set(activity.dealId, []);
                }
                activityMap.get(activity.dealId)!.push(activity);
              }
            });
            return activityMap;
          });
        });
        setError(null);
        // Skip selectedDealIds, selectedDeal when appending
      } else {
        // If a newer non-append request started while we were working, don't commit state
        if (requestId !== loadDealsRequestIdRef.current) {
          return;
        }
        // Full state update for initial load
        maxLoadedPageRef.current = page;
        setDeals(newDeals);
        setTotalDealsCount(totalCount);
        setCurrentPage(page);
        const nextOffset = page * DEALS_PER_PAGE + fetchedDealsCount;
        setHasMoreDeals(hasMoreStageDeals !== null ? hasMoreStageDeals : nextOffset < totalCount);
        
        // Update selected deal IDs
        setSelectedDealIds((prev) => {
          if (prev.size === 0) return prev;
          const next = new Set<number>();
          newDeals.forEach((deal) => {
            if (prev.has(deal.id)) {
              next.add(deal.id);
            }
          });
          return next;
        });
        
        // Update selected deal
        if (preserveDealId) {
          const match = newDeals.find((deal) => deal.id === preserveDealId) ?? null;
          setSelectedDeal(match);
        } else if (!preserveDealId) {
          setSelectedDeal((prev) => {
            if (!prev) {
              return null;
            }
            const match = newDeals.find((deal) => deal.id === prev.id) ?? null;
            return match;
          });
        }
        // Set persons from response (initial load)
        setPersons(newPersons);
        
        // Set activities from response and update activitiesByDealId (initial load)
        setActivitiesByDealId(() => {
          const activityMap = new Map<number, Activity[]>();
          // Get all activities from new response
          const allActivities = newActivities;
          // Remove duplicates by activity ID
          const uniqueActivities = Array.from(
            new Map(allActivities.map(a => [a.id, a])).values()
          );
          uniqueActivities.forEach(activity => {
            if (activity.dealId) {
              if (!activityMap.has(activity.dealId)) {
                activityMap.set(activity.dealId, []);
              }
              activityMap.get(activity.dealId)!.push(activity);
            }
          });
          return activityMap;
        });
        
        setError(null);
      }
    } catch (err: any) {
      // Ignore errors from stale requests (a newer request has superseded it)
      if (!append && requestId !== loadDealsRequestIdRef.current) {
        return;
      }
      const message = err?.response?.data?.message || err?.message || 'Failed to load deals.';
      setError(message);
    } finally {
      if (append) {
        setLoadingMoreDeals(false);
        loadingPageRef.current = null; // Clear the loading page ref
        // Reset the append flag once pagination state has been updated.
        // Avoid calling checkAndMoveDeals here to prevent recursive reload loops
        // that can trigger "Maximum update depth exceeded" and break infinite scroll.
        isAppendingDealsRef.current = false;
      } else {
        // Only the latest non-append request should flip loading flags off
        if (requestId === loadDealsRequestIdRef.current) {
          setLoading(false);
          isLoadingDealsRef.current = false;
        }
      }
    }
  }, [
    sortField,
    sortDirection,
    selectedPipelineId,
    filterStatus,
    filterOrganization,
    filterCategory,
    filterManager,
    filterSource,
    dateRange,
    searchQuery,
    categoryOptions,
    viewMode,
    currentUserProfile,
    storedUserId,
    userRole,
    pipelines,
  ]);

  // Load stage totals from API (accurate totals for all deals, not just loaded ones)
  const loadStageTotalsRequestIdRef = useRef(0);
  const loadStageTotals = useCallback(async (pipelineIdOverride?: number | null) => {
    const currentPipelineId = pipelineIdOverride !== undefined ? pipelineIdOverride : selectedPipelineId;

    // Only load if we have a selected pipeline
    if (!currentPipelineId) {
      setApiStageTotals(new Map());
      return;
    }

    const requestId = ++loadStageTotalsRequestIdRef.current;
    setLoadingStageTotals(true);
    setStageTotalsError(null);

    try {
      // Build filter parameters (same as loadDeals, but without pagination/sort)
      const apiParams: Parameters<typeof dealsApi.getStageTotals>[0] = {
        pipelineId: currentPipelineId,
      };

      const pipelineIdNum = Number(currentPipelineId);
      const pipelineRow = Number.isFinite(pipelineIdNum)
        ? pipelines.find((p) => p.id === pipelineIdNum) ?? null
        : null;
      const omitDealLevelStatusOnApi =
        filterStatus !== 'all' && dealsPageUsesServiceLevelStatusFiltering(pipelineRow);
      const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
      const enforceLoggedInSalesOwner =
        isSalesRole(userRole || currentUserProfile?.role) &&
        viewerDealUserId != null &&
        CONTACT_MADE_OWNER_PIPELINE_IDS.has(pipelineIdNum);

      // Add status filter
      if (filterStatus !== 'all') {
        apiParams.status = omitDealLevelStatusOnApi ? 'all' : filterStatus;
      }

      // Add organization filter
      if (filterOrganization !== null) {
        apiParams.organizationId = filterOrganization;
      }

      // Note: categoryId filter is handled client-side in deals list, but for stage totals
      // we should send it to backend if the backend supports it
      // For now, we'll rely on backend filtering if categoryId is available on deals
      // The backend should handle category filtering based on deal.categoryId or pipeline.category

      // Add manager filter
      if (enforceLoggedInSalesOwner && viewerDealUserId != null) {
        apiParams.managerId = viewerDealUserId;
      } else if (filterManager !== null && !isBrideStylePresalesPipelineId(currentPipelineId)) {
        apiParams.managerId = filterManager;
      }

      // Add date range filter
      if (dateRange.start && dateRange.end) {
        apiParams.dateFrom = dateRange.start;
        apiParams.dateTo = dateRange.end;
      }

      // Add search query filter
      if (searchQuery.trim()) {
        apiParams.search = searchQuery.trim();
      }

      // Add source filter
      if (filterSource) {
        apiParams.source = filterSource;
      }

      const response = await dealsApi.getStageTotals(apiParams);
      // Ignore stale responses (pipeline/filters changed while awaiting)
      if (requestId !== loadStageTotalsRequestIdRef.current) {
        return;
      }

      // Convert API response to Map format for consistency with existing code
      const totalsMap = new Map<number | 'unassigned', { total: number; count: number }>();
      
      // Add stage totals
      response.stageTotals.forEach(stageTotal => {
        totalsMap.set(stageTotal.stageId, {
          total: stageTotal.totalValue,
          count: stageTotal.dealCount,
        });
      });

      // Add unassigned totals
      totalsMap.set('unassigned', {
        total: response.unassigned.totalValue,
        count: response.unassigned.dealCount,
      });

      setApiStageTotals(totalsMap);
    } catch (err: any) {
      // Ignore errors from stale requests
      if (requestId !== loadStageTotalsRequestIdRef.current) {
        return;
      }
      if (err?.response?.status === 404) {
        setApiStageTotals(new Map());
        setStageTotalsError(null);
      } else {
        const message = err?.response?.data?.message || err?.message || 'Failed to load stage totals.';
        setStageTotalsError(message);
        console.error('Failed to load stage totals:', err);
        // Don't clear existing totals on error - keep showing previous totals
      }
    } finally {
      if (requestId === loadStageTotalsRequestIdRef.current) {
        setLoadingStageTotals(false);
      }
    }
  }, [
    selectedPipelineId,
    filterStatus,
    filterOrganization,
    filterManager,
    dateRange,
    searchQuery,
    filterSource,
    currentUserProfile,
    storedUserId,
    userRole,
    pipelines,
  ]);

  // Track previous pipeline ID to detect pipeline changes
  // Initialize with the same value as selectedPipelineId to avoid false change detection on mount
  const getInitialPipelineId = (): number | null => {
    const saved = localStorage.getItem('selectedPipelineId');
    if (!saved) return null;
    const parsed = Number(saved);
    // Validate that it's a valid number and not NaN
    return !isNaN(parsed) && isFinite(parsed) ? parsed : null;
  };
  const prevPipelineIdRef = useRef<number | null>(getInitialPipelineId());

  // Track if this is the initial mount
  const isInitialMountRef = useRef(true);

  // Track whether we've already triggered a navigation-based reload while on the Deals page
  // This prevents an infinite loop when the API legitimately returns zero deals for the current filters
  const hasNavigationReloadedRef = useRef(false);
  
  // Use refs to track previous values and prevent unnecessary reloads
  const prevFiltersRef = useRef({
    selectedPipelineId,
    filterStatus,
    filterOrganization,
    filterCategory,
    filterManager,
    filterDealOwner,
    dateRangeStart: dateRange.start,
    dateRangeEnd: dateRange.end,
    searchQuery,
    sortField,
    sortDirection,
    categoryOptionsLength: categoryOptions.length,
    presalesHandoffProfileKey: presalesHandoffProfileKey(currentUserProfile),
  });

  // Consolidated effect: Load deals when filters, sort, or initial mount
  useEffect(() => {
    // If category filter is active, we need categoryOptions to be loaded to properly filter
    const categoryFilterReady = filterCategory === null || categoryOptions.length > 0;
    
    // CRITICAL: Wait for pipelines to be loaded from API before using selectedPipelineId
    // This prevents calling API with an invalid pipelineId (e.g., from previous user's localStorage)
    if (pipelines.length === 0) {
      console.log('[Load deals effect] Waiting for pipelines to load before using selectedPipelineId');
      return;
    }

    // The initial deals query depends on the current user's TBS profile to decide
    // whether presales downstream handoff data should be requested.
    if (!currentUserProfileLoaded) {
      console.log('[Load deals effect] Waiting for current user profile before loading deals');
      return;
    }
    
    // CRITICAL: Don't load deals if no pipeline is selected - wait for auto-selection
    // This prevents API calls without pipelineId parameter
    if (selectedPipelineId === null) {
      console.log('[Load deals effect] No pipeline selected yet, waiting for auto-selection before loading deals');
      return;
    }
    
    // Validate selectedPipelineId against loaded pipelines before using it
    const pipelineExists = pipelines.some(p => p.id === selectedPipelineId);
    if (!pipelineExists) {
      console.log(`[Load deals effect] Selected pipeline ${selectedPipelineId} is not accessible, clearing it before loading deals`);
      setSelectedPipelineId(null);
      localStorage.removeItem('selectedPipelineId');
      // Don't load deals yet - wait for pipeline to be auto-selected
      return;
    }
    
    // CRITICAL: If category filter is active, validate that the selected pipeline matches the category
    // This prevents loading deals with the wrong pipeline when category changes
    if (filterCategory !== null && categoryFilterReady) {
      const categoryLabel = categoryLabelById.get(String(filterCategory));
      if (categoryLabel) {
        const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId);
        if (selectedPipeline?.category !== categoryLabel) {
          console.log(`[Load deals effect] Pipeline ${selectedPipelineId} doesn't match category filter ${filterCategory}, waiting for pipeline validation to update it`);
          return; // Don't load deals - wait for pipeline validation to select correct pipeline
        }
      }
    }
    
    // Skip on initial mount if category filter is not ready
    // BUT: If we have a selectedPipelineId and pipelines loaded, don't wait for categories
    // This ensures deals load immediately after pipeline selection, even if categories aren't ready yet
    const isInitialMount = isInitialMountRef.current;
    if (isInitialMount) {
      // Only wait for categories if category filter is actually being used
      // If no category filter is selected, proceed with loading deals
      if (filterCategory !== null && !categoryFilterReady) {
        // Wait for categoryOptions to load only if category filter is active
        console.log('[Load deals effect] Waiting for categoryOptions to load (category filter is active)');
        return;
      }
      isInitialMountRef.current = false;
    }
    
    // Check if any filter actually changed
    const currentFilters = {
      selectedPipelineId,
      filterStatus,
      filterOrganization,
      filterCategory,
      filterManager,
      filterDealOwner,
      dateRangeStart: dateRange.start,
      dateRangeEnd: dateRange.end,
      searchQuery,
      sortField,
      sortDirection,
      categoryOptionsLength: categoryOptions.length,
      presalesHandoffProfileKey: presalesHandoffProfileKey(currentUserProfile),
    };
    
    const hasChanged = 
      prevFiltersRef.current.selectedPipelineId !== currentFilters.selectedPipelineId ||
      prevFiltersRef.current.filterStatus !== currentFilters.filterStatus ||
      prevFiltersRef.current.filterOrganization !== currentFilters.filterOrganization ||
      prevFiltersRef.current.filterCategory !== currentFilters.filterCategory ||
      prevFiltersRef.current.filterManager !== currentFilters.filterManager ||
      prevFiltersRef.current.filterDealOwner !== currentFilters.filterDealOwner ||
      prevFiltersRef.current.dateRangeStart !== currentFilters.dateRangeStart ||
      prevFiltersRef.current.dateRangeEnd !== currentFilters.dateRangeEnd ||
      prevFiltersRef.current.searchQuery !== currentFilters.searchQuery ||
      prevFiltersRef.current.sortField !== currentFilters.sortField ||
      prevFiltersRef.current.sortDirection !== currentFilters.sortDirection ||
      prevFiltersRef.current.categoryOptionsLength !== currentFilters.categoryOptionsLength ||
      prevFiltersRef.current.presalesHandoffProfileKey !== currentFilters.presalesHandoffProfileKey;
    
    // Only reload if categoryOptions are ready AND (it's the initial mount OR something actually changed)
    if (categoryFilterReady && (isInitialMount || hasChanged)) {
      // If pipeline changed, clear deals immediately to avoid showing old deals
      const pipelineChanged = prevFiltersRef.current.selectedPipelineId !== currentFilters.selectedPipelineId;
      if (pipelineChanged) {
        setDeals([]);
        setPersons([]);
        setActivitiesByDealId(new Map());
        setTotalDealsCount(0);
        // Also clear stage totals so we don't show mismatched counts while the new totals load
        setApiStageTotals(new Map());
      }
      
      // Update the refs
      prevFiltersRef.current = currentFilters;
      prevPipelineIdRef.current = selectedPipelineId;
      // Reset pagination when filters change
      setCurrentPage(0);
      maxLoadedPageRef.current = 0;
      setHasMoreDeals(true);
      // Pass the current selectedPipelineId explicitly to ensure we use the latest value
      loadDeals(null, false, 0, selectedPipelineId);
      // Stage-wise pipeline loading fetches totals as part of the same flow.
      if (viewMode !== 'pipeline') {
        loadStageTotals(selectedPipelineId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPipelineId, filterStatus, filterOrganization, filterCategory, filterManager, filterDealOwner, dateRange.start, dateRange.end, searchQuery, sortField, sortDirection, categoryOptions.length, pipelines.length, loadStageTotals, currentUserProfile, currentUserProfileLoaded, viewMode]);

  const hasHandledOpenModal = useRef(false);
  
  // Auto-open modal if coming from QuickAdd or Person page
  useEffect(() => {
    // Don't open modal if it's already open, if we're submitting, or if we just showed success confirmation
    if (isModalOpen || isSubmitting || showSuccessConfirmation) return;
    
    const state = location.state as any;
    const personNameFromState = state?.personName;
    const shouldOpenModal = state?.openModal === true;
    
    // Only proceed if we have openModal in state and haven't handled it yet
    if (shouldOpenModal && !hasHandledOpenModal.current) {
      hasHandledOpenModal.current = true;
      let initialData = { ...initialFormState };
      if (personNameFromState) {
        initialData.personName = personNameFromState;
      }
      
      // Auto-select pipeline, organization, and category based on selectedPipelineId
      if (selectedPipelineId) {
        const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId);
        if (selectedPipeline) {
          initialData.pipelineId = String(selectedPipeline.id);
          // Auto-select the organization from the selected pipeline
          if (selectedPipeline.organization?.id) {
            initialData.organizationId = String(selectedPipeline.organization.id);
          }
          // Auto-select the category from the selected pipeline
          if (selectedPipeline.category && categoryOptions.length > 0) {
            // Find matching category by comparing pipeline category with category label or id
            const matchingCategory = categoryOptions.find(cat => 
              cat.label === selectedPipeline.category || cat.id === selectedPipeline.category
            );
            if (matchingCategory) {
              initialData.categoryId = matchingCategory.id;
            }
          }
          // Auto-select the first stage of the pipeline
          if (selectedPipeline.stages && selectedPipeline.stages.length > 0) {
            const firstStage = selectedPipeline.stages.sort((a, b) => a.order - b.order)[0];
            initialData.stageId = String(firstStage.id);
          }
        }
      } else if (!initialData.pipelineId && pipelines.length > 0) {
      // Auto-select the first pipeline (or RSP if available) if no pipeline is selected
        // Try to find RSP pipeline first
        const rspPipeline = pipelines.find(p => p.name.toLowerCase() === 'rsp');
        if (rspPipeline) {
          initialData.pipelineId = String(rspPipeline.id);
          // Auto-select the organization from RSP pipeline
          if (rspPipeline.organization?.id) {
            initialData.organizationId = String(rspPipeline.organization.id);
          }
          // Auto-select the category from RSP pipeline
          if (rspPipeline.category && categoryOptions.length > 0) {
            const matchingCategory = categoryOptions.find(cat => 
              cat.label === rspPipeline.category || cat.id === rspPipeline.category
            );
            if (matchingCategory) {
              initialData.categoryId = matchingCategory.id;
            }
          }
        } else {
          // Otherwise, select the first pipeline
          initialData.pipelineId = String(pipelines[0].id);
          // Auto-select the organization from the first pipeline
          if (pipelines[0].organization?.id) {
            initialData.organizationId = String(pipelines[0].organization.id);
          }
          // Auto-select the category from the first pipeline
          if (pipelines[0].category && categoryOptions.length > 0) {
            const matchingCategory = categoryOptions.find(cat => 
              cat.label === pipelines[0].category || cat.id === pipelines[0].category
            );
            if (matchingCategory) {
              initialData.categoryId = matchingCategory.id;
            }
          }
        }
      }
      
      setFormData(initialData);
      setIsModalOpen(true);
      // Clear the state after using it using navigate to properly update React Router's location state
      requestAnimationFrame(() => {
        navigate(location.pathname, { replace: true, state: {} });
      });
    }
  }, [location.pathname, location.state, pipelines, categoryOptions, isModalOpen, isSubmitting, selectedPipelineId, showSuccessConfirmation, navigate]);
  
  // Reset the ref when modal is closed and state is cleared
  useEffect(() => {
    if (!isModalOpen) {
      const state = location.state as any;
      if (!state?.openModal && hasHandledOpenModal.current) {
        const timer = setTimeout(() => {
          hasHandledOpenModal.current = false;
        }, 100);
        return () => clearTimeout(timer);
      }
    }
  }, [isModalOpen, location.state]);

  const fetchCategories = async (force = false) => {
    if (categoryLoading) return;
    if (!force && categoriesFetched) return;
    setCategoryLoading(true);
    setCategoryError(null);
    try {
      const categories = await organizationsApi.listCategories();
      const normalized: Array<{ id: string; label: string }> = [];
      categories.forEach((category: OrganizationCategory) => {
        const code = String(category.code ?? '').trim();
        if (code.length === 0) {
          return;
        }
        const label = category.label ?? code;
        if (!normalized.some((option) => option.id === code)) {
          normalized.push({ id: code, label });
        }
      });

      if (normalized.length > 0) {
        setCategoryOptions(normalized);
        setCategoriesFetched(true);
      } else if (force) {
        setCategoryOptions([]);
        setCategoriesFetched(false);
      }
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to load categories.';
      setCategoryError(message);
    } finally {
      setCategoryLoading(false);
    }
  };

  useEffect(() => {
    const fetchReferenceData = async () => {
      let loadedPipelines: Pipeline[] = [];
      try {
        const [orgs, pipelineData] = await Promise.all([
          organizationsApi.list(),
          pipelinesApi.list({ includeStages: true }),
        ]);
        let finalPipelineData = pipelineData;

        // Ensure org 117 pipelines always have a Diversion stage.
        const org117Pipelines = pipelineData.filter((pipeline) => pipeline.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID);
        const pipelinesMissingDiversion = org117Pipelines.filter((pipeline) =>
          !(pipeline.stages || []).some((stage) => stage.name?.toLowerCase().trim() === 'diversion')
        );

        if (pipelinesMissingDiversion.length > 0) {
          try {
            await Promise.all(
              pipelinesMissingDiversion.map(async (pipeline) => {
                const maxOrder = Math.max(...(pipeline.stages || []).map((stage) => stage.order || 0), 0);
                await pipelinesApi.createStage(pipeline.id, {
                  name: 'Diversion',
                  order: maxOrder + 1,
                  active: true,
                });
              })
            );
            finalPipelineData = await pipelinesApi.list({ includeStages: true });
          } catch (stageErr) {
            console.warn('Failed to auto-create Diversion stage for org 117 pipelines:', stageErr);
          }
        }

        loadedPipelines = finalPipelineData;
        setOrganizations(orgs);
        // Backend API already returns only accessible pipelines for the current user
        setPipelines(finalPipelineData);
        
        // Validate that the saved pipeline ID exists in the allowed pipelines from API
        let validPipelineId: number | null = selectedPipelineId;
        if (selectedPipelineId !== null) {
          const pipelineExists = finalPipelineData.some(p => p.id === selectedPipelineId);
          if (!pipelineExists) {
            // If saved pipeline is not in the allowed list, clear the selection
            console.log(`[Pipeline validation] Pipeline ${selectedPipelineId} is not accessible to current user, clearing selection`);
            validPipelineId = null;
            setSelectedPipelineId(null);
            localStorage.removeItem('selectedPipelineId');
          }
        }
        
        // Auto-select first pipeline from allowed pipelines if none is selected
        // This ensures deals API is called immediately after pipelines load
        if (validPipelineId === null && finalPipelineData.length > 0) {
          // Try to find RSP pipeline first, otherwise use the first pipeline
          const rspPipeline = finalPipelineData.find(p => p.name.toLowerCase() === 'rsp');
          const pipelineToSelect = rspPipeline || finalPipelineData[0];
          if (pipelineToSelect) {
            console.log(`[Auto-select] Selecting first accessible pipeline: ${pipelineToSelect.id} (${pipelineToSelect.name})`);
            validPipelineId = pipelineToSelect.id;
            setSelectedPipelineId(pipelineToSelect.id);
            localStorage.setItem('selectedPipelineId', String(pipelineToSelect.id));
          }
        }
      } catch (err) {
        console.error('Failed to load organizations or pipelines', err);
      }

      if (loadedPipelines.length === 0) {
        setLoading(false);
      }

      // Persons are now loaded from deals API response - no need for separate call
      // This significantly improves page load time (was loading 50k persons)

      try {
        const managersData = await personsApi.listOwners();
        setManagers(managersData);
      } catch (err) {
        console.error('Failed to load managers', err);
      }

      try {
        const allUsers = await usersApi.list();
        const usersById = allUsers.reduce<Record<number, User>>((acc, user) => {
          acc[user.id] = user;
          return acc;
        }, {});
        setAllUsersById(usersById);
        // Filter users to only include SALES and PRESALES roles
        const salesAndPresalesUsers = allUsers.filter(user =>
          isSalesRole(user.role) || isPresalesRole(user.role)
        );
        setUsers(salesAndPresalesUsers);
      } catch (err) {
        console.error('Failed to load users', err);
      }

      try {
        const teamsData = await teamsApi.list();
        setTeams(teamsData);
      } catch (err) {
        console.error('Failed to load teams', err);
      }

      try {
        const meId = getStoredUser()?.userId;
        if (meId) {
          const me = await usersApi.getUserById(meId);
          setCurrentUserProfile(me);
        }
      } catch (err) {
        console.warn('Failed to load current user profile', err);
      } finally {
        setCurrentUserProfileLoaded(true);
      }
    };

    fetchReferenceData();
    void fetchCategories(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch pipeline names for diverted deals whose source pipeline is not in current user's pipeline list
  // (e.g. category user viewing deals diverted from another category — otherwise card would show "Pipeline 45" instead of name)
  useEffect(() => {
    const pipelineIds = new Set(pipelines.map(p => p.id));
    const missingIds = [...new Set(
      deals
        .map(d => d.referencedPipelineId)
        .filter((id): id is number => id != null && !pipelineIds.has(id))
    )];
    if (missingIds.length === 0) return;

    let cancelled = false;
    const fetchNames = async () => {
      const next: Record<number, string> = {};
      await Promise.all(
        missingIds.map(async (id) => {
          try {
            const pipeline = await pipelinesApi.get(id);
            if (!cancelled) next[id] = pipeline.name;
          } catch {
            // ignore; card will fallback to "Pipeline {id}"
          }
        })
      );
      if (!cancelled)
        setReferencedPipelineNames(prev => ({ ...prev, ...next }));
    };
    void fetchNames();
    return () => { cancelled = true; };
  }, [deals, pipelines]);

  // Load open (IN_PROGRESS) deals per person for "Active +n" and pipeline names in tooltip
  useEffect(() => {
    if (!ENABLE_PERSON_OPEN_DEALS_STATS) return;
    let cancelled = false;
    const buildPersonOpenDealsInfo = async () => {
      try {
        const limit = 5000;
        const response = await dealsApi.list({ limit, offset: 0, status: 'IN_PROGRESS' });
        if (cancelled) return;
        const personToDeals = new Map<number, number[]>();
        for (const deal of response.deals) {
          if (deal.personId != null && deal.pipelineId != null) {
            if (!personToDeals.has(deal.personId)) {
              personToDeals.set(deal.personId, []);
            }
            personToDeals.get(deal.personId)!.push(deal.pipelineId);
          }
        }
        const record: Record<number, { count: number; pipelineIds: number[] }> = {};
        personToDeals.forEach((pipelineIds, personId) => {
          record[personId] = { count: pipelineIds.length, pipelineIds };
        });
        setPersonOpenDealsInfo(record);
      } catch (err) {
        if (!cancelled) setPersonOpenDealsInfo(null);
      }
    };
    void buildPersonOpenDealsInfo();
    return () => { cancelled = true; };
  }, []);

  // Function to get team manager from pipeline
  const getTeamManagerFromPipeline = useCallback((pipeline: Pipeline): number | null => {
    const pipelineTeamId = pipeline.teamId ?? pipeline.team?.id ?? null;
    if (!pipelineTeamId) return null;
    
    // Find the team in the teams list
    const team = teams.find(t => t.id === pipelineTeamId);
    if (!team || !team.manager) return null;
    
    return team.manager.id;
  }, [teams]);

  const isTbsPipeline = useCallback((pipeline: Pipeline | null | undefined): boolean => {
    if (pipeline?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID) {
      return true;
    }
    const pipelineTeamId = pipeline?.teamId ?? pipeline?.team?.id ?? null;
    if (!pipelineTeamId) return false;
    const team = teams.find((t) => t.id === pipelineTeamId);
    if (!team) return false;

    const linkedUsers = [
      ...(team.manager ? [team.manager] : []),
      ...(team.members || []),
    ];

    return linkedUsers.some((linkedUser) => {
      const fullUser = linkedUser?.id ? allUsersById[linkedUser.id] : undefined;
      const roleUpper = (fullUser?.role || linkedUser?.role || '').toUpperCase();
      const isTbsFlag = fullUser?.isTbsUser === true || ((linkedUser as any)?.isTbsUser === true);
      return isTbsFlag || roleUpper.startsWith('TBS_');
    });
  }, [teams, allUsersById]);

  const getTbsPipelineAssociatedUserId = useCallback((pipeline: Pipeline | null | undefined): number | undefined => {
    if (!pipeline?.id) return undefined;

    const matchedUser = Object.values(allUsersById).find((user) => {
      const roleUpper = (user.role || '').toUpperCase();
      const isTbsUser = user.isTbsUser === true || roleUpper.startsWith('TBS_');
      return isTbsUser && Number(user.tbsDefaultPipelineId) === Number(pipeline.id);
    });

    return matchedUser?.id;
  }, [allUsersById]);

  // Function to create activities when deal is moved to Qualified stage
  const createQualifiedStageActivities = useCallback(async (deal: Deal) => {
    console.log(`[createQualifiedStageActivities] Called for deal ${deal.id}`);

    if (
      !shouldApplyAccelDealStageAutomation(currentUserProfile, {
        profileResolved: currentUserProfileLoaded,
        sessionRole: storedUser?.role ?? null,
      })
    ) {
      return;
    }

    if (!deal.pipelineId) {
      console.warn(`[createQualifiedStageActivities] Deal ${deal.id} has no pipelineId, skipping activity creation`);
      return;
    }

    const pipeline = pipelines.find(p => p.id === deal.pipelineId);
    if (!pipeline) {
      console.warn(`[createQualifiedStageActivities] Pipeline ${deal.pipelineId} not found for deal ${deal.id}, skipping activity creation`);
      return;
    }

    if (isTbsPipeline(pipeline)) {
      return;
    }

    if (isBrideStylePresalesPipelineId(deal.pipelineId)) {
      return;
    }

    // Get user for activity assignment (with fallbacks)
    let assignedUserName = 'Unassigned';
    let assignedUserId: number | null = null;
    
    // Helper function to get user display name
    const getUserDisplayName = (user: User) => {
      const first = (user.firstName || '').trim();
      const last = (user.lastName || '').trim();
      const fullName = [first, last].filter(Boolean).join(' ');
      return fullName || user.email || `User ${user.id}`;
    };
    
    // Helper function to fetch user by ID if not in local array
    const getUserById = async (userId: number): Promise<User | null> => {
      // First try local users array (filtered to SALES/PRESALES)
      let user = users.find(u => u.id === userId);
      if (user) {
        return user;
      }
      
      // If not found, fetch all users and try again
      try {
        console.log(`[createQualifiedStageActivities] User ${userId} not in local array, fetching all users...`);
        const allUsers = await usersApi.list();
        user = allUsers.find(u => u.id === userId);
        if (user) {
          console.log(`[createQualifiedStageActivities] Found user ${userId} in API: ${user.firstName} ${user.lastName}`);
          return user;
        }
      } catch (err) {
        console.error(`[createQualifiedStageActivities] Failed to fetch user ${userId}:`, err);
      }
      
      return null;
    };
    
    // PRIMARY: Try to get team manager from pipeline's team
    const teamManagerId = getTeamManagerFromPipeline(pipeline);
    if (teamManagerId) {
      const teamManager = await getUserById(teamManagerId);
      if (teamManager) {
        assignedUserName = getUserDisplayName(teamManager);
        assignedUserId = teamManager.id;
        console.log(`[createQualifiedStageActivities] Assigned user for activities (team manager): ${assignedUserName} (ID: ${assignedUserId})`);
      } else {
        console.warn(`[createQualifiedStageActivities] Team manager user ${teamManagerId} not found`);
      }
    } else {
      console.warn(`[createQualifiedStageActivities] No team manager found for pipeline ${pipeline.id}`);
    }
    
    // FALLBACK 1: Try to use deal owner if team manager not found
    if (!assignedUserId && deal.ownerId) {
      const dealOwner = await getUserById(deal.ownerId);
      if (dealOwner) {
        assignedUserName = getUserDisplayName(dealOwner);
        assignedUserId = dealOwner.id;
        console.log(`[createQualifiedStageActivities] Assigned user for activities (deal owner fallback): ${assignedUserName} (ID: ${assignedUserId})`);
      } else {
        console.warn(`[createQualifiedStageActivities] Deal owner user ${deal.ownerId} not found`);
      }
    }
    
    // FALLBACK 2: Try to use organization owner if deal owner not found
    if (!assignedUserId && deal.organizationId) {
      const organization = organizations.find(o => o.id === deal.organizationId);
      if (organization && organization.owner && organization.owner.id) {
        const orgOwner = await getUserById(organization.owner.id);
        if (orgOwner) {
          assignedUserName = getUserDisplayName(orgOwner);
          assignedUserId = orgOwner.id;
          console.log(`[createQualifiedStageActivities] Assigned user for activities (organization owner fallback): ${assignedUserName} (ID: ${assignedUserId})`);
        } else {
          console.warn(`[createQualifiedStageActivities] Organization owner user ${organization.owner.id} not found`);
        }
      }
    }
    
    // If still no user assigned, log error
    if (!assignedUserId) {
      console.error(`[createQualifiedStageActivities] CRITICAL: Cannot assign activities for deal ${deal.id} - no team manager, deal owner, or organization owner found. Pipeline: ${pipeline.id}, Team: ${pipeline.teamId}, Deal Owner: ${deal.ownerId}, Organization: ${deal.organizationId}`);
    }


    // Get today's date in DD/MM/YYYY format (matching ActivitiesList filter format)
    const today = new Date();
    const day = String(today.getDate()).padStart(2, '0');
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const year = today.getFullYear();
    const todayStr = `${day}/${month}/${year}`;

    // Get person details for the activities
    // Try to find person in local array first
    let person = persons.find(p => p.id === deal.personId);
    
    // If person not found or missing phone, person should be included in deals API response
    // If still missing, it means the person doesn't exist or deal.personId is invalid
    if ((!person || !person.phone) && deal.personId) {
      console.warn(`[createQualifiedStageActivities] Person ${deal.personId} not found in local state or missing phone. Person should be included in deals API response.`);
    }
    
    const organization = organizations.find(o => o.id === deal.organizationId);

    console.log(`[createQualifiedStageActivities] Person for deal ${deal.id}:`, person ? { id: person.id, name: person.name, phone: person.phone } : 'not found');
    console.log(`[createQualifiedStageActivities] Organization for deal ${deal.id}:`, organization ? { id: organization.id, name: organization.name } : 'not found');

      // Check if activities already exist to avoid duplicates
      let existingActivities: Activity[] = [];
      try {
        const existingActivitiesResponse = await activitiesApi.list({ page: 0, size: 100 });
        existingActivities = (existingActivitiesResponse.content || []).filter((a: Activity) => a.dealId === deal.id);
        const hasMakeFirstCall = existingActivities.some((a: Activity) => a.subject === 'Make first call' && a.dealId === deal.id);
        const hasSendQuotes = existingActivities.some((a: Activity) => a.subject === 'Send Quotes' && a.dealId === deal.id);
        
        if (hasMakeFirstCall && hasSendQuotes) {
          console.log(`[createQualifiedStageActivities] Activities already exist for deal ${deal.id}, skipping creation`);
          return;
        }
        
        console.log(`[createQualifiedStageActivities] Existing activities check: Make first call=${hasMakeFirstCall}, Send Quotes=${hasSendQuotes}`);
      } catch (checkErr) {
        console.warn(`[createQualifiedStageActivities] Failed to check existing activities, proceeding with creation:`, checkErr);
      }

    const resolvedPersonPhone = resolvePersonContactPhone(person);
    const resolvedDealPhone = resolveDealContactPhone(deal);
    const phoneForActivities =
      resolvedPersonPhone.length > 0 ? resolvedPersonPhone : resolvedDealPhone.length > 0 ? resolvedDealPhone : null;

    try {
      // Create "Make first call" activity
      if (!existingActivities.some((a: Activity) => a.subject === 'Make first call' && a.dealId === deal.id)) {
        console.log(`[createQualifiedStageActivities] Creating "Make first call" activity for deal ${deal.id}`);
        const callActivity = await activitiesApi.create({
        subject: 'Make first call',
        type: 'CALL',
        category: 'CALL',
        priority: 'MEDIUM',
        assignedUser: assignedUserName,
        assignedUserId: assignedUserId || undefined,
        date: todayStr,
        dueDate: todayStr,
        personId: deal.personId || null,
        dealId: deal.id,
        organizationId: deal.organizationId || null,
        organization: organization?.name || null,
        phone: phoneForActivities,
        instagramId: person?.instagramId || null,
      });
        console.log(`[createQualifiedStageActivities] ✓ Created "Make first call" activity:`, callActivity);
      } else {
        console.log(`[createQualifiedStageActivities] "Make first call" activity already exists for deal ${deal.id}, skipping`);
      }

      // Create "Send Quotes" activity
      if (!existingActivities.some((a: Activity) => a.subject === 'Send Quotes' && a.dealId === deal.id)) {
        console.log(`[createQualifiedStageActivities] Creating "Send Quotes" activity for deal ${deal.id}`);
        const quotesActivity = await activitiesApi.create({
          subject: 'Send Quotes',
          type: 'ACTIVITY',
          category: 'ACTIVITY',
          priority: 'MEDIUM',
          assignedUser: assignedUserName,
          assignedUserId: assignedUserId || undefined,
          date: todayStr,
          dueDate: todayStr,
          personId: deal.personId || null,
          dealId: deal.id,
          organizationId: deal.organizationId || null,
          organization: organization?.name || null,
          phone: phoneForActivities,
          instagramId: person?.instagramId || null,
        });
        console.log(`[createQualifiedStageActivities] ✓ Created "Send Quotes" activity:`, quotesActivity);
      } else {
        console.log(`[createQualifiedStageActivities] "Send Quotes" activity already exists for deal ${deal.id}, skipping`);
      }

      console.log(`[createQualifiedStageActivities] ✓✓✓ Successfully processed activities for deal ${deal.id} in Qualified stage`);
      // Reload activities to update the warning icon
      await loadActivities();
    } catch (err: any) {
      console.error(`[createQualifiedStageActivities] ❌ Failed to create activities for deal ${deal.id}:`, err);
      console.error('[createQualifiedStageActivities] Error response:', err?.response?.data);
      console.error('[createQualifiedStageActivities] Error message:', err?.message);
    }
  }, [
    pipelines,
    teams,
    persons,
    organizations,
    users,
    getTeamManagerFromPipeline,
    loadActivities,
    currentUserProfile,
    currentUserProfileLoaded,
    storedUser?.role,
    isTbsPipeline,
  ]);

  /** After Prospect owner modal on pipeline 67: one "Make first call" assigned to chosen sales owner. */
  const ensureBridesideProspectMakeFirstCallActivity = useCallback(
    async (deal: Deal, assignedUserId: number, assignedUserDisplayName: string) => {
      if (!isBrideStylePresalesPipelineId(deal.pipelineId) || deal.createdBy === 'BOT') return;

      const person = deal.personId ? persons.find((p) => p.id === deal.personId) : undefined;
      const organization = organizations.find((o) => o.id === deal.organizationId);

      const resolvedPersonPhone = resolvePersonContactPhone(person);
      const resolvedDealPhone = resolveDealContactPhone(deal);
      const phoneForActivity =
        resolvedPersonPhone.length > 0
          ? resolvedPersonPhone
          : resolvedDealPhone.length > 0
            ? resolvedDealPhone
            : null;

      const today = new Date();
      const todayStr = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(
        2,
        '0',
      )}/${today.getFullYear()}`;

      try {
        const existingResponse = await activitiesApi.list({ page: 0, size: 200 });
        const forDeal = (existingResponse.content || []).filter((a) => a.dealId === deal.id);
        if (forDeal.some((a) => (a.subject || '').trim() === BRIDESIDE_MAKE_FIRST_CALL_SUBJECT)) {
          return;
        }
      } catch (e) {
        console.warn('[ensureBridesideProspectMakeFirstCallActivity] Existing activities check failed:', e);
      }

      await activitiesApi.create({
        subject: BRIDESIDE_MAKE_FIRST_CALL_SUBJECT,
        type: 'CALL',
        category: 'CALL',
        priority: 'MEDIUM',
        assignedUser: assignedUserDisplayName.trim() || `User ${assignedUserId}`,
        assignedUserId,
        date: todayStr,
        dueDate: todayStr,
        personId: deal.personId || null,
        dealId: deal.id,
        organizationId: deal.organizationId || null,
        organization: organization?.name || null,
        phone: phoneForActivity,
        instagramId: person?.instagramId ?? null,
      });

      await loadActivities();
    },
    [persons, organizations, loadActivities],
  );

  // Function to check if a deal has incomplete required activities
  const checkIncompleteActivities = useCallback(async (deal: Deal): Promise<boolean> => {
    if (!deal.pipelineId || !deal.stageId) return false;

    const pipeline = pipelines.find(p => p.id === deal.pipelineId);
    if (!pipeline) return false;

    // Check if deal is in "Qualified" stage
    const currentStage = pipeline.stages.find(s => s.id === deal.stageId);
    if (!currentStage) return false;

    const stageName = currentStage.name.toLowerCase().trim();
    const isQualified = stageName === 'qualified';
    
    // Only check for deals in Qualified stage
    if (!isQualified) return false;

    try {
      // First try to get activities from local state (activitiesByDealId)
      let dealActivities = activitiesByDealId.get(deal.id) || [];
      
      // If no activities in state, fetch from API
      if (dealActivities.length === 0) {
        // Fetch activities with a large size to get all activities for this deal
        // Note: We use a large size to reduce pagination needs for most cases
        const activitiesResponse = await activitiesApi.list({ page: 0, size: 1000 });
        const allActivities = activitiesResponse.content || [];
        // Filter activities for this deal
        dealActivities = allActivities.filter(activity => activity.dealId === deal.id);
      }

      // Check for the required activities
      const requiredActivities = ['Make first call', 'Send Quotes'];
      const incompleteActivities = dealActivities.filter(activity => 
        requiredActivities.includes(activity.subject || '') && !activity.done
      );

      return incompleteActivities.length > 0;
    } catch (err) {
      console.error(`Failed to check activities for deal ${deal.id}:`, err);
      // If we can't check, prevent the operation (fail closed) to be safe
      // Returning true will prevent stage movement if we can't verify activities are complete
      return true;
    }
  }, [pipelines, activitiesByDealId]);

  // Monitor person updates and move deals from "Lead In" to "Qualified" when phone is added
  const processingMovesRef = useRef(false);
  const lastPersonsHashRef = useRef<string>('');
  
  // Function to check and move deals
  const checkAndMoveDeals = useCallback(async () => {
    if (!ENABLE_DEALS_AUTO_STAGE_MOVE) return;
    if (
      !shouldApplyAccelDealStageAutomation(currentUserProfile, {
        profileResolved: currentUserProfileLoaded,
        sessionRole: storedUser?.role ?? null,
      })
    ) {
      return;
    }
    if (!deals.length || !pipelines.length || loading) return;
    if (processingMovesRef.current) return; // Prevent concurrent executions

    processingMovesRef.current = true;
    const movedDealsById = new Map<number, Deal>();

    try {
      // Walk loaded deals only (pagination: deals not in this list are not auto-moved here).
      // Phone counts if it is on the linked person OR on the deal row (API often duplicates it).
      for (const deal of deals) {
        if (!deal.pipelineId || !deal.stageId) continue;

        // Only auto-move stage for deals actually in the pipeline the user is viewing
        if (selectedPipelineId !== null && deal.pipelineId !== selectedPipelineId) {
          continue;
        }

        const pipeline = pipelines.find(p => p.id === deal.pipelineId);
        if (!pipeline) continue;

        const currentStage = pipeline.stages.find(s => s.id === deal.stageId);
        if (!currentStage) continue;

        const pipelineIsTbs = isTbsPipeline(pipeline);
        if (!isLeadInStageName(currentStage.name)) continue;

        const person = deal.personId ? persons.find((p) => p.id === deal.personId) : undefined;
        const personPhone = resolvePersonContactPhone(person);
        const dealPhone = resolveDealContactPhone(deal);
        const hasPhone = personPhone.length > 0 || dealPhone.length > 0;

        if (!hasPhone) continue;

        const qualifiedStage = pipeline.stages.find((s) => {
          const sName = s.name.toLowerCase().trim();
          return sName === 'qualified';
        });
        const numberCapturedStage = pipeline.stages.find((s) => {
          const sName = s.name.toLowerCase().trim();
          return sName === 'number captured' || sName === 'number-captured' || sName === 'numbercaptured';
        });
        let targetStage: (typeof pipeline.stages)[number] | undefined;
        let targetLabel: string;
        if (isBrideStylePresalesPipelineId(pipeline.id)) {
          targetStage = findBrideSideNumberReceivedStage(pipeline.stages);
          targetLabel = 'Number Received';
        } else if (pipelineIsTbs) {
          targetStage = numberCapturedStage;
          targetLabel = 'Number Captured';
        } else {
          targetStage = qualifiedStage;
          targetLabel = 'Qualified';
        }

        if (!targetStage || targetStage.id === deal.stageId) continue;

        try {
          console.log(
            `[checkAndMoveDeals] Moving deal ${deal.id} from Lead In to ${targetLabel} (personPhone=${Boolean(personPhone)}, dealPhone=${Boolean(dealPhone)})`,
          );
          const bridesideStage = resolveBridesideStageMoveRequest(deal, { stageId: targetStage.id });
          let updatedDeal = await dealsApi.moveToStage(deal.id, bridesideStage.payload);
          updatedDeal = await rectifyBridesideDealOwnerIfNeeded(
            updatedDeal,
            bridesideStage.preservedOwnerId,
          );
          movedDealsById.set(deal.id, updatedDeal);

          // Activities should only be created when a deal reaches Qualified (excl. TBS + Revaah / The Bride Side).
          if (
            !pipelineIsTbs &&
            !isBrideStylePresalesPipelineId(updatedDeal.pipelineId) &&
            updatedDeal.createdBy !== 'BOT'
          ) {
            try {
              await createQualifiedStageActivities(updatedDeal);
            } catch (activityErr: any) {
              console.error(`[checkAndMoveDeals] Failed to create activities for deal ${deal.id}:`, activityErr);
            }
          }
        } catch (err: any) {
          console.error(
            `[checkAndMoveDeals] Failed to move deal ${deal.id} from Lead In to next phone stage:`,
            err,
          );
        }
      }

      // Apply stage updates in-place instead of reloading the entire page.
      // Full reloads here can recursively trigger effects and cause max-depth loops.
      if (movedDealsById.size > 0) {
        setDeals((prevDeals) =>
          prevDeals.map((existingDeal) => movedDealsById.get(existingDeal.id) ?? existingDeal)
        );
      }
    } finally {
      processingMovesRef.current = false;
    }
  }, [
    deals,
    persons,
    pipelines,
    loading,
    createQualifiedStageActivities,
    isTbsPipeline,
    selectedPipelineId,
    currentUserProfile,
    currentUserProfileLoaded,
    storedUser?.role,
  ]);

  useEffect(() => {
    checkAndMoveDealsRef.current = checkAndMoveDeals;
  }, [checkAndMoveDeals]);

  // Monitor deals and persons for changes and trigger deal movement
  // Since we fetch person data from API in checkAndMoveDeals, we can trigger on deals changes too
  useEffect(() => {
    if (!deals.length || !pipelines.length || loading) return;
    
    // Skip if we're currently appending deals (pagination) - don't trigger reload during pagination
    if (isAppendingDealsRef.current) {
      console.log('[useEffect] Skipping checkAndMoveDeals - currently appending deals (pagination)');
      return;
    }
    
    // Create a hash of deal IDs and stage IDs to detect changes
    const dealsHash = deals
      .map((d) => `${d.id}:${d.stageId || ''}:${d.personId || ''}:${resolveDealContactPhone(d)}`)
      .join('|');

    const personsHash =
      persons.length > 0 ? persons.map((p) => `${p.id}:${resolvePersonContactPhone(p)}`).join('|') : '';
    const automationGateKey = `${currentUserProfileLoaded ? '1' : '0'}:${
      isTbsStaffForAccelAutomation(currentUserProfile, storedUser?.role ?? null) ? 'tbs' : 'accel'
    }`;
    const combinedHash = `${dealsHash}|${personsHash}|${automationGateKey}`;
    
    // Only check if deals or persons have actually changed
    if (combinedHash === lastPersonsHashRef.current) return;
    lastPersonsHashRef.current = combinedHash;

    // Debounce the check with a shorter delay for faster response
    const timeoutId = setTimeout(() => {
      console.log('[useEffect] Triggering checkAndMoveDeals due to deals/persons/profile automation gate change');
      void checkAndMoveDealsRef.current();
    }, 500); // Increased to 500ms to allow for API calls to complete

    return () => clearTimeout(timeoutId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    persons,
    deals,
    pipelines,
    loading,
    currentUserProfileLoaded,
    currentUserProfile?.isTbsUser,
    storedUser?.role,
    userRole,
  ]);

  // Periodically check for deal movements (in case person was updated in another tab/page)
  // This ensures we catch updates even if the persons array hasn't changed locally
  useEffect(() => {
    if (!deals.length || !pipelines.length || loading) return;
    
    // Skip if we're currently appending deals (pagination) - don't trigger reload during pagination
    if (isAppendingDealsRef.current) {
      console.log('[Periodic check] Skipping checkAndMoveDeals - currently appending deals (pagination)');
      return;
    }
    
    // Check immediately when deals/pipelines are loaded
    console.log('[Periodic check] Initial checkAndMoveDeals on deals/pipelines/profile-ready load');
    void checkAndMoveDealsRef.current();

    const intervalId = setInterval(() => {
      if (isAppendingDealsRef.current) {
        console.log('[Periodic check] Skipping periodic check - currently appending deals');
        return;
      }
      console.log('[Periodic check] Running periodic checkAndMoveDeals');
      void checkAndMoveDealsRef.current();
    }, 30000);

    return () => clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    deals.length,
    pipelines.length,
    loading,
    currentUserProfileLoaded,
    currentUserProfile?.isTbsUser,
    storedUser?.role,
    userRole,
  ]);

  // Single scroll handler for all stages - listen to both window and parent container scroll
  useEffect(() => {
    if (viewMode !== 'pipeline') return;

    let scrollTimeout: ReturnType<typeof setTimeout> | null = null;
    let isChecking = false;
    let lastUserScrollIntentAt = 0;

    // Find the scrollable parent container (app-shell-scroll or window)
    const findScrollableContainer = (): HTMLElement | Window => {
      // Check if there's a scrollable parent container
      const appShellScroll = document.querySelector('.app-shell-scroll') as HTMLElement;
      if (appShellScroll) {
        const style = window.getComputedStyle(appShellScroll);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll' || style.overflow === 'auto' || style.overflow === 'scroll') {
          return appShellScroll;
        }
      }
      return window;
    };

    const scrollableContainer = findScrollableContainer();
    const isWindow = scrollableContainer === window;

    const markUserScrollIntent = () => {
      lastUserScrollIntentAt = Date.now();
    };

    const checkAndLoadMore = () => {
      // Only check after a real user scroll input, not layout/programmatic scrolls.
      if (Date.now() - lastUserScrollIntentAt > 1500) {
        return;
      }

      // Prevent concurrent checks
      if (isChecking) {
        console.log('[Scroll] Already checking, skipping');
        return;
      }
      if (!hasMoreDeals) {
        console.log('[Scroll] No more deals to load');
        return;
      }
      if (loadingMoreDeals) {
        console.log('[Scroll] Already loading more deals');
        return;
      }
      if (loading) {
        console.log('[Scroll] Already loading');
        return;
      }
      
      // Check if we're at the bottom of the scrollable container
      let scrollTop: number;
      let scrollHeight: number;
      let clientHeight: number;

      if (isWindow) {
        scrollTop = window.pageYOffset || document.documentElement.scrollTop;
        scrollHeight = document.documentElement.scrollHeight;
        clientHeight = window.innerHeight;
      } else {
        const container = scrollableContainer as HTMLElement;
        scrollTop = container.scrollTop;
        scrollHeight = container.scrollHeight;
        clientHeight = container.clientHeight;
      }

      const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
      
      console.log('[Scroll] Check - container:', isWindow ? 'window' : 'app-shell-scroll', 'scrollTop:', scrollTop, 'scrollHeight:', scrollHeight, 'clientHeight:', clientHeight, 'distanceFromBottom:', distanceFromBottom);
      
      // Load more only when the user reaches the end of currently loaded content.
      if (distanceFromBottom <= 40) {
        isChecking = true;
        lastUserScrollIntentAt = 0;
        const nextPage = maxLoadedPageRef.current + 1;
        console.log('[Scroll] Loading more deals - distance from bottom:', distanceFromBottom, 'page:', nextPage);
        
        // Use void to handle the promise properly
        void (async () => {
          try {
            await loadDeals(null, true, nextPage);
          } catch (error) {
            console.error('[Scroll] Error loading more deals:', error);
          } finally {
            isChecking = false;
          }
        })();
      }
    };

    const handleScroll = () => {
      // Debounce scroll events
      if (scrollTimeout) {
        clearTimeout(scrollTimeout);
      }

      scrollTimeout = setTimeout(() => {
        checkAndLoadMore();
      }, 100); // Reduced debounce to 100ms for more responsive detection
    };

    // Add scroll listener to the appropriate container
    scrollableContainer.addEventListener('scroll', handleScroll, { passive: true });
    scrollableContainer.addEventListener('wheel', markUserScrollIntent, { passive: true });
    scrollableContainer.addEventListener('touchmove', markUserScrollIntent, { passive: true });
    scrollableContainer.addEventListener('pointerdown', markUserScrollIntent, { passive: true });
    window.addEventListener('keydown', markUserScrollIntent, { passive: true });
    
    return () => {
      scrollableContainer.removeEventListener('scroll', handleScroll);
      scrollableContainer.removeEventListener('wheel', markUserScrollIntent);
      scrollableContainer.removeEventListener('touchmove', markUserScrollIntent);
      scrollableContainer.removeEventListener('pointerdown', markUserScrollIntent);
      window.removeEventListener('keydown', markUserScrollIntent);
      if (scrollTimeout) {
        clearTimeout(scrollTimeout);
      }
    };
  }, [viewMode, hasMoreDeals, loadingMoreDeals, loading, loadDeals]);

  // Refresh persons when explicit person-update events are fired (another tab/page action).
  // Do NOT auto-reload on window minimize/restore or focus.
  
  useEffect(() => {
    // Listen for custom event when a person is updated
    const handlePersonUpdated = async () => {
      try {
        console.log('Person updated event received, refreshing deals...');
        // Reload deals to get updated persons and activities
        // Persons are now included in deals API response
        await loadDeals();
        
        // Wait a bit for state to update, then check and move deals immediately
        setTimeout(() => {
          void checkAndMoveDeals();
        }, 200);
      } catch (err) {
        console.error('Failed to refresh persons after update:', err);
      }
    };

    // Listen for storage events (for cross-tab communication)
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'personUpdated') {
        void handlePersonUpdated();
      }
    };

    window.addEventListener('personUpdated', handlePersonUpdated);
    window.addEventListener('storage', handleStorageChange);
    
    return () => {
      window.removeEventListener('personUpdated', handlePersonUpdated);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [loadDeals, checkAndMoveDeals]);

  // Reload deals once when navigating back to the deals page if deals are empty.
  // Guarded by hasNavigationReloadedRef to avoid an infinite loop when there are legitimately no deals.
  useEffect(() => {
    // Check if we're on the deals page (pathname includes '/deals' or is exactly '/deals')
    const isOnDealsPage = location.pathname === '/deals' || location.pathname.startsWith('/deals');

    // When we leave the deals page, reset the flag so a future visit can trigger a single reload again
    if (!isOnDealsPage) {
      hasNavigationReloadedRef.current = false;
      return;
    }
    
    if (isOnDealsPage && deals.length === 0 && !loading && !isLoadingDealsRef.current && !hasNavigationReloadedRef.current) {
      // Only reload if we have the necessary data loaded (pipelines, categoryOptions if needed)
      const categoryFilterReady = filterCategory === null || categoryOptions.length > 0;
      
      if (categoryFilterReady && pipelines.length > 0 && currentUserProfileLoaded) {
        hasNavigationReloadedRef.current = true;
        console.log('[Navigation handler] Deals page is visible but deals are empty, reloading...');
        loadDeals(null, false, 0).catch(err => {
          console.error('Failed to reload deals on navigation:', err);
        });
      }
    }
  }, [location.pathname, deals.length, loading, filterCategory, categoryOptions.length, pipelines.length, currentUserProfileLoaded, loadDeals]);

  // Sort changes are now handled in the consolidated effect above

  // Focus search input when pipeline dropdown opens
  useEffect(() => {
    if (isPipelineDropdownOpen && pipelineSearchInputRef.current) {
      setTimeout(() => {
        pipelineSearchInputRef.current?.focus();
      }, 0);
    } else {
      setPipelineSearchQuery('');
    }
  }, [isPipelineDropdownOpen]);

  // Focus search input when manager dropdown opens
  useEffect(() => {
    if (isManagerDropdownOpen && managerSearchInputRef.current) {
      setTimeout(() => {
        managerSearchInputRef.current?.focus();
      }, 0);
    } else {
      setManagerSearchQuery('');
    }
  }, [isManagerDropdownOpen]);

  // Focus search input when deal owner dropdown opens
  useEffect(() => {
    if (isDealOwnerDropdownOpen && dealOwnerSearchInputRef.current) {
      setTimeout(() => {
        dealOwnerSearchInputRef.current?.focus();
      }, 0);
    } else {
      setDealOwnerSearchQuery('');
    }
  }, [isDealOwnerDropdownOpen]);

  // Clear diversion stage search when pipeline changes
  useEffect(() => {
    setDiversionSearchQuery('');
  }, [selectedPipelineId]);

  useEffect(() => {
    const handleClickOutside = (event: Event) => {
      if (viewDropdownRef.current && !viewDropdownRef.current.contains(event.target as Node)) {
        setIsViewDropdownOpen(false);
      }
      if (pipelineDropdownRef.current && !pipelineDropdownRef.current.contains(event.target as Node)) {
        setIsPipelineDropdownOpen(false);
      }
      if (managerDropdownRef.current && !managerDropdownRef.current.contains(event.target as Node)) {
        setIsManagerDropdownOpen(false);
      }
      if (dealOwnerDropdownRef.current && !dealOwnerDropdownRef.current.contains(event.target as Node)) {
        setIsDealOwnerDropdownOpen(false);
      }
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterDropdownOpen(false);
      }
      if (infoIconRef.current && !infoIconRef.current.contains(event.target as Node)) {
        setIsSummaryOpen(false);
      }
      if (dateRangeDropdownRef.current && !dateRangeDropdownRef.current.contains(event.target as Node)) {
        setIsDateRangeDropdownOpen(false);
      }
    };
    if (isViewDropdownOpen || isPipelineDropdownOpen || isManagerDropdownOpen || isDealOwnerDropdownOpen || isFilterDropdownOpen || isSummaryOpen || isDateRangeDropdownOpen) {
      setTimeout(() => {
        document.addEventListener('click', handleClickOutside);
      }, 0);
      return () => {
        document.removeEventListener('click', handleClickOutside);
      };
    }
    return undefined;
  }, [isViewDropdownOpen, isPipelineDropdownOpen, isManagerDropdownOpen, isDealOwnerDropdownOpen, isFilterDropdownOpen, isSummaryOpen, isSortDropdownOpen, isDateRangeDropdownOpen]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: Event) => {
      if (openDropdownDealId !== null) {
        const target = event.target as HTMLElement;
        if (!target.closest('.kanban-card-action-btn') && !target.closest('.kanban-card-dropdown')) {
          setOpenDropdownDealId(null);
          setDropdownPosition(null);
        }
      }
    };

    if (openDropdownDealId !== null) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
    return undefined;
  }, [openDropdownDealId]);

  // Close person suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: Event) => {
      const target = event.target as Node;
      if (
        personInputRef.current &&
        personSuggestionsRef.current &&
        !personInputRef.current.contains(target) &&
        !personSuggestionsRef.current.contains(target)
      ) {
        setShowPersonSuggestions(false);
      }
    };

    if (showPersonSuggestions) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [showPersonSuggestions]);

  // Fetch venue suggestions from OLA API
  const fetchVenueSuggestions = useCallback(async (query: string) => {
    if (!query || query.length < 2) {
      setVenueSuggestions([]);
      setShowVenueSuggestions(false);
      return;
    }

    try {
      const url = withApiBase(`/api/venues/autocomplete?input=${encodeURIComponent(query)}`);
      
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
        // Add credentials if needed (usually 'same-origin' or 'include')
        credentials: 'same-origin',
      });
      
      if (!response.ok) {
        // Try to get error message from response
        let errorMessage = `Failed to fetch venue suggestions (${response.status})`;
        try {
          const errorData = await response.json();
          if (errorData.message) {
            errorMessage = errorData.message;
          }
        } catch {
          // If response is not JSON, use status text
          errorMessage = response.statusText || errorMessage;
        }
        console.error('Venue autocomplete API error:', {
          status: response.status,
          statusText: response.statusText,
          url,
          message: errorMessage,
        });
        throw new Error(errorMessage);
      }
      
      const data = await response.json();

      // Handle OLA API response format: { predictions: [...], status: "ok" }
      if (data?.predictions && Array.isArray(data.predictions)) {
        // Map OLA API format to our VenueSuggestion format
        const mappedSuggestions = data.predictions.map((prediction: any) => ({
          description: prediction.description || '',
          placeId: prediction.place_id || prediction.reference || '',
          mainText: prediction.structured_formatting?.main_text || prediction.description || '',
          secondaryText: prediction.structured_formatting?.secondary_text || '',
        }));
        setVenueSuggestions(mappedSuggestions);
        setShowVenueSuggestions(mappedSuggestions.length > 0);
      } else if (Array.isArray(data)) {
        // Fallback: if it's already an array (for backward compatibility)
        setVenueSuggestions(data);
        setShowVenueSuggestions(data.length > 0);
      } else {
        setVenueSuggestions([]);
        setShowVenueSuggestions(false);
      }
    } catch (error: any) {
      // Handle CORS and network errors specifically
      if (error.name === 'TypeError' && error.message.includes('fetch')) {
        console.error('Network error when fetching venue suggestions. This may be a CORS issue or the backend is not reachable:', {
          error: error.message,
          url: withApiBase('/api/venues/autocomplete'),
        });
      } else {
        console.error('Error fetching venue suggestions:', error);
      }
      setVenueSuggestions([]);
      setShowVenueSuggestions(false);
      // Don't show error to user for autocomplete failures - just silently fail
    }
  }, []);

  // Debounce function for venue search
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Handle venue input change
  const handleVenueInputChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setFormData((prev) => ({
      ...prev,
      venue: value,
    }));

    // Clear previous timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }

    // Debounce API calls
    debounceTimeoutRef.current = setTimeout(() => {
      void fetchVenueSuggestions(value);
    }, 300);
  }, [fetchVenueSuggestions]);

  // Close venue suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: Event) => {
      const target = event.target as Node;
      if (
        venueInputRef.current &&
        venueSuggestionsRef.current &&
        !venueInputRef.current.contains(target) &&
        !venueSuggestionsRef.current.contains(target)
      ) {
        setShowVenueSuggestions(false);
      }
    };

    if (showVenueSuggestions) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [showVenueSuggestions]);

  // Adjust dropdown position after render to ensure it's fully visible
  useEffect(() => {
    if (openDropdownDealId !== null && dropdownPosition && dropdownRef.current) {
      const dropdown = dropdownRef.current;
      const rect = dropdown.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const margin = 16;
      
      let newTop = dropdownPosition.top;
      let newLeft = dropdownPosition.left;
      let needsUpdate = false;
      
      // Check if dropdown goes off bottom
      if (rect.bottom > viewportHeight - margin) {
        newTop = viewportHeight - rect.height - margin;
        needsUpdate = true;
      }
      
      // Check if dropdown goes off top
      if (rect.top < margin) {
        newTop = margin;
        needsUpdate = true;
      }
      
      // Only adjust horizontal position if it would go off screen
      // But try to keep it on the right side if possible
      if (rect.right > viewportWidth - margin) {
        // Try to keep it on right, just adjust the left position
        newLeft = viewportWidth - rect.width - margin;
        needsUpdate = true;
      }
      
      // Check if dropdown goes off left - but only if it's not intentionally on the right
      if (rect.left < margin) {
        newLeft = margin;
        needsUpdate = true;
      }
      
      if (needsUpdate) {
        setDropdownPosition({ top: newTop, left: newLeft });
      }
    }
  }, [openDropdownDealId, dropdownPosition]);

  // Auto-scroll kanban board when dragging near edges
  useEffect(() => {
    if (!draggedDealId || !dragPosition || !kanbanBoardRef.current) {
      // Cancel any existing animation frame
      if (autoScrollAnimationRef.current !== null) {
        cancelAnimationFrame(autoScrollAnimationRef.current);
        autoScrollAnimationRef.current = null;
      }
      return;
    }

    const board = kanbanBoardRef.current;
    const scrollThreshold = 120; // Distance from edge to trigger scroll (in pixels)
    const maxScrollSpeed = 25; // Maximum pixels to scroll per frame
    const minScrollSpeed = 3; // Minimum pixels to scroll per frame

    const performAutoScroll = () => {
      if (!board || !dragPosition) {
        autoScrollAnimationRef.current = null;
        return;
      }

      const rect = board.getBoundingClientRect();
      const mouseX = dragPosition.x;
      const mouseY = dragPosition.y;

      // Check if mouse is within board bounds
      if (mouseX < rect.left || mouseX > rect.right || mouseY < rect.top || mouseY > rect.bottom) {
        autoScrollAnimationRef.current = requestAnimationFrame(performAutoScroll);
        return;
      }

      const distanceFromLeft = mouseX - rect.left;
      const distanceFromRight = rect.right - mouseX;
      const distanceFromTop = mouseY - rect.top;
      const distanceFromBottom = rect.bottom - mouseY;

      let scrollX = 0;
      let scrollY = 0;

      // Horizontal scrolling with variable speed based on proximity to edge
      if (distanceFromLeft < scrollThreshold) {
        // Closer to edge = faster scroll (inverse relationship)
        const proximity = 1 - (distanceFromLeft / scrollThreshold);
        scrollX = -(minScrollSpeed + (maxScrollSpeed - minScrollSpeed) * proximity);
      } else if (distanceFromRight < scrollThreshold) {
        const proximity = 1 - (distanceFromRight / scrollThreshold);
        scrollX = minScrollSpeed + (maxScrollSpeed - minScrollSpeed) * proximity;
      }

      // Vertical scrolling with variable speed (for column content if needed)
      if (distanceFromTop < scrollThreshold) {
        const proximity = 1 - (distanceFromTop / scrollThreshold);
        scrollY = -(minScrollSpeed + (maxScrollSpeed - minScrollSpeed) * proximity);
      } else if (distanceFromBottom < scrollThreshold) {
        const proximity = 1 - (distanceFromBottom / scrollThreshold);
        scrollY = minScrollSpeed + (maxScrollSpeed - minScrollSpeed) * proximity;
      }

      // Apply scrolling smoothly
      if (scrollX !== 0) {
        board.scrollLeft += scrollX;
      }
      if (scrollY !== 0) {
        board.scrollTop += scrollY;
      }

      // Continue animation loop
      autoScrollAnimationRef.current = requestAnimationFrame(performAutoScroll);
    };

    // Start auto-scroll animation
    autoScrollAnimationRef.current = requestAnimationFrame(performAutoScroll);

    return () => {
      if (autoScrollAnimationRef.current !== null) {
        cancelAnimationFrame(autoScrollAnimationRef.current);
        autoScrollAnimationRef.current = null;
      }
    };
  }, [draggedDealId, dragPosition]);

  // Track drag position globally
  useEffect(() => {
    if (!draggedDealId) {
      setDragPosition(null);
      return;
    }

    const handleDrag = (e: DragEvent) => {
      setDragPosition({ x: e.clientX, y: e.clientY });
    };

    document.addEventListener('dragover', handleDrag);
    return () => {
      document.removeEventListener('dragover', handleDrag);
    };
  }, [draggedDealId]);

  // Sort options configuration
  const sortOptions: Array<{ value: DealSortField; label: string }> = [
    { value: 'nextActivity', label: 'Next activity' },
    { value: 'name', label: 'Deal title' },
    { value: 'value', label: 'Deal value' },
    { value: 'personName', label: 'Linked person' },
    { value: 'organizationName', label: 'Linked organization' },
    { value: 'eventDate', label: 'Expected close date' },
    { value: 'createdAt', label: 'Deal created' },
    { value: 'updatedAt', label: 'Deal update time' },
    { value: 'completedActivitiesCount', label: 'Done activities' },
    { value: 'pendingActivitiesCount', label: 'Activities to do' },
    { value: 'productsCount', label: 'Number of products' },
    { value: 'ownerName', label: 'Owner name' },
  ];

  const getSortFieldLabel = (field: DealSortField): string => {
    const option = sortOptions.find(opt => opt.value === field);
    return option?.label || 'Next activity';
  };

  const currencyFormatter = useMemo(() => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }), []);

  const formatCurrency = useCallback((value: number) => {
    return currencyFormatter.format(value || 0);
  }, [currencyFormatter]);

  const compactCurrencyFormatter = useMemo(() => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }), []);

  const formatCompactCurrency = useCallback((value: number) => {
    return compactCurrencyFormatter.format(value || 0);
  }, [compactCurrencyFormatter]);

  // Cross-pipeline sibling cards read deal.crossPipelineSibling from the main deals list API (no N+1).

  const getServiceCardStatus = useCallback((deal: Deal, serviceType: 'PLANNING' | 'DECOR' | 'VENUE'): 'OPEN' | 'WON' | 'LOST' => {
    const assignment = deal.serviceAssignments?.find((item) => normalizeTbsServiceTypeKey(item.serviceType) === serviceType);
    if (assignment) {
      return getCommercialServiceOutcome(assignment);
    }
    const serviceDeal = deal.serviceDeals?.find((item) => normalizeTbsServiceTypeKey(item.serviceType) === serviceType);
    const serviceDealOutcome = childDealStatusToServiceFilterOutcome(serviceDeal?.status);
    if (serviceDealOutcome) {
      return serviceDealOutcome;
    }
    if ((deal.serviceAssignments?.length ?? 0) > 0 || (deal.serviceDeals?.length ?? 0) > 0) {
      return 'OPEN';
    }
    if (deal.status === 'WON') return 'WON';
    if (deal.status === 'LOST') return 'LOST';
    return 'OPEN';
  }, []);

  const renderServiceStatusValueGrid = useCallback((
    deal: Deal,
    visibleServiceTypes: readonly TbsServiceBreakdownType[] = ALL_TBS_SERVICE_BREAKDOWN_TYPES,
    useFlatSingleServiceView = false,
  ) => {
    const allRows: Array<{
      key: TbsServiceBreakdownType;
      label: 'Planning' | 'Decor' | 'Venue';
      budget: number;
      value: number;
      status: 'OPEN' | 'WON' | 'LOST';
    }> = [
      {
        key: 'PLANNING',
        label: 'Planning',
        budget: deal.planningBudget ?? 0,
        value: deal.planningValue ?? 0,
        status: getServiceCardStatus(deal, 'PLANNING'),
      },
      {
        key: 'DECOR',
        label: 'Decor',
        budget: deal.decorBudget ?? 0,
        value: deal.decorValue ?? 0,
        status: getServiceCardStatus(deal, 'DECOR'),
      },
      {
        key: 'VENUE',
        label: 'Venue',
        budget: deal.venueBudget ?? 0,
        value: deal.venueValue ?? 0,
        status: getServiceCardStatus(deal, 'VENUE'),
      },
    ];
    const rows = allRows.filter((row) => visibleServiceTypes.includes(row.key));

    const isSingleServiceView = useFlatSingleServiceView && rows.length === 1;

    return (
      <div
        className={`kanban-card-service-breakdown${isSingleServiceView ? ' kanban-card-service-breakdown--flat' : ''}`}
        aria-label="Service budgets and values"
      >
        <div className="kanban-card-service-breakdown-title">Services</div>
        {rows.map((row) => (
          <div key={row.key} className="kanban-card-service-breakdown-block">
            <div className="kanban-card-service-breakdown-block-head">
              <span className="kanban-card-service-breakdown-name">{row.label}</span>
              <span
                className={`kanban-card-service-status-pill kanban-card-service-status-pill--${row.status.toLowerCase()}`}
              >
                {row.status}
              </span>
            </div>
            <div className="kanban-card-service-breakdown-metrics">
              <div className="kanban-card-service-breakdown-cell">
                <span className="kanban-card-service-breakdown-cell-label">Budget</span>
                <span className="kanban-card-service-breakdown-cell-value kanban-card-service-breakdown-cell-value--budget">
                  {formatCompactCurrency(row.budget)}
                </span>
              </div>
              <div className="kanban-card-service-breakdown-cell">
                <span className="kanban-card-service-breakdown-cell-label">Value</span>
                <span className="kanban-card-service-breakdown-cell-value kanban-card-service-breakdown-cell-value--value">
                  {formatCompactCurrency(row.value)}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }, [formatCompactCurrency, getServiceCardStatus]);

  const getKanbanCardDisplayValue = useCallback((deal: Deal): number => {
    const isSpecialOrgInProgressDeal =
      dealShowsTbsKanbanServiceBreakdown(deal) && deal.status === 'IN_PROGRESS';
    if (!isSpecialOrgInProgressDeal) {
      return deal.value || 0;
    }
    return (deal.planningBudget || 0) + (deal.venueBudget || 0) + (deal.decorBudget || 0);
  }, []);

  const sumTbsServiceBudgetsOnDeal = useCallback((
    deal: Deal,
    visibleServiceTypes: readonly TbsServiceBreakdownType[] = ALL_TBS_SERVICE_BREAKDOWN_TYPES,
  ) => {
    return visibleServiceTypes.reduce((total, serviceType) => {
      if (serviceType === 'PLANNING') return total + (deal.planningBudget ?? 0);
      if (serviceType === 'DECOR') return total + (deal.decorBudget ?? 0);
      return total + (deal.venueBudget ?? 0);
    }, 0);
  }, []);

  const sumTbsServiceValuesOnDeal = useCallback((
    deal: Deal,
    visibleServiceTypes: readonly TbsServiceBreakdownType[] = ALL_TBS_SERVICE_BREAKDOWN_TYPES,
  ) => {
    return visibleServiceTypes.reduce((total, serviceType) => {
      if (serviceType === 'PLANNING') return total + (deal.planningValue ?? 0);
      if (serviceType === 'DECOR') return total + (deal.decorValue ?? 0);
      return total + (deal.venueValue ?? 0);
    }, 0);
  }, []);

  const formatDate = useCallback((dateString?: string | null) => {
    if (!dateString) {
      return '—';
    }
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) {
      return dateString;
    }
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }, []);

  const organizationsById = useMemo(() => {
    const map = new Map<number, Organization>();
    organizations.forEach((org) => map.set(org.id, org));
    // Add TBS as a static organization option
    // Using a high ID (999999) to avoid conflicts with real organization IDs
    map.set(999999, { id: 999999, name: 'TBS' } as Organization);
    return map;
  }, [organizations]);

  // Map of personId -> set of organization names where this person has deals
  const personOrganizationsMap = useMemo(() => {
    const map = new Map<number, Set<string>>();

    // Use filtered deals to avoid unnecessary API calls
    const sourceDeals = deals;

    sourceDeals.forEach((deal) => {
      if (!deal.personId || !deal.organizationId) return;

      const org = organizationsById.get(deal.organizationId);
      const orgName = org?.name;
      if (!orgName) return;

      if (!map.has(deal.personId)) {
        map.set(deal.personId, new Set<string>());
      }

      map.get(deal.personId)!.add(orgName);
    });

    return map;
  }, [deals, organizationsById]);

  const ingestPersonOrgNamesFromDeals = useCallback(
    (sourceDeals: Deal[]) => {
      if (sourceDeals.length === 0) return;

      setPersonOrgNamesByPersonId((prev) => {
        const byPerson = new Map<number, Set<string>>();
        Object.entries(prev).forEach(([personIdText, names]) => {
          byPerson.set(Number(personIdText), new Set(names));
        });

        let changed = false;
        for (const row of sourceDeals) {
          const personId = row.personId != null ? Number(row.personId) : NaN;
          const organizationId = row.organizationId;
          if (!Number.isFinite(personId) || organizationId == null) continue;

          const orgName =
            organizationsById.get(organizationId)?.name ?? `Organization ${organizationId}`;
          let names = byPerson.get(personId);
          if (!names) {
            names = new Set<string>();
            byPerson.set(personId, names);
          }
          if (!names.has(orgName)) {
            names.add(orgName);
            changed = true;
          }
        }

        if (!changed) return prev;

        const record: Record<number, string[]> = {};
        byPerson.forEach((names, personId) => {
          record[personId] = Array.from(names).sort((a, b) => a.localeCompare(b));
        });
        return record;
      });
    },
    [organizationsById],
  );

  const resolveAllOrgNamesForPerson = useCallback(
    (personId: number | null | undefined, fallbackOrgName: string | null): string[] => {
      const pid = personId != null ? Number(personId) : NaN;
      if (Number.isFinite(pid)) {
        const cached = personOrgNamesByPersonId[pid];
        if (cached && cached.length > 0) {
          return cached;
        }
        const fromBoard = personOrganizationsMap.get(pid);
        if (fromBoard && fromBoard.size > 0) {
          return Array.from(fromBoard).sort((a, b) => a.localeCompare(b));
        }
      }
      return fallbackOrgName ? [fallbackOrgName] : [];
    },
    [personOrgNamesByPersonId, personOrganizationsMap],
  );

  const ensurePersonOrgNamesLoaded = useCallback(
    async (personId: number): Promise<string[]> => {
      if (personOrgDetailsLoadedRef.current.has(personId)) {
        return personOrgNamesByPersonId[personId] ?? [];
      }
      if (personOrgNamesInflightRef.current.has(personId)) {
        return personOrgNamesByPersonId[personId] ?? [];
      }

      personOrgNamesInflightRef.current.add(personId);
      try {
        const data = await personsApi.getWithDetails(personId);
        const names: string[] = [];
        const seen = new Set<string>();
        for (const row of data.deals ?? []) {
          if (row.organizationId == null) continue;
          const orgName =
            organizationsById.get(row.organizationId)?.name ??
            `Organization ${row.organizationId}`;
          if (!seen.has(orgName)) {
            seen.add(orgName);
            names.push(orgName);
          }
        }
        names.sort((a, b) => a.localeCompare(b));

        personOrgDetailsLoadedRef.current.add(personId);
        setPersonOrgNamesByPersonId((prev) => {
          const prior = prev[personId] ?? [];
          const merged = [...new Set([...prior, ...names])].sort((a, b) => a.localeCompare(b));
          return { ...prev, [personId]: merged };
        });
        return names;
      } catch {
        personOrgDetailsLoadedRef.current.add(personId);
        return personOrgNamesByPersonId[personId] ?? [];
      } finally {
        personOrgNamesInflightRef.current.delete(personId);
      }
    },
    [organizationsById, personOrgNamesByPersonId],
  );

  useEffect(() => {
    ingestPersonOrgNamesFromDeals(deals);
  }, [deals, ingestPersonOrgNamesFromDeals]);

  const showActiveOrganizationTooltip = useCallback(
    (
      deal: Deal,
      organizationName: string | null,
      personName: string | null,
      otherPipelineNames: string[],
      anchorRect: DOMRect,
    ) => {
      const personId = deal.personId != null ? Number(deal.personId) : null;

      const applyTooltip = (orgNames: string[]) => {
        setHoveredDealId(deal.id);
        hoveredDealIdRef.current = deal.id;
        setTooltipPosition({
          top: anchorRect.top,
          left: anchorRect.left + anchorRect.width / 2,
          organizationName: orgNames.length > 0 ? orgNames.join(', ') : null,
          personName,
          pipelineNames: otherPipelineNames,
        });
      };

      const initial = resolveAllOrgNamesForPerson(personId, organizationName);
      if (initial.length === 0 && !personName && otherPipelineNames.length === 0) {
        return;
      }

      applyTooltip(initial);

      if (personId == null || !Number.isFinite(personId)) {
        return;
      }

      void ensurePersonOrgNamesLoaded(personId).then((fetched) => {
        if (hoveredDealIdRef.current !== deal.id) return;
        const merged = [...new Set([...initial, ...fetched])].sort((a, b) =>
          a.localeCompare(b),
        );
        applyTooltip(merged);
      });
    },
    [resolveAllOrgNamesForPerson, ensurePersonOrgNamesLoaded],
  );

  // Map to track where a person has WON deals by category
  // Key: `${personId}-${category}` -> { organizationId, organizationName }
  const personWonDealsByCategory = useMemo(() => {
    const map = new Map<string, { organizationId: number; organizationName: string }>();

    // Use filtered deals to avoid unnecessary API calls
    const sourceDeals = deals;

    sourceDeals.forEach((deal) => {
      // Only process WON deals
      if (deal.status !== 'WON' || !deal.personId || !deal.organizationId) return;

      const org = organizationsById.get(deal.organizationId);
      if (!org || !org.category) return;

      const category = org.category.trim().toUpperCase();
      if (!category) return;

      const key = `${deal.personId}-${category}`;
      
      // Store the organization where they won (if not already stored)
      if (!map.has(key)) {
        map.set(key, {
          organizationId: deal.organizationId,
          organizationName: org.name,
        });
      }
    });

    return map;
  }, [deals, organizationsById]);

  // Helper function to check if a deal should be flagged as "already won"
  const getAlreadyWonInfo = useCallback((deal: Deal): { isAlreadyWon: boolean; wonOrganizationName: string | null } => {
    // Only check deals that are not already WON or LOST
    if (deal.status === 'WON' || deal.status === 'LOST') {
      return { isAlreadyWon: false, wonOrganizationName: null };
    }

    if (!deal.personId || !deal.organizationId) {
      return { isAlreadyWon: false, wonOrganizationName: null };
    }

    const dealOrg = organizationsById.get(deal.organizationId);
    if (!dealOrg || !dealOrg.category) {
      return { isAlreadyWon: false, wonOrganizationName: null };
    }

    const category = dealOrg.category.trim().toUpperCase();
    if (!category) {
      return { isAlreadyWon: false, wonOrganizationName: null };
    }

    const key = `${deal.personId}-${category}`;
    const wonInfo = personWonDealsByCategory.get(key);

    if (!wonInfo) {
      return { isAlreadyWon: false, wonOrganizationName: null };
    }

    // Only flag if the WON deal is in a different organization
    if (wonInfo.organizationId === deal.organizationId) {
      return { isAlreadyWon: false, wonOrganizationName: null };
    }

    return {
      isAlreadyWon: true,
      wonOrganizationName: wonInfo.organizationName,
    };
  }, [personWonDealsByCategory, organizationsById]);

  // Removed unnecessary API call to fetch all deals - using filtered deals instead
  // This improves page loading time by avoiding duplicate API calls

  // Combined organizations list including TBS (sorted A–Z for deal creation dropdown)
  const allOrganizations = useMemo(() => {
    const tbsOrg: Organization = { id: 999999, name: 'TBS' } as Organization;
    const combined = [tbsOrg, ...organizations];
    return [...combined].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }),
    );
  }, [organizations]);

  const selectedOrganizationForForm = formData.organizationId
    ? organizationsById.get(Number(formData.organizationId)) ?? null
    : null;
  const selectedOrgCalendarEmail = selectedOrganizationForForm?.googleCalendarId?.trim() || '';
  const hasCalendarSyncForForm = Boolean(selectedOrgCalendarEmail);
  const resolveCategoryOption = useCallback((categoryValue?: string | null) => {
    const normalizedCategory = (categoryValue ?? '').trim();
    if (!normalizedCategory) {
      return null;
    }
    const matchedOption = categoryOptions.find(
      (option) => option.id === normalizedCategory || option.label === normalizedCategory,
    );
    if (matchedOption) {
      return matchedOption;
    }
    return { id: normalizedCategory, label: normalizedCategory };
  }, [categoryOptions]);
  const categoryOptionsForDealForm = useMemo(() => {
    const orgCategoryOption = resolveCategoryOption(selectedOrganizationForForm?.category);
    if (orgCategoryOption) {
      return [orgCategoryOption];
    }
    return filterSelectableCategoryOptions(categoryOptions, formData.categoryId || null);
  }, [selectedOrganizationForForm?.category, resolveCategoryOption, categoryOptions, formData.categoryId]);

  const personsById = useMemo(() => {
    const map = new Map<number, Person>();
    persons.forEach((person) => map.set(person.id, person));
    return map;
  }, [persons]);

  // Synchronous version that returns cached name or null
  const getPersonNameSync = useCallback((personId: number | null | undefined): string | null => {
    if (!personId) return null;
    return personsById.get(personId)?.name ?? null;
  }, [personsById]);

  // Note: Persons are now loaded from deals API response, so we don't need to fetch missing persons separately
  // The deals API automatically includes all persons related to the loaded deals
  // If a person is missing, it will be included in the next deals API call when that deal is loaded

  const pipelinesById = useMemo(() => {
    const map = new Map<number, Pipeline>();
    pipelines.forEach((pipeline) => map.set(pipeline.id, pipeline));
    for (const p of Object.values(extraPipelinesById)) {
      map.set(p.id, p);
    }
    return map;
  }, [pipelines, extraPipelinesById]);

  useEffect(() => {
    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
    const presalesDefaultBoard =
      viewerDealUserId != null &&
      selectedPipelineId != null &&
      shouldIncludePresalesHandedOffMirrors(currentUserProfile, viewerDealUserId, selectedPipelineId);

    if (!presalesDefaultBoard) {
      setExtraPipelinesById((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }

    const known = new Set(pipelines.map((p) => p.id));
    const idsNeeded = new Set<number>();
    for (const d of deals) {
      if (!isPresalesHandoffMirrorDeal(d, viewerDealUserId, selectedPipelineId)) continue;
      if (d.pipelineId != null && !known.has(d.pipelineId)) idsNeeded.add(d.pipelineId);
    }

    if (idsNeeded.size === 0) return;

    let cancelled = false;
    void (async () => {
      const nextEntries = await Promise.all(
        [...idsNeeded].map(async (id) => {
          try {
            const p = await pipelinesApi.get(id);
            return [id, p] as const;
          } catch {
            return null;
          }
        }),
      );
      if (cancelled) return;
      setExtraPipelinesById((prev) => {
        let merged = prev;
        for (const entry of nextEntries) {
          if (!entry) continue;
          const [id, p] = entry;
          if (!merged[id]) {
            if (merged === prev) merged = { ...prev };
            merged[id] = p;
          }
        }
        return merged;
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [deals, selectedPipelineId, currentUserProfile, storedUserId, pipelines]);

  // State for available pipelines when creating a diverted deal
  const [availablePipelinesForDivert, setAvailablePipelinesForDivert] = useState<Pipeline[]>([]);
  const [loadingAvailablePipelines, setLoadingAvailablePipelines] = useState(false);

  // Combined pipelines list - filtered based on whether it's a diverted deal
  const allPipelines = useMemo(() => {
    // If creating a diverted deal (label = DIVERT) and referencedDealId is set, use filtered pipelines
    if (formData.label === 'DIVERT' && formData.referencedDealId) {
      return availablePipelinesForDivert;
    }
    // Otherwise, return all pipelines
    return pipelines;
  }, [pipelines, formData.label, formData.referencedDealId, availablePipelinesForDivert]);

  const selectedPipelineForDealForm = formData.pipelineId
    ? allPipelines.find((p) => p.id === Number(formData.pipelineId)) ?? null
    : null;
  const shouldShowSpecialDealFields =
    selectedPipelineForDealForm?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;

  // Load available pipelines when creating a diverted deal
  useEffect(() => {
    if (formData.label === 'DIVERT' && formData.referencedDealId) {
      const referencedDealIdNum = Number(formData.referencedDealId);
      if (!isNaN(referencedDealIdNum)) {
        setLoadingAvailablePipelines(true);
        dealsApi.getAvailablePipelines(referencedDealIdNum)
          .then((availablePipelines) => {
            setAvailablePipelinesForDivert(availablePipelines);
          })
          .catch((err) => {
            console.error('Failed to load available pipelines:', err);
            setAvailablePipelinesForDivert([]);
          })
          .finally(() => {
            setLoadingAvailablePipelines(false);
          });
      }
    } else {
      setAvailablePipelinesForDivert([]);
    }
  }, [formData.label, formData.referencedDealId]);

  const categoryLabelById = useMemo(() => {
    const map = new Map<string, string>();
    categoryOptions.forEach((option) => map.set(option.id, option.label));
    return map;
  }, [categoryOptions]);

  const categoryFilterOptions = useMemo(
    () => filterSelectableCategoryOptions(categoryOptions),
    [categoryOptions],
  );

  // Filter managers based on selected category or user role
  const filteredManagers = useMemo(() => {
    // For Category Managers: only show managers (Sales users) that report to them
    if (isCategoryManager && storedUser?.userId) {
      const categoryManagerUserId = storedUser.userId;
      // Find all Sales users that report to this Category Manager
      const salesUsersUnderManager = users.filter(
        (user) => user.role === 'SALES' && user.managerId === categoryManagerUserId
      );
      const salesUserIds = new Set(salesUsersUnderManager.map((user) => user.id));
      // Filter managers to only include those Sales users
      return sortManagersAlphabetically(managers.filter((manager) => salesUserIds.has(manager.id)));
    }

    // For Admin: filter by category if selected
    if (!filterCategory) {
      return sortManagersAlphabetically(managers);
    }
    // Get the category label for comparison
    const categoryLabel = categoryLabelById.get(String(filterCategory));
    if (!categoryLabel) {
      console.warn('Category label not found for filterCategory:', filterCategory);
      return sortManagersAlphabetically(managers);
    }
    
    // Find managers related to the selected category
    const managerIds = new Set<number>();
    
    // First, find all pipelines that match the selected category
    const matchingPipelines = pipelines.filter(pipeline => pipeline.category === categoryLabel);
    
    // Get team managers from pipelines that match the category
    matchingPipelines.forEach((pipeline) => {
      const teamManagerId = getTeamManagerFromPipeline(pipeline);
      if (teamManagerId) {
        managerIds.add(teamManagerId);
      }
    });
    
    // Also include managers from deals in pipelines that match the category
    // This covers cases where deals have person owners that might not be team managers
    let matchedDealsCount = 0;
    deals.forEach((deal) => {
      // Check if deal category matches (either from deal.categoryId or from pipeline.category)
      let categoryMatches = false;
      
      // First check if deal has categoryId that matches
      if (deal.categoryId != null && String(deal.categoryId) === filterCategory) {
        categoryMatches = true;
      } else if (deal.pipelineId) {
        // If not, check if the deal's pipeline has the matching category
        const pipeline = pipelinesById.get(deal.pipelineId);
        if (pipeline?.category === categoryLabel) {
          categoryMatches = true;
        }
      }
      
      if (categoryMatches) {
        matchedDealsCount++;
        if (deal.personId) {
          const person = personsById.get(deal.personId);
          if (person?.ownerId) {
            managerIds.add(person.ownerId);
          }
        }
        // Bride (and similar) pipelines filter this dropdown by deal.ownerId, not person.ownerId — include deal owners
        // so every assignable deal owner in this category can appear in the list.
        const dealOwnerId = getDealOwnerId(deal);
        if (dealOwnerId != null) {
          managerIds.add(dealOwnerId);
        }
      }
    });
    
    if (import.meta.env.DEV) {
      console.log('Filtered Managers Debug:', {
        filterCategory,
        categoryLabel,
        matchingPipelinesCount: matchingPipelines.length,
        totalDeals: deals.length,
        matchedDealsCount,
        managerIdsFound: Array.from(managerIds),
        totalManagers: managers.length,
        filteredManagersCount: managerIds.size
      });
    }
    
    return sortManagersAlphabetically(managers.filter((manager) => managerIds.has(manager.id)));
  }, [managers, deals, personsById, filterCategory, categoryLabelById, pipelines, pipelinesById, isCategoryManager, storedUser, users, getTeamManagerFromPipeline, teams]);

  const managerDropdownList = useMemo(() => {
    if (!managerSearchQuery.trim()) {
      return filteredManagers;
    }
    const query = managerSearchQuery.toLowerCase().trim();
    return filteredManagers.filter((manager) => {
      const label = getManagerDisplayLabel(manager).toLowerCase();
      const email = manager.email.toLowerCase();
      return label.includes(query) || email.includes(query);
    });
  }, [filteredManagers, managerSearchQuery]);

  const selectedManagerLabel = useMemo(() => {
    if (filterManager === null) {
      return 'All Manager';
    }
    const manager = filteredManagers.find((m) => m.id === filterManager);
    return manager ? getManagerDisplayLabel(manager) : 'All Manager';
  }, [filterManager, filteredManagers]);

  const showPresalesDealOwnerFilter = useMemo(
    () => selectedPipelineId != null && isBrideStylePresalesPipelineId(selectedPipelineId),
    [selectedPipelineId],
  );

  const filteredDealOwners = useMemo(() => {
    if (!showPresalesDealOwnerFilter || selectedPipelineId == null) {
      return [];
    }
    const ownerIds = new Set<number>();
    deals.forEach((deal) => {
      if (Number(deal.pipelineId) !== Number(selectedPipelineId)) return;
      const ownerId = getDealOwnerId(deal);
      if (ownerId != null) ownerIds.add(ownerId);
    });
    const options: PersonOwner[] = [];
    ownerIds.forEach((id) => {
      const fromManagers = managers.find((m) => m.id === id);
      if (fromManagers) {
        options.push(fromManagers);
        return;
      }
      const user = allUsersById[id];
      if (user) {
        options.push(userToPersonOwner(user));
        return;
      }
      options.push({ id, email: '', displayName: `User #${id}` });
    });
    return sortManagersAlphabetically(options);
  }, [showPresalesDealOwnerFilter, selectedPipelineId, deals, managers, allUsersById]);

  const dealOwnerDropdownList = useMemo(() => {
    if (!dealOwnerSearchQuery.trim()) {
      return filteredDealOwners;
    }
    const query = dealOwnerSearchQuery.toLowerCase().trim();
    return filteredDealOwners.filter((owner) => {
      const label = getManagerDisplayLabel(owner).toLowerCase();
      const email = owner.email.toLowerCase();
      return label.includes(query) || email.includes(query);
    });
  }, [filteredDealOwners, dealOwnerSearchQuery]);

  const selectedDealOwnerLabel = useMemo(() => {
    if (filterDealOwner === null) {
      return 'All deal owners';
    }
    const owner = filteredDealOwners.find((o) => o.id === filterDealOwner);
    return owner ? getManagerDisplayLabel(owner) : 'All deal owners';
  }, [filterDealOwner, filteredDealOwners]);

  // Get custom pipeline order from localStorage
  const getOrderedPipelines = useCallback((pipelineList: Pipeline[]): Pipeline[] => {
    try {
      const savedOrder = localStorage.getItem('pipelineOrder');
      if (savedOrder) {
        const orderedIds = JSON.parse(savedOrder) as number[];
        // Create a map for quick lookup
        const pipelineMap = new Map(pipelineList.map(p => [p.id, p]));
        // Reorder based on saved order, then append any pipelines not in the saved order
        const ordered: Pipeline[] = [];
        const unordered: Pipeline[] = [];
        
        orderedIds.forEach(id => {
          const pipeline = pipelineMap.get(id);
          if (pipeline) {
            ordered.push(pipeline);
            pipelineMap.delete(id);
          }
        });
        
        // Add any pipelines not in the saved order
        pipelineMap.forEach(pipeline => unordered.push(pipeline));
        
        return [...ordered, ...unordered];
      }
    } catch (err) {
      console.error('Failed to parse pipeline order from localStorage:', err);
    }
    return pipelineList;
  }, []);

  /** Create-deal modal: show all pipelines until an organization is chosen, then only that org's pipelines */
  const pipelineOptionsForDealForm = useMemo(() => {
    if (!formData.organizationId?.trim()) {
      return allPipelines;
    }
    const orgId = Number(formData.organizationId);
    if (!Number.isFinite(orgId)) {
      return [];
    }
    const matches = allPipelines.filter(
      (p) => p.organization?.id === orgId && !p.isDeleted,
    );
    return getOrderedPipelines(matches);
  }, [formData.organizationId, allPipelines, getOrderedPipelines]);

  useEffect(() => {
    if (shouldShowSpecialDealFields) return;
    setFormData((prev) => ({
      ...prev,
      includePlanning: false,
      includeDecor: false,
      includeVenue: false,
      includeTotal: false,
      planningBudget: '',
      decorBudget: '',
      venueBudget: '',
      planningValue: '',
      decorValue: '',
      venueValue: '',
      totalBudget: '',
      totalValue: '',
    }));
  }, [shouldShowSpecialDealFields]);

  // When organization or available pipeline list changes, drop or replace pipeline if it no longer belongs to the org
  useEffect(() => {
    if (!isModalOpen || !formData.organizationId?.trim()) {
      return;
    }
    const opts = pipelineOptionsForDealForm;
    setFormData((prev) => {
      if (opts.length === 0) {
        if (!prev.pipelineId && !prev.stageId) return prev;
        return { ...prev, pipelineId: '', stageId: '' };
      }
      const currentId = Number(prev.pipelineId);
      const valid = opts.some((p) => p.id === currentId);
      if (valid) return prev;
      const first = opts[0];
      const sortedStages = first.stages?.slice().sort((a, b) => a.order - b.order) ?? [];
      const fs = sortedStages[0];
      return {
        ...prev,
        pipelineId: String(first.id),
        stageId: fs ? String(fs.id) : '',
      };
    });
  }, [isModalOpen, formData.organizationId, pipelineOptionsForDealForm]);

  // Filter pipelines based on selected category and manager, and (separately) search query.
  // IMPORTANT: `deals` state only contains deals for the currently selected pipeline (because we call the deals API with pipelineId),
  // so we must NOT infer "pipelines related to a manager" from `deals`. Instead, use the pipeline -> team -> manager relation.
  // Backend already returns only accessible pipelines for the current user; we apply only frontend filters here.
  const filteredPipelinesBase = useMemo(() => {
    // First apply custom order
    let result = getOrderedPipelines(pipelines);

    // Filter by category if selected
    if (filterCategory) {
      const categoryLabel = categoryLabelById.get(String(filterCategory));
      if (categoryLabel) {
        result = result.filter((pipeline) => pipeline.category === categoryLabel);
      }
    }

    // Filter by manager if selected (based on pipeline's team manager)
    if (filterManager) {
      result = result.filter((pipeline) => getTeamManagerFromPipeline(pipeline) === filterManager);
    }

    return result;
  }, [pipelines, filterCategory, filterManager, categoryLabelById, getOrderedPipelines, getTeamManagerFromPipeline]);

  const filteredPipelines = useMemo(() => {
    let result = filteredPipelinesBase;

    // Filter by search query if provided (display-only)
    if (pipelineSearchQuery.trim()) {
      const query = pipelineSearchQuery.toLowerCase().trim();
      result = result.filter((pipeline) => pipeline.name?.toLowerCase().includes(query));
    }

    return result;
  }, [filteredPipelinesBase, pipelineSearchQuery]);

  // Clear category filter if it was set to the removed "Planning and Decor" option
  useEffect(() => {
    if (filterCategory && isPlanningAndDecorCategoryOption({ id: filterCategory, label: categoryLabelById.get(filterCategory) ?? filterCategory })) {
      setFilterCategory(null);
    }
  }, [filterCategory, categoryLabelById]);

  // Reset manager filter if selected manager is not in filtered list when category changes
  // Only validate after data is loaded (managers array has items)
  useEffect(() => {
    if (!loading && managers.length > 0 && filterCategory && filterManager) {
      const isManagerValid = filteredManagers.some(m => m.id === filterManager);
      if (!isManagerValid) {
        setFilterManager(null);
      }
    }
  }, [loading, managers.length, filterCategory, filteredManagers, filterManager]);

  // Reset pipeline selection if selected pipeline is not in the filtered list when category or manager changes.
  // Backend API already filters pipelines by role, so we only need to validate against frontend filters
  // This effect runs BEFORE loading deals to ensure the correct pipeline is selected
  useEffect(() => {
    if (!ENABLE_PIPELINE_AUTO_SWITCH_EFFECTS) return;
    // Only validate if we have pipelines loaded and a pipeline is selected
    // Don't require deals.length > 0 - we want to validate pipeline before loading deals
    const hasRequiredData = !loading && 
      pipelines.length > 0 && 
      selectedPipelineId !== null;
    
    if (!hasRequiredData) {
      return;
    }
    
    // Check if the pipeline exists in the allowed pipelines from API
    const pipelineExists = pipelines.some(p => p.id === selectedPipelineId);
    if (!pipelineExists) {
      // Pipeline is not in the allowed list from backend, clear it
      console.log(`[Pipeline validation] Pipeline ${selectedPipelineId} is not accessible to current user, clearing selection`);
      setSelectedPipelineId(null);
      localStorage.removeItem('selectedPipelineId');
      return;
    }
    
    // Check if pipeline matches current frontend filters (category, manager)
    // This validation should run before loading deals to ensure correct pipeline is selected
    // We check category filter directly instead of using filteredPipelines to avoid circular dependencies
    let isPipelineValid = true;
    
    // Check category filter
    if (filterCategory) {
      const categoryLabel = categoryLabelById.get(String(filterCategory));
      if (categoryLabel) {
        const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId);
        if (selectedPipeline?.category !== categoryLabel) {
          isPipelineValid = false;
        }
      }
    }

    // Check manager filter (based on pipeline's team manager)
    if (isPipelineValid && filterManager) {
      const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId);
      if (selectedPipeline) {
        const teamManagerId = getTeamManagerFromPipeline(selectedPipeline);
        if (teamManagerId !== filterManager) {
          isPipelineValid = false;
        }
      }
    }
    
    if (!isPipelineValid) {
      // Pipeline exists but doesn't match current filters
      // Choose the first pipeline that matches current filters (category + manager), if any.
      const matchingPipelines = filteredPipelinesBase;
      
      // Instead of clearing, try to select the first pipeline from the filtered list
      if (matchingPipelines.length > 0) {
        const pipelineToSelect = matchingPipelines[0];
        console.log(`[Pipeline validation] Pipeline ${selectedPipelineId} doesn't match current filters, selecting first matching pipeline: ${pipelineToSelect.id} (${pipelineToSelect.name})`);
        
        // Clear deals immediately to avoid showing old deals
        setDeals([]);
        setPersons([]);
        setActivitiesByDealId(new Map());
        setTotalDealsCount(0);
        setApiStageTotals(new Map());
        
        // Update pipeline ID
        setSelectedPipelineId(pipelineToSelect.id);
        localStorage.setItem('selectedPipelineId', pipelineToSelect.id.toString());
        
        // Deals/totals reload is handled by the consolidated load effect when selectedPipelineId changes.
      } else {
        // No pipelines match the current filters, clear selection
        console.log(`[Pipeline validation] Pipeline ${selectedPipelineId} doesn't match current filters, and no pipelines match filters, clearing selection`);
        setSelectedPipelineId(null);
        localStorage.removeItem('selectedPipelineId');
      }
    }
  }, [loading, pipelines.length, filterCategory, filterManager, selectedPipelineId, categoryLabelById, loadDeals, loadStageTotals, getTeamManagerFromPipeline, filteredPipelinesBase, pipelines]);

  // When selecting a manager, auto-pick the first matching pipeline for that manager (and category, if selected).
  // This matches the UX requirement: Manager -> show related pipelines, and default to the first pipeline.
  const prevFilterManagerRef = useRef<number | null>(filterManager);
  useEffect(() => {
    if (!ENABLE_PIPELINE_AUTO_SWITCH_EFFECTS) return;
    if (loading || pipelines.length === 0) return;

    const prev = prevFilterManagerRef.current;
    prevFilterManagerRef.current = filterManager;

    // Only auto-select when manager changes to a concrete value.
    if (filterManager === null || filterManager === prev) return;

    const first = filteredPipelinesBase[0];
    if (!first?.id) return;

    if (selectedPipelineId === first.id) return;

    // Clear deals immediately to avoid showing old deals while switching pipeline.
    setDeals([]);
    setPersons([]);
    setActivitiesByDealId(new Map());
    setTotalDealsCount(0);
    setApiStageTotals(new Map());

    setSelectedPipelineId(first.id);
    localStorage.setItem('selectedPipelineId', first.id.toString());

    // Deals/totals reload is handled by the consolidated load effect when selectedPipelineId changes.
  }, [filterManager, loading, pipelines.length, filteredPipelinesBase, selectedPipelineId, loadDeals, loadStageTotals]);

  // Auto-select first pipeline if none is selected
  // Backend API already returns only accessible pipelines, so we can select from pipelines directly
  // When category filter is active, only select from filtered pipelines
  useEffect(() => {
    // Wait for pipelines to be loaded from API
    const hasRequiredData = !loading && 
      pipelines.length > 0 && 
      selectedPipelineId === null;
    
    if (hasRequiredData) {
      // Filter pipelines by category if category filter is active
      let pipelinesToChooseFrom = pipelines;
      
      if (filterCategory) {
        const categoryLabel = categoryLabelById.get(String(filterCategory));
        if (categoryLabel) {
          pipelinesToChooseFrom = pipelines.filter(p => p.category === categoryLabel);
        }
      }
      
      if (pipelinesToChooseFrom.length > 0) {
        // Try to find RSP pipeline first, otherwise use the first pipeline
        const rspPipeline = pipelinesToChooseFrom.find(p => p.name.toLowerCase() === 'rsp');
        const pipelineToSelect = rspPipeline || pipelinesToChooseFrom[0];
        if (pipelineToSelect?.id) {
          console.log(`[Auto-select] Selecting first accessible pipeline: ${pipelineToSelect.id} (${pipelineToSelect.name})`);
          setSelectedPipelineId(pipelineToSelect.id);
          localStorage.setItem('selectedPipelineId', pipelineToSelect.id.toString());
        }
      }
    }
  }, [loading, pipelines.length, selectedPipelineId, filterCategory, categoryLabelById]);

  // Save selectedPipelineId to localStorage whenever it changes
  useEffect(() => {
    // Only save if it's a valid number
    if (selectedPipelineId !== null && !isNaN(selectedPipelineId) && isFinite(selectedPipelineId)) {
      localStorage.setItem('selectedPipelineId', selectedPipelineId.toString());
    } else {
      localStorage.removeItem('selectedPipelineId');
    }
  }, [selectedPipelineId]);

  // Clean up invalid localStorage values on mount and whenever selectedPipelineId changes
  useEffect(() => {
    const saved = localStorage.getItem('selectedPipelineId');
    if (saved) {
      const savedLower = saved.toLowerCase().trim();
      // Check if it's the string 'archived' or any other invalid value
      if (savedLower === 'archived' || savedLower === 'null' || savedLower === 'undefined' || savedLower === '') {
        console.warn('Removing invalid pipelineId from localStorage:', saved);
        localStorage.removeItem('selectedPipelineId');
        if (selectedPipelineId !== null) {
          setSelectedPipelineId(null);
        }
        return;
      }
      
      const parsed = Number(saved);
      // If it's not a valid number, remove it
      if (isNaN(parsed) || !isFinite(parsed) || parsed <= 0) {
        console.warn('Removing invalid numeric pipelineId from localStorage:', saved);
        localStorage.removeItem('selectedPipelineId');
        if (selectedPipelineId !== null) {
          setSelectedPipelineId(null);
        }
      }
    }
  }, [selectedPipelineId]); // Run whenever selectedPipelineId changes

  // Save filterStatus to localStorage
  useEffect(() => {
    localStorage.setItem('dealsFilterStatus', filterStatus);
  }, [filterStatus]);

  // Save filterCategory to localStorage
  useEffect(() => {
    if (filterCategory) {
      localStorage.setItem('dealsFilterCategory', filterCategory);
    } else {
      localStorage.removeItem('dealsFilterCategory');
    }
  }, [filterCategory]);

  // Save filterManager to localStorage
  useEffect(() => {
    if (filterManager) {
      localStorage.setItem('dealsFilterManager', filterManager.toString());
    } else {
      localStorage.removeItem('dealsFilterManager');
    }
  }, [filterManager]);

  // Save filterDealOwner to localStorage
  useEffect(() => {
    if (filterDealOwner) {
      localStorage.setItem('dealsFilterDealOwner', filterDealOwner.toString());
    } else {
      localStorage.removeItem('dealsFilterDealOwner');
    }
  }, [filterDealOwner]);

  // Clear deal owner filter when leaving presales pipelines (58 / 67)
  useEffect(() => {
    if (!showPresalesDealOwnerFilter && filterDealOwner !== null) {
      setFilterDealOwner(null);
    }
  }, [showPresalesDealOwnerFilter, filterDealOwner]);

  // Reset deal owner filter if selected owner is not in the list
  useEffect(() => {
    if (!showPresalesDealOwnerFilter || filterDealOwner === null) return;
    if (filteredDealOwners.length > 0 && !filteredDealOwners.some((o) => o.id === filterDealOwner)) {
      setFilterDealOwner(null);
    }
  }, [showPresalesDealOwnerFilter, filterDealOwner, filteredDealOwners]);

  // Handle date range option selection
  const handleDateRangeOption = (option: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    let startDate: Date;
    let endDate: Date = new Date(today);
    endDate.setHours(23, 59, 59, 999);

    switch (option) {
      case 'today':
        startDate = new Date(today);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Today');
        break;
      case 'yesterday':
        startDate = new Date(today);
        startDate.setDate(startDate.getDate() - 1);
        endDate = new Date(startDate);
        endDate.setHours(23, 59, 59, 999);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Yesterday');
        break;
      case 'thisWeek':
        startDate = new Date(today);
        startDate.setDate(today.getDate() - today.getDay()); // Start of week (Sunday)
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('This week');
        break;
      case 'lastWeek':
        startDate = new Date(today);
        startDate.setDate(today.getDate() - today.getDay() - 7); // Start of last week
        endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + 6); // End of last week
        endDate.setHours(23, 59, 59, 999);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last week');
        break;
      case 'thisMonth':
        startDate = new Date(today.getFullYear(), today.getMonth(), 1);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('This month');
        break;
      case 'lastMonth':
        startDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        endDate = new Date(today.getFullYear(), today.getMonth(), 0);
        endDate.setHours(23, 59, 59, 999);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last month');
        break;
      case 'last7Days':
        startDate = new Date(today);
        startDate.setDate(startDate.getDate() - 7);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last 7 days');
        break;
      case 'last30Days':
        startDate = new Date(today);
        startDate.setDate(startDate.getDate() - 30);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last 30 days');
        break;
      case 'all':
        // Clear date range to show all deals (no date filter)
        setDateRange({ start: '', end: '' });
        setSelectedDateRangeOption('All');
        break;
      case 'custom':
        setIsDateRangeModalOpen(true);
        setIsDateRangeDropdownOpen(false);
        return;
      default:
        return;
    }
    setIsDateRangeDropdownOpen(false);
  };

  const getDateRangeDisplayText = () => {
    if (selectedDateRangeOption) {
      return selectedDateRangeOption;
    }
    if (dateRange.start && dateRange.end) {
      const start = new Date(dateRange.start).toLocaleDateString();
      const end = new Date(dateRange.end).toLocaleDateString();
      return `${start} - ${end}`;
    }
    return 'Select Date Range';
  };

  const filteredDeals = useMemo(() => {
    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
    const currentUserIsSales = isSalesRole(userRole || currentUserProfile?.role);
    const query = searchQuery.trim().toLowerCase();
    const categoryLabel = filterCategory !== null ? categoryLabelById.get(String(filterCategory)) : null;

    const hasDateFilter = Boolean(dateRange.start && dateRange.end);
    const startDate = hasDateFilter ? new Date(dateRange.start) : null;
    const endDate = hasDateFilter ? new Date(dateRange.end) : null;
    if (endDate) {
      endDate.setHours(23, 59, 59, 999); // Include the entire end date
    }

    const useServiceLevelStatusOnPage = dealsPageUsesServiceLevelStatusFiltering(
      selectedPipelineId != null ? pipelinesById.get(selectedPipelineId) ?? null : null,
    );

    const result = deals.filter((deal) => {
      // Filter by pipeline; on TBS_PRESALES default pipeline view, also show RM deals where user was previous_presales_owner
      const pipelineMatch =
        selectedPipelineId === null ||
        Number(deal.pipelineId) === Number(selectedPipelineId) ||
        (shouldIncludePresalesHandedOffMirrors(currentUserProfile, viewerDealUserId, selectedPipelineId) &&
          viewerDealUserId != null &&
          isPresalesHandoffMirrorDeal(deal, viewerDealUserId, selectedPipelineId));

      const ownerVisibilityMatch =
        !currentUserIsSales ||
        !CONTACT_MADE_OWNER_PIPELINE_IDS.has(Number(deal.pipelineId)) ||
        (viewerDealUserId != null && getDealOwnerId(deal) === viewerDealUserId);

      const stageVisibilityMatch =
        !currentUserIsSales ||
        !CONTACT_MADE_OWNER_PIPELINE_IDS.has(Number(deal.pipelineId)) ||
        (() => {
          const pipeline = deal.pipelineId ? pipelinesById.get(Number(deal.pipelineId)) : null;
          const stage = pipeline?.stages.find((item) => Number(item.id) === Number(deal.stageId));
          return (
            !isPreContactSalesHiddenStage(stage?.name) && !isNumberReceivedStageName(stage?.name)
          );
        })();
      
      // Open/Won/Lost: per-lane on TBS multi-service org pipelines; otherwise parent deal + commercial assignment.
      const statusMatch = useServiceLevelStatusOnPage
        ? dealMatchesServiceAwareStatusFilter(deal, filterStatus)
        : dealMatchesLegacyStatusFilter(deal, filterStatus);
      
      const organizationMatch = filterOrganization === null || deal.organizationId === filterOrganization;
      // Check category match - either from deal.categoryId or pipeline.category
      let categoryMatch = filterCategory === null;
      if (filterCategory !== null) {
        // Check if deal has categoryId that matches
        if (deal.categoryId != null && String(deal.categoryId) === filterCategory) {
          categoryMatch = true;
        } else if (deal.pipelineId && categoryLabel) {
          // Check if the deal's pipeline has the matching category
          const pipeline = pipelinesById.get(deal.pipelineId);
          if (pipeline?.category === categoryLabel) {
            categoryMatch = true;
          }
        }
      }
      
      // Manager filter: Elsewhere this matches the linked contact's assigned manager (person.ownerId).
      // Presales pipelines (58 / 67) filter by deal.ownerId via filterDealOwner.
      const activeOwnerFilterId = showPresalesDealOwnerFilter ? filterDealOwner : filterManager;
      const managerMatch =
        activeOwnerFilterId === null ||
        (selectedPipelineId != null && isBrideStylePresalesPipelineId(selectedPipelineId)
          ? getDealOwnerId(deal) === activeOwnerFilterId
          : (() => {
              if (!deal.personId) return false;
              const person = personsById.get(deal.personId);
              return person?.ownerId === activeOwnerFilterId;
            })());
      
      // Filter by date range
      let dateMatch = true;
      if (hasDateFilter && startDate && endDate) {
        const dealDate = new Date(deal.createdAt);
        dateMatch = dealDate >= startDate && dealDate <= endDate;
      }
      
      const searchMatch =
        query.length === 0 ||
        (deal.name && deal.name.toLowerCase().includes(query)) ||
        (deal.venue && deal.venue.toLowerCase().includes(query));
      
      // Apply custom filter conditions
      // Match ALL conditions (AND logic)
      let customFilterAllMatch = true;
      if (customFilterAllConditions.length > 0) {
        customFilterAllMatch = customFilterAllConditions.every(condition => {
          if (!condition.field || !condition.value) return true; // Skip empty conditions
          
          const field = condition.field;
          const operator = condition.operator;
          const value = condition.value;
          
          // Handle Deal fields
          if (field.startsWith('deal.')) {
            const dealField = field.replace('deal.', '');
            
            // Deal name
            if (dealField === 'name') {
              const dealName = deal.name?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return dealName === filterValue;
              if (operator === 'contains') return dealName.includes(filterValue);
              if (operator === 'startsWith') return dealName.startsWith(filterValue);
            }
            
            // Deal value
            if (dealField === 'value') {
              const dealValue = deal.value || 0;
              const filterValue = parseFloat(value);
              if (isNaN(filterValue)) return false;
              if (operator === 'equals') return dealValue === filterValue;
              if (operator === 'contains') return String(dealValue).includes(value);
              if (operator === 'startsWith') return String(dealValue).startsWith(value);
            }
            
            // Deal status
            if (dealField === 'status') {
              if (operator === 'equals') return deal.status === value;
              if (operator === 'notEquals') return deal.status !== value;
            }
            
            // Deal source
            if (dealField === 'source') {
              if (operator === 'equals') return deal.source === value;
              if (operator === 'notEquals') return deal.source !== value;
            }
            
            // Deal sub source
            if (dealField === 'subSource') {
              if (operator === 'equals') return deal.subSource === value;
              if (operator === 'notEquals') return deal.subSource !== value;
            }
            
            // Deal event date
            if (dealField === 'eventDate') {
              const eventDates = getFirstEventDate(deal);
              if (!eventDates) return false;
              
              // Convert filter value to YYYY-MM-DD format
              let filterDate: Date;
              if (value.includes('/')) {
                // DD/MM/YYYY format
                const [day, month, year] = value.split('/');
                filterDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
              } else {
                // YYYY-MM-DD format
                filterDate = new Date(value);
              }
              
              const dealDate = new Date(eventDates);
              filterDate.setHours(0, 0, 0, 0);
              dealDate.setHours(0, 0, 0, 0);
              
              if (operator === 'equals') return dealDate.getTime() === filterDate.getTime();
              if (operator === 'after') return dealDate > filterDate;
              if (operator === 'before') return dealDate < filterDate;
            }
            
            // Deal created/updated dates
            if (dealField === 'createdAt' || dealField === 'updatedAt') {
              const dealDateStr = dealField === 'createdAt' ? deal.createdAt : deal.updatedAt;
              if (!dealDateStr) return false;
              
              let filterDate: Date;
              if (value.includes('/')) {
                const [day, month, year] = value.split('/');
                filterDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
              } else {
                filterDate = new Date(value);
              }
              
              const dealDate = new Date(dealDateStr);
              filterDate.setHours(0, 0, 0, 0);
              dealDate.setHours(0, 0, 0, 0);
              
              if (operator === 'equals') return dealDate.getTime() === filterDate.getTime();
              if (operator === 'after') return dealDate > filterDate;
              if (operator === 'before') return dealDate < filterDate;
            }
            
            // Deal venue
            if (dealField === 'venue') {
              const dealVenue = deal.venue?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return dealVenue === filterValue;
              if (operator === 'contains') return dealVenue.includes(filterValue);
              if (operator === 'startsWith') return dealVenue.startsWith(filterValue);
            }
          }
          
          // Handle Person fields (through deal.personId)
          if (field.startsWith('person.')) {
            if (!deal.personId) return false;
            const person = personsById.get(deal.personId);
            if (!person) return false;
            
            const personField = field.replace('person.', '');
            
            // Person name
            if (personField === 'name') {
              const personName = person.name?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return personName === filterValue;
              if (operator === 'contains') return personName.includes(filterValue);
              if (operator === 'startsWith') return personName.startsWith(filterValue);
            }
            
            // Person phone
            if (personField === 'phone') {
              const personPhone = person.phone?.toLowerCase().replace(/\s+/g, '') || '';
              const filterValue = value.toLowerCase().replace(/\s+/g, '');
              if (operator === 'equals') return personPhone === filterValue;
              if (operator === 'contains') return personPhone.includes(filterValue);
              if (operator === 'startsWith') return personPhone.startsWith(filterValue);
            }
            
            // Person email
            if (personField === 'email') {
              const personEmail = person.email?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return personEmail === filterValue;
              if (operator === 'contains') return personEmail.includes(filterValue);
              if (operator === 'startsWith') return personEmail.startsWith(filterValue);
            }
            
            // Person Instagram ID
            if (personField === 'instagramId') {
              const personInstagramId = person.instagramId?.toLowerCase().trim() || '';
              const filterValue = value.toLowerCase().trim();
              // Remove @ symbol if present for comparison
              const normalizedPersonId = personInstagramId.replace(/^@/, '');
              const normalizedFilterValue = filterValue.replace(/^@/, '');
              if (operator === 'equals') return normalizedPersonId === normalizedFilterValue;
              if (operator === 'contains') return normalizedPersonId.includes(normalizedFilterValue);
              if (operator === 'startsWith') return normalizedPersonId.startsWith(normalizedFilterValue);
            }
            
            // Person event date
            if (personField === 'eventDate') {
              const personEventDate = person.eventDate;
              if (!personEventDate) return false;
              
              let filterDate: Date;
              if (value.includes('/')) {
                const [day, month, year] = value.split('/');
                filterDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
              } else {
                filterDate = new Date(value);
              }
              
              const personDate = new Date(personEventDate);
              filterDate.setHours(0, 0, 0, 0);
              personDate.setHours(0, 0, 0, 0);
              
              if (operator === 'equals') return personDate.getTime() === filterDate.getTime();
              if (operator === 'after') return personDate > filterDate;
              if (operator === 'before') return personDate < filterDate;
            }
          }
          
          return true; // Default: don't filter out if field not recognized
        });
      }
      
      // Match ANY conditions (OR logic) - at least one must match
      let customFilterAnyMatch = true;
      if (customFilterAnyConditions.length > 0) {
        customFilterAnyMatch = customFilterAnyConditions.some(condition => {
          if (!condition.field || !condition.value) return false; // Skip empty conditions for ANY
          
          const field = condition.field;
          const operator = condition.operator;
          const value = condition.value;
          
          // Handle Deal fields (same logic as ALL conditions)
          if (field.startsWith('deal.')) {
            const dealField = field.replace('deal.', '');
            
            if (dealField === 'name') {
              const dealName = deal.name?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return dealName === filterValue;
              if (operator === 'contains') return dealName.includes(filterValue);
              if (operator === 'startsWith') return dealName.startsWith(filterValue);
            }
            
            if (dealField === 'value') {
              const dealValue = deal.value || 0;
              const filterValue = parseFloat(value);
              if (isNaN(filterValue)) return false;
              if (operator === 'equals') return dealValue === filterValue;
              if (operator === 'contains') return String(dealValue).includes(value);
              if (operator === 'startsWith') return String(dealValue).startsWith(value);
            }
            
            if (dealField === 'status') {
              if (operator === 'equals') return deal.status === value;
              if (operator === 'notEquals') return deal.status !== value;
            }
            
            if (dealField === 'source') {
              if (operator === 'equals') return deal.source === value;
              if (operator === 'notEquals') return deal.source !== value;
            }
            
            if (dealField === 'subSource') {
              if (operator === 'equals') return deal.subSource === value;
              if (operator === 'notEquals') return deal.subSource !== value;
            }
            
            if (dealField === 'eventDate') {
              const eventDates = getFirstEventDate(deal);
              if (!eventDates) return false;
              
              let filterDate: Date;
              if (value.includes('/')) {
                const [day, month, year] = value.split('/');
                filterDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
              } else {
                filterDate = new Date(value);
              }
              
              const dealDate = new Date(eventDates);
              filterDate.setHours(0, 0, 0, 0);
              dealDate.setHours(0, 0, 0, 0);
              
              if (operator === 'equals') return dealDate.getTime() === filterDate.getTime();
              if (operator === 'after') return dealDate > filterDate;
              if (operator === 'before') return dealDate < filterDate;
            }
            
            if (dealField === 'createdAt' || dealField === 'updatedAt') {
              const dealDateStr = dealField === 'createdAt' ? deal.createdAt : deal.updatedAt;
              if (!dealDateStr) return false;
              
              let filterDate: Date;
              if (value.includes('/')) {
                const [day, month, year] = value.split('/');
                filterDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
              } else {
                filterDate = new Date(value);
              }
              
              const dealDate = new Date(dealDateStr);
              filterDate.setHours(0, 0, 0, 0);
              dealDate.setHours(0, 0, 0, 0);
              
              if (operator === 'equals') return dealDate.getTime() === filterDate.getTime();
              if (operator === 'after') return dealDate > filterDate;
              if (operator === 'before') return dealDate < filterDate;
            }
            
            if (dealField === 'venue') {
              const dealVenue = deal.venue?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return dealVenue === filterValue;
              if (operator === 'contains') return dealVenue.includes(filterValue);
              if (operator === 'startsWith') return dealVenue.startsWith(filterValue);
            }
          }
          
          // Handle Person fields
          if (field.startsWith('person.')) {
            if (!deal.personId) return false;
            const person = personsById.get(deal.personId);
            if (!person) return false;
            
            const personField = field.replace('person.', '');
            
            if (personField === 'name') {
              const personName = person.name?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return personName === filterValue;
              if (operator === 'contains') return personName.includes(filterValue);
              if (operator === 'startsWith') return personName.startsWith(filterValue);
            }
            
            // Person phone
            if (personField === 'phone') {
              const personPhone = person.phone?.toLowerCase().replace(/\s+/g, '') || '';
              const filterValue = value.toLowerCase().replace(/\s+/g, '');
              if (operator === 'equals') return personPhone === filterValue;
              if (operator === 'contains') return personPhone.includes(filterValue);
              if (operator === 'startsWith') return personPhone.startsWith(filterValue);
            }
            
            // Person email
            if (personField === 'email') {
              const personEmail = person.email?.toLowerCase() || '';
              const filterValue = value.toLowerCase();
              if (operator === 'equals') return personEmail === filterValue;
              if (operator === 'contains') return personEmail.includes(filterValue);
              if (operator === 'startsWith') return personEmail.startsWith(filterValue);
            }
            
            // Person Instagram ID
            if (personField === 'instagramId') {
              const personInstagramId = person.instagramId?.toLowerCase().trim() || '';
              const filterValue = value.toLowerCase().trim();
              // Remove @ symbol if present for comparison
              const normalizedPersonId = personInstagramId.replace(/^@/, '');
              const normalizedFilterValue = filterValue.replace(/^@/, '');
              if (operator === 'equals') return normalizedPersonId === normalizedFilterValue;
              if (operator === 'contains') return normalizedPersonId.includes(normalizedFilterValue);
              if (operator === 'startsWith') return normalizedPersonId.startsWith(normalizedFilterValue);
            }
            
            if (personField === 'eventDate') {
              const personEventDate = person.eventDate;
              if (!personEventDate) return false;
              
              let filterDate: Date;
              if (value.includes('/')) {
                const [day, month, year] = value.split('/');
                filterDate = new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
              } else {
                filterDate = new Date(value);
              }
              
              const personDate = new Date(personEventDate);
              filterDate.setHours(0, 0, 0, 0);
              personDate.setHours(0, 0, 0, 0);
              
              if (operator === 'equals') return personDate.getTime() === filterDate.getTime();
              if (operator === 'after') return personDate > filterDate;
              if (operator === 'before') return personDate < filterDate;
            }
          }
          
          return false; // For ANY conditions, return false if field not recognized
        });
      }
      
      return pipelineMatch && ownerVisibilityMatch && stageVisibilityMatch && statusMatch && organizationMatch && categoryMatch && managerMatch && dateMatch && searchMatch && customFilterAllMatch && customFilterAnyMatch;
    });
    
    // Debug logging to identify which filter is excluding deals
    if (import.meta.env.DEV && result.length === 0 && deals.length > 0) {
      console.log('FilteredDeals Debug - All deals filtered out:', {
        totalDeals: deals.length,
        selectedPipelineId,
        filterStatus,
        filterOrganization,
        filterCategory,
        filterManager,
        dateRange,
        searchQuery,
        sampleDeal: {
          id: deals[0].id,
          status: deals[0].status,
          organizationId: deals[0].organizationId,
          categoryId: deals[0].categoryId,
          pipelineId: deals[0].pipelineId,
          createdAt: deals[0].createdAt,
          name: deals[0].name
        }
      });
    }
    
    return result;
  }, [
    deals,
    selectedPipelineId,
    filterStatus,
    filterOrganization,
    filterCategory,
    filterManager,
    filterDealOwner,
    showPresalesDealOwnerFilter,
    searchQuery,
    personsById,
    dateRange,
    categoryLabelById,
    pipelinesById,
    customFilterAllConditions,
    customFilterAnyConditions,
    storedUser,
    userRole,
    currentUserProfile,
  ]);

  /** Handed-off deals shown on presales board (current pipeline is RM; not in Kanban columns). */
  const presalesHandoffMirrorDeals = useMemo(() => {
    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
    if (
      !shouldIncludePresalesHandedOffMirrors(currentUserProfile, viewerDealUserId, selectedPipelineId) ||
      viewerDealUserId == null ||
      selectedPipelineId == null
    ) {
      return [];
    }
    return filteredDeals.filter((d) =>
      isPresalesHandoffMirrorDeal(d, viewerDealUserId, selectedPipelineId),
    );
  }, [filteredDeals, currentUserProfile, storedUser, selectedPipelineId]);


  // Get selected pipeline
  const selectedPipeline = useMemo(() => {
    if (!selectedPipelineId) return null;
    return pipelinesById.get(selectedPipelineId) || null;
  }, [pipelinesById, selectedPipelineId]);

  // Note: dealsInSelectedPipeline removed - now using totalDealsCount from API for accurate count
  // The total count is now provided by the backend API response (totalDealsCount state)

  // Calculate financial summary for selected pipeline with all filters applied
  const financialSummary = useMemo(() => {
    if (!selectedPipelineId) return { totalValue: 0, weightedValue: 0, dealCount: 0 };
    
    // Use filteredDeals which already has all filters applied, then filter by pipeline
    const relevantDeals = filteredDeals.filter(deal => {
      return deal.pipelineId === selectedPipelineId;
    });

    // Create a map of stageId -> probability for quick lookup
    const stageProbabilityMap = new Map<number, number>();
    if (selectedPipeline) {
      selectedPipeline.stages?.forEach(stage => {
        if (stage.id && stage.probability != null) {
          stageProbabilityMap.set(stage.id, stage.probability);
        }
      });
    }

    const totalValue = relevantDeals.reduce((sum, deal) => sum + (deal.value || 0), 0);
    const weightedValue = relevantDeals.reduce((sum, deal) => {
      const dealValue = deal.value || 0;
      
      // Get probability: first from deal, then from stage, default to 100% if not set
      let probability = (deal as any).probability;
      if (probability == null && deal.stageId) {
        probability = stageProbabilityMap.get(deal.stageId) ?? null;
      }
      // If probability is still not set, default to 100% (fully certain)
      if (probability == null) {
        probability = 100;
      }

      // Calculate weighted value: deal_value × (probability / 100)
      return sum + (dealValue * probability / 100);
    }, 0);
    const dealCount = relevantDeals.length;

    return { totalValue, weightedValue, dealCount };
  }, [filteredDeals, selectedPipelineId, selectedPipeline]);

  // Get stages for selected pipeline, sorted by order
  const pipelineStages = useMemo(() => {
    if (!selectedPipeline) return [];
    const stages = selectedPipeline.stages || [];
    const shouldHideNegotiationStage = Number(selectedPipeline.organization?.id) === SPECIAL_FIELDS_ORGANIZATION_ID;
    const shouldHidePreContactSalesStages =
      isSalesRole(userRole || currentUserProfile?.role) &&
      CONTACT_MADE_OWNER_PIPELINE_IDS.has(Number(selectedPipeline.id));
    return stages
      .filter((stage) => {
        if (stage.active === false) return false;
        if (shouldHidePreContactSalesStages && isPreContactSalesHiddenStage(stage.name)) return false;
        if (shouldHidePreContactSalesStages && isNumberReceivedStageName(stage.name)) return false;
        if (!shouldHideNegotiationStage) return true;
        return stage.name?.toLowerCase().trim() !== HIDDEN_STAGE_NAME_FOR_SPECIAL_ORG;
      })
      .sort((a, b) => {
        if (a.order !== undefined && b.order !== undefined) {
          return a.order - b.order;
        }
        return (a.name || '').localeCompare(b.name || '');
      });
  }, [selectedPipeline, userRole, currentUserProfile?.role]);

  // Group deals by stage for the selected pipeline
  const dealsByStage = useMemo(() => {
    const grouped = new Map<number | 'unassigned', Deal[]>();
    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
    const shouldShowHandedOffMirrorsInQualified =
      shouldIncludePresalesHandedOffMirrors(currentUserProfile, viewerDealUserId, selectedPipelineId);
    const selectedPipelineDealIds = new Set(
      filteredDeals
        .filter((deal) => Number(deal.pipelineId) === Number(selectedPipelineId))
        .map((deal) => deal.id),
    );
    const qualifiedStage = pipelineStages.find((stage) => stage.name?.toLowerCase().trim() === 'qualified');
    
    // Initialize all stages with empty arrays
    pipelineStages.forEach(stage => {
      grouped.set(stage.id, []);
    });
    
    // Add unassigned column
    grouped.set('unassigned', []);

    // Group filtered deals by their stageId
    filteredDeals.forEach(deal => {
      // Only include deals that belong to the selected pipeline
      if (deal.pipelineId === selectedPipelineId) {
        if (deal.stageId) {
          const stageId = typeof deal.stageId === 'number' ? deal.stageId : Number(deal.stageId);
          if (grouped.has(stageId)) {
            grouped.get(stageId)!.push(deal);
          } else {
            // Stage not found in pipeline, add to unassigned
            grouped.get('unassigned')!.push(deal);
          }
        } else {
          // No stage assigned, add to unassigned
          grouped.get('unassigned')!.push(deal);
        }
      } else if (
        qualifiedStage &&
        viewerDealUserId != null &&
        shouldShowHandedOffMirrorsInQualified &&
        isPresalesHandoffMirrorDeal(deal, viewerDealUserId, selectedPipelineId) &&
        (deal.parentPresalesDealId == null || !selectedPipelineDealIds.has(deal.parentPresalesDealId))
      ) {
        grouped.get(qualifiedStage.id)!.push(deal);
      }
    });

    return grouped;
  }, [filteredDeals, selectedPipelineId, pipelineStages, storedUser, currentUserProfile]);

  // Calculate totals for each stage
  // Use API totals if available (accurate for all deals), otherwise fall back to client-side calculation (only loaded deals)
  const stageTotals = useMemo(() => {
    const isSpecialOrgPipeline = selectedPipeline?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;

    if (isSpecialOrgPipeline) {
      const totals = new Map<number | 'unassigned', { total: number; count: number }>();
      pipelineStages.forEach(stage => {
        const stageDeals = dealsByStage.get(stage.id) || [];
        const apiCount = apiStageTotals.get(stage.id)?.count;
        totals.set(stage.id, {
          total: stageDeals.reduce((sum, deal) => sum + getKanbanCardDisplayValue(deal), 0),
          count: Math.max(apiCount ?? stageDeals.length, stageDeals.length),
        });
      });
      const unassignedDeals = dealsByStage.get('unassigned') || [];
      const unassignedApiCount = apiStageTotals.get('unassigned')?.count;
      totals.set('unassigned', {
        total: unassignedDeals.reduce((sum, deal) => sum + getKanbanCardDisplayValue(deal), 0),
        count: unassignedApiCount ?? unassignedDeals.length,
      });
      return totals;
    }

    // If we have API totals, use them (they're accurate for all deals)
    if (apiStageTotals.size > 0) {
      // Ensure all stages are represented (API might not return stages with 0 deals)
      const totals = new Map<number | 'unassigned', { total: number; count: number }>();
      pipelineStages.forEach(stage => {
        totals.set(stage.id, apiStageTotals.get(stage.id) || { total: 0, count: 0 });
      });
      // Add unassigned if present in API response
      if (apiStageTotals.has('unassigned')) {
        totals.set('unassigned', apiStageTotals.get('unassigned')!);
      } else {
        totals.set('unassigned', { total: 0, count: 0 });
      }
      return totals;
    }

    // Fallback: Calculate from loaded deals (only accurate if all deals are loaded)
    const totals = new Map<number | 'unassigned', { total: number; count: number }>();
    pipelineStages.forEach(stage => {
      const stageDeals = dealsByStage.get(stage.id) || [];
      totals.set(stage.id, {
        total: stageDeals.reduce((sum, deal) => sum + (deal.value || 0), 0),
        count: stageDeals.length,
      });
    });
    // Add unassigned totals
    const unassignedDeals = dealsByStage.get('unassigned') || [];
    totals.set('unassigned', {
      total: unassignedDeals.reduce((sum, deal) => sum + (deal.value || 0), 0),
      count: unassignedDeals.length,
    });
    return totals;
  }, [apiStageTotals, dealsByStage, pipelineStages, selectedPipeline, getKanbanCardDisplayValue]);

  const visibleBoardDealsCount = useMemo(() => {
    if (!selectedPipelineId) return 0;
    let count = 0;
    dealsByStage.forEach((stageDeals) => {
      count += stageDeals.length;
    });
    return count;
  }, [dealsByStage, selectedPipelineId]);

  const apiFilteredDealsCount = useMemo(() => {
    if (apiStageTotals.size === 0) return null;
    let count = 0;
    apiStageTotals.forEach((totals) => {
      count += totals.count;
    });
    return count;
  }, [apiStageTotals]);

  const headerDealCounts = useMemo(() => {
    if (!selectedPipelineId) {
      return { visible: 0, total: 0 };
    }

    // Non-TBS pipelines should show counts aligned with filtered board/stage totals.
    if (!isTbsPipeline(selectedPipeline)) {
      return {
        visible: visibleBoardDealsCount,
        total: apiFilteredDealsCount ?? totalDealsCount,
      };
    }

    // Preserve existing behavior for TBS pipelines where status treatment differs.
    return {
      visible: deals.length,
      total: totalDealsCount,
    };
  }, [
    selectedPipelineId,
    selectedPipeline,
    visibleBoardDealsCount,
    apiFilteredDealsCount,
    totalDealsCount,
    deals.length,
  ]);

  // Stop pagination once we've loaded all filtered deals reported by stage totals
  // (or API total when stage totals are not yet available).
  useEffect(() => {
    if (!selectedPipelineId) return;
    const expectedTotal = apiFilteredDealsCount ?? totalDealsCount;
    if (expectedTotal <= 0) return;

    if (visibleBoardDealsCount >= expectedTotal && hasMoreDeals) {
      setHasMoreDeals(false);
    }
  }, [
    selectedPipelineId,
    apiFilteredDealsCount,
    totalDealsCount,
    visibleBoardDealsCount,
    hasMoreDeals,
  ]);

  // Get all stages from all pipelines (for form dropdown)

  const handleOpenModal = async () => {
    // Persons are now loaded from deals API response
    // For the modal dropdown, we use the persons already loaded from deals
    // If more persons are needed for search, they can be fetched on-demand with a smaller size
    // This avoids loading 50k persons just for the dropdown

    // Check if person name was passed from Person page
    const personNameFromState = (location.state as any)?.personName;
    let initialData = personNameFromState 
      ? { ...initialFormState, personName: personNameFromState }
      : initialFormState;
    
    // Auto-select pipeline, organization, and category based on selectedPipelineId
    if (selectedPipelineId) {
      const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId);
      if (selectedPipeline) {
        initialData.pipelineId = String(selectedPipeline.id);
        // Auto-select the organization from the selected pipeline
        if (selectedPipeline.organization?.id) {
          initialData.organizationId = String(selectedPipeline.organization.id);
        }
        // Auto-select the category from the selected pipeline
        if (selectedPipeline.category && categoryOptions.length > 0) {
          // Find matching category by comparing pipeline category with category label or id
          const matchingCategory = categoryOptions.find(cat => 
            cat.label === selectedPipeline.category || cat.id === selectedPipeline.category
          );
          if (matchingCategory) {
            initialData.categoryId = matchingCategory.id;
          }
        }
        // Auto-select the first stage of the pipeline
        if (selectedPipeline.stages && selectedPipeline.stages.length > 0) {
          const firstStage = selectedPipeline.stages.sort((a, b) => a.order - b.order)[0];
          initialData.stageId = String(firstStage.id);
        }
      }
    } else if (!initialData.pipelineId && pipelines.length > 0) {
    // Auto-select the first pipeline (or RSP if available) if no pipeline is selected
      // Try to find RSP pipeline first
      const rspPipeline = pipelines.find(p => p.name.toLowerCase() === 'rsp');
      if (rspPipeline) {
        initialData.pipelineId = String(rspPipeline.id);
        // Auto-select the organization from RSP pipeline
        if (rspPipeline.organization?.id) {
          initialData.organizationId = String(rspPipeline.organization.id);
        }
        // Auto-select the category from RSP pipeline
        if (rspPipeline.category && categoryOptions.length > 0) {
          const matchingCategory = categoryOptions.find(cat => 
            cat.label === rspPipeline.category || cat.id === rspPipeline.category
          );
          if (matchingCategory) {
            initialData.categoryId = matchingCategory.id;
          }
        }
      } else {
        // Otherwise, select the first pipeline
        initialData.pipelineId = String(pipelines[0].id);
        // Auto-select the organization from the first pipeline
        if (pipelines[0].organization?.id) {
          initialData.organizationId = String(pipelines[0].organization.id);
        }
        // Auto-select the category from the first pipeline
        if (pipelines[0].category && categoryOptions.length > 0) {
          const matchingCategory = categoryOptions.find(cat => 
            cat.label === pipelines[0].category || cat.id === pipelines[0].category
          );
          if (matchingCategory) {
            initialData.categoryId = matchingCategory.id;
          }
        }
      }
    }
    
    setFormData(initialData);
    setModalError(null);
    setDetailError(null);
    setSelectedLabelIds([]);
    setLabelsDropdownOpen(false);
    setPersonSuggestionsLimit(10); // Reset limit when opening modal
    setIsModalOpen(true);
    
    // Clear the state after using it
    if (personNameFromState) {
      window.history.replaceState({}, document.title);
    }
  };

  const handleExportToExcel = async () => {
    // Prepare data with all related entities
    const exportData = filteredDeals.map(deal => {
      const person = deal.personId ? persons.find(p => p.id === deal.personId) || null : null;
      const organization = deal.organizationId ? organizations.find(o => o.id === deal.organizationId) || null : null;
      const pipeline = deal.pipelineId ? pipelines.find(p => p.id === deal.pipelineId) || null : null;
      const stage = pipeline && deal.stageId 
        ? pipeline.stages?.find(s => s.id === deal.stageId) || null 
        : null;
      const owner = deal.ownerId ? users.find(u => u.id === deal.ownerId) || null : null;

      return {
        deal,
        person,
        organization,
        pipeline,
        stage,
        owner,
      };
    });

    // Generate filename with current date and filters
    const dateStr = new Date().toISOString().split('T')[0];
    const statusStr = filterStatus === 'all' ? 'all' : filterStatus;
    const pipelineStr = selectedPipeline?.name ? selectedPipeline.name.replace(/[^a-zA-Z0-9]/g, '_') : 'all';
    const filename = `deals_${statusStr}_${pipelineStr}_${dateStr}.xlsx`;

    await exportDealsToExcel(exportData, filename);
  };

  const handleCloseModal = () => {
    if (isSubmitting) {
      return;
    }
    setIsModalOpen(false);
    setDetailError(null);
    setFormData(initialFormState);
    setSelectedLabelIds([]);
    setLabelsDropdownOpen(false);
    setNewLabelModalOpen(false);
    hasHandledOpenModal.current = false;
    // Clear location state to prevent modal from reopening
    navigate(location.pathname, { replace: true, state: {} });
  };

  // Load labels when modal opens
  useEffect(() => {
    if (isModalOpen) {
      labelsApi.list()
        .then(setLabels)
        .catch((error) => {
          console.error('Failed to load labels:', error);
          setLabels([]);
        });
    }
  }, [isModalOpen]);

  // Note: We no longer load all persons when modal opens to avoid the expensive 50k+ person fetch.
  // Instead, we rely on:
  // 1. Persons already loaded from deals (persons state is populated from deals API)
  // 2. Search-based API calls via fetchPersonSuggestions when user types (handles name, phone, Instagram)
  // This is much more efficient and only fetches what's needed based on user input.

  const handleCreateLabel = async () => {
    if (!newLabelName.trim()) return;
    
    try {
      const createdLabel = await labelsApi.create({
        name: newLabelName.trim(),
        color: newLabelColor,
      });
      
      setLabels([...labels, createdLabel]);
      setNewLabelName('');
      setNewLabelColor('#FFC107');
      setNewLabelModalOpen(false);
      setSelectedLabelIds(prev => [...prev, createdLabel.id]);
    } catch (error) {
      console.error('Failed to create label:', error);
      alert('Failed to create label');
    }
  };

  // Person search function - handles separate fields for name, phone, and Instagram
  // When multiple fields have values, uses AND logic (all must match)
  const performPersonSearch = useCallback(async (
    nameQuery: string,
    phoneQueryRaw: string,
    instaQuery: string,
  ) => {
    const trimmedName = nameQuery.trim();
    const trimmedPhone = phoneQueryRaw.trim();
    const trimmedInsta = instaQuery.trim();

    // Determine which fields have values
    const hasName = trimmedName.length > 0;
    const hasPhone = trimmedPhone.length > 0;
    const hasInstagram = trimmedInsta.length > 0;

    // Require at least one field with minimum 2 characters
    const nameValid = hasName && trimmedName.length >= 2;
    const phoneValid = hasPhone && trimmedPhone.length >= 2;
    const instaValid = hasInstagram && trimmedInsta.length >= 2;

    if (!nameValid && !phoneValid && !instaValid) {
      setFilteredPersons([]);
      setIsSearchingPersons(false);
      setShowPersonSuggestions(false);
      currentPersonSearchQueryRef.current = '';
      return;
    }

    // Cancel any previous search request
    if (personSearchAbortControllerRef.current) {
      personSearchAbortControllerRef.current.abort();
    }

    // Create new AbortController for this search
    const abortController = new AbortController();
    personSearchAbortControllerRef.current = abortController;
    
    // Update current search query ref
    const queryKey = `${trimmedName}|${trimmedPhone}|${trimmedInsta}`;
    currentPersonSearchQueryRef.current = queryKey;

    setIsSearchingPersons(true);
    try {
      // Build search term: use the field with the most specific value
      // Priority: phone > instagram > name (more unique identifiers first)
      const searchTerm = phoneValid ? trimmedPhone : (instaValid ? trimmedInsta : trimmedName);
      
      // Use unrestricted search endpoint for person picker in create deal modal
      const response = await personsApi.searchUnrestricted(searchTerm, {
        page: 0,
        size: 50,
        sort: 'name,asc',
      });

      const apiPersons = response.content ?? [];
      
      // Only update results if this is still the current search query
      // This prevents stale results from overwriting newer searches
      if (currentPersonSearchQueryRef.current === queryKey && !abortController.signal.aborted) {
        // Filter results to match ALL fields that have values (AND logic)
        // Since we have separate fields, all filled fields must match
        const filtered = apiPersons.filter((p) => {
          const personName = (p.name || '').toLowerCase().trim();
          const personPhoneRaw = p.phone || '';
          const personPhone = personPhoneRaw.toLowerCase().replace(/\s+/g, '');
          const personInstagram = (p.instagramId || '').toLowerCase().trim();
          const personEmail = (p.email || '').toLowerCase().trim();

          // Check if ALL specified fields match (AND logic)
          let allMatch = true;

          // Name query: must match name or email if name field has value
          if (hasName) {
            const nameMatches = personName.includes(trimmedName.toLowerCase()) || 
                               personEmail.includes(trimmedName.toLowerCase());
            if (!nameMatches) {
              allMatch = false;
            }
          }

          // Phone query: must match phone if phone field has value
          if (hasPhone && allMatch) {
            const phoneMatches = personPhone.includes(trimmedPhone.toLowerCase()) || 
                               personPhoneRaw.toLowerCase().includes(trimmedPhone.toLowerCase());
            if (!phoneMatches) {
              allMatch = false;
            }
          }

          // Instagram query: must match instagram if instagram field has value
          if (hasInstagram && allMatch) {
            const instaMatches = personInstagram.includes(trimmedInsta.toLowerCase());
            if (!instaMatches) {
              allMatch = false;
            }
          }

          return allMatch;
        });

        setFilteredPersons(filtered);
        setPersonSuggestionsLimit(10);
        setShowPersonSuggestions(true);
      }
    } catch (err: any) {
      // Ignore abort errors
      if (err.name === 'AbortError' || err.name === 'CanceledError') {
        return;
      }
      // Only update state if this is still the current search
      if (currentPersonSearchQueryRef.current === queryKey) {
        console.error('Person search failed:', err);
        setFilteredPersons([]);
      }
    } finally {
      // Only update loading state if this is still the current search
      if (currentPersonSearchQueryRef.current === queryKey) {
        setIsSearchingPersons(false);
      }
    }
  }, []);

  // Debounced person search - similar to GlobalSearch pattern
  useEffect(() => {
    if (!isModalOpen) {
      // Cancel any pending search when modal closes
      if (personSearchAbortControllerRef.current) {
        personSearchAbortControllerRef.current.abort();
        personSearchAbortControllerRef.current = null;
      }
      currentPersonSearchQueryRef.current = '';
      setFilteredPersons([]);
      setShowPersonSuggestions(false);
      setIsSearchingPersons(false);
      return;
    }

    const nameQuery = (formData.personName || '').trim();
    const phoneQuery = (formData.personPhone || '').trim();
    const instaQuery = (formData.personInstagramId || '').trim();

    // If all fields are empty, clear results
    if (!nameQuery && !phoneQuery && !instaQuery) {
      setFilteredPersons([]);
      setShowPersonSuggestions(false);
      setIsSearchingPersons(false);
      currentPersonSearchQueryRef.current = '';
      return;
    }

    // Show suggestions when there's a query (will be populated by search)
    setShowPersonSuggestions(true);

    const timeoutId = setTimeout(() => {
      performPersonSearch(nameQuery, phoneQuery, instaQuery);
    }, 300); // 300ms debounce, same as GlobalSearch

    return () => {
      clearTimeout(timeoutId);
      // Cancel pending request if query changes before timeout
      if (personSearchAbortControllerRef.current) {
        personSearchAbortControllerRef.current.abort();
        personSearchAbortControllerRef.current = null;
      }
    };
  }, [formData.personName, formData.personPhone, formData.personInstagramId, isModalOpen, performPersonSearch]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (personSearchAbortControllerRef.current) {
        personSearchAbortControllerRef.current.abort();
      }
    };
  }, []);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = event.target;
    const checked = event.target instanceof HTMLInputElement ? event.target.checked : undefined;
    setFormData((prev) => {
      const isBooleanField =
        name === 'includePlanning' ||
        name === 'includeDecor' ||
        name === 'includeVenue' ||
        name === 'includeTotal';
      const newData = {
        ...prev,
        [name]: isBooleanField ? !!checked : value,
      };
      
      // Organization: default to first pipeline for that org (ordered); user can pick another in the filtered list
      if (name === 'organizationId' && value) {
        const organizationId = Number(value);
        const matches = allPipelines.filter(
          (p) => p.organization?.id === organizationId && !p.isDeleted,
        );
        const ordered = getOrderedPipelines(matches);
        if (ordered.length > 0) {
          const pick = ordered[0];
          newData.pipelineId = String(pick.id);
          const sortedStages = pick.stages?.slice().sort((a, b) => a.order - b.order) ?? [];
          newData.stageId = sortedStages[0] ? String(sortedStages[0].id) : '';
        } else {
          newData.pipelineId = '';
          newData.stageId = '';
        }

        const selectedOrg = organizationsById.get(organizationId);
        const orgCategoryOption = resolveCategoryOption(selectedOrg?.category);
        if (orgCategoryOption) {
          newData.categoryId = orgCategoryOption.id;
        }
      }

      if (name === 'organizationId' && !value) {
        newData.pipelineId = '';
        newData.stageId = '';
      }

      // Pipeline: when user picks a pipeline (including switching among org pipelines), set first stage and sync category
      if (name === 'pipelineId' && value) {
        const pipelineId = Number(value);
        const selectedPipeline = allPipelines.find((p) => p.id === pipelineId);
        if (selectedPipeline?.stages && selectedPipeline.stages.length > 0) {
          const firstStage = selectedPipeline.stages.slice().sort((a, b) => a.order - b.order)[0];
          newData.stageId = String(firstStage.id);
        } else {
          newData.stageId = '';
        }
        const pipelineCategoryOption = resolveCategoryOption(selectedPipeline?.category);
        if (pipelineCategoryOption) {
          newData.categoryId = pipelineCategoryOption.id;
        }
      }
      
      // If source changes, clear subSource if source is not "Direct"
      if (name === 'source') {
        if (value !== 'Direct') {
          newData.subSource = '';
        }
      }
      
      // If any of the person-identifying fields are being changed, clear personId
      // The debounced search effect will handle searching
      if (name === 'personName' || name === 'personPhone' || name === 'personInstagramId') {
        // Clear personId when user changes search fields (they're searching for a different person)
        newData.personId = '';
      }

      // Hide and clear special fields unless selected pipeline belongs to organization 117.
      const nextPipelineId = newData.pipelineId ? Number(newData.pipelineId) : null;
      const nextPipeline = nextPipelineId
        ? allPipelines.find((p) => p.id === nextPipelineId)
        : null;
      const showSpecialFields = nextPipeline?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;
      if (!showSpecialFields) {
        newData.includePlanning = false;
        newData.includeDecor = false;
        newData.includeVenue = false;
        newData.includeTotal = false;
        newData.planningBudget = '';
        newData.decorBudget = '';
        newData.venueBudget = '';
        newData.planningValue = '';
        newData.decorValue = '';
        newData.venueValue = '';
        newData.totalBudget = '';
        newData.totalValue = '';
      }
      
      return newData;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formData.name.trim()) {
      setModalError('Deal name is required.');
      return;
    }

    // Validate that contact person is provided
    if (!formData.personName.trim()) {
      setModalError('Contact person is required.');
      return;
    }

    // Validate that deal source is provided
    if (!formData.source.trim()) {
      setModalError('Deal source is required.');
      return;
    }

    // Validate that deal sub-source is provided if source is "Direct"
    if (formData.source === 'Direct' && !formData.subSource.trim()) {
      setModalError('Deal sub-source is required when source is Direct.');
      return;
    }

    if (formData.organizationId && formData.pipelineId) {
      const orgId = Number(formData.organizationId);
      const selectedPipe = allPipelines.find((p) => p.id === Number(formData.pipelineId));
      if (
        selectedPipe?.organization?.id != null &&
        selectedPipe.organization.id !== orgId
      ) {
        setModalError('Selected pipeline must belong to the selected organization.');
        return;
      }
    }

    // Try to find person by ID if personId is already set (from dropdown selection),
    // otherwise find by name if personName is provided, or create a new person
    let personId: number | undefined = undefined;
    let personHasPhone = false;
    if (formData.personName.trim()) {
      // First check if personId is already set (from dropdown selection)
      if (formData.personId && formData.personId.trim()) {
        const selectedPersonId = Number(formData.personId);
        if (!isNaN(selectedPersonId)) {
          // Find the person by ID in the cached list
          const selectedPerson = persons.find(p => p.id === selectedPersonId);
          if (selectedPerson) {
            personId = selectedPerson.id;
            personHasPhone = !!(selectedPerson.phone && selectedPerson.phone.trim().length > 0);
            console.log(`✓ Using selected person from dropdown: ID=${selectedPerson.id}, Name="${selectedPerson.name}", Phone="${selectedPerson.phone}", personHasPhone=${personHasPhone}`);
          } else {
            // Person ID is set but not found in cache, fetch from API
            try {
              const fetchedPerson = await personsApi.get(selectedPersonId);
              personId = fetchedPerson.id;
              personHasPhone = !!(fetchedPerson.phone && fetchedPerson.phone.trim().length > 0);
              console.log(`✓ Fetched person from API: ID=${fetchedPerson.id}, Name="${fetchedPerson.name}", Phone="${fetchedPerson.phone}", personHasPhone=${personHasPhone}`);
            } catch (err: any) {
              console.log(`✗ Person ID ${selectedPersonId} not found, will try to find by name or create new`);
              // Fall through to name-based lookup
            }
          }
        }
      }
      
      // If personId is still not set, try to find by name, phone, or Instagram
      if (!personId) {
        const searchName = formData.personName.toLowerCase().trim();
        const searchPhoneRaw = formData.personPhone.trim();
        const searchPhone = searchPhoneRaw.toLowerCase().replace(/\s+/g, '');
        const searchInstagram = formData.personInstagramId.toLowerCase().trim();
        
        console.log(`Looking for person with: name="${formData.personName}", phone="${formData.personPhone}", instagram="${formData.personInstagramId}"`);
        console.log(`Available persons (${persons.length}):`, persons.map(p => ({ id: p.id, name: p.name, phone: p.phone, instagramId: p.instagramId })));
        
        // Search by name, phone, or Instagram (matching the same logic used in filtering)
        let foundPerson = persons.find((p) => {
          const personName = (p.name || '').toLowerCase().trim();
          const personPhoneRaw = p.phone || '';
          const personPhone = personPhoneRaw.toLowerCase().replace(/\s+/g, '');
          const personInstagram = (p.instagramId || '').toLowerCase().trim();
          const personEmail = (p.email || '').toLowerCase().trim();
          
          // Match by name (exact match) or email
          if (searchName) {
            if (personName === searchName || personEmail === searchName) {
              return true;
            }
          }
          
          // Match by phone (exact match)
          if (searchPhone) {
            if (personPhone === searchPhone || personPhoneRaw.toLowerCase() === searchPhoneRaw.toLowerCase()) {
              return true;
            }
          }
          
          // Match by Instagram (exact match, case-insensitive)
          if (searchInstagram) {
            if (personInstagram === searchInstagram) {
              return true;
            }
          }
          
          return false;
        });
        
        // If not found in local cache, try API search
        if (!foundPerson && (searchName || searchPhone || searchInstagram)) {
          try {
            const searchTerm = searchPhone || searchInstagram || searchName;
            // Use unrestricted search endpoint for person picker in create deal modal
            const response = await personsApi.searchUnrestricted(searchTerm, {
              page: 0,
              size: 50,
              sort: 'name,asc',
            });
            
            const apiPersons = response.content ?? [];
            if (apiPersons.length > 0) {
              // Find exact match from API results
              foundPerson = apiPersons.find((p) => {
                const personName = (p.name || '').toLowerCase().trim();
                const personPhoneRaw = p.phone || '';
                const personPhone = personPhoneRaw.toLowerCase().replace(/\s+/g, '');
                const personInstagram = (p.instagramId || '').toLowerCase().trim();
                const personEmail = (p.email || '').toLowerCase().trim();
                
                // Match by name (exact match) or email
                if (searchName) {
                  if (personName === searchName || personEmail === searchName) {
                    return true;
                  }
                }
                
                // Match by phone (exact match)
                if (searchPhone) {
                  if (personPhone === searchPhone || personPhoneRaw.toLowerCase() === searchPhoneRaw.toLowerCase()) {
                    return true;
                  }
                }
                
                // Match by Instagram (exact match, case-insensitive)
                if (searchInstagram) {
                  if (personInstagram === searchInstagram) {
                    return true;
                  }
                }
                
                return false;
              });
            }
          } catch (err: any) {
            console.warn('Failed to search persons via API:', err);
            // Continue with local search results
          }
        }
        
        if (foundPerson) {
          personId = foundPerson.id;
          console.log(`✓ Found person: ID=${foundPerson.id}, Name="${foundPerson.name}", Phone="${foundPerson.phone}", Instagram="${foundPerson.instagramId}"`);
          
          // Use cached person data from the persons array (already loaded and refreshed)
          personHasPhone = !!(foundPerson.phone && foundPerson.phone.trim().length > 0);
          console.log(`✓ Using cached person data for "${foundPerson.name}": phone="${foundPerson.phone}", personHasPhone=${personHasPhone}`);
        } else {
          console.log(`✗ Person not found in cache or API, will create new person`);
          // Person doesn't exist, create a new one
          try {
            const newPerson = await personsApi.create({
              name: formData.personName.trim(),
              phone: formData.personPhone.trim() || undefined,
              instagramId: formData.personInstagramId.trim() || undefined,
            });
            personId = newPerson.id;
            personHasPhone = !!(newPerson.phone && newPerson.phone.trim().length > 0);
            console.log(`✓ Created new person: ID=${newPerson.id}, Name="${newPerson.name}", Phone="${newPerson.phone}", personHasPhone=${personHasPhone}`);
            // Reload deals to get updated persons (persons are included in deals response)
            await loadDeals();
          } catch (err: any) {
            const message = err?.response?.data?.message || err?.message || 'Failed to create person.';
            setModalError(message);
            setIsSubmitting(false);
            return;
          }
        }
      }
    } else {
      console.log('No person name provided, skipping person lookup');
    }

    const trimmedCategory = formData.categoryId?.trim();
    let resolvedCategory: number | string | undefined;
    if (trimmedCategory && trimmedCategory.length > 0) {
      const numericVal = Number(trimmedCategory);
      if (!Number.isNaN(numericVal) && trimmedCategory === String(numericVal)) {
        resolvedCategory = numericVal;
      } else {
        resolvedCategory = trimmedCategory;
      }
    }

    // For diverted deals, use the pipeline's organization instead of the form's organizationId
    let organizationId = formData.organizationId ? Number(formData.organizationId) : undefined;
    if (formData.label === 'DIVERT' && formData.pipelineId) {
      const selectedPipeline = pipelines.find(p => p.id === Number(formData.pipelineId));
      if (selectedPipeline?.organization?.id) {
        organizationId = selectedPipeline.organization.id;
      }
    }

    // Determine stage based on person's phone number - ALWAYS set based on phone, not manual selection
    let stageId: number | undefined = undefined;
    
    console.log(`=== Stage Assignment Logic ===`);
    console.log(`Person ID: ${personId}, Person Has Phone: ${personHasPhone}, Pipeline ID: ${formData.pipelineId}, Manual Stage ID: ${formData.stageId}`);
    
    if (personId && formData.pipelineId) {
      const selectedPipeline = pipelines.find(p => p.id === Number(formData.pipelineId));
      if (selectedPipeline) {
        console.log(`Pipeline found: "${selectedPipeline.name}" with ${selectedPipeline.stages.length} stages`);
        console.log(`Pipeline stages:`, selectedPipeline.stages.map(s => ({ id: s.id, name: s.name })));
        
        // Find stages by name (case-insensitive, flexible matching)
        const leadInStage = selectedPipeline.stages.find(s => {
          const stageName = s.name.toLowerCase().trim();
          return stageName === 'lead in' || stageName === 'leadin' || stageName === 'lead-in';
        });
        const numberCapturedStage = selectedPipeline.stages.find(s => {
          const stageName = s.name.toLowerCase().trim();
          return stageName === 'number captured' || stageName === 'number-captured' || stageName === 'numbercaptured';
        });
        const qualifiedStage = selectedPipeline.stages.find(s => {
          const stageName = s.name.toLowerCase().trim();
          return stageName === 'qualified';
        });
        const numberReceivedStage = findBrideSideNumberReceivedStage(selectedPipeline.stages);
        const pipelineIsTbs = isTbsPipeline(selectedPipeline);
        const brideStylePhoneRouting = isBrideStylePresalesPipelineId(selectedPipeline.id);

        console.log(`Lead In Stage: ${leadInStage ? `Found (ID: ${leadInStage.id}, Name: "${leadInStage.name}")` : 'NOT FOUND'}`);
        console.log(`Number Captured Stage: ${numberCapturedStage ? `Found (ID: ${numberCapturedStage.id}, Name: "${numberCapturedStage.name}")` : 'NOT FOUND'}`);
        console.log(`Number Received Stage (58/67): ${numberReceivedStage ? `Found (ID: ${numberReceivedStage.id}, Name: "${numberReceivedStage.name}")` : 'NOT FOUND'}`);
        console.log(`Qualified Stage: ${qualifiedStage ? `Found (ID: ${qualifiedStage.id}, Name: "${qualifiedStage.name}")` : 'NOT FOUND'}`);
        
        // ALWAYS auto-assign stage based on phone number - PRIORITY OVER MANUAL SELECTION
        // Revaah (58) + The Bride Side (67): phone → Number Received. TBS-marked pipelines: Number Captured. Others: Qualified.
        if (personHasPhone) {
          const targetStageForPhone = brideStylePhoneRouting
            ? numberReceivedStage
            : pipelineIsTbs
              ? numberCapturedStage
              : qualifiedStage;
          if (targetStageForPhone) {
          stageId = targetStageForPhone.id;
            const phoneStageLabel = brideStylePhoneRouting
              ? 'Number Received'
              : pipelineIsTbs
                ? 'Number Captured'
                : 'Qualified';
            console.log(`✓✓✓ Person has phone (${personHasPhone}), FORCING stage to ${phoneStageLabel} (ID: ${targetStageForPhone.id}, Name: "${targetStageForPhone.name}")`);
          } else {
            const missingLabel = brideStylePhoneRouting
              ? 'Number Received'
              : pipelineIsTbs
                ? 'Number Captured'
                : 'Qualified';
            console.error(`❌ Person has phone but ${missingLabel} stage not found in pipeline "${selectedPipeline.name}"!`);
            console.error(`Available stages: ${selectedPipeline.stages.map(s => s.name).join(', ')}`);
            // If target stage not found but person has phone, still try to use lead in or fallback.
            if (leadInStage) {
          stageId = leadInStage.id;
              console.warn(`⚠ Using Lead In stage as fallback: ${leadInStage.id}`);
            } else if (formData.stageId) {
              stageId = Number(formData.stageId);
              console.warn(`⚠ Using manually selected stage as fallback: ${stageId}`);
            } else if (selectedPipeline.stages.length > 0) {
              stageId = selectedPipeline.stages[0].id;
              console.warn(`⚠ Using first stage as fallback: ${stageId}`);
            }
          }
        } else {
          if (leadInStage) {
            stageId = leadInStage.id;
            console.log(`✓ Person has no phone, setting stage to Lead In (ID: ${leadInStage.id}, Name: "${leadInStage.name}")`);
          } else {
            console.warn(`⚠ Person has no phone but Lead In stage not found in pipeline. Available stages: ${selectedPipeline.stages.map(s => s.name).join(', ')}`);
          // Fallback: use manually selected stage if available, or first stage
          if (formData.stageId) {
            stageId = Number(formData.stageId);
            console.log(`Using manually selected stage: ${stageId}`);
          } else if (selectedPipeline.stages.length > 0) {
            stageId = selectedPipeline.stages[0].id;
            console.log(`Using first stage as fallback: ${stageId}`);
          }
        }
      }
      } else {
        console.error(`❌ Pipeline ${formData.pipelineId} not found in pipelines list!`);
        console.log(`Available pipelines:`, pipelines.map(p => ({ id: p.id, name: p.name })));
        // Fallback to manual stage if pipeline not found
        if (formData.stageId) {
      stageId = Number(formData.stageId);
          console.log(`Using manually selected stage as fallback: ${stageId}`);
        }
      }
    } else {
      if (!personId) {
        console.log(`No person ID, cannot auto-assign stage based on phone`);
      }
      if (!formData.pipelineId) {
        console.log(`No pipeline ID, cannot auto-assign stage based on phone`);
      }
      // If no person or pipeline, use manually selected stage or first stage of pipeline
      if (formData.stageId) {
        stageId = Number(formData.stageId);
        console.log(`Using manually selected stage: ${stageId}`);
      } else if (formData.pipelineId) {
        // If no manual stage selected but pipeline is selected, use first stage
        const selectedPipeline = pipelines.find(p => p.id === Number(formData.pipelineId));
        if (selectedPipeline && selectedPipeline.stages && selectedPipeline.stages.length > 0) {
          const firstStage = selectedPipeline.stages.sort((a, b) => a.order - b.order)[0];
          stageId = firstStage.id;
          console.log(`No manual stage selected, using first stage of pipeline: ${stageId} (${firstStage.name})`);
        }
      }
    }
    
    console.log(`=== Final Stage ID: ${stageId} ===`);

    const selectedPipelineForOwner = formData.pipelineId
      ? pipelines.find(p => p.id === Number(formData.pipelineId))
      : null;
    const isSpecialFieldsPipeline =
      selectedPipelineForOwner?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;
    const parseOptionalNumber = (raw: string): number | undefined => {
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : undefined;
    };
    const pipelineManagerOwnerId = selectedPipelineForOwner
      ? getTeamManagerFromPipeline(selectedPipelineForOwner)
      : null;
    const pipelineIsTbs = isTbsPipeline(selectedPipelineForOwner);
    const tbsAssociatedOwnerId = getTbsPipelineAssociatedUserId(selectedPipelineForOwner);
    const currentRoleUpper = (storedUser?.role || currentUserProfile?.role || '').toUpperCase();
    const isCurrentUserTbs =
      currentUserProfile?.isTbsUser === true || currentRoleUpper.startsWith('TBS_');
    const ownerIdWhenNoPipelineManager =
      isCurrentUserTbs && storedUser?.userId ? Number(storedUser.userId) : undefined;
    const resolvedOwnerId = pipelineIsTbs
      ? (tbsAssociatedOwnerId ?? pipelineManagerOwnerId ?? undefined)
      : (pipelineManagerOwnerId ?? ownerIdWhenNoPipelineManager);

    // Do not hard-block on missing pipeline manager in frontend.
    // Backend should decide final validation rules for this flow.

    // Log the final payload to verify stageId is set correctly
    console.log(`=== Creating Deal Payload ===`);
    console.log(`Name: ${formData.name.trim()}`);
    console.log(`Person ID: ${personId}`);
    console.log(`Pipeline ID: ${formData.pipelineId ? Number(formData.pipelineId) : undefined}`);
    console.log(`Stage ID: ${stageId} ${stageId ? '(AUTO-ASSIGNED)' : '(NOT SET!)'}`);
    console.log(`Organization ID: ${organizationId}`);

    // Build event dates + per-date event types for backend
    const rawEventDates = formData.eventDates && formData.eventDates.length > 0
      ? formData.eventDates
      : [];

    const validEventRows = rawEventDates
      .map((date, index) => ({
        date: (date || '').trim(),
        eventType: (formData.eventDateTypes && formData.eventDateTypes[index]) || formData.eventType || '',
      }))
      .filter(row => row.date !== '');

    const payload: any = {
      name: formData.name.trim(),
      status: formData.status,
      personId: personId,
      pipelineId: formData.pipelineId ? Number(formData.pipelineId) : undefined,
      stageId: stageId, // This should be set based on phone number
      organizationId: organizationId,
      categoryId: resolvedCategory,
      label: formData.label ? formData.label : undefined,
      // Only send labelId (legacy) if we have exactly 1 label, otherwise send labelIds
      labelId: selectedLabelIds.length === 1 ? selectedLabelIds[0] : undefined, // Legacy support for single label
      // Always send labelIds array (empty array [] clears labels, undefined means no change)
      labelIds: selectedLabelIds.length > 0 ? selectedLabelIds : [],
      source: formData.source ? (formData.source as DealSource) : undefined,
      subSource: (formData.source === 'Direct' && formData.subSource) ? (formData.subSource as DealSubSource) : undefined,
      referencedDealId: formData.referencedDealId ? Number(formData.referencedDealId) : undefined,
      // Legacy / global event type (backend still reads this as a fallback)
      eventType: formData.eventType ? formData.eventType : (validEventRows[0]?.eventType || undefined),
      venue: formData.venue ? formData.venue : undefined,
      // New multi-date + per-date event types
      eventDates: validEventRows.length > 0 ? validEventRows.map(r => r.date) : null,
      eventDateDetails: validEventRows.length > 0
        ? validEventRows.map(r => ({
            date: r.date,
            eventType: r.eventType && r.eventType.trim() ? r.eventType.trim() : null,
          }))
        : null,
      city: formData.city ? formData.city.trim() : undefined,
      ownerId: resolvedOwnerId,
      ...(isSpecialFieldsPipeline
        ? {
            planningBudget: formData.includePlanning ? parseOptionalNumber(formData.planningBudget) : undefined,
            decorBudget: formData.includeDecor ? parseOptionalNumber(formData.decorBudget) : undefined,
            venueBudget: formData.includeVenue ? parseOptionalNumber(formData.venueBudget) : undefined,
            planningValue: formData.includePlanning ? parseOptionalNumber(formData.planningValue) : undefined,
            decorValue: formData.includeDecor ? parseOptionalNumber(formData.decorValue) : undefined,
            venueValue: formData.includeVenue ? parseOptionalNumber(formData.venueValue) : undefined,
            totalBudget: formData.includeTotal ? parseOptionalNumber(formData.totalBudget) : undefined,
            totalValue: formData.includeTotal ? parseOptionalNumber(formData.totalValue) : undefined,
          }
        : {}),
    };

    // For diverted deals, omit the value field - backend automatically sets it to 0
    // For other deals, include value if provided
    if (formData.label !== 'DIVERT' && formData.value) {
      payload.value = Number(formData.value);
    }

    setIsSubmitting(true);
    setModalError(null);
    try {
      // Set createdBy to 'USER' when creating from frontend
      const createPayload: DealCreateRequest = {
        ...payload,
        createdBy: 'USER',
      };
      console.log('Creating deal with payload:', createPayload);
      console.log('Selected label IDs:', selectedLabelIds);
      const createdDeal = await dealsApi.create(createPayload);
      console.log('Created deal response:', createdDeal);
      console.log('Created deal labels:', createdDeal.labels);
      console.log('Created deal labelIds:', createdDeal.labelIds);
      console.log('Created deal label (legacy):', createdDeal.label);
      console.log('Created deal labelId (legacy):', createdDeal.labelId);
      await loadDeals(createdDeal.id);
      // Refresh stage totals after creating a new deal
      loadStageTotals(createdDeal.pipelineId ?? selectedPipelineId);
      
      // Check if deal was created in Qualified stage and create activities
      // Only create activities from frontend if deal was NOT created by bot
      if (createdDeal.pipelineId && createdDeal.stageId && createdDeal.createdBy !== 'BOT') {
        const pipeline = pipelines.find(p => p.id === createdDeal.pipelineId);
        if (pipeline) {
          const currentStage = pipeline.stages.find(s => s.id === createdDeal.stageId);
          if (currentStage) {
            const stageName = currentStage.name.toLowerCase().trim();
            const isQualified = stageName === 'qualified';
            if (isQualified) {
              await createQualifiedStageActivities(createdDeal);
            }
          }
        }
      }
      
      setIsModalOpen(false);
      setFormData(initialFormState);
      setSelectedDeal(createdDeal);
      hasHandledOpenModal.current = false;
      // Clear location state to prevent modal from reopening
      navigate(location.pathname, { replace: true, state: {} });
      // Show success confirmation pop-up with link to the new deal
      setCreatedDealName(createdDeal.name);
      setCreatedDealId(createdDeal.id);
      setShowSuccessConfirmation(true);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to create deal.';
      setModalError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusUpdate = async (dealId: number, nextStatus: DealStatus) => {
    // Find the deal
    const deal = deals.find(d => d.id === dealId);
    if (!deal) {
      setError('Deal not found');
      return;
    }

    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
    if (
      selectedPipelineId != null &&
      viewerDealUserId != null &&
      shouldIncludePresalesHandedOffMirrors(currentUserProfile, viewerDealUserId, selectedPipelineId) &&
      isPresalesHandoffMirrorDeal(deal, viewerDealUserId, selectedPipelineId)
    ) {
      const errorMessage =
        'This deal was handed off. Status updates happen on the Relationship Manager pipeline.';
      setError(errorMessage);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setError(null);
      }, 5000);
      return;
    }

    // If marking as LOST, show the modal to select a reason
    if (nextStatus === 'LOST') {
      setMarkAsLostDealId(dealId);
      return;
    }

    // Validate when marking as WON
    if (nextStatus === 'WON') {
      // Check if deal is in Qualified stage (only validate activities for deals in Qualified stage)
    const pipeline = pipelines.find(p => p.id === deal.pipelineId);
      let hasIncompleteActivities = false;
      
    if (pipeline) {
      const currentStage = pipeline.stages.find(s => s.id === deal.stageId);
      if (currentStage) {
        const currentStageName = currentStage.name.toLowerCase().trim();
        const isCurrentlyQualified = currentStageName === 'qualified';
        
          // Only validate activities if deal is in Qualified stage
        if (isCurrentlyQualified) {
          // Check if deal has incomplete activities
            hasIncompleteActivities = await checkIncompleteActivities(deal);
          
          if (hasIncompleteActivities) {
              const errorMessage = 'Please complete the assigned activities first to mark the deal as WON.';
            setError(errorMessage);
            setShowErrorToast(true);
            // Auto-hide after 5 seconds
            setTimeout(() => {
              setShowErrorToast(false);
              setError(null);
            }, 5000);
            return;
          }
        }
      }
      }
      
      try {
        const mappings = await calendarApi.getDealEventTypesByDate(dealId);
        if (Array.isArray(mappings) && mappings.length > 0) {
          setWonModalEventMappings(mappings.map((mapping) => ({
            eventDate: mapping.eventDate || '',
            eventType: mapping.eventType || '',
            team: mapping.team || '',
          })));
        } else {
          setWonModalEventMappings([{
            eventDate: getFirstEventDate(deal) || '',
            eventType: deal.eventType || '',
            team: '',
          }]);
        }
      } catch (error) {
        console.warn('Failed to fetch deal event mapping for won modal:', error);
        setWonModalEventMappings([{
          eventDate: getFirstEventDate(deal) || '',
          eventType: deal.eventType || '',
          team: '',
        }]);
      }

      // Always show modal when marking as WON to allow editing value and commission
      setDealValueModalDealId(dealId);
      return;
    }

    setActionInFlight({ dealId, type: 'status' });
    try {
      const updatedDeal = await dealsApi.updateStatus(dealId, { status: nextStatus });
      if (nextStatus === 'IN_PROGRESS') {
        try {
          await calendarApi.deleteVendorEventsByDealId(dealId);
        } catch (calendarDeleteError) {
          console.warn('Failed to delete calendar event type mappings on reopen:', calendarDeleteError);
        }
      }
      setDeals((prev) => prev.map((deal) => (deal.id === dealId ? updatedDeal : deal)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));
      // Refresh stage totals after status update (affects which deals are shown)
      loadStageTotals(updatedDeal.pipelineId ?? selectedPipelineId);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to update status.';
      setError(message);
    } finally {
      setActionInFlight(null);
    }
  };

  const handleDealValueUpdate = async (
    dealId: number,
    dealValue: number,
    commissionAmount?: number,
    source?: DealSource,
    subSource?: DealSubSource,
    eventMappings?: Array<{ eventDate: string; eventType: string; team: string }>,
    serviceOutcomes?: Array<{
      serviceType: string;
      serviceValue: number;
      planningRefundableToken?: number;
      venueNonRefundableToken?: number;
    }>,
  ) => {
    const currentDeal = deals.find((d) => d.id === dealId);
    const requiresServiceOutcome = Boolean(currentDeal?.serviceAssignments?.length);
    // Check if this is for a pending stage change
    const isStageChange = pendingStageChange && pendingStageChange.dealId === dealId;
    
    if (isStageChange && pendingStageChange) {
      // Update deal value first, then proceed with stage change
      setActionInFlight({ dealId, type: 'stage' });
      try {
        let movedPipelineId: number | null = null;
        // First, update the deal value
        const updatePayload: any = {
          value: dealValue,
        };
        
        if (commissionAmount !== undefined && commissionAmount !== null) {
          updatePayload.commissionAmount = commissionAmount;
        }
        
        // Add source and subSource if provided
        if (source) {
          updatePayload.source = source;
          if (source === 'Direct' && subSource) {
            updatePayload.subSource = subSource;
          } else {
            // Clear subSource if source is not Direct
            updatePayload.subSource = null;
          }
        }
        
        // Update deal value
        const updatedDeal = await dealsApi.update(dealId, updatePayload);
        setDeals((prev) => prev.map((deal) => (deal.id === dealId ? updatedDeal : deal)));
        setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));
        
        // Check if moving to Follow Up stage - need to check venue/city after value update
        const { stageId } = pendingStageChange;
        const finalDeal = updatedDeal;
        const pipeline = pipelines.find(p => p.id === finalDeal.pipelineId);
        
        if (pipeline) {
          const targetStage = pipeline.stages.find(s => s.id === stageId);
          if (targetStage) {
            const targetStageName = targetStage.name.toLowerCase().trim();
            const isTargetFollowUp = targetStageName === 'follow up' || targetStageName === 'follow-up' || targetStageName === 'followup';
            
            // If moving to Follow Up, check if venue or city is still missing
            if (isTargetFollowUp) {
              const hasVenue = Boolean(finalDeal.venue && finalDeal.venue.trim() !== '');
              const hasCity = Boolean(finalDeal.city && finalDeal.city.trim() !== '');
              
              if (!hasVenue || !hasCity) {
                // Venue or city is still missing, show venue modal
                // Keep pendingStageChange and close deal value modal
                setDealValueModalDealId(null);
                setVenueModalDealId(dealId);
                return;
              }
            }
          }

          const targetRm = pipeline.stages.find((s) => s.id === stageId);
          const currentRm = pipeline.stages.find((s) => s.id === finalDeal.stageId);
          if (
            targetRm &&
            currentRm &&
            shouldPromptRmMeetingScheduledServiceSelection({
              pipelineId: pipeline.id,
              deal: finalDeal,
              currentStage: currentRm,
              targetStage: targetRm,
              pipelineStages: pipeline.stages ?? [],
              allUsersById,
            })
          ) {
            setDealValueModalDealId(null);
            setRmMeetingScheduledModalState({ dealId, stageId });
            return;
          }

          const targetStageForOwnerPrompt = pipeline.stages.find((s) => s.id === stageId);
          if (shouldPromptContactMadeOwnerChange(finalDeal, pipeline, targetStageForOwnerPrompt)) {
            setDealValueModalDealId(null);
            openContactMadeOwnerPrompt(finalDeal, stageId);
            return;
          }

          const currentGateStage = pipeline.stages.find((s) => s.id === finalDeal.stageId);
          const targetGateStage = pipeline.stages.find((s) => s.id === stageId);
          if (
            currentGateStage &&
            targetGateStage &&
            isBrideStylePresalesPipelineId(pipeline.id) &&
            isProspectStageName(currentGateStage.name) &&
            currentGateStage.id !== targetGateStage.id &&
            targetGateStage.order > currentGateStage.order
          ) {
            const blocked = await dealBlocksForwardBridesideMakeFirstCall(finalDeal.id);
            if (blocked) {
              const errorMessage =
                'Please mark Make first call as complete before moving this deal to the next stage.';
              setError(errorMessage);
              setShowErrorToast(true);
              setTimeout(() => {
                setShowErrorToast(false);
                setError(null);
              }, 5000);
              setDealValueModalDealId(null);
              return;
            }
          }
          
          // Proceed with stage change (venue is present or not moving to Follow Up)
          const bridesideStage = resolveBridesideStageMoveRequest(finalDeal, { stageId });
          const stageChangeResult = await dealsApi.moveToStage(dealId, bridesideStage.payload);
          const movedDeal = await rectifyBridesideDealOwnerIfNeeded(
            stageChangeResult,
            bridesideStage.preservedOwnerId,
          );
          movedPipelineId = movedDeal.pipelineId ?? null;
          setDeals((prev) => prev.map((deal) => (deal.id === dealId ? movedDeal : deal)));
          setSelectedDeal((prev) => (prev && prev.id === dealId ? movedDeal : prev));
          
          // Qualified-stage activities (deduped inside helper); any inbound stage — not only Lead In.
          if (movedDeal.pipelineId && movedDeal.stageId && movedDeal.createdBy !== 'BOT') {
            const updatedPipeline = pipelines.find(p => p.id === movedDeal.pipelineId);
            if (updatedPipeline) {
              const targetStage = updatedPipeline.stages.find(s => s.id === movedDeal.stageId);
              if (targetStage) {
                const targetStageName = targetStage.name.toLowerCase().trim();
                const isTargetQualified = targetStageName === 'qualified';
                if (isTargetQualified) {
                  await createQualifiedStageActivities(movedDeal);
                }
              }
            }
          }
        }
        
        // Clear pending stage change and close modal
        pendingStageChangeRef.current = null;
        setPendingStageChange(null);
        setDealValueModalDealId(null);
        // Refresh stage totals after deal value update and stage change
        loadStageTotals(movedPipelineId ?? selectedPipelineId);
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Failed to update deal value and move stage.';
        setError(message);
        throw err;
      } finally {
        setActionInFlight(null);
      }
      return;
    }
    
    // Original logic for WON status
    setActionInFlight({ dealId, type: 'status' });
    try {
      if (requiresServiceOutcome && (!serviceOutcomes || serviceOutcomes.length === 0)) {
        throw new Error('Please select at least one service outcome before marking deal WON/LOST.');
      }
      if (requiresServiceOutcome && serviceOutcomes && serviceOutcomes.length > 0) {
        await dealsApi.updateServiceCommercialStatus(
          dealId,
          serviceOutcomes.map((item) => ({
            serviceType: item.serviceType,
            status: 'WON',
            serviceValue: item.serviceValue,
            ...(item.planningRefundableToken != null
              ? { planningRefundableToken: item.planningRefundableToken }
              : {}),
            ...(item.venueNonRefundableToken != null
              ? { venueNonRefundableToken: item.venueNonRefundableToken }
              : {}),
          })),
        );
      }

      const updatePayload: any = {
        status: 'WON',
        value: dealValue,
      };
      
      if (commissionAmount !== undefined && commissionAmount !== null) {
        updatePayload.commissionAmount = commissionAmount;
      }
      
      // Add source and subSource if provided
      if (source) {
        updatePayload.source = source;
        if (source === 'Direct' && subSource) {
          updatePayload.subSource = subSource;
        } else {
          // Clear subSource if source is not Direct
          updatePayload.subSource = null;
        }
      }
      
      const wonDeal = await dealsApi.updateStatus(dealId, updatePayload);
      if (eventMappings && eventMappings.length > 0) {
        await calendarApi.upsertDealEventTypesByDate(dealId, eventMappings);
      }
      setDeals((prev) => prev.map((deal) => (deal.id === dealId ? wonDeal : deal)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? wonDeal : prev));
      
      setDealValueModalDealId(null);
      // Refresh stage totals after marking deal as WON (affects totals)
      loadStageTotals(wonDeal.pipelineId ?? selectedPipelineId);
    } catch (err: any) {
      const message = formatDealApiErrorMessage(err) || 'Failed to update deal value.';
      setError(message);
      throw err;
    } finally {
      setActionInFlight(null);
    }
  };

  const salesOwnerOptions = useMemo(
    () =>
      users
        .filter((user) => user.active !== false && isSalesRole(user.role))
        .slice()
        .sort((a, b) => getUserDisplayLabel(a).localeCompare(getUserDisplayLabel(b))),
    [users],
  );

  const contactMadeOwnerAssignOptions = useMemo(() => {
    if (!contactMadeOwnerStageChange) return salesOwnerOptions;

    const ownerDeal = deals.find((item) => item.id === contactMadeOwnerStageChange.dealId);
    if (!ownerDeal?.pipelineId) return salesOwnerOptions;

    const ownerPipeline =
      pipelinesById.get(ownerDeal.pipelineId) ??
      pipelines.find((pipeline) => pipeline.id === ownerDeal.pipelineId) ??
      null;
    const targetStage = ownerPipeline?.stages?.find(
      (stage) => stage.id === contactMadeOwnerStageChange.stageId,
    );

    const isBrideProspectPrompt =
      ownerPipeline != null &&
      isBrideStylePresalesPipelineId(ownerPipeline.id) &&
      isProspectStageName(targetStage?.name) &&
      isPresalesRole(userRole || currentUserProfile?.role);

    if (!isBrideProspectPrompt) return salesOwnerOptions;

    const pipelineTeamId = resolvePipelineTeamId(ownerPipeline);
    const adminUsers = collectAdminUsersForPipelineTeam(teams, pipelineTeamId);

    return buildBrideProspectOwnerAssignOptions({
      salesUsers: salesOwnerOptions,
      adminUsers,
      allUsersById,
    });
  }, [
    contactMadeOwnerStageChange,
    deals,
    pipelines,
    pipelinesById,
    salesOwnerOptions,
    teams,
    allUsersById,
    userRole,
    currentUserProfile?.role,
  ]);

  const contactMadeOwnerIsBrideProspectPrompt =
    contactMadeOwnerAssignOptions !== salesOwnerOptions;

  const shouldPromptContactMadeOwnerChange = useCallback(
    (deal: Deal, pipeline: Pipeline | null | undefined, targetStage: Stage | null | undefined) => {
      if (!pipeline || !targetStage) return false;
      if (!isPresalesRole(userRole || currentUserProfile?.role)) return false;
      const movingOntoStage = Number(deal.stageId) !== Number(targetStage.id);
      // The Bride Side: choose sales owner when moving into Prospect (new lane after Qualified → NR change).
      if (isBrideStylePresalesPipelineId(pipeline.id) && isProspectStageName(targetStage.name) && movingOntoStage) {
        return true;
      }
      if (!CONTACT_MADE_OWNER_PIPELINE_IDS.has(Number(pipeline.id))) return false;
      if (!isContactMadeStageName(targetStage.name)) return false;
      return movingOntoStage;
    },
    [userRole, currentUserProfile?.role],
  );

  const openContactMadeOwnerPrompt = useCallback((deal: Deal, stageId: number) => {
    const ownerId = getDealOwnerId(deal);
    const ownerIdText = ownerId != null ? String(ownerId) : '';
    contactMadeOwnerIdRef.current = ownerIdText;
    setContactMadeOwnerId(ownerIdText);
    setContactMadeOwnerStageChange({ dealId: deal.id, stageId, ownerId: ownerIdText });
  }, []);

  const handleVenueUpdate = async (dealId: number, venue: string, city?: string | null, labelName?: string | null) => {
    // Use ref to get the latest pendingStageChange value to avoid closure issues
    const currentPending = pendingStageChangeRef.current;
    const isStageChange = currentPending && currentPending.dealId === dealId;
    
    if (isStageChange && currentPending) {
      // Update venue first, then proceed with stage change
      setActionInFlight({ dealId, type: 'stage' });
      try {
        // Build PATCH payload: venue, optional city, and optionally label (resolve by name from labels list; no labels create API)
        const updatePayload: any = { venue };
        if (city && city.trim()) {
          updatePayload.city = city.trim();
        }
        if (labelName && labelName.trim()) {
          let list = labels;
          if (list.length === 0) {
            try {
              list = await labelsApi.list();
              setLabels(list);
            } catch (_) { /* ignore */ }
          }
          const found = list.find(l => l.name && l.name.toLowerCase() === labelName.trim().toLowerCase());
          if (found) {
            updatePayload.labelIds = [found.id];
            updatePayload.labelId = found.id;
          } else {
            updatePayload.label = labelName.trim();
          }
        }
        
        const updatedDeal = await dealsApi.update(dealId, updatePayload);
        setDeals((prev) => prev.map((deal) => (deal.id === dealId ? updatedDeal : deal)));
        setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));
        
        // Now proceed with stage change
        const { stageId } = currentPending;
        const finalDeal = updatedDeal;
        const pipeline = pipelines.find(p => p.id === finalDeal.pipelineId);
        
        if (pipeline) {
          const targetRm = pipeline.stages.find((s) => s.id === stageId);
          const currentRm = pipeline.stages.find((s) => s.id === finalDeal.stageId);
          if (
            targetRm &&
            currentRm &&
            shouldPromptRmMeetingScheduledServiceSelection({
              pipelineId: pipeline.id,
              deal: finalDeal,
              currentStage: currentRm,
              targetStage: targetRm,
              pipelineStages: pipeline.stages ?? [],
              allUsersById,
            })
          ) {
            setVenueModalDealId(null);
            setRmMeetingScheduledModalState({ dealId, stageId });
            return;
          }

          if (shouldPromptContactMadeOwnerChange(finalDeal, pipeline, targetRm)) {
            setVenueModalDealId(null);
            openContactMadeOwnerPrompt(finalDeal, stageId);
            return;
          }

          const currentGateStageV = pipeline.stages.find((s) => s.id === finalDeal.stageId);
          const targetGateStageV = pipeline.stages.find((s) => s.id === stageId);
          if (
            currentGateStageV &&
            targetGateStageV &&
            targetRm &&
            isBrideStylePresalesPipelineId(pipeline.id) &&
            isProspectStageName(currentGateStageV.name) &&
            currentGateStageV.id !== targetGateStageV.id &&
            targetGateStageV.order > currentGateStageV.order
          ) {
            const blocked = await dealBlocksForwardBridesideMakeFirstCall(finalDeal.id);
            if (blocked) {
              const errorMessage =
                'Please mark Make first call as complete before moving this deal to the next stage.';
              setError(errorMessage);
              setShowErrorToast(true);
              setTimeout(() => {
                setShowErrorToast(false);
                setError(null);
              }, 5000);
              setVenueModalDealId(null);
              return;
            }
            if (!bridesideDealRowHasPositiveValue(finalDeal)) {
              setVenueModalDealId(null);
              setDealValueModalDealId(dealId);
              return;
            }
          }

          const bridesideStage = resolveBridesideStageMoveRequest(finalDeal, { stageId });
          const stageChangeResult = await dealsApi.moveToStage(dealId, bridesideStage.payload);
          const finalUpdatedDeal = await rectifyBridesideDealOwnerIfNeeded(
            stageChangeResult,
            bridesideStage.preservedOwnerId,
          );
          setDeals((prev) => prev.map((deal) => (deal.id === dealId ? finalUpdatedDeal : deal)));
          setSelectedDeal((prev) => (prev && prev.id === dealId ? finalUpdatedDeal : prev));
          
          if (finalUpdatedDeal.pipelineId && finalUpdatedDeal.stageId && finalUpdatedDeal.createdBy !== 'BOT') {
            const updatedPipeline = pipelines.find(p => p.id === finalUpdatedDeal.pipelineId);
            if (updatedPipeline) {
              const targetStage = updatedPipeline.stages.find(s => s.id === finalUpdatedDeal.stageId);
              if (targetStage) {
                const targetStageName = targetStage.name.toLowerCase().trim();
                const isTargetQualified = targetStageName === 'qualified';
                if (isTargetQualified) {
                  await createQualifiedStageActivities(finalUpdatedDeal);
                }
              }
            }
          }
        }
        
        // Clear pending stage change and close modal
        pendingStageChangeRef.current = null;
        setPendingStageChange(null);
        setVenueModalDealId(null);
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Failed to update venue and move stage.';
        setError(message);
        throw err;
      } finally {
        setActionInFlight(null);
      }
      return;
    }
    
    // If not a stage change, just update the venue/city and/or label
    setActionInFlight({ dealId, type: 'stage' });
    try {
      // PATCH deal with venue, optional city, and optionally label (resolve by name from labels list; no labels create API)
      const updatePayload: any = { venue };
      if (city && city.trim()) {
        updatePayload.city = city.trim();
      }
      if (labelName && labelName.trim()) {
        let list = labels;
        if (list.length === 0) {
          try {
            list = await labelsApi.list();
            setLabels(list);
          } catch (_) { /* ignore */ }
        }
        const found = list.find(l => l.name && l.name.toLowerCase() === labelName.trim().toLowerCase());
        if (found) {
          updatePayload.labelIds = [found.id];
          updatePayload.labelId = found.id;
        } else {
          updatePayload.label = labelName.trim();
        }
      }
      
      const updatedDeal = await dealsApi.update(dealId, updatePayload);
      setDeals((prev) => prev.map((deal) => (deal.id === dealId ? updatedDeal : deal)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));
      
      setVenueModalDealId(null);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to update venue.';
      setError(message);
      throw err;
    } finally {
      setActionInFlight(null);
    }
  };

  const handleMarkAsLost = async (
    dealId: number,
    lostReason: string,
    dealValue?: number,
    clientBudget?: number,
    _pipelineIds?: number[],
    serviceOutcomes?: Array<{ serviceType: string; at?: string }>,
  ) => {
    // Find the deal
    const deal = deals.find(d => d.id === dealId);
    if (!deal) {
      throw new Error('Deal not found');
    }

    // Check if deal is in Qualified stage (only validate for deals in Qualified stage)
    const pipeline = pipelines.find(p => p.id === deal.pipelineId);
    if (pipeline) {
      const currentStage = pipeline.stages.find(s => s.id === deal.stageId);
      if (currentStage) {
        const currentStageName = currentStage.name.toLowerCase().trim();
        const isCurrentlyQualified = currentStageName === 'qualified';
        
        // Only validate if deal is in Qualified stage
        if (isCurrentlyQualified) {
          // Check if deal has incomplete activities
          const hasIncompleteActivities = await checkIncompleteActivities(deal);
          
          // Build error messages based on what's missing
          const errorMessages: string[] = [];
          
          if (hasIncompleteActivities) {
            errorMessages.push('Please complete the assigned activities first to mark the deal as LOST.');
          }
          
          // If there are any validation errors, throw them
          if (errorMessages.length > 0) {
            throw new Error(errorMessages.join(' '));
          }
        }
      }
    }

    setActionInFlight({ dealId, type: 'status' });
    try {
      if (serviceOutcomes && serviceOutcomes.length > 0) {
        await dealsApi.updateServiceCommercialStatus(
          dealId,
          serviceOutcomes.map((item) => ({
            serviceType: item.serviceType,
            status: 'LOST',
          })),
        );
      }

      const updatePayload: any = { status: 'LOST', lostReason };
      
      // If Budget reason, include value and clientBudget
      if (lostReason === 'Budget') {
        if (dealValue !== undefined && dealValue !== null) {
          updatePayload.value = dealValue;
        }
        if (clientBudget !== undefined && clientBudget !== null) {
          updatePayload.clientBudget = clientBudget;
        }
      }
      
      const updatedDeal = await dealsApi.updateStatus(dealId, updatePayload);
      setDeals((prev) => prev.map((deal) => (deal.id === dealId ? updatedDeal : deal)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));
      setMarkAsLostDealId(null);
      
      // Show divert confirmation modal after marking as lost
      setDivertConfirmationDealId(dealId);
      setShowDivertConfirmation(true);
    } catch (err: any) {
      const message = formatDealApiErrorMessage(err) || 'Failed to mark deal as lost.';
      throw new Error(message);
    } finally {
      setActionInFlight(null);
    }
  };

  const handleStageUpdate = async (dealId: number, stageId: number) => {
    // Find the deal
    const deal = deals.find(d => d.id === dealId);
    if (!deal) {
      setError('Deal not found');
      return;
    }

    // Mirrored RM-pipeline deals on presales board: stage moves happen on the RM pipeline/deal detail
    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
    if (
      selectedPipelineId != null &&
      viewerDealUserId != null &&
      shouldIncludePresalesHandedOffMirrors(currentUserProfile, viewerDealUserId, selectedPipelineId) &&
      isPresalesHandoffMirrorDeal(deal, viewerDealUserId, selectedPipelineId)
    ) {
      const errorMessage =
        'This deal was handed off. Open it to update stage on the Relationship Manager pipeline.';
      setError(errorMessage);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setError(null);
      }, 5000);
      return;
    }

    const boardPipeline = selectedPipelineId != null ? pipelines.find((p) => p.id === selectedPipelineId) : null;

    // Check if moving from Lead In stage - require contact number
    const pipeline = pipelines.find(p => p.id === deal.pipelineId);
    if (pipeline) {
      const currentStage = pipeline.stages.find(s => s.id === deal.stageId);
      const targetStage = pipeline.stages.find(s => s.id === stageId);
      
      if (currentStage && targetStage) {
        // Prevent moving to Diversion stage within the same pipeline
        const targetStageName = targetStage.name.toLowerCase().trim();
        const isDiversionStage = targetStageName === 'diversion';
        
        // Check if target stage is Diversion and it's in the same pipeline as the deal
        if (isDiversionStage && pipeline.id === deal.pipelineId) {
          const errorMessage = 'Cannot move deal to Diversion stage within the same pipeline.';
          setError(errorMessage);
          setShowErrorToast(true);
          setTimeout(() => {
            setShowErrorToast(false);
            setError(null);
          }, 5000);
          return;
        }
        
        const currentStageName = currentStage.name.toLowerCase().trim();
        const isTargetCommitted = isTargetCommittedStageName(targetStageName);
        const isTargetQualified = targetStageName === 'qualified';
        const isSpecialOrgPipeline = pipeline.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;
        const showCommittedRequirementsModal =
          isTargetCommitted &&
          shouldUseTbsRmCommittedStageFlow(currentUserProfile, storedUser, boardPipeline, {
            dealPipeline: pipeline,
            usersById: allUsersById,
          }) &&
          currentStage.id !== targetStage.id;
        if (showCommittedRequirementsModal) {
          setCommittedStageModalState({ dealId, stageId, mode: 'committed' });
          return;
        }
        if (isTargetQualified && isSpecialOrgPipeline && currentStage.id !== targetStage.id) {
          setCommittedStageModalState({ dealId, stageId, mode: 'qualified' });
          return;
        }

        const isCurrentlyLeadIn = isLeadInStageName(currentStage.name);
        // Require contact when moving forward from Lead In across pipelines (including TBS).
        const shouldValidateContactOnStageAdvance = isCurrentlyLeadIn;

        if (shouldValidateContactOnStageAdvance && currentStage.id !== targetStage.id) {
          const isMovingForward = targetStage.order > currentStage.order;
          
          // Only validate when moving forward (not backward)
          if (isMovingForward) {
            const organizationCategory = deal.organizationId
              ? organizationsById.get(deal.organizationId)?.category?.trim().toLowerCase()
              : null;
            const pipelineCategory = pipeline.category?.trim().toLowerCase() ?? null;
            const dealCategory = deal.categoryId != null
              ? categoryLabelById.get(String(deal.categoryId))?.trim().toLowerCase() ?? null
              : null;
            const isMakeupCategory =
              organizationCategory === 'makeup' ||
              pipelineCategory === 'makeup' ||
              dealCategory === 'makeup';

            if (!isMakeupCategory) {
              const person = deal.personId ? persons.find((p) => p.id === deal.personId) : undefined;
              const hasContactNumber =
                resolvePersonContactPhone(person).length > 0 ||
                resolveDealContactPhone(deal).length > 0;

              if (!hasContactNumber) {
                const errorMessage = 'Please add the contact number for moving the deal to the next stage.';
                setError(errorMessage);
                setShowErrorToast(true);
                // Auto-hide after 5 seconds
                setTimeout(() => {
                  setShowErrorToast(false);
                  setError(null);
                }, 5000);
                return;
              }
            }
          }
        }
        
        // Check if moving to Follow Up stage OR skipping Follow Up stage - require both value and venue
        const isTargetFollowUp = targetStageName === 'follow up' || targetStageName === 'follow-up' || targetStageName === 'followup';
        
        // Find Follow Up stage in pipeline to check if it's being skipped
        const followUpStage = pipeline.stages.find(s => {
          const sName = s.name.toLowerCase().trim();
          return sName === 'follow up' || sName === 'follow-up' || sName === 'followup';
        });
        
        // Check if moving forward and Follow Up stage is between current and target
        const isMovingForward = targetStage.order > currentStage.order;
        const isSkippingFollowUp = followUpStage && 
          isMovingForward && 
          followUpStage.order > currentStage.order && 
          followUpStage.order < targetStage.order;
        
        // If trying to move to Follow Up stage OR skipping Follow Up stage
        if ((isTargetFollowUp || isSkippingFollowUp) && currentStage.id !== targetStage.id) {
          // Only validate when moving forward (not backward)
          if (isMovingForward) {
            // Check if deal has a value (value should be > 0)
            const hasDealValue = deal.value != null && deal.value > 0;
            
            // Check if deal has a venue
            const hasVenue = deal.venue && deal.venue.trim() !== '';
            
            // Check if organization category is makeup
            const organization = deal.organizationId ? organizationsById.get(deal.organizationId) : null;
            const organizationCategory = organization?.category || null;
            const isMakeupCategory = organizationCategory?.toLowerCase() === 'makeup';
            
            // Check if deal has a label (for makeup category)
            const hasLabel = (deal.labelIds && deal.labelIds.length > 0) || deal.labelId;
            const needsLabel = isMakeupCategory && !hasLabel;
            
            // If both value and venue are missing, show deal value modal first
            if (!hasDealValue && !hasVenue) {
              if (
                isTargetCommitted &&
                shouldUseTbsRmCommittedStageFlow(currentUserProfile, storedUser, boardPipeline, {
                  dealPipeline: pipeline,
                  usersById: allUsersById,
                })
              ) {
                setCommittedStageModalState({ dealId, stageId, mode: 'committed' });
                return;
              }
              const tbsRmFlow = shouldUseTbsRmCommittedStageFlow(
                currentUserProfile,
                storedUser,
                boardPipeline,
                {
                  dealPipeline: pipeline,
                  usersById: allUsersById,
                },
              );
              if (!tbsRmFlow) {
                const pending = { dealId, stageId };
                pendingStageChangeRef.current = pending;
                setPendingStageChange(pending);
                setDealValueModalDealId(dealId);
                return;
              }
            }
            
            // If only value is missing, show deal value modal
            if (!hasDealValue) {
              if (
                isTargetCommitted &&
                shouldUseTbsRmCommittedStageFlow(currentUserProfile, storedUser, boardPipeline, {
                  dealPipeline: pipeline,
                  usersById: allUsersById,
                })
              ) {
                setCommittedStageModalState({ dealId, stageId, mode: 'committed' });
                return;
              }
              const tbsRmFlowOnlyValue = shouldUseTbsRmCommittedStageFlow(
                currentUserProfile,
                storedUser,
                boardPipeline,
                {
                  dealPipeline: pipeline,
                  usersById: allUsersById,
                },
              );
              if (!tbsRmFlowOnlyValue) {
                const pending = { dealId, stageId };
                pendingStageChangeRef.current = pending;
                setPendingStageChange(pending);
                setDealValueModalDealId(dealId);
                return;
              }
            }
            
            // If venue is missing, show venue modal (which will also ask for label if makeup)
            if (!hasVenue) {
              const pending = { dealId, stageId };
              pendingStageChangeRef.current = pending;
              setPendingStageChange(pending);
              setVenueModalDealId(dealId);
              return;
            }
            
            // If venue is present but label is missing (for makeup category), show venue modal for label only
            if (needsLabel) {
              const pending = { dealId, stageId };
              pendingStageChangeRef.current = pending;
              setPendingStageChange(pending);
              setVenueModalDealId(dealId);
              return;
            }
          }
        }

        if (
          shouldPromptRmMeetingScheduledServiceSelection({
            pipelineId: pipeline.id,
            deal,
            currentStage,
            targetStage,
            pipelineStages: pipeline.stages ?? [],
            allUsersById,
          })
        ) {
          setRmMeetingScheduledModalState({ dealId, stageId });
          return;
        }

        // Require venue and city before allowing moves into Contact Made or any later stage
        const contactMadeStage = pipeline.stages.find(s => {
          const sName = s.name.toLowerCase().trim();
          return sName === 'contact made' || sName === 'contactmade' || sName === 'contact-made';
        });

        const isTargetContactMadeOrBeyond = Boolean(
          contactMadeStage && targetStage.order >= contactMadeStage.order
        );

        if (isTargetContactMadeOrBeyond && currentStage.id !== targetStage.id) {
          const hasVenue = Boolean(deal.venue && deal.venue.trim() !== '');
          const hasCity = Boolean(deal.city && deal.city.trim() !== '');

          if (!hasVenue || !hasCity) {
            const pending = { dealId, stageId };
            pendingStageChangeRef.current = pending;
            setPendingStageChange(pending);
            setVenueModalDealId(dealId);
            return;
          }
        }

        const isLeavingBrideSideProspectForward =
          isBrideStylePresalesPipelineId(deal.pipelineId) &&
          isProspectStageName(currentStage.name) &&
          currentStage.id !== targetStage.id &&
          targetStage.order > currentStage.order;

        if (isLeavingBrideSideProspectForward) {
          const blocked = await dealBlocksForwardBridesideMakeFirstCall(deal.id);
          if (blocked) {
            const errorMessage =
              'Please mark Make first call as complete before moving this deal to the next stage.';
            setError(errorMessage);
            setShowErrorToast(true);
            setTimeout(() => {
              setShowErrorToast(false);
              setError(null);
            }, 5000);
            return;
          }
          if (!bridesideDealRowHasPositiveValue(deal)) {
            const pending = { dealId, stageId };
            pendingStageChangeRef.current = pending;
            setPendingStageChange(pending);
            setDealValueModalDealId(dealId);
            return;
          }
        }

        if (shouldPromptContactMadeOwnerChange(deal, pipeline, targetStage)) {
          openContactMadeOwnerPrompt(deal, stageId);
          return;
        }
        
        const isCurrentlyQualified = currentStageName === 'qualified';
        
        // If currently in Qualified and trying to move to a different stage
        if (isCurrentlyQualified && currentStage.id !== targetStage.id) {
          // Check if moving forward (to a next stage)
          const isMovingForward = targetStage.order > currentStage.order;
          
          // Only validate when moving forward (not backward)
          if (isMovingForward) {
            // FIRST: Check if deal has incomplete activities
            const hasIncompleteActivities = await checkIncompleteActivities(deal);
            
            // If activities are incomplete, show error and stop (don't check deal value yet)
            if (hasIncompleteActivities) {
              const errorMessage = 'Please complete the assigned activities first to shift the deal to next stage.';
              setError(errorMessage);
              setShowErrorToast(true);
              // Auto-hide after 5 seconds
              setTimeout(() => {
                setShowErrorToast(false);
                setError(null);
              }, 5000);
              return;
            }
            
            // ONLY AFTER activities are complete: Check if deal has a value (value should be > 0)
            const hasDealValue = deal.value != null && deal.value > 0;
            
            // If no deal value, show modal to add value
            if (!hasDealValue) {
              if (
                isTargetCommitted &&
                shouldUseTbsRmCommittedStageFlow(currentUserProfile, storedUser, boardPipeline, {
                  dealPipeline: pipeline,
                  usersById: allUsersById,
                })
              ) {
                setCommittedStageModalState({ dealId, stageId, mode: 'committed' });
                return;
              }
              const tbsRmQualified = shouldUseTbsRmCommittedStageFlow(
                currentUserProfile,
                storedUser,
                boardPipeline,
                {
                  dealPipeline: pipeline,
                  usersById: allUsersById,
                },
              );
              if (!tbsRmQualified) {
                const pending = { dealId, stageId };
                pendingStageChangeRef.current = pending;
                setPendingStageChange(pending);
                setDealValueModalDealId(dealId);
                return;
              }
            }
          } else {
            // Moving backward - only check activities
            const hasIncompleteActivities = await checkIncompleteActivities(deal);
            if (hasIncompleteActivities) {
              const errorMessage = "Can't go back to the previous stage, please finish your assigned activities to move to the next stage.";
              setError(errorMessage);
              setShowErrorToast(true);
              // Auto-hide after 5 seconds
              setTimeout(() => {
                setShowErrorToast(false);
                setError(null);
              }, 5000);
              return;
            }
          }
        }
      }
    }

    setActionInFlight({ dealId, type: 'stage' });
    try {
      const bridesideStage = resolveBridesideStageMoveRequest(deal, { stageId });
      let updatedDeal = await dealsApi.moveToStage(dealId, bridesideStage.payload);
      updatedDeal = await rectifyBridesideDealOwnerIfNeeded(
        updatedDeal,
        bridesideStage.preservedOwnerId,
      );
      setDeals((prev) => prev.map((deal) => (deal.id === dealId ? updatedDeal : deal)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));
      
      // After stage move: if deal is in Qualified, ensure default activities exist (deduped inside helper)
      // Only create activities from frontend if deal was NOT created by bot
      if (updatedDeal.pipelineId && updatedDeal.stageId && updatedDeal.createdBy !== 'BOT') {
        const pipeline = pipelines.find(p => p.id === updatedDeal.pipelineId);
        if (pipeline) {
          const currentStage = pipeline.stages.find(s => s.id === updatedDeal.stageId);
          if (currentStage) {
            const stageName = currentStage.name.toLowerCase().trim();
            const isQualified = stageName === 'qualified';
            if (isQualified) {
              await createQualifiedStageActivities(updatedDeal);
            }
          }
        }
      }
      
      // Refresh stage totals after deal stage is updated
      loadStageTotals(updatedDeal.pipelineId ?? selectedPipelineId);
    } catch (err: any) {
      const message = formatDealApiErrorMessage(err);
      setError(message);
    } finally {
      setActionInFlight(null);
    }
  };

  const handleContactMadeOwnerConfirm = async () => {
    if (!contactMadeOwnerStageChange) return;

    const { dealId, stageId } = contactMadeOwnerStageChange;
    const deal = deals.find((item) => item.id === dealId);
    if (!deal) {
      setError('Deal not found');
      setShowErrorToast(true);
      return;
    }

    const pipelineRow = pipelines.find((p) => p.id === deal.pipelineId);
    const targetStageForMessage = pipelineRow?.stages.find((s) => s.id === stageId);
    const targetStageMoveLabel = targetStageForMessage?.name?.trim() || 'Contact Made';

    const selectedOwnerIdText = contactMadeOwnerIdRef.current || contactMadeOwnerStageChange.ownerId || contactMadeOwnerId;
    const ownerId = Number(selectedOwnerIdText);
    if (!Number.isFinite(ownerId) || ownerId <= 0) {
      setError(`Please select a sales owner before moving this deal to ${targetStageMoveLabel}.`);
      setShowErrorToast(true);
      return;
    }

    setActionInFlight({ dealId, type: 'stage' });
    try {
      const bridesideStage = resolveBridesideStageMoveRequest(deal, {
        stageId,
        ownerId,
        managerId: ownerId,
        salesOwnerId: ownerId,
        newOwnerId: ownerId,
      });
      let movedDeal = await dealsApi.moveToStage(dealId, bridesideStage.payload);
      movedDeal = await rectifyBridesideDealOwnerIfNeeded(movedDeal, bridesideStage.preservedOwnerId);
      let persistedDeal = movedDeal;
      if (getDealOwnerId(movedDeal) !== ownerId) {
        const ownerUpdatedDeal = await dealsApi.update(dealId, { ownerId });
        persistedDeal = { ...movedDeal, ...ownerUpdatedDeal };
      }
      const selectedOwner =
        contactMadeOwnerAssignOptions.find((user) => user.id === ownerId) ?? allUsersById[ownerId] ?? null;
      const selectedOwnerName = selectedOwner ? getUserDisplayLabel(selectedOwner) : null;
      const finalDeal: Deal = {
        ...persistedDeal,
        ownerId,
        ownerDisplayName: selectedOwnerName ?? persistedDeal.ownerDisplayName ?? persistedDeal.ownerName ?? null,
        ownerName: selectedOwnerName ?? persistedDeal.ownerName ?? persistedDeal.ownerDisplayName ?? null,
        owner: selectedOwner
          ? {
              id: selectedOwner.id,
              firstName: selectedOwner.firstName,
              lastName: selectedOwner.lastName,
              email: selectedOwner.email,
              displayName: selectedOwnerName,
            }
          : persistedDeal.owner,
      };

      if (
        isBrideStylePresalesPipelineId(finalDeal.pipelineId) &&
        targetStageForMessage &&
        isProspectStageName(targetStageForMessage.name)
      ) {
        const assignedLabel =
          (selectedOwnerName && selectedOwnerName.trim()) ||
          (selectedOwner ? getUserDisplayLabel(selectedOwner) : '') ||
          `User ${ownerId}`;
        try {
          await ensureBridesideProspectMakeFirstCallActivity(finalDeal, ownerId, assignedLabel);
        } catch (activityErr) {
          console.error(
            `[handleContactMadeOwnerConfirm] Failed to create Prospect "Make first call" for deal ${dealId}:`,
            activityErr,
          );
        }
      }

      setDeals((prev) => prev.map((item) => (item.id === dealId ? finalDeal : item)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? finalDeal : prev));
      setContactMadeOwnerStageChange(null);
      setContactMadeOwnerId('');
      contactMadeOwnerIdRef.current = '';
      pendingStageChangeRef.current = null;
      setPendingStageChange(null);
      loadStageTotals(finalDeal.pipelineId ?? selectedPipelineId);
    } catch (err: any) {
      const message = formatDealApiErrorMessage(err) || 'Failed to change owner and move stage.';
      setError(message);
      setShowErrorToast(true);
    } finally {
      setActionInFlight(null);
    }
  };

  const handleCommittedStageRequirementsConfirm = async (payload: {
    includePlanning: boolean;
    includeVenue: boolean;
    includeDecor: boolean;
    whatsappGroupCreated: boolean;
    planningBudget: string;
    planningRefundableToken: string;
    venueBudget: string;
    decorBudget: string;
    totalEstimatedBudget: string;
    city: string;
    eventDate: string;
    venue: string;
  }) => {
    if (!committedStageModalState) return;
    const { dealId, stageId, mode } = committedStageModalState;
    const deal = deals.find((d) => d.id === dealId);
    if (!deal) throw new Error('Deal not found');

    const toNum = (value: string): number | null => {
      const trimmed = value.trim().replace(/,/g, '');
      if (!trimmed) return null;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    };

    setActionInFlight({ dealId, type: 'stage' });
    try {
      let updatePayload: any;
      if (mode === 'qualified') {
        updatePayload = {
          interestedInPlanning: payload.includePlanning,
          interestedInDecor: payload.includeDecor,
          interestedInVenue: payload.includeVenue,
          planningBudget: payload.includePlanning ? toNum(payload.planningBudget) : null,
          planningRefundableToken: payload.includePlanning ? toNum(payload.planningRefundableToken) : null,
          planning_refundable_token: payload.includePlanning ? toNum(payload.planningRefundableToken) : null,
          venueBudget: payload.includeVenue ? toNum(payload.venueBudget) : null,
          decorBudget: payload.includeDecor ? toNum(payload.decorBudget) : null,
        };
        const totalN = toNum(payload.totalEstimatedBudget);
        if (totalN != null && totalN > 0) {
          updatePayload.totalBudget = totalN;
        } else {
          updatePayload.totalBudget = null;
        }
        updatePayload.city = payload.city.trim() || null;
        updatePayload.venue = payload.venue.trim() || null;
      } else {
        updatePayload = {
          interestedInPlanning: payload.includePlanning,
          interestedInDecor: payload.includeDecor,
          interestedInVenue: payload.includeVenue,
          planningBudget: payload.includePlanning ? toNum(payload.planningBudget) : null,
          planningRefundableToken: payload.includePlanning ? toNum(payload.planningRefundableToken) : null,
          planning_refundable_token: payload.includePlanning ? toNum(payload.planningRefundableToken) : null,
          venueBudget: payload.includeVenue ? toNum(payload.venueBudget) : null,
          decorBudget: payload.includeDecor ? toNum(payload.decorBudget) : null,
          totalBudget: toNum(payload.totalEstimatedBudget),
          whatsappGroupCreated: payload.whatsappGroupCreated,
          city: payload.city.trim(),
          eventDate: payload.eventDate,
        };
      }

      const updatedDeal = Object.keys(updatePayload).length > 0
        ? await dealsApi.update(dealId, updatePayload)
        : deal;
      const bridesideStage = resolveBridesideStageMoveRequest(updatedDeal, { stageId }, { mergeFrom: deal });
      let movedDeal = await dealsApi.moveToStage(dealId, bridesideStage.payload);
      movedDeal = await rectifyBridesideDealOwnerIfNeeded(movedDeal, bridesideStage.preservedOwnerId);

      // Backend creates RM child deal(s) via round-robin when moving to Qualified
      // (in the special-org pipeline). Those copies don't carry over the budget/
      // city/venue fields we just set, so explicitly propagate them.
      const rmChildPayload: Record<string, unknown> = { ...updatePayload };
      // whatsappGroupCreated / eventDate are presales-specific; don't push them.
      delete rmChildPayload.whatsappGroupCreated;
      delete rmChildPayload.eventDate;
      if (
        Object.keys(rmChildPayload).length > 0 &&
        movedDeal.relationshipManagerDeals &&
        movedDeal.relationshipManagerDeals.length > 0
      ) {
        await Promise.all(
          movedDeal.relationshipManagerDeals.map(async (rm) => {
            if (!rm.dealId || rm.dealId === dealId) return;
            try {
              await dealsApi.update(rm.dealId, rmChildPayload as DealUpdateRequest);
            } catch (e) {
              console.warn('Failed to propagate stage fields to RM child deal', rm.dealId, e);
            }
          }),
        );
      }

      setDeals((prev) => prev.map((item) => (item.id === dealId ? movedDeal : item)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? movedDeal : prev));
      if (mode === 'qualified' && movedDeal.createdBy !== 'BOT') {
        const pipeline = pipelines.find((p) => p.id === movedDeal.pipelineId);
        const movedStage = pipeline?.stages.find((s) => s.id === movedDeal.stageId);
        const movedStageName = movedStage?.name.toLowerCase().trim();
        if (movedStageName === 'qualified') {
          await createQualifiedStageActivities(movedDeal);
        }
      }
      setCommittedStageModalState(null);
      // Reload deals so the propagated fields show up on RM child deals in the UI immediately.
      void loadDeals();
      loadStageTotals(movedDeal.pipelineId ?? updatedDeal.pipelineId ?? selectedPipelineId);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to save stage details.';
      setError(message);
      throw err;
    } finally {
      setActionInFlight(null);
    }
  };

  const handleRmMeetingScheduledServicesConfirm = async (payload: {
    interestedInPlanning: boolean;
    interestedInDecor: boolean;
    interestedInVenue: boolean;
  }) => {
    if (!rmMeetingScheduledModalState) return;
    const { dealId, stageId } = rmMeetingScheduledModalState;
    const dealRow = deals.find((d) => d.id === dealId);
    if (!dealRow) throw new Error('Deal not found');

    const updatePayload: DealUpdateRequest = {
      interestedInPlanning: payload.interestedInPlanning,
      interestedInDecor: payload.interestedInDecor,
      interestedInVenue: payload.interestedInVenue,
    };

    setActionInFlight({ dealId, type: 'stage' });
    try {
      const patchDeal = await dealsApi.update(dealId, updatePayload);
      const bridesideStage = resolveBridesideStageMoveRequest(patchDeal, { stageId }, { mergeFrom: dealRow });
      let movedDeal = await dealsApi.moveToStage(dealId, bridesideStage.payload);
      movedDeal = await rectifyBridesideDealOwnerIfNeeded(movedDeal, bridesideStage.preservedOwnerId);
      setDeals((prev) => prev.map((item) => (item.id === dealId ? movedDeal : item)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? movedDeal : prev));
      setRmMeetingScheduledModalState(null);
      pendingStageChangeRef.current = null;
      setPendingStageChange(null);
      loadStageTotals(movedDeal.pipelineId ?? selectedPipelineId);
    } catch (err: unknown) {
      const message = formatDealApiErrorMessage(err) || 'Failed to update stage.';
      setError(message);
      throw err;
    } finally {
      setActionInFlight(null);
    }
  };

  const handleTransferRequirementsConfirm = async (payload: {
    includePlanning: boolean;
    includeVenue: boolean;
    includeDecor: boolean;
    whatsappGroupCreated: boolean;
    planningBudget: string;
    planningRefundableToken: string;
    venueBudget: string;
    decorBudget: string;
    totalEstimatedBudget: string;
    city: string;
    eventDate: string;
  }) => {
    if (!transferRequirementsState) return;
    const { dealId } = transferRequirementsState;

    const toNum = (value: string): number | null => {
      const trimmed = value.trim().replace(/,/g, '');
      if (!trimmed) return null;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    };

    setActionInFlight({ dealId, type: 'stage' });
    try {
      const updatePayload: any = {
        planningBudget: payload.includePlanning ? toNum(payload.planningBudget) : null,
        planningRefundableToken: payload.includePlanning ? toNum(payload.planningRefundableToken) : null,
        planning_refundable_token: payload.includePlanning ? toNum(payload.planningRefundableToken) : null,
        venueBudget: payload.includeVenue ? toNum(payload.venueBudget) : null,
        decorBudget: payload.includeDecor ? toNum(payload.decorBudget) : null,
        totalBudget: toNum(payload.totalEstimatedBudget),
        whatsappGroupCreated: payload.whatsappGroupCreated,
        city: payload.city.trim(),
        eventDate: payload.eventDate,
      };

      const updatedDeal = await dealsApi.update(dealId, updatePayload);
      setDeals((prev) => prev.map((item) => (item.id === dealId ? updatedDeal : item)));
      setSelectedDeal((prev) => (prev && prev.id === dealId ? updatedDeal : prev));

      setTransferRequirementsState(null);
      setSelectedTransferService(null);
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to save transfer details.';
      setError(message);
      throw err;
    } finally {
      setActionInFlight(null);
    }
  };

  const isLoadingAction = (dealId: number, type: 'status' | 'stage') =>
    actionInFlight?.dealId === dealId && actionInFlight?.type === type;

  const toggleDealSelection = (dealId: number, checked: boolean) => {
    setBulkDeleteError(null);
    setSelectedDealIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(dealId);
      } else {
        next.delete(dealId);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setBulkDeleteError(null);
    setSelectedDealIds(new Set());
  };
  const hasSelection = selectedDealIds.size > 0;
  const allFilteredSelected = filteredDeals.length > 0 && filteredDeals.every((deal) => selectedDealIds.has(deal.id));

  const selectAllFiltered = useCallback(() => {
    if (filteredDeals.length === 0) return;
    setBulkDeleteError(null);
    setSelectedDealIds(new Set(filteredDeals.map((deal) => deal.id)));
  }, [filteredDeals]);

  const handleBulkDelete = async () => {
    if (!hasSelection || bulkDeleteLoading) return;
    const ids = Array.from(selectedDealIds);
    const confirmed = window.confirm(
      `Delete ${ids.length} selected deal${ids.length > 1 ? 's' : ''}? This action cannot be undone.`,
    );
    if (!confirmed) return;
    setBulkDeleteLoading(true);
    setBulkDeleteError(null);
    const failures: Array<{ id: number; message: string }> = [];
    for (const id of ids) {
      try {
        await dealsApi.remove(id);
        setDeals((prev) => prev.filter((deal) => deal.id !== id));
        setSelectedDeal((prev) => (prev && prev.id === id ? null : prev));
      } catch (err: any) {
        // Log error for debugging
        console.error(`Failed to delete deal ${id}:`, err);
        // Handle backend error response format: { success: false, message: "...", data: null }
        const errorResponse = err?.response?.data;
        const message = errorResponse?.message || err?.message || 'Failed to delete deal.';
        failures.push({ id, message });
      }
    }
    setBulkDeleteLoading(false);
    if (failures.length > 0) {
      const errorMessage = failures.length === ids.length
          ? failures[0]?.message ?? 'Failed to delete selected deals.'
        : failures.length === 1
          ? failures[0]?.message
          : `Deleted ${ids.length - failures.length} deals, but ${failures.length} failed: ${failures.map(f => f.message).join('; ')}`;
      setBulkDeleteError(errorMessage);
      // Show alert for bulk delete errors
      window.alert(errorMessage);
    } else {
      setBulkDeleteError(null);
    }
    clearSelection();
  };

  useEffect(() => {
    if (selectedDealIds.size === 0) return;
    setBulkDeleteError(null);
    setSelectedDealIds(new Set());
  }, [filterStatus, filterOrganization, filterCategory, filterManager]);

  const handleDeleteDeal = async (dealOrId: Deal | number, skipConfirmation = false) => {
    const deal = typeof dealOrId === 'number' ? deals.find(d => d.id === dealOrId) : dealOrId;
    if (!deal) return;
    if (!skipConfirmation) {
      const label = deal.name?.trim().length ? `"${deal.name.trim()}"` : `Deal #${deal.id}`;
      const confirmed = window.confirm(`Delete ${label}? This action cannot be undone.`);
      if (!confirmed) return;
    }
  if (bulkDeleteLoading) return;
    setDeleteLoadingId(deal.id);
    setDetailError(null);
    try {
      await dealsApi.remove(deal.id);
      setDeals((prev) => prev.filter((item) => item.id !== deal.id));
      setSelectedDeal((prev) => (prev && prev.id === deal.id ? null : prev));
    setSelectedDealIds((prev) => {
      if (!prev.has(deal.id)) return prev;
      const next = new Set(prev);
      next.delete(deal.id);
      return next;
    });
    } catch (err: any) {
      console.error('Failed to delete deal:', err);
      // Handle backend error response format: { success: false, message: "...", data: null }
      const errorResponse = err?.response?.data;
      const message = errorResponse?.message || err?.message || 'Failed to delete deal.';
      setDetailError(message);
      // Always show alert for delete errors so user knows what went wrong
        window.alert(message);
    } finally {
      setDeleteLoadingId(null);
    }
  };

  const selectedDealPipeline = selectedDeal?.pipelineId
    ? pipelinesById.get(selectedDeal.pipelineId) ?? null
    : null;
  const selectedDealStages: Stage[] = selectedDealPipeline?.stages ?? [];
  const viewerDealUserIdForMirror = getViewerUserIdForDeals(storedUser, currentUserProfile);
  const selectedDealIsPresalesHandoffMirror = Boolean(
    selectedDeal &&
      selectedPipelineId != null &&
      viewerDealUserIdForMirror != null &&
      shouldIncludePresalesHandedOffMirrors(
        currentUserProfile,
        viewerDealUserIdForMirror,
        selectedPipelineId,
      ) &&
      isPresalesHandoffMirrorDeal(selectedDeal, viewerDealUserIdForMirror, selectedPipelineId),
  );
  const selectedDealCalendarEmail = selectedDeal?.organizationId
    ? organizationsById.get(selectedDeal.organizationId)?.googleCalendarId ?? null
    : null;
  const contactMadeOwnerDeal = contactMadeOwnerStageChange
    ? deals.find((deal) => deal.id === contactMadeOwnerStageChange.dealId) ?? null
    : null;
  const contactMadeOwnerPipeline =
    contactMadeOwnerDeal?.pipelineId != null
      ? (pipelinesById.get(contactMadeOwnerDeal.pipelineId) ??
          pipelines.find((p) => p.id === contactMadeOwnerDeal.pipelineId) ??
          null)
      : null;
  const contactMadeOwnerTargetStageLabel =
    contactMadeOwnerStageChange && contactMadeOwnerPipeline?.stages
      ? contactMadeOwnerPipeline.stages.find((s) => s.id === contactMadeOwnerStageChange.stageId)?.name?.trim()
      : null;

  if (loading) {
    return <Loader message="Loading deals..." size="large" />;
  }

    return (
      <div className="deals-page" ref={dealsPageRef}>
      {/* Toast Notification for Errors */}
      {showErrorToast && error && createPortal(
        <div className="deals-toast-overlay" onClick={() => { setShowErrorToast(false); setError(null); }}>
          <div className="deals-toast" onClick={(e) => e.stopPropagation()}>
            <div className="deals-toast-icon-wrapper">
              <svg className="deals-toast-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L1 21H23L12 2Z" fill="#FCD34D" stroke="#F59E0B" strokeWidth="1.5"/>
                <path d="M12 9V13M12 17H12.01" stroke="#92400E" strokeWidth="2" strokeLinecap="round"/>
              </svg>
      </div>
            <div className="deals-toast-content">
              <div className="deals-toast-message">{error}</div>
            </div>
            <button 
              className="deals-toast-close" 
              onClick={() => { setShowErrorToast(false); setError(null); }}
              aria-label="Close"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
          </div>
        </div>,
        document.body
      )}
      {contactMadeOwnerStageChange && createPortal(
        <div className="modal-overlay" role="presentation">
          <div
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="contact-made-owner-title"
            style={{ maxWidth: 480 }}
          >
            <div className="modal-header">
              <h2 id="contact-made-owner-title" className="modal-title">
                Assign deal owner
              </h2>
              <button
                type="button"
                className="modal-close"
                onClick={() => {
                  setContactMadeOwnerStageChange(null);
                  setContactMadeOwnerId('');
                  contactMadeOwnerIdRef.current = '';
                }}
                disabled={isLoadingAction(contactMadeOwnerStageChange.dealId, 'stage')}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="modal-form">
              <p style={{ margin: '0 0 16px', color: '#4b5563', fontSize: 14 }}>
                Select the {contactMadeOwnerIsBrideProspectPrompt ? 'deal' : 'sales'} owner before moving
                {contactMadeOwnerDeal?.name ? ` "${contactMadeOwnerDeal.name}"` : ' this deal'} to{' '}
                {contactMadeOwnerTargetStageLabel ?? 'Contact Made'}.
              </p>
              <div className="form-group">
                <label className="form-label" htmlFor="contact-made-owner">
                  {contactMadeOwnerIsBrideProspectPrompt ? 'Deal owner' : 'Sales owner'} *
                </label>
                <select
                  id="contact-made-owner"
                  className="form-input"
                  value={contactMadeOwnerId}
                  onChange={(event) => {
                    const nextOwnerId = event.target.value;
                    contactMadeOwnerIdRef.current = nextOwnerId;
                    setContactMadeOwnerId(nextOwnerId);
                    setContactMadeOwnerStageChange((prev) =>
                      prev ? { ...prev, ownerId: nextOwnerId } : prev,
                    );
                  }}
                  disabled={
                    isLoadingAction(contactMadeOwnerStageChange.dealId, 'stage') ||
                    contactMadeOwnerAssignOptions.length === 0
                  }
                >
                  <option value="">
                    {contactMadeOwnerAssignOptions.length === 0
                      ? contactMadeOwnerIsBrideProspectPrompt
                        ? 'No users available'
                        : 'No sales users available'
                      : contactMadeOwnerIsBrideProspectPrompt
                        ? 'Select deal owner'
                        : 'Select sales owner'}
                  </option>
                  {contactMadeOwnerAssignOptions.map((user) => (
                    <option key={user.id} value={user.id}>
                      {getUserDisplayLabel(user)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="modal-btn-cancel"
                onClick={() => {
                  setContactMadeOwnerStageChange(null);
                  setContactMadeOwnerId('');
                  contactMadeOwnerIdRef.current = '';
                }}
                disabled={isLoadingAction(contactMadeOwnerStageChange.dealId, 'stage')}
              >
                Cancel
              </button>
              <button
                type="button"
                className="modal-btn-submit"
                onClick={() => void handleContactMadeOwnerConfirm()}
                disabled={
                  isLoadingAction(contactMadeOwnerStageChange.dealId, 'stage') ||
                  !contactMadeOwnerId ||
                  contactMadeOwnerAssignOptions.length === 0
                }
              >
                {isLoadingAction(contactMadeOwnerStageChange.dealId, 'stage')
                  ? 'Moving...'
                  : 'Assign & Move'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      <div className="deals-header" ref={dealsHeaderRef}>
        <div className="deals-header-top">
          <div className="deals-header-left">
            <div className="deals-view-buttons">
              <button
                className={`deals-view-icon-btn ${viewMode === 'pipeline' ? 'active' : ''}`}
                onClick={() => setViewMode('pipeline')}
                title="Pipeline view"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <rect x="2" y="2" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                  <rect x="10" y="2" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                  <rect x="2" y="10" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                  <rect x="10" y="10" width="4" height="4" rx="1" stroke="currentColor" strokeWidth="1.5" fill="none"/>
                </svg>
              </button>
              <button
                className={`deals-view-icon-btn ${viewMode === 'list' ? 'active' : ''}`}
                onClick={() => setViewMode('list')}
                title="List view"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <line x1="2" y1="4" x2="14" y2="4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                  <line x1="2" y1="12" x2="14" y2="12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </button>
            </div>
            <div className="deals-add-button-container">
              <button className="deals-add-btn" onClick={handleOpenModal}>
                + Deal
              </button>
            </div>
            <div className="deals-export-button-container">
              <button 
                className="deals-export-btn"
                onClick={handleExportToExcel}
                title="Export visible deals to Excel"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                  <polyline points="7 10 12 15 17 10"></polyline>
                  <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
                Export
              </button>
            </div>
            <div className="deals-top-filters">
              <div style={{ position: 'relative' }} ref={dateRangeDropdownRef}>
                <button
                  className="filter-select deals-header-filter-control"
                  onClick={() => setIsDateRangeDropdownOpen(!isDateRangeDropdownOpen)}
                  style={{
                    padding: '8px 16px',
                    border: '1px solid #d1d5db',
                    borderRadius: '6px',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: '#374151',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    justifyContent: 'space-between',
                  }}
                >
                  <span className="deals-date-range-label">{getDateRangeDisplayText()}</span>
                  <span className="deals-date-range-caret">▾</span>
                </button>
                {isDateRangeDropdownOpen && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 8px)',
                      left: 0,
                      backgroundColor: '#fff',
                      border: '1px solid #d1d5db',
                      borderRadius: '8px',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
                      minWidth: '200px',
                      zIndex: 1000,
                      overflow: 'hidden',
                    }}
                  >
                    <button
                      onClick={() => handleDateRangeOption('today')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Today
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('yesterday')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Yesterday
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('thisWeek')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      This week
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('lastWeek')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Last week
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('thisMonth')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      This month
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('lastMonth')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Last month
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('last7Days')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Last 7 days
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('last30Days')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Last 30 days
                    </button>
                    <button
                      onClick={() => handleDateRangeOption('all')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      All
                    </button>
                    <div style={{ height: '1px', background: '#e5e7eb', margin: '4px 0' }}></div>
                    <button
                      onClick={() => handleDateRangeOption('custom')}
                      style={{
                        width: '100%',
                        padding: '10px 16px',
                        textAlign: 'left',
                        border: 'none',
                        background: '#fff',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                        transition: 'background-color 0.15s',
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                    >
                      Select date range
                    </button>
                  </div>
                )}
              </div>
              {isAdmin && (
                <select
                  className="filter-select deals-header-filter-control"
                  value={filterCategory ?? ''}
                  onChange={(event) => {
                    const { value } = event.target;
                    if (value === '') {
                      setFilterCategory(null);
                      return;
                    }
                    setFilterCategory(value);
                  }}
                >
                  <option value="">All Categories</option>
                  {categoryFilterOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              )}
              {showPresalesDealOwnerFilter && (
                <div className="deals-pipeline-selector" ref={dealOwnerDropdownRef}>
                  <button
                    type="button"
                    className="filter-select deals-header-filter-control"
                    title="Show deals where this user is the deal owner"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsDealOwnerDropdownOpen(!isDealOwnerDropdownOpen);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span className="deals-date-range-label">{selectedDealOwnerLabel}</span>
                    <span className="deals-date-range-caret">▾</span>
                  </button>
                  {isDealOwnerDropdownOpen && (
                    <div className="deals-pipeline-dropdown deals-manager-filter-dropdown">
                      <div className="deals-pipeline-search-container">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-search-icon">
                          <path d="M6.41667 11.0833C8.99405 11.0833 11.0833 8.99405 11.0833 6.41667C11.0833 3.83929 8.99405 1.75 6.41667 1.75C3.83929 1.75 1.75 3.83929 1.75 6.41667C1.75 8.99405 3.83929 11.0833 6.41667 11.0833Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          <path d="M12.25 12.25L9.71252 9.71252" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        <input
                          ref={dealOwnerSearchInputRef}
                          type="text"
                          className="deals-pipeline-search-input"
                          placeholder="Search deal owners"
                          value={dealOwnerSearchQuery}
                          onChange={(e) => setDealOwnerSearchQuery(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setIsDealOwnerDropdownOpen(false);
                            }
                          }}
                        />
                      </div>
                      <div className="deals-pipeline-list">
                        <button
                          type="button"
                          className={`deals-pipeline-option ${filterDealOwner === null ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFilterDealOwner(null);
                            setIsDealOwnerDropdownOpen(false);
                            setDealOwnerSearchQuery('');
                          }}
                        >
                          <span className="deals-pipeline-option-name">All deal owners</span>
                          {filterDealOwner === null && (
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-checkmark">
                              <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                        </button>
                        {dealOwnerDropdownList.length === 0 ? (
                          <div className="deals-pipeline-option" style={{ cursor: 'default', opacity: 0.6 }}>
                            {dealOwnerSearchQuery.trim() ? 'No deal owners found' : 'No deal owners on this pipeline'}
                          </div>
                        ) : (
                          dealOwnerDropdownList.map((owner) => (
                            <button
                              key={owner.id}
                              type="button"
                              className={`deals-pipeline-option ${filterDealOwner === owner.id ? 'active' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFilterDealOwner(owner.id);
                                setIsDealOwnerDropdownOpen(false);
                                setDealOwnerSearchQuery('');
                              }}
                            >
                              <span className="deals-pipeline-option-name">{getManagerDisplayLabel(owner)}</span>
                              {filterDealOwner === owner.id && (
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-checkmark">
                                  <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                </svg>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {(isAdmin || isCategoryManager) && !showPresalesDealOwnerFilter && (
                <div className="deals-pipeline-selector" ref={managerDropdownRef}>
                  <button
                    type="button"
                    className="filter-select deals-header-filter-control"
                    title={
                      selectedPipelineId != null && isBrideStylePresalesPipelineId(selectedPipelineId)
                        ? 'Show deals where this user is the deal owner (not the contact’s manager)'
                        : undefined
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsManagerDropdownOpen(!isManagerDropdownOpen);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                    }}
                  >
                    <span className="deals-date-range-label">{selectedManagerLabel}</span>
                    <span className="deals-date-range-caret">▾</span>
                  </button>
                  {isManagerDropdownOpen && (
                    <div className="deals-pipeline-dropdown deals-manager-filter-dropdown">
                      <div className="deals-pipeline-search-container">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-search-icon">
                          <path d="M6.41667 11.0833C8.99405 11.0833 11.0833 8.99405 11.0833 6.41667C11.0833 3.83929 8.99405 1.75 6.41667 1.75C3.83929 1.75 1.75 3.83929 1.75 6.41667C1.75 8.99405 3.83929 11.0833 6.41667 11.0833Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          <path d="M12.25 12.25L9.71252 9.71252" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        <input
                          ref={managerSearchInputRef}
                          type="text"
                          className="deals-pipeline-search-input"
                          placeholder="Search managers"
                          value={managerSearchQuery}
                          onChange={(e) => setManagerSearchQuery(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setIsManagerDropdownOpen(false);
                            }
                          }}
                        />
                      </div>
                      <div className="deals-pipeline-list">
                        <button
                          type="button"
                          className={`deals-pipeline-option ${filterManager === null ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFilterManager(null);
                            setIsManagerDropdownOpen(false);
                            setManagerSearchQuery('');
                          }}
                        >
                          <span className="deals-pipeline-option-name">All Manager</span>
                          {filterManager === null && (
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-checkmark">
                              <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                        </button>
                        {managerDropdownList.length === 0 ? (
                          <div className="deals-pipeline-option" style={{ cursor: 'default', opacity: 0.6 }}>
                            {managerSearchQuery.trim() ? 'No managers found' : 'No managers available'}
                          </div>
                        ) : (
                          managerDropdownList.map((manager) => (
                            <button
                              key={manager.id}
                              type="button"
                              className={`deals-pipeline-option ${filterManager === manager.id ? 'active' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFilterManager(manager.id);
                                setIsManagerDropdownOpen(false);
                                setManagerSearchQuery('');
                              }}
                            >
                              <span className="deals-pipeline-option-name">{getManagerDisplayLabel(manager)}</span>
                              {filterManager === manager.id && (
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-checkmark">
                                  <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                </svg>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="deals-header-right">
            {viewMode === 'pipeline' && (
              <>
                <div className="deals-pipeline-selector" ref={pipelineDropdownRef}>
                  <button 
                    className="deals-pipeline-btn deals-header-filter-control"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsPipelineDropdownOpen(!isPipelineDropdownOpen);
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-btn-grid-icon">
                      <rect x="2" y="2" width="5" height="5" rx="0.5" fill="currentColor"/>
                      <rect x="9" y="2" width="5" height="5" rx="0.5" fill="currentColor"/>
                      <rect x="2" y="9" width="5" height="5" rx="0.5" fill="currentColor"/>
                      <rect x="9" y="9" width="5" height="5" rx="0.5" fill="currentColor"/>
                    </svg>
                    <span className="deals-pipeline-btn-text">{selectedPipeline?.name || 'Select Pipeline'}</span>
                    <span className="deals-pipeline-btn-caret">▾</span>
                  </button>
                  {isPipelineDropdownOpen && (
                    <div className="deals-pipeline-dropdown">
                      {/* Search input */}
                      <div className="deals-pipeline-search-container">
                        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-search-icon">
                          <path d="M6.41667 11.0833C8.99405 11.0833 11.0833 8.99405 11.0833 6.41667C11.0833 3.83929 8.99405 1.75 6.41667 1.75C3.83929 1.75 1.75 3.83929 1.75 6.41667C1.75 8.99405 3.83929 11.0833 6.41667 11.0833Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          <path d="M12.25 12.25L9.71252 9.71252" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                        <input
                          ref={pipelineSearchInputRef}
                          type="text"
                          className="deals-pipeline-search-input"
                          placeholder="Search for pipelines"
                          value={pipelineSearchQuery}
                          onChange={(e) => setPipelineSearchQuery(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setIsPipelineDropdownOpen(false);
                            }
                          }}
                        />
                      </div>
                      
                      {/* Pipeline list */}
                      <div className="deals-pipeline-list">
                      {filteredPipelines.length === 0 ? (
                        <div className="deals-pipeline-option" style={{ cursor: 'default', opacity: 0.6 }}>
                            {pipelineSearchQuery.trim() ? 'No pipelines found' : 'No pipelines match the selected filters'}
                        </div>
                      ) : (
                        filteredPipelines.map((pipeline) => (
                        <button
                          key={pipeline.id}
                          className={`deals-pipeline-option ${selectedPipelineId === pipeline.id ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPipelineId(pipeline.id);
                            if (pipeline.id !== null) {
                              localStorage.setItem('selectedPipelineId', pipeline.id.toString());
                            }
                            setIsPipelineDropdownOpen(false);
                                setPipelineSearchQuery('');
                          }}
                        >
                              <span className="deals-pipeline-option-name">{pipeline.name}</span>
                              {selectedPipelineId === pipeline.id && (
                                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-checkmark">
                                  <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                </svg>
                              )}
                        </button>
                        ))
                      )}
                      </div>

                      {/* Divider */}
                      <div className="deals-pipeline-divider"></div>

                      {/* Actions */}
                      <div className="deals-pipeline-actions">
                        {isAdmin && (
                          <button
                            className="deals-pipeline-action-option"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsPipelineDropdownOpen(false);
                              setPipelineSearchQuery('');
                              navigate('/pipelines');
                            }}
                          >
                            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-action-icon">
                              <path d="M2 4H14M2 8H14M2 12H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                            <span>Manage pipelines</span>
                          </button>
                        )}
                        <button
                          className="deals-pipeline-action-option"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleReorderPipelines();
                          }}
                        >
                          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-action-icon">
                            <path d="M4 6H12M4 10H12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                          </svg>
                          <span>Reorder pipelines</span>
                        </button>
                      </div>

                      {/* Divider */}
                      <div className="deals-pipeline-divider"></div>

                      {/* New pipeline option */}
                      {isAdmin && (
                        <button
                          className="deals-pipeline-new-option"
                          onClick={(e) => {
                            e.stopPropagation();
                            setIsPipelineModalOpen(true);
                            setIsPipelineDropdownOpen(false);
                            setPipelineSearchQuery('');
                          }}
                        >
                          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-pipeline-plus-icon">
                            <path d="M8 3.33334V12.6667M3.33334 8H12.6667" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                          </svg>
                          <span>New pipeline</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
            <div className="deals-filter-button-container" ref={filterDropdownRef}>
              <button 
                className="deals-filter-btn deals-header-filter-control"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsFilterDropdownOpen(!isFilterDropdownOpen);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-filter-btn-icon">
                  <path d="M2 4H14M4 8H12M6 12H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
                <span className="deals-filter-btn-text">Filter</span>
                <span className="deals-filter-btn-caret">▾</span>
              </button>
              {isFilterDropdownOpen && (
                <div className="deals-filter-dropdown">
                  <button
                    className={`deals-filter-option ${filterStatus === 'all' ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterStatus('all');
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    All
                  </button>
                  <button
                    className={`deals-filter-option ${filterStatus === 'IN_PROGRESS' ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterStatus('IN_PROGRESS');
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    Open deals
                  </button>
                  <button
                    className={`deals-filter-option ${filterStatus === 'WON' ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterStatus('WON');
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    Won
                  </button>
                  <button
                    className={`deals-filter-option ${filterStatus === 'LOST' ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterStatus('LOST');
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    Lost
                  </button>
                  <div className="deals-filter-divider"></div>
                  <div className="deals-filter-section-label">Deal Source</div>
                  <button
                    className={`deals-filter-option ${filterSource === null ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFilterSource(null);
                      localStorage.removeItem('dealsFilterSource');
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    All Sources
                  </button>
                  {DEAL_SOURCE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      className={`deals-filter-option ${filterSource === option.value ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFilterSource(option.value);
                        localStorage.setItem('dealsFilterSource', option.value);
                        setIsFilterDropdownOpen(false);
                      }}
                    >
                      {option.label}
                    </button>
                  ))}
                  {savedFilters.length > 0 && (
                    <>
                      <div className="deals-filter-divider"></div>
                      {savedFilters.map((filter, idx) => (
                        <div
                          key={idx}
                          className={`deals-filter-option ${activeFilterName === filter.name ? 'active' : ''}`}
                          title={activeFilterName === filter.name ? 'Click to deselect' : 'Click to apply'}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSavedFilter(filter);
                          }}
                        >
                          <span className="filter-padlock-icon">🔒</span>
                          <span className="filter-option-name">{filter.name}</span>
                          <button
                            className="filter-delete-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteFilter(filter.name);
                            }}
                            title="Delete filter"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <line x1="10" y1="11" x2="10" y2="17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                              <line x1="14" y1="11" x2="14" y2="17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                            </svg>
                          </button>
                        </div>
                      ))}
                    </>
                  )}
                  <div className="deals-filter-divider"></div>
                  <button
                    className="deals-filter-option add-filter-option"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFilterModalOpen(true);
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    <span className="add-filter-icon">+</span>
                    <span>Add new filter</span>
                  </button>
                </div>
              )}
            </div>
            {viewMode === 'list' && hasSelection && (
              <>
                <button
                  className="deals-delete-selected-btn"
                  onClick={() => void handleBulkDelete()}
                  disabled={!hasSelection || bulkDeleteLoading}
                >
                  {bulkDeleteLoading ? 'Deleting…' : 'Delete selected'}
                </button>
                <button
                  className="deals-select-all-btn"
                  onClick={selectAllFiltered}
                  disabled={filteredDeals.length === 0 || allFilteredSelected || bulkDeleteLoading}
                >
                  Select all
                </button>
                <button
                  className="deals-clear-selection-btn"
                  onClick={clearSelection}
                  disabled={bulkDeleteLoading}
                >
                  Clear selection
                </button>
                <span className="deals-selection-count">{selectedDealIds.size} selected</span>
              </>
            )}
          </div>
        </div>
        <div className="deals-header-bottom">
          {selectedPipelineId && (
            <div className="deals-total-count">
              Showing {headerDealCounts.visible} of {headerDealCounts.total}{' '}
              {headerDealCounts.total === 1 ? 'deal' : 'deals'}
              <span
                ref={infoIconRef}
                className={`deals-info-icon ${isSummaryOpen ? 'summary-open' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (viewMode === 'pipeline') {
                    setIsSummaryOpen(!isSummaryOpen);
                  }
                }}
                title={viewMode === 'pipeline' ? 'View summary' : 'Total deals in selected pipeline and status'}
                style={{ cursor: viewMode === 'pipeline' ? 'pointer' : 'help' }}
              >
                ℹ️
                {viewMode === 'pipeline' && isSummaryOpen && (
                  <div className="deals-summary-card">
                    <div className="deals-summary-section">
                      <div className="deals-summary-label">Total:</div>
                      <div className="deals-summary-values">
                        <span className="deals-summary-value">{formatCurrency(financialSummary.totalValue)}</span>
                        <span className="deals-summary-weighted">
                          <span className="deals-summary-icon">⚖️</span>
                          {formatCurrency(financialSummary.weightedValue)}
                        </span>
                        <span className="deals-summary-count">{financialSummary.dealCount} deals</span>
                      </div>
                    </div>
                  </div>
                )}
              </span>
            </div>
          )}
          <div className="deals-sort-container" ref={sortDropdownRef}>
            <button
              className="deals-sort-icon-btn"
              onClick={(e) => {
                e.stopPropagation();
                const newDirection = sortDirection === 'asc' ? 'desc' : 'asc';
                setSortDirection(newDirection);
                localStorage.setItem('dealsSortDirection', newDirection);
              }}
              aria-label={sortDirection === 'asc' ? 'Sort ascending - Click to change to descending' : 'Sort descending - Click to change to ascending'}
              onMouseEnter={(e) => {
                const button = e.currentTarget;
                const rect = button.getBoundingClientRect();
                const tooltip = document.querySelector('.deals-sort-tooltip') as HTMLElement;
                if (tooltip) {
                  const tooltipText = sortDirection === 'asc' ? 'Ascending order - Click to sort descending' : 'Descending order - Click to sort ascending';
                  tooltip.textContent = tooltipText;
                  tooltip.style.display = 'block';
                  // Force reflow to get accurate dimensions
                  void tooltip.offsetWidth;
                  const tooltipHeight = tooltip.offsetHeight;
                  const left = rect.left + rect.width / 2;
                  const top = rect.top - tooltipHeight - 10;
                  
                  tooltip.style.left = `${left}px`;
                  tooltip.style.top = `${Math.max(10, top)}px`;
                  tooltip.classList.add('show');
                }
              }}
              onMouseLeave={() => {
                const tooltip = document.querySelector('.deals-sort-tooltip') as HTMLElement;
                if (tooltip) {
                  tooltip.classList.remove('show');
                  setTimeout(() => {
                    if (!tooltip.classList.contains('show')) {
                      tooltip.style.display = 'none';
                    }
                  }, 200);
                }
              }}
            >
              {sortDirection === 'asc' ? (
                <svg width="18" height="18" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M8 12L3 7H7V3H9V7H13L8 12Z" fill="currentColor"/>
                </svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M8 4L13 9H9V13H7V9H3L8 4Z" fill="currentColor"/>
                </svg>
              )}
            </button>
            <span className="deals-sort-label">Sort by:</span>
            <button 
              className="deals-sort-btn"
              onClick={(e) => {
                e.stopPropagation();
                setIsSortDropdownOpen(!isSortDropdownOpen);
              }}
            >
              {getSortFieldLabel(sortField)}
              <span style={{ marginLeft: '6px' }}>▾</span>
            </button>
            {isSortDropdownOpen && (
              <div className="deals-sort-dropdown">
                <div className="deals-sort-dropdown-title">SORT BY</div>
                {sortOptions.map((option) => (
                  <button
                    key={option.value}
                    className={`deals-sort-option ${sortField === option.value ? 'active' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSortField(option.value);
                      localStorage.setItem('dealsSortField', option.value);
                      setIsSortDropdownOpen(false);
                    }}
                  >
                    <span>{option.label}</span>
                    {sortField === option.value && (
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="deals-sort-checkmark">
                        <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {bulkDeleteError && <div className="deals-inline-error">{bulkDeleteError}</div>}

      <div className="deals-content">
        {bulkDeleteLoading && (
          <div className="deals-loading-overlay" role="status" aria-live="polite">
            <div className="deals-loading-spinner" />
            <span>Deleting selected deals…</span>
          </div>
        )}
        {viewMode === 'pipeline' ? (
          <>
            {/* Status Zones - fixed at bottom of viewport when dragging a deal */}
            {draggedDealId && (
              <div className="kanban-action-zones-fixed">
                {/* Delete Zone - Leftmost */}
                <div
                  className={`kanban-delete-zone ${isDragOverDeleteZone ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragPosition({ x: e.clientX, y: e.clientY });
                    setIsDragOverDeleteZone(true);
                    setIsDragOverWonZone(false);
                    setIsDragOverLostZone(false);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setIsDragOverDeleteZone(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDragOverDeleteZone(false);
                    // Get the deal ID from the dataTransfer or state
                    const dealIdFromData = e.dataTransfer.getData('text/plain');
                    const dealId = dealIdFromData ? Number(dealIdFromData) : draggedDealId;
                    
                    if (dealId) {
                      const deal = deals.find(d => d.id === dealId);
                      if (deal) {
                        // Clear dragged state first
                        setDraggedDealId(null);
                        setDragPosition(null);
                        // Set flag to prevent immediate closing
                        deleteModalJustOpened.current = true;
                        // Use setTimeout to ensure all drag events are complete before showing modal
                        setTimeout(() => {
                          setDeleteConfirmDeal(deal);
                          // Reset flag after modal is shown
                          setTimeout(() => {
                            deleteModalJustOpened.current = false;
                          }, 100);
                        }, 50);
                      }
                    }
                  }}
                >
                  <div className="kanban-delete-zone-content">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                      <path d="M10 11v6M14 11v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <p className="kanban-delete-zone-text">Delete</p>
                  </div>
                </div>

                {/* WON Zone - Middle - Only show if dragged deal is not already WON */}
                {(() => {
                  const draggedDeal = draggedDealId ? deals.find(d => d.id === draggedDealId) : null;
                  const canShowWonZone = draggedDeal
                    ? (hasServiceAssignments(draggedDeal)
                        ? hasServiceOutcome(draggedDeal, 'OPEN')
                        : draggedDeal.status !== 'WON')
                    : false;
                  return canShowWonZone ? (
                <div
                  className={`kanban-status-zone kanban-won-zone ${isDragOverWonZone ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragPosition({ x: e.clientX, y: e.clientY });
                    setIsDragOverWonZone(true);
                    setIsDragOverDeleteZone(false);
                    setIsDragOverLostZone(false);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setIsDragOverWonZone(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOverWonZone(false);
                    if (draggedDealId) {
                      const deal = deals.find(d => d.id === draggedDealId);
                      if (deal && (hasServiceAssignments(deal) ? hasServiceOutcome(deal, 'OPEN') : deal.status !== 'WON')) {
                        void handleStatusUpdate(draggedDealId, 'WON');
                      }
                    }
                    setDraggedDealId(null);
                    setDragPosition(null);
                  }}
                >
                  <div className="kanban-status-zone-content">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M20 6L9 17l-5-5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <p className="kanban-status-zone-text">Mark as WON</p>
                  </div>
                </div>
                  ) : null;
                })()}

                {/* LOST Zone - Rightmost - Only show if dragged deal is not already LOST */}
                {(() => {
                  const draggedDeal = draggedDealId ? deals.find(d => d.id === draggedDealId) : null;
                  const canShowLostZone = draggedDeal
                    ? (hasServiceAssignments(draggedDeal)
                        ? hasServiceOutcome(draggedDeal, 'OPEN')
                        : draggedDeal.status !== 'LOST')
                    : false;
                  return canShowLostZone ? (
                <div
                  className={`kanban-status-zone kanban-lost-zone ${isDragOverLostZone ? 'drag-over' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragPosition({ x: e.clientX, y: e.clientY });
                    setIsDragOverLostZone(true);
                    setIsDragOverDeleteZone(false);
                    setIsDragOverWonZone(false);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setIsDragOverLostZone(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragOverLostZone(false);
                    if (draggedDealId) {
                      const deal = deals.find(d => d.id === draggedDealId);
                      if (deal && (hasServiceAssignments(deal) ? hasServiceOutcome(deal, 'OPEN') : deal.status !== 'LOST')) {
                        void handleStatusUpdate(draggedDealId, 'LOST');
                      }
                    }
                    setDraggedDealId(null);
                    setDragPosition(null);
                  }}
                >
                  <div className="kanban-status-zone-content">
                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <p className="kanban-status-zone-text">Mark as LOST</p>
                  </div>
                </div>
                  ) : null;
                })()}
              </div>
            )}
            <div 
              className="deals-kanban-board" 
              ref={kanbanBoardRef}
            >
            {pipelines.length === 0 ? (
              <div className="kanban-empty-state">
                <h3>No pipelines available</h3>
                <p>
                  {isAdmin
                    ? 'Create a pipeline and link it to a team to get started.'
                    : 'You do not have access to any pipelines. Ask an administrator to add you to a team that is linked to the pipelines you need.'}
                </p>
                {!isAdmin && (
                  <p style={{ marginTop: '0.75rem', color: '#6b7280', fontSize: '0.9rem' }}>
                    Sales users must be the team manager or a team member; presales users must be a team member.
                  </p>
                )}
              </div>
            ) : !selectedPipelineId ? (
              <div className="kanban-empty-state">
                <p>Please select a pipeline to view deals</p>
              </div>
            ) : pipelineStages.length === 0 ? (
              <div className="kanban-empty-state">
                <p>No stages found in the selected pipeline</p>
              </div>
            ) : (
              <>
                {pipelineStages.map((stage) => {
                  let stageDeals = dealsByStage.get(stage.id) || [];
                  const totals = stageTotals.get(stage.id) || { total: 0, count: 0 };
                  const isDiversionStage = stage.name?.toLowerCase() === 'diversion';

                  // Apply diversion-stage-only search filter
                  if (isDiversionStage && diversionSearchQuery.trim()) {
                    const diversionQuery = diversionSearchQuery.trim().toLowerCase();
                    stageDeals = stageDeals.filter((deal) => {
                      const personName = deal.personName || getPersonNameSync(deal.personId);
                      const organizationName = deal.organizationId
                        ? organizationsById.get(deal.organizationId)?.name ?? ''
                        : '';

                      return (
                        (deal.name && deal.name.toLowerCase().includes(diversionQuery)) ||
                        (personName && personName.toLowerCase().includes(diversionQuery)) ||
                        (organizationName && organizationName.toLowerCase().includes(diversionQuery)) ||
                        (deal.venue && deal.venue.toLowerCase().includes(diversionQuery))
                      );
                    });
                  }

                  return (
                    <div key={stage.id} className={`kanban-column ${isDiversionStage ? 'diversion-stage' : ''}`}>
                      <div className="kanban-column-header">
                        <div className="kanban-column-header-top">
                          <h3 className="kanban-column-title">
                            {getDisplayStageName(stage.name, {
                              isTbsPipeline: isTbsPipeline(selectedPipeline),
                              pipelineId: selectedPipeline?.id,
                            })}
                          </h3>
                          {isDiversionStage && (
                            <div className="diversion-stage-search-wrapper">
                              <span className="diversion-stage-search-icon" aria-hidden="true">
                                🔍
                              </span>
                              <input
                                type="text"
                                className="deals-search-input diversion-stage-search-input"
                                placeholder=""
                                aria-label="Search deals in diversion"
                                value={diversionSearchQuery}
                                onChange={(e) => setDiversionSearchQuery(e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </div>
                          )}
                        </div>
                        <div className="kanban-column-summary">
                          {formatCurrency(totals.total)} • {totals.count} deals
                        </div>
                      </div>
                      <div 
                        className="kanban-column-content"
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (draggedDealId) {
                            setDragPosition({ x: e.clientX, y: e.clientY });
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          const dealId = e.dataTransfer.getData('text/plain');
                          if (dealId && draggedDealId) {
                            const deal = deals.find(d => d.id === Number(dealId));
                            if (deal && deal.stageId !== stage.id) {
                              void handleStageUpdate(Number(dealId), stage.id);
                            }
                          }
                          setDraggedDealId(null);
                          setIsDragOverDeleteZone(false);
                          setIsDragOverWonZone(false);
                          setIsDragOverLostZone(false);
                        }}
                      >
                        {stageDeals.length === 0 ? (
                          <div className="kanban-empty">No deals</div>
                        ) : (
                          stageDeals.map((deal) => {
                            // Use personName from deal if available (from API response), otherwise lookup from persons array
                            const personName = deal.personName || getPersonNameSync(deal.personId);
                            const organizationName = deal.organizationId
                              ? organizationsById.get(deal.organizationId)?.name ?? `Organization ${deal.organizationId}`
                              : null;

                            const allOrgNamesForPerson = resolveAllOrgNamesForPerson(
                              deal.personId,
                              organizationName,
                            );

                            // "Active +n" = open deals in *other* pipelines (exclude selected). If only in selected pipeline, don't show +n.
                            const openDealsInfo = deal.personId && personOpenDealsInfo ? personOpenDealsInfo[deal.personId] : undefined;
                            const otherPipelineIds = openDealsInfo?.pipelineIds?.filter((id) => id !== selectedPipelineId) ?? [];
                            const openDealsCountOther = otherPipelineIds.length;
                            let organizationsLabel: string | null = null;
                            if (openDealsCountOther > 0) {
                              organizationsLabel = `Active +${openDealsCountOther}`;
                            } else if (allOrgNamesForPerson.length > 0) {
                              const remainingCount = allOrgNamesForPerson.length - 1;
                              if (remainingCount > 0) {
                                organizationsLabel = `Active +${remainingCount} more`;
                              } else {
                                organizationsLabel = 'Active';
                              }
                            }
                            // Check if event date is within 2 months from today (future events only)
                            const eventDate = getFirstEventDate(deal);
                            const monthsDiff = calculateMonthsDifference(eventDate);
                            const isWithin2Months = monthsDiff !== null && monthsDiff >= 0 && monthsDiff <= 2;
                            
                            // Check if this deal should be flagged as "already won"
                            const alreadyWonInfo = getAlreadyWonInfo(deal);
                            const showTbsServiceBreakdown = dealShowsTbsKanbanServiceBreakdown(deal);
                            const visibleTbsServiceTypes = getVisibleTbsServiceTypesForKanbanCard(selectedPipeline, deal);
                            const hideTbsServiceBoxForStage = shouldHideTbsServiceBoxOnKanbanStage(stage.name);
                            const isSingleServiceManagerPipeline = Boolean(
                              getServiceManagerServiceTypeForOrganizationId(selectedPipeline?.organization?.id),
                            );
                            const shouldShowTbsServiceGrid =
                              showTbsServiceBreakdown &&
                              !hideTbsServiceBoxForStage &&
                              (!isSingleServiceManagerPipeline || visibleTbsServiceTypes.length > 1);
                            const useSingleServiceTotals =
                              showTbsServiceBreakdown &&
                              isSingleServiceManagerPipeline &&
                              visibleTbsServiceTypes.length === 1;
                            
                            // If deal is already won, don't apply event-within-2months class (already-won takes priority)
                            const shouldShowEventWithin2Months = isWithin2Months && !alreadyWonInfo.isAlreadyWon;
                            
                            return (
                <div
                  key={deal.id}
                                title={tbsRmServicePipelineHover(deal)}
                                className={`kanban-card ${selectedDeal?.id === deal.id ? 'selected' : ''} ${openDropdownDealId === deal.id ? 'dropdown-open' : ''} ${draggedDealId === deal.id ? 'dragging' : ''} ${deal.status === 'WON' ? 'status-won' : ''} ${deal.status === 'LOST' ? 'status-lost' : ''} ${shouldShowEventWithin2Months ? 'event-within-2months' : ''} ${alreadyWonInfo.isAlreadyWon ? 'already-won' : ''}`}
                                draggable
                                onDragStart={(e) => {
                                  setDraggedDealId(deal.id);
                                  setDragPosition({ x: e.clientX, y: e.clientY });
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', deal.id.toString());
                                  // Add a slight delay to allow drag image to be set
                                  setTimeout(() => {
                                    if (e.dataTransfer) {
                                      e.dataTransfer.effectAllowed = 'move';
                                    }
                                  }, 0);
                                }}
                                onDrag={(e) => {
                                  setDragPosition({ x: e.clientX, y: e.clientY });
                                }}
                                onDragEnd={() => {
                                  setDraggedDealId(null);
                                  setDragPosition(null);
                                  setIsDragOverDeleteZone(false);
                                  setIsDragOverWonZone(false);
                                  setIsDragOverLostZone(false);
                                }}
                                onClick={(e) => {
                                  // Don't navigate if clicking on the action button or dropdown
                                  if ((e.target as HTMLElement).closest('.kanban-card-action-btn, .kanban-card-dropdown')) {
                                    return;
                                  }
                                  navigate(`/deals/${deal.id}`);
                                }}
                              >
                                <div className="kanban-card-header">
                                  <div className="kanban-card-content">
                                    {deal.source && (
                                      <div className={`kanban-card-source-indicator source-${deal.source.toLowerCase()}`}></div>
                                    )}
                                    <div className="kanban-card-name">{deal.name || `Deal #${deal.id}`}</div>
                                    <div className="kanban-card-status-row">
                                      {(organizationsLabel || personName) && (
                                        <div 
                                          className="kanban-card-rsp"
                                          style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}
                                          onMouseEnter={(e: MouseEvent<HTMLDivElement>) => {
                                            const otherNames = [
                                              ...new Set(
                                                otherPipelineIds
                                                  .map((id) => pipelines.find((p) => p.id === id)?.name)
                                                  .filter(Boolean),
                                              ),
                                            ] as string[];
                                            showActiveOrganizationTooltip(
                                              deal,
                                              organizationName,
                                              personName,
                                              otherNames,
                                              e.currentTarget.getBoundingClientRect(),
                                            );
                                          }}
                                          onMouseLeave={() => {
                                            setHoveredDealId(null);
                                            hoveredDealIdRef.current = null;
                                            setTooltipPosition(null);
                                          }}
                                        >
                                          {organizationsLabel && (
                                            <div>
                                              {organizationsLabel.startsWith('Active') ? (
                                                <>
                                                  <span style={{ color: '#ef4444' }}>Active</span>
                                                  {organizationsLabel.replace('Active', '')}
                                                </>
                                              ) : (
                                                organizationsLabel
                                              )}
                                            </div>
                                          )}
                                          {personName && <div>{personName}</div>}
                                        </div>
                                      )}
                                      {(deal.status === 'WON' || deal.status === 'LOST') &&
                                        !(deal.serviceAssignments && deal.serviceAssignments.length > 0) && (
                                        <span className={`kanban-card-status-badge status-${deal.status.toLowerCase()}`}>
                                          {deal.status}
                                        </span>
                                      )}
                                    </div>
                                    {eventDate && (
                                      <div className="kanban-card-date">
                                        {formatDate(eventDate)}
                                      </div>
                                    )}
                                    {deal.relationshipManagerDeals && deal.relationshipManagerDeals.length > 0 && (
                                      <div className="kanban-card-rm-status">
                                        <div className="kanban-card-rm-status-title">RM status</div>
                                        {deal.relationshipManagerDeals.slice(0, 2).map((rm) => (
                                          <div key={rm.dealId} className="kanban-card-rm-status-line">
                                            {rm.ownerDisplayName || 'Relationship Manager'} ·{' '}
                                            {rm.pipelineName || `Pipeline ${rm.pipelineId ?? '—'}`} ·{' '}
                                            {rm.stageName || `Stage ${rm.stageId ?? '—'}`}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {isDiversionStage && deal.referencedPipelineId && (
                                      <div className="kanban-card-diverted-from">
                                        Diverted from: {referencedPipelineNames[deal.referencedPipelineId!] ?? pipelines.find(p => p.id === deal.referencedPipelineId)?.name ?? `Pipeline ${deal.referencedPipelineId}`}
                                      </div>
                                    )}
                                    {shouldShowTbsServiceGrid && (
                                      renderServiceStatusValueGrid(deal, visibleTbsServiceTypes)
                                    )}
                                    <div
                                      className={`kanban-card-value${showTbsServiceBreakdown ? ' kanban-card-value--tbs-totals' : ''}${useSingleServiceTotals ? ' kanban-card-value--single-service-totals' : ''}`}
                                    >
                                      {showTbsServiceBreakdown ? (
                                        <div className="kanban-card-tbs-totals">
                                          <div className="kanban-card-tbs-total-row">
                                            <span className="kanban-card-tbs-total-label">Budget total</span>
                                            <span className="kanban-card-tbs-total-value kanban-card-tbs-total-value--budget">
                                              {formatCurrency(sumTbsServiceBudgetsOnDeal(deal, visibleTbsServiceTypes))}
                                            </span>
                                          </div>
                                          <div className="kanban-card-tbs-total-row">
                                            <span className="kanban-card-tbs-total-label">Value total</span>
                                            <span className="kanban-card-tbs-total-value kanban-card-tbs-total-value--value">
                                              {formatCurrency(sumTbsServiceValuesOnDeal(deal, visibleTbsServiceTypes))}
                                            </span>
                                          </div>
                                        </div>
                                      ) : (
                                        formatCurrency(getKanbanCardDisplayValue(deal))
                                      )}
                                      {alreadyWonInfo.isAlreadyWon && (
                                        <span 
                                          className="already-won-text"
                                          onMouseEnter={(e) => {
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            setHoveredDealId(deal.id);
                                            setTooltipPosition({
                                              top: rect.top - 10,
                                              left: rect.left + rect.width / 2,
                                              organizationName: alreadyWonInfo.wonOrganizationName,
                                              personName: null,
                                            });
                                          }}
                                          onMouseLeave={() => {
                                            setHoveredDealId(null);
                                            setTooltipPosition(null);
                                          }}
                                          style={{ marginLeft: '8px' }}
                                        >
                                          Already Won
                                        </span>
                                      )}
                                    </div>
                                    {deal.personId != null &&
                                      getCrossPipelineStatusLookupPipelineId(deal.pipelineId) != null && (
                                      <CrossPipelineSiblingBlock
                                        sibling={deal.crossPipelineSibling}
                                        sourcePipelineId={deal.pipelineId}
                                        personId={deal.personId}
                                        formatCurrency={formatCurrency}
                                        transformStageName={(name, pipelineId) =>
                                          getDisplayStageName(name, { pipelineId })
                                        }
                                      />
                                    )}
                  </div>
                                  <button
                                    className={`kanban-card-action-btn ${shouldShowWarningIcon(deal.id) ? 'has-warning-icon' : ''} ${hasOverdueActivities(deal.id) ? 'has-overdue-activities' : hasTodayActivities(deal.id) ? 'has-today-activities' : ''}`}
                                    title=""
                                    onMouseEnter={(e) => {
                                      if (shouldShowWarningIcon(deal.id) || hasOverdueActivities(deal.id) || hasTodayActivities(deal.id) || hasFutureActivities(deal.id)) {
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        setHoveredButtonDealId(deal.id);
                                        setButtonTooltipPosition({
                                          top: rect.top - 35,
                                          left: rect.left + rect.width / 2,
                                        });
                                      }
                                    }}
                                    onMouseLeave={() => {
                                      setHoveredButtonDealId(null);
                                      setButtonTooltipPosition(null);
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (openDropdownDealId === deal.id) {
                                        setOpenDropdownDealId(null);
                                        setDropdownPosition(null);
                                      } else {
                                        const buttonRect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                        const dropdownWidth = 200;
                                        const dropdownHeight = 100;
                                        const viewportMargin = 8;
                                        
                                        let left = buttonRect.right + 8;
                                        let top = buttonRect.top;
                                        
                                        // Adjust if dropdown would go off right edge
                                        if (left + dropdownWidth > window.innerWidth - viewportMargin) {
                                          left = buttonRect.left - dropdownWidth - 8;
                                        }
                                        
                                        // Adjust if dropdown would go off bottom edge
                                        if (top + dropdownHeight > window.innerHeight - viewportMargin) {
                                          top = window.innerHeight - dropdownHeight - viewportMargin;
                                        }
                                        
                                        // Ensure dropdown doesn't go off top
                                        if (top < viewportMargin) {
                                          top = viewportMargin;
                                        }
                                        
                                        setDropdownPosition({
                                          top,
                                          left,
                                        });
                                        setOpenDropdownDealId(deal.id);
                                      }
                                    }}
                                    aria-label="Deal actions"
                                  >
                                    {shouldShowWarningIcon(deal.id) ? (
                                      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ display: 'block' }}>
                                        <circle cx="10" cy="10" r="9" fill="#F59E0B" stroke="#D97706" strokeWidth="1.5"/>
                                        <text x="10" y="14" textAnchor="middle" fill="#92400E" fontSize="14" fontWeight="bold" fontFamily="Arial, sans-serif">!</text>
                                      </svg>
                                    ) : hasOverdueActivities(deal.id) ? (
                                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                        <path d="M10 4L6 8L10 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                      </svg>
                                    ) : (
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                    </svg>
                                    )}
                                  </button>
                                </div>
                      </div>
                            );
                          })
                        )}
                  </div>
                      </div>
                  );
                })}
                {/* Unassigned deals column */}
                {(() => {
                  const unassignedDeals = dealsByStage.get('unassigned') || [];
                  const unassignedTotals = stageTotals.get('unassigned') || { total: 0, count: 0 };
                  if (unassignedDeals.length > 0) {
                    return (
                      <div className="kanban-column">
                        <div className="kanban-column-header">
                          <h3 className="kanban-column-title">Unassigned</h3>
                          <div className="kanban-column-summary">
                            {formatCurrency(unassignedTotals.total)} • {unassignedTotals.count} deals
                      </div>
                      </div>
                        <div 
                          className="kanban-column-content"
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (draggedDealId) {
                              setDragPosition({ x: e.clientX, y: e.clientY });
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const dealId = e.dataTransfer.getData('text/plain');
                            if (dealId && draggedDealId) {
                              // For unassigned, we need to set stageId to null or handle differently
                              // This depends on your backend API - you may need to handle this case
                              const deal = deals.find(d => d.id === Number(dealId));
                              if (deal && deal.stageId) {
                                // If your API supports removing stage assignment, call that here
                                // For now, we'll just clear the drag state
                              }
                            }
                            setDraggedDealId(null);
                            setIsDragOverDeleteZone(false);
                            setIsDragOverWonZone(false);
                            setIsDragOverLostZone(false);
                          }}
                        >
                          {unassignedDeals.map((deal) => {
                            // Use personName from deal if available (from API response), otherwise lookup from persons array
                            const personName = deal.personName || getPersonNameSync(deal.personId);
                            const organizationName = deal.organizationId
                              ? organizationsById.get(deal.organizationId)?.name ?? `Organization ${deal.organizationId}`
                              : null;

                            const allOrgNamesForPerson = resolveAllOrgNamesForPerson(
                              deal.personId,
                              organizationName,
                            );

                            // "Active +n" = open deals in *other* pipelines (exclude selected). If only in selected pipeline, don't show +n.
                            const openDealsInfoUnassigned = deal.personId && personOpenDealsInfo ? personOpenDealsInfo[deal.personId] : undefined;
                            const otherPipelineIdsUnassigned = openDealsInfoUnassigned?.pipelineIds?.filter((id) => id !== selectedPipelineId) ?? [];
                            const openDealsCountOtherUnassigned = otherPipelineIdsUnassigned.length;
                            let organizationsLabel = null;
                            if (openDealsCountOtherUnassigned > 0) {
                              organizationsLabel = `Active +${openDealsCountOtherUnassigned}`;
                            } else if (allOrgNamesForPerson.length > 0) {
                              const remainingCount = allOrgNamesForPerson.length - 1;
                              if (remainingCount > 0) {
                                organizationsLabel = `Active +${remainingCount} more`;
                              } else {
                                organizationsLabel = 'Active';
                              }
                            }
                            const eventDate = getFirstEventDate(deal);
                            const monthsDiff = calculateMonthsDifference(eventDate);
                            const isWithin2Months = monthsDiff !== null && monthsDiff >= 0 && monthsDiff <= 2;
                            
                            // Check if this deal should be flagged as "already won"
                            const alreadyWonInfo = getAlreadyWonInfo(deal);
                            const showTbsServiceBreakdown = dealShowsTbsKanbanServiceBreakdown(deal);
                            const visibleTbsServiceTypes = getVisibleTbsServiceTypesForKanbanCard(selectedPipeline, deal);
                            const isSingleServiceManagerPipeline = Boolean(
                              getServiceManagerServiceTypeForOrganizationId(selectedPipeline?.organization?.id),
                            );
                            const shouldShowTbsServiceGrid =
                              showTbsServiceBreakdown &&
                              (!isSingleServiceManagerPipeline || visibleTbsServiceTypes.length > 1);
                            const useSingleServiceTotals =
                              showTbsServiceBreakdown &&
                              isSingleServiceManagerPipeline &&
                              visibleTbsServiceTypes.length === 1;
                            
                            // If deal is already won, don't apply event-within-2months class (already-won takes priority)
                            const shouldShowEventWithin2Months = isWithin2Months && !alreadyWonInfo.isAlreadyWon;
                            
                            return (
                              <div
                                key={deal.id}
                                title={tbsRmServicePipelineHover(deal)}
                                className={`kanban-card ${selectedDeal?.id === deal.id ? 'selected' : ''} ${openDropdownDealId === deal.id ? 'dropdown-open' : ''} ${draggedDealId === deal.id ? 'dragging' : ''} ${deal.status === 'WON' ? 'status-won' : ''} ${deal.status === 'LOST' ? 'status-lost' : ''} ${shouldShowEventWithin2Months ? 'event-within-2months' : ''} ${alreadyWonInfo.isAlreadyWon ? 'already-won' : ''}`}
                                draggable
                                onDragStart={(e) => {
                                  setDraggedDealId(deal.id);
                                  setDragPosition({ x: e.clientX, y: e.clientY });
                                  e.dataTransfer.effectAllowed = 'move';
                                  e.dataTransfer.setData('text/plain', deal.id.toString());
                                  setTimeout(() => {
                                    if (e.dataTransfer) {
                                      e.dataTransfer.effectAllowed = 'move';
                                    }
                                  }, 0);
                                }}
                                onDrag={(e) => {
                                  setDragPosition({ x: e.clientX, y: e.clientY });
                                }}
                                onDragEnd={() => {
                                  setDraggedDealId(null);
                                  setDragPosition(null);
                                  setIsDragOverDeleteZone(false);
                                  setIsDragOverWonZone(false);
                                  setIsDragOverLostZone(false);
                                }}
                                onClick={(e) => {
                                  // Don't navigate if clicking on the action button or dropdown
                                  if ((e.target as HTMLElement).closest('.kanban-card-action-btn, .kanban-card-dropdown')) {
                                    return;
                                  }
                                  navigate(`/deals/${deal.id}`);
                                }}
                              >
                                <div className="kanban-card-header">
                                  <div className="kanban-card-content">
                                    {deal.source && (
                                      <div className={`kanban-card-source-indicator source-${deal.source.toLowerCase()}`}></div>
                                    )}
                                    <div className="kanban-card-name">{deal.name || `Deal #${deal.id}`}</div>
                                    <div className="kanban-card-status-row">
                                      {(organizationsLabel || personName) && (
                                        <div 
                                          className="kanban-card-rsp"
                                          style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}
                                          onMouseEnter={(e: MouseEvent<HTMLDivElement>) => {
                                            const otherNamesUnassigned = [
                                              ...new Set(
                                                otherPipelineIdsUnassigned
                                                  .map((id) => pipelines.find((p) => p.id === id)?.name)
                                                  .filter(Boolean),
                                              ),
                                            ] as string[];
                                            showActiveOrganizationTooltip(
                                              deal,
                                              organizationName,
                                              personName,
                                              otherNamesUnassigned,
                                              e.currentTarget.getBoundingClientRect(),
                                            );
                                          }}
                                          onMouseLeave={() => {
                                            setHoveredDealId(null);
                                            hoveredDealIdRef.current = null;
                                            setTooltipPosition(null);
                                          }}
                                        >
                                          {organizationsLabel && (
                                            <div>
                                              {organizationsLabel.startsWith('Active') ? (
                                                <>
                                                  <span style={{ color: '#ef4444' }}>Active</span>
                                                  {organizationsLabel.replace('Active', '')}
                                                </>
                                              ) : (
                                                organizationsLabel
                                              )}
                                            </div>
                                          )}
                                          {personName && <div>{personName}</div>}
                                        </div>
                                      )}
                                      {(deal.status === 'WON' || deal.status === 'LOST') &&
                                        !(deal.serviceAssignments && deal.serviceAssignments.length > 0) && (
                                        <span className={`kanban-card-status-badge status-${deal.status.toLowerCase()}`}>
                                          {deal.status}
                                        </span>
                                      )}
                                    </div>
                                    {eventDate && (
                                      <div className="kanban-card-date">
                                        {formatDate(eventDate)}
                                      </div>
                                    )}
                                    {deal.relationshipManagerDeals && deal.relationshipManagerDeals.length > 0 && (
                                      <div className="kanban-card-rm-status">
                                        <div className="kanban-card-rm-status-title">RM status</div>
                                        {deal.relationshipManagerDeals.slice(0, 2).map((rm) => (
                                          <div key={rm.dealId} className="kanban-card-rm-status-line">
                                            {rm.ownerDisplayName || 'Relationship Manager'} ·{' '}
                                            {rm.pipelineName || `Pipeline ${rm.pipelineId ?? '—'}`} ·{' '}
                                            {rm.stageName || `Stage ${rm.stageId ?? '—'}`}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {shouldShowTbsServiceGrid && (
                                      renderServiceStatusValueGrid(deal, visibleTbsServiceTypes)
                                    )}
                                    <div
                                      className={`kanban-card-value${showTbsServiceBreakdown ? ' kanban-card-value--tbs-totals' : ''}${useSingleServiceTotals ? ' kanban-card-value--single-service-totals' : ''}`}
                                    >
                                      {showTbsServiceBreakdown ? (
                                        <div className="kanban-card-tbs-totals">
                                          <div className="kanban-card-tbs-total-row">
                                            <span className="kanban-card-tbs-total-label">Budget total</span>
                                            <span className="kanban-card-tbs-total-value kanban-card-tbs-total-value--budget">
                                              {formatCurrency(sumTbsServiceBudgetsOnDeal(deal, visibleTbsServiceTypes))}
                                            </span>
                                          </div>
                                          <div className="kanban-card-tbs-total-row">
                                            <span className="kanban-card-tbs-total-label">Value total</span>
                                            <span className="kanban-card-tbs-total-value kanban-card-tbs-total-value--value">
                                              {formatCurrency(sumTbsServiceValuesOnDeal(deal, visibleTbsServiceTypes))}
                                            </span>
                                          </div>
                                        </div>
                                      ) : (
                                        formatCurrency(getKanbanCardDisplayValue(deal))
                                      )}
                                      {alreadyWonInfo.isAlreadyWon && (
                                        <span 
                                          className="already-won-text"
                                          onMouseEnter={(e) => {
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            setHoveredDealId(deal.id);
                                            setTooltipPosition({
                                              top: rect.top - 10,
                                              left: rect.left + rect.width / 2,
                                              organizationName: alreadyWonInfo.wonOrganizationName,
                                              personName: null,
                                            });
                                          }}
                                          onMouseLeave={() => {
                                            setHoveredDealId(null);
                                            setTooltipPosition(null);
                                          }}
                                          style={{ marginLeft: '8px' }}
                                        >
                                          Already Won
                                        </span>
                                      )}
                                    </div>
                                    {deal.personId != null &&
                                      getCrossPipelineStatusLookupPipelineId(deal.pipelineId) != null && (
                                      <CrossPipelineSiblingBlock
                                        sibling={deal.crossPipelineSibling}
                                        sourcePipelineId={deal.pipelineId}
                                        personId={deal.personId}
                                        formatCurrency={formatCurrency}
                                        transformStageName={(name, pipelineId) =>
                                          getDisplayStageName(name, { pipelineId })
                                        }
                                      />
                                    )}
                  </div>
                                  <button
                                    className={`kanban-card-action-btn ${shouldShowWarningIcon(deal.id) ? 'has-warning-icon' : ''} ${hasOverdueActivities(deal.id) ? 'has-overdue-activities' : hasTodayActivities(deal.id) ? 'has-today-activities' : ''}`}
                                    title=""
                                    onMouseEnter={(e) => {
                                      if (shouldShowWarningIcon(deal.id) || hasOverdueActivities(deal.id) || hasTodayActivities(deal.id) || hasFutureActivities(deal.id)) {
                                        const rect = e.currentTarget.getBoundingClientRect();
                                        setHoveredButtonDealId(deal.id);
                                        setButtonTooltipPosition({
                                          top: rect.top - 35,
                                          left: rect.left + rect.width / 2,
                                        });
                                      }
                                    }}
                                    onMouseLeave={() => {
                                      setHoveredButtonDealId(null);
                                      setButtonTooltipPosition(null);
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const buttonRect = e.currentTarget.getBoundingClientRect();
                                      if (openDropdownDealId === deal.id) {
                                        setOpenDropdownDealId(null);
                                        setDropdownPosition(null);
                                      } else {
                                        setOpenDropdownDealId(deal.id);
                                        // Position dropdown to the RIGHT of the deal card button
                                        const dropdownWidth = 200;
                                        const dropdownHeight = 104; // 2 items @ 48px each + 8px padding
                                        const margin = 8; // Space between button and dropdown
                                        const viewportMargin = 16;
                                        
                                        // ALWAYS position to the right of the button first
                                        let left = buttonRect.right + margin;
                                        let top = buttonRect.top;
                                        
                                        // Only move to left if absolutely necessary (would go off right edge)
                                        const wouldGoOffRight = left + dropdownWidth > window.innerWidth - viewportMargin;
                                        const wouldGoOffLeft = buttonRect.left - dropdownWidth - margin < viewportMargin;
                                        
                                        // If it would go off right AND there's space on the left, move to left
                                        if (wouldGoOffRight && !wouldGoOffLeft) {
                                          left = buttonRect.left - dropdownWidth - margin;
                                        }
                                        // If it would go off right AND left, keep it on right but adjust
                                        else if (wouldGoOffRight && wouldGoOffLeft) {
                                          left = window.innerWidth - dropdownWidth - viewportMargin;
                                        }
                                        
                                        // Ensure dropdown doesn't go off bottom
                                        if (top + dropdownHeight > window.innerHeight - viewportMargin) {
                                          top = window.innerHeight - dropdownHeight - viewportMargin;
                                        }
                                        
                                        // Ensure dropdown doesn't go off top
                                        if (top < viewportMargin) {
                                          top = viewportMargin;
                                        }
                                        
                                        setDropdownPosition({
                                          top,
                                          left,
                                        });
                                        setOpenDropdownDealId(deal.id);
                                      }
                                    }}
                                    aria-label="Deal actions"
                                  >
                                    {shouldShowWarningIcon(deal.id) ? (
                                      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ display: 'block' }}>
                                        <circle cx="10" cy="10" r="9" fill="#F59E0B" stroke="#D97706" strokeWidth="1.5"/>
                                        <text x="10" y="14" textAnchor="middle" fill="#92400E" fontSize="14" fontWeight="bold" fontFamily="Arial, sans-serif">!</text>
                                      </svg>
                                    ) : hasOverdueActivities(deal.id) ? (
                                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                        <path d="M10 4L6 8L10 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                      </svg>
                                    ) : (
                                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                                    </svg>
                                    )}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}
                {presalesHandoffMirrorDeals.length > 0 && selectedPipeline && (
                  <div
                    className="kanban-column kanban-presales-downstream-column"
                    style={{ borderLeft: '3px solid #fbbf24', background: 'linear-gradient(180deg, #fffbeb 0%, transparent 48px)' }}
                  >
                    <div className="kanban-column-header">
                      <h3 className="kanban-column-title">Downstream (handed off)</h3>
                      <div className="kanban-column-summary">
                        {presalesHandoffMirrorDeals.length}{' '}
                        {presalesHandoffMirrorDeals.length === 1 ? 'deal' : 'deals'}
                      </div>
                    </div>
                    <div className="kanban-column-content kanban-presales-downstream-content">
                      {presalesHandoffMirrorDeals.map((deal) => {
                        const pip = deal.pipelineId ? pipelinesById.get(deal.pipelineId) : undefined;
                        const st = pip?.stages?.find((s) => s.id === deal.stageId);
                        const stageLabel =
                          getDisplayStageName(st?.name, {
                            isTbsPipeline: isTbsPipeline(pip),
                            pipelineId: pip?.id,
                          }) ||
                          `Stage #${deal.stageId ?? '—'}`;
                        const pipelineLabel =
                          pip?.name || (deal.pipelineId != null ? `Pipeline ${deal.pipelineId}` : '—');
                        const hoverTitle = presalesDownstreamDealHover(deal, pipelineLabel, stageLabel);
                        const laneBadge =
                          deal.tbsServiceType === 'PLANNING'
                            ? 'Planning'
                            : deal.tbsServiceType === 'DECOR'
                              ? 'Decor'
                              : deal.tbsServiceType === 'VENUE'
                                ? 'Venue'
                                : deal.parentRmDealId != null
                                  ? 'Service'
                                  : null;
                        const visibleTbsServiceTypes = getVisibleTbsServiceTypesForKanbanCard(pip, deal);
                        const hideTbsServiceBoxForStage = shouldHideTbsServiceBoxOnKanbanStage(st?.name);
                        const isSingleServiceManagerPipeline = Boolean(
                          getServiceManagerServiceTypeForOrganizationId(pip?.organization?.id),
                        );
                        const shouldShowTbsServiceGrid =
                          dealShowsTbsKanbanServiceBreakdown(deal) &&
                          !hideTbsServiceBoxForStage &&
                          (!isSingleServiceManagerPipeline || visibleTbsServiceTypes.length > 1);
                        return (
                          <div
                            key={deal.id}
                            title={hoverTitle}
                            className={`kanban-card kanban-presales-downstream-card ${selectedDeal?.id === deal.id ? 'selected' : ''}`}
                            draggable={false}
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest('.kanban-card-action-btn')) return;
                              navigate(`/deals/${deal.id}`);
                            }}
                          >
                            <div className="kanban-card-header">
                              <div className="kanban-card-content">
                                <div className="kanban-card-name">{deal.name || `Deal #${deal.id}`}</div>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#b45309', marginTop: '4px' }}>
                                  Handed off · current location
                                </div>
                                <div style={{ fontSize: '12px', color: '#374151', marginTop: '2px' }}>
                                  {pipelineLabel} · {stageLabel}
                                </div>
                                {deal.ownerDisplayName && (
                                  <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '4px' }}>
                                    Owner: {deal.ownerDisplayName}
                                  </div>
                                )}
                                {laneBadge && (
                                  <div style={{ marginTop: '6px' }}>
                                    <span
                                      style={{
                                        display: 'inline-block',
                                        padding: '2px 8px',
                                        borderRadius: '999px',
                                        fontSize: '11px',
                                        fontWeight: 600,
                                        background: '#eff6ff',
                                        border: '1px solid #bfdbfe',
                                        color: '#1d4ed8',
                                      }}
                                    >
                                      {laneBadge}
                                    </span>
                                  </div>
                                )}
                                <div style={{ fontSize: '11px', color: '#6b7280', marginTop: '6px' }}>
                                  Status: {deal.status === 'IN_PROGRESS' ? 'Open' : deal.status}
                                </div>
                                {shouldShowTbsServiceGrid && (
                                  renderServiceStatusValueGrid(deal, visibleTbsServiceTypes)
                                )}
                                <div
                                  className={`kanban-card-value${dealShowsTbsKanbanServiceBreakdown(deal) ? ' kanban-card-value--tbs-totals' : ''}`}
                                  style={{ marginTop: '8px' }}
                                >
                                  {dealShowsTbsKanbanServiceBreakdown(deal) ? (
                                    <div className="kanban-card-tbs-totals">
                                      <div className="kanban-card-tbs-total-row">
                                        <span className="kanban-card-tbs-total-label">Budget total</span>
                                        <span className="kanban-card-tbs-total-value kanban-card-tbs-total-value--budget">
                                          {formatCurrency(sumTbsServiceBudgetsOnDeal(deal, visibleTbsServiceTypes))}
                                        </span>
                                      </div>
                                      <div className="kanban-card-tbs-total-row">
                                        <span className="kanban-card-tbs-total-label">Value total</span>
                                        <span className="kanban-card-tbs-total-value kanban-card-tbs-total-value--value">
                                          {formatCurrency(sumTbsServiceValuesOnDeal(deal, visibleTbsServiceTypes))}
                                        </span>
                                      </div>
                                    </div>
                                  ) : (
                                    formatCurrency(getKanbanCardDisplayValue(deal))
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
                  )}
              {/* Loading indicator for infinite scroll (overlay, not a new column) */}
              {loadingMoreDeals && (
                <div className="deals-loading-more-indicator" aria-live="polite" aria-label="Loading more deals">
                  <div className="deals-loading-spinner" />
                  <div>Loading more deals...</div>
                </div>
              )}
            </div>
          </>
        ) : null}

        {viewMode === 'list' && (
          <div className="sheet-view">
            <table className="deals-sheet-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      className="deals-sheet-select-all"
                      checked={allFilteredSelected}
                      onChange={(event) => {
                        if (event.target.checked) {
                          selectAllFiltered();
                        } else {
                          clearSelection();
                        }
                      }}
                      aria-label="Select all deals"
                    />
                  </th>
                  <th>Name</th>
                  <th>Value</th>
                  <th>Status</th>
                  <th>Bride</th>
                  <th>Organization</th>
                  <th>Category</th>
                  <th>Venue</th>
                  <th>Event Date</th>
                  <th>Event Type</th>
                  <th>Phone</th>
                  <th>Created</th>
                  <th>Calendar</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredDeals.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="deals-empty-cell">
                      No deals found
                    </td>
                  </tr>
                ) : (
                  filteredDeals.map((deal) => {
                    const isSelected = selectedDealIds.has(deal.id);
                    const orgName = deal.organizationId
                      ? organizationsById.get(deal.organizationId)?.name ?? `Organization ${deal.organizationId}`
                      : '—';
                    const orgCalendarEmail = deal.organizationId
                      ? organizationsById.get(deal.organizationId)?.googleCalendarId ?? null
                      : null;
                    const isCalendarSynced = Boolean(deal.googleCalendarEventId);
                    // Use personName from deal if available (from API response), otherwise lookup from persons array
                    const personName = deal.personName || (getPersonNameSync(deal.personId) ?? '—');
                    const categoryLabel =
                      deal.categoryId != null
                        ? categoryLabelById.get(String(deal.categoryId)) ??
                          `Category ${deal.categoryId}`
                        : '—';
                    const viewerDealUserId = getViewerUserIdForDeals(storedUser, currentUserProfile);
                    const isPresalesHandoffMirror =
                      selectedPipelineId != null &&
                      viewerDealUserId != null &&
                      isPresalesHandoffMirrorDeal(deal, viewerDealUserId, selectedPipelineId);
                    const handoffPipelineLabel = isPresalesHandoffMirror
                      ? (deal.pipelineId
                          ? pipelinesById.get(deal.pipelineId)?.name ?? `Pipeline ${deal.pipelineId}`
                          : '—')
                      : null;
                    const handoffStageLabelStr = isPresalesHandoffMirror
                      ? (() => {
                          const pip = deal.pipelineId ? pipelinesById.get(deal.pipelineId) : undefined;
                          const st = pip?.stages?.find((s) => s.id === deal.stageId);
                          return (
                            getDisplayStageName(st?.name, {
                              isTbsPipeline: isTbsPipeline(pip),
                              pipelineId: pip?.id,
                            }) ||
                            `Stage #${deal.stageId ?? '—'}`
                          );
                        })()
                      : null;
                    const downstreamHoverTitle =
                      isPresalesHandoffMirror &&
                      handoffPipelineLabel != null &&
                      handoffStageLabelStr != null
                        ? presalesDownstreamDealHover(deal, handoffPipelineLabel, handoffStageLabelStr)
                        : tbsRmServicePipelineHover(deal);
                    return (
                      <tr key={deal.id} title={downstreamHoverTitle}>
                        <td>
                          <input
                            type="checkbox"
                            className="deals-sheet-checkbox"
                            checked={isSelected}
                            onChange={(event) => toggleDealSelection(deal.id, event.target.checked)}
                            aria-label={`Select ${deal.name || `Deal ${deal.id}`}`}
                          />
                        </td>
                        <td>
                          {deal.name || `Deal #${deal.id}`}
                          {isPresalesHandoffMirror && (
                            <div style={{ marginTop: '4px', fontSize: '11px', color: '#b45309' }}>
                              Handed off · {handoffPipelineLabel} · {handoffStageLabelStr}
                            </div>
                          )}
                        </td>
                        <td>{formatCurrency(deal.value)}</td>
                        <td>{deal.status}</td>
                        <td>
                          {deal.personId && personName !== '—' ? (
                            <span
                              style={{
                                cursor: 'pointer',
                                color: '#2563eb',
                                textDecoration: 'underline'
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate(`/persons/${deal.personId}`);
                              }}
                            >
                              {personName}
                            </span>
                          ) : (
                            personName
                          )}
                        </td>
                        <td>{orgName}</td>
                        <td>{categoryLabel}</td>
                        <td>{deal.venue || '—'}</td>
                        <td>{formatDate(deal.eventDate)}</td>
                        <td>{deal.eventType || '—'}</td>
                        <td>{deal.phoneNumber || '—'}</td>
                        <td>{formatDate(deal.createdAt)}</td>
                      <td>
                        {orgCalendarEmail || isCalendarSynced ? (
                          <span className={`calendar-sync-pill ${isCalendarSynced ? 'active' : ''}`}>
                            {isCalendarSynced ? 'Synced' : 'Enabled'}
                          </span>
                        ) : (
                          <span className="calendar-sync-pill muted">Off</span>
                        )}
                      </td>
                        <td>
                          <button
                            className="deals-table-delete"
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleDeleteDeal(deal);
                            }}
                            disabled={deleteLoadingId === deal.id || bulkDeleteLoading}
                          >
                            {deleteLoadingId === deal.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {selectedDeal && viewMode === 'pipeline' && (
          <div className="deal-detail-panel">
            <div className="deal-detail-header">
              <h3 className="deal-detail-title">Deal Details</h3>
              <div className="deal-detail-actions">
                {detailError && <div className="deal-detail-error">{detailError}</div>}
                <button
                  className="deal-detail-delete"
                  onClick={() => {
                    if (selectedDeal) {
                      void handleDeleteDeal(selectedDeal);
                    }
                  }}
                  disabled={deleteLoadingId === selectedDeal.id}
                >
                  {deleteLoadingId === selectedDeal.id ? 'Deleting…' : 'Delete'}
                </button>
                <button
                  className="deal-detail-close"
                  onClick={() => {
                    setSelectedDeal(null);
                    setDetailError(null);
                  }}
                >
                ×
              </button>
              </div>
            </div>

            <div className="deal-detail-content">
              <div className="deal-detail-section">
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Name:</span>
                  <span className="deal-detail-value">{selectedDeal.name || `Deal #${selectedDeal.id}`}</span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Value:</span>
                  <span className="deal-detail-value">{formatCurrency(selectedDeal.value)}</span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Status:</span>
                  <span className={`deal-detail-status-badge status-${selectedDeal.status.toLowerCase()}`}>
                    {selectedDeal.status === 'IN_PROGRESS' ? 'Open deals' : selectedDeal.status}
                  </span>
                </div>
                <div className="deal-detail-status-actions">
                  {selectedDeal.status === 'IN_PROGRESS' && (
                    <>
                      <button
                        className="deal-detail-status-btn deal-detail-status-btn-won"
                        onClick={() => handleStatusUpdate(selectedDeal.id, 'WON')}
                        disabled={
                          isLoadingAction(selectedDeal.id, 'status') || selectedDealIsPresalesHandoffMirror
                        }
                      >
                        Mark as WON
                      </button>
                      <button
                        className="deal-detail-status-btn deal-detail-status-btn-lost"
                        onClick={() => handleStatusUpdate(selectedDeal.id, 'LOST')}
                        disabled={
                          isLoadingAction(selectedDeal.id, 'status') || selectedDealIsPresalesHandoffMirror
                        }
                      >
                        Mark as LOST
                      </button>
                    </>
                  )}
                  {(isAdmin && (selectedDeal.status === 'WON' || selectedDeal.status === 'LOST')) && (
                    <button
                      className="deal-detail-status-btn deal-detail-status-btn-reopen"
                      onClick={() => handleStatusUpdate(selectedDeal.id, 'IN_PROGRESS')}
                      disabled={isLoadingAction(selectedDeal.id, 'status')}
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>

              <div className="deal-detail-section">
                <h4 className="deal-detail-section-title">Associations</h4>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Client:</span>
                  <span className="deal-detail-value">
                    {getPersonNameSync(selectedDeal.personId) ?? '—'}
                  </span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Organization:</span>
                  <span className="deal-detail-value">
                    {selectedDeal.organizationId
                      ? organizationsById.get(selectedDeal.organizationId)?.name ??
                        `Organization ${selectedDeal.organizationId}`
                      : '—'}
                  </span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Pipeline:</span>
                  <span className="deal-detail-value">
                    {selectedDealPipeline ? selectedDealPipeline.name : '—'}
                  </span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Stage:</span>
                  {selectedDealPipeline ? (
                    <select
                      className="deal-detail-select"
                      value={selectedDeal.stageId ?? ''}
                      onChange={(event) =>
                        handleStageUpdate(selectedDeal.id, Number(event.target.value))
                      }
                      disabled={
                        isLoadingAction(selectedDeal.id, 'stage') || selectedDealIsPresalesHandoffMirror
                      }
                    >
                      <option value="" disabled>
                        Select stage
                      </option>
                      {selectedDealStages.map((stage) => (
                        <option key={stage.id} value={stage.id}>
                          {getDisplayStageName(stage.name, {
                            isTbsPipeline: isTbsPipeline(selectedDealPipeline),
                            pipelineId: selectedDealPipeline?.id,
                          })}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="deal-detail-value">—</span>
                  )}
                </div>
              </div>

              {(selectedDealIsPresalesHandoffMirror ||
                selectedDeal.relationshipManagerDeals?.length ||
                selectedDeal.serviceAssignments?.length ||
                selectedDeal.serviceDeals?.length ||
                selectedDeal.parentRmDealId != null) && (
                <div className="deal-detail-section">
                  <h4 className="deal-detail-section-title">Downstream Status</h4>
                  {selectedDealIsPresalesHandoffMirror && (
                    <div className="deal-detail-row">
                      <span className="deal-detail-label">Visibility:</span>
                      <span className="deal-detail-value">Handed off from your presales pipeline</span>
                    </div>
                  )}
                  {(selectedDeal.ownerDisplayName || selectedDeal.ownerName) && (
                    <div className="deal-detail-row">
                      <span className="deal-detail-label">Current owner:</span>
                      <span className="deal-detail-value">
                        {selectedDeal.ownerDisplayName || selectedDeal.ownerName}
                      </span>
                    </div>
                  )}
                  {selectedDeal.relationshipManagerDeals && selectedDeal.relationshipManagerDeals.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#4b5563', marginBottom: 6 }}>
                        RM Status
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {selectedDeal.relationshipManagerDeals.map((rmDeal) => (
                          <button
                            key={rmDeal.dealId}
                            type="button"
                            onClick={() => navigate(`/deals/${rmDeal.dealId}`)}
                            style={{
                              textAlign: 'left',
                              border: '1px solid #fde68a',
                              borderRadius: 8,
                              padding: '8px 10px',
                              background: '#fffbeb',
                              cursor: 'pointer',
                              fontSize: 12,
                            }}
                          >
                            <div style={{ fontWeight: 700, color: '#92400e' }}>
                              {rmDeal.ownerDisplayName || 'Relationship Manager'}
                            </div>
                            <div style={{ color: '#374151', marginTop: 2 }}>
                              {rmDeal.pipelineName || `Pipeline ${rmDeal.pipelineId ?? '—'}`}
                            </div>
                            <div style={{ color: '#4b5563', marginTop: 2 }}>
                              {rmDeal.stageName || `Stage ${rmDeal.stageId ?? '—'}`}
                              {' · '}
                              {rmDeal.status || '—'}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {selectedDeal.parentRmDealId != null && (
                    <div className="deal-detail-row">
                      <span className="deal-detail-label">Parent RM deal:</span>
                      <span className="deal-detail-value">
                        <button
                          type="button"
                          onClick={() => navigate(`/deals/${selectedDeal.parentRmDealId}`)}
                          style={{
                            border: 0,
                            padding: 0,
                            background: 'transparent',
                            color: '#2563eb',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Open #{selectedDeal.parentRmDealId}
                        </button>
                      </span>
                    </div>
                  )}
                  {selectedDeal.tbsServiceType && (
                    <div className="deal-detail-row">
                      <span className="deal-detail-label">Service lane:</span>
                      <span className="deal-detail-value">
                        {formatTbsServiceType(selectedDeal.tbsServiceType)}
                      </span>
                    </div>
                  )}
                  {selectedDeal.serviceAssignments && selectedDeal.serviceAssignments.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#4b5563', marginBottom: 6 }}>
                        Soft Assignments
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {selectedDeal.serviceAssignments.map((assignment) => (
                          <div
                            key={assignment.assignmentId || `${assignment.serviceType}-${assignment.serviceManagerId}`}
                            style={{
                              border: '1px solid #e5e7eb',
                              borderRadius: 8,
                              padding: '8px 10px',
                              background: '#fafafa',
                              fontSize: 12,
                            }}
                          >
                            <div style={{ fontWeight: 700, color: '#1f2937' }}>
                              {formatTbsServiceType(assignment.serviceType)}
                            </div>
                            <div style={{ color: '#4b5563', marginTop: 2 }}>
                              {assignment.serviceManagerName || `User id ${assignment.serviceManagerId}`}
                              {' · '}
                              {assignment.serviceManagerPipelineName ||
                                (assignment.serviceManagerPipelineId != null
                                  ? `Pipeline ${assignment.serviceManagerPipelineId}`
                                  : 'Pipeline —')}
                            </div>
                            <div style={{ color: '#6b7280', marginTop: 2 }}>
                              {getCommercialServiceOutcome(assignment)}
                              {(assignment.commercialWonAt || assignment.commercialLostAt)
                                ? ` · ${assignment.commercialWon ? assignment.commercialWonAt : assignment.commercialLostAt}`
                                : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {selectedDeal.serviceDeals && selectedDeal.serviceDeals.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#4b5563', marginBottom: 6 }}>
                        Service Status
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {selectedDeal.serviceDeals.map((serviceDeal) => (
                          <button
                            key={serviceDeal.dealId}
                            type="button"
                            onClick={() => navigate(`/deals/${serviceDeal.dealId}`)}
                            style={{
                              textAlign: 'left',
                              border: '1px solid #dbeafe',
                              borderRadius: 8,
                              padding: '8px 10px',
                              background: '#eff6ff',
                              cursor: 'pointer',
                              fontSize: 12,
                            }}
                          >
                            <div style={{ fontWeight: 700, color: '#1d4ed8' }}>
                              {formatTbsServiceType(serviceDeal.serviceType)}
                            </div>
                            <div style={{ color: '#374151', marginTop: 2 }}>
                              {serviceDeal.serviceManagerName || 'Service Manager'}
                              {' · '}
                              {serviceDeal.pipelineName || `Pipeline ${serviceDeal.pipelineId ?? '—'}`}
                            </div>
                            <div style={{ color: '#4b5563', marginTop: 2 }}>
                              {serviceDeal.stageName || `Stage ${serviceDeal.stageId ?? '—'}`}
                              {' · '}
                              {serviceDeal.status || '—'}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="deal-detail-section">
                <h4 className="deal-detail-section-title">Event Information</h4>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Venue:</span>
                  <span className="deal-detail-value">{selectedDeal.venue || '—'}</span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Event Date:</span>
                  <span className="deal-detail-value">{formatDate(selectedDeal.eventDate)}</span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Event Type:</span>
                  <span className="deal-detail-value">{selectedDeal.eventType || '—'}</span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Calendar:</span>
                  <span className="deal-detail-value">
                    {selectedDeal.googleCalendarEventId ? (
                      <>
                        Synced{' '}
                        <span className="calendar-sync-meta">
                          {selectedDeal.googleCalendarEventId}
                        </span>
                      </>
                    ) : selectedDealCalendarEmail ? (
                      `Enabled via ${selectedDealCalendarEmail}`
                    ) : (
                      'Off'
                    )}
                  </span>
                </div>
              </div>

              <div className="deal-detail-section">
                <h4 className="deal-detail-section-title">Additional Information</h4>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Phone:</span>
                  <span className="deal-detail-value">{selectedDeal.phoneNumber || '—'}</span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Commission:</span>
                  <span className="deal-detail-value">
                    {selectedDeal.commissionAmount != null
                      ? formatCurrency(selectedDeal.commissionAmount)
                      : '—'}
                  </span>
                </div>
                <div className="deal-detail-row">
                  <span className="deal-detail-label">Created:</span>
                  <span className="deal-detail-value">{formatDate(selectedDeal.createdAt)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {isModalOpen && (
        <div className="modal-overlay" onClick={handleCloseModal}>
          <div className="modal-content" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <h3 className="modal-title">Create New Deal</h3>
              <button className="modal-close" onClick={handleCloseModal} disabled={isSubmitting}>
                ×
              </button>
            </div>
            <form className="modal-form" onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">Contact Person <span style={{ color: '#ef4444' }}>*</span></label>
                <div style={{ position: 'relative' }}>
                  <input
                    ref={personInputRef}
                    type="text"
                    name="personName"
                    className="form-input"
                    value={formData.personName}
                    onChange={handleInputChange}
                    required
                    disabled={isSubmitting}
                    placeholder="Enter contact person name"
                  />
                  <div className="form-person-contacts">
                    <input
                      type="text"
                      name="personPhone"
                      className="form-input"
                      value={formData.personPhone}
                      onChange={handleInputChange}
                      onFocus={() => {
                        const hasAnyPersonQuery =
                          (formData.personName && formData.personName.trim().length > 0) ||
                          (formData.personPhone && formData.personPhone.trim().length > 0) ||
                          (formData.personInstagramId && formData.personInstagramId.trim().length > 0);
                        if (hasAnyPersonQuery) {
                          setShowPersonSuggestions(true);
                        }
                      }}
                      disabled={isSubmitting}
                      placeholder="Phone (optional)"
                    />
                    <input
                      type="text"
                      name="personInstagramId"
                      className="form-input"
                      value={formData.personInstagramId}
                      onChange={handleInputChange}
                      onFocus={() => {
                        const hasAnyPersonQuery =
                          (formData.personName && formData.personName.trim().length > 0) ||
                          (formData.personPhone && formData.personPhone.trim().length > 0) ||
                          (formData.personInstagramId && formData.personInstagramId.trim().length > 0);
                        if (hasAnyPersonQuery) {
                          setShowPersonSuggestions(true);
                        }
                      }}
                      disabled={isSubmitting}
                      placeholder="Instagram ID (optional)"
                    />
                  </div>
                  {showPersonSuggestions && (
                    <div
                      ref={personSuggestionsRef}
                      className="form-person-suggestions"
                    >
                      {isSearchingPersons && (
                        <div style={{ padding: '12px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                          Searching...
                        </div>
                      )}
                      {!isSearchingPersons && filteredPersons.length === 0 && (
                        <div style={{ padding: '12px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                          No persons found
                        </div>
                      )}
                      {!isSearchingPersons && filteredPersons.length > 0 && (
                        <>
                      {filteredPersons.slice(0, personSuggestionsLimit).map((person) => (
                        <div
                          key={person.id}
                          className="form-person-suggestion-item"
                          onClick={() => {
                                setFormData(prev => {
                                  // Auto-fill organization, pipeline, and category from person
                                  let organizationId = prev.organizationId;
                                  let pipelineId = prev.pipelineId;
                                  let categoryId = prev.categoryId;
                                  let stageId = prev.stageId;
                                  let matchingPipeline: Pipeline | undefined = undefined;
                                  
                                  // Set organization from person
                                  if (person.organizationId) {
                                    organizationId = String(person.organizationId);
                                    
                                    // Prefer first ordered pipeline for person's organization (same as org dropdown)
                                    const orgPipelineMatches = allPipelines.filter(
                                      (p) =>
                                        p.organization?.id === person.organizationId && !p.isDeleted,
                                    );
                                    matchingPipeline = getOrderedPipelines(orgPipelineMatches)[0];
                                    if (matchingPipeline) {
                                      pipelineId = String(matchingPipeline.id);
                                      
                                      // Auto-select the first stage of the pipeline
                                      if (matchingPipeline.stages && matchingPipeline.stages.length > 0) {
                                        const firstStage = matchingPipeline.stages.sort((a, b) => a.order - b.order)[0];
                                        stageId = String(firstStage.id);
                                      }
                                    }
                                  }
                                  
                                  // Set category from person or pipeline
                                  // First try to get category from matched pipeline
                                  if (matchingPipeline && matchingPipeline.category && categoryOptions.length > 0) {
                                    // Find matching category by comparing pipeline category with category label or id
                                    const matchingCategory = categoryOptions.find(cat => 
                                      cat.label === matchingPipeline!.category || cat.id === matchingPipeline!.category
                                    );
                                    if (matchingCategory) {
                                      categoryId = matchingCategory.id;
                                    }
                                  } else if (person.categoryName && categoryOptions.length > 0) {
                                    // Try matching by person's category name
                                    const matchingCategory = categoryOptions.find(cat => 
                                      cat.label.toLowerCase() === person.categoryName?.toLowerCase()
                                    );
                                    if (matchingCategory) {
                                      categoryId = matchingCategory.id;
                                    }
                                  }
                                  
                                  return {
                                  ...prev,
                                  personName: person.name,
                                  personId: String(person.id),
                                  personPhone: person.phone || '',
                                  personInstagramId: person.instagramId || '',
                                  venue: person.venue || prev.venue || '',
                                  city: person.city || prev.city || '',
                                  eventDate: person.eventDate || prev.eventDate || '',
                                  // If person has eventDate and eventDates is empty, add it to the array
                                  eventDates: (prev.eventDates && prev.eventDates.length > 0) 
                                    ? prev.eventDates 
                                      : (person.eventDate ? [person.eventDate] : prev.eventDates || []),
                                    // Auto-fill organization, pipeline, and category
                                    organizationId: organizationId,
                                    pipelineId: pipelineId,
                                    categoryId: categoryId,
                                    stageId: stageId
                                  };
                                });
                            setShowPersonSuggestions(false);
                          }}
                        >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <span style={{ fontWeight: 500 }}>{person.name}</span>
                                {(person.phone || person.instagramId || person.email) && (
                                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                                    {[person.phone, person.instagramId, person.email].filter(Boolean).join(' • ')}
                                  </span>
                                )}
                              </div>
                        </div>
                      ))}
                      {filteredPersons.length > personSuggestionsLimit && (
                        <div 
                          className="form-person-suggestion-item" 
                          style={{ color: '#2563eb', fontStyle: 'italic', cursor: 'pointer', fontWeight: 500 }}
                          onClick={() => {
                            // Expand to show all filtered persons
                            setPersonSuggestionsLimit(filteredPersons.length);
                          }}
                        >
                          +{filteredPersons.length - personSuggestionsLimit} more...
                        </div>
                      )}
                        </>
                      )}
                      {/* Show "Create new person" option if the entered person details don't exactly match an existing person */}
                      {(() => {
                        const enteredName = formData.personName.trim();
                        const enteredPhone = formData.personPhone.trim();
                        const enteredInstagram = formData.personInstagramId.trim();

                        const hasAnyEntered =
                          enteredName.length > 0 ||
                          enteredPhone.length > 0 ||
                          enteredInstagram.length > 0;

                        // Consider we have an "exact" person if all non-empty fields match
                        // Check both filteredPersons (from API search) and local persons array
                        const hasExactMatch = filteredPersons.some((p) => {
                          if (enteredName && p.name.trim().toLowerCase() !== enteredName.toLowerCase()) return false;
                          if (enteredPhone && (p.phone || '').trim() !== enteredPhone) return false;
                          if (enteredInstagram && (p.instagramId || '').trim().toLowerCase() !== enteredInstagram.toLowerCase()) return false;
                          return hasAnyEntered;
                        }) || persons.some((p) => {
                          if (enteredName && p.name.trim().toLowerCase() !== enteredName.toLowerCase()) return false;
                          if (enteredPhone && (p.phone || '').trim() !== enteredPhone) return false;
                          if (enteredInstagram && (p.instagramId || '').trim().toLowerCase() !== enteredInstagram.toLowerCase()) return false;
                          return hasAnyEntered;
                        });

                        // Show "Create new person" if something is entered, search is complete, and there's no exact match
                        if (hasAnyEntered && !isSearchingPersons && !hasExactMatch) {
                          const displayLabel = enteredName || enteredPhone || enteredInstagram;
                          return (
                            <div
                              className="form-person-suggestion-item"
                              style={{
                                borderTop: filteredPersons.length > 0 ? '1px solid #e5e7eb' : 'none',
                                paddingTop: filteredPersons.length > 0 ? '8px' : '0',
                                marginTop: filteredPersons.length > 0 ? '4px' : '0',
                                color: '#2563eb',
                                fontWeight: 500,
                                cursor: 'pointer'
                              }}
                              onClick={() => {
                                // Pre-fill only the name field; phone / insta can be entered in the add person modal
                                setNewPersonName(enteredName);
                                setIsAddPersonModalOpen(true);
                                setShowPersonSuggestions(false);
                              }}
                            >
                              {displayLabel
                                ? `+ Create new person: "${displayLabel}"`
                                : '+ Create new person'}
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </div>
                  )}
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Deal Name *</label>
                  <input
                    type="text"
                    name="name"
                    className="form-input"
                    value={formData.name}
                    onChange={handleInputChange}
                    required
                    disabled={isSubmitting}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Deal Value</label>
                  <input
                    type="number"
                    name="value"
                    className="form-input"
                    value={formData.value}
                    onChange={handleInputChange}
                    min="0"
                    step="0.01"
                    disabled={isSubmitting}
                  />
                </div>
              </div>

              {shouldShowSpecialDealFields && (
                <>
                  {formData.includePlanning && (
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">Planning Budget</label>
                        <input
                          type="number"
                          name="planningBudget"
                          className="form-input"
                          value={formData.planningBudget}
                          onChange={handleInputChange}
                          onWheel={preventNumberInputScroll}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Planning Value</label>
                        <input
                          type="number"
                          name="planningValue"
                          className="form-input"
                          value={formData.planningValue}
                          onChange={handleInputChange}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  )}

                  {formData.includeDecor && (
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">Decor Budget</label>
                        <input
                          type="number"
                          name="decorBudget"
                          className="form-input"
                          value={formData.decorBudget}
                          onChange={handleInputChange}
                          onWheel={preventNumberInputScroll}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Decor Value</label>
                        <input
                          type="number"
                          name="decorValue"
                          className="form-input"
                          value={formData.decorValue}
                          onChange={handleInputChange}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  )}

                  {formData.includeVenue && (
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">Venue Budget</label>
                        <input
                          type="number"
                          name="venueBudget"
                          className="form-input"
                          value={formData.venueBudget}
                          onChange={handleInputChange}
                          onWheel={preventNumberInputScroll}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Venue Value</label>
                        <input
                          type="number"
                          name="venueValue"
                          className="form-input"
                          value={formData.venueValue}
                          onChange={handleInputChange}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  )}

                  {formData.includeTotal && (
                    <div className="form-row">
                      <div className="form-group">
                        <label className="form-label">Total Budget</label>
                        <input
                          type="number"
                          name="totalBudget"
                          className="form-input"
                          value={formData.totalBudget}
                          onChange={handleInputChange}
                          onWheel={preventNumberInputScroll}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Total Value</label>
                        <input
                          type="number"
                          name="totalValue"
                          className="form-input"
                          value={formData.totalValue}
                          onChange={handleInputChange}
                          min="0"
                          step="0.01"
                          disabled={isSubmitting}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}

                <div className="form-group">
                  <label className="form-label">Organization</label>
                  <select
                    name="organizationId"
                    className="form-input"
                    value={formData.organizationId}
                    onChange={handleInputChange}
                    disabled={isSubmitting}
                  >
                    <option value="">Select Organization</option>
                    {allOrganizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                        {org.googleCalendarId ? ' • Calendar' : ''}
                      </option>
                    ))}
                  </select>
                  <div className={`calendar-sync-hint ${hasCalendarSyncForForm ? 'active' : ''}`}>
                    {selectedOrganizationForForm ? (
                      hasCalendarSyncForForm ? (
                        <>
                          Calendar sync on — events will post to{' '}
                          <strong>{selectedOrgCalendarEmail}</strong>.
                        </>
                      ) : (
                        'This organization lacks a calendar email, so events stay inside the CRM.'
                      )
                    ) : (
                      'Select an organization to see whether calendar sync is enabled.'
                    )}
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Pipeline</label>
                  <select
                    name="pipelineId"
                    className="form-input"
                    value={formData.pipelineId}
                    onChange={handleInputChange}
                    disabled={isSubmitting || loadingAvailablePipelines}
                  >
                    {loadingAvailablePipelines ? (
                      <option value="" disabled>
                        Loading pipelines...
                      </option>
                    ) : pipelineOptionsForDealForm.length === 0 && formData.label === 'DIVERT' && formData.referencedDealId ? (
                      <option value="" disabled>
                        No available pipelines (deal already diverted to all pipelines)
                      </option>
                    ) : pipelineOptionsForDealForm.length === 0 && !!formData.organizationId ? (
                      <option value="" disabled>
                        No pipelines for this organization
                      </option>
                    ) : (
                      <>
                        <option value="">Select Pipeline</option>
                        {pipelineOptionsForDealForm.map((pipeline) => (
                        <option key={pipeline.id} value={pipeline.id}>
                          {pipeline.name}
                        </option>
                        ))}
                      </>
                    )}
                  </select>
                  {!!formData.organizationId && pipelineOptionsForDealForm.length > 1 && (
                    <div className="form-hint" style={{ marginTop: '6px', fontSize: '12px', color: '#64748b' }}>
                      Multiple pipelines exist for this organization — choose one.
                    </div>
                  )}
                </div>

              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Category</label>
                  <select
                    name="categoryId"
                    className="form-input"
                    value={formData.categoryId}
                    onChange={handleInputChange}
                  disabled={isSubmitting || categoryLoading}
                  onFocus={() => {
                    if (!selectedOrganizationForForm?.category) {
                      void fetchCategories();
                    }
                  }}
                  >
                    <option value="">Select Category</option>
                    {categoryLoading ? (
                      <option value="" disabled>
                        Loading categories...
                      </option>
                  ) : categoryOptionsForDealForm.length === 0 ? (
                      <option value="" disabled>
                        No categories available
                      </option>
                    ) : (
                    categoryOptionsForDealForm.map((cat) => (
                        <option key={cat.id} value={String(cat.id)}>
                          {cat.label}
                        </option>
                      ))
                    )}
                  </select>
                  {categoryError && <span className="form-hint error">{categoryError}</span>}
                </div>

                <div className="form-group">
                  <label className="form-label">Labels</label>
                  <div style={{ position: 'relative' }}>
                    {/* Display selected labels */}
                    {selectedLabelIds.length > 0 && (
                      <div style={{ marginBottom: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {selectedLabelIds.map((labelId) => {
                          const label = labels.find(l => l.id === labelId);
                          if (!label) return null;
                          return (
                            <span
                              key={labelId}
                              style={{
                                backgroundColor: (label.color || '#1976d2') + '20',
                                color: label.color || '#1976d2',
                                padding: '2px 8px',
                                borderRadius: '12px',
                                fontSize: '12px',
                                fontWeight: 500,
                                border: `1px solid ${label.color || '#1976d2'}`,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              {label.name}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedLabelIds(prev => prev.filter(id => id !== labelId));
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  padding: '0 2px',
                                  fontSize: '14px',
                                  color: label.color || '#1976d2',
                                  lineHeight: 1,
                                }}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setLabelsDropdownOpen(!labelsDropdownOpen)}
                      disabled={isSubmitting}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        border: '1px solid #d1d5db',
                        borderRadius: '6px',
                        background: '#fff',
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontSize: '14px',
                        color: '#374151',
                      }}
                    >
                      {selectedLabelIds.length > 0 
                        ? `${selectedLabelIds.length} label${selectedLabelIds.length > 1 ? 's' : ''} selected` 
                        : 'Select labels…'}
                    </button>
                    {labelsDropdownOpen && (
                      <>
                        <div 
                          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999 }}
                          onClick={() => setLabelsDropdownOpen(false)}
                        />
                        <div style={{
                          position: 'absolute',
                          top: '100%',
                          left: 0,
                          right: 0,
                          background: '#fff',
                          border: '1px solid #d1d5db',
                          borderRadius: '6px',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                          zIndex: 1000,
                          maxHeight: '300px',
                          display: 'flex',
                          flexDirection: 'column',
                          marginTop: '4px',
                        }}>
                          {/* Search bar */}
                          <div style={{
                            padding: '8px',
                            borderBottom: '1px solid #e5e7eb',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                          }}>
                            <span style={{ fontSize: '14px' }}>🔍</span>
                            <input
                              type="text"
                              placeholder="Search for labels"
                              value={labelSearchQuery}
                              onChange={(e) => setLabelSearchQuery(e.target.value)}
                              style={{
                                flex: 1,
                                border: 'none',
                                outline: 'none',
                                fontSize: '14px',
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          {/* Labels list */}
                          <div style={{
                            maxHeight: '200px',
                            overflowY: 'auto',
                          }}>
                            {labels
                              .filter(label => label.name.toLowerCase().includes(labelSearchQuery.toLowerCase()))
                              .map((label) => {
                                const isSelected = selectedLabelIds.includes(label.id);
                                return (
                                  <div
                                    key={label.id}
                                    onClick={() => {
                                      if (isSelected) {
                                        setSelectedLabelIds(prev => prev.filter(id => id !== label.id));
                                      } else {
                                        setSelectedLabelIds(prev => [...prev, label.id]);
                                      }
                                      // Don't close dropdown to allow multiple selections
                                    }}
                                    style={{
                                      padding: '10px 14px',
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '10px',
                                      background: isSelected ? '#f3f4f6' : '#fff',
                                      borderBottom: '1px solid #f3f4f6',
                                    }}
                                  >
                                    <span style={{
                                      width: '18px',
                                      height: '18px',
                                      borderRadius: '4px',
                                      backgroundColor: label.color || '#1976d2',
                                      flexShrink: 0,
                                    }} />
                                    <span style={{ flex: 1 }}>{label.name}</span>
                                    {isSelected && <span style={{ color: '#ec4899' }}>✓</span>}
                                  </div>
                                );
                              })}
                            {labels.filter(label => label.name.toLowerCase().includes(labelSearchQuery.toLowerCase())).length === 0 && (
                              <div style={{ padding: '12px', color: '#6b7280', textAlign: 'center' }}>
                                No labels found
                              </div>
                            )}
                          </div>
                          {/* Add label button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLabelsDropdownOpen(false);
                              setNewLabelModalOpen(true);
                            }}
                            style={{
                              padding: '10px 14px',
                              border: 'none',
                              borderTop: '1px solid #e5e7eb',
                              background: '#fff',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              fontSize: '14px',
                              color: '#2563eb',
                              fontWeight: 500,
                              flexShrink: 0,
                            }}
                          >
                            <span style={{ fontSize: '16px' }}>+</span>
                            <span>Add label</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {formData.label === 'DIVERT' && (
                <div className="form-row">
                  <div className="form-group">
                    <label className="form-label">Referenced Deal ID *</label>
                    <input
                      type="number"
                      name="referencedDealId"
                      className="form-input"
                      value={formData.referencedDealId}
                      onChange={handleInputChange}
                      disabled={isSubmitting}
                      placeholder="Enter the original deal ID"
                    />
                    <div style={{ 
                      fontSize: '12px', 
                      color: '#64748b', 
                      marginTop: '4px',
                      fontStyle: 'italic'
                    }}>
                      Required when creating a diverted deal
                    </div>
                  </div>
                </div>
              )}

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Deal Source <span style={{ color: '#ef4444' }}>*</span></label>
                  <select
                    name="source"
                    className="form-input"
                    value={formData.source}
                    onChange={handleInputChange}
                    required
                    disabled={isSubmitting}
                  >
                    <option value="">Select Source</option>
                    {DEAL_SOURCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                {formData.source === 'Direct' && (
                  <div className="form-group">
                    <label className="form-label">Sub-Source <span style={{ color: '#ef4444' }}>*</span></label>
                    <select
                      name="subSource"
                      className="form-input"
                      value={formData.subSource}
                      onChange={handleInputChange}
                      required={formData.source === 'Direct'}
                      disabled={isSubmitting}
                    >
                      <option value="">Select Sub-Source</option>
                      {DEAL_SUB_SOURCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">Venue</label>
                <div style={{ position: 'relative' }}>
                  <input
                    ref={venueInputRef}
                    type="text"
                    name="venue"
                    className="form-input"
                    value={formData.venue}
                    onChange={handleVenueInputChange}
                    onFocus={() => {
                      if (formData.venue && venueSuggestions.length > 0) {
                        setShowVenueSuggestions(true);
                      }
                    }}
                    disabled={isSubmitting}
                    placeholder="Search for a venue..."
                    autoComplete="off"
                    id="venue-autocomplete-input"
                  />
                  {showVenueSuggestions && venueSuggestions.length > 0 && (
                    <div
                      ref={venueSuggestionsRef}
                      className="form-venue-suggestions"
                    >
                      {venueSuggestions.map((suggestion, index) => (
                        <div
                          key={suggestion.placeId || index}
                          className="form-venue-suggestion-item"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              venue: suggestion.description,
                            }));
                            setShowVenueSuggestions(false);
                          }}
                        >
                          <div className="suggestion-main">{suggestion.mainText}</div>
                          {suggestion.secondaryText && (
                            <div className="suggestion-secondary">{suggestion.secondaryText}</div>
                          )}
                          {suggestion.distanceMeters && (
                            <div className="suggestion-distance">
                              {(suggestion.distanceMeters / 1000).toFixed(1)} km away
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">City</label>
                <CityAutocomplete
                  value={formData.city || ''}
                  onChange={(value) => {
                    setFormData((prev) => ({
                      ...prev,
                      city: value,
                    }));
                  }}
                  onSelect={(city) => {
                    setFormData((prev) => ({
                      ...prev,
                      city: city,
                    }));
                  }}
                  placeholder="Select a city"
                  showAllOnFocus
                  usePortal={false}
                  disabled={isSubmitting}
                  className="form-input"
                />
              </div>

              <div className="form-row">
                <div className="form-group" style={{ width: '100%' }}>
                  <label className="form-label">Event Dates</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {((formData.eventDates && formData.eventDates.length > 0) ? formData.eventDates : ['']).map((date, index) => (
                      <div key={index} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <input
                          type="date"
                          className="form-input"
                          value={date || ''}
                          onChange={(e) => {
                            const newDates = [...(formData.eventDates || [])];
                            newDates[index] = e.target.value;
                            // Ensure eventDateTypes has at least the same length
                            const newTypes = [...(formData.eventDateTypes || [])];
                            if (!newTypes[index]) {
                              newTypes[index] = formData.eventType || '';
                            }
                            setFormData((prev) => ({ ...prev, eventDates: newDates, eventDateTypes: newTypes }));
                          }}
                          disabled={isSubmitting}
                          style={{ cursor: 'pointer', flex: 1 }}
                          onClick={(e) => {
                            if (!isSubmitting) {
                              (e.target as HTMLInputElement).showPicker?.();
                            }
                          }}
                        />
                        <input
                          type="text"
                          className="form-input"
                          style={{ flex: 1, minWidth: '180px' }}
                          placeholder="Event Type (e.g. Wedding, Reception)"
                          value={(formData.eventDateTypes && formData.eventDateTypes[index]) || ''}
                          onChange={(e) => {
                            const newTypes = [...(formData.eventDateTypes || [])];
                            newTypes[index] = e.target.value;
                            setFormData((prev) => ({ ...prev, eventDateTypes: newTypes }));
                          }}
                          disabled={isSubmitting}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const newDates = [...(formData.eventDates || [])];
                            newDates.splice(index, 1);
                            const newTypes = [...(formData.eventDateTypes || [])];
                            newTypes.splice(index, 1);
                            setFormData((prev) => ({ ...prev, eventDates: newDates, eventDateTypes: newTypes }));
                          }}
                          disabled={isSubmitting}
                          style={{
                            padding: '6px 12px',
                            backgroundColor: '#ef4444',
                            color: 'white',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: isSubmitting ? 'not-allowed' : 'pointer',
                            fontSize: '12px',
                            opacity: isSubmitting ? 0.5 : 1
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const newDates = [...(formData.eventDates || []), ''];
                        const newTypes = [...(formData.eventDateTypes || []), formData.eventType || ''];
                        setFormData((prev) => ({ ...prev, eventDates: newDates, eventDateTypes: newTypes }));
                      }}
                      disabled={isSubmitting}
                      style={{
                        padding: '6px 12px',
                        backgroundColor: '#ec4899',
                        color: 'white',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: isSubmitting ? 'not-allowed' : 'pointer',
                        fontSize: '12px',
                        alignSelf: 'flex-start',
                        opacity: isSubmitting ? 0.5 : 1
                      }}
                    >
                      + Add Date
                    </button>
                  </div>
                  <span className="calendar-sync-hint subtle">
                    Use YYYY-MM-DD format. Google Calendar will create separate events for each date. You can set a specific event type for each date.
                  </span>
                </div>
              </div>


              {modalError && <div className="modal-error">{modalError}</div>}

              <div className="modal-actions">
                <button type="button" className="modal-btn-cancel" onClick={handleCloseModal} disabled={isSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="modal-btn-submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Creating…' : 'Create Deal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Organization/Person + other pipeline names Tooltip Portal */}
      {tooltipPosition && (tooltipPosition.organizationName || (tooltipPosition.pipelineNames && tooltipPosition.pipelineNames.length > 0)) && createPortal(
        <div
          className="kanban-card-rsp-tooltip"
          style={{
            position: 'fixed',
            top: `${tooltipPosition.top}px`,
            left: `${tooltipPosition.left}px`,
            transform: 'translate(-50%, -100%)',
            pointerEvents: 'none',
            zIndex: 10001,
            marginTop: '-8px',
          }}
        >
          {tooltipPosition.organizationName && (
            <div className="kanban-card-rsp-tooltip-item">
              <span>{tooltipPosition.organizationName}</span>
            </div>
          )}
          {tooltipPosition.pipelineNames && tooltipPosition.pipelineNames.length > 0 && (
            <div className="kanban-card-rsp-tooltip-item kanban-card-rsp-tooltip-item-pipelines">
              <span>{tooltipPosition.pipelineNames.join(', ')}</span>
            </div>
          )}
        </div>,
        document.body
      )}

      {/* Button Tooltip Portal */}
      {hoveredButtonDealId !== null && buttonTooltipPosition && (shouldShowWarningIcon(hoveredButtonDealId) || hasOverdueActivities(hoveredButtonDealId) || hasTodayActivities(hoveredButtonDealId) || hasFutureActivities(hoveredButtonDealId)) && createPortal(
        <div
          className="kanban-card-button-tooltip"
          style={{
            position: 'fixed',
            top: `${buttonTooltipPosition.top}px`,
            left: `${buttonTooltipPosition.left}px`,
            transform: 'translateX(-50%)',
            pointerEvents: 'none',
            zIndex: 10001,
          }}
        >
          {shouldShowWarningIcon(hoveredButtonDealId) ? 'no activity is scheduled for this deal' : hasOverdueActivities(hoveredButtonDealId) ? 'View Overdue activity' : hasTodayActivities(hoveredButtonDealId) ? 'View activities scheduled for today' : 'View upcoming activity'}
        </div>,
        document.body
      )}

      {/* Dropdown Portal */}
      {openDropdownDealId !== null && dropdownPosition && createPortal(
        <>
          <div
            className="kanban-dropdown-overlay"
            onClick={() => {
              setOpenDropdownDealId(null);
              setDropdownPosition(null);
            }}
          />
          <div
            ref={dropdownRef}
            className="kanban-card-dropdown"
            style={{
              position: 'fixed',
              top: `${dropdownPosition.top}px`,
              left: `${dropdownPosition.left}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {openDropdownDealId !== null && (() => {
              const topActivity = getTopScheduledActivity(openDropdownDealId);
              const showWarning = shouldShowWarningIcon(openDropdownDealId);
              
              return (
                <>
                  {showWarning && (
                    <>
                      <div className="kanban-card-dropdown-message">
                        <div className="kanban-card-dropdown-message-text">
                          You have no activities scheduled for this deal
                        </div>
                      </div>
                      <div className="kanban-card-dropdown-divider"></div>
                    </>
                  )}
                  {topActivity && (
                    <>
                      <div 
                        className="kanban-card-dropdown-activity"
                        onClick={(e) => {
                          e.stopPropagation();
                          // Determine the category based on activity type
                          let activityCategory = 'Activity'; // default
                          const activityType = topActivity.type?.toUpperCase() || topActivity.category?.toUpperCase() || '';
                          if (activityType === 'CALL') {
                            activityCategory = 'Call';
                          } else if (activityType === 'MEETING' || activityType === 'MEETING_SCHEDULER') {
                            activityCategory = 'Meeting scheduler';
                          }
                          // Navigate to activities page with category and activityId to ensure proper highlighting
                          navigate(`/activities?activityId=${topActivity.id}&category=${encodeURIComponent(activityCategory)}`);
                          setOpenDropdownDealId(null);
                          setDropdownPosition(null);
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className="kanban-card-dropdown-activity-header">
                          <div
                            className="kanban-card-dropdown-activity-checkbox"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const rect = e.currentTarget.getBoundingClientRect();
                              const clickPosition = {
                                top: rect.top + window.scrollY,
                                left: rect.left + window.scrollX,
                              };
                              await toggleDone(topActivity, !topActivity.done, clickPosition);
                              // Keep dropdown open after marking as done (unless modal opens)
                            }}
                          >
                            {topActivity.done ? (
                              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <circle cx="8" cy="8" r="7" fill="#ec4899" stroke="#ec4899" strokeWidth="1.5"/>
                                <path d="M5 8L7 10L11 6" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            ) : (
                              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <circle cx="8" cy="8" r="7" stroke="#9CA3AF" strokeWidth="1.5" fill="none"/>
                              </svg>
                            )}
                          </div>
                          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ flexShrink: 0 }}>
                            <path d="M3 2V14M3 2L8 5L13 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="currentColor"/>
                          </svg>
                          <div className="kanban-card-dropdown-activity-content">
                            <div className="kanban-card-dropdown-activity-subject">{topActivity.subject}</div>
                            <div className="kanban-card-dropdown-activity-meta">
                              {formatActivityDate(topActivity)} {topActivity.assignedUser ? `· ${topActivity.assignedUser}` : ''}
                            </div>
                          </div>
                          {topActivity.attachmentUrl && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openScreenshotViewer(topActivity);
                              }}
                              style={{
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                padding: '4px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                marginLeft: '8px',
                                flexShrink: 0,
                              }}
                              title="View screenshot"
                            >
                              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M14.25 3H3.75C2.92157 3 2.25 3.67157 2.25 4.5V13.5C2.25 14.3284 2.92157 15 3.75 15H14.25C15.0784 15 15.75 14.3284 15.75 13.5V4.5C15.75 3.67157 15.0784 3 14.25 3Z" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                <path d="M6.75 7.5C7.57843 7.5 8.25 6.82843 8.25 6C8.25 5.17157 7.57843 4.5 6.75 4.5C5.92157 4.5 5.25 5.17157 5.25 6C5.25 6.82843 5.92157 7.5 6.75 7.5Z" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                <path d="M15.75 10.5L12 7.5L3.75 13.5" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="kanban-card-dropdown-divider"></div>
                    </>
                  )}
            <button
              className="kanban-card-dropdown-item"
              onClick={() => {
                const dealId = openDropdownDealId;
                setActivityDealId(dealId);
                setIsActivityModalOpen(true);
                setOpenDropdownDealId(null);
                setDropdownPosition(null);
              }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M8 2V14M2 8H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" fill="none"/>
              </svg>
              Schedule an Activity
            </button>
                </>
              );
            })()}
            {(() => {
              const dealForAction = deals.find((d) => d.id === openDropdownDealId);
              const pipelineForAction = dealForAction?.pipelineId ? pipelines.find((p) => p.id === dealForAction.pipelineId) : null;
              const stageForAction = pipelineForAction?.stages?.find((s) => s.id === dealForAction?.stageId);
              const isCommittedStage = stageForAction?.name?.toLowerCase().trim() === 'committed';
              const isSpecialOrg117 = pipelineForAction?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;
              const showTransferDeal = Boolean(isCommittedStage && isSpecialOrg117);
              return (
                <button
                  className="kanban-card-dropdown-item"
                  onClick={() => {
                    if (openDropdownDealId) {
                      if (showTransferDeal) {
                        setTransferDealId(openDropdownDealId);
                      } else {
                        setDivertDealId(openDropdownDealId);
                        setIsDivertModalOpen(true);
                      }
                    }
                    setOpenDropdownDealId(null);
                    setDropdownPosition(null);
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M6 4L10 8L6 12M10 4L14 8L10 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                  {showTransferDeal ? 'Transfer deal' : 'Divert the deal'}
                </button>
              );
            })()}
          </div>
        </>,
        document.body
      )}

      {/* Activity Modal */}
      <ActivityModal
        isOpen={isActivityModalOpen || scheduleActivityAfterDoneDealId !== null}
        onClose={() => {
          setIsActivityModalOpen(false);
          setActivityDealId(null);
          setEditingActivity(null);
          setScheduleActivityAfterDoneDealId(null);
        }}
        initialActivity={editingActivity}
        userOptions={users}
        dealData={scheduleActivityAfterDoneDealId ? (() => {
          const deal = deals.find(d => d.id === scheduleActivityAfterDoneDealId);
          if (!deal) return undefined;
          const person = deal.personId ? persons.find(p => p.id === deal.personId) : null;
          const organization = deal.organizationId ? organizationsById.get(deal.organizationId) : null;
          return {
            dealId: deal.id,
            dealName: deal.name || undefined,
            personId: deal.personId || undefined,
            personName: person?.name || undefined,
            organization: organization?.name || undefined,
            organizationId: deal.organizationId || undefined,
            phone: person?.phone || undefined,
            instagramId: person?.instagramId || undefined,
          };
        })() : activityDealId ? (() => {
          const deal = deals.find(d => d.id === activityDealId);
          if (!deal) return undefined;
          const person = deal.personId ? persons.find(p => p.id === deal.personId) : null;
          const organization = deal.organizationId ? organizationsById.get(deal.organizationId) : null;
          return {
            dealId: deal.id,
            dealName: deal.name || undefined,
            personId: deal.personId || undefined,
            personName: person?.name || undefined,
            organization: organization?.name || undefined,
            organizationId: deal.organizationId || undefined,
            phone: person?.phone || undefined,
            instagramId: person?.instagramId || undefined,
          };
        })() : editingActivity ? (() => {
          const deal = deals.find(d => d.id === editingActivity.dealId);
          if (!deal) return undefined;
          const person = deal.personId ? persons.find(p => p.id === deal.personId) : null;
          const organization = deal.organizationId ? organizationsById.get(deal.organizationId) : null;
          return {
            dealId: deal.id,
            dealName: deal.name || undefined,
            personId: deal.personId || undefined,
            personName: person?.name || undefined,
            organization: organization?.name || undefined,
            organizationId: deal.organizationId || undefined,
            phone: person?.phone || undefined,
            instagramId: person?.instagramId || undefined,
          };
        })() : undefined}
        onSave={async (values: ActivityFormValues & { id?: number }) => {
          try {
            const activityData: any = {
              subject: values.subject || '',
              category: values.category,
              date: values.date,
              startTime: values.startTime,
              endTime: values.endTime,
              priority: values.priority,
              type: values.type,
              assignedUser: values.assignedUser,
              notes: values.notes,
              dealId: scheduleActivityAfterDoneDealId || activityDealId || editingActivity?.dealId || undefined,
              personId: values.personId,
              dueDate: values.dueDate,
              dateTime: values.dateTime,
              organization: values.organization || undefined,
              phone: values.phone || undefined,
              instagramId: values.instagramId || undefined,
            };
            
            // Include assignedUserId if it's provided
            if (values.assignedUserId && values.assignedUserId > 0) {
              activityData.assignedUserId = values.assignedUserId;
            }
            
            // Include organizationId if it's provided
            if (values.organizationId && values.organizationId > 0) {
              activityData.organizationId = values.organizationId;
            }
            
            let createdActivity: Activity | undefined;
            if (values.id && editingActivity) {
              // Update existing activity
              await activitiesApi.update(values.id, activityData);
            } else {
              // Create new activity
              createdActivity = await activitiesApi.create(activityData);
            }
            
            // If a new activity was created, add it immediately to the state
            if (createdActivity && createdActivity.dealId) {
              setActivitiesByDealId(prev => {
                const newMap = new Map(prev);
                const existing = newMap.get(createdActivity!.dealId!) || [];
                // Check if activity already exists to avoid duplicates
                const exists = existing.some(a => a.id === createdActivity!.id);
                if (!exists) {
                  newMap.set(createdActivity!.dealId!, [...existing, createdActivity!]);
                }
                return newMap;
              });
            }
            
            // Reload activities to update the warning icon (with a delay to ensure backend has processed)
            setTimeout(async () => {
              await loadActivities();
            }, 500);
            
            // Close modal and show confirmation popup
            setIsActivityModalOpen(false);
            setActivityDealId(null);
            setEditingActivity(null);
            setScheduleActivityAfterDoneDealId(null);
            setShowActivityConfirmation(true);
          } catch (err: any) {
            console.error('Failed to save activity:', err);
            throw err;
          }
        }}
      />

      {/* Confirmation popup for successful activity creation */}
      {showActivityConfirmation && typeof document !== 'undefined' && document.body ? createPortal(
        <div 
          className="am-confirmation-overlay" 
          onClick={() => setShowActivityConfirmation(false)}
          style={{ zIndex: 1000002 }}
        >
          <div className="am-confirmation-modal" onClick={(e) => e.stopPropagation()}>
            <div className="am-confirmation-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" fill="#10b981" opacity="0.1"/>
                <path d="M9 12l2 2 4-4" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="12" cy="12" r="10" stroke="#10b981" strokeWidth="2"/>
              </svg>
            </div>
            <h3 className="am-confirmation-title">Activity Scheduled Successfully!</h3>
            <p className="am-confirmation-message">Your activity has been scheduled and saved.</p>
            <button 
              className="am-confirmation-button" 
              onClick={() => setShowActivityConfirmation(false)}
            >
              OK
            </button>
          </div>
        </div>,
        document.body
      ) : null}

      {/* Confirmation popup for activity marked as done */}
      {showDoneConfirmation && typeof document !== 'undefined' && document.body ? createPortal(
        <div 
          className="am-confirmation-overlay" 
          onClick={() => setShowDoneConfirmation(false)}
          style={{ zIndex: 1000002 }}
        >
          <div className="am-confirmation-modal" onClick={(e) => e.stopPropagation()}>
            <div className="am-confirmation-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" fill="#10b981" opacity="0.1"/>
                <path d="M9 12l2 2 4-4" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="12" cy="12" r="10" stroke="#10b981" strokeWidth="2"/>
              </svg>
            </div>
            <h3 className="am-confirmation-title">Activity Marked as Done!</h3>
            <p className="am-confirmation-message">The activity has been successfully marked as completed.</p>
            <button 
              className="am-confirmation-button" 
              onClick={() => setShowDoneConfirmation(false)}
            >
              OK
            </button>
          </div>
        </div>,
        document.body
      ) : null}

      {/* Mark as Lost Modal */}
      {markAsLostDealId && (() => {
        const deal = deals.find(d => d.id === markAsLostDealId);
        return (
          <MarkAsLostModal
            isOpen={true}
            onClose={() => setMarkAsLostDealId(null)}
            onConfirm={(lostReason, dealValue, clientBudget, pipelineIds, serviceOutcomes) =>
              handleMarkAsLost(markAsLostDealId, lostReason, dealValue, clientBudget, pipelineIds, serviceOutcomes)
            }
            dealName={deal?.name}
            currentValue={deal?.value}
            dealId={deal?.id}
            currentPipelineId={deal?.pipelineId || null}
            serviceAssignments={deal?.serviceAssignments || null}
          />
        );
      })()}

      {/* Divert Confirmation Modal */}
      {showDivertConfirmation && divertConfirmationDealId && (() => {
        const deal = deals.find(d => d.id === divertConfirmationDealId);
        return (
          <DivertConfirmationModal
            isOpen={true}
            onClose={() => {
              setShowDivertConfirmation(false);
              setDivertConfirmationDealId(null);
            }}
            onYes={() => {
              setShowDivertConfirmation(false);
              setDivertDealId(divertConfirmationDealId);
              setIsDivertModalOpen(true);
              setDivertConfirmationDealId(null);
            }}
            onNo={() => {
              setShowDivertConfirmation(false);
              setDivertConfirmationDealId(null);
            }}
            dealName={deal?.name}
          />
        );
      })()}
      {venueModalDealId && (() => {
        const deal = deals.find(d => d.id === venueModalDealId);
        if (!deal) return null;
        
        // Get organization category
        const organization = deal.organizationId ? organizationsById.get(deal.organizationId) : null;
        const organizationCategory = organization?.category || null;
        
        // Get current label ID
        const currentLabelId = deal.labelIds && deal.labelIds.length > 0 ? deal.labelIds[0] : (deal.labelId || null);
        
        return (
          <VenueModal
            isOpen={true}
            onClose={() => {
              pendingStageChangeRef.current = null;
              setPendingStageChange(null);
              setVenueModalDealId(null);
            }}
            onConfirm={(venue, city, labelName) => handleVenueUpdate(venueModalDealId, venue, city, labelName)}
            dealName={deal.name}
            currentVenue={deal.venue}
            currentCity={deal.city}
            organizationCategory={organizationCategory}
            currentLabelId={currentLabelId}
          />
        );
      })()}

      {dealValueModalDealId && (() => {
        const deal = deals.find(d => d.id === dealValueModalDealId);
        const isStageChange = pendingStageChange && pendingStageChange.dealId === dealValueModalDealId ? true : undefined;
        return (
          <DealValueModal
            isOpen={true}
            onClose={() => {
              setDealValueModalDealId(null);
              setWonModalEventMappings([]);
              pendingStageChangeRef.current = null;
              setPendingStageChange(null);
            }}
            onConfirm={(dealValue, commissionAmount, source, subSource, eventMappings, serviceOutcomes) =>
              handleDealValueUpdate(
                dealValueModalDealId,
                dealValue,
                commissionAmount,
                source,
                subSource,
                eventMappings,
                serviceOutcomes,
              )
            }
            dealName={deal?.name}
            currentValue={deal?.value}
            currentCommission={deal?.commissionAmount}
            dealSource={deal?.source || null}
            dealSubSource={deal?.subSource || null}
            currentEventMappings={wonModalEventMappings}
            isStageChange={isStageChange}
            serviceAssignments={deal?.serviceAssignments || null}
            currentPlanningValue={deal?.planningValue ?? null}
            currentDecorValue={deal?.decorValue ?? null}
            currentVenueValue={deal?.venueValue ?? null}
            currentPlanningRefundableToken={deal?.planningRefundableToken ?? null}
            currentVenueNonRefundableToken={deal?.venueNonRefundableToken ?? null}
          />
        );
      })()}
      {committedStageModalState && (() => {
        const deal = deals.find((d) => d.id === committedStageModalState.dealId);
        return (
          <CommittedStageRequirementsModal
            isOpen={Boolean(committedStageModalState)}
            deal={deal}
            mode={committedStageModalState.mode}
            onClose={() => setCommittedStageModalState(null)}
            onConfirm={handleCommittedStageRequirementsConfirm}
          />
        );
      })()}
      {rmMeetingScheduledModalState && (() => {
        const deal = deals.find((d) => d.id === rmMeetingScheduledModalState.dealId);
        return (
          <RmMeetingScheduledServicesModal
            isOpen={Boolean(rmMeetingScheduledModalState)}
            deal={deal ?? null}
            onClose={() => {
              const st = rmMeetingScheduledModalState;
              setRmMeetingScheduledModalState(null);
              const pend = pendingStageChangeRef.current;
              if (
                st &&
                pend &&
                pend.dealId === st.dealId &&
                pend.stageId === st.stageId
              ) {
                pendingStageChangeRef.current = null;
                setPendingStageChange(null);
              }
            }}
            onConfirm={handleRmMeetingScheduledServicesConfirm}
          />
        );
      })()}
      {isPipelineModalOpen && (
        <PipelineModal
          isOpen={true}
          mode="create"
          onClose={() => setIsPipelineModalOpen(false)}
          onSubmit={handleCreatePipeline}
          categoryOptions={Array.from(categoryLabelById.values())}
        />
      )}

      {isReorderPipelinesModalOpen && (
        <ReorderPipelinesModal
          isOpen={true}
          pipelines={pipelines}
          onClose={() => setIsReorderPipelinesModalOpen(false)}
          onSuccess={handlePipelinesReordered}
        />
      )}

      {/* Global tooltip for sort direction - rendered via portal */}
      {createPortal(
        <div className="deals-sort-tooltip">
          {sortDirection === 'asc' ? 'Ascending order - Click to sort descending' : 'Descending order - Click to sort ascending'}
        </div>,
        document.body
      )}

      {/* Date Range Modal */}
      {isDateRangeModalOpen && (
        <div 
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
          }}
          onClick={() => setIsDateRangeModalOpen(false)}
        >
          <div 
            style={{
              backgroundColor: 'white',
              padding: '24px',
              borderRadius: '8px',
              minWidth: '400px',
              boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 16px 0', fontSize: '18px', fontWeight: 600 }}>Select Date Range</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: 500 }}>
                  Start Date
                </label>
                <input
                  type="date"
                  value={dateRange.start}
                  onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: '1px solid #ddd',
                    borderRadius: '4px',
                    fontSize: '14px',
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: 500 }}>
                  End Date
                </label>
                <input
                  type="date"
                  value={dateRange.end}
                  onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
                  min={dateRange.start || undefined}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: '1px solid #ddd',
                    borderRadius: '4px',
                    fontSize: '14px',
                  }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px', marginTop: '20px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  setIsDateRangeModalOpen(false);
                  setDateRange({ start: '', end: '' });
                  setSelectedDateRangeOption('');
                }}
                style={{
                  padding: '8px 16px',
                  border: '1px solid #ddd',
                  borderRadius: '4px',
                  backgroundColor: 'white',
                  cursor: 'pointer',
                  fontSize: '14px',
                }}
              >
                Clear
              </button>
              <button
                onClick={() => {
                  if (dateRange.start && dateRange.end) {
                    setIsDateRangeModalOpen(false);
                    setSelectedDateRangeOption(''); // Clear preset option when using custom range
                  }
                }}
                disabled={!dateRange.start || !dateRange.end}
                style={{
                  padding: '8px 16px',
                  border: 'none',
                  borderRadius: '4px',
                  backgroundColor: (!dateRange.start || !dateRange.end) ? '#ccc' : '#fbbf24',
                  color: 'white',
                  cursor: (!dateRange.start || !dateRange.end) ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 500,
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      <TransferServiceModal
        isOpen={Boolean(transferDealId)}
        onClose={() => {
          setTransferDealId(null);
          setSelectedTransferService(null);
        }}
        onConfirm={(service) => {
          if (transferDealId) {
            setSelectedTransferService(service);
            setTransferRequirementsState({ dealId: transferDealId, service });
          }
          setTransferDealId(null);
        }}
      />

      {transferRequirementsState && (() => {
        const deal = deals.find((d) => d.id === transferRequirementsState.dealId);
        return (
          <CommittedStageRequirementsModal
            isOpen={Boolean(transferRequirementsState)}
            deal={deal}
            allowedServices={[transferRequirementsState.service]}
            lockServiceSelection
            onClose={() => {
              setTransferRequirementsState(null);
              setSelectedTransferService(null);
            }}
            onConfirm={handleTransferRequirementsConfirm}
          />
        );
      })()}

      {divertDealId && (
        <DivertDealModal
          isOpen={isDivertModalOpen}
          onClose={() => {
            setIsDivertModalOpen(false);
            setDivertDealId(null);
            setSelectedTransferService(null);
          }}
          dealId={divertDealId}
          currentPipelineId={selectedPipelineId}
          transferService={selectedTransferService}
          onSuccess={() => {
            void loadDeals();
            setSelectedTransferService(null);
          }}
        />
      )}

      {/* Add Person Modal */}
      {isAddPersonModalOpen && (
        <AddPersonModal
          isOpen={isAddPersonModalOpen}
          initialName={newPersonName}
          onClose={() => {
            setIsAddPersonModalOpen(false);
            setNewPersonName('');
          }}
          onSuccess={async () => {
            // Reload deals to get updated persons (persons are included in deals response)
            try {
              await loadDeals();
              // Find the newly created person from the updated persons state
              const newPerson = persons.find(p => p.name === newPersonName);
              if (newPerson) {
                // Update the personName in formData with the created person's name and ID
                setFormData(prev => ({ ...prev, personName: newPerson.name, personId: String(newPerson.id) }));
              }
              setIsAddPersonModalOpen(false);
              setNewPersonName('');
            } catch (err: any) {
              console.error('Failed to reload deals:', err);
            }
          }}
          mode="create"
        />
      )}

      {/* Create Label Modal */}
      {newLabelModalOpen && createPortal(
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100002,
          }}
          onClick={() => {
            setNewLabelModalOpen(false);
            setNewLabelName('');
            setNewLabelColor('#FFC107');
          }}
        >
          <div
            style={{
              background: '#fff',
              borderRadius: '8px',
              padding: '24px',
              minWidth: '300px',
              maxWidth: '400px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 16px 0', fontSize: '18px', fontWeight: 600 }}>Create New Label</h3>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '14px', fontWeight: 500 }}>
                Label Name
              </label>
              <input
                type="text"
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                placeholder="Enter label name"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  fontSize: '14px',
                }}
                autoFocus
              />
            </div>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontSize: '14px', fontWeight: 500 }}>
                Color
              </label>
              <input
                type="color"
                value={newLabelColor}
                onChange={(e) => setNewLabelColor(e.target.value)}
                style={{
                  width: '100%',
                  height: '40px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  cursor: 'pointer',
                }}
              />
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => {
                  setNewLabelModalOpen(false);
                  setNewLabelName('');
                  setNewLabelColor('#FFC107');
                }}
                style={{
                  padding: '8px 16px',
                  border: '1px solid #d1d5db',
                  borderRadius: '6px',
                  background: '#fff',
                  cursor: 'pointer',
                  fontSize: '14px',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateLabel}
                disabled={!newLabelName.trim()}
                style={{
                  padding: '8px 16px',
                  border: 'none',
                  borderRadius: '6px',
                  background: newLabelName.trim() ? '#2563eb' : '#9ca3af',
                  color: '#fff',
                  cursor: newLabelName.trim() ? 'pointer' : 'not-allowed',
                  fontSize: '14px',
                  fontWeight: 500,
                }}
              >
                Create
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmDeal && createPortal(
        <div 
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-deal-title"
          aria-describedby="delete-deal-description"
          className="delete-modal-overlay fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[100000] p-5"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100000,
            padding: '20px'
          }}
          onClick={(e) => {
            // Only close if clicking directly on the overlay, not on child elements
            // And not immediately after opening
            if (e.target === e.currentTarget && !deleteModalJustOpened.current) {
              setDeleteConfirmDeal(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !deleteModalJustOpened.current) {
              setDeleteConfirmDeal(null);
            }
          }}
        >
          <div 
            ref={deleteModalRef}
            className="delete-modal-content bg-white rounded-xl shadow-[0_20px_25px_-5px_rgba(0,0,0,0.2),0_10px_10px_-5px_rgba(0,0,0,0.1),0_0_0_1px_rgba(0,0,0,0.05)] max-w-[420px] w-full flex flex-col border border-gray-200/50"
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.1), 0 0 0 1px rgba(0, 0, 0, 0.05)',
              maxWidth: '420px',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              border: '1px solid rgba(229, 231, 235, 0.5)'
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !deleteModalJustOpened.current) {
                setDeleteConfirmDeal(null);
              }
            }}
          >
            {/* Header */}
            <div 
              className="px-4 pt-4 pb-3 border-b border-gray-200"
              style={{
                padding: '16px 16px 12px 16px',
                borderBottom: '1px solid #e5e7eb'
              }}
            >
              <div 
                className="flex items-start gap-3"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px'
                }}
              >
                <div 
                  className="w-8 h-8 rounded-md bg-red-100 flex items-center justify-center flex-shrink-0"
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '6px',
                    backgroundColor: '#fee2e2',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  <svg 
                    className="w-4 h-4 text-red-600" 
                    fill="none" 
                    viewBox="0 0 24 24" 
                    stroke="currentColor"
                    aria-hidden="true"
                    style={{ width: '16px', height: '16px', color: '#dc2626' }}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                </div>
                <div 
                  className="flex-1 min-w-0"
                  style={{ flex: '1 1 0%', minWidth: 0 }}
                >
                  <h2 
                    id="delete-deal-title"
                    className="text-lg font-bold text-gray-900 mb-0.5"
                    style={{
                      fontSize: '18px',
                      fontWeight: 700,
                      color: '#111827',
                      marginBottom: '4px',
                      margin: 0,
                      paddingBottom: '4px'
                    }}
                  >
                    Delete Deal
              </h2>
                  <p 
                    className="text-xs text-gray-500"
                    style={{
                      fontSize: '12px',
                      color: '#6b7280',
                      margin: 0
                    }}
                  >
                    This action is permanent
                  </p>
                </div>
              <button 
                  type="button"
                  className="w-7 h-7 rounded-md hover:bg-gray-100 text-gray-400 hover:text-gray-600 flex items-center justify-center transition-colors duration-150 flex-shrink-0 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1"
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '6px',
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#9ca3af',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0
                  }}
                onClick={() => setDeleteConfirmDeal(null)}
                  aria-label="Close dialog"
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#f3f4f6';
                    e.currentTarget.style.color = '#4b5563';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.color = '#9ca3af';
                  }}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true" style={{ width: '16px', height: '16px' }}>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
              </button>
              </div>
            </div>

            {/* Body */}
            <div 
              className="px-4 py-4 bg-white"
              style={{
                padding: '16px',
                backgroundColor: '#ffffff'
              }}
            >
              <p 
                id="delete-deal-description"
                className="text-sm text-gray-700 mb-4 leading-relaxed"
                style={{
                  fontSize: '14px',
                  color: '#374151',
                  marginBottom: '16px',
                  lineHeight: '1.5',
                  margin: '0 0 16px 0'
                }}
              >
                Are you sure you want to delete{' '}
                <span 
                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-semibold text-xs border border-amber-200 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)]"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    backgroundColor: '#fef3c7',
                    color: '#92400e',
                    fontWeight: 600,
                    fontSize: '12px',
                    border: '1px solid #fde68a',
                    boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.05)'
                  }}
                >
                  {deleteConfirmDeal.name?.trim().length 
                    ? `"${deleteConfirmDeal.name.trim()}"` 
                    : `Deal #${deleteConfirmDeal.id}`}
                </span>
              </p>

              {/* Warning Strip */}
              <div 
                className="bg-red-50 border-l-4 border-red-500 rounded-r-md p-3"
                style={{
                  backgroundColor: '#fef2f2',
                  borderLeft: '4px solid #ef4444',
                  borderRadius: '0 6px 6px 0',
                  padding: '12px'
                }}
              >
                <div 
                  className="flex items-start gap-2.5"
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '10px'
                  }}
                >
                  <div 
                    className="flex-shrink-0 mt-0.5"
                    style={{
                      flexShrink: 0,
                      marginTop: '2px'
                    }}
                  >
                    <svg 
                      className="w-4 h-4 text-red-600" 
                      fill="currentColor" 
                      viewBox="0 0 20 20"
                      aria-hidden="true"
                      style={{ width: '16px', height: '16px', color: '#dc2626' }}
                    >
                      <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                    </svg>
                  </div>
                  <div 
                    className="flex-1 min-w-0"
                    style={{ flex: '1 1 0%', minWidth: 0 }}
                  >
                    <p 
                      className="text-xs font-bold text-red-900 mb-0.5"
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#991b1b',
                        marginBottom: '4px',
                        margin: '0 0 4px 0'
                      }}
                    >
                      This action cannot be undone.
                    </p>
                    <p 
                      className="text-xs text-red-700 leading-relaxed"
                      style={{
                        fontSize: '12px',
                        color: '#b91c1c',
                        lineHeight: '1.5',
                        margin: 0
                      }}
                    >
                      The deal and all associated data will be permanently removed.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Actions */}
            <div 
              className="px-4 py-3 border-t border-gray-200 bg-gray-50/50 flex justify-end gap-2"
              style={{
                padding: '12px 16px',
                borderTop: '1px solid #e5e7eb',
                backgroundColor: '#f9fafb',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px'
              }}
            >
              <button
                type="button"
                className="px-3 py-1.5 rounded-md font-semibold text-xs text-gray-700 bg-transparent hover:bg-gray-100 border border-transparent hover:border-gray-300 transition-all duration-150 min-w-[80px] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#374151',
                  backgroundColor: '#ffffff',
                  border: '1px solid #d1d5db',
                  minWidth: '80px',
                  cursor: 'pointer',
                  display: 'inline-block',
                  textAlign: 'center'
                }}
                onClick={() => setDeleteConfirmDeal(null)}
                disabled={deleteLoadingId === deleteConfirmDeal.id}
                onMouseEnter={(e) => {
                  if (!e.currentTarget.disabled) {
                    e.currentTarget.style.backgroundColor = '#f9fafb';
                    e.currentTarget.style.borderColor = '#9ca3af';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!e.currentTarget.disabled) {
                    e.currentTarget.style.backgroundColor = '#ffffff';
                    e.currentTarget.style.borderColor = '#d1d5db';
                  }
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="px-3 py-1.5 rounded-md font-semibold text-xs text-white bg-gradient-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800 shadow-sm hover:shadow-md transition-all duration-150 min-w-[80px] focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-1.5"
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#ffffff',
                  background: 'linear-gradient(to right, #dc2626, #b91c1c)',
                  boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
                  minWidth: '80px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  border: 'none'
                }}
                onClick={() => {
                  void handleDeleteDeal(deleteConfirmDeal, true);
                  setDeleteConfirmDeal(null);
                }}
                disabled={deleteLoadingId === deleteConfirmDeal.id}
                onMouseEnter={(e) => {
                  if (!e.currentTarget.disabled) {
                    e.currentTarget.style.background = 'linear-gradient(to right, #b91c1c, #991b1b)';
                    e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0, 0, 0, 0.1)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!e.currentTarget.disabled) {
                    e.currentTarget.style.background = 'linear-gradient(to right, #dc2626, #b91c1c)';
                    e.currentTarget.style.boxShadow = '0 1px 2px 0 rgba(0, 0, 0, 0.05)';
                  }
                }}
              >
                {deleteLoadingId === deleteConfirmDeal.id ? (
                  <>
                    <svg className="animate-spin h-3.5 w-3.5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true" style={{ width: '14px', height: '14px', animation: 'spin 1s linear infinite' }}>
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" style={{ opacity: 0.25 }}></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" style={{ opacity: 0.75 }}></path>
                    </svg>
                    <span>Deleting...</span>
                  </>
                ) : (
                  'Delete'
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Pending Done Modal for Call Activities */}
      {pendingDoneActivity && createPortal(
        <>
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.2)',
              zIndex: 1499,
            }}
            onClick={handlePendingDoneCancel}
          />
          <div
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              background: '#fff',
              borderRadius: 12,
              width: 280,
              maxWidth: '90vw',
              maxHeight: '90vh',
              boxShadow: '0 20px 45px rgba(15,23,42,0.25)',
              zIndex: 1500,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ 
              background: '#e4e7ec', 
              padding: '12px 16px', 
              borderBottom: '1px solid #e5e7eb',
              margin: 0,
              flexShrink: 0,
            }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#0f172a' }}>Complete call activity</h3>
            </div>
            <div style={{ padding: 16, overflowY: 'auto', flex: 1, minHeight: 0 }}>
            <label style={{ display: 'block', marginBottom: 10, fontWeight: 500, fontSize: '13px' }}>
              Please Enter Duration In Minutes
              <input
                type="text"
                value={pendingDurationValue}
                onChange={(e) => setPendingDurationValue(e.target.value)}
                placeholder="15"
                style={{
                  width: '100%',
                  marginTop: 4,
                  padding: '8px 10px',
                  border: '1px solid #f5d867',
                  borderRadius: 6,
                  fontSize: '13px',
                  background: '#fff9e6',
                }}
              />
            </label>
            <label style={{ display: 'block', marginBottom: 16, fontWeight: 500, fontSize: '13px' }}>
              Add note
              <textarea
                value={pendingNoteValue}
                onChange={(e) => setPendingNoteValue(e.target.value)}
                placeholder="Add notes for this completed call"
                rows={3}
                style={{
                  width: '100%',
                  marginTop: 4,
                  padding: '8px 10px',
                  border: '1px solid #f5d867',
                  borderRadius: 6,
                  fontSize: '13px',
                  background: '#fff9e6',
                  resize: 'vertical',
                  minHeight: '72px',
                }}
              />
            </label>
            <label style={{ display: 'block', marginBottom: 16, fontWeight: 500, fontSize: '13px' }}>
              Attach image
              <div style={{ marginTop: 4 }}>
                {pendingAttachmentPreview && (
                  <div style={{ marginBottom: 8, position: 'relative' }}>
                    <img
                      src={pendingAttachmentPreview}
                      alt="Screenshot preview"
                      style={{
                        width: '100%',
                        maxHeight: '150px',
                        objectFit: 'contain',
                        borderRadius: 6,
                        border: '1px solid #e5e7eb',
                      }}
                      onError={(e) => {
                        console.error('Failed to load image:', pendingAttachmentPreview);
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  </div>
                )}
                <label
                  style={{
                    color: '#2563eb',
                    cursor: pendingUploading ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                    fontSize: '13px',
                    opacity: pendingUploading ? 0.6 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  {!pendingAttachmentFile && (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      aria-hidden="true"
                    >
                      <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="2" />
                      <circle cx="9" cy="10" r="1.5" fill="currentColor" />
                      <path d="M5.5 17L10.5 12L14.5 16L17 13.5L19.5 16V18H5.5V17Z" fill="currentColor" />
                    </svg>
                  )}
                  <span>{pendingAttachmentFile ? pendingAttachmentFile.name : pendingAttachmentPreview ? 'Replace image' : 'Select image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handlePendingAttachmentInput(e.target.files)}
                    disabled={pendingUploading}
                  />
                </label>
              </div>
            </label>
            </div>
            <div style={{ 
              display: 'flex', 
              justifyContent: 'flex-end', 
              gap: 8, 
              padding: '12px 16px',
              borderTop: '1px solid #e5e7eb',
              background: '#fff',
              flexShrink: 0,
            }}>
              <button
                onClick={handlePendingDoneCancel}
                style={{
                  border: '1px solid #d1d5db',
                  background: '#fff',
                  borderRadius: 6,
                  padding: '6px 12px',
                  cursor: 'pointer',
                  fontSize: '13px',
                }}
              >
                Cancel
              </button>
              <button
                onClick={handlePendingDoneConfirm}
                disabled={pendingUploading}
                style={{
                  border: 'none',
                  background: pendingUploading ? '#9ca3af' : '#2563eb',
                  color: '#fff',
                  borderRadius: 6,
                  padding: '6px 12px',
                  cursor: pendingUploading ? 'not-allowed' : 'pointer',
                  fontSize: '13px',
                  opacity: pendingUploading ? 0.6 : 1,
                }}
              >
                {pendingUploading ? 'Uploading...' : 'Save'}
              </button>
            </div>
          </div>
        </>,
        document.body
      )}

      {/* Screenshot Viewer Modal */}
      {screenshotViewerActivity && screenshotViewerImageUrl && createPortal(
        <>
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.7)',
              zIndex: 1599,
            }}
            onClick={closeScreenshotViewer}
          />
          <div
            style={{
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              background: '#fff',
              borderRadius: 12,
              width: '90%',
              maxWidth: '800px',
              maxHeight: '90vh',
              boxShadow: '0 20px 45px rgba(15,23,42,0.25)',
              zIndex: 1600,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ 
              background: '#e4e7ec', 
              padding: '12px 16px', 
              borderBottom: '1px solid #e5e7eb',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: '#0f172a' }}>
                Screenshot - {screenshotViewerActivity.subject}
              </h3>
              <button
                onClick={closeScreenshotViewer}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M15 5L5 15M5 5L15 15" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </button>
            </div>
            <div style={{ padding: 16, overflow: 'auto', flex: 1 }}>
              <div style={{ marginBottom: 16 }}>
                <img
                  src={screenshotReplacementPreview || screenshotViewerImageUrl}
                  alt="Screenshot"
                  style={{
                    width: '100%',
                    maxHeight: '60vh',
                    objectFit: 'contain',
                    borderRadius: 6,
                    border: '1px solid #e5e7eb',
                  }}
                  onError={(e) => {
                    console.error('Failed to load image:', screenshotReplacementPreview || screenshotViewerImageUrl);
                    e.currentTarget.style.display = 'none';
                  }}
                />
              </div>
              <div style={{ borderTop: '1px solid #e5e7eb', paddingTop: 16 }}>
                <label style={{ display: 'block', marginBottom: 10, fontWeight: 500, fontSize: '13px' }}>
                  Replace Screenshot
                  <div style={{ marginTop: 8 }}>
                    <label
                      style={{
                        color: '#2563eb',
                        cursor: screenshotReplacing ? 'not-allowed' : 'pointer',
                        fontWeight: 600,
                        fontSize: '13px',
                        opacity: screenshotReplacing ? 0.6 : 1,
                        display: 'inline-block',
                        padding: '8px 12px',
                        border: '1px solid #2563eb',
                        borderRadius: 6,
                        background: '#fff',
                      }}
                    >
                      {screenshotReplacementFile ? screenshotReplacementFile.name : 'Select new image'}
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={(e) => handleScreenshotReplacementInput(e.target.files)}
                        disabled={screenshotReplacing}
                      />
                    </label>
                  </div>
                </label>
                {screenshotReplacementFile && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                    <button
                      onClick={() => {
                        if (screenshotReplacementPreview && screenshotReplacementPreview.startsWith('blob:')) {
                          URL.revokeObjectURL(screenshotReplacementPreview);
                        }
                        setScreenshotReplacementFile(null);
                        setScreenshotReplacementPreview(null);
                      }}
                      style={{
                        border: '1px solid #d1d5db',
                        background: '#fff',
                        borderRadius: 6,
                        padding: '6px 12px',
                        cursor: 'pointer',
                        fontSize: '13px',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleScreenshotReplacement}
                      disabled={screenshotReplacing}
                      style={{
                        border: 'none',
                        background: screenshotReplacing ? '#9ca3af' : '#2563eb',
                        color: '#fff',
                        borderRadius: 6,
                        padding: '6px 12px',
                        cursor: screenshotReplacing ? 'not-allowed' : 'pointer',
                        fontSize: '13px',
                        opacity: screenshotReplacing ? 0.6 : 1,
                      }}
                    >
                      {screenshotReplacing ? 'Replacing...' : 'Replace'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>,
        document.body
      )}

      {/* Success Confirmation Modal */}
      {showSuccessConfirmation && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="success-confirmation-title"
          className="success-modal-overlay"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100001,
            padding: '20px'
          }}
          onClick={() => setShowSuccessConfirmation(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setShowSuccessConfirmation(false);
            }
          }}
        >
          <div
            className="success-modal-content"
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.1), 0 0 0 1px rgba(0, 0, 0, 0.05)',
              maxWidth: '420px',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              border: '1px solid rgba(229, 231, 235, 0.5)',
              overflow: 'hidden'
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setShowSuccessConfirmation(false);
              }
            }}
          >
            {/* Header */}
            <div
              style={{
                background: 'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
                padding: '20px 24px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.1)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '50%',
                      backgroundColor: 'rgba(255, 255, 255, 0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0
                    }}
                  >
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="white"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                  </div>
                  <h2
                    id="success-confirmation-title"
                    style={{
                      margin: 0,
                      fontSize: '20px',
                      fontWeight: 600,
                      color: '#ffffff',
                      lineHeight: '1.2'
                    }}
                  >
                    Deal Created Successfully!
                  </h2>
                </div>
                <button
                  onClick={() => setShowSuccessConfirmation(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: '24px',
                    cursor: 'pointer',
                    padding: '4px 8px',
                    lineHeight: 1,
                    opacity: 0.8,
                    transition: 'opacity 0.2s'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                  onMouseLeave={(e) => e.currentTarget.style.opacity = '0.8'}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
            </div>

            {/* Content */}
            <div style={{ padding: '24px' }}>
              <p
                style={{
                  margin: 0,
                  fontSize: '16px',
                  color: '#374151',
                  lineHeight: '1.5'
                }}
              >
                Deal <strong>"{createdDealName}"</strong> has been created successfully!
              </p>
            </div>

            {/* Footer */}
            <div
              style={{
                padding: '16px 24px',
                borderTop: '1px solid #e5e7eb',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '12px',
                background: '#f9fafb'
              }}
            >
              {/* View Deal button */}
              {createdDealId !== null && (
                <button
                  onClick={() => {
                    setShowSuccessConfirmation(false);
                    navigate(`/deals/${createdDealId}`);
                  }}
                  style={{
                    padding: '10px 20px',
                    fontSize: '14px',
                    fontWeight: 500,
                    color: '#ec4899',
                    backgroundColor: '#ffffff',
                    border: '1px solid #ec4899',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s, color 0.2s'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#fdf2f8';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = '#ffffff';
                  }}
                >
                  View Deal
                </button>
              )}
              <button
                onClick={() => setShowSuccessConfirmation(false)}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: '#ffffff',
                  backgroundColor: '#ec4899',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  transition: 'background-color 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#be185d'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ec4899'}
              >
                OK
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Filter Modal */}
      <FilterModal
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        onSave={handleSaveFilter}
        availableFields={availableFilterFields}
        fieldOptions={fieldOptions}
        defaultFilterName="Deal"
        entityLabel="Deal"
        showVisibility={false}
      />
    </div>
  );
};

export default Deals;
