import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { dealsApi } from '../services/deals';
import { personsApi } from '../services/api';
import { organizationsApi } from '../services/organizations';
import { pipelinesApi } from '../services/pipelines';
import { activitiesApi, type Activity } from '../services/activities';
import { labelsApi } from '../services/labels';
import { usersApi } from '../services/users';
import { teamsApi } from '../services/teams';
import { calendarApi } from '../services/calendar';
import type { DealEventTypeByDateMapping } from '../types/calendar';
import type { User } from '../types/user';
import type { Team } from '../types/team';
import type { Label } from '../types/label';
import { clearAuthSession, getStoredUser } from '../utils/authToken';
import { preventNumberInputScroll } from '../utils/numberInput';
import { addToRecentlyViewed } from '../utils/recentlyViewed';
import type { Deal, DealCreateRequest, DealUpdateRequest, DealSource, DealSubSource, DealServiceAssignment } from '../types/deal';
import type { Person } from '../types/person';
import type { Organization } from '../types/organization';
import type { Pipeline, Stage } from '../types/pipeline';
import ActivityModal, { type ActivityFormValues } from '../components/ActivityModal';
import Loader from '../components/Loader';
import MarkAsLostModal from '../components/MarkAsLostModal';
import DivertConfirmationModal from '../components/DivertConfirmationModal';
import DivertDealModal from '../components/DivertDealModal';
import DealValueModal from '../components/DealValueModal';
import VenueModal from '../components/VenueModal';
import RmMeetingScheduledServicesModal from '../components/RmMeetingScheduledServicesModal';
import VenueAutocomplete from '../components/VenueAutocomplete';
import { getAllEventDates, normalizeEventDatesForRequest } from '../utils/dealDates';
import CityAutocomplete from '../components/CityAutocomplete';
import Instagram from '@mui/icons-material/Instagram';
import PhoneOutlined from '@mui/icons-material/PhoneOutlined';
import './DealDetail.css';
import { shouldPromptRmMeetingScheduledServiceSelection } from '../utils/tbsRmMeetingScheduledGate';
import { TBS_ONBOARD_ORG_IDS, getTbsSvcManagerServiceTypeForOrgId } from '../config/tbsOnboarding';
import { shouldUseTbsRmCommittedStageFlow, isTargetCommittedStageName } from '../utils/tbsRmCommittedStageFlow';
import { formatDealApiErrorMessage } from '../utils/dealApiError';
import { shouldApplyAccelDealStageAutomation } from '../utils/accelDealAutomation';
import { dealBlocksForwardBridesideMakeFirstCall } from '../utils/bridesideMakeFirstCallGate';
import { resolveDealContactPhone, resolvePersonContactPhone, isLeadInStageName } from '../utils/dealContact';
import { resolveCanonicalTbsUserRole } from '../utils/tbsRoles';
import { BRIDESIDE_MAKE_FIRST_CALL_SUBJECT } from '../utils/bridesideMakeFirstCallGate';
import {
  REVAAH_PIPELINE_ID,
  THE_BRIDE_SIDE_PIPELINE_ID,
  bridesideDealRowHasPositiveValue,
  findBrideSideNumberReceivedStage,
  MISSING_ON_TBS_CAPTION,
  shouldShowCrossPipelineMissingCaption,
  isBrideStylePresalesPipelineId,
  isNumberReceivedStageName,
  isProspectStageName,
  buildBrideProspectOwnerAssignOptions,
  collectAdminUsersForPipelineTeam,
  resolvePipelineTeamId,
  rectifyBridesideDealOwnerIfNeeded,
  resolveBridesideStageMoveRequest,
} from '../utils/brideSidePipeline';
import {
  formatCrossPipelineOwnerLabel,
  formatCrossPipelinePipelineLabel,
  formatCrossPipelineStageLabel,
} from '../utils/crossPipelineSiblingDisplay';

type ActiveTab = 'Activity' | 'Notes' | 'Meeting scheduler' | 'Call' | 'Send quote' | 'Send Contract' | 'Share Worklinks';

function getCommercialServiceOutcome(assignment: DealServiceAssignment): 'WON' | 'LOST' | 'OPEN' {
  if (assignment?.commercialWon) return 'WON';
  if (assignment?.commercialLost) return 'LOST';
  return 'OPEN';
}

// Map the currently selected tab to the logical ActivityModal category.
// Notes and the email/share tabs are treated as generic activities so they
// use the same underlying category as regular activities.
function getCategoryFromTab(tab: ActiveTab): 'Activity' | 'Call' | 'Meeting scheduler' {
  if (tab === 'Call') return 'Call';
  if (tab === 'Meeting scheduler') return 'Meeting scheduler';
  return 'Activity';
}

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
const SPECIAL_FIELDS_ORGANIZATION_ID = 117;

type TbsServiceBreakdownType = 'PLANNING' | 'DECOR' | 'VENUE';

const ALL_TBS_SERVICE_BREAKDOWN_TYPES: readonly TbsServiceBreakdownType[] = ['PLANNING', 'DECOR', 'VENUE'];

function normalizeTbsServiceTypeKey(value: string | null | undefined): TbsServiceBreakdownType | null {
  const normalized = (value || '').toUpperCase().trim();
  if (normalized === 'PLANNING' || normalized === 'DECOR' || normalized === 'VENUE') {
    return normalized;
  }
  return null;
}

function dealStatusToServiceOutcome(status: string | null | undefined): 'OPEN' | 'WON' | 'LOST' | null {
  const normalized = (status || '').toUpperCase().trim();
  if (normalized === 'WON') return 'WON';
  if (normalized === 'LOST') return 'LOST';
  if (normalized === 'IN_PROGRESS') return 'OPEN';
  return null;
}

function getSelectedTbsServiceTypesForDeal(d: Deal): readonly TbsServiceBreakdownType[] {
  const interestedServices: TbsServiceBreakdownType[] = [];
  if (d.interestedInPlanning === true) interestedServices.push('PLANNING');
  if (d.interestedInDecor === true) interestedServices.push('DECOR');
  if (d.interestedInVenue === true) interestedServices.push('VENUE');
  if (interestedServices.length > 0) return interestedServices;

  const explicitServices = new Set<TbsServiceBreakdownType>();
  for (const assignment of d.serviceAssignments || []) {
    const serviceType = normalizeTbsServiceTypeKey(assignment.serviceType);
    if (serviceType) explicitServices.add(serviceType);
  }
  for (const serviceDeal of d.serviceDeals || []) {
    const serviceType = normalizeTbsServiceTypeKey(serviceDeal.serviceType);
    if (serviceType) explicitServices.add(serviceType);
  }
  for (const rmDeal of d.relationshipManagerDeals || []) {
    const serviceType = normalizeTbsServiceTypeKey(rmDeal.serviceType);
    if (serviceType) explicitServices.add(serviceType);
  }

  return ALL_TBS_SERVICE_BREAKDOWN_TYPES.filter((serviceType) => explicitServices.has(serviceType));
}

/** Same TBS org lanes as kanban service card (RM + service manager pipelines). */
function organizationHasTbsServiceBudgetDetail(organizationId: number | null | undefined): boolean {
  const id = Number(organizationId);
  if (!Number.isFinite(id)) return false;
  return (
    id === SPECIAL_FIELDS_ORGANIZATION_ID ||
    id === TBS_ONBOARD_ORG_IDS.revaah ||
    id === TBS_ONBOARD_ORG_IDS.planning ||
    id === TBS_ONBOARD_ORG_IDS.venue
  );
}

function getServiceManagerServiceTypeForOrganizationId(
  organizationId: number | string | null | undefined,
): TbsServiceBreakdownType | null {
  const id = Number(organizationId);
  if (!Number.isFinite(id)) return null;
  return getTbsSvcManagerServiceTypeForOrgId(id);
}

function getVisibleServiceTypesForDealBudgetDetail(d: Deal): readonly TbsServiceBreakdownType[] {
  const serviceManagerServiceType = getServiceManagerServiceTypeForOrganizationId(d.organizationId);
  if (serviceManagerServiceType) return [serviceManagerServiceType];
  const selectedServiceTypes = getSelectedTbsServiceTypesForDeal(d);
  if (selectedServiceTypes.length > 0) return selectedServiceTypes;
  return ALL_TBS_SERVICE_BREAKDOWN_TYPES;
}

function getDealServiceBudget(d: Deal, serviceType: TbsServiceBreakdownType): number {
  if (serviceType === 'PLANNING') return d.planningBudget ?? 0;
  if (serviceType === 'DECOR') return d.decorBudget ?? 0;
  return d.venueBudget ?? 0;
}

function getDealServiceValue(d: Deal, serviceType: TbsServiceBreakdownType): number {
  if (serviceType === 'PLANNING') return d.planningValue ?? 0;
  if (serviceType === 'DECOR') return d.decorValue ?? 0;
  return d.venueValue ?? 0;
}

function sumDealServiceBudgets(
  d: Deal,
  visibleServiceTypes: readonly TbsServiceBreakdownType[] = ALL_TBS_SERVICE_BREAKDOWN_TYPES,
): number {
  return visibleServiceTypes.reduce((total, serviceType) => total + getDealServiceBudget(d, serviceType), 0);
}

function sumDealServiceValues(
  d: Deal,
  visibleServiceTypes: readonly TbsServiceBreakdownType[] = ALL_TBS_SERVICE_BREAKDOWN_TYPES,
): number {
  return visibleServiceTypes.reduce((total, serviceType) => total + getDealServiceValue(d, serviceType), 0);
}

function dealHasAnyServiceBudgetOrValue(d: Deal): boolean {
  return (
    (d.planningBudget ?? 0) !== 0 ||
    (d.planningValue ?? 0) !== 0 ||
    (d.decorBudget ?? 0) !== 0 ||
    (d.decorValue ?? 0) !== 0 ||
    (d.venueBudget ?? 0) !== 0 ||
    (d.venueValue ?? 0) !== 0 ||
    d.planningBudget != null ||
    d.planningValue != null ||
    d.decorBudget != null ||
    d.decorValue != null ||
    d.venueBudget != null ||
    d.venueValue != null
  );
}

/** Omit deal owner on create so backend can use the social-inbound handler pool (round-robin). */
function isSocialInboundRoundRobinLane(source: string | undefined, subSource: string | undefined): boolean {
  return source === 'Direct' && (subSource === 'Instagram' || subSource === 'Whatsapp');
}

/** Minimal User-shaped object for header display when API embeds owner on the deal instead of listing users. */
function buildSyntheticOwnerUser(
  ownerId: number,
  firstName: string,
  lastName: string,
  email = '',
): User {
  return {
    id: ownerId,
    email: email || '',
    firstName: firstName || '',
    lastName: lastName || '',
    role: 'SALES',
    active: true,
    passwordSet: true,
    managerId: null,
    managerName: null,
    createdAt: '',
    lastLoginAt: null,
  };
}

function ownerDisplayUserFromDeal(deal: Deal | null, ownerId: number): User | null {
  if (!deal || deal.ownerId !== ownerId) return null;
  const o = deal.owner;
  if (o && o.id === ownerId) {
    const fn = (o.firstName ?? '').trim();
    const ln = (o.lastName ?? '').trim();
    const disp = (o.displayName ?? '').trim();
    if (fn || ln) {
      return buildSyntheticOwnerUser(ownerId, fn, ln, o.email ?? '');
    }
    if (disp) {
      const idx = disp.indexOf(' ');
      if (idx === -1) return buildSyntheticOwnerUser(ownerId, disp, '', o.email ?? '');
      return buildSyntheticOwnerUser(ownerId, disp.slice(0, idx), disp.slice(idx + 1).trim(), o.email ?? '');
    }
  }
  const loose = deal as unknown as Record<string, unknown>;
  const snakeName = typeof loose.owner_name === 'string' ? loose.owner_name : '';
  const raw = (deal.ownerName ?? snakeName ?? '').trim();
  if (raw) {
    const idx = raw.indexOf(' ');
    if (idx === -1) return buildSyntheticOwnerUser(ownerId, raw, '', '');
    return buildSyntheticOwnerUser(ownerId, raw.slice(0, idx), raw.slice(idx + 1).trim(), '');
  }
  return null;
}

const BRIDE_OWNER_PROMPT_PIPELINE_IDS = new Set([REVAAH_PIPELINE_ID, THE_BRIDE_SIDE_PIPELINE_ID]);

function getDealOwnerIdForPrompt(deal: Deal): number | null {
  const raw = deal.ownerId ?? deal.owner?.id ?? null;
  if (raw == null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeRoleKeyForOwnerPrompt(role: string | null | undefined): string {
  return String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

function isPresalesRoleForOwnerPrompt(role: string | null | undefined): boolean {
  const normalized = normalizeRoleKeyForOwnerPrompt(role);
  return (
    normalized === 'PRESALES' ||
    normalized === 'PRE_SALES' ||
    resolveCanonicalTbsUserRole(role) === 'TBS_PRESALES'
  );
}

function isContactMadeStageNameForOwnerPrompt(stageName: string | null | undefined): boolean {
  const normalized = String(stageName || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  return normalized === 'contactmade';
}

function getUserDisplayLabelForOwner(user: User): string {
  const name = [user.firstName, user.lastName]
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .join(' ');
  return name || user.email || `User #${user.id}`;
}

/** Same rules as Deals.tsx `shouldPromptContactMadeOwnerChange` (Prospect / Contact Made on 58–67). */
function shouldPromptDealOwnerOnStageChange(
  deal: Deal,
  pipeline: Pipeline,
  targetStage: Stage,
  viewerRole: string | null | undefined,
): boolean {
  if (!isPresalesRoleForOwnerPrompt(viewerRole)) return false;
  const movingOntoStage = Number(deal.stageId) !== Number(targetStage.id);
  if (!movingOntoStage) return false;
  if (isBrideStylePresalesPipelineId(pipeline.id) && isProspectStageName(targetStage.name)) {
    return true;
  }
  if (!BRIDE_OWNER_PROMPT_PIPELINE_IDS.has(Number(pipeline.id))) return false;
  if (!isContactMadeStageNameForOwnerPrompt(targetStage.name)) return false;
  return true;
}

export default function DealDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isNewDeal = id === 'new';
  const personIdFromQuery = searchParams.get('personId');
  const [deal, setDeal] = useState<Deal | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [persons, setPersons] = useState<Person[]>([]); // Related persons from deal API response
  const [users, setUsers] = useState<User[]>([]);
  const [allUsersById, setAllUsersById] = useState<Record<number, User>>({});
  const [teams, setTeams] = useState<Team[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedLabelIds, setSelectedLabelIds] = useState<number[]>([]);
  const [originalPipeline, setOriginalPipeline] = useState<Pipeline | null>(null);
  const [divertedDeals, setDivertedDeals] = useState<Deal[]>([]); // Deals that were diverted FROM this deal
  const [loadingDivertedDeals, setLoadingDivertedDeals] = useState(false);
  const [labelsDropdownOpen, setLabelsDropdownOpen] = useState(false);
  const [newLabelModalOpen, setNewLabelModalOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#FFC107');
  const [labelSearchQuery, setLabelSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [stageDurations, setStageDurations] = useState<Record<number, number>>({});
  const [_loadingStageDurations, setLoadingStageDurations] = useState(false);
  const [hoveredStageId, setHoveredStageId] = useState<number | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ top: number; left: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('Activity');
  const [activityModalInitialCategory, setActivityModalInitialCategory] = useState<'Activity' | 'Call' | 'Meeting scheduler'>('Activity');
  const [dealNotes, setDealNotes] = useState('');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [savingDealNotes, setSavingDealNotes] = useState(false);
  const [dealNotesError, setDealNotesError] = useState<string | null>(null);
  const [showErrorToast, setShowErrorToast] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [, setShowSuccessToast] = useState(false);
  const [showMarkAsLostModal, setShowMarkAsLostModal] = useState(false);
  const [showDivertConfirmation, setShowDivertConfirmation] = useState(false);
  const [isDivertModalOpen, setIsDivertModalOpen] = useState(false);
  const [showDealValueModal, setShowDealValueModal] = useState(false);
  const [wonModalEventMappings, setWonModalEventMappings] = useState<Array<{ eventDate: string; eventType: string; team: string }>>([]);
  const [showVenueModal, setShowVenueModal] = useState(false);
  const [rmMeetingScheduledModalState, setRmMeetingScheduledModalState] = useState<{
    dealId: number;
    stageId: number;
  } | null>(null);
  const [prospectOwnerStageChange, setProspectOwnerStageChange] = useState<{
    dealId: number;
    stageId: number;
    ownerId: string;
  } | null>(null);
  const [prospectOwnerId, setProspectOwnerId] = useState('');
  const prospectOwnerIdRef = useRef('');
  const [prospectOwnerConfirming, setProspectOwnerConfirming] = useState(false);
  const [pendingStageChange, setPendingStageChange] = useState<{ dealId: number; stageId: number } | null>(null);
  const pendingStageChangeRef = useRef<{ dealId: number; stageId: number } | null>(null);
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);
  const [showActivityConfirmation, setShowActivityConfirmation] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [_focusedActivities, _setFocusedActivities] = useState<Set<number>>(new Set());
  const [expandAllFocus, setExpandAllFocus] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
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
  const [editingWonAt, setEditingWonAt] = useState(false);
  const [wonAtEditValue, setWonAtEditValue] = useState('');
  const [savingWonAt, setSavingWonAt] = useState(false);
  const [editingLostAt, setEditingLostAt] = useState(false);
  const [lostAtEditValue, setLostAtEditValue] = useState('');
  const [savingLostAt, setSavingLostAt] = useState(false);

  // Won Deal Edit Request modal state
  const [showWonEditRequestModal, setShowWonEditRequestModal] = useState(false);
  const [wonEditReason, setWonEditReason] = useState('');
  const [wonEditForm, setWonEditForm] = useState<{
    name: string;
    value: string;
    organizationId: string;
    pipelineId: string;
    stageId: string;
    source: string;
    subSource: string;
    venue: string;
    city: string;
    phoneNumber: string;
    email: string;
    commissionAmount: string;
    notes: string;
  }>({
    name: '',
    value: '',
    organizationId: '',
    pipelineId: '',
    stageId: '',
    source: '',
    subSource: '',
    venue: '',
    city: '',
    phoneNumber: '',
    email: '',
    commissionAmount: '',
    notes: '',
  });
  const [submittingWonEdit, setSubmittingWonEdit] = useState(false);
  const [wonEditEventRows, setWonEditEventRows] = useState<DealEventTypeByDateMapping[]>([
    { eventDate: '', eventType: '', team: '' },
  ]);
  const [originalWonEditEventRows, setOriginalWonEditEventRows] = useState<DealEventTypeByDateMapping[]>([]);
  const [wonEditLabelIds, setWonEditLabelIds] = useState<number[]>([]);

  // Original values for change tracking
  const [originalSummaryValues, setOriginalSummaryValues] = useState<{
    value: string;
    probability: number | null;
    expectedCloseDate: string | null;
  }>({
    value: '',
    probability: null,
    expectedCloseDate: null,
  });
  const [originalLabelIds, setOriginalLabelIds] = useState<number[]>([]);
  const [originalAssociationValues, setOriginalAssociationValues] = useState<{
    organizationId: number | null;
    pipelineId: number | null;
    stageId: number | null;
    source: string;
    subSource: string;
  }>({
    organizationId: null,
    pipelineId: null,
    stageId: null,
    source: '',
    subSource: '',
  });

  const [originalEventInfoValues, setOriginalEventInfoValues] = useState<{
    eventType: string;
    venue: string;
    eventDate: string;
    eventDates: string[];
    city: string;
  }>({
    eventType: '',
    venue: '',
    eventDate: '',
    eventDates: [],
    city: '',
  });

  // Track unsaved changes for each section
  const [, setSummaryHasChanges] = useState(false);
  const [, setLabelsHasChanges] = useState(false);
  const [, setAssociationsHasChanges] = useState(false);
  const [, setEventInfoHasChanges] = useState(false);

  // Track saving state for each section
  const [, setSavingSummary] = useState(false);
  const [savingLabels, setSavingLabels] = useState(false);
  const [savingAssociations, setSavingAssociations] = useState(false);
  const [savingEventInfo, setSavingEventInfo] = useState(false);
  const [savingName, setSavingName] = useState(false);

  // Collapsible sections state
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [budgetValueExpanded, setBudgetValueExpanded] = useState(true);
  const [associationsExpanded, setAssociationsExpanded] = useState(true);
  const [eventInfoExpanded, setEventInfoExpanded] = useState(true);
  const [additionalInfoExpanded, setAdditionalInfoExpanded] = useState(true);
  const [labelsExpanded, setLabelsExpanded] = useState(true);
  const [overviewExpanded, setOverviewExpanded] = useState(true);
  const [_focusExpanded, _setFocusExpanded] = useState(true);
  const [historyExpanded, setHistoryExpanded] = useState(true);
  const [createdByExpanded, setCreatedByExpanded] = useState(true);
  const [linkedDealExpanded, setLinkedDealExpanded] = useState(true);
  const [relationshipManagerDealsExpanded, setRelationshipManagerDealsExpanded] = useState(true);
  const [editingField, setEditingField] = useState<string | null>(null);
  const [isServicesDropdownOpen, setIsServicesDropdownOpen] = useState(false);
  const servicesDropdownRef = useRef<HTMLDivElement>(null);
  const [eventDatePickerOpen, setEventDatePickerOpen] = useState(false);
  const [_eventDateCalendarMonth, _setEventDateCalendarMonth] = useState(new Date());
  const [isStageDropdownOpen, setIsStageDropdownOpen] = useState(false);
  const stageDropdownRef = useRef<HTMLDivElement>(null);
  const [isOwnerDropdownOpen, setIsOwnerDropdownOpen] = useState(false);
  const [ownerSearchQuery, setOwnerSearchQuery] = useState('');
  const [resolvedOwnerProfile, setResolvedOwnerProfile] = useState<User | null>(null);
  const ownerDropdownRef = useRef<HTMLDivElement>(null);
  const currentUser = getStoredUser();
  const isAdminUser = (currentUser?.role || '').toUpperCase() === 'ADMIN';
  /** Viewer `users.is_tbs_user` — gates Acceltancy-only Qualified activity automation. */
  const [viewerAutomationProfile, setViewerAutomationProfile] = useState<User | null>(null);
  const [viewerAutomationProfileResolved, setViewerAutomationProfileResolved] = useState(false);

  useEffect(() => {
    const uid = currentUser?.userId;
    if (uid == null) {
      setViewerAutomationProfile(null);
      setViewerAutomationProfileResolved(true);
      return;
    }
    let cancelled = false;
    setViewerAutomationProfileResolved(false);
    void usersApi
      .getUserById(uid)
      .then((u) => {
        if (!cancelled) {
          setViewerAutomationProfile(u);
          setViewerAutomationProfileResolved(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setViewerAutomationProfile(null);
          setViewerAutomationProfileResolved(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.userId]);

  const isPresalesUser = useMemo(() => {
    const r = (currentUser?.role || '').toUpperCase();
    return r === 'PRESALES' || r === 'PRE_SALES' || r === 'PRE-SALES';
  }, [currentUser?.role]);

  const transferOwnershipUsers = useMemo(() => {
    const preSalesRoleCodes = ['PRESALES', 'PRE_SALES', 'PRE-SALES'];
    return users.filter((user) => !preSalesRoleCodes.includes((user.role || '').toUpperCase()));
  }, [users]);

  const viewerRoleForStagePrompts = useMemo(
    () => currentUser?.role || viewerAutomationProfile?.role || '',
    [currentUser?.role, viewerAutomationProfile?.role],
  );

  const salesOwnerOptions = useMemo(() => {
    const pipelineRow =
      deal?.pipelineId != null
        ? pipelines.find((pipeline) => pipeline.id === deal.pipelineId) ?? null
        : null;
    const pipelineTeamId = resolvePipelineTeamId(pipelineRow);
    const adminUsers = collectAdminUsersForPipelineTeam(teams, pipelineTeamId);

    return buildBrideProspectOwnerAssignOptions({
      salesUsers: users.filter((user) => user.active !== false && (user.role || '').toUpperCase() === 'SALES'),
      adminUsers,
      allUsersById,
    });
  }, [users, teams, deal?.pipelineId, pipelines, allUsersById]);

  useEffect(() => {
    if (!showActivityConfirmation) return;
    const timer = setTimeout(() => {
      setShowActivityConfirmation(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [showActivityConfirmation]);

  // Form state
  const [formData, setFormData] = useState<{
    name: string;
    value: string;
    status: string;
    personId?: number | null;
    organizationId?: number | null;
    pipelineId?: number | null;
    stageId?: number | null;
    categoryId?: number | null;
    eventType?: string;
    venue?: string;
    phoneNumber?: string;
    email?: string;
    eventDate?: string;
    eventDates?: string[];
    commissionAmount?: string;
    probability?: number | null;
    expectedCloseDate?: string | null;
    source?: string;
    subSource?: string;
    ownerId?: number | null;
    city?: string;
    includePlanning?: boolean;
    includeDecor?: boolean;
    includeVenue?: boolean;
    includeTotal?: boolean;
    planningBudget?: string;
    decorBudget?: string;
    venueBudget?: string;
    planningValue?: string;
    decorValue?: string;
    venueValue?: string;
    totalBudget?: string;
    totalValue?: string;
    planning_refundable_token?: string;
    venue_non_refundable_token?: string;
  }>({
    name: '',
    value: '',
    status: 'IN_PROGRESS',
    personId: null,
    organizationId: null,
    pipelineId: null,
    stageId: null,
    categoryId: null,
    eventType: '',
    venue: '',
    phoneNumber: '',
    email: '',
    eventDate: '',
    eventDates: [],
    commissionAmount: '',
    probability: null,
    expectedCloseDate: null,
    source: '',
    subSource: '',
    ownerId: null,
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
    planning_refundable_token: '',
    venue_non_refundable_token: '',
  });

  // Resolve deal owner for display when they are not in the trimmed `users` list (common for pre-sales).
  useEffect(() => {
    const oid = formData.ownerId;
    if (!oid) {
      setResolvedOwnerProfile(null);
      return;
    }
    if (users.some((u) => u.id === oid)) {
      setResolvedOwnerProfile(null);
      return;
    }
    if (ownerDisplayUserFromDeal(deal, oid)) {
      setResolvedOwnerProfile(null);
      return;
    }
    let cancelled = false;
    void usersApi
      .getUserById(oid)
      .then((u) => {
        if (!cancelled) setResolvedOwnerProfile(u);
      })
      .catch(() => {
        if (!cancelled) setResolvedOwnerProfile(null);
      });
    return () => {
      cancelled = true;
    };
  }, [formData.ownerId, users, deal]);

  useEffect(() => {
    if (isNewDeal) {
      // Handle new deal creation mode
      setLoading(true);
      loadPersonDataForNewDeal();
    } else if (id) {
      // Handle existing deal
      loadDealData(Number(id));
    }
  }, [id, isNewDeal, personIdFromQuery]);

  useEffect(() => {
    loadDropdownData();
  }, []);

  // Load diverted deals (deals that were diverted FROM this deal)
  // NOTE: DISABLED FOR PERFORMANCE - This was calling dealsApi.list() which loads ALL deals
  // To re-enable, backend needs to support filtering by referencedDealId parameter
  // Example: dealsApi.list({ referencedDealId: dealId })
  const loadDivertedDeals = async (_dealId: number) => {
    // DISABLED: Commented out to improve page load performance
    // Loading all deals just to find diverted deals is too slow with many deals
    // TODO: Backend should support filtering by referencedDealId
    /*
    setLoadingDivertedDeals(true);
    try {
      // Fetch all deals and filter for ones that reference this deal
      const response = await dealsApi.list();
      const allDeals = Array.isArray(response) ? response : response.deals;
      const diverted = allDeals.filter((d: Deal) => d.referencedDealId === dealId);
      setDivertedDeals(diverted);
    } catch (error) {
      console.error('Failed to load diverted deals:', error);
      setDivertedDeals([]);
    } finally {
      setLoadingDivertedDeals(false);
    }
    */
    // For now, just set empty array to avoid loading all deals
    setDivertedDeals([]);
    setLoadingDivertedDeals(false);
  };

  // Load stage durations for a deal
  const loadStageDurations = async (dealId: number) => {
    setLoadingStageDurations(true);
    try {
      const durations = await dealsApi.getStageDurations(dealId);
      setStageDurations(durations);
    } catch (error) {
      console.error('Failed to load stage durations:', error);
      // If API doesn't exist yet, use empty object (backend not implemented)
      setStageDurations({});
    } finally {
      setLoadingStageDurations(false);
    }
  };

  // Close stage dropdown, owner dropdown, and services dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (stageDropdownRef.current && !stageDropdownRef.current.contains(event.target as Node)) {
        setIsStageDropdownOpen(false);
      }
      if (ownerDropdownRef.current && !ownerDropdownRef.current.contains(event.target as Node)) {
        setIsOwnerDropdownOpen(false);
        setOwnerSearchQuery('');
      }
      if (servicesDropdownRef.current && !servicesDropdownRef.current.contains(event.target as Node)) {
        setIsServicesDropdownOpen(false);
      }
    };

    if (isStageDropdownOpen || isOwnerDropdownOpen || isServicesDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isStageDropdownOpen, isOwnerDropdownOpen, isServicesDropdownOpen]);

  // Load original pipeline when deal and pipelines are available
  useEffect(() => {
    const loadOriginalPipeline = async () => {
      if (deal?.referencedPipelineId && pipelines.length > 0) {
        // First check if pipeline is already in the pipelines list
        const existingPipeline = pipelines.find(p => p.id === deal.referencedPipelineId);
        if (existingPipeline) {
          setOriginalPipeline(existingPipeline);
        } else {
          // If not found, fetch it from API
          try {
            const originalPipelineData = await pipelinesApi.get(deal.referencedPipelineId);
            setOriginalPipeline(originalPipelineData);
          } catch (error) {
            console.error('Failed to load original pipeline:', error);
            setOriginalPipeline(null);
          }
        }
      } else if (!deal?.referencedPipelineId) {
        setOriginalPipeline(null);
      }
    };

    loadOriginalPipeline();
  }, [deal?.referencedPipelineId, pipelines]);

  // Load person data when creating new deal from person
  const loadPersonDataForNewDeal = async () => {
    if (!personIdFromQuery) {
      // No person data to load, just set loading to false
      setLoading(false);
      return;
    }

    try {
      const personId = Number(personIdFromQuery);
      const personData = await personsApi.get(personId);
      setPerson(personData);

      // Pre-fill form with person data
      // IMPORTANT: Deal organization is separate from person organization
      // Do NOT use person's organizationId - let user choose deal's organization independently
      setFormData({
        name: personData.name || '',
        value: '',
        status: 'IN_PROGRESS',
        personId: personId,
        organizationId: null, // Deal organization is independent - start with null, not person's organization
        pipelineId: null,
        stageId: null,
        categoryId: null,
        eventType: '',
        venue: '',
        phoneNumber: personData.phone || '',
        email: personData.email || '',
        eventDate: '',
        eventDates: [],
        commissionAmount: '',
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
        planning_refundable_token: '',
        venue_non_refundable_token: '',
      });
      setLoading(false);
    } catch (error) {
      console.error('Failed to load person data:', error);
      if ((error as any)?.response?.status === 401) {
        clearAuthSession();
        navigate('/login', { replace: true });
      }
      setLoading(false);
    }
  };

  const loadDropdownData = async () => {
    try {
      // REMOVED: personsApi.list() - persons are now included in the deal API response
      // Only load dropdown data that's not included in deal response
      const [orgs, pipelineData, usersData, teamsData, labelsData] = await Promise.allSettled([
        organizationsApi.list(),
        pipelinesApi.list({ includeStages: true }),
        usersApi.list(),
        teamsApi.list(),
        labelsApi.list(),
      ]);
      
      if (orgs.status === 'fulfilled') {
        setOrganizations(orgs.value);
      }
      if (pipelineData.status === 'fulfilled') {
        setPipelines(pipelineData.value);
      }
      // Persons are set from deal API response in loadDealData()
      if (usersData.status === 'fulfilled') {
        const usersById = usersData.value.reduce<Record<number, User>>((acc, user) => {
          acc[user.id] = user;
          return acc;
        }, {});
        setAllUsersById(usersById);
        // Filter users to only include SALES and PRESALES roles
        const salesAndPresalesUsers = usersData.value.filter(user => 
          user.role === 'SALES' || user.role === 'PRESALES'
        );
        setUsers(salesAndPresalesUsers);
      }
      if (teamsData.status === 'fulfilled') {
        setTeams(teamsData.value);
      }
      if (labelsData.status === 'fulfilled') {
        setLabels(labelsData.value);
        console.log('Labels loaded:', labelsData.value);
      } else {
        console.error('Failed to load labels:', labelsData.reason);
        setLabels([]);
      }
    } catch (error) {
      console.error('Failed to load dropdown data:', error);
    }
  };

  const loadDealData = async (dealId: number) => {
    setLoading(true);
    try {
      // NEW: Single API call returns deal with related persons and activities
      const dealDetailResponse = await dealsApi.get(dealId);
      const dealData = dealDetailResponse.deal;
      const relatedPersons = dealDetailResponse.persons || [];
      const relatedActivities = dealDetailResponse.activities || [];
      
      setDeal(dealData);
      setDealNotes(dealData.notes || '');
      
      // Set persons from the deal response (related persons for this deal)
      setPersons(relatedPersons);
      
      // Set activities from the response (already filtered by deal)
      // Sort by date descending (newest first)
      const sortedActivities = [...relatedActivities].sort((a, b) => {
        const dateA = a.dateTime ? new Date(a.dateTime).getTime() : (a.date ? new Date(a.date).getTime() : 0);
        const dateB = b.dateTime ? new Date(b.dateTime).getTime() : (b.date ? new Date(b.date).getTime() : 0);
        return dateB - dateA;
      });
      setActivities(sortedActivities);
      setLoadingActivities(false);
      
      // Set person from related persons (use the person with matching personId, or first person)
      let personEmail = '';
      let personPhone = '';
      if (dealData.personId && relatedPersons.length > 0) {
        // Find the person that matches the deal's personId
        const dealPerson = relatedPersons.find(p => p.id === dealData.personId) || relatedPersons[0];
        setPerson(dealPerson);
        personEmail = dealPerson.email || '';
        personPhone = dealPerson.phone || '';
      } else if (relatedPersons.length > 0) {
        // If no personId but we have persons, use the first one
        setPerson(relatedPersons[0]);
        personEmail = relatedPersons[0].email || '';
        personPhone = relatedPersons[0].phone || '';
      } else {
        setPerson(null);
      }
      
      // Add to recently viewed
      addToRecentlyViewed({
        type: 'deal',
        id: dealData.id,
        title: dealData.name,
        subtitle: dealData.personId ? `Person ID: ${dealData.personId}` : 'No person',
        status: dealData.status,
        value: dealData.value || undefined,
      });
      
      console.log('Loaded deal data:', dealData);
      console.log('Deal source:', dealData.source);
      console.log('Deal subSource:', dealData.subSource);
      console.log('Related persons:', relatedPersons.length);
      console.log('Related activities:', relatedActivities.length);
      
      // Load stage durations
      await loadStageDurations(dealId);

      // Load diverted deals (deals that were diverted FROM this deal)
      await loadDivertedDeals(dealId);

      // Original pipeline will be loaded in useEffect when pipelines are available

      // Load organization owner if organizationId exists
      let defaultOwnerId: number | null = dealData.ownerId || null;
      if (
        dealData.organizationId &&
        !defaultOwnerId &&
        !isSocialInboundRoundRobinLane(dealData.source ?? '', dealData.subSource ?? '')
      ) {
        try {
          const orgData = await organizationsApi.get(dealData.organizationId);
          if (orgData.owner?.id) {
            defaultOwnerId = orgData.owner.id;
          }
        } catch (error) {
          console.error('Failed to load organization data:', error);
        }
      }

      // Pre-fill form with deal data
      // Always use the deal's organizationId, not the person's organizationId
      setFormData({
        name: dealData.name || '',
        value: dealData.value?.toString() || '',
        status: dealData.status || 'IN_PROGRESS',
        personId: dealData.personId || null,
        organizationId: dealData.organizationId || null, // Use deal's organizationId, not person's
        pipelineId: dealData.pipelineId || null,
        stageId: dealData.stageId || null,
        categoryId: typeof dealData.categoryId === 'number' ? dealData.categoryId : (typeof dealData.categoryId === 'string' ? Number(dealData.categoryId) || null : null),
        eventType: dealData.eventType || '',
        venue: dealData.venue || '',
        phoneNumber: dealData.phoneNumber || personPhone || '',
        email: dealData.email || personEmail || '',
        eventDate: dealData.eventDate ? formatDateForInput(dealData.eventDate) : '',
        eventDates: getAllEventDates(dealData),
        commissionAmount: dealData.commissionAmount?.toString() || '',
        source: dealData.source || '',
        subSource: dealData.subSource || '',
        ownerId: defaultOwnerId,
        city: dealData.city || '',
        probability: dealData.probability ?? null,
        expectedCloseDate: dealData.expectedCloseDate || null,
        includePlanning: dealData.planningBudget != null || dealData.planningValue != null,
        includeDecor: dealData.decorBudget != null || dealData.decorValue != null,
        includeVenue: dealData.venueBudget != null || dealData.venueValue != null,
        includeTotal: dealData.totalBudget != null || dealData.totalValue != null,
        planningBudget: dealData.planningBudget != null ? String(dealData.planningBudget) : '',
        decorBudget: dealData.decorBudget != null ? String(dealData.decorBudget) : '',
        venueBudget: dealData.venueBudget != null ? String(dealData.venueBudget) : '',
        planningValue: dealData.planningValue != null ? String(dealData.planningValue) : '',
        decorValue: dealData.decorValue != null ? String(dealData.decorValue) : '',
        venueValue: dealData.venueValue != null ? String(dealData.venueValue) : '',
        totalBudget: dealData.totalBudget != null ? String(dealData.totalBudget) : '',
        totalValue: dealData.totalValue != null ? String(dealData.totalValue) : '',
        planning_refundable_token: dealData.planningRefundableToken != null
          ? String(dealData.planningRefundableToken)
          : (dealData.planning_refundable_token != null ? String(dealData.planning_refundable_token) : ''),
        venue_non_refundable_token: dealData.venueNonRefundableToken != null
          ? String(dealData.venueNonRefundableToken)
          : (dealData.venue_non_refundable_token != null ? String(dealData.venue_non_refundable_token) : ''),
      });
      
      // Set selected label IDs from deal.labels, deal.labelIds, or legacy deal.label/deal.labelId
      console.log('=== DEAL LABEL DATA ===');
      console.log('Full deal data:', dealData);
      console.log('Deal labels (array):', dealData.labels); 
      console.log('Deal labelIds (array):', dealData.labelIds); 
      console.log('Deal label (legacy object):', dealData.label); 
      console.log('Deal labelId (legacy number):', dealData.labelId);
      console.log('Available labels from API:', labels);
      // Handle multiple label formats from backend
      let loadedLabelIds: number[] = [];
      
      if (dealData.labelIds && Array.isArray(dealData.labelIds) && dealData.labelIds.length > 0) {
        console.log('Setting selectedLabelIds from deal.labelIds:', dealData.labelIds);
        loadedLabelIds = dealData.labelIds;
      } else if (dealData.labels && Array.isArray(dealData.labels) && dealData.labels.length > 0) {
        console.log('Setting selectedLabelIds from deal.labels:', dealData.labels.map(l => l.id));
        loadedLabelIds = dealData.labels.map(l => l.id).filter((id): id is number => id !== undefined && id !== null);
      } else if (dealData.label && typeof dealData.label === 'object' && 'id' in dealData.label) {
        console.log('Setting selectedLabelIds from legacy deal.label.id:', dealData.label.id);
        loadedLabelIds = [dealData.label.id];
      } else if (dealData.labelId) {
        console.log('Setting selectedLabelIds from legacy deal.labelId:', dealData.labelId);
        loadedLabelIds = [dealData.labelId];
      } else if (typeof (dealData as { label?: unknown }).label === 'string') {
        // Backend may return label as name (e.g. when PATCH with label: "Bridal Makeup")
        const labelName = String((dealData as unknown as { label?: string }).label || '').trim();
        if (labelName) {
          let list = labels;
          if (list.length === 0) {
            try {
              list = await labelsApi.list();
              setLabels(list);
            } catch (e) {
              console.warn('Could not fetch labels for name resolution', e);
            }
          }
          const found = list.find(l => l.name && l.name.toLowerCase() === labelName.toLowerCase());
          if (found) {
            console.log('Setting selectedLabelIds from deal.label (string) resolved by name:', found.id);
            loadedLabelIds = [found.id];
          }
        }
      } else {
        console.log('No labels found in deal data');
        loadedLabelIds = [];
      }
      
      console.log('Final loaded label IDs:', loadedLabelIds);
      setSelectedLabelIds(loadedLabelIds);

      // Set original values for change tracking
      setOriginalSummaryValues({
        value: dealData.value?.toString() || '',
        probability: dealData.probability ?? null,
        expectedCloseDate: dealData.expectedCloseDate || null,
      });
      setOriginalLabelIds(loadedLabelIds);
      setOriginalAssociationValues({
        organizationId: dealData.organizationId || null,
        pipelineId: dealData.pipelineId || null,
        stageId: dealData.stageId || null,
        source: dealData.source || '',
        subSource: dealData.subSource || '',
      });
      setOriginalEventInfoValues({
        eventType: dealData.eventType || '',
        venue: dealData.venue || '',
        eventDate: dealData.eventDate ? formatDateForInput(dealData.eventDate) : '',
        eventDates: getAllEventDates(dealData),
        city: dealData.city || '',
      });
    } catch (error) {
      console.error('Failed to load deal:', error);
      if ((error as any)?.response?.status === 401) {
        clearAuthSession();
        navigate('/login', { replace: true });
      }
    } finally {
      setLoading(false);
    }
  };

  const formatDateForInput = (dateStr: string): string => {
    if (dateStr.includes('/')) {
      const [d, m, y] = dateStr.split('/');
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return dateStr.split('T')[0];
  };

  const formatDateForDisplay = (dateStr: string): string => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    // Format: "Feb 18, 2026" (Month Day, Year)
    return date.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'short', 
      day: 'numeric' 
    });
  };

  const formatDateTimeForDisplay = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    return date.toLocaleString('en-US', { 
      year: 'numeric', 
      month: 'short', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  };

  const formatCurrency = (value: number | null | undefined): string => {
    if (value === null || value === undefined) return '₹0.00';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(value);
  };

  // Cross-pipeline sibling embedded on GET /api/deals/{id} as deal.crossPipelineSibling.
  const crossPipelineSibling = deal?.crossPipelineSibling;
  const crossPipelineSiblingReady = deal != null && crossPipelineSibling !== undefined;
  const showCrossPipelineMissingCaption = deal
    ? shouldShowCrossPipelineMissingCaption(deal.pipelineId, deal.personId)
    : false;
  const crossPipelinePipelineLabel =
    crossPipelineSibling != null ? formatCrossPipelinePipelineLabel(crossPipelineSibling) : null;
  const crossPipelineStageLabel =
    crossPipelineSibling != null ? formatCrossPipelineStageLabel(crossPipelineSibling) : null;
  const crossPipelineOwnerLabel =
    crossPipelineSibling != null ? formatCrossPipelineOwnerLabel(crossPipelineSibling) : null;

  // Calculate deal age in days
  const calculateDealAge = (createdAt: string): number => {
    const created = new Date(createdAt);
    const now = new Date();
    const diffTime = now.getTime() - created.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  // Format deal age
  const formatDealAge = (days: number): string => {
    if (days < 1) return '< 1 day';
    if (days === 1) return '1 day';
    return `${days} days`;
  };

  // Calculate inactive days (when deal stays in any stage more than one day)
  // This means if the deal hasn't been updated in more than 1 day, it's inactive
  const calculateInactiveDays = (updatedAt: string | null | undefined, createdAt: string): number => {
    const lastUpdate = updatedAt ? new Date(updatedAt) : new Date(createdAt);
    const now = new Date();
    const diffTime = now.getTime() - lastUpdate.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    // Only count as inactive if more than 1 day
    return diffDays > 1 ? diffDays - 1 : 0;
  };

  // Calculate average time to Won (placeholder - would ideally come from backend)
  const getAvgTimeToWon = (): number => {
    // This is a placeholder. In a real app, this would be calculated from all won deals
    // For now, return a default value
    return 28; // days
  };

  // Reload activities and persons from deal API response
  // This is called after activity updates to refresh the list
  const reloadActivities = async (dealId: number) => {
    try {
      const dealDetailResponse = await dealsApi.get(dealId);
      const relatedActivities = dealDetailResponse.activities || [];
      const relatedPersons = dealDetailResponse.persons || [];
      const updatedDeal = dealDetailResponse.deal;
      
      // Update persons from response (in case person data changed)
      setPersons(relatedPersons);
      setDeal(updatedDeal);
      setDealNotes(updatedDeal.notes || '');
      
      // Sort activities by date descending (newest first)
      const sortedActivities = [...relatedActivities].sort((a, b) => {
        const dateA = a.dateTime ? new Date(a.dateTime).getTime() : (a.date ? new Date(a.date).getTime() : 0);
        const dateB = b.dateTime ? new Date(b.dateTime).getTime() : (b.date ? new Date(b.date).getTime() : 0);
        return dateB - dateA;
      });
      setActivities(sortedActivities);
      
      // Also update person if it changed
      if (deal?.personId && relatedPersons.length > 0) {
        const dealPerson = relatedPersons.find(p => p.id === deal.personId);
        if (dealPerson) {
          setPerson(dealPerson);
        }
      }
    } catch (error) {
      console.error('Failed to reload activities:', error);
    }
  };

  const ensureBridesideProspectMakeFirstCallActivity = useCallback(
    async (row: Deal, assignedUserId: number, assignedUserDisplayName: string) => {
      if (!isBrideStylePresalesPipelineId(row.pipelineId) || row.createdBy === 'BOT') return;

      const personFor = row.personId ? persons.find((p) => p.id === row.personId) : undefined;
      const organization = organizations.find((o) => o.id === row.organizationId);

      const resolvedPersonPhone = resolvePersonContactPhone(personFor);
      const resolvedDealPhone = resolveDealContactPhone(row);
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
        const forDeal = (existingResponse.content || []).filter((a) => a.dealId === row.id);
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
        personId: row.personId || null,
        dealId: row.id,
        organizationId: row.organizationId || null,
        organization: organization?.name || null,
        phone: phoneForActivity,
        instagramId: personFor?.instagramId ?? null,
      });

      if (id && id !== 'new') {
        await reloadActivities(Number(id));
      }
    },
    [persons, organizations, id],
  );

  const openProspectOwnerPrompt = useCallback((row: Deal, stageId: number) => {
    const ownerId = getDealOwnerIdForPrompt(row);
    const ownerIdText = ownerId != null ? String(ownerId) : '';
    prospectOwnerIdRef.current = ownerIdText;
    setProspectOwnerId(ownerIdText);
    setProspectOwnerStageChange({ dealId: row.id, stageId, ownerId: ownerIdText });
    setIsStageDropdownOpen(false);
  }, []);

  // Parse date string (handles dd/MM/yyyy and ISO formats)
  const parseActivityDate = (dateStr: string | null | undefined): Date | null => {
    if (!dateStr) return null;
    
    // Try parsing dd/MM/yyyy format
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/');
      if (parts.length === 3) {
        const [dd, mm, yyyy] = parts.map(Number);
        const date = new Date(yyyy, mm - 1, dd);
        if (!isNaN(date.getTime())) return date;
      }
    }
    
    // Try ISO format
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) return date;
    
    return null;
  };

  // Format date for display
  const formatActivityDate = (dateStr: string | null | undefined): string => {
    const date = parseActivityDate(dateStr);
    if (!date) return dateStr || '';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  // Check if activity is today
  const isToday = (dateStr: string | null | undefined): boolean => {
    const date = parseActivityDate(dateStr);
    if (!date) return false;
    const today = new Date();
    return date.toDateString() === today.toDateString();
  };

  // Check if activity is in the past
  const isPast = (dateStr: string | null | undefined): boolean => {
    const date = parseActivityDate(dateStr);
    if (!date) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    date.setHours(0, 0, 0, 0);
    return date < today;
  };

  // Get activity color class based on date
  const getActivityColorClass = (activity: Activity): string => {
    const dateStr = activity.date || activity.dueDate;
    if (isToday(dateStr)) return 'deal-activity-today';
    if (isPast(dateStr)) return 'deal-activity-past';
    return 'deal-activity-future';
  };

  // Helper function to normalize category label
  const normalizeCategoryLabel = (cat?: string | null): 'Activity' | 'Call' | 'Meeting scheduler' => {
    if (!cat) return 'Activity';
    if (cat === 'CALL') return 'Call';
    if (cat === 'MEETING_SCHEDULER') return 'Meeting scheduler';
    return 'Activity';
  };

  // Helper function to parse time string to minutes
  const parseTimeToMinutes = (time?: string | null): number | null => {
    if (!time) return null;
    const [hoursStr, minutesStr] = time.split(':');
    const hours = Number(hoursStr);
    const minutes = Number(minutesStr);
    if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
    return hours * 60 + minutes;
  };

  const formatActivityStartTime = (timeStr: string | null | undefined): string | null => {
    const minutes = parseTimeToMinutes(timeStr);
    if (minutes === null) return null;
    const date = new Date();
    date.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  };

  // Helper function to parse duration input to minutes
  const parseDurationInputToMinutes = (value: string): number | null => {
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
  };

  // Helper function to format minutes to HH:MM
  const formatMinutesToHHMM = (minutes: number): string => {
    const safeMinutes = Math.max(0, minutes);
    const hours = Math.floor(safeMinutes / 60);
    const remainingMinutes = safeMinutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(remainingMinutes).padStart(2, '0')}`;
  };

  const handleSaveDealNotes = async () => {
    if (!deal || !id || isNewDeal) return;
    const trimmed = dealNotes.trim();
    // If nothing changed, just exit edit mode
    if ((deal.notes || '').trim() === trimmed) {
      setIsEditingNotes(false);
      setDealNotesError(null);
      return;
    }
    setSavingDealNotes(true);
    setDealNotesError(null);
    try {
      // Send PATCH with only the notes field as per contract
      const updated = await dealsApi.update(deal.id, { notes: trimmed || null });
      setDeal(updated);
      setDealNotes(updated.notes || '');
      setIsEditingNotes(false);
    } catch (error: any) {
      console.error('Failed to save deal notes:', error);
      setDealNotesError(
        error?.response?.data?.message || error?.message || 'Failed to save notes. Please try again.',
      );
    } finally {
      setSavingDealNotes(false);
    }
  };

  // Handle pending attachment input
  const handlePendingAttachmentInput = (files?: FileList | null) => {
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
  };

  // Handle pending done cancel
  const handlePendingDoneCancel = () => {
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
  };

  // Handle pending done confirm
  const handlePendingDoneConfirm = async () => {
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
      if (updatedActivity && id) {
        await reloadActivities(Number(id));
      }
      
      const durationDisplay = duration.includes(':')
        ? duration
        : formatMinutesToHHMM(durationMinutes);
      setDurationEntries((prev) => ({ ...prev, [pendingDoneActivity.id]: durationDisplay }));
      await completeToggleDone(pendingDoneActivity.id, pendingDoneValue, durationMinutes);
      handlePendingDoneCancel();
    } catch (error: any) {
      console.error('Failed to save call duration:', error);
      alert(
        `Failed to save call duration: ${
          error?.response?.data?.message || error?.message || 'Unknown error'
        }`,
      );
      setPendingUploading(false);
    }
  };

  // Complete toggle done (without modal)
  // Also open the ActivityModal when marking as done so a follow-up can be scheduled immediately
  const completeToggleDone = async (activityId: number, done: boolean, durationMinutes?: number) => {
    try {
      await activitiesApi.markDone(activityId, done, durationMinutes);
      // Reload activities to get updated status
      if (id) {
        await reloadActivities(Number(id));
      }
      // When marking as done, it will automatically move to History
      // When marking as undone, it will automatically move to Focus
      // The getFocusActivities and getHistoryActivities functions handle this based on done status
      setOpenMenuId(null); // Close menu after action
      
      // When marking as done from Deal Detail, open the ActivityModal so
      // the user can schedule a follow‑up activity immediately.
      if (done) {
        const sourceActivity = activities.find(a => a.id === activityId);
        const followUpCategory: 'Activity' | 'Call' | 'Meeting scheduler' =
          sourceActivity ? normalizeCategoryLabel(sourceActivity.category) : 'Activity';
        setActivityModalInitialCategory(followUpCategory);
        setEditingActivity(null);
        setIsActivityModalOpen(true);
      }
    } catch (error) {
      console.error('Failed to update activity:', error);
      alert('Failed to update activity');
    }
  };

  // Open screenshot viewer
  const openScreenshotViewer = (activity: Activity) => {
    if (activity.attachmentUrl) {
      setScreenshotViewerActivity(activity);
      setScreenshotViewerImageUrl(activity.attachmentUrl);
      setScreenshotReplacementFile(null);
      setScreenshotReplacementPreview(null);
    }
  };

  // Close screenshot viewer
  const closeScreenshotViewer = () => {
    // Clean up preview URL if it exists
    if (screenshotReplacementPreview && screenshotReplacementPreview.startsWith('blob:')) {
      URL.revokeObjectURL(screenshotReplacementPreview);
    }
    setScreenshotViewerActivity(null);
    setScreenshotViewerImageUrl(null);
    setScreenshotReplacementFile(null);
    setScreenshotReplacementPreview(null);
    setScreenshotReplacing(false);
  };

  // Handle screenshot replacement file input
  const handleScreenshotReplacementInput = (files?: FileList | null) => {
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
  };

  // Handle screenshot replacement
  const handleScreenshotReplacement = async () => {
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
      if (id) {
        await reloadActivities(Number(id));
      }
      alert('Screenshot replaced successfully!');
    } catch (error: any) {
      console.error('Failed to replace screenshot:', error);
      alert(`Failed to replace screenshot: ${error?.message || 'Unknown error'}`);
    } finally {
      setScreenshotReplacing(false);
    }
  };

  // Mark activity as done and move to history (or undo and move back to focus)
  const markActivityDone = async (activityId: number, done: boolean, clickPosition?: { top: number; left: number }) => {
    const activity = activities.find(a => a.id === activityId);
    if (!activity) {
      await completeToggleDone(activityId, done);
      return;
    }

    // Check if it's a call activity being marked as done
    const category = normalizeCategoryLabel(activity.category);
    if (category === 'Call' && done) {
      setPendingDoneActivity(activity);
      setPendingDoneValue(done);
      setPendingDurationValue(durationEntries[activity.id] ?? '');
      setPendingNoteValue(activity.notes || '');
      setPendingAttachmentFile(null);
      // If activity already has an attachment URL, use it as preview
      setPendingAttachmentPreview(activity.attachmentUrl || null);
      setPendingDialogPosition(clickPosition || null);
      setOpenMenuId(null); // Close menu when modal opens
      return;
    }
    
    await completeToggleDone(activityId, done);
  };

  // Delete activity
  const handleDeleteActivity = async (activityId: number) => {
    if (!confirm('Are you sure you want to delete this activity?')) {
      return;
    }
    try {
      await activitiesApi.delete(activityId);
      // Reload activities after deletion
      if (id) {
        await reloadActivities(Number(id));
      }
      setOpenMenuId(null); // Close menu after deletion
    } catch (error) {
      console.error('Failed to delete activity:', error);
      alert('Failed to delete activity');
    }
  };

  // Handle menu click
  const handleMenuClick = (e: React.MouseEvent, activityId: number) => {
    e.stopPropagation();
    setOpenMenuId(openMenuId === activityId ? null : activityId);
  };

  // Close menu when clicking outside
  useEffect(() => {
    if (openMenuId === null) return;
    
    const handleClickOutside = () => {
      setOpenMenuId(null);
    };
    
    // Use setTimeout to avoid immediate closure when clicking the menu button
    setTimeout(() => {
      document.addEventListener('click', handleClickOutside);
    }, 0);
    
    return () => {
      document.removeEventListener('click', handleClickOutside);
    };
  }, [openMenuId]);

  // Get activities for Focus section (only activities that are NOT done)
  const getFocusActivities = (): Activity[] => {
    return activities.filter((activity) => {
      // Only show activities that are NOT done
      // These are future activities or activities that haven't been completed yet
      return !activity.done;
    });
  };

  // Get activities for History section (only activities that ARE done, sorted by date)
  const getHistoryActivities = (): Activity[] => {
    return activities
      .filter((activity) => activity.done) // Only show done activities
      .sort((a, b) => {
        const dateA = new Date(a.date || a.dueDate || a.createdAt || '');
        const dateB = new Date(b.date || b.dueDate || b.createdAt || '');
        return dateB.getTime() - dateA.getTime();
      });
  };

  // Check if deal has incomplete activities (for Qualified stage validation)
  const checkIncompleteActivities = async (deal: Deal): Promise<boolean> => {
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
      // Get all activities - we'll filter by dealId in the response
      const activitiesResponse = await activitiesApi.list({ page: 0, size: 100 });
      const allActivities = activitiesResponse.content || [];
      // Filter activities for this deal
      const dealActivities = allActivities.filter(activity => activity.dealId === deal.id);

      // Check for the required activities
      const requiredActivities = ['Make first call', 'Send Quotes'];
      const incompleteActivities = dealActivities.filter(activity => 
        requiredActivities.includes(activity.subject || '') && !activity.done
      );

      return incompleteActivities.length > 0;
    } catch (err) {
      console.error(`Failed to check activities for deal ${deal.id}:`, err);
      // If we can't check, allow the operation (fail open)
      return false;
    }
  };

  // Function to get team manager from pipeline
  const getTeamManagerFromPipeline = (pipeline: Pipeline): number | null => {
    const pipelineTeamId = pipeline.teamId ?? pipeline.team?.id ?? null;
    if (!pipelineTeamId) return null;
    
    // Find the team in the teams list
    const team = teams.find(t => t.id === pipelineTeamId);
    if (!team || !team.manager) return null;
    
    return team.manager.id;
  };

  const isTbsPipeline = (pipeline: Pipeline | null | undefined): boolean => {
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
  };

  const getTbsPipelineAssociatedUserId = (pipeline: Pipeline | null | undefined): number | undefined => {
    if (!pipeline?.id) return undefined;

    const matchedUser = Object.values(allUsersById).find((user) => {
      const roleUpper = (user.role || '').toUpperCase();
      const isTbsUser = user.isTbsUser === true || roleUpper.startsWith('TBS_');
      return isTbsUser && Number(user.tbsDefaultPipelineId) === Number(pipeline.id);
    });

    return matchedUser?.id;
  };

  // Function to create activities when deal is moved to Qualified stage
  const createQualifiedStageActivities = async (deal: Deal) => {
    console.log(`[createQualifiedStageActivities] Called for deal ${deal.id}`);

    if (
      !shouldApplyAccelDealStageAutomation(viewerAutomationProfile, {
        profileResolved: viewerAutomationProfileResolved,
        sessionRole: currentUser?.role ?? null,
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
    
    // Helper function to fetch user by ID if not in local array
    const getUserById = async (userId: number): Promise<User | null> => {
      // First try local users array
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
      const assignedUser = await getUserById(teamManagerId);
      if (assignedUser) {
        // Construct full name from firstName and lastName
        const firstName = (assignedUser.firstName || '').trim();
        const lastName = (assignedUser.lastName || '').trim();
        assignedUserName = [firstName, lastName].filter(Boolean).join(' ') || assignedUser.email || 'Unassigned';
        assignedUserId = assignedUser.id;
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
        const firstName = (dealOwner.firstName || '').trim();
        const lastName = (dealOwner.lastName || '').trim();
        assignedUserName = [firstName, lastName].filter(Boolean).join(' ') || dealOwner.email || 'Unassigned';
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
          const firstName = (orgOwner.firstName || '').trim();
          const lastName = (orgOwner.lastName || '').trim();
          assignedUserName = [firstName, lastName].filter(Boolean).join(' ') || orgOwner.email || 'Unassigned';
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

    // Get person and organization for activity details
    // First check if we have the person from the deal response (person state)
    let personForActivity: Person | null = null;
    if (deal.personId) {
      // Use person from deal response if it matches
      if (person && person.id === deal.personId) {
        personForActivity = person;
      } else {
        // Fallback to dropdown persons list
        personForActivity = persons.find(p => p.id === deal.personId) || null;
        // If still not found and we have personId, try to get from personsApi (for new deals or edge cases)
        if (!personForActivity && deal.personId) {
          try {
            const personData = await personsApi.get(deal.personId);
            personForActivity = personData;
            console.log(`[createQualifiedStageActivities] Fetched person from API:`, { id: personForActivity.id, name: personForActivity.name, phone: personForActivity.phone });
          } catch (err) {
            console.warn(`[createQualifiedStageActivities] Failed to fetch person ${deal.personId} from API:`, err);
          }
        }
      }
    }
    console.log(`[createQualifiedStageActivities] Person for deal ${deal.id}:`, personForActivity ? { id: personForActivity.id, name: personForActivity.name, phone: personForActivity.phone } : 'not found');
    const organization = organizations.find(o => o.id === deal.organizationId);
    console.log(`[createQualifiedStageActivities] Organization for deal ${deal.id}:`, organization ? { id: organization.id, name: organization.name } : 'not found');

    // Check if activities already exist
    // Use activities from deal response instead of fetching all activities
    let dealActivities: Activity[] = activities.filter(a => a.dealId === deal.id);
    // If no activities found in state, try fetching (fallback for edge cases)
    if (dealActivities.length === 0) {
      try {
        const activitiesResponse = await activitiesApi.list({ page: 0, size: 100 });
        const allActivities = activitiesResponse.content || [];
        dealActivities = allActivities.filter(activity => activity.dealId === deal.id);
      } catch (checkErr) {
        console.warn(`[createQualifiedStageActivities] Failed to check existing activities, proceeding with creation:`, checkErr);
        dealActivities = [];
      }
    }
    
    if (dealActivities.length > 0) {
      const hasMakeFirstCall = dealActivities.some(a => a.subject === 'Make first call');
      const hasSendQuotes = dealActivities.some(a => a.subject === 'Send Quotes');
      
      if (hasMakeFirstCall && hasSendQuotes) {
        console.log(`[createQualifiedStageActivities] Activities already exist for deal ${deal.id}, skipping creation`);
        return;
      }
      console.log(`[createQualifiedStageActivities] Existing activities check: Make first call=${hasMakeFirstCall}, Send Quotes=${hasSendQuotes}`);
    }

    const personPhone = resolvePersonContactPhone(personForActivity);
    const dealPhone = resolveDealContactPhone(deal);
    const contactPhone = personPhone || dealPhone;

    // Create activities when we have a usable phone on the person or the deal row
    if (contactPhone) {
      const today = new Date();
      const day = String(today.getDate()).padStart(2, '0');
      const month = String(today.getMonth() + 1).padStart(2, '0');
      const year = today.getFullYear();
      const todayStr = `${day}/${month}/${year}`;

      // Create "Make first call" activity
      if (!dealActivities.some(a => a.subject === 'Make first call')) {
        console.log(`[createQualifiedStageActivities] Creating "Make first call" activity for deal ${deal.id}`);
        await activitiesApi.create({
          subject: 'Make first call',
          category: 'Call',
          dealId: deal.id,
          personId: deal.personId || null,
          organizationId: deal.organizationId || null,
          organization: organization?.name || null,
          assignedUser: assignedUserName,
          assignedUserId: assignedUserId || undefined,
          date: todayStr,
          dueDate: todayStr,
        });
      }

      // Create "Send Quotes" activity
      if (!dealActivities.some(a => a.subject === 'Send Quotes')) {
        console.log(`[createQualifiedStageActivities] Creating "Send Quotes" activity for deal ${deal.id}`);
        await activitiesApi.create({
          subject: 'Send Quotes',
          category: 'Activity',
          dealId: deal.id,
          personId: deal.personId || null,
          organizationId: deal.organizationId || null,
          organization: organization?.name || null,
          assignedUser: assignedUserName,
          assignedUserId: assignedUserId || undefined,
          date: todayStr,
          dueDate: todayStr,
        });
      }
    } else {
      console.warn(
        `[createQualifiedStageActivities] No phone on linked person or deal row for deal ${deal.id}, skipping activity creation`,
      );
    }
  };

  const handleProspectOwnerConfirm = useCallback(async () => {
    if (!prospectOwnerStageChange || !deal || deal.id !== prospectOwnerStageChange.dealId) return;
    const { dealId, stageId } = prospectOwnerStageChange;
    const pipelineRow = pipelines.find((p) => p.id === deal.pipelineId);
    const targetStageForMessage = pipelineRow?.stages.find((s) => s.id === stageId);
    const targetStageMoveLabel = targetStageForMessage?.name?.trim() || 'this stage';

    const selectedOwnerIdText =
      prospectOwnerIdRef.current || prospectOwnerStageChange.ownerId || prospectOwnerId;
    const ownerId = Number(selectedOwnerIdText);
    if (!Number.isFinite(ownerId) || ownerId <= 0) {
      setErrorMessage(`Please select a sales owner before moving this deal to ${targetStageMoveLabel}.`);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
      return;
    }

    setProspectOwnerConfirming(true);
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
      if (getDealOwnerIdForPrompt(movedDeal) !== ownerId) {
        const ownerUpdatedDeal = await dealsApi.update(dealId, { ownerId });
        persistedDeal = { ...movedDeal, ...ownerUpdatedDeal };
      }
      const selectedOwner =
        salesOwnerOptions.find((user) => user.id === ownerId) ?? allUsersById[ownerId] ?? null;
      const selectedOwnerName = selectedOwner ? getUserDisplayLabelForOwner(selectedOwner) : null;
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
              displayName: selectedOwnerName ?? undefined,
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
          (selectedOwner ? getUserDisplayLabelForOwner(selectedOwner) : '') ||
          `User ${ownerId}`;
        try {
          await ensureBridesideProspectMakeFirstCallActivity(finalDeal, ownerId, assignedLabel);
        } catch (activityErr) {
          console.error(
            `[handleProspectOwnerConfirm] Failed to create Prospect "Make first call" for deal ${dealId}:`,
            activityErr,
          );
        }
      }

      setDeal(finalDeal);
      setFormData((prev) => ({
        ...prev,
        stageId: finalDeal.stageId || null,
        ownerId: finalDeal.ownerId ?? null,
      }));

      await loadStageDurations(dealId);

      if (finalDeal.pipelineId && finalDeal.stageId && finalDeal.createdBy !== 'BOT') {
        const pipelineAfter = pipelines.find((p) => p.id === finalDeal.pipelineId);
        if (pipelineAfter) {
          const currentStageAfter = pipelineAfter.stages.find((s) => s.id === finalDeal.stageId);
          if (currentStageAfter) {
            const stageNameAfter = currentStageAfter.name.toLowerCase().trim();
            if (stageNameAfter === 'qualified') {
              await createQualifiedStageActivities(finalDeal);
              if (id && id !== 'new') {
                await reloadActivities(Number(id));
              }
            }
          }
        }
      }

      setProspectOwnerStageChange(null);
      setProspectOwnerId('');
      prospectOwnerIdRef.current = '';
      pendingStageChangeRef.current = null;
      setPendingStageChange(null);
    } catch (err: unknown) {
      const message = formatDealApiErrorMessage(err) || 'Failed to change owner and move stage.';
      setErrorMessage(message);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
    } finally {
      setProspectOwnerConfirming(false);
    }
  }, [
    prospectOwnerStageChange,
    prospectOwnerId,
    deal,
    pipelines,
    salesOwnerOptions,
    allUsersById,
    ensureBridesideProspectMakeFirstCallActivity,
    loadStageDurations,
    createQualifiedStageActivities,
    reloadActivities,
    id,
  ]);

  // Handle stage update with validation
  const handleStageUpdate = async (dealId: number, stageId: number) => {
    if (!deal) {
      setErrorMessage('Deal not found');
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
      return;
    }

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
          setErrorMessage(errorMessage);
          setShowErrorToast(true);
          setTimeout(() => {
            setShowErrorToast(false);
            setErrorMessage(null);
          }, 5000);
          return;
        }
        
        const currentStageName = currentStage.name.toLowerCase().trim();
        const isCurrentlyLeadIn = isLeadInStageName(currentStage.name);

        // Require contact when moving forward from Lead In across pipelines (including TBS).
        const shouldValidateContactOnStageAdvance = isCurrentlyLeadIn;

        if (shouldValidateContactOnStageAdvance && currentStage.id !== targetStage.id) {
          const isMovingForward = targetStage.order > currentStage.order;
          
          // Only validate when moving forward (not backward)
          if (isMovingForward) {
            const organizationCategory = deal.organizationId
              ? organizations.find(o => o.id === deal.organizationId)?.category?.trim().toLowerCase()
              : null;
            const pipelineCategory = pipeline.category?.trim().toLowerCase() ?? null;
            const isMakeupCategory =
              organizationCategory === 'makeup' || pipelineCategory === 'makeup';

            if (!isMakeupCategory) {
              const personForCheck = deal.personId ? (persons.find(p => p.id === deal.personId) || person) : null;
              const hasContactNumber =
                resolvePersonContactPhone(personForCheck).length > 0 ||
                resolveDealContactPhone(deal).length > 0;

              if (!hasContactNumber) {
                const errorMessage = 'Please add the contact number for moving the deal to the next stage.';
                setErrorMessage(errorMessage);
                setShowErrorToast(true);
                setTimeout(() => {
                  setShowErrorToast(false);
                  setErrorMessage(null);
                }, 5000);
                return;
              }
            }
          }
        }
        
        const isCurrentlyQualified = currentStageName === 'qualified';
        
        // If currently in Qualified and trying to move to a different stage
        if (isCurrentlyQualified && currentStage.id !== targetStage.id) {
          // Check if moving forward (to a next stage)
          const isMovingForward = targetStage.order > currentStage.order;
          
          // Only validate when moving forward (not backward)
          if (isMovingForward) {
            // Check if deal has incomplete activities
            const hasIncompleteActivities = await checkIncompleteActivities(deal);

            if (hasIncompleteActivities) {
              const errorMessage = 'Please complete the assigned activities first to shift the deal to next stage.';
              setErrorMessage(errorMessage);
              setShowErrorToast(true);
              setTimeout(() => {
                setShowErrorToast(false);
                setErrorMessage(null);
              }, 5000);
              return;
            }

            // If deal value is missing, open Deal Value modal instead of showing toast.
            const hasDealValue = deal.value != null && deal.value > 0;
            if (!hasDealValue) {
              const tbsRmFlow = shouldUseTbsRmCommittedStageFlow(null, currentUser, pipeline, {
                dealPipeline: pipeline,
                usersById: allUsersById,
              });
              const isTargetCommitted = isTargetCommittedStageName(targetStage.name.toLowerCase().trim());
              if (!(tbsRmFlow && !isTargetCommitted)) {
                const pending = { dealId: deal.id, stageId };
                pendingStageChangeRef.current = pending;
                setPendingStageChange(pending);
                setShowDealValueModal(true);
                return;
              }
            }
          } else {
            // Moving backward - only check activities
            const hasIncompleteActivities = await checkIncompleteActivities(deal);
            if (hasIncompleteActivities) {
              const errorMessage = "Can't go back to the previous stage, please finish your assigned activities to move to the next stage.";
              setErrorMessage(errorMessage);
              setShowErrorToast(true);
              setTimeout(() => {
                setShowErrorToast(false);
                setErrorMessage(null);
              }, 5000);
              return;
            }
          }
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
            const pending = { dealId: deal.id, stageId };
            pendingStageChangeRef.current = pending;
            setPendingStageChange(pending);
            setShowVenueModal(true);
            return;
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
            const organization = deal.organizationId ? organizations.find(o => o.id === deal.organizationId) : null;
            const organizationCategory = organization?.category || null;
            const isMakeupCategory = organizationCategory?.toLowerCase() === 'makeup';
            
            // Check if deal has a label (for makeup category)
            const hasLabel = (deal.labelIds && deal.labelIds.length > 0) || deal.labelId;
            const needsLabel = isMakeupCategory && !hasLabel;

            const isTargetCommittedFollowUp = isTargetCommittedStageName(targetStageName);
            const tbsRmFlowFollowUp = shouldUseTbsRmCommittedStageFlow(null, currentUser, pipeline, {
              dealPipeline: pipeline,
              usersById: allUsersById,
            });
            const skipDealValueForTbsRm = tbsRmFlowFollowUp && !isTargetCommittedFollowUp;

            // Build error messages for missing required data
            const errorMessages: string[] = [];

            // If both value and venue are missing, show error
            if (!hasDealValue && !hasVenue) {
              if (skipDealValueForTbsRm) {
                errorMessages.push('Please add the venue');
              } else {
                errorMessages.push('Please add the deal value and venue');
              }
            } else if (!hasDealValue) {
              if (!skipDealValueForTbsRm) {
                errorMessages.push('Please add the deal value');
              }
            } else if (!hasVenue) {
              errorMessages.push('Please add the venue');
            }
            
            // If label is missing (for makeup category)
            if (needsLabel) {
              errorMessages.push('Please add the label');
            }
            
            // If any required data is missing, show error message
            if (errorMessages.length > 0) {
              const errorMessage = `Cannot move to ${isSkippingFollowUp ? 'a stage after' : ''} Follow Up stage. ${errorMessages.join(', ')}.`;
              setErrorMessage(errorMessage);
              setShowErrorToast(true);
              setTimeout(() => {
                setShowErrorToast(false);
                setErrorMessage(null);
              }, 5000);
              return;
            }
          }
        }
      }
    }

    if (pipeline) {
      const currentStageRm = pipeline.stages.find((s) => s.id === deal.stageId);
      const targetStageRm = pipeline.stages.find((s) => s.id === stageId);
      if (
        currentStageRm &&
        targetStageRm &&
        shouldPromptRmMeetingScheduledServiceSelection({
          pipelineId: pipeline.id,
          deal,
          currentStage: currentStageRm,
          targetStage: targetStageRm,
          pipelineStages: pipeline.stages ?? [],
          allUsersById,
        })
      ) {
        setRmMeetingScheduledModalState({ dealId, stageId });
        return;
      }
    }

    if (pipeline && deal) {
      const targetStageForOwnerPrompt = pipeline.stages.find((s) => s.id === stageId);
      if (
        targetStageForOwnerPrompt &&
        shouldPromptDealOwnerOnStageChange(deal, pipeline, targetStageForOwnerPrompt, viewerRoleForStagePrompts)
      ) {
        openProspectOwnerPrompt(deal, stageId);
        return;
      }
    }

    if (pipeline && deal && isBrideStylePresalesPipelineId(pipeline.id)) {
      const curStageGate = pipeline.stages.find((s) => s.id === deal.stageId);
      const tgtStageGate = pipeline.stages.find((s) => s.id === stageId);
      if (
        curStageGate &&
        tgtStageGate &&
        isProspectStageName(curStageGate.name) &&
        curStageGate.id !== tgtStageGate.id &&
        tgtStageGate.order > curStageGate.order
      ) {
        const blocked = await dealBlocksForwardBridesideMakeFirstCall(deal.id);
        if (blocked) {
          const errorMessage =
            'Please mark Make first call as complete before moving this deal to the next stage.';
          setErrorMessage(errorMessage);
          setShowErrorToast(true);
          setTimeout(() => {
            setShowErrorToast(false);
            setErrorMessage(null);
          }, 5000);
          return;
        }

        if (!bridesideDealRowHasPositiveValue(deal)) {
          const pending = { dealId: deal.id, stageId };
          pendingStageChangeRef.current = pending;
          setPendingStageChange(pending);
          setShowDealValueModal(true);
          return;
        }
      }
    }

    try {
      const bridesideStage = resolveBridesideStageMoveRequest(deal, { stageId });
      await dealsApi.moveToStage(dealId, bridesideStage.payload);
      // Reload full deal data to get updated updatedAt timestamp
      const reloadedDealResponse = await dealsApi.get(dealId);
      let reloadedDeal = reloadedDealResponse.deal;
      reloadedDeal = await rectifyBridesideDealOwnerIfNeeded(reloadedDeal, bridesideStage.preservedOwnerId);
      setDeal(reloadedDeal);
      setFormData(prev => ({
        ...prev,
        stageId: reloadedDeal.stageId || null,
      }));
      
      // Reload stage durations after stage change
      await loadStageDurations(dealId);
      
      // Check if deal was moved to Qualified stage and create activities
      // Only create activities from frontend if deal was NOT created by bot
      if (reloadedDeal.pipelineId && reloadedDeal.stageId && reloadedDeal.createdBy !== 'BOT') {
        const pipeline = pipelines.find(p => p.id === reloadedDeal.pipelineId);
        if (pipeline) {
          const currentStage = pipeline.stages.find(s => s.id === reloadedDeal.stageId);
          if (currentStage) {
            const stageName = currentStage.name.toLowerCase().trim();
            const isQualified = stageName === 'qualified';
            if (isQualified) {
              await createQualifiedStageActivities(reloadedDeal);
              // Reload activities after creating new ones
              if (id) {
                await reloadActivities(Number(id));
              }
            }
          }
        }
      }
    } catch (err: unknown) {
      const message = formatDealApiErrorMessage(err) || 'Failed to update stage.';
      setErrorMessage(message);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
    }
  };

  const handleRmMeetingScheduledServicesConfirm = async (payload: {
    interestedInPlanning: boolean;
    interestedInDecor: boolean;
    interestedInVenue: boolean;
  }) => {
    if (!rmMeetingScheduledModalState || !deal) return;
    const { dealId, stageId } = rmMeetingScheduledModalState;

    try {
      const updatePayload: DealUpdateRequest = {
        interestedInPlanning: payload.interestedInPlanning,
        interestedInDecor: payload.interestedInDecor,
        interestedInVenue: payload.interestedInVenue,
      };
      const patchDeal = await dealsApi.update(dealId, updatePayload);

      const bridesideStage = resolveBridesideStageMoveRequest(patchDeal, { stageId }, { mergeFrom: deal });
      await dealsApi.moveToStage(dealId, bridesideStage.payload);
      const reloadedDealResponse = await dealsApi.get(dealId);
      let reloadedDeal = reloadedDealResponse.deal;
      reloadedDeal = await rectifyBridesideDealOwnerIfNeeded(reloadedDeal, bridesideStage.preservedOwnerId);
      setDeal(reloadedDeal);
      setFormData((prev) => ({
        ...prev,
        stageId: reloadedDeal.stageId || null,
      }));

      await loadStageDurations(dealId);

      if (reloadedDeal.pipelineId && reloadedDeal.stageId && reloadedDeal.createdBy !== 'BOT') {
        const pipelineAfter = pipelines.find((p) => p.id === reloadedDeal.pipelineId);
        if (pipelineAfter) {
          const currentStageAfter = pipelineAfter.stages.find((s) => s.id === reloadedDeal.stageId);
          if (currentStageAfter) {
            const stageName = currentStageAfter.name.toLowerCase().trim();
            const isQualified = stageName === 'qualified';
            if (isQualified) {
              await createQualifiedStageActivities(reloadedDeal);
              if (id) {
                await reloadActivities(Number(id));
              }
            }
          }
        }
      }

      setRmMeetingScheduledModalState(null);
      pendingStageChangeRef.current = null;
      setPendingStageChange(null);
    } catch (err: unknown) {
      const message = formatDealApiErrorMessage(err) || 'Failed to update stage.';
      setErrorMessage(message);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
      throw err;
    }
  };

  const handleVenueUpdate = async (venue: string, city?: string | null, labelName?: string | null) => {
    if (!deal) return;
    
    const currentPending = pendingStageChangeRef.current;
    const isStageChange = currentPending && currentPending.dealId === deal.id;
    
    try {
      setSaving(true);
      
      // PATCH deal with venue, optional city, and optionally label (resolve by name from labels list; no labels create API)
      let resolvedLabelId: number | null = null;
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
          resolvedLabelId = found.id;
          updatePayload.labelIds = [found.id];
          updatePayload.labelId = found.id;
        } else {
          updatePayload.label = labelName.trim();
        }
      }
      
      const updatedDeal = await dealsApi.update(deal.id, updatePayload);
      setDeal(updatedDeal);
      // Reload activities after update
      await reloadActivities(deal.id);
      setFormData(prev => ({
        ...prev,
        venue: updatedDeal.venue || '',
        city: updatedDeal.city || '',
      }));
      if (resolvedLabelId != null) {
        setSelectedLabelIds([resolvedLabelId]);
      } else if (updatedDeal.labelIds && updatedDeal.labelIds.length > 0) {
        setSelectedLabelIds(updatedDeal.labelIds);
      } else if (updatedDeal.labelId != null) {
        setSelectedLabelIds([updatedDeal.labelId]);
      }
      
      // If this is for a pending stage change, proceed with stage change
      if (isStageChange && currentPending) {
        const { stageId } = currentPending;
        const pipeline = pipelines.find(p => p.id === updatedDeal.pipelineId);
        
        if (pipeline) {
          const targetRm = pipeline.stages.find((s) => s.id === stageId);
          const currentRm = pipeline.stages.find((s) => s.id === updatedDeal.stageId);
          if (
            targetRm &&
            currentRm &&
            shouldPromptRmMeetingScheduledServiceSelection({
              pipelineId: pipeline.id,
              deal: updatedDeal,
              currentStage: currentRm,
              targetStage: targetRm,
              pipelineStages: pipeline.stages ?? [],
              allUsersById,
            })
          ) {
            setShowVenueModal(false);
            setRmMeetingScheduledModalState({ dealId: deal.id, stageId });
            return;
          }

          const brideVenueCur = pipeline.stages.find((s) => s.id === updatedDeal.stageId);
          const brideVenueTgt = pipeline.stages.find((s) => s.id === stageId);
          if (
            brideVenueCur &&
            brideVenueTgt &&
            isBrideStylePresalesPipelineId(pipeline.id) &&
            isProspectStageName(brideVenueCur.name) &&
            brideVenueCur.id !== brideVenueTgt.id &&
            brideVenueTgt.order > brideVenueCur.order
          ) {
            const blockedVenuePath = await dealBlocksForwardBridesideMakeFirstCall(updatedDeal.id);
            if (blockedVenuePath) {
              const errorMessage =
                'Please mark Make first call as complete before moving this deal to the next stage.';
              setErrorMessage(errorMessage);
              setShowErrorToast(true);
              setTimeout(() => {
                setShowErrorToast(false);
                setErrorMessage(null);
              }, 5000);
              setShowVenueModal(false);
              return;
            }
            if (!bridesideDealRowHasPositiveValue(updatedDeal)) {
              setShowVenueModal(false);
              setShowDealValueModal(true);
              return;
            }
          }

          const targetRmVenue = pipeline.stages.find((s) => s.id === stageId);
          if (
            targetRmVenue &&
            shouldPromptDealOwnerOnStageChange(
              updatedDeal,
              pipeline,
              targetRmVenue,
              viewerRoleForStagePrompts,
            )
          ) {
            setShowVenueModal(false);
            openProspectOwnerPrompt(updatedDeal, stageId);
            return;
          }

          const bridesideStage = resolveBridesideStageMoveRequest(updatedDeal, { stageId }, { mergeFrom: deal });
          await dealsApi.moveToStage(deal.id, bridesideStage.payload);
          const reloadedDealResponse = await dealsApi.get(deal.id);
          let reloadedDeal = reloadedDealResponse.deal;
          reloadedDeal = await rectifyBridesideDealOwnerIfNeeded(reloadedDeal, bridesideStage.preservedOwnerId);
          setDeal(reloadedDeal);
          setFormData(prev => ({
            ...prev,
            stageId: reloadedDeal.stageId || null,
          }));
          setSelectedLabelIds(prev => 
            (reloadedDeal.labelIds && reloadedDeal.labelIds.length > 0) ? reloadedDeal.labelIds! 
            : (reloadedDeal.labelId != null ? [reloadedDeal.labelId!] : prev)
          );
          
          // Reload stage durations after stage change
          await loadStageDurations(deal.id);
          
          // Check if deal was moved to Qualified stage and create activities
          if (reloadedDeal.pipelineId && reloadedDeal.stageId && reloadedDeal.createdBy !== 'BOT') {
            const pipeline = pipelines.find(p => p.id === reloadedDeal.pipelineId);
            if (pipeline) {
              const currentStage = pipeline.stages.find(s => s.id === reloadedDeal.stageId);
              if (currentStage) {
                const stageName = currentStage.name.toLowerCase().trim();
                const isQualified = stageName === 'qualified';
                if (isQualified) {
                  await createQualifiedStageActivities(reloadedDeal);
                  // Reload activities after creating new ones
                  if (id) {
                    await reloadActivities(Number(id));
                  }
                }
              }
            }
          }
        }
        
        // Clear pending stage change and close modal
        pendingStageChangeRef.current = null;
        setPendingStageChange(null);
        setShowVenueModal(false);
      } else {
        // Just close the modal if not a stage change
        setShowVenueModal(false);
      }
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to update venue.';
      setErrorMessage(message);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
    } finally {
      setSaving(false);
    }
  };

  // Check for changes in Summary section
  useEffect(() => {
    if (isNewDeal) {
      setSummaryHasChanges(false);
      return;
    }
    const hasChanges = 
      formData.value !== originalSummaryValues.value ||
      formData.probability !== originalSummaryValues.probability ||
      formData.expectedCloseDate !== originalSummaryValues.expectedCloseDate;
    setSummaryHasChanges(hasChanges);
  }, [formData.value, formData.probability, formData.expectedCloseDate, originalSummaryValues, isNewDeal]);

  // Check for changes in Labels section
  useEffect(() => {
    if (isNewDeal) {
      setLabelsHasChanges(false);
      return;
    }
    const currentIds = [...selectedLabelIds].sort();
    const originalIds = [...originalLabelIds].sort();
    const hasChanges = JSON.stringify(currentIds) !== JSON.stringify(originalIds);
    setLabelsHasChanges(hasChanges);
  }, [selectedLabelIds, originalLabelIds, isNewDeal]);

  // Check for changes in Associations section
  useEffect(() => {
    if (isNewDeal) {
      setAssociationsHasChanges(false);
      return;
    }
    const hasChanges = 
      formData.organizationId !== originalAssociationValues.organizationId ||
      formData.pipelineId !== originalAssociationValues.pipelineId ||
      formData.stageId !== originalAssociationValues.stageId ||
      formData.source !== originalAssociationValues.source ||
      formData.subSource !== originalAssociationValues.subSource;
    setAssociationsHasChanges(hasChanges);
  }, [formData.organizationId, formData.pipelineId, formData.stageId, formData.source, formData.subSource, originalAssociationValues, isNewDeal]);

  // Check for changes in Event Information section
  useEffect(() => {
    if (isNewDeal) {
      setEventInfoHasChanges(false);
      return;
    }
    const currentDates = [...(formData.eventDates || [])];
    const originalDates = [...(originalEventInfoValues.eventDates || [])];
    const hasChanges =
      (formData.eventType || '') !== (originalEventInfoValues.eventType || '') ||
      (formData.venue || '') !== (originalEventInfoValues.venue || '') ||
      (formData.city || '') !== (originalEventInfoValues.city || '') ||
      (formData.eventDate || '') !== (originalEventInfoValues.eventDate || '') ||
      JSON.stringify(currentDates) !== JSON.stringify(originalDates);
    setEventInfoHasChanges(hasChanges);
  }, [formData.eventType, formData.venue, formData.city, formData.eventDate, formData.eventDates, originalEventInfoValues, isNewDeal]);

  const handleFieldChange = (field: string, value: any) => {
    setFormData((prev) => {
      const newData = { ...prev, [field]: value };
      // If source changes, clear subSource if source is not "Direct"
      if (field === 'source' && value !== 'Direct') {
        newData.subSource = '';
      }
      // If organization changes, update ownerId to organization's owner (skip for Direct+Instagram/Whatsapp → backend social pool RR)
      if (field === 'organizationId' && value && !isPresalesUser) {
        if (isSocialInboundRoundRobinLane(newData.source, newData.subSource)) {
          newData.ownerId = null;
        } else {
          const selectedOrg = organizations.find((org) => org.id === value);
          if (selectedOrg?.owner?.id) {
            newData.ownerId = selectedOrg.owner.id;
          } else {
            newData.ownerId = null;
          }
        }
      }
      if (
        !isPresalesUser &&
        (field === 'source' || field === 'subSource') &&
        isSocialInboundRoundRobinLane(newData.source, newData.subSource)
      ) {
        newData.ownerId = null;
      }
      return newData;
    });
  };

  const computedServiceTotals = useMemo(() => {
    const toNum = (val: string | number | null | undefined): number | null => {
      if (val === null || val === undefined || val === '') return null;
      const parsed = typeof val === 'number' ? val : Number(val);
      return Number.isFinite(parsed) ? parsed : null;
    };

    const planningBudget = toNum(formData.planningBudget);
    const decorBudget = toNum(formData.decorBudget);
    const venueBudget = toNum(formData.venueBudget);
    const planningValue = toNum(formData.planningValue);
    const decorValue = toNum(formData.decorValue);
    const venueValue = toNum(formData.venueValue);

    const hasAnyBudget = planningBudget != null || decorBudget != null || venueBudget != null;
    const hasAnyValue = planningValue != null || decorValue != null || venueValue != null;

    return {
      totalBudget: hasAnyBudget ? (planningBudget ?? 0) + (decorBudget ?? 0) + (venueBudget ?? 0) : null,
      totalValue: hasAnyValue ? (planningValue ?? 0) + (decorValue ?? 0) + (venueValue ?? 0) : null,
    };
  }, [
    formData.planningBudget,
    formData.decorBudget,
    formData.venueBudget,
    formData.planningValue,
    formData.decorValue,
    formData.venueValue,
  ]);

  const selectedDealOwnerForHeader = useMemo(() => {
    const oid = formData.ownerId;
    if (!oid) return null;
    return (
      users.find((u) => u.id === oid) ||
      resolvedOwnerProfile ||
      ownerDisplayUserFromDeal(deal, oid)
    );
  }, [formData.ownerId, users, resolvedOwnerProfile, deal]);

  const handleOwnerSelect = async (ownerUserId: number) => {
    if (isPresalesUser) return;
    if (!deal?.id || isNewDeal) {
      handleFieldChange('ownerId', ownerUserId);
      setIsOwnerDropdownOpen(false);
      setOwnerSearchQuery('');
      return;
    }
    const previous = formData.ownerId;
    handleFieldChange('ownerId', ownerUserId);
    setIsOwnerDropdownOpen(false);
    setOwnerSearchQuery('');
    if (previous === ownerUserId) return;
    try {
      const updated = await dealsApi.update(deal.id, { ownerId: ownerUserId });
      setDeal(updated);
      setFormData((prev) => ({ ...prev, ownerId: updated.ownerId ?? ownerUserId }));
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to update deal owner.';
      window.alert(message);
      handleFieldChange('ownerId', previous ?? null);
    }
  };

  // Save handlers for individual sections
  const handleSaveSummary = async () => {
    if (!id || isNewDeal) return;
    
    setSavingSummary(true);
    try {
      const parseDealValue = (value: string | null | undefined): number => {
        if (value === null || value === undefined || value.trim() === '') return 0;
        const parsed = parseFloat(value);
        return isNaN(parsed) ? 0 : parsed;
      };

      const updatePayload: DealUpdateRequest = {
        value: parseDealValue(formData.value),
        probability: formData.probability ?? undefined,
        expectedCloseDate: formData.expectedCloseDate || undefined,
      };

      const updatedDeal = await dealsApi.update(Number(id), updatePayload);
      setDeal(updatedDeal);
      
      // Update original values
      setOriginalSummaryValues({
        value: updatedDeal.value?.toString() || '',
        probability: updatedDeal.probability ?? null,
        expectedCloseDate: updatedDeal.expectedCloseDate || null,
      });
      
      // Update formData
      setFormData(prev => ({
        ...prev,
        value: updatedDeal.value?.toString() || '',
        probability: updatedDeal.probability ?? null,
        expectedCloseDate: updatedDeal.expectedCloseDate || null,
      }));
      
      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save summary:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to save summary';
      alert(errorMessage);
    } finally {
      setSavingSummary(false);
    }
  };

  // Auto-save handler for summary fields on blur
  const handleSummaryFieldBlur = async () => {
    if (!id || isNewDeal) return;
    
    // Check if there are changes before saving
    const hasChanges = 
      formData.value !== originalSummaryValues.value ||
      formData.probability !== originalSummaryValues.probability ||
      formData.expectedCloseDate !== originalSummaryValues.expectedCloseDate;
    
    if (hasChanges) {
      await handleSaveSummary();
    }
    
    setEditingField(null);
  };

  // Auto-save handler for Source and Sub-Source fields
  const handleSaveSourceAndSubSource = async (newSource?: string, newSubSource?: string) => {
    if (!id || isNewDeal) return;
    
    // Use provided values or current formData values
    const sourceToSave = newSource !== undefined ? newSource : formData.source;
    const subSourceToSave = newSubSource !== undefined ? newSubSource : formData.subSource;
    
    // Check if there are changes before saving
    const hasChanges = 
      sourceToSave !== originalAssociationValues.source ||
      subSourceToSave !== originalAssociationValues.subSource;
    
    if (!hasChanges) return;
    
    setSavingAssociations(true);
    try {
      const updatePayload: DealUpdateRequest = {
        source: sourceToSave ? (sourceToSave as DealSource) : undefined,
        subSource: (sourceToSave === 'Direct' && subSourceToSave) ? (subSourceToSave as DealSubSource) : undefined,
      };

      await dealsApi.update(Number(id), updatePayload);
      
      // Reload full deal
      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);
      
      // Update original values for source and subSource
      setOriginalAssociationValues(prev => ({
        ...prev,
        source: reloadedDeal.source || '',
        subSource: reloadedDeal.subSource || '',
      }));
      
      // Update formData
      setFormData(prev => ({
        ...prev,
        source: reloadedDeal.source || '',
        subSource: reloadedDeal.subSource || '',
      }));
      
      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save source and sub-source:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to save source and sub-source';
      alert(errorMessage);
    } finally {
      setSavingAssociations(false);
    }
  };

  // Auto-save handler for deal name on blur
  const handleSaveDealName = async (newName?: string) => {
    if (!id || isNewDeal) return;
    
    // Use provided value or current formData value
    const nameToSave = newName !== undefined ? newName.trim() : formData.name.trim();
    
    // Validate name is not empty
    if (!nameToSave) {
      alert('Deal name is required');
      return;
    }
    
    // Check if there are changes before saving
    const hasChanges = nameToSave !== (deal?.name || '');
    
    if (!hasChanges) return;
    
    setSavingName(true);
    try {
      const updatePayload: DealUpdateRequest = {
        name: nameToSave,
      };

      await dealsApi.update(Number(id), updatePayload);
      
      // Reload full deal
      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);
      
      // Update formData
      setFormData(prev => ({
        ...prev,
        name: reloadedDeal.name || '',
      }));
      
      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save deal name:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to save deal name';
      alert(errorMessage);
    } finally {
      setSavingName(false);
    }
  };

  // Auto-save handler for Labels
  const handleSaveLabels = async (newLabelIds?: number[]) => {
    if (!id || isNewDeal) return;
    
    // Use provided label IDs or current selectedLabelIds
    const labelIdsToSave = newLabelIds !== undefined ? newLabelIds : selectedLabelIds;
    
    // Check if there are changes before saving
    const hasChanges = JSON.stringify(labelIdsToSave.sort()) !== JSON.stringify(originalLabelIds.sort());
    
    if (!hasChanges) return;
    
    setSavingLabels(true);
    try {
      const updatePayload: DealUpdateRequest = {
        labelId: labelIdsToSave.length === 1 ? labelIdsToSave[0] : undefined,
        labelIds: labelIdsToSave.length > 0 ? labelIdsToSave : [],
      };

      await dealsApi.update(Number(id), updatePayload);
      
      // Reload full deal to get latest labels
      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);
      
      // Update selectedLabelIds from reloaded deal
      let reloadedLabelIds: number[] = [];
      if (reloadedDeal.labelIds && Array.isArray(reloadedDeal.labelIds) && reloadedDeal.labelIds.length > 0) {
        reloadedLabelIds = reloadedDeal.labelIds;
      } else if (reloadedDeal.labels && Array.isArray(reloadedDeal.labels) && reloadedDeal.labels.length > 0) {
        reloadedLabelIds = reloadedDeal.labels.map(l => l.id).filter((id): id is number => id !== undefined && id !== null);
      } else if (reloadedDeal.labelId) {
        reloadedLabelIds = [reloadedDeal.labelId];
      }
      
      setSelectedLabelIds(reloadedLabelIds);
      setOriginalLabelIds(reloadedLabelIds);
      
      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save labels:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to save labels';
      alert(errorMessage);
    } finally {
      setSavingLabels(false);
    }
  };

  // Auto-save handler for Event Information fields
  const handleSaveEventInfo = async (
    newEventType?: string,
    newVenue?: string,
    newCity?: string,
    newEventDate?: string | null,
    newEventDates?: string[] | null
  ) => {
    if (!id || isNewDeal) return;

    // Use provided values or current formData values
    const eventTypeToSave = newEventType !== undefined ? newEventType : formData.eventType;
    const venueToSave = newVenue !== undefined ? newVenue : formData.venue;
    const cityToSave = newCity !== undefined ? newCity : formData.city;
    const eventDateToSave = newEventDate !== undefined ? newEventDate : formData.eventDate;
    const eventDatesToSave = newEventDates !== undefined ? newEventDates : formData.eventDates;

    // Check if there are changes before saving
    const currentDates = [...(eventDatesToSave || [])];
    const originalDates = [...(originalEventInfoValues.eventDates || [])];
    const hasChanges =
      (eventTypeToSave || '') !== (originalEventInfoValues.eventType || '') ||
      (venueToSave || '') !== (originalEventInfoValues.venue || '') ||
      (cityToSave || '') !== (originalEventInfoValues.city || '') ||
      (eventDateToSave || '') !== (originalEventInfoValues.eventDate || '') ||
      JSON.stringify(currentDates) !== JSON.stringify(originalDates);

    if (!hasChanges) return;

    setSavingEventInfo(true);
    try {
      const updatePayload: DealUpdateRequest = {
        eventType: eventTypeToSave || null,
        venue: venueToSave || null,
        // For city, send empty string when cleared (not null),
        // so backend can distinguish "clear value" from "no change"
        city: cityToSave ?? null,
        ...normalizeEventDatesForRequest(eventDateToSave || null, eventDatesToSave || null),
      };

      await dealsApi.update(Number(id), updatePayload);

      // Reload full deal
      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);

      // Update original values
      setOriginalEventInfoValues({
        eventType: reloadedDeal.eventType || '',
        venue: reloadedDeal.venue || '',
        eventDate: reloadedDeal.eventDate ? formatDateForInput(reloadedDeal.eventDate) : '',
        eventDates: getAllEventDates(reloadedDeal),
        city: reloadedDeal.city || '',
      });

      // Update formData
      setFormData(prev => ({
        ...prev,
        eventType: reloadedDeal.eventType || '',
        venue: reloadedDeal.venue || '',
        eventDate: reloadedDeal.eventDate ? formatDateForInput(reloadedDeal.eventDate) : '',
        eventDates: getAllEventDates(reloadedDeal),
        city: reloadedDeal.city || '',
      }));

      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save event information:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to save event information';
      alert(errorMessage);
    } finally {
      setSavingEventInfo(false);
    }
  };

  // Auto-save handler for special service budget/value inputs on blur/enter
  const handleSaveServiceFields = async (formDataOverrides?: Partial<typeof formData>) => {
    if (!id || isNewDeal) return;

    const currentFormData = formDataOverrides ? { ...formData, ...formDataOverrides } : formData;
    const parseOptionalNumber = (value: string | number | null | undefined): number | null => {
      if (value === null || value === undefined || value === '') return null;
      const parsed = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    };

    const includePlanning = Boolean(currentFormData.includePlanning);
    const includeDecor = Boolean(currentFormData.includeDecor);
    const includeVenue = Boolean(currentFormData.includeVenue);
    const includeTotal = Boolean(currentFormData.includeTotal);

    const planningBudget = includePlanning ? parseOptionalNumber(currentFormData.planningBudget) : null;
    const decorBudget = includeDecor ? parseOptionalNumber(currentFormData.decorBudget) : null;
    const venueBudget = includeVenue ? parseOptionalNumber(currentFormData.venueBudget) : null;
    const planningValue = includePlanning ? parseOptionalNumber(currentFormData.planningValue) : null;
    const decorValue = includeDecor ? parseOptionalNumber(currentFormData.decorValue) : null;
    const venueValue = includeVenue ? parseOptionalNumber(currentFormData.venueValue) : null;
    const calculatedTotalBudget =
      planningBudget != null || decorBudget != null || venueBudget != null
        ? (planningBudget ?? 0) + (decorBudget ?? 0) + (venueBudget ?? 0)
        : null;
    const calculatedTotalValue =
      planningValue != null || decorValue != null || venueValue != null
        ? (planningValue ?? 0) + (decorValue ?? 0) + (venueValue ?? 0)
        : null;

    const updatePayload: DealUpdateRequest = {
      planningBudget,
      decorBudget,
      venueBudget,
      planningValue,
      decorValue,
      venueValue,
      totalBudget: includeTotal ? calculatedTotalBudget : null,
      totalValue: includeTotal ? calculatedTotalValue : null,
      planningRefundableToken: includePlanning ? parseOptionalNumber(currentFormData.planning_refundable_token) : null,
      venueNonRefundableToken: includeVenue ? parseOptionalNumber(currentFormData.venue_non_refundable_token) : null,
      planning_refundable_token: includePlanning ? parseOptionalNumber(currentFormData.planning_refundable_token) : null,
      venue_non_refundable_token: includeVenue ? parseOptionalNumber(currentFormData.venue_non_refundable_token) : null,
    };

    const hasChanges =
      (updatePayload.planningBudget ?? null) !== (deal?.planningBudget ?? null) ||
      (updatePayload.decorBudget ?? null) !== (deal?.decorBudget ?? null) ||
      (updatePayload.venueBudget ?? null) !== (deal?.venueBudget ?? null) ||
      (updatePayload.planningValue ?? null) !== (deal?.planningValue ?? null) ||
      (updatePayload.decorValue ?? null) !== (deal?.decorValue ?? null) ||
      (updatePayload.venueValue ?? null) !== (deal?.venueValue ?? null) ||
      (updatePayload.totalBudget ?? null) !== (deal?.totalBudget ?? null) ||
      (updatePayload.totalValue ?? null) !== (deal?.totalValue ?? null) ||
      (updatePayload.planningRefundableToken ?? null) !== ((deal?.planningRefundableToken ?? deal?.planning_refundable_token) ?? null) ||
      (updatePayload.venueNonRefundableToken ?? null) !== ((deal?.venueNonRefundableToken ?? deal?.venue_non_refundable_token) ?? null);

    if (!hasChanges) return;

    setSavingAssociations(true);
    try {
      await dealsApi.update(Number(id), updatePayload);

      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);

      setFormData((prev) => ({
        ...prev,
        planningBudget: reloadedDeal.planningBudget?.toString() || '',
        planningValue: reloadedDeal.planningValue?.toString() || '',
        decorBudget: reloadedDeal.decorBudget?.toString() || '',
        decorValue: reloadedDeal.decorValue?.toString() || '',
        venueBudget: reloadedDeal.venueBudget?.toString() || '',
        venueValue: reloadedDeal.venueValue?.toString() || '',
        totalBudget: reloadedDeal.totalBudget?.toString() || '',
        totalValue: reloadedDeal.totalValue?.toString() || '',
        planning_refundable_token: (reloadedDeal.planningRefundableToken ?? reloadedDeal.planning_refundable_token)?.toString() || '',
        venue_non_refundable_token: (reloadedDeal.venueNonRefundableToken ?? reloadedDeal.venue_non_refundable_token)?.toString() || '',
        includePlanning: reloadedDeal.planningBudget != null || reloadedDeal.planningValue != null,
        includeDecor: reloadedDeal.decorBudget != null || reloadedDeal.decorValue != null,
        includeVenue: reloadedDeal.venueBudget != null || reloadedDeal.venueValue != null,
        includeTotal: reloadedDeal.totalBudget != null || reloadedDeal.totalValue != null,
      }));

      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save service fields:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to save service fields';
      alert(errorMessage);
    } finally {
      setSavingAssociations(false);
    }
  };

  const handleCreateLabel = async () => {
    if (!newLabelName.trim()) return;
    
    try {
      // Create new label via API
      const createdLabel = await labelsApi.create({
        name: newLabelName.trim(),
        color: newLabelColor,
      });
      
      // Add to labels list
      setLabels([...labels, createdLabel]);
      setNewLabelName('');
      setNewLabelColor('#FFC107');
      setNewLabelModalOpen(false);
      
      // Select the newly created label
      setSelectedLabelIds(prev => [...prev, createdLabel.id]);
    } catch (error) {
      console.error('Failed to create label:', error);
      alert('Failed to create label');
    }
  };

  const handleSave = async (formDataOverrides?: Partial<typeof formData>) => {
    const currentFormData = formDataOverrides ? { ...formData, ...formDataOverrides } : formData;

    if (!currentFormData.name.trim()) {
      alert('Deal name is required');
      return;
    }

    setSaving(true);
    try {
      // Helper function to convert empty strings to null
      const toNullIfEmpty = (value: string | null | undefined): string | null => {
        if (value === null || value === undefined) return null;
        const trimmed = value.trim();
        return trimmed === '' ? null : trimmed;
      };

      const selectedPipelineForOwner = currentFormData.pipelineId
        ? pipelines.find((p) => p.id === currentFormData.pipelineId)
        : null;
      const shouldIncludeSpecialFields =
        selectedPipelineForOwner?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;
      const parseOptionalNumber = (value: string | null | undefined): number | null => {
        if (value === null || value === undefined || value.trim() === '') return null;
        const parsed = parseFloat(value);
        return Number.isNaN(parsed) ? null : parsed;
      };
      const includePlanning = Boolean(currentFormData.includePlanning);
      const includeDecor = Boolean(currentFormData.includeDecor);
      const includeVenue = Boolean(currentFormData.includeVenue);
      const includeTotal = Boolean(currentFormData.includeTotal);
      const pipelineManagerOwnerId = selectedPipelineForOwner
        ? getTeamManagerFromPipeline(selectedPipelineForOwner)
        : null;
      const pipelineIsTbs = isTbsPipeline(selectedPipelineForOwner);
      const tbsAssociatedOwnerId = getTbsPipelineAssociatedUserId(selectedPipelineForOwner);
      const linkedPersonForStage = currentFormData.personId
        ? (persons.find((p) => p.id === currentFormData.personId) || person)
        : person;
      const formPhone = (currentFormData.phoneNumber || '').trim();
      const hasPhoneForStageRouting =
        resolvePersonContactPhone(linkedPersonForStage ?? undefined).length > 0 || formPhone.length > 0;
      const leadInStage = selectedPipelineForOwner?.stages.find((s) => isLeadInStageName(s.name));
      const numberCapturedStage = selectedPipelineForOwner?.stages.find((s) => {
        const stageName = s.name.toLowerCase().trim();
        return stageName === 'number captured' || stageName === 'number-captured' || stageName === 'numbercaptured';
      });
      const qualifiedStage = selectedPipelineForOwner?.stages.find((s) => {
        const stageName = s.name.toLowerCase().trim();
        return stageName === 'qualified';
      });
      const isBrideStylePhone = isBrideStylePresalesPipelineId(selectedPipelineForOwner?.id);
      let autoStageForCreate;
      if (!hasPhoneForStageRouting) {
        autoStageForCreate = leadInStage;
      } else if (isBrideStylePhone) {
        autoStageForCreate = findBrideSideNumberReceivedStage(selectedPipelineForOwner?.stages);
      } else if (pipelineIsTbs) {
        autoStageForCreate = numberCapturedStage;
      } else {
        autoStageForCreate = qualifiedStage;
      }
      const stageIdForCreate =
        isNewDeal && selectedPipelineForOwner
          ? (autoStageForCreate?.id ?? currentFormData.stageId ?? null)
          : (currentFormData.stageId || null);
      const currentRoleUpper = (currentUser?.role || '').toUpperCase();
      let isCurrentUserTbs = currentRoleUpper.startsWith('TBS_');
      if (currentUser?.userId) {
        try {
          const profile = await usersApi.getUserById(currentUser.userId);
          isCurrentUserTbs = profile.isTbsUser === true || isCurrentUserTbs;
        } catch {
          // Keep role-based TBS detection if profile lookup fails.
        }
      }

      // Do not hard-block on missing pipeline manager in frontend.
      // Backend should decide final validation rules for this flow.

      const useSocialInboundPoolOnCreate =
        isNewDeal &&
        isSocialInboundRoundRobinLane(currentFormData.source, currentFormData.subSource) &&
        currentFormData.ownerId == null;
      const resolvedOwnerIdForCreate = pipelineIsTbs
        ? (currentFormData.ownerId ??
            tbsAssociatedOwnerId ??
            pipelineManagerOwnerId ??
            (isCurrentUserTbs ? currentUser?.userId ?? null : null))
        : (currentFormData.ownerId ??
            pipelineManagerOwnerId ??
            (isCurrentUserTbs ? currentUser?.userId ?? null : null));

      const payload: DealCreateRequest = {
        name: currentFormData.name.trim(),
        value: currentFormData.value ? parseFloat(currentFormData.value) : 0,
        status: currentFormData.status as any,
        personId: currentFormData.personId || null,
        // IMPORTANT: Deal organization is completely separate from person organization
        // Send the deal's organizationId (which may be null, or a specific organization)
        // Never use person's organizationId as fallback
        organizationId: currentFormData.organizationId !== undefined && currentFormData.organizationId !== null ? currentFormData.organizationId : null,
        pipelineId: currentFormData.pipelineId || null,
        stageId: stageIdForCreate,
        categoryId: currentFormData.categoryId || null,
        eventType: toNullIfEmpty(currentFormData.eventType),
        venue: toNullIfEmpty(currentFormData.venue),
        phoneNumber: toNullIfEmpty(currentFormData.phoneNumber),
        email: toNullIfEmpty(currentFormData.email),
        ...normalizeEventDatesForRequest(currentFormData.eventDate || null, currentFormData.eventDates || null),
        commissionAmount: currentFormData.commissionAmount ? parseFloat(currentFormData.commissionAmount) : null,
        source: currentFormData.source ? (currentFormData.source as DealSource) : null,
        subSource: currentFormData.subSource ? (currentFormData.subSource as DealSubSource) : null,
        ...(!useSocialInboundPoolOnCreate
          ? {
              ownerId: isNewDeal
                ? resolvedOwnerIdForCreate
                : (currentFormData.ownerId || null),
            }
          : {}),
        // Only send labelId (legacy) if we have exactly 1 label, otherwise send labelIds
        labelId: selectedLabelIds.length === 1 ? selectedLabelIds[0] : undefined, // Legacy support for single label
        // Always send labelIds array (empty array [] clears labels, undefined means no change)
        labelIds: selectedLabelIds.length > 0 ? selectedLabelIds : [],
        ...(shouldIncludeSpecialFields
          ? {
              planningBudget: includePlanning ? parseOptionalNumber(currentFormData.planningBudget) : null,
              decorBudget: includeDecor ? parseOptionalNumber(currentFormData.decorBudget) : null,
              venueBudget: includeVenue ? parseOptionalNumber(currentFormData.venueBudget) : null,
              planningValue: includePlanning ? parseOptionalNumber(currentFormData.planningValue) : null,
              decorValue: includeDecor ? parseOptionalNumber(currentFormData.decorValue) : null,
              venueValue: includeVenue ? parseOptionalNumber(currentFormData.venueValue) : null,
              totalBudget: includeTotal ? parseOptionalNumber(currentFormData.totalBudget) : null,
              totalValue: includeTotal ? parseOptionalNumber(currentFormData.totalValue) : null,
              planningRefundableToken: includePlanning ? parseOptionalNumber(currentFormData.planning_refundable_token) : null,
              venueNonRefundableToken: includeVenue ? parseOptionalNumber(currentFormData.venue_non_refundable_token) : null,
              planning_refundable_token: includePlanning ? parseOptionalNumber(currentFormData.planning_refundable_token) : null,
              venue_non_refundable_token: includeVenue ? parseOptionalNumber(currentFormData.venue_non_refundable_token) : null,
            }
          : {}),
      };

      console.log('Saving deal with payload:', payload);

      if (isNewDeal) {
        // Create new deal
        // Set createdBy to 'USER' when creating from frontend
        const createPayload: DealCreateRequest = {
          ...payload,
          createdBy: 'USER',
        };
        const createdDeal = await dealsApi.create(createPayload);
        console.log('Deal created successfully:', createdDeal);
        alert('Deal created successfully');
        // Navigate to deals page
        navigate('/deals');
      } else if (id) {
        // Helper function to parse deal value - if empty, return 0 (not null) to clear the deal value
        const parseDealValue = (value: string | null | undefined): number => {
          if (value === null || value === undefined || value.trim() === '') return 0;
          const parsed = parseFloat(value);
          return isNaN(parsed) ? 0 : parsed;
        };

        // Helper function to parse commission amount - if empty, return null (optional field)
        const parseCommissionAmount = (value: string | null | undefined): number | null => {
          if (value === null || value === undefined || value.trim() === '') return null;
          const parsed = parseFloat(value);
          return isNaN(parsed) ? null : parsed;
        };

        // Update existing deal - use DealUpdateRequest (all fields optional)
        const updatePayload: DealUpdateRequest = {
          name: currentFormData.name.trim(),
          value: parseDealValue(currentFormData.value),
          status: currentFormData.status as any,
          personId: currentFormData.personId || null,
          organizationId: currentFormData.organizationId !== undefined && currentFormData.organizationId !== null ? currentFormData.organizationId : null,
          pipelineId: currentFormData.pipelineId || null,
          stageId: currentFormData.stageId || null,
          categoryId: currentFormData.categoryId || null,
          eventType: toNullIfEmpty(currentFormData.eventType),
          venue: toNullIfEmpty(currentFormData.venue),
          phoneNumber: toNullIfEmpty(currentFormData.phoneNumber),
          email: toNullIfEmpty(currentFormData.email),
          ...normalizeEventDatesForRequest(currentFormData.eventDate || null, currentFormData.eventDates || null),
          commissionAmount: parseCommissionAmount(currentFormData.commissionAmount),
          source: currentFormData.source ? (currentFormData.source as DealSource) : undefined,
          subSource: (currentFormData.source === 'Direct' && currentFormData.subSource) ? (currentFormData.subSource as DealSubSource) : undefined,
          ownerId: currentFormData.ownerId || null,
          // Only send labelId (legacy) if we have exactly 1 label, otherwise send labelIds
          labelId: selectedLabelIds.length === 1 ? selectedLabelIds[0] : undefined, // Legacy support for single label
          // Always send labelIds array (empty array [] clears labels, undefined means no change)
          labelIds: selectedLabelIds.length > 0 ? selectedLabelIds : [],
          ...(shouldIncludeSpecialFields
            ? {
                planningBudget: includePlanning ? parseOptionalNumber(currentFormData.planningBudget) : null,
                decorBudget: includeDecor ? parseOptionalNumber(currentFormData.decorBudget) : null,
                venueBudget: includeVenue ? parseOptionalNumber(currentFormData.venueBudget) : null,
                planningValue: includePlanning ? parseOptionalNumber(currentFormData.planningValue) : null,
                decorValue: includeDecor ? parseOptionalNumber(currentFormData.decorValue) : null,
                venueValue: includeVenue ? parseOptionalNumber(currentFormData.venueValue) : null,
                totalBudget: includeTotal ? parseOptionalNumber(currentFormData.totalBudget) : null,
                totalValue: includeTotal ? parseOptionalNumber(currentFormData.totalValue) : null,
                planningRefundableToken: includePlanning ? parseOptionalNumber(currentFormData.planning_refundable_token) : null,
                venueNonRefundableToken: includeVenue ? parseOptionalNumber(currentFormData.venue_non_refundable_token) : null,
                planning_refundable_token: includePlanning ? parseOptionalNumber(currentFormData.planning_refundable_token) : null,
                venue_non_refundable_token: includeVenue ? parseOptionalNumber(currentFormData.venue_non_refundable_token) : null,
              }
            : {}),
          // Preserve won_at from current deal state so main Save doesn't revert it
          ...(deal?.status === 'WON' && deal.won_at != null ? { won_at: deal.won_at } : {}),
          // Preserve lost_at from current deal state so main Save doesn't revert it
          ...(deal?.status === 'LOST' && deal.lost_at != null ? { lost_at: deal.lost_at } : {}),
      };
        console.log('Updating deal ID:', id, 'with payload:', updatePayload);
        console.log('Selected label IDs being sent:', selectedLabelIds);
        const updatedDeal = await dealsApi.update(Number(id), updatePayload);
        console.log('Deal updated successfully:', updatedDeal);
        console.log('Updated deal labels:', updatedDeal.labels);
        console.log('Updated deal labelIds:', updatedDeal.labelIds);
        console.log('Updated deal label (legacy):', updatedDeal.label);
        console.log('Updated deal labelId (legacy):', updatedDeal.labelId);
        
        // Reload the full deal data to ensure we get the latest labels from backend
        // This is important because the update response might not include all labels
        console.log('Reloading full deal data to get latest labels...');
        const reloadedDealResponse = await dealsApi.get(Number(id));
        const reloadedDeal = reloadedDealResponse.deal;
        console.log('Reloaded deal data:', reloadedDeal);
        console.log('Reloaded deal labels:', reloadedDeal.labels);
        console.log('Reloaded deal labelIds:', reloadedDeal.labelIds);
        
        // Update local state with the reloaded deal data
        setDeal(reloadedDeal);
        
        // Reload labels from the reloaded deal
        if (reloadedDeal.labelIds && Array.isArray(reloadedDeal.labelIds) && reloadedDeal.labelIds.length > 0) {
          console.log('Setting selectedLabelIds from reloadedDeal.labelIds:', reloadedDeal.labelIds);
          setSelectedLabelIds(reloadedDeal.labelIds);
        } else if (reloadedDeal.labels && Array.isArray(reloadedDeal.labels) && reloadedDeal.labels.length > 0) {
          console.log('Setting selectedLabelIds from reloadedDeal.labels:', reloadedDeal.labels.map(l => l.id));
          setSelectedLabelIds(reloadedDeal.labels.map(l => l.id).filter((id): id is number => id !== undefined && id !== null));
        } else if (reloadedDeal.label && typeof reloadedDeal.label === 'object' && 'id' in reloadedDeal.label) {
          console.log('Setting selectedLabelIds from reloadedDeal.label.id:', reloadedDeal.label.id);
          setSelectedLabelIds([reloadedDeal.label.id]);
        } else if (reloadedDeal.labelId) {
          console.log('Setting selectedLabelIds from reloadedDeal.labelId:', reloadedDeal.labelId);
          setSelectedLabelIds([reloadedDeal.labelId]);
        } else {
          console.log('No labels in reloaded deal, but keeping current selectedLabelIds:', selectedLabelIds);
          // Don't clear selectedLabelIds if backend doesn't return them - keep what user selected
          // This handles cases where backend might not return labels in response
        }
        
        // Update formData with the reloaded deal data to keep form in sync
        setFormData((prev) => ({
          ...prev,
          name: reloadedDeal.name || prev.name,
          value: reloadedDeal.value?.toString() || '',
          status: reloadedDeal.status || prev.status,
          personId: reloadedDeal.personId || null,
          organizationId: reloadedDeal.organizationId || null,
          pipelineId: reloadedDeal.pipelineId || null,
          stageId: reloadedDeal.stageId || null,
          categoryId: typeof reloadedDeal.categoryId === 'number' ? reloadedDeal.categoryId : (typeof reloadedDeal.categoryId === 'string' ? Number(reloadedDeal.categoryId) || null : null),
          eventType: reloadedDeal.eventType || '',
          venue: reloadedDeal.venue || '',
          phoneNumber: reloadedDeal.phoneNumber || '',
          email: reloadedDeal.email || '',
          eventDate: reloadedDeal.eventDate ? formatDateForInput(reloadedDeal.eventDate) : '',
          eventDates: getAllEventDates(reloadedDeal),
          commissionAmount: reloadedDeal.commissionAmount?.toString() || '',
          source: reloadedDeal.source || '',
          subSource: reloadedDeal.subSource || '',
          ownerId: reloadedDeal.ownerId ?? null,
          includePlanning: reloadedDeal.planningBudget != null || reloadedDeal.planningValue != null,
          includeDecor: reloadedDeal.decorBudget != null || reloadedDeal.decorValue != null,
          includeVenue: reloadedDeal.venueBudget != null || reloadedDeal.venueValue != null,
          includeTotal: reloadedDeal.totalBudget != null || reloadedDeal.totalValue != null,
          planningBudget: reloadedDeal.planningBudget != null ? String(reloadedDeal.planningBudget) : '',
          decorBudget: reloadedDeal.decorBudget != null ? String(reloadedDeal.decorBudget) : '',
          venueBudget: reloadedDeal.venueBudget != null ? String(reloadedDeal.venueBudget) : '',
          planningValue: reloadedDeal.planningValue != null ? String(reloadedDeal.planningValue) : '',
          decorValue: reloadedDeal.decorValue != null ? String(reloadedDeal.decorValue) : '',
          venueValue: reloadedDeal.venueValue != null ? String(reloadedDeal.venueValue) : '',
          totalBudget: reloadedDeal.totalBudget != null ? String(reloadedDeal.totalBudget) : '',
          totalValue: reloadedDeal.totalValue != null ? String(reloadedDeal.totalValue) : '',
          planning_refundable_token: reloadedDeal.planningRefundableToken != null
            ? String(reloadedDeal.planningRefundableToken)
            : (reloadedDeal.planning_refundable_token != null ? String(reloadedDeal.planning_refundable_token) : ''),
          venue_non_refundable_token: reloadedDeal.venueNonRefundableToken != null
            ? String(reloadedDeal.venueNonRefundableToken)
            : (reloadedDeal.venue_non_refundable_token != null ? String(reloadedDeal.venue_non_refundable_token) : ''),
        }));
        
        // Update original values after save
        setOriginalSummaryValues({
          value: reloadedDeal.value?.toString() || '',
          probability: reloadedDeal.probability ?? null,
          expectedCloseDate: reloadedDeal.expectedCloseDate || null,
        });
        if (reloadedDeal.labelIds && Array.isArray(reloadedDeal.labelIds) && reloadedDeal.labelIds.length > 0) {
          setOriginalLabelIds(reloadedDeal.labelIds);
        } else if (reloadedDeal.labels && Array.isArray(reloadedDeal.labels) && reloadedDeal.labels.length > 0) {
          setOriginalLabelIds(reloadedDeal.labels.map(l => l.id).filter((id): id is number => id !== undefined && id !== null));
        } else if (reloadedDeal.labelId) {
          setOriginalLabelIds([reloadedDeal.labelId]);
        } else {
          setOriginalLabelIds([]);
        }
        setOriginalAssociationValues({
          organizationId: reloadedDeal.organizationId || null,
          pipelineId: reloadedDeal.pipelineId || null,
          stageId: reloadedDeal.stageId || null,
          source: reloadedDeal.source || '',
          subSource: reloadedDeal.subSource || '',
        });
        
        setShowSuccessToast(true);
      }
    } catch (error: any) {
      console.error('Failed to save deal:', error);
      // Show more detailed error message
      const errorMessage = error?.response?.data?.message 
        || error?.message 
        || 'Failed to save deal. Please check the console for details.';
      alert(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (isNewDeal) {
      // Navigate back to persons page if coming from person, otherwise to deals page
      if (personIdFromQuery) {
        navigate(`/persons/${personIdFromQuery}`);
      } else {
        navigate('/deals');
      }
    } else if (deal) {
      // Reset form to original deal data
      setFormData({
        name: deal.name || '',
        value: deal.value?.toString() || '',
        status: deal.status || 'IN_PROGRESS',
        personId: deal.personId || null,
        organizationId: deal.organizationId || null,
        pipelineId: deal.pipelineId || null,
        stageId: deal.stageId || null,
        categoryId: typeof deal.categoryId === 'number' ? deal.categoryId : (typeof deal.categoryId === 'string' ? Number(deal.categoryId) || null : null),
        eventType: deal.eventType || '',
        venue: deal.venue || '',
        phoneNumber: deal.phoneNumber || '',
        email: deal.email || person?.email || '',
        eventDate: deal.eventDate ? formatDateForInput(deal.eventDate) : '',
        commissionAmount: deal.commissionAmount?.toString() || '',
        includePlanning: deal.planningBudget != null || deal.planningValue != null,
        includeDecor: deal.decorBudget != null || deal.decorValue != null,
        includeVenue: deal.venueBudget != null || deal.venueValue != null,
        includeTotal: deal.totalBudget != null || deal.totalValue != null,
        planningBudget: deal.planningBudget != null ? String(deal.planningBudget) : '',
        decorBudget: deal.decorBudget != null ? String(deal.decorBudget) : '',
        venueBudget: deal.venueBudget != null ? String(deal.venueBudget) : '',
        planningValue: deal.planningValue != null ? String(deal.planningValue) : '',
        decorValue: deal.decorValue != null ? String(deal.decorValue) : '',
        venueValue: deal.venueValue != null ? String(deal.venueValue) : '',
        totalBudget: deal.totalBudget != null ? String(deal.totalBudget) : '',
        totalValue: deal.totalValue != null ? String(deal.totalValue) : '',
        planning_refundable_token: deal.planningRefundableToken != null
          ? String(deal.planningRefundableToken)
          : (deal.planning_refundable_token != null ? String(deal.planning_refundable_token) : ''),
        venue_non_refundable_token: deal.venueNonRefundableToken != null
          ? String(deal.venueNonRefundableToken)
          : (deal.venue_non_refundable_token != null ? String(deal.venue_non_refundable_token) : ''),
      });
    }
    setEditingField(null);
  };

  const selectedOrganization = useMemo(() => {
    // CRITICAL: Always use the deal's organizationId, NEVER the person's organizationId
    // Deal organization and person organization are completely separate
    // formData.organizationId comes from dealData.organizationId, NOT from personData.organizationId
    if (!formData.organizationId || formData.organizationId === null) return null;
    
    // Find the organization by the deal's organizationId
    const org = organizations.find((org) => org.id === formData.organizationId);
    
    // If organization not found, return null (don't fallback to person's organization)
    return org || null;
  }, [formData.organizationId, organizations]);

  const selectedPipeline = useMemo(() => {
    if (!formData.pipelineId) return null;
    return pipelines.find((p) => p.id === formData.pipelineId) || null;
  }, [formData.pipelineId, pipelines]);

  /** Sales on Revaah (58) / The Bride Side (67): hide Lead In + Number Received in deal header/summary stage UI (except the active stage). */
  const shouldHideSalesBridesideDealPageStages = useMemo(() => {
    const normalized = String(currentUser?.role || '')
      .trim()
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    if (normalized !== 'SALES') return false;
    return isBrideStylePresalesPipelineId(selectedPipeline?.id);
  }, [currentUser?.role, selectedPipeline?.id]);

  const dealPageVisibleStages = useMemo(() => {
    const stages = selectedPipeline?.stages;
    if (!stages?.length) return [];
    const sorted = [...stages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (!shouldHideSalesBridesideDealPageStages) return sorted;
    return sorted.filter((s) => {
      if (s.id === formData.stageId) return true;
      if (isNumberReceivedStageName(s.name)) return false;
      if (isLeadInStageName(s.name)) return false;
      return true;
    });
  }, [selectedPipeline?.stages, shouldHideSalesBridesideDealPageStages, formData.stageId]);

  const shouldShowSpecialDealFields =
    selectedPipeline?.organization?.id === SPECIAL_FIELDS_ORGANIZATION_ID;

  const selectedStage = useMemo(() => {
    if (!formData.stageId || !selectedPipeline) return null;
    return selectedPipeline.stages?.find((s) => s.id === formData.stageId) || null;
  }, [formData.stageId, selectedPipeline]);

  const showDealBudgetValueBreakdownGrid = useMemo(() => {
    if (!deal) return false;
    return (
      organizationHasTbsServiceBudgetDetail(deal.organizationId) ||
      dealHasAnyServiceBudgetOrValue(deal)
    );
  }, [deal]);

  const visibleDealBudgetServiceTypes = useMemo(() => {
    if (!deal) return ALL_TBS_SERVICE_BREAKDOWN_TYPES;
    return getVisibleServiceTypesForDealBudgetDetail(deal);
  }, [deal]);

  const displayedTotalBudget = useMemo(() => {
    if (!deal) return null;
    return getServiceManagerServiceTypeForOrganizationId(deal.organizationId)
      ? sumDealServiceBudgets(deal, visibleDealBudgetServiceTypes)
      : deal.totalBudget;
  }, [deal, visibleDealBudgetServiceTypes]);

  const displayedTotalValue = useMemo(() => {
    if (!deal) return null;
    return getServiceManagerServiceTypeForOrganizationId(deal.organizationId)
      ? sumDealServiceValues(deal, visibleDealBudgetServiceTypes)
      : deal.totalValue;
  }, [deal, visibleDealBudgetServiceTypes]);

  const hasAtLeastOneEventDate = useCallback((): boolean => {
    const normalizeDateValue = (value: unknown) => String(value ?? '').trim();

    const formDates = Array.isArray(formData.eventDates) ? formData.eventDates : [];
    if (formDates.some((date) => normalizeDateValue(date).length > 0)) {
      return true;
    }

    if (normalizeDateValue(formData.eventDate).length > 0) {
      return true;
    }

    if (deal) {
      const dealDates = Array.isArray(deal.eventDates) ? deal.eventDates : [];
      if (dealDates.some((date) => normalizeDateValue(date).length > 0)) {
        return true;
      }
      if (normalizeDateValue(deal.eventDate).length > 0) {
        return true;
      }
    }

    return false;
  }, [deal, formData.eventDate, formData.eventDates]);

  const showEventDateRequiredError = useCallback(() => {
    const message = 'Please add event date before marking this deal.';
    setErrorMessage(message);
    setShowErrorToast(true);
    setEditingField('eventDates');
    setTimeout(() => {
      setShowErrorToast(false);
      setErrorMessage(null);
    }, 5000);
  }, []);

  // Handle status update (WON/LOST/Reopen)
  const handleStatusUpdate = async (newStatus: 'WON' | 'LOST' | 'IN_PROGRESS') => {
    if (!id || isNewDeal || !deal) return;

    if (newStatus === 'WON' && !hasAtLeastOneEventDate()) {
      showEventDateRequiredError();
      return;
    }
    
    // If marking as LOST, show the modal to select a reason
    if (newStatus === 'LOST') {
      setShowMarkAsLostModal(true);
      return;
    }
    
    // Only validate when marking as WON (not when reopening)
    if (newStatus === 'WON') {
      // Note: We'll always show the modal to allow editing value, so no need to check hasDealValue here
      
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
              setErrorMessage(errorMessage);
              setShowErrorToast(true);
              // Auto-hide after 5 seconds
              setTimeout(() => {
                setShowErrorToast(false);
                setErrorMessage(null);
              }, 5000);
              return;
            }
          }
        }
      }
      
      try {
        const mappings = await calendarApi.getDealEventTypesByDate(Number(id));
        if (Array.isArray(mappings) && mappings.length > 0) {
          setWonModalEventMappings(mappings.map((mapping) => ({
            eventDate: mapping.eventDate || '',
            eventType: mapping.eventType || '',
            team: mapping.team || '',
          })));
        } else {
          setWonModalEventMappings([{
            eventDate: formData.eventDate || deal.eventDate || '',
            eventType: formData.eventType || deal.eventType || '',
            team: '',
          }]);
        }
      } catch (error) {
        console.warn('Failed to fetch deal event mapping for won modal:', error);
        setWonModalEventMappings([{
          eventDate: formData.eventDate || deal.eventDate || '',
          eventType: formData.eventType || deal.eventType || '',
          team: '',
        }]);
      }

      // Always show modal when marking as WON to allow editing value and commission
      setShowDealValueModal(true);
      return;
    }
    
    try {
      await dealsApi.updateStatus(Number(id), { status: newStatus });
      if (newStatus === 'IN_PROGRESS') {
        try {
          await calendarApi.deleteVendorEventsByDealId(Number(id));
        } catch (calendarDeleteError) {
          console.warn('Failed to delete calendar event type mappings on reopen:', calendarDeleteError);
        }
      }
      // Reload full deal data to get updated updatedAt timestamp
      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);
      setFormData((prev) => ({ ...prev, status: newStatus }));
    } catch (error: any) {
      console.error('Failed to update status:', error);
      const errorMessage = error?.response?.data?.message || error?.message || 'Failed to update status.';
      setErrorMessage(errorMessage);
      setShowErrorToast(true);
      setTimeout(() => {
        setShowErrorToast(false);
        setErrorMessage(null);
      }, 5000);
    }
  };

  const handleMarkAsLost = async (
    lostReason: string,
    dealValue?: number,
    clientBudget?: number,
    _pipelineIds?: number[],
    serviceOutcomes?: Array<{ serviceType: string; at?: string }>,
  ) => {
    if (!id || isNewDeal || !deal) return;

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
    
    try {
      if (serviceOutcomes && serviceOutcomes.length > 0) {
        await dealsApi.updateServiceCommercialStatus(
          Number(id),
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
      
      await dealsApi.updateStatus(Number(id), updatePayload);
      // Reload full deal data to get updated updatedAt timestamp
      const reloadedDealResponse = await dealsApi.get(Number(id));
      const reloadedDeal = reloadedDealResponse.deal;
      setDeal(reloadedDeal);
      setFormData((prev) => ({ ...prev, status: 'LOST' }));
      setShowMarkAsLostModal(false);
      
      // Show divert confirmation modal after marking as lost
      setShowDivertConfirmation(true);
    } catch (error: any) {
      console.error('Failed to mark deal as lost:', error);
      const errorMsg = formatDealApiErrorMessage(error) || 'Failed to mark deal as lost.';
      throw new Error(errorMsg);
    }
  };

  // Unused - kept for potential future use
  // const statusColors: Record<string, string> = {
  //   WON: '#ec4899',
  //   LOST: '#ef4444',
  //   IN_PROGRESS: '#8b5cf6',
  // };

  if (loading) {
    return <Loader message="Loading deal details..." size="large" />;
  }

  if (!isNewDeal && !deal) {
    return (
      <div className="deal-detail-container">
        <div className="deal-detail-error">Deal not found</div>
      </div>
    );
  }

  const openWonEditRequestModal = async () => {
    if (!deal) return;
    setWonEditReason('');
    const initialLabelIds = deal.labelIds && deal.labelIds.length > 0
      ? deal.labelIds
      : (deal.labelId ? [deal.labelId] : []);
    setWonEditLabelIds(initialLabelIds);
    setWonEditForm({
      name: deal.name ?? '',
      value: deal.value != null ? String(deal.value) : '',
      organizationId: deal.organizationId != null ? String(deal.organizationId) : '',
      pipelineId: deal.pipelineId != null ? String(deal.pipelineId) : '',
      stageId: deal.stageId != null ? String(deal.stageId) : '',
      source: deal.source ?? '',
      subSource: deal.subSource ?? '',
      venue: deal.venue ?? '',
      city: deal.city ?? '',
      phoneNumber: deal.phoneNumber ?? '',
      email: deal.email ?? '',
      commissionAmount: deal.commissionAmount != null ? String(deal.commissionAmount) : '',
      notes: deal.notes ?? '',
    });
    try {
      const mappings = await calendarApi.getDealEventTypesByDate(deal.id);
      if (Array.isArray(mappings) && mappings.length > 0) {
        const mappedRows = mappings.map((mapping) => ({
          eventDate: mapping.eventDate || '',
          eventType: mapping.eventType || '',
          team: mapping.team || '',
        }));
        setWonEditEventRows(mappedRows);
        setOriginalWonEditEventRows(mappedRows);
      } else {
        const fallbackRows = [
          {
            eventDate: deal.eventDate ? String(deal.eventDate).slice(0, 10) : '',
            eventType: deal.eventType || '',
            team: '',
          },
        ];
        setWonEditEventRows(fallbackRows);
        setOriginalWonEditEventRows(fallbackRows);
      }
    } catch (error) {
      console.warn('Failed to load calendar mappings for won edit permit modal:', error);
      const fallbackRows = [
        {
          eventDate: deal.eventDate ? String(deal.eventDate).slice(0, 10) : '',
          eventType: deal.eventType || '',
          team: '',
        },
      ];
      setWonEditEventRows(fallbackRows);
      setOriginalWonEditEventRows(fallbackRows);
    }
    setShowWonEditRequestModal(true);
  };

  return (
    <div className="deal-detail-container">
      {/* Toast Notification for Errors */}
      {showErrorToast && errorMessage && createPortal(
        <div className="deal-detail-toast-overlay" onClick={() => { setShowErrorToast(false); setErrorMessage(null); }}>
          <div className="deal-detail-toast" onClick={(e) => e.stopPropagation()}>
            <div className="deal-detail-toast-icon-wrapper">
              <svg className="deal-detail-toast-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M12 2L1 21H23L12 2Z" fill="#FCD34D" stroke="#F59E0B" strokeWidth="1.5"/>
                <path d="M12 9V13M12 17H12.01" stroke="#92400E" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </div>
            <div className="deal-detail-toast-content">
              <div className="deal-detail-toast-message">{errorMessage}</div>
            </div>
            <button 
              className="deal-detail-toast-close" 
              onClick={() => { setShowErrorToast(false); setErrorMessage(null); }}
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
      {/* Top Header Bar - Full Width */}
      <div className="deal-detail-header-bar">
        <div className="deal-header-left">
          <input
            type="text"
            className="deal-header-name-input"
            value={formData.name}
            onChange={(e) => handleFieldChange('name', e.target.value)}
            onBlur={(e) => void handleSaveDealName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            placeholder="Deal Name"
            disabled={savingName}
          />
          {!isNewDeal &&
            deal?.parentRmDealId != null &&
            deal.tbsServiceType &&
            String(deal.tbsServiceType).trim() !== '' && (
            <div
              style={{
                marginTop: 8,
                fontSize: 13,
                display: 'flex',
                flexWrap: 'wrap',
                gap: '10px',
                alignItems: 'center',
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1d4ed8',
                  fontSize: '13px',
                  fontWeight: 600,
                }}
              >
                {deal.tbsServiceType === 'PLANNING'
                  ? 'Planning'
                  : deal.tbsServiceType === 'DECOR'
                    ? 'Decor'
                    : deal.tbsServiceType === 'VENUE'
                      ? 'Venue'
                      : deal.tbsServiceType}
              </span>
            </div>
          )}
          {!isNewDeal && selectedStage && selectedPipeline && (
            <>
              {/* Stage Timeline - Similar to Kanban board */}
              <div className="deal-header-stage-timeline">
                {dealPageVisibleStages.map((stage) => {
                    const days = stageDurations[stage.id] ?? 0;
                    const isCurrentStage = stage.id === formData.stageId;
                    // A stage is considered visited if:
                    // 1. It has a recorded duration > 0, OR
                    // 2. It's the current stage, OR
                    // 3. It comes before the current stage (deal must have passed through it)
                    const currentStageOrder = selectedPipeline.stages?.find(s => s.id === formData.stageId)?.order ?? -1;
                    const hasBeenInStage = days > 0 || isCurrentStage || (currentStageOrder > -1 && stage.order < currentStageOrder);
                    
                    return (
                      <div
                        key={stage.id}
                        className={`deal-header-stage-timeline-item ${isCurrentStage ? 'current' : ''} ${hasBeenInStage ? 'visited' : ''}`}
                        onMouseEnter={(e) => {
                          setHoveredStageId(stage.id);
                          const rect = e.currentTarget.getBoundingClientRect();
                          setTooltipPosition({
                            top: rect.bottom + 8,
                            left: rect.left + rect.width / 2,
                          });
                        }}
                        onMouseLeave={() => {
                          setHoveredStageId(null);
                          setTooltipPosition(null);
                        }}
                        onClick={() => {
                          if (stage.id !== formData.stageId && deal && deal.id) {
                            void handleStageUpdate(deal.id, stage.id);
                          }
                        }}
                        style={{ cursor: stage.id !== formData.stageId ? 'pointer' : 'default' }}
                      >
                        <div className="deal-header-stage-timeline-days">
                          {hasBeenInStage ? `${days} day${days !== 1 ? 's' : ''}` : '0 days'}
                        </div>
                      </div>
                    );
                  })}
              </div>
              
              {/* Stage Selector Dropdown */}
              <div className="deal-header-stage-info" ref={stageDropdownRef}>
                <div 
                  className="deal-header-stage-display"
                  onClick={() => setIsStageDropdownOpen(!isStageDropdownOpen)}
                  style={{ cursor: 'pointer' }}
                  title="Click to change stage"
                >
              <span className="deal-header-pipeline-name">{selectedPipeline?.name || '—'}</span>
              <span className="deal-header-arrow">→</span>
              <span className="deal-header-stage-name">{selectedStage.name}</span>
                  <svg 
                    width="12" 
                    height="12" 
                    viewBox="0 0 12 12" 
                    fill="none" 
                    xmlns="http://www.w3.org/2000/svg" 
                    style={{ 
                      marginLeft: '6px',
                      transform: isStageDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                      transition: 'transform 0.2s'
                    }}
                  >
                    <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </div>
                {isStageDropdownOpen && selectedPipeline && (
                  <div className="deal-header-stage-dropdown">
                    <div className="deal-header-stage-dropdown-title">Select Stage</div>
                    {dealPageVisibleStages.map((stage) => (
                        <div
                          key={stage.id}
                          className={`deal-header-stage-dropdown-item ${stage.id === formData.stageId ? 'active' : ''}`}
                          onClick={async () => {
                            if (stage.id !== formData.stageId && deal && deal.id) {
                              setIsStageDropdownOpen(false);
                              await handleStageUpdate(deal.id, stage.id);
                            } else {
                              setIsStageDropdownOpen(false);
                            }
                          }}
                        >
                          {stage.name}
                        </div>
                      ))}
            </div>
                )}
              </div>
              
              {/* Tooltip for stage duration */}
              {hoveredStageId && tooltipPosition && selectedPipeline && createPortal(
                <div
                  className="deal-header-stage-tooltip"
                  style={{
                    position: 'fixed',
                    top: `${tooltipPosition.top}px`,
                    left: `${tooltipPosition.left}px`,
                    transform: 'translateX(-50%)',
                    zIndex: 10001,
                  }}
                >
                  <div className="deal-header-stage-tooltip-title">
                    {selectedPipeline.stages.find(s => s.id === hoveredStageId)?.name || 'Stage'}
                  </div>
                  <div className="deal-header-stage-tooltip-content">
                    {(() => {
                      const hoveredStage = selectedPipeline.stages?.find(s => s.id === hoveredStageId);
                      const currentStage = selectedPipeline.stages?.find(s => s.id === formData.stageId);
                      const currentStageOrder = currentStage?.order ?? -1;
                      const hoveredStageOrder = hoveredStage?.order ?? -1;
                      const days = stageDurations[hoveredStageId] ?? 0;
                      
                      // Check if deal has been in this stage
                      const hasBeenInStage = days > 0 || hoveredStageId === formData.stageId || (currentStageOrder > -1 && hoveredStageOrder < currentStageOrder);
                      
                      if (days > 0) {
                        return `This deal has been in this stage for ${days} day${days !== 1 ? 's' : ''}`;
                      } else if (hoveredStageId === formData.stageId) {
                        return 'This deal is currently in this stage';
                      } else if (hasBeenInStage) {
                        return 'This deal has been in this stage (duration not yet calculated)';
                      } else {
                        return 'This deal has not been in this stage yet';
                      }
                    })()}
                  </div>
                </div>,
                document.body
              )}
            </>
          )}
        </div>
        <div className="deal-header-right">
          {!isNewDeal && (
            <>
              {isPresalesUser ? (
                <div className="deal-owner-dropdown-wrapper">
                  <div
                    className="deal-owner-button deal-owner-readonly"
                    title="Deal owner (read-only)"
                    aria-label="Deal owner"
                  >
                    {(() => {
                      const selectedOwner = selectedDealOwnerForHeader;
                      if (selectedOwner) {
                        return (
                          <>
                            <div className="deal-owner-avatar">
                              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                                <path d="M10 10C12.7614 10 15 7.76142 15 5C15 2.23858 12.7614 0 10 0C7.23858 0 5 2.23858 5 5C5 7.76142 7.23858 10 10 10Z" fill="currentColor"/>
                                <path d="M10 12C5.58172 12 2 14.6863 2 18C2 18.5523 2.44772 19 3 19H17C17.5523 19 18 18.5523 18 18C18 14.6863 14.4183 12 10 12Z" fill="currentColor"/>
                              </svg>
                            </div>
                            <div className="deal-owner-info">
                              <div className="deal-owner-name">
                                {selectedOwner.firstName} {selectedOwner.lastName}
                              </div>
                              <div className="deal-owner-role">Owner</div>
                            </div>
                          </>
                        );
                      }
                      return (
                        <>
                          <div className="deal-owner-avatar">
                            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                              <path d="M10 10C12.7614 10 15 7.76142 15 5C15 2.23858 12.7614 0 10 0C7.23858 0 5 2.23858 5 5C5 7.76142 7.23858 10 10 10Z" fill="currentColor"/>
                              <path d="M10 12C5.58172 12 2 14.6863 2 18C2 18.5523 2.44772 19 3 19H17C17.5523 19 18 18.5523 18 18C18 14.6863 14.4183 12 10 12Z" fill="currentColor"/>
                            </svg>
                          </div>
                          <div className="deal-owner-info">
                            <div className="deal-owner-name">No owner assigned</div>
                            <div className="deal-owner-role">—</div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              ) : (
              <>
              {/* Owner Dropdown */}
              <div className="deal-owner-dropdown-wrapper" ref={ownerDropdownRef}>
              <button
                type="button"
                className="deal-owner-button"
                onClick={() => {
                  setIsOwnerDropdownOpen(!isOwnerDropdownOpen);
                  if (!isOwnerDropdownOpen) {
                    setOwnerSearchQuery('');
                  }
                }}
              >
                {(() => {
                  const selectedOwner = selectedDealOwnerForHeader;
                  if (selectedOwner) {
                    return (
                      <>
                        <div className="deal-owner-avatar">
                          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                            <path d="M10 10C12.7614 10 15 7.76142 15 5C15 2.23858 12.7614 0 10 0C7.23858 0 5 2.23858 5 5C5 7.76142 7.23858 10 10 10Z" fill="currentColor"/>
                            <path d="M10 12C5.58172 12 2 14.6863 2 18C2 18.5523 2.44772 19 3 19H17C17.5523 19 18 18.5523 18 18C18 14.6863 14.4183 12 10 12Z" fill="currentColor"/>
                          </svg>
                        </div>
                        <div className="deal-owner-info">
                          <div className="deal-owner-name">
                            {selectedOwner.firstName} {selectedOwner.lastName}
                          </div>
                          <div className="deal-owner-role">Owner</div>
                        </div>
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="deal-owner-arrow" style={{ transform: isOwnerDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
                          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </>
                    );
                  }
                  return (
                    <>
                      <div className="deal-owner-avatar">
                        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                          <path d="M10 10C12.7614 10 15 7.76142 15 5C15 2.23858 12.7614 0 10 0C7.23858 0 5 2.23858 5 5C5 7.76142 7.23858 10 10 10Z" fill="currentColor"/>
                          <path d="M10 12C5.58172 12 2 14.6863 2 18C2 18.5523 2.44772 19 3 19H17C17.5523 19 18 18.5523 18 18C18 14.6863 14.4183 12 10 12Z" fill="currentColor"/>
                        </svg>
                      </div>
                      <div className="deal-owner-info">
                        <div className="deal-owner-name">Select Owner</div>
                        <div className="deal-owner-role">—</div>
                      </div>
                      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className="deal-owner-arrow" style={{ transform: isOwnerDropdownOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
                        <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </>
                  );
                })()}
              </button>
              {isOwnerDropdownOpen && (
                <div className="deal-owner-dropdown">
                  <div className="deal-owner-dropdown-title">Transfer ownership</div>
                  <div className="deal-owner-dropdown-search">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}>
                      <path d="M7 12C9.76142 12 12 9.76142 12 7C12 4.23858 9.76142 2 7 2C4.23858 2 2 4.23858 2 7C2 9.76142 4.23858 12 7 12Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    <input
                      type="text"
                      placeholder="Search"
                      value={ownerSearchQuery}
                      onChange={(e) => setOwnerSearchQuery(e.target.value)}
                      className="deal-owner-search-input"
                      autoFocus
                    />
                  </div>
                  <div className="deal-owner-dropdown-list">
                    {transferOwnershipUsers
                      .filter(user => {
                        if (!ownerSearchQuery.trim()) return true;
                        const searchLower = ownerSearchQuery.toLowerCase();
                        const fullName = `${user.firstName} ${user.lastName}`.toLowerCase();
                        const email = (user.email || '').toLowerCase();
                        return fullName.includes(searchLower) || email.includes(searchLower);
                      })
                      .map(user => {
                        const stored = getStoredUser();
                        const isSelected = user.id === formData.ownerId;
                        const isCurrentUser = stored?.userId === user.id;
                        return (
                          <div
                            key={user.id}
                            className={`deal-owner-dropdown-item ${isSelected ? 'selected' : ''}`}
                            onClick={() => {
                              void handleOwnerSelect(user.id);
                            }}
                          >
                            <div className="deal-owner-item-content">
                              <div className="deal-owner-item-name">
                                {user.firstName} {user.lastName}{isCurrentUser ? ' (You)' : ''}
                              </div>
                              {user.email && (
                                <div className="deal-owner-item-email">{user.email}</div>
                              )}
                            </div>
                            {isSelected && (
                              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ color: '#3b82f6' }}>
                                <path d="M13.3333 4L6 11.3333L2.66667 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}
              </div>
              </>
              )}
              <div className="deal-header-status-actions">
                {formData.status === 'IN_PROGRESS' && (
                  <>
                    <button
                      className="deal-status-btn deal-status-btn-won"
                      onClick={() => handleStatusUpdate('WON')}
                    >
                      WON
                    </button>
                    <button
                      className="deal-status-btn deal-status-btn-lost"
                      onClick={() => handleStatusUpdate('LOST')}
                    >
                      LOST
                    </button>
                  </>
                )}
                {formData.status === 'LOST' && (
                  <>
                    <span className="deal-status-badge deal-status-badge-lost">LOST</span>
                    <button
                      type="button"
                      className="deal-status-btn deal-status-btn-reopen"
                      onClick={() => void handleStatusUpdate('IN_PROGRESS')}
                    >
                      Reopen
                    </button>
                  </>
                )}
                {isAdminUser && formData.status === 'WON' && (
                  <>
                    <span className="deal-status-badge deal-status-badge-won">WON</span>
                    <button
                      type="button"
                      className="deal-status-btn deal-status-btn-reopen"
                      onClick={() => void handleStatusUpdate('IN_PROGRESS')}
                    >
                      Reopen
                    </button>
                  </>
                )}
                {deal && (
                  <button
                    type="button"
                    className="deal-status-btn deal-status-btn-divert"
                    onClick={() => {
                      setIsDivertModalOpen(true);
                    }}
                  >
                    Divert deal
                  </button>
                )}
              </div>
            </>
          )}
          <button className="deal-close-button" onClick={() => {
            if (isNewDeal && personIdFromQuery) {
              navigate(`/persons/${personIdFromQuery}`);
            } else {
              navigate('/deals');
            }
          }}>
            ×
          </button>
        </div>
      </div>

      {/* Main Content - Two Halves */}
      <div className="deal-detail-main">
        {/* Left Sidebar */}
        <div className={`deal-detail-left ${deal?.status === 'WON' && !isAdminUser ? 'deal-detail-left-locked' : ''}`}>
          {deal?.status === 'WON' && !isAdminUser && (
            <div className="deal-locked-banner" role="note" aria-live="polite">
              <span className="deal-locked-banner-icon" aria-hidden="true">🔒</span>
              <span className="deal-locked-banner-text">
                Won deal fields are locked. Use "Edit Won Deal" to request changes.
              </span>
              <button
                type="button"
                className="deal-locked-banner-btn"
                onClick={() => void openWonEditRequestModal()}
              >
                Edit Permit
              </button>
            </div>
          )}
          {/* Summary Section */}
          <div className="deal-section">
            <div className="deal-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="deal-section-title" onClick={() => setSummaryExpanded(!summaryExpanded)} style={{ cursor: 'pointer', flex: 1 }}>
                {summaryExpanded ? '▼' : '▶'} Summary
              </span>
            </div>
            {summaryExpanded && (
              <div className="deal-section-content">
                {/* Deal Value */}
                <div className="deal-field-row">
                  {editingField === 'value' ? (
                    <div className="deal-field-with-icon-input">
                      <span className="deal-field-icon">₹</span>
                      <input
                        type="number"
                        className="deal-field-input"
                        value={formData.value}
                        onChange={(e) => handleFieldChange('value', e.target.value)}
                        onFocus={(e) => {
                          // If value is exactly zero, clear it so the next key starts fresh.
                          if (formData.value === '0') {
                            handleFieldChange('value', '');
                            return;
                          }
                          // Otherwise select all to make overwrite behavior natural.
                          e.currentTarget.select();
                        }}
                        onBlur={() => void handleSummaryFieldBlur()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            void handleSummaryFieldBlur();
                          }
                        }}
                        autoFocus
                      />
                    </div>
                  ) : (
                    <div className="deal-field-display" onClick={() => setEditingField('value')}>
                      <span className="deal-field-icon">₹</span>
                      <span className="deal-field-text">{formatCurrency(parseFloat(formData.value || '0'))}</span>
                    </div>
                  )}
                </div>

                {/* Lost reason */}
                {deal?.status === 'LOST' && deal.lostReason && (
                  <div className="deal-field-row">
                    <div className="deal-field-display deal-field-display-highlighted">
                      <span className="deal-field-icon">❌</span>
                      <span className="deal-field-text deal-field-text-highlighted">
                        Lost reason: {deal.lostReason}
                      </span>
                    </div>
                  </div>
                )}

                {/* Client Budget - Highlighted (only shown when deal is lost with reason Budget) */}
                {deal?.clientBudget != null && deal.clientBudget > 0 && (
                  <div className="deal-field-row">
                    <div className="deal-field-display deal-field-display-highlighted">
                      <span className="deal-field-icon">💰</span>
                      <span className="deal-field-text deal-field-text-highlighted">
                        Client Budget: {formatCurrency(deal.clientBudget)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Associated Person - Clickable */}
                <div className="deal-field-row">
                  {person ? (
                    <div 
                      className="deal-field-display" 
                      style={{ cursor: 'pointer', color: '#2563eb' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (formData.personId) {
                          navigate(`/persons/${formData.personId}`);
                        }
                      }}
                    >
                      <span className="deal-field-icon">👤</span>
                      <span className="deal-field-text" style={{ textDecoration: 'underline' }}>{person.name}</span>
                    </div>
                  ) : (
                    <div className="deal-field-display">
                      <span className="deal-field-icon">👤</span>
                      <span className="deal-field-text">—</span>
                    </div>
                  )}
                </div>

                {/* Linked person phone & Instagram — same icon+text row as value / person (read-only) */}
                {(person || formData.personId) && (
                  <>
                    <div className="deal-field-row">
                      <div className="deal-field-display deal-field-display--readonly" aria-label="Phone">
                        <span className="deal-field-icon deal-field-icon--material" aria-hidden="true">
                          <PhoneOutlined sx={{ fontSize: 20, color: '#64748b' }} />
                        </span>
                        <span
                          className={`deal-field-text deal-field-text--readonly${
                            !(person?.phone || formData.phoneNumber || '').trim()
                              ? ' deal-field-text--readonly-muted'
                              : ''
                          }`}
                        >
                          {(person?.phone || formData.phoneNumber || '').trim() ||
                            'No phone added. Please update in Person details.'}
                        </span>
                      </div>
                    </div>
                    <div className="deal-field-row">
                      <div className="deal-field-display deal-field-display--readonly" aria-label="Instagram">
                        <span className="deal-field-icon deal-field-icon--material" aria-hidden="true">
                          <Instagram sx={{ fontSize: 20, color: '#64748b' }} />
                        </span>
                        {(() => {
                          const igRaw = (person?.instagramId || '').trim();
                          if (!igRaw) {
                            return (
                              <span className="deal-field-text deal-field-text--readonly deal-field-text--readonly-muted">
                                No Instagram added. Please update in Person details.
                              </span>
                            );
                          }
                          const igHref = /^https?:\/\//i.test(igRaw)
                            ? igRaw
                            : `https://www.instagram.com/${encodeURIComponent(igRaw.replace(/^@/, ''))}/`;
                          return (
                            <a
                              href={igHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="deal-field-text deal-field-text--readonly"
                              style={{ color: '#2563eb', textDecoration: 'underline' }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {igRaw}
                            </a>
                          );
                        })()}
                      </div>
                    </div>
                  </>
                )}

                {/* Set Deal Probability */}
                <div className="deal-field-row">
                  {editingField === 'probability' ? (
                    <div className="deal-field-with-icon-input">
                      <span className="deal-field-icon">⚖️</span>
                      <input
                        type="number"
                        className="deal-field-input"
                        min="0"
                        max="100"
                        value={formData.probability ?? ''}
                        onChange={(e) => handleFieldChange('probability', e.target.value ? Number(e.target.value) : null)}
                        onBlur={() => void handleSummaryFieldBlur()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            void handleSummaryFieldBlur();
                          }
                        }}
                        autoFocus
                        placeholder="0-100"
                      />
                    </div>
                  ) : (
                    <div 
                      className="deal-field-display" 
                      onClick={() => setEditingField('probability')}
                      style={{ cursor: 'pointer', color: '#2563eb' }}
                    >
                      <span className="deal-field-icon">⚖️</span>
                      <span className="deal-field-text">
                        {formData.probability !== null && formData.probability !== undefined 
                          ? `${formData.probability}%` 
                          : 'Set deal probability'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Set Expected Close Date */}
                <div className="deal-field-row">
                  {editingField === 'expectedCloseDate' ? (
                    <div className="deal-field-with-icon-input">
                      <span className="deal-field-icon">📅</span>
                      <input
                        type="date"
                        className="deal-field-input"
                        value={formData.expectedCloseDate || ''}
                        onChange={(e) => handleFieldChange('expectedCloseDate', e.target.value || null)}
                        onBlur={() => void handleSummaryFieldBlur()}
                        autoFocus
                      />
                    </div>
                  ) : (
                    <div 
                      className="deal-field-display" 
                      onClick={() => setEditingField('expectedCloseDate')}
                      style={{ cursor: 'pointer', color: '#2563eb' }}
                    >
                      <span className="deal-field-icon">📅</span>
                      <span className="deal-field-text">
                        {formData.expectedCloseDate 
                          ? new Date(formData.expectedCloseDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                          : 'Set expected close date'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Associate Organization - Clickable */}
                <div className="deal-field-row">
                  {selectedOrganization ? (
                    <div 
                      className="deal-field-display" 
                      style={{ cursor: 'pointer', color: '#2563eb' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate('/organizations');
                      }}
                    >
                      <span className="deal-field-icon">🏢</span>
                      <span className="deal-field-text" style={{ textDecoration: 'underline' }}>{selectedOrganization.name}</span>
                    </div>
                  ) : (
                    <div className="deal-field-display">
                      <span className="deal-field-icon">🏢</span>
                      <span className="deal-field-text">—</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {!isNewDeal && deal && (
            <div className="deal-section">
              <div
                className="deal-section-header"
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  className="deal-section-title"
                  onClick={() => setBudgetValueExpanded(!budgetValueExpanded)}
                  style={{ cursor: 'pointer', flex: 1 }}
                >
                  {budgetValueExpanded ? '▼' : '▶'} Budget & value
                </span>
              </div>
              {budgetValueExpanded && (
                <div className="deal-section-content deal-budget-value-section">
                  <div className="deal-budget-value-row">
                    <span className="deal-budget-value-label">Deal value</span>
                    <span className="deal-budget-value-amount deal-budget-value-amount--primary">
                      {formatCurrency(deal.value ?? 0)}
                    </span>
                  </div>
                  {displayedTotalBudget != null && (
                    <div className="deal-budget-value-row">
                      <span className="deal-budget-value-label">Total budget</span>
                      <span className="deal-budget-value-amount deal-budget-value-amount--budget">
                        {formatCurrency(displayedTotalBudget)}
                      </span>
                    </div>
                  )}
                  {displayedTotalValue != null && (
                    <div className="deal-budget-value-row">
                      <span className="deal-budget-value-label">Total value</span>
                      <span className="deal-budget-value-amount deal-budget-value-amount--value">
                        {formatCurrency(displayedTotalValue)}
                      </span>
                    </div>
                  )}
                  {showDealBudgetValueBreakdownGrid && (
                    <div className="deal-budget-value-services">
                      <div className="deal-budget-value-services-title">Services</div>
                      {(
                        [
                          { key: 'PLANNING' as const, label: 'Planning' as const },
                          { key: 'DECOR' as const, label: 'Decor' as const },
                          { key: 'VENUE' as const, label: 'Venue' as const },
                        ] as const
                      )
                        .filter(({ key }) => visibleDealBudgetServiceTypes.includes(key))
                        .map(({ key, label }) => {
                          const budget = getDealServiceBudget(deal, key);
                          const value = getDealServiceValue(deal, key);
                          const assignment = deal.serviceAssignments?.find((x) => normalizeTbsServiceTypeKey(x.serviceType) === key);
                          const serviceDeal = deal.serviceDeals?.find((x) => normalizeTbsServiceTypeKey(x.serviceType) === key);
                          const serviceDealOutcome = dealStatusToServiceOutcome(serviceDeal?.status);
                          let svcStatus: 'OPEN' | 'WON' | 'LOST' = 'OPEN';
                          if (assignment) svcStatus = getCommercialServiceOutcome(assignment);
                          else if (serviceDealOutcome) svcStatus = serviceDealOutcome;
                          else if ((deal.serviceAssignments?.length ?? 0) > 0 || (deal.serviceDeals?.length ?? 0) > 0) svcStatus = 'OPEN';
                          else if (deal.status === 'WON') svcStatus = 'WON';
                          else if (deal.status === 'LOST') svcStatus = 'LOST';
                          return (
                            <div key={key} className="deal-budget-value-service-block">
                              <div className="deal-budget-value-service-head">
                                <span className="deal-budget-value-service-name">{label}</span>
                                <span
                                  className={`deal-budget-value-pill deal-budget-value-pill--${svcStatus.toLowerCase()}`}
                                >
                                  {svcStatus}
                                </span>
                              </div>
                              <div className="deal-budget-value-service-metrics">
                                <div className="deal-budget-value-metric-cell">
                                  <span className="deal-budget-value-metric-label">Budget</span>
                                  <span className="deal-budget-value-metric-value deal-budget-value-metric-value--budget">
                                    {formatCurrency(budget ?? 0)}
                                  </span>
                                </div>
                                <div className="deal-budget-value-metric-cell">
                                  <span className="deal-budget-value-metric-label">Value</span>
                                  <span className="deal-budget-value-metric-value deal-budget-value-metric-value--value">
                                    {formatCurrency(value ?? 0)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      <div className="deal-budget-value-totals">
                        <div className="deal-budget-value-row">
                          <span className="deal-budget-value-label">Budget total</span>
                          <span className="deal-budget-value-amount deal-budget-value-amount--budget">
                            {formatCurrency(sumDealServiceBudgets(deal, visibleDealBudgetServiceTypes))}
                          </span>
                        </div>
                        <div className="deal-budget-value-row">
                          <span className="deal-budget-value-label">Value total</span>
                          <span className="deal-budget-value-amount deal-budget-value-amount--value">
                            {formatCurrency(sumDealServiceValues(deal, visibleDealBudgetServiceTypes))}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Labels Section */}
          <div className="deal-section">
            <div className="deal-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="deal-section-title" onClick={() => setLabelsExpanded(!labelsExpanded)} style={{ cursor: 'pointer', flex: 1 }}>
                {labelsExpanded ? '▼' : '▶'} 🏷️ LABELS
              </span>
            </div>
            {labelsExpanded && (
            <div className="deal-section-content">
              <div style={{ position: 'relative' }}>
                {/* Display selected labels */}
                {selectedLabelIds.length > 0 && (
                  <div style={{ marginBottom: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {selectedLabelIds.map((labelId) => {
                      const label = labels.find(l => l.id === labelId);
                      if (!label) {
                        console.warn(`Label with ID ${labelId} not found in labels list. Available labels:`, labels.map(l => ({ id: l.id, name: l.name })));
                        return null;
                      }
                      return (
                        <span
                          key={labelId}
                          style={{
                            backgroundColor: (label.color || '#1976d2') + '20',
                            color: label.color || '#1976d2',
                            padding: '4px 10px',
                            borderRadius: '12px',
                            fontSize: '12px',
                            fontWeight: 500,
                            border: `1px solid ${label.color || '#1976d2'}`,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {label.name}
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const newLabelIds = selectedLabelIds.filter(id => id !== labelId);
                              setSelectedLabelIds(newLabelIds);
                              // Auto-save when removing a label
                              await handleSaveLabels(newLabelIds);
                            }}
                            disabled={savingLabels}
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: savingLabels ? 'not-allowed' : 'pointer',
                              padding: '0 2px',
                              fontSize: '14px',
                              color: label.color || '#1976d2',
                              lineHeight: 1,
                              opacity: savingLabels ? 0.6 : 1,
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
                  style={{
                    padding: '8px 14px',
                    border: '1px solid #d1d5db',
                    borderRadius: '6px',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#374151',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    width: '100%',
                    textAlign: 'left',
                  }}
                >
                  <span>🏷️</span>
                  {selectedLabelIds.length > 0 
                    ? `${selectedLabelIds.length} label${selectedLabelIds.length > 1 ? 's' : ''} selected` 
                    : 'Select label'}
                </button>
                {labelsDropdownOpen && (
                  <>
                    <div 
                      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999 }}
                      onClick={async () => {
                        // Auto-save when clicking outside the dropdown
                        await handleSaveLabels();
                        setLabelsDropdownOpen(false);
                      }}
                    />
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      minWidth: '200px',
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
                                  // Auto-save will happen when clicking outside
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
            )}
          </div>

          {/* Associations Section */}
          <div className="deal-section">
            <div className="deal-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="deal-section-title" onClick={() => setAssociationsExpanded(!associationsExpanded)} style={{ cursor: 'pointer', flex: 1 }}>
                {associationsExpanded ? '▼' : '▶'} ASSOCIATIONS
              </span>
            </div>
            {associationsExpanded && (
              <div className="deal-section-content">
                <div className="deal-field-row">
                  <span className="deal-field-label">Client</span>
                  <div className="deal-field-text">
                    {person ? person.name : (formData.personId ? `Person ID: ${formData.personId}` : '')}
                  </div>
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Organization</span>
                  {editingField === 'organizationId' ? (
                    <select
                      className="deal-field-input"
                      value={formData.organizationId || ''}
                      onChange={(e) => handleFieldChange('organizationId', e.target.value ? Number(e.target.value) : null)}
                      onBlur={() => setEditingField(null)}
                      autoFocus
                    >
                      <option value=""></option>
                      {organizations.map((org) => (
                        <option key={org.id} value={org.id}>{org.name}</option>
                      ))}
                    </select>
                  ) : (
                      <span className="deal-field-text" onClick={() => setEditingField('organizationId')}>
                      {selectedOrganization ? selectedOrganization.name : (formData.organizationId === null ? '' : '—')}
                      </span>
                  )}
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Pipeline</span>
                  {editingField === 'pipelineId' ? (
                    <select
                      className="deal-field-input"
                      value={formData.pipelineId || ''}
                      onChange={(e) => handleFieldChange('pipelineId', e.target.value ? Number(e.target.value) : null)}
                      onBlur={() => setEditingField(null)}
                      autoFocus
                    >
                      <option value=""></option>
                      {pipelines.map((pipeline) => (
                        <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>
                      ))}
                    </select>
                  ) : (
                      <span className="deal-field-text" onClick={() => setEditingField('pipelineId')}>
                      {selectedPipeline ? selectedPipeline.name : ''}
                      </span>
                  )}
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Stage</span>
                  {editingField === 'stageId' ? (
                    <select
                      className="deal-field-input"
                      value={formData.stageId || ''}
                      onChange={async (e) => {
                        const newStageId = e.target.value ? Number(e.target.value) : null;
                        if (newStageId && deal && deal.id && newStageId !== deal.stageId) {
                          setEditingField(null);
                          await handleStageUpdate(deal.id, newStageId);
                        } else {
                          handleFieldChange('stageId', newStageId);
                          setEditingField(null);
                        }
                      }}
                      onBlur={() => setEditingField(null)}
                      autoFocus
                    >
                      <option value=""></option>
                      {selectedPipeline ? dealPageVisibleStages.map((stage) => (
                        <option key={stage.id} value={stage.id}>{stage.name}</option>
                      )) : pipelines.flatMap((p) => p.stages || []).map((stage) => (
                        <option key={stage.id} value={stage.id}>{stage.name}</option>
                      ))}
                    </select>
                  ) : (
                      <span className="deal-field-text" onClick={() => setEditingField('stageId')} style={{ cursor: 'pointer' }}>
                      {selectedStage ? selectedStage.name : ''}
                      </span>
                  )}
                </div>
                {/* Deal Source */}
                <div className="deal-field-row">
                  <span className="deal-field-label">Source</span>
                  <select
                    className="deal-field-input"
                    value={formData.source || ''}
                    onChange={async (e) => {
                      const newSource = e.target.value;
                      handleFieldChange('source', newSource);
                      const newSubSource = newSource !== 'Direct' ? '' : formData.subSource;
                      if (newSource !== 'Direct') {
                        handleFieldChange('subSource', '');
                      }
                      // Auto-save on change with new values
                      await handleSaveSourceAndSubSource(newSource, newSubSource);
                    }}
                    disabled={savingAssociations}
                  >
                    <option value=""></option>
                    {DEAL_SOURCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                {/* Deal Sub-Source (only shown if source is Direct) */}
                {formData.source === 'Direct' && (
                  <div className="deal-field-row">
                    <span className="deal-field-label">Sub-Source</span>
                    <select
                      className="deal-field-input"
                      value={formData.subSource || ''}
                      onChange={async (e) => {
                        const newSubSource = e.target.value;
                        handleFieldChange('subSource', newSubSource);
                        // Auto-save on change with new value
                        await handleSaveSourceAndSubSource(formData.source, newSubSource);
                      }}
                      disabled={savingAssociations}
                    >
                      <option value=""></option>
                      {DEAL_SUB_SOURCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                )}
                {/* Diverted Deal Information */}
                {deal?.referencedDealId && deal?.referencedPipelineId && (
                  <div className="deal-field-row" style={{ 
                    marginTop: '16px', 
                    paddingTop: '16px', 
                    borderTop: '1px solid #e5e7eb',
                    backgroundColor: '#fef3c7',
                    padding: '12px',
                    borderRadius: '8px'
                  }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <span className="deal-field-label" style={{ fontWeight: 600, color: '#92400e' }}>
                        🔄 Diverted Deal Information
                      </span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '14px' }}>
                        <div>
                          <span style={{ fontWeight: 500, color: '#78350f' }}>From Pipeline: </span>
                          <span style={{ color: '#92400e' }}>
                            {originalPipeline ? originalPipeline.name : `Pipeline ID: ${deal.referencedPipelineId}`}
                          </span>
                        </div>
                        <div>
                          <span style={{ fontWeight: 500, color: '#78350f' }}>Original Deal ID: </span>
                          <span style={{ color: '#92400e' }}>{deal.referencedDealId}</span>
                        </div>
                        {originalPipeline?.organization && (
                          <div>
                            <span style={{ fontWeight: 500, color: '#78350f' }}>Organization: </span>
                            <span style={{ color: '#92400e' }}>{originalPipeline.organization.name}</span>
                          </div>
                        )}
                        <div>
                          <span style={{ fontWeight: 500, color: '#78350f' }}>Diverted On: </span>
                          <span style={{ color: '#92400e' }}>
                            {deal.createdAt ? new Date(deal.createdAt).toLocaleDateString('en-US', { 
                              year: 'numeric', 
                              month: 'long', 
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            }) : 'N/A'}
                          </span>
                        </div>
                        {deal.createdByName && (
                          <div>
                            <span style={{ fontWeight: 500, color: '#78350f' }}>Diverted By: </span>
                            <span style={{ color: '#92400e' }}>{deal.createdByName}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Event Information Section */}
          <div className="deal-section">
            <div
              className="deal-section-header"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <span
                className="deal-section-title"
                onClick={() => setEventInfoExpanded(!eventInfoExpanded)}
                style={{ cursor: 'pointer', flex: 1 }}
              >
                {eventInfoExpanded ? '▼' : '▶'} EVENT INFORMATION
              </span>
            </div>
            {eventInfoExpanded && (
              <div className="deal-section-content">
                <div className="deal-field-row">
                  <span className="deal-field-label">Venue</span>
                  {editingField === 'venue' ? (
                    <div 
                      style={{ width: '100%' }}
                      onBlur={async (e) => {
                        // Only save if focus is moving outside the venue editing area
                        // Check if the related target is not within this div
                        const currentTarget = e.currentTarget;
                        const relatedTarget = e.relatedTarget as Node | null;
                        if (relatedTarget && !currentTarget.contains(relatedTarget)) {
                          await handleSaveEventInfo(undefined, formData.venue);
                          setEditingField(null);
                        }
                      }}
                    >
                      <VenueAutocomplete
                        value={formData.venue || ''}
                        onChange={(value) => handleFieldChange('venue', value)}
                        placeholder="Search for a venue..."
                        onSelect={async (venue) => {
                          // Auto-save when venue is selected from dropdown
                          // Use the venue description from the selected venue
                          await handleSaveEventInfo(undefined, venue.description);
                        }}
                      />
                    </div>
                  ) : (
                      <span className="deal-field-text" onClick={() => setEditingField('venue')}>
                      {formData.venue || ''}
                      </span>
                  )}
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">City</span>
                  {editingField === 'city' ? (
                    <CityAutocomplete
                      value={formData.city || ''}
                      onChange={(value) => handleFieldChange('city', value)}
                      onSelect={async (city) => {
                        // Auto-save when city is selected from dropdown (including clear)
                        await handleSaveEventInfo(undefined, undefined, city);
                        setEditingField(null);
                      }}
                      showAllOnFocus
                      placeholder="Select a city"
                      autoFocus
                      className="deal-field-input"
                    />
                  ) : (
                    <span className="deal-field-text" onClick={() => setEditingField('city')}>
                      {formData.city || 'Click to add city'}
                    </span>
                  )}
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Event Date</span>
                  <div className="deal-date-input-container">
                    {editingField === 'eventDates' || eventDatePickerOpen ? (
                      <div 
                        style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}
                        onBlur={async (e) => {
                          // Save when focus leaves the entire event-dates editor
                          const currentTarget = e.currentTarget;
                          const relatedTarget = e.relatedTarget as Node | null;
                          if (!relatedTarget || !currentTarget.contains(relatedTarget)) {
                            await handleSaveEventInfo(undefined, undefined, undefined, undefined, formData.eventDates);
                            setEditingField(null);
                            setEventDatePickerOpen(false);
                          }
                        }}
                        onKeyDown={async (e) => {
                          // Also handle Escape key to close and save
                          if (e.key === 'Escape') {
                            await handleSaveEventInfo(undefined, undefined, undefined, undefined, formData.eventDates);
                            setEditingField(null);
                            setEventDatePickerOpen(false);
                          }
                        }}
                      >
                        {(formData.eventDates || []).map((date, index) => (
                          <div key={index} style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                            <input
                              type="date"
                              className="deal-field-input"
                              value={date || ''}
                              onChange={(e) => {
                                const newDates = [...(formData.eventDates || [])];
                                newDates[index] = e.target.value;
                                handleFieldChange('eventDates', newDates);
                              }}
                              style={{ flex: 1 }}
                              disabled={savingEventInfo}
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                const newDates = [...(formData.eventDates || [])];
                                newDates.splice(index, 1);
                                handleFieldChange('eventDates', newDates);
                                // Auto-save after removing a date
                                await handleSaveEventInfo(undefined, undefined, undefined, undefined, newDates);
                              }}
                              disabled={savingEventInfo}
                              style={{
                                padding: '4px 8px',
                                backgroundColor: '#ef4444',
                                color: 'white',
                                border: 'none',
                                borderRadius: '4px',
                                cursor: savingEventInfo ? 'not-allowed' : 'pointer',
                                fontSize: '12px',
                                opacity: savingEventInfo ? 0.6 : 1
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
                            handleFieldChange('eventDates', newDates);
                          }}
                          disabled={savingEventInfo}
                          style={{
                            padding: '6px 12px',
                            backgroundColor: '#ec4899',
                            color: 'white',
                            border: 'none',
                            borderRadius: '4px',
                            cursor: savingEventInfo ? 'not-allowed' : 'pointer',
                            fontSize: '12px',
                            alignSelf: 'flex-start',
                            opacity: savingEventInfo ? 0.6 : 1
                          }}
                        >
                          + Add Date
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {(formData.eventDates && formData.eventDates.length > 0) ? (
                          formData.eventDates.map((date, index) => (
                        <span 
                              key={index}
                          className="deal-field-text" 
                          onClick={() => {
                                setEditingField('eventDates');
                            setEventDatePickerOpen(true);
                          }}
                              style={{ cursor: 'pointer' }}
                            >
                              {date ? formatDateForDisplay(date) : 'No date'}
                            </span>
                          ))
                        ) : (
                          <span 
                            className="deal-field-text" 
                            onClick={() => {
                              setEditingField('eventDates');
                              setEventDatePickerOpen(true);
                            }}
                            style={{ cursor: 'pointer', color: '#9ca3af' }}
                          >
                            Click to add event dates
                        </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Event Type</span>
                  {editingField === 'eventType' ? (
                    <input
                      type="text"
                      className="deal-field-input"
                      value={formData.eventType || ''}
                      onChange={(e) => handleFieldChange('eventType', e.target.value)}
                      onBlur={async (e) => {
                        // Auto-save on blur
                        await handleSaveEventInfo(e.target.value);
                        setEditingField(null);
                      }}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      autoFocus
                      disabled={savingEventInfo}
                    />
                  ) : (
                      <span className="deal-field-text" onClick={() => setEditingField('eventType')}>
                      {formData.eventType || ''}
                      </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Created By Section */}
          {!isNewDeal && deal && (
            <div className="deal-section">
              <div className="deal-section-header" onClick={() => setCreatedByExpanded(!createdByExpanded)} style={{ cursor: 'pointer' }}>
                <span className="deal-section-title">
                  {createdByExpanded ? '▼' : '▶'} CREATED BY
                </span>
              </div>
              {createdByExpanded && (
                <div className="deal-section-content">
                  <div className="deal-field-row">
                    <span className="deal-field-label">Created By</span>
                    <div className="deal-field-text">
                      {deal.createdBy === 'BOT' ? (
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>🤖</span>
                          <span>Instagram Bot</span>
                        </span>
                      ) : deal.createdBy === 'USER' && deal.createdByName ? (
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>👤</span>
                          <span>{deal.createdByName}</span>
                        </span>
                      ) : deal.createdByUserId ? (
                        <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span>👤</span>
                          <span>{users.find(u => u.id === deal.createdByUserId)?.firstName} {users.find(u => u.id === deal.createdByUserId)?.lastName}</span>
                        </span>
                      ) : (
                        <span>—</span>
                      )}
                    </div>
                  </div>
                  {deal.createdAt && (
                    <div className="deal-field-row">
                      <span className="deal-field-label">Created At</span>
                      <span className="deal-field-text">
                        {new Date(deal.createdAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!isNewDeal && deal && crossPipelineSiblingReady && crossPipelineSibling === null && showCrossPipelineMissingCaption && (
            <div
              className="deal-section"
              style={{
                marginBottom: 16,
                padding: '10px 12px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 8,
                color: '#b91c1c',
                fontSize: 13,
                fontWeight: 600,
                lineHeight: 1.45,
                whiteSpace: 'nowrap',
              }}
            >
              {MISSING_ON_TBS_CAPTION}
            </div>
          )}

          {/* Linked deal on the *other* bride-style pipeline (Revaah ↔ The Bride Side, same person) */}
          {!isNewDeal && deal && crossPipelineSibling != null && (
            <div className="deal-section">
              <div
                className="deal-section-header"
                onClick={() => setLinkedDealExpanded(!linkedDealExpanded)}
                style={{ cursor: 'pointer' }}
              >
                <span className="deal-section-title">
                  {linkedDealExpanded ? '▼' : '▶'} LINKED DEAL —{' '}
                  {(crossPipelinePipelineLabel ?? '—').toUpperCase()}
                </span>
              </div>
              {linkedDealExpanded && (
                <div className="deal-section-content">
                  <div className="deal-field-row" style={{ marginBottom: 0 }}>
                    <span className="deal-field-label">Pipeline</span>
                    <span className="deal-field-text">{crossPipelinePipelineLabel ?? '—'}</span>
                  </div>
                  <div className="deal-field-row" style={{ marginBottom: 0 }}>
                    <span className="deal-field-label">Stage</span>
                    <span className="deal-field-text">{crossPipelineStageLabel ?? '—'}</span>
                  </div>
                  <div className="deal-field-row" style={{ marginBottom: 0 }}>
                    <span className="deal-field-label">Deal Value</span>
                    <span className="deal-field-text">
                      {formatCurrency(crossPipelineSibling.value ?? 0)}
                    </span>
                  </div>
                  <div className="deal-field-row" style={{ marginBottom: 0 }}>
                    <span className="deal-field-label">Owner</span>
                    <span className="deal-field-text">{crossPipelineOwnerLabel ?? '—'}</span>
                  </div>
                  <div className="deal-field-row" style={{ marginBottom: 0 }}>
                    <span className="deal-field-label">Status</span>
                    <span className="deal-field-text">
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 10px',
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          background:
                            crossPipelineSibling.status === 'WON'
                              ? '#dcfce7'
                              : crossPipelineSibling.status === 'LOST'
                                ? '#fee2e2'
                                : '#e0f2fe',
                          color:
                            crossPipelineSibling.status === 'WON'
                              ? '#166534'
                              : crossPipelineSibling.status === 'LOST'
                                ? '#991b1b'
                                : '#075985',
                        }}
                      >
                        {crossPipelineSibling.status === 'IN_PROGRESS'
                          ? 'Open'
                          : crossPipelineSibling.status === 'WON'
                            ? 'Won'
                            : crossPipelineSibling.status === 'LOST'
                              ? 'Lost'
                              : crossPipelineSibling.status || '—'}
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Copied RM deal status for original presales deal after Qualified */}
          {!isNewDeal && deal?.relationshipManagerDeals && deal.relationshipManagerDeals.length > 0 && (
            <div className="deal-section">
              <div
                className="deal-section-header"
                onClick={() => setRelationshipManagerDealsExpanded(!relationshipManagerDealsExpanded)}
                style={{ cursor: 'pointer' }}
              >
                <span className="deal-section-title">
                  {relationshipManagerDealsExpanded ? '▼' : '▶'} RM STATUS
                </span>
              </div>
              {relationshipManagerDealsExpanded && (
                <div className="deal-section-content">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {deal.relationshipManagerDeals.map((rm) => (
                      <div
                        key={rm.dealId}
                        style={{
                          padding: '12px 14px',
                          borderRadius: 8,
                          border: '1px solid #fde68a',
                          background: '#fffbeb',
                        }}
                      >
                        <div style={{ fontWeight: 600, marginBottom: 6 }}>
                          {rm.ownerDisplayName || 'Relationship Manager'}
                        </div>
                        <div className="deal-field-row" style={{ marginBottom: 0 }}>
                          <span className="deal-field-label">RM Deal</span>
                          <span className="deal-field-text">
                            <Link
                              to={`/deals/${rm.dealId}`}
                              style={{ fontWeight: 600, color: '#2563eb', textDecoration: 'none' }}
                            >
                              Open #{rm.dealId}
                            </Link>
                          </span>
                        </div>
                        <div className="deal-field-row" style={{ marginBottom: 0 }}>
                          <span className="deal-field-label">Pipeline</span>
                          <span className="deal-field-text">
                            {rm.pipelineName || (rm.pipelineId != null ? `Pipeline ${rm.pipelineId}` : '—')}
                          </span>
                        </div>
                        <div className="deal-field-row" style={{ marginBottom: 0 }}>
                          <span className="deal-field-label">Stage</span>
                          <span className="deal-field-text">
                            {rm.stageName || (rm.stageId != null ? `Stage ${rm.stageId}` : '—')}
                          </span>
                        </div>
                        <div className="deal-field-row" style={{ marginBottom: 0 }}>
                          <span className="deal-field-label">Status</span>
                          <span className="deal-field-text">{rm.status || '—'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Additional Information Section */}
          <div className="deal-section">
            <div className="deal-section-header" onClick={() => setAdditionalInfoExpanded(!additionalInfoExpanded)}>
              <span className="deal-section-title">
                {additionalInfoExpanded ? '▼' : '▶'} ADDITIONAL INFORMATION
              </span>
            </div>
            {additionalInfoExpanded && (
              <div className="deal-section-content">
              <div className="deal-field-row">
                <span className="deal-field-label">Phone</span>
                <input
                  type="text"
                  className="deal-field-input"
                  value={person?.phone || ''}
                  readOnly
                  placeholder={person?.phone || 'No phone added. Please update in Person details.'}
                  style={{ pointerEvents: 'auto', userSelect: 'text', cursor: 'text' }}
                />
              </div>
              <div className="deal-field-row">
                <span className="deal-field-label">Instagram</span>
                <input
                  type="text"
                  className="deal-field-input"
                  value={person?.instagramId || ''}
                  readOnly
                  placeholder={person?.instagramId || 'No Instagram added. Please update in Person details.'}
                  style={{ pointerEvents: 'auto', userSelect: 'text', cursor: 'text' }}
                />
              </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Commission</span>
                  {editingField === 'commissionAmount' ? (
                    <input
                      type="number"
                      className="deal-field-input"
                      value={formData.commissionAmount || ''}
                      onChange={(e) => handleFieldChange('commissionAmount', e.target.value)}
                      onBlur={() => setEditingField(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setEditingField(null);
                        }
                      }}
                      autoFocus
                    />
                  ) : (
                      <span className="deal-field-text" onClick={() => setEditingField('commissionAmount')}>
                      {formData.commissionAmount ? formatCurrency(parseFloat(formData.commissionAmount)) : ''}
                      </span>
                  )}
                </div>
                {shouldShowSpecialDealFields && (
                  <>
                    <div className="deal-field-row">
                      <span className="deal-field-label">Services</span>
                      <div ref={servicesDropdownRef} style={{ width: '100%', position: 'relative' }}>
                        <button
                          type="button"
                          className="deal-field-input"
                          onClick={() => setIsServicesDropdownOpen((prev) => !prev)}
                          style={{
                            textAlign: 'left',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span>
                            {[
                              formData.includePlanning ? 'Planning' : null,
                              formData.includeDecor ? 'Decor' : null,
                              formData.includeVenue ? 'Venue' : null,
                              formData.includeTotal ? 'Total' : null,
                            ].filter(Boolean).join(', ') || 'Select Services'}
                          </span>
                          <span style={{ marginLeft: '8px', color: '#6b7280' }}>{isServicesDropdownOpen ? '▲' : '▼'}</span>
                        </button>
                        {isServicesDropdownOpen && (
                          <div
                            style={{
                              marginTop: '6px',
                              border: '1px solid #d1d5db',
                              borderRadius: '8px',
                              background: '#fff',
                              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.1)',
                              overflow: 'hidden',
                              position: 'absolute',
                              zIndex: 20,
                              width: '100%',
                            }}
                          >
                            {[
                              { key: 'includePlanning', label: 'Planning' },
                              { key: 'includeDecor', label: 'Decor' },
                              { key: 'includeVenue', label: 'Venue' },
                              { key: 'includeTotal', label: 'Total' },
                            ].map((item) => {
                              const isSelected = Boolean(formData[item.key as keyof typeof formData]);
                              return (
                                <button
                                  key={item.key}
                                  type="button"
                                  onClick={() => {
                                    handleFieldChange(item.key, !isSelected);
                                    setIsServicesDropdownOpen(false);
                                  }}
                                  style={{
                                    width: '100%',
                                    border: 'none',
                                    borderBottom: '1px solid #f3f4f6',
                                    background: isSelected ? '#f3f4f6' : '#fff',
                                    textAlign: 'left',
                                    padding: '10px 12px',
                                    cursor: 'pointer',
                                    fontSize: '14px',
                                    color: '#1f2937',
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                  }}
                                >
                                  <span>{item.label}</span>
                                  <span style={{ color: isSelected ? '#111827' : '#d1d5db', fontWeight: 600 }}>
                                    {isSelected ? '✓' : ''}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                    {formData.includePlanning && (
                      <>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Planning Budget</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.planningBudget || ''}
                            onChange={(e) => handleFieldChange('planningBudget', e.target.value)}
                            onWheel={preventNumberInputScroll}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ planningBudget: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Planning Value</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.planningValue || ''}
                            onChange={(e) => handleFieldChange('planningValue', e.target.value)}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ planningValue: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Planning Refundable Token</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.planning_refundable_token || ''}
                            onChange={(e) => handleFieldChange('planning_refundable_token', e.target.value)}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ planning_refundable_token: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                      </>
                    )}
                    {formData.includeDecor && (
                      <>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Decor Budget</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.decorBudget || ''}
                            onChange={(e) => handleFieldChange('decorBudget', e.target.value)}
                            onWheel={preventNumberInputScroll}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ decorBudget: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Decor Value</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.decorValue || ''}
                            onChange={(e) => handleFieldChange('decorValue', e.target.value)}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ decorValue: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                      </>
                    )}
                    {formData.includeVenue && (
                      <>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Venue Budget</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.venueBudget || ''}
                            onChange={(e) => handleFieldChange('venueBudget', e.target.value)}
                            onWheel={preventNumberInputScroll}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ venueBudget: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Venue Value</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.venueValue || ''}
                            onChange={(e) => handleFieldChange('venueValue', e.target.value)}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ venueValue: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Venue Non-Refundable Token</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={formData.venue_non_refundable_token || ''}
                            onChange={(e) => handleFieldChange('venue_non_refundable_token', e.target.value)}
                            onBlur={() => void handleSaveServiceFields()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveServiceFields({ venue_non_refundable_token: e.currentTarget.value });
                                e.currentTarget.blur();
                              }
                            }}
                          />
                        </div>
                      </>
                    )}
                    {formData.includeTotal && (
                      <>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Total Budget</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={computedServiceTotals.totalBudget != null ? String(computedServiceTotals.totalBudget) : ''}
                            readOnly
                          />
                        </div>
                        <div className="deal-field-row">
                          <span className="deal-field-label">Total Value</span>
                          <input
                            type="number"
                            className="deal-field-input"
                            value={computedServiceTotals.totalValue != null ? String(computedServiceTotals.totalValue) : ''}
                            readOnly
                          />
                        </div>
                      </>
                    )}
                  </>
                )}
                <div className="deal-field-row">
                  <span className="deal-field-label">Source</span>
                  {editingField === 'source' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                      <select
                        className="deal-field-input"
                        value={formData.source || ''}
                        onChange={(e) => handleFieldChange('source', e.target.value)}
                        onBlur={() => setEditingField(null)}
                        autoFocus
                      >
                        <option value="">Select Source</option>
                        {DEAL_SOURCE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      {formData.source === 'Direct' && (
                        <select
                          className="deal-field-input"
                          value={formData.subSource || ''}
                          onChange={(e) => handleFieldChange('subSource', e.target.value)}
                          onBlur={() => setEditingField(null)}
                        >
                          <option value="">Select Sub-Source (Optional)</option>
                          {DEAL_SUB_SOURCE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ) : (
                    <span className="deal-field-text" onClick={() => setEditingField('source')}>
                      {formData.source 
                        ? (formData.source === 'Direct' && formData.subSource 
                            ? `${formData.source} (${formData.subSource})` 
                            : formData.source)
                        : '—'}
                      </span>
                  )}
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Created</span>
                  <div className="deal-field-text">
                    {deal ? formatDateForDisplay(deal.createdAt) : ''}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Overview Section */}
          {!isNewDeal && (
          <div className="deal-section">
            <div className="deal-section-header" onClick={() => setOverviewExpanded(!overviewExpanded)}>
              <span className="deal-section-title">
                {overviewExpanded ? '▼' : '▶'} Overview
              </span>
              <button 
                className="deal-refresh-icon" 
                onClick={(e) => {
                  e.stopPropagation();
                  if (id && !isNewDeal) {
                    loadDealData(Number(id));
                  }
                }}
                title="Refresh"
              >
                🔄
              </button>
            </div>
            {overviewExpanded && deal && (
              <div className="deal-section-content">
                <div className="deal-field-row">
                  <span className="deal-field-label">Deal age</span>
                  <div className="deal-field-value-container">
                    <span className="deal-field-value">{formatDealAge(calculateDealAge(deal.createdAt))}</span>
                    <div className="deal-progress-bar">
                      <div 
                        className="deal-progress-fill" 
                        style={{ 
                          width: `${Math.min((calculateDealAge(deal.createdAt) / getAvgTimeToWon()) * 100, 100)}%` 
                        }}
                      />
                    </div>
                  </div>
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">
                    Avg time to Won
                    <span className="deal-info-icon" title="Average time taken for deals to reach Won status">ℹ️</span>
                  </span>
                  <span className="deal-field-value">{getAvgTimeToWon()} days</span>
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">
                    Inactive (days)
                    <span className="deal-info-icon" title="Days since last update (more than 1 day)">ℹ️</span>
                  </span>
                  <span className="deal-field-value">{calculateInactiveDays(deal.updatedAt, deal.createdAt)}</span>
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Created</span>
                  <span className="deal-field-value">{formatDateTimeForDisplay(deal.createdAt)}</span>
                </div>
                <div className="deal-field-row">
                  <span className="deal-field-label">Updated</span>
                  <span className="deal-field-value">
                    {deal.updatedAt ? formatDateTimeForDisplay(deal.updatedAt) : '—'}
                  </span>
                </div>
                {deal.status === 'LOST' && (
                  <div className="deal-field-row">
                    <span className="deal-field-label">Lost date</span>
                    {editingLostAt ? (
                      <input
                        type="date"
                        className="deal-field-input deal-field-input-datetime"
                        value={lostAtEditValue}
                        onChange={async (e) => {
                          const selectedDate = e.target.value;
                          setLostAtEditValue(selectedDate);
                          // Auto-save when date is selected
                          if (selectedDate && id && !isNewDeal) {
                            setSavingLostAt(true);
                            try {
                              // Set time to 1 PM (13:00:00)
                              const iso = `${selectedDate}T13:00:00`;
                              const updated = await dealsApi.update(Number(id), { lost_at: iso });
                              setDeal(updated);
                              setEditingLostAt(false);
                              setLostAtEditValue('');
                            } catch (err: any) {
                              const msg = err?.response?.data?.message || err?.message || 'Failed to update Lost date';
                              setErrorMessage(msg);
                              setShowErrorToast(true);
                              setTimeout(() => { setShowErrorToast(false); setErrorMessage(null); }, 5000);
                            } finally {
                              setSavingLostAt(false);
                            }
                          }
                        }}
                        onBlur={async () => {
                          // Auto-save on blur if date was selected
                          if (lostAtEditValue && id && !isNewDeal) {
                            setSavingLostAt(true);
                            try {
                              // Set time to 1 PM (13:00:00)
                              const iso = `${lostAtEditValue}T13:00:00`;
                              const updated = await dealsApi.update(Number(id), { lost_at: iso });
                              setDeal(updated);
                              setEditingLostAt(false);
                              setLostAtEditValue('');
                            } catch (err: any) {
                              const msg = err?.response?.data?.message || err?.message || 'Failed to update Lost date';
                              setErrorMessage(msg);
                              setShowErrorToast(true);
                              setTimeout(() => { setShowErrorToast(false); setErrorMessage(null); }, 5000);
                            } finally {
                              setSavingLostAt(false);
                            }
                          } else {
                            setEditingLostAt(false);
                            setLostAtEditValue('');
                          }
                        }}
                        disabled={savingLostAt}
                        autoFocus
                      />
                    ) : (
                      <span 
                        className="deal-field-value"
                        style={{ cursor: 'pointer' }}
                        title="Click to edit date"
                        onClick={() => {
                          const v = deal.lost_at ? new Date(deal.lost_at) : new Date();
                          const pad = (n: number) => String(n).padStart(2, '0');
                          // Set only date (YYYY-MM-DD format) without time
                          setLostAtEditValue(`${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`);
                          setEditingLostAt(true);
                        }}
                      >
                        {deal.lost_at ? formatDateTimeForDisplay(deal.lost_at) : '—'}
                      </span>
                    )}
                  </div>
                )}
                {deal.status === 'WON' && (
                  <div className="deal-field-row">
                    <span className="deal-field-label">Won at</span>
                    {editingWonAt ? (
                      <input
                        type="date"
                        className="deal-field-input deal-field-input-datetime"
                        value={wonAtEditValue}
                        onChange={async (e) => {
                          const selectedDate = e.target.value;
                          setWonAtEditValue(selectedDate);
                          // Auto-save when date is selected
                          if (selectedDate && id && !isNewDeal) {
                            setSavingWonAt(true);
                            try {
                              // Set time to 1 PM (13:00:00)
                              const iso = `${selectedDate}T13:00:00`;
                              const updated = await dealsApi.update(Number(id), { won_at: iso });
                              setDeal(updated);
                              setEditingWonAt(false);
                              setWonAtEditValue('');
                            } catch (err: any) {
                              const msg = err?.response?.data?.message || err?.message || 'Failed to update Won at';
                              setErrorMessage(msg);
                              setShowErrorToast(true);
                              setTimeout(() => { setShowErrorToast(false); setErrorMessage(null); }, 5000);
                            } finally {
                              setSavingWonAt(false);
                            }
                          }
                        }}
                        onBlur={async () => {
                          // Auto-save on blur if date was selected
                          if (wonAtEditValue && id && !isNewDeal) {
                            setSavingWonAt(true);
                            try {
                              // Set time to 1 PM (13:00:00)
                              const iso = `${wonAtEditValue}T13:00:00`;
                              const updated = await dealsApi.update(Number(id), { won_at: iso });
                              setDeal(updated);
                              setEditingWonAt(false);
                              setWonAtEditValue('');
                            } catch (err: any) {
                              const msg = err?.response?.data?.message || err?.message || 'Failed to update Won at';
                              setErrorMessage(msg);
                              setShowErrorToast(true);
                              setTimeout(() => { setShowErrorToast(false); setErrorMessage(null); }, 5000);
                            } finally {
                              setSavingWonAt(false);
                            }
                          } else {
                            setEditingWonAt(false);
                            setWonAtEditValue('');
                          }
                        }}
                        disabled={savingWonAt}
                        autoFocus
                      />
                    ) : (
                      <span 
                        className="deal-field-value"
                        style={{ cursor: 'pointer' }}
                        title="Click to edit date"
                        onClick={() => {
                          const v = deal.won_at ? new Date(deal.won_at) : new Date();
                          const pad = (n: number) => String(n).padStart(2, '0');
                          // Set only date (YYYY-MM-DD format) without time
                          setWonAtEditValue(`${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`);
                          setEditingWonAt(true);
                        }}
                      >
                        {deal.won_at ? formatDateTimeForDisplay(deal.won_at) : '—'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          )}
        </div>

        {/* Right Main Content */}
        <div className="deal-detail-right">
          {/* Tabs */}
          <div className="deal-tabs">
            {(['Activity', 'Notes', 'Meeting scheduler', 'Call', 'Send quote', 'Send Contract', 'Share Worklinks'] as ActiveTab[]).map((tab) => (
              <button
                key={tab}
                className={`deal-tab ${activeTab === tab ? 'active' : ''}`}
                onClick={() => setActiveTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Activity / Notes Input Area */}
          <div className="deal-activity-input-area">
            {activeTab === 'Notes' ? (
              <div
                className="deal-activity-placeholder"
                style={{ flexDirection: 'column', alignItems: 'stretch', cursor: 'default', borderStyle: 'solid', borderColor: 'transparent', background: 'transparent', padding: 0 }}
              >
                {isEditingNotes ? (
                  <div className="deal-notes-editor">
                    <div className="deal-notes-header">
                      <span className="deal-notes-title">Deal notes</span>
                    </div>
                    <textarea
                      className="deal-notes-textarea"
                      placeholder="Add internal notes about this deal..."
                      value={dealNotes}
                      onChange={(e) => setDealNotes(e.target.value)}
                    />
                    {dealNotesError && (
                      <div style={{ color: '#dc2626', fontSize: '12px', marginTop: '4px' }}>
                        {dealNotesError}
                      </div>
                    )}
                    <div className="deal-notes-footer">
                      <div className="deal-notes-actions">
                      <button
                        type="button"
                        className="am-btn"
                        onClick={() => {
                          setDealNotes(deal?.notes || '');
                          setIsEditingNotes(false);
                          setDealNotesError(null);
                        }}
                        disabled={savingDealNotes}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="am-btn primary"
                        onClick={handleSaveDealNotes}
                        disabled={savingDealNotes}
                      >
                        {savingDealNotes ? 'Saving…' : 'Save notes'}
                      </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="deal-notes-editor"
                    style={{ cursor: 'pointer' }}
                    onClick={() => setIsEditingNotes(true)}
                  >
                    <div className="deal-notes-header">
                      <span className="deal-notes-title">Deal notes</span>
                      <button
                        type="button"
                        className="am-btn"
                        style={{
                          padding: '4px 10px',
                          fontSize: '11px',
                          height: 'auto',
                          lineHeight: 1.4,
                        }}
                      >
                        Edit notes
                      </button>
                    </div>
                    <div
                      style={{
                        whiteSpace: 'pre-wrap',
                        textAlign: 'left',
                        width: '100%',
                        fontSize: '13px',
                        color: dealNotes && dealNotes.trim() ? '#111827' : '#9ca3af',
                        padding: '4px 2px 2px',
                      }}
                    >
                      {dealNotes && dealNotes.trim()
                        ? dealNotes
                        : 'Click here to add a note about this deal…'}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div 
                className="deal-activity-placeholder"
                onClick={() => {
                  setEditingActivity(null);
                  setActivityModalInitialCategory(getCategoryFromTab(activeTab));
                  setIsActivityModalOpen(true);
                }}
              >
                {activeTab === 'Call'
                  ? 'Click here to log a call...'
                  : activeTab === 'Meeting scheduler'
                    ? 'Click here to schedule a meeting...'
                    : 'Click here to add an activity...'}
              </div>
            )}
          </div>

          {/* Focus Section */}
          <div className="deal-focus-section">
            <div className="deal-focus-header">
              <span className="deal-focus-title">Focus ✓</span>
              <label className="deal-expand-checkbox">
                <input 
                  type="checkbox" 
                  checked={expandAllFocus}
                  onChange={(e) => setExpandAllFocus(e.target.checked)}
                />
                Expand all items
              </label>
            </div>
            <div className="deal-focus-content">
              {loadingActivities ? (
                <div>Loading activities...</div>
              ) : getFocusActivities().length === 0 ? (
                <div>No focus items yet. Scheduled activities, pinned notes, email drafts and scheduled emails will appear here.</div>
              ) : (
                <div className="deal-activity-list">
                  {getFocusActivities().map((activity) => (
                    <div key={activity.id} className={`deal-activity-item ${getActivityColorClass(activity)} ${openMenuId === activity.id ? 'menu-open' : ''}`}>
                      <div className="deal-activity-checkbox">
                        <input
                          type="checkbox"
                          checked={activity.done}
                          onChange={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const clickPosition = {
                              top: rect.top + window.scrollY,
                              left: rect.left + window.scrollX,
                            };
                            markActivityDone(activity.id, e.target.checked, clickPosition);
                          }}
                        />
                      </div>
                      <div className="deal-activity-content" style={{ flex: 1 }}>
                        <div 
                          className="deal-activity-subject" 
                          style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            const activityCategory = normalizeCategoryLabel(activity.category);
                            navigate(`/activities?activityId=${activity.id}&category=${encodeURIComponent(activityCategory)}`);
                          }}
                        >
                          {activity.subject}
                          {activity.attachmentUrl && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openScreenshotViewer(activity);
                              }}
                              style={{
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                padding: '2px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                              title="View screenshot"
                            >
                              <svg width="16" height="16" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M14.25 3H3.75C2.92157 3 2.25 3.67157 2.25 4.5V13.5C2.25 14.3284 2.92157 15 3.75 15H14.25C15.0784 15 15.75 14.3284 15.75 13.5V4.5C15.75 3.67157 15.0784 3 14.25 3Z" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                <path d="M6.75 7.5C7.57843 7.5 8.25 6.82843 8.25 6C8.25 5.17157 7.57843 4.5 6.75 4.5C5.92157 4.5 5.25 5.17157 5.25 6C5.25 6.82843 5.92157 7.5 6.75 7.5Z" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                <path d="M15.75 10.5L12 7.5L3.75 13.5" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </button>
                          )}
                        </div>
                        <div className="deal-activity-meta">
                          {/* Date: when activity was created */}
                          <span className="deal-activity-date">
                            {formatActivityDate(activity.createdAt || activity.date || activity.dueDate)}
                          </span>
                          {/* Person name: from the person who created the deal */}
                          {person?.name && (
                            <>
                              <span className="deal-activity-separator">·</span>
                              <span className="deal-activity-person">
                                <span className="deal-activity-person-icon">👤</span>
                                {person.name}
                              </span>
                            </>
                          )}
                          {/* Deal name: the deal itself */}
                          {deal?.name && (
                            <>
                              <span className="deal-activity-separator">·</span>
                              <span className="deal-activity-deal">
                                <span className="deal-activity-deal-icon">₹</span>
                                {deal.name}
                              </span>
                            </>
                          )}
                          {/* Organization: from the deal's organization */}
                          {selectedOrganization?.name && (
                            <>
                              <span className="deal-activity-separator">·</span>
                              <span className="deal-activity-org">
                                <span className="deal-activity-org-icon">
                                  <span className="icon-org-buildings">
                                    <span className="icon-building-left">
                                      <span className="icon-window"></span>
                                      <span className="icon-window"></span>
                                      <span className="icon-window"></span>
                                      <span className="icon-window"></span>
                                    </span>
                                    <span className="icon-building-right">
                                      <span className="icon-line"></span>
                                      <span className="icon-line"></span>
                                      <span className="icon-line"></span>
                                    </span>
                                  </span>
                                </span>
                                {selectedOrganization.name}
                              </span>
                            </>
                          )}
                          {formatActivityStartTime(activity.startTime) && (
                            <>
                              <span className="deal-activity-separator">·</span>
                              <span className="deal-activity-time">
                                <span className="deal-activity-time-icon" aria-hidden="true">
                                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
                                    <path d="M8 4.75V8L10.25 9.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                </span>
                                {formatActivityStartTime(activity.startTime)}
                              </span>
                            </>
                          )}
                        </div>
                        {activity.notes && activity.notes.trim() !== '' && (
                          <div className="deal-activity-notes">
                            {activity.notes}
                          </div>
                        )}
                      </div>
                      <div className="deal-activity-menu-container">
                        <div 
                          className="deal-activity-menu" 
                          onClick={(e) => handleMenuClick(e, activity.id)}
                        >
                          ⋯
                        </div>
                        {openMenuId === activity.id && (
                          <div className="deal-activity-menu-dropdown">
                            <div 
                              className="deal-activity-menu-item"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingActivity(activity);
                                setActivityModalInitialCategory(normalizeCategoryLabel(activity.category));
                                setIsActivityModalOpen(true);
                                setOpenMenuId(null);
                              }}
                            >
                              Edit
                            </div>
                            <div 
                              className="deal-activity-menu-item"
                              onClick={(e) => {
                                const rect = e.currentTarget.getBoundingClientRect();
                                const clickPosition = {
                                  top: rect.top + window.scrollY,
                                  left: rect.left + window.scrollX,
                                };
                                markActivityDone(activity.id, !activity.done, clickPosition);
                              }}
                            >
                              {activity.done ? 'Mark as undone' : 'Mark as done'}
                            </div>
                            <div 
                              className="deal-activity-menu-item"
                              onClick={() => handleDeleteActivity(activity.id)}
                            >
                              Delete
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <button 
              className="deal-schedule-button"
              onClick={() => {
                setEditingActivity(null);
              setActivityModalInitialCategory(getCategoryFromTab(activeTab));
                setIsActivityModalOpen(true);
              }}
            >
              + Schedule an activity
            </button>
          </div>

          {/* History Section */}
          <div className="deal-history-section">
            <div className="deal-history-header" onClick={() => setHistoryExpanded(!historyExpanded)}>
              <span className="deal-history-title">
                {historyExpanded ? '▼' : '▶'} History
              </span>
            </div>
            {historyExpanded && (
              <div className="deal-history-content">
                {loadingActivities || loadingDivertedDeals ? (
                  <div>Loading history...</div>
                ) : getHistoryActivities().length === 0 && divertedDeals.length === 0 && !(deal?.referencedDealId && deal?.referencedPipelineId) ? (
                  <div>No history yet.</div>
                ) : (
                  <div className="deal-history-list">
                    {/* Combine and sort diverted deals and activities by date */}
                    {[
                        // Add entry if this deal was diverted FROM another pipeline
                        ...(deal?.referencedDealId && deal?.referencedPipelineId ? [{
                          type: 'diverted-from' as const,
                          date: deal.createdAt || deal.updatedAt || new Date().toISOString(), // Use createdAt, updatedAt, or current date as fallback
                          originalPipeline: originalPipeline,
                          originalPipelineId: deal.referencedPipelineId,
                          organization: originalPipeline?.organization,
                          divertedBy: deal.createdByName || 
                            (deal.createdByUserId ? (() => {
                              const user = users.find(u => u.id === deal.createdByUserId);
                              return user ? `${user.firstName} ${user.lastName}`.trim() : null;
                            })() : null) ||
                            null
                        }] : []),
                        // Deals that were diverted TO other pipelines (from this deal)
                        ...divertedDeals.map(d => ({ type: 'diverted' as const, deal: d, date: d.createdAt || '' })),
                        // Regular activities
                        ...getHistoryActivities().map(a => ({ type: 'activity' as const, activity: a, date: a.date || a.dueDate || a.createdAt || '' }))
                      ]
                      .filter(item => item.date && item.date.trim() !== '') // Filter out items with no date
                      .sort((a, b) => {
                        const dateA = new Date(a.date).getTime();
                        const dateB = new Date(b.date).getTime();
                        // Handle invalid dates
                        if (isNaN(dateA) && isNaN(dateB)) return 0;
                        if (isNaN(dateA)) return 1; // Put invalid dates at the end
                        if (isNaN(dateB)) return -1; // Put invalid dates at the end
                        return dateB - dateA; // Most recent first
                      })
                      .map((item) => {
                        if (item.type === 'diverted-from') {
                          // This deal was diverted FROM another pipeline
                          // Get pipeline name from originalPipeline state or fallback to pipelines list or ID
                          const originalPipelineName = originalPipeline?.name || 
                            pipelines.find(p => p.id === item.originalPipelineId)?.name || 
                            `Pipeline ${item.originalPipelineId}`;
                          // Get organization from originalPipeline or find it from pipelines
                          const orgName = originalPipeline?.organization?.name || 
                            (item.originalPipelineId ? (() => {
                              const pipeline = pipelines.find(p => p.id === item.originalPipelineId);
                              return pipeline?.organization?.name || null;
                            })() : null);
                          const divertedBy = item.divertedBy;
                          
                          return (
                            <div key="diverted-from" className="deal-history-item deal-activity-past">
                              <div className="deal-history-timeline">
                                <div className="deal-history-dot"></div>
                              </div>
                              <div className="deal-history-content-wrapper">
                                <div className="deal-history-header-row" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span className="deal-history-checkmark">🔄</span>
                                  <span className="deal-history-subject">
                                    Diverted from {originalPipelineName}
                                  </span>
                                </div>
                                <div className="deal-history-meta">
                                  <span className="deal-history-date">
                                    {deal?.createdAt ? new Date(deal.createdAt).toLocaleDateString('en-US', {
                                      year: 'numeric',
                                      month: 'long',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit'
                                    }) : 'N/A'}
                                  </span>
                                  {orgName && (
                                    <>
                                      <span className="deal-history-separator">·</span>
                                      <span className="deal-history-org">
                                        <span className="deal-history-org-icon">
                                          <span className="icon-org-buildings">
                                            <span className="icon-building-left">
                                              <span className="icon-window"></span>
                                              <span className="icon-window"></span>
                                              <span className="icon-window"></span>
                                              <span className="icon-window"></span>
                                            </span>
                                            <span className="icon-building-right">
                                              <span className="icon-line"></span>
                                              <span className="icon-line"></span>
                                              <span className="icon-line"></span>
                                            </span>
                                          </span>
                                        </span>
                                        {orgName}
                                      </span>
                                    </>
                                  )}
                                  {divertedBy && (
                                    <>
                                      <span className="deal-history-separator">·</span>
                                      <span className="deal-history-person">
                                        <span className="deal-history-person-icon">👤</span>
                                        {divertedBy}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        } else if (item.type === 'diverted') {
                          const divertedDeal = item.deal;
                          const targetPipeline = pipelines.find(p => p.id === divertedDeal.pipelineId);
                          const targetOrg = divertedDeal.organizationId 
                            ? organizations.find(o => o.id === divertedDeal.organizationId)
                            : null;
                          const divertedBy = divertedDeal.createdByName || 
                            (divertedDeal.createdByUserId ? (() => {
                              const user = users.find(u => u.id === divertedDeal.createdByUserId);
                              return user ? `${user.firstName} ${user.lastName}`.trim() : null;
                            })() : null) ||
                            'Unknown';
                          
                          return (
                            <div key={`diverted-${divertedDeal.id}`} className="deal-history-item deal-activity-past">
                              <div className="deal-history-timeline">
                                <div className="deal-history-dot"></div>
                              </div>
                              <div className="deal-history-content-wrapper">
                                <div className="deal-history-header-row" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span className="deal-history-checkmark">🔄</span>
                                  <span className="deal-history-subject">
                                    Diverted to {targetPipeline ? targetPipeline.name : `Pipeline ${divertedDeal.pipelineId}`}
                                  </span>
                                </div>
                                <div className="deal-history-meta">
                                  <span className="deal-history-date">
                                    {divertedDeal.createdAt ? new Date(divertedDeal.createdAt).toLocaleDateString('en-US', {
                                      year: 'numeric',
                                      month: 'long',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit'
                                    }) : 'N/A'}
                                  </span>
                                  {targetOrg && (
                                    <>
                                      <span className="deal-history-separator">·</span>
                                      <span className="deal-history-org">
                                        <span className="deal-history-org-icon">
                                          <span className="icon-org-buildings">
                                            <span className="icon-building-left">
                                              <span className="icon-window"></span>
                                              <span className="icon-window"></span>
                                              <span className="icon-window"></span>
                                              <span className="icon-window"></span>
                                            </span>
                                            <span className="icon-building-right">
                                              <span className="icon-line"></span>
                                              <span className="icon-line"></span>
                                              <span className="icon-line"></span>
                                            </span>
                                          </span>
                                        </span>
                                        {targetOrg.name}
                                      </span>
                                    </>
                                  )}
                                  {divertedBy && divertedBy !== 'Unknown' && (
                                    <>
                                      <span className="deal-history-separator">·</span>
                                      <span className="deal-history-person">
                                        <span className="deal-history-person-icon">👤</span>
                                        {divertedBy}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        } else {
                          const activity = item.activity;
                          return (
                      <div key={activity.id} className={`deal-history-item ${getActivityColorClass(activity)} ${openMenuId === activity.id ? 'menu-open' : ''}`}>
                        <div className="deal-history-timeline">
                          <div className="deal-history-dot"></div>
                        </div>
                        <div className="deal-history-checkbox">
                          <input
                            type="checkbox"
                            checked={activity.done}
                            onChange={(e) => {
                              const rect = e.currentTarget.getBoundingClientRect();
                              const clickPosition = {
                                top: rect.top + window.scrollY,
                                left: rect.left + window.scrollX,
                              };
                              markActivityDone(activity.id, e.target.checked, clickPosition);
                            }}
                          />
                        </div>
                        <div className="deal-history-content-wrapper">
                          <div className="deal-history-header-row" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {activity.done && <span className="deal-history-checkmark">✓</span>}
                            <span 
                              className="deal-history-subject" 
                              style={{ cursor: 'pointer' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                const activityCategory = normalizeCategoryLabel(activity.category);
                                navigate(`/activities?activityId=${activity.id}&category=${activityCategory}`);
                              }}
                            >
                              {activity.subject}
                            </span>
                            {activity.attachmentUrl && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openScreenshotViewer(activity);
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  marginLeft: 'auto',
                                }}
                                title="View screenshot"
                              >
                                <svg width="16" height="16" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
                                  <path d="M14.25 3H3.75C2.92157 3 2.25 3.67157 2.25 4.5V13.5C2.25 14.3284 2.92157 15 3.75 15H14.25C15.0784 15 15.75 14.3284 15.75 13.5V4.5C15.75 3.67157 15.0784 3 14.25 3Z" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                  <path d="M6.75 7.5C7.57843 7.5 8.25 6.82843 8.25 6C8.25 5.17157 7.57843 4.5 6.75 4.5C5.92157 4.5 5.25 5.17157 5.25 6C5.25 6.82843 5.92157 7.5 6.75 7.5Z" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                  <path d="M15.75 10.5L12 7.5L3.75 13.5" stroke="#2563eb" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                                </svg>
                              </button>
                            )}
                          </div>
                          <div className="deal-history-meta">
                            {/* Date: when activity was created */}
                            <span className="deal-history-date">
                              {formatActivityDate(activity.createdAt || activity.date || activity.dueDate)}
                            </span>
                            {/* Person name: from the person who created the deal */}
                            {person?.name && (
                              <>
                                <span className="deal-history-separator">·</span>
                                <span className="deal-history-person">
                                  <span className="deal-history-person-icon">👤</span>
                                  {person.name}
                                </span>
                              </>
                            )}
                            {/* Deal name: the deal itself */}
                            {deal?.name && (
                              <>
                                <span className="deal-history-separator">·</span>
                                <span className="deal-history-deal">
                                  <span className="deal-history-deal-icon">₹</span>
                                  {deal.name}
                                </span>
                              </>
                            )}
                            {/* Organization: from the deal's organization */}
                            {selectedOrganization?.name && (
                              <>
                                <span className="deal-history-separator">·</span>
                                <span className="deal-history-org">
                                  <span className="deal-history-org-icon">
                                    <span className="icon-org-buildings">
                                      <span className="icon-building-left">
                                        <span className="icon-window"></span>
                                        <span className="icon-window"></span>
                                        <span className="icon-window"></span>
                                        <span className="icon-window"></span>
                                      </span>
                                      <span className="icon-building-right">
                                        <span className="icon-line"></span>
                                        <span className="icon-line"></span>
                                        <span className="icon-line"></span>
                                      </span>
                                    </span>
                                  </span>
                                  {selectedOrganization.name}
                                </span>
                              </>
                            )}
                            {formatActivityStartTime(activity.startTime) && (
                              <>
                                <span className="deal-history-separator">·</span>
                                <span className="deal-history-time">
                                  <span className="deal-history-time-icon" aria-hidden="true">
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                                      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
                                      <path d="M8 4.75V8L10.25 9.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                    </svg>
                                  </span>
                                  {formatActivityStartTime(activity.startTime)}
                                </span>
                              </>
                            )}
                          </div>
                          {activity.notes && activity.notes.trim() !== '' && (
                            <div className="deal-history-notes">
                              {activity.notes}
                            </div>
                          )}
                        </div>
                        <div className="deal-history-menu-container">
                          <div 
                            className="deal-history-menu" 
                            onClick={(e) => handleMenuClick(e, activity.id)}
                          >
                            ⋯
                          </div>
                          {openMenuId === activity.id && (
                            <div className="deal-history-menu-dropdown">
                              <div 
                                className="deal-history-menu-item"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingActivity(activity);
                                  setIsActivityModalOpen(true);
                                  setOpenMenuId(null);
                                }}
                              >
                                Edit
                              </div>
                              <div 
                                className="deal-history-menu-item"
                                onClick={() => markActivityDone(activity.id, !activity.done)}
                              >
                                {activity.done ? 'Mark as undone' : 'Mark as done'}
                              </div>
                              <div 
                                className="deal-history-menu-item"
                                onClick={() => handleDeleteActivity(activity.id)}
                              >
                                Delete
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                          );
                        }
                      })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Won Deal Edit Request Modal */}
      {showWonEditRequestModal && deal && createPortal(
        <div className="deal-detail-modal-overlay" onClick={() => !submittingWonEdit && setShowWonEditRequestModal(false)}>
          <div
            className="deal-won-edit-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="deal-won-edit-modal-header">
              <h3>Edit Won Deal Request</h3>
              <button
                type="button"
                className="deal-won-edit-modal-close"
                onClick={() => !submittingWonEdit && setShowWonEditRequestModal(false)}
                disabled={submittingWonEdit}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            <div className="deal-won-edit-modal-body">
              <div className="deal-won-edit-form-group-full">
                <label className="deal-won-edit-label">
                  Reason for change *
                  <textarea
                    className="deal-won-edit-input"
                    value={wonEditReason}
                    onChange={(e) => setWonEditReason(e.target.value)}
                    rows={3}
                    placeholder="Why does this won deal need updates?"
                  />
                </label>
              </div>

              <div className="deal-won-edit-form-group-full">
                <label className="deal-won-edit-label">Person details (read only)</label>
                <div className="deal-won-edit-readonly-grid">
                  <div className="deal-won-edit-readonly-item">
                    <span className="deal-won-edit-readonly-key">Name</span>
                    <span className="deal-won-edit-readonly-value">{person?.name || deal.personName || '—'}</span>
                  </div>
                  <div className="deal-won-edit-readonly-item">
                    <span className="deal-won-edit-readonly-key">Phone</span>
                    <span className="deal-won-edit-readonly-value">{person?.phone || deal.phoneNumber || '—'}</span>
                  </div>
                  <div className="deal-won-edit-readonly-item">
                    <span className="deal-won-edit-readonly-key">Email</span>
                    <span className="deal-won-edit-readonly-value">{person?.email || deal.email || '—'}</span>
                  </div>
                </div>
              </div>

              <div className="deal-won-edit-form-grid">
                <label className="deal-won-edit-label">
                  Deal name
                  <input
                    type="text"
                    className="deal-won-edit-input"
                    value={wonEditForm.name}
                    onChange={(e) => setWonEditForm((prev) => ({ ...prev, name: e.target.value }))}
                  />
                </label>
                <label className="deal-won-edit-label">
                  Value
                  <input
                    type="number"
                    className="deal-won-edit-input"
                    value={wonEditForm.value}
                    onChange={(e) => setWonEditForm((prev) => ({ ...prev, value: e.target.value }))}
                    onWheel={preventNumberInputScroll}
                  />
                </label>

                <label className="deal-won-edit-label">
                  Organization
                  <select
                    className="deal-won-edit-input"
                    value={wonEditForm.organizationId}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({ ...prev, organizationId: e.target.value }))
                    }
                  >
                    <option value="">Select organization</option>
                    {organizations.map((org) => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="deal-won-edit-label">
                  Pipeline
                  <select
                    className="deal-won-edit-input"
                    value={wonEditForm.pipelineId}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({ ...prev, pipelineId: e.target.value, stageId: '' }))
                    }
                  >
                    <option value="">Select pipeline</option>
                    {pipelines.map((pipeline) => (
                      <option key={pipeline.id} value={pipeline.id}>
                        {pipeline.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="deal-won-edit-label">
                  Stage
                  <select
                    className="deal-won-edit-input"
                    value={wonEditForm.stageId}
                    onChange={(e) => setWonEditForm((prev) => ({ ...prev, stageId: e.target.value }))}
                  >
                    <option value="">Select stage</option>
                    {(pipelines.find((p) => String(p.id) === wonEditForm.pipelineId)?.stages ?? []).map(
                      (stage) => (
                        <option key={stage.id} value={stage.id}>
                          {stage.name}
                        </option>
                      ),
                    )}
                  </select>
                </label>

                <label className="deal-won-edit-label">
                  Source
                  <select
                    className="deal-won-edit-input"
                    value={wonEditForm.source}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({
                        ...prev,
                        source: e.target.value,
                        subSource: e.target.value === 'Direct' ? prev.subSource : '',
                      }))
                    }
                  >
                    <option value="">Select source</option>
                    {DEAL_SOURCE_OPTIONS.map((sourceOption) => (
                      <option key={sourceOption.value} value={sourceOption.value}>
                        {sourceOption.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="deal-won-edit-label">
                  Sub source
                  <select
                    className="deal-won-edit-input"
                    value={wonEditForm.subSource}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({ ...prev, subSource: e.target.value }))
                    }
                    disabled={wonEditForm.source !== 'Direct'}
                  >
                    <option value="">Select sub source</option>
                    {DEAL_SUB_SOURCE_OPTIONS.map((subOption) => (
                      <option key={subOption.value} value={subOption.value}>
                        {subOption.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="deal-won-edit-label">
                  Venue
                  <VenueAutocomplete
                    value={wonEditForm.venue}
                    onChange={(value) => setWonEditForm((prev) => ({ ...prev, venue: value }))}
                    placeholder="Search for a venue..."
                    className="deal-won-edit-autocomplete"
                  />
                </label>
                <label className="deal-won-edit-label">
                  City
                  <CityAutocomplete
                    value={wonEditForm.city}
                    onChange={(value) => setWonEditForm((prev) => ({ ...prev, city: value }))}
                    onSelect={(city) => setWonEditForm((prev) => ({ ...prev, city }))}
                    showAllOnFocus
                    allowTyping
                    usePortal={false}
                    placeholder="Select city"
                    className="deal-won-edit-input"
                  />
                </label>

                <label className="deal-won-edit-label">
                  Phone number
                  <input
                    type="text"
                    className="deal-won-edit-input"
                    value={wonEditForm.phoneNumber}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({ ...prev, phoneNumber: e.target.value }))
                    }
                  />
                </label>
                <label className="deal-won-edit-label">
                  Email
                  <input
                    type="email"
                    className="deal-won-edit-input"
                    value={wonEditForm.email}
                    onChange={(e) => setWonEditForm((prev) => ({ ...prev, email: e.target.value }))}
                  />
                </label>

                <label className="deal-won-edit-label">
                  Commission amount
                  <input
                    type="number"
                    className="deal-won-edit-input"
                    value={wonEditForm.commissionAmount}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({ ...prev, commissionAmount: e.target.value }))
                    }
                    onWheel={preventNumberInputScroll}
                  />
                </label>
              </div>

              <div className="deal-won-edit-form-group-full deal-won-edit-form-group-flat">
                <label className="deal-won-edit-label">Labels</label>
                <div className="deal-won-edit-label-chips">
                  {wonEditLabelIds.length > 0 ? (
                    wonEditLabelIds.map((labelId) => {
                      const label = labels.find((l) => l.id === labelId);
                      if (!label) return null;
                      return (
                        <span
                          key={labelId}
                          className="deal-won-edit-label-chip"
                          style={{
                            backgroundColor: `${label.color || '#ec4899'}20`,
                            borderColor: label.color || '#ec4899',
                            color: label.color || '#be185d',
                          }}
                        >
                          {label.name}
                          <button
                            type="button"
                            className="deal-won-edit-label-chip-remove"
                            onClick={() =>
                              setWonEditLabelIds((prev) => prev.filter((id) => id !== labelId))
                            }
                            aria-label={`Remove ${label.name}`}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })
                  ) : (
                    <span className="deal-won-edit-label-empty">No label selected</span>
                  )}
                </div>
                <select
                  className="deal-won-edit-input"
                  value=""
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    if (!nextId || Number.isNaN(nextId)) return;
                    setWonEditLabelIds((prev) => (prev.includes(nextId) ? prev : [...prev, nextId]));
                  }}
                >
                  <option value="">Add label</option>
                  {labels
                    .filter((label) => !wonEditLabelIds.includes(label.id))
                    .map((label) => (
                      <option key={label.id} value={label.id}>
                        {label.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="deal-won-edit-form-group-full">
                <label className="deal-won-edit-label">Calendar events</label>
                <div className="deal-won-edit-events-list">
                  {wonEditEventRows.map((row, index) => (
                    <div key={`won-edit-event-${index}`} className="deal-won-edit-event-row">
                      <input
                        type="date"
                        className="deal-won-edit-input"
                        value={row.eventDate || ''}
                        onChange={(e) => {
                          const value = e.target.value;
                          setWonEditEventRows((prev) =>
                            prev.map((item, idx) =>
                              idx === index ? { ...item, eventDate: value } : item,
                            ),
                          );
                        }}
                      />
                      <input
                        type="text"
                        className="deal-won-edit-input"
                        placeholder="Event type"
                        value={row.eventType || ''}
                        onChange={(e) => {
                          const value = e.target.value;
                          setWonEditEventRows((prev) =>
                            prev.map((item, idx) =>
                              idx === index ? { ...item, eventType: value } : item,
                            ),
                          );
                        }}
                      />
                      <input
                        type="text"
                        className="deal-won-edit-input"
                        placeholder="Team / slot"
                        value={row.team || ''}
                        onChange={(e) => {
                          const value = e.target.value;
                          setWonEditEventRows((prev) =>
                            prev.map((item, idx) =>
                              idx === index ? { ...item, team: value } : item,
                            ),
                          );
                        }}
                      />
                      <button
                        type="button"
                        className="deal-won-edit-secondary-btn"
                        onClick={() =>
                          setWonEditEventRows((prev) => {
                            const nextRows = prev.filter((_, idx) => idx !== index);
                            return nextRows.length > 0
                              ? nextRows
                              : [{ eventDate: '', eventType: '', team: '' }];
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="deal-won-edit-secondary-btn"
                  onClick={() =>
                    setWonEditEventRows((prev) => [...prev, { eventDate: '', eventType: '', team: '' }])
                  }
                  style={{ marginTop: '8px' }}
                >
                  Add event row
                </button>
              </div>

              <div className="deal-won-edit-form-group-full">
                <label className="deal-won-edit-label">
                  Notes
                  <textarea
                    className="deal-won-edit-input"
                    value={wonEditForm.notes}
                    onChange={(e) =>
                      setWonEditForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    rows={3}
                  />
                </label>
              </div>

              <div className="deal-won-edit-modal-actions">
                <button
                  type="button"
                  className="deal-won-edit-secondary-btn"
                  onClick={() => !submittingWonEdit && setShowWonEditRequestModal(false)}
                  disabled={submittingWonEdit}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="deal-won-edit-primary-btn"
                  disabled={submittingWonEdit}
                  onClick={async () => {
                    if (!deal) return;
                    const trimmedReason = wonEditReason.trim();
                    if (!trimmedReason) {
                      setErrorMessage('Please provide a reason for editing the won deal.');
                      setShowErrorToast(true);
                      return;
                    }

                    const toNumberOrNull = (value: string): number | null => {
                      if (value.trim() === '') return null;
                      const parsed = Number(value);
                      return Number.isNaN(parsed) ? null : parsed;
                    };
                    const toStringOrNull = (value: string): string | null =>
                      value.trim() === '' ? null : value.trim();

                    const changes: DealUpdateRequest = {};
                    const originalLabelIds = deal.labelIds && deal.labelIds.length > 0
                      ? deal.labelIds
                      : (deal.labelId ? [deal.labelId] : []);
                    if ((wonEditForm.name || '') !== (deal.name || '')) {
                      changes.name = wonEditForm.name.trim() || '';
                    }

                    const newValue = toNumberOrNull(wonEditForm.value);
                    if (newValue !== (deal.value ?? null)) changes.value = newValue;

                    const newOrganizationId = toNumberOrNull(wonEditForm.organizationId);
                    if (newOrganizationId !== (deal.organizationId ?? null)) {
                      changes.organizationId = newOrganizationId;
                    }

                    const newPipelineId = toNumberOrNull(wonEditForm.pipelineId);
                    if (newPipelineId !== (deal.pipelineId ?? null)) {
                      changes.pipelineId = newPipelineId;
                    }

                    const newStageId = toNumberOrNull(wonEditForm.stageId);
                    if (newStageId !== (deal.stageId ?? null)) {
                      changes.stageId = newStageId;
                    }

                    const newSource = toStringOrNull(wonEditForm.source) as DealSource | null;
                    if (newSource !== (deal.source ?? null)) {
                      changes.source = newSource;
                    }

                    const normalizedSubSourceValue =
                      wonEditForm.source === 'Direct' ? wonEditForm.subSource : '';
                    const newSubSource =
                      (toStringOrNull(normalizedSubSourceValue) as DealSubSource | null) ?? null;
                    if (newSubSource !== (deal.subSource ?? null)) {
                      changes.subSource = newSubSource;
                    }

                    const newVenue = toStringOrNull(wonEditForm.venue);
                    if (newVenue !== (deal.venue ?? null)) changes.venue = newVenue;

                    const newCity = toStringOrNull(wonEditForm.city);
                    if (newCity !== (deal.city ?? null)) changes.city = newCity;

                    const newPhone = toStringOrNull(wonEditForm.phoneNumber);
                    if (newPhone !== (deal.phoneNumber ?? null)) changes.phoneNumber = newPhone;

                    const newEmail = toStringOrNull(wonEditForm.email);
                    if (newEmail !== (deal.email ?? null)) changes.email = newEmail;

                    const newCommission = toNumberOrNull(wonEditForm.commissionAmount);
                    if (newCommission !== (deal.commissionAmount ?? null)) {
                      changes.commissionAmount = newCommission;
                    }

                    const newNotes = toStringOrNull(wonEditForm.notes);
                    if (newNotes !== (deal.notes ?? null)) changes.notes = newNotes;

                    const sortNumeric = (arr: number[]) => [...arr].sort((a, b) => a - b);
                    const labelsChanged =
                      JSON.stringify(sortNumeric(originalLabelIds)) !==
                      JSON.stringify(sortNumeric(wonEditLabelIds));
                    if (labelsChanged) {
                      changes.labelIds = wonEditLabelIds;
                    }

                    const normalizeEventRows = (rows: DealEventTypeByDateMapping[]) =>
                      rows
                        .map((row) => ({
                          eventDate: (row.eventDate || '').trim().slice(0, 10),
                          eventType: (row.eventType || '').trim(),
                          team: (row.team || '').trim(),
                        }))
                        .filter((row) => row.eventDate.length > 0)
                        .sort((a, b) => {
                          const byDate = a.eventDate.localeCompare(b.eventDate);
                          if (byDate !== 0) return byDate;
                          const byType = a.eventType.localeCompare(b.eventType);
                          if (byType !== 0) return byType;
                          return a.team.localeCompare(b.team);
                        });

                    const normalizedCurrentRows = normalizeEventRows(wonEditEventRows);
                    const normalizedOriginalRows = normalizeEventRows(originalWonEditEventRows);
                    if (JSON.stringify(normalizedCurrentRows) !== JSON.stringify(normalizedOriginalRows)) {
                      const uniqueDates = Array.from(
                        new Set(normalizedCurrentRows.map((row) => row.eventDate)),
                      );
                      changes.eventDateDetails = normalizedCurrentRows.map((row) => ({
                        date: row.eventDate,
                        eventType: row.eventType || null,
                      }));
                      changes.eventDates = uniqueDates;
                      changes.eventDate = uniqueDates.length > 0 ? uniqueDates[0] : null;
                    }

                    if (Object.keys(changes).length === 0) {
                      setErrorMessage('Please change at least one field before sending the request.');
                      setShowErrorToast(true);
                      return;
                    }

                    try {
                      setSubmittingWonEdit(true);
                      const normalizeEventRows = (rows: DealEventTypeByDateMapping[]) =>
                        rows
                          .map((row) => ({
                            eventDate: (row.eventDate || '').trim().slice(0, 10),
                            eventType: (row.eventType || '').trim(),
                            team: (row.team || '').trim(),
                          }))
                          .filter((row) => row.eventDate.length > 0)
                          .sort((a, b) => {
                            const byDate = a.eventDate.localeCompare(b.eventDate);
                            if (byDate !== 0) return byDate;
                            const byType = a.eventType.localeCompare(b.eventType);
                            if (byType !== 0) return byType;
                            return a.team.localeCompare(b.team);
                          });

                      // Frontend calendar sync order required by permit flow:
                      // 1) delete all existing vendor events linked to this deal
                      // 2) post latest rows from the form as deal event mappings
                      const normalizedCurrentRows = normalizeEventRows(wonEditEventRows);
                      await calendarApi.deleteVendorEventsByDealId(deal.id);
                      if (normalizedCurrentRows.length > 0) {
                        await calendarApi.upsertDealEventTypesByDate(
                          deal.id,
                          normalizedCurrentRows.map((row) => ({
                            eventDate: row.eventDate,
                            eventType: row.eventType,
                            team: row.team,
                          })),
                        );
                      }

                      await dealsApi.createEditRequest(deal.id, {
                        reason: trimmedReason,
                        changes,
                      });
                      setShowWonEditRequestModal(false);
                      window.alert('Edit request created and sent for admin approval.');
                    } catch (err) {
                      console.error('Failed to create won deal edit request', err);
                      setErrorMessage('Failed to create edit request. Please try again.');
                      setShowErrorToast(true);
                    } finally {
                      setSubmittingWonEdit(false);
                    }
                  }}
                >
                  {submittingWonEdit ? 'Sending...' : 'Send for approval'}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Footer */}
      <div className="deal-detail-footer">
        <button className="deal-cancel-button" onClick={handleCancel} disabled={saving}>
          Cancel
        </button>
        <button className="deal-save-button" onClick={() => void handleSave()} disabled={saving}>
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>

      {/* Mark as Lost Modal */}
      {showMarkAsLostModal && deal && (
        <MarkAsLostModal
          isOpen={true}
          onClose={() => setShowMarkAsLostModal(false)}
          onConfirm={handleMarkAsLost}
          dealId={deal.id}
          currentPipelineId={deal.pipelineId || null}
          dealName={deal?.name}
          currentValue={deal?.value}
          serviceAssignments={deal?.serviceAssignments || null}
        />
      )}

      {/* Divert Confirmation Modal */}
      {showDivertConfirmation && deal && (
        <DivertConfirmationModal
          isOpen={true}
          onClose={() => {
            setShowDivertConfirmation(false);
          }}
          onYes={() => {
            setShowDivertConfirmation(false);
            setIsDivertModalOpen(true);
          }}
          onNo={() => {
            setShowDivertConfirmation(false);
          }}
          dealName={deal.name}
        />
      )}

      {/* Divert Deal Modal */}
      {isDivertModalOpen && deal && id && (
        <DivertDealModal
          isOpen={true}
          onClose={() => {
            setIsDivertModalOpen(false);
          }}
          dealId={Number(id)}
          currentPipelineId={deal.pipelineId || null}
          onSuccess={() => {
            // Reload deal after successful diversion
            void (async () => {
              if (id) {
                const reloadedDealResponse = await dealsApi.get(Number(id));
                setDeal(reloadedDealResponse.deal);
                setFormData((prev) => ({
                  ...prev,
                  pipelineId: reloadedDealResponse.deal.pipelineId || null,
                  stageId: reloadedDealResponse.deal.stageId || null,
                }));
              }
            })();
            setIsDivertModalOpen(false);
          }}
        />
      )}
      {rmMeetingScheduledModalState && deal && rmMeetingScheduledModalState.dealId === deal.id && (
        <RmMeetingScheduledServicesModal
          isOpen={true}
          deal={deal}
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
      )}
      {showVenueModal && deal && (() => {
        // Get organization category
        const organization = deal.organizationId ? organizations.find(o => o.id === deal.organizationId) : null;
        const organizationCategory = organization?.category || null;
        
        // Get current label ID
        const currentLabelId = deal.labelIds && deal.labelIds.length > 0 ? deal.labelIds[0] : (deal.labelId || null);
        
        return (
          <VenueModal
            isOpen={true}
            onClose={() => {
              pendingStageChangeRef.current = null;
              setPendingStageChange(null);
              setShowVenueModal(false);
            }}
            onConfirm={(venue, city, labelName) => handleVenueUpdate(venue, city, labelName)}
            dealName={deal.name}
            currentVenue={deal.venue}
            currentCity={deal.city}
            organizationCategory={organizationCategory}
            currentLabelId={currentLabelId}
          />
        );
      })()}

      {showDealValueModal && deal && (() => {
        const isStageChange = pendingStageChange && pendingStageChange.dealId === deal.id;
        return (
          <DealValueModal
            isOpen={true}
            onClose={() => {
              pendingStageChangeRef.current = null;
              setPendingStageChange(null);
              setWonModalEventMappings([]);
              setShowDealValueModal(false);
            }}
            onConfirm={async (dealValue, commissionAmount, source, subSource, eventMappings, serviceOutcomes) => {
              try {
                const currentPending = pendingStageChangeRef.current;
                const isPendingStageChange = currentPending && currentPending.dealId === deal.id;
                
                if (isPendingStageChange && currentPending) {
                  // Update deal value first, then check for venue
                  const updatePayload: any = {
                    value: dealValue,
                  };
                  
                  if (commissionAmount !== undefined && commissionAmount !== null) {
                    updatePayload.commissionAmount = commissionAmount;
                  }
                  
                  // Update deal value
                  const updatedDeal = await dealsApi.update(deal.id, updatePayload);
                  setDeal(updatedDeal);
                  setFormData(prev => ({
                    ...prev,
                    value: dealValue.toString(),
                    commissionAmount: commissionAmount?.toString() || updatedDeal.commissionAmount?.toString() || '',
                  }));
                  
                  // Check if moving to Follow Up stage - need to check venue/city after value update
                  const { stageId } = currentPending;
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
                          setShowDealValueModal(false);
                          setShowVenueModal(true);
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
                      setShowDealValueModal(false);
                      setRmMeetingScheduledModalState({ dealId: deal.id, stageId });
                      return;
                    }

                    const brideValueCur = pipeline.stages.find((s) => s.id === finalDeal.stageId);
                    const brideValueTgt = pipeline.stages.find((s) => s.id === stageId);
                    if (
                      brideValueCur &&
                      brideValueTgt &&
                      isBrideStylePresalesPipelineId(pipeline.id) &&
                      isProspectStageName(brideValueCur.name) &&
                      brideValueCur.id !== brideValueTgt.id &&
                      brideValueTgt.order > brideValueCur.order
                    ) {
                      const blockedDealValuePath = await dealBlocksForwardBridesideMakeFirstCall(finalDeal.id);
                      if (blockedDealValuePath) {
                        const errorMessage =
                          'Please mark Make first call as complete before moving this deal to the next stage.';
                        setErrorMessage(errorMessage);
                        setShowErrorToast(true);
                        setTimeout(() => {
                          setShowErrorToast(false);
                          setErrorMessage(null);
                        }, 5000);
                        setShowDealValueModal(false);
                        pendingStageChangeRef.current = null;
                        setPendingStageChange(null);
                        return;
                      }
                    }

                    if (
                      targetRm &&
                      shouldPromptDealOwnerOnStageChange(
                        finalDeal,
                        pipeline,
                        targetRm,
                        viewerRoleForStagePrompts,
                      )
                    ) {
                      setShowDealValueModal(false);
                      openProspectOwnerPrompt(finalDeal, stageId);
                      return;
                    }

                    // Proceed with stage change (venue is present or not moving to Follow Up)
                    const bridesideStage = resolveBridesideStageMoveRequest(finalDeal, { stageId }, { mergeFrom: deal });
                    await dealsApi.moveToStage(deal.id, bridesideStage.payload);
                    const reloadedDealResponse = await dealsApi.get(deal.id);
                    let reloadedDeal = reloadedDealResponse.deal;
                    reloadedDeal = await rectifyBridesideDealOwnerIfNeeded(reloadedDeal, bridesideStage.preservedOwnerId);
                    setDeal(reloadedDeal);
                    setFormData(prev => ({
                      ...prev,
                      stageId: reloadedDeal.stageId || null,
                    }));
                    
                    // Reload stage durations after stage change
                    await loadStageDurations(deal.id);
                    
                    if (reloadedDeal.pipelineId && reloadedDeal.stageId && reloadedDeal.createdBy !== 'BOT') {
                      const updatedPipeline = pipelines.find(p => p.id === reloadedDeal.pipelineId);
                      if (updatedPipeline) {
                        const targetStage = updatedPipeline.stages.find(s => s.id === reloadedDeal.stageId);
                        if (targetStage) {
                          const targetStageName = targetStage.name.toLowerCase().trim();
                          const isTargetQualified = targetStageName === 'qualified';
                          if (isTargetQualified) {
                            await createQualifiedStageActivities(reloadedDeal);
                            // Reload activities after creating new ones
                            if (id) {
                              await reloadActivities(Number(id));
                            }
                          }
                        }
                      }
                    }
                  }
                  
                  // Clear pending stage change and close modal
                  pendingStageChangeRef.current = null;
                  setPendingStageChange(null);
                  setShowDealValueModal(false);
                } else {
                  // Original logic for WON status
                  const requiresServiceOutcome = Boolean(deal?.serviceAssignments?.length);
                  if (requiresServiceOutcome && (!serviceOutcomes || serviceOutcomes.length === 0)) {
                    throw new Error('Please select at least one service outcome before marking deal WON/LOST.');
                  }
                  if (requiresServiceOutcome && serviceOutcomes && serviceOutcomes.length > 0) {
                    await dealsApi.updateServiceCommercialStatus(
                      Number(id),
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
                  
                  await dealsApi.updateStatus(Number(id), updatePayload);
                  if (eventMappings && eventMappings.length > 0) {
                    await calendarApi.upsertDealEventTypesByDate(Number(id), eventMappings);
                  }
                  // Reload full deal data to get updated updatedAt timestamp
        const reloadedDealResponse = await dealsApi.get(Number(id));
        const reloadedDeal = reloadedDealResponse.deal;
        setDeal(reloadedDeal);
                  setFormData((prev) => ({ 
                    ...prev, 
                    status: 'WON',
                    value: dealValue.toString(),
                    commissionAmount: commissionAmount?.toString() || reloadedDeal.commissionAmount?.toString() || '',
                    source: source || reloadedDeal.source || '',
                    subSource: (source === 'Direct' && subSource) ? subSource : '',
                  }));
                  
                  setShowDealValueModal(false);
                }
              } catch (error: any) {
                console.error('Failed to update deal value:', error);
                const errorMsg = formatDealApiErrorMessage(error) || 'Failed to update deal value.';
                setErrorMessage(errorMsg);
                setShowErrorToast(true);
                setTimeout(() => {
                  setShowErrorToast(false);
                  setErrorMessage(null);
                }, 5000);
                throw error;
              }
            }}
            dealName={deal.name}
            currentValue={deal.value}
            currentCommission={deal.commissionAmount}
            dealSource={deal.source || null}
            dealSubSource={deal.subSource || null}
            currentEventMappings={wonModalEventMappings}
            isStageChange={isStageChange ?? undefined}
            serviceAssignments={deal?.serviceAssignments || null}
            currentPlanningValue={deal?.planningValue ?? null}
            currentDecorValue={deal?.decorValue ?? null}
            currentVenueValue={deal?.venueValue ?? null}
            currentPlanningRefundableToken={deal?.planningRefundableToken ?? null}
            currentVenueNonRefundableToken={deal?.venueNonRefundableToken ?? null}
          />
        );
      })()}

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

      {prospectOwnerStageChange &&
        deal &&
        deal.id === prospectOwnerStageChange.dealId &&
        typeof document !== 'undefined' &&
        document.body &&
        createPortal(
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
              zIndex: 100003,
            }}
            onClick={() => {
              if (prospectOwnerConfirming) return;
              setProspectOwnerStageChange(null);
              setProspectOwnerId('');
              prospectOwnerIdRef.current = '';
            }}
          >
            <div
              style={{
                background: '#fff',
                borderRadius: '8px',
                padding: '24px',
                minWidth: '320px',
                maxWidth: '440px',
              }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="deal-prospect-owner-title"
            >
              <h3
                id="deal-prospect-owner-title"
                style={{ margin: '0 0 16px 0', fontSize: '18px', fontWeight: 600 }}
              >
                Assign deal owner
              </h3>
              <p style={{ margin: '0 0 16px', color: '#4b5563', fontSize: 14 }}>
                Select the deal owner before moving
                {deal.name ? ` "${deal.name}"` : ' this deal'} to{' '}
                {pipelines
                  .find((p) => p.id === deal.pipelineId)
                  ?.stages?.find((s) => s.id === prospectOwnerStageChange.stageId)
                  ?.name?.trim() ?? 'the next stage'}
                .
              </p>
              <div style={{ marginBottom: '16px' }}>
                <label
                  style={{ display: 'block', marginBottom: '8px', fontSize: '14px', fontWeight: 500 }}
                  htmlFor="deal-prospect-owner-select"
                >
                  Deal owner *
                </label>
                <select
                  id="deal-prospect-owner-select"
                  value={prospectOwnerId}
                  onChange={(event) => {
                    const nextOwnerId = event.target.value;
                    prospectOwnerIdRef.current = nextOwnerId;
                    setProspectOwnerId(nextOwnerId);
                    setProspectOwnerStageChange((prev) =>
                      prev ? { ...prev, ownerId: nextOwnerId } : prev,
                    );
                  }}
                  disabled={prospectOwnerConfirming || salesOwnerOptions.length === 0}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: '1px solid #d1d5db',
                    borderRadius: '6px',
                    fontSize: '14px',
                  }}
                >
                  <option value="">
                    {salesOwnerOptions.length === 0 ? 'No users available' : 'Select deal owner'}
                  </option>
                  {salesOwnerOptions.map((user) => (
                    <option key={user.id} value={user.id}>
                      {getUserDisplayLabelForOwner(user)}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  onClick={() => {
                    if (prospectOwnerConfirming) return;
                    setProspectOwnerStageChange(null);
                    setProspectOwnerId('');
                    prospectOwnerIdRef.current = '';
                  }}
                  disabled={prospectOwnerConfirming}
                  style={{
                    padding: '8px 16px',
                    border: '1px solid #d1d5db',
                    borderRadius: '6px',
                    background: '#fff',
                    cursor: prospectOwnerConfirming ? 'not-allowed' : 'pointer',
                    fontSize: '14px',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleProspectOwnerConfirm()}
                  disabled={prospectOwnerConfirming || !prospectOwnerId || salesOwnerOptions.length === 0}
                  style={{
                    padding: '8px 16px',
                    border: 'none',
                    borderRadius: '6px',
                    background:
                      prospectOwnerConfirming || !prospectOwnerId || salesOwnerOptions.length === 0
                        ? '#9ca3af'
                        : '#2563eb',
                    color: '#fff',
                    cursor:
                      prospectOwnerConfirming || !prospectOwnerId || salesOwnerOptions.length === 0
                        ? 'not-allowed'
                        : 'pointer',
                    fontSize: '14px',
                    fontWeight: 500,
                  }}
                >
                  {prospectOwnerConfirming ? 'Saving…' : 'Confirm'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Activity Modal */}
      <ActivityModal
        isOpen={isActivityModalOpen}
        onClose={() => {
          setIsActivityModalOpen(false);
          setEditingActivity(null);
        }}
        initialCategory={activityModalInitialCategory}
        initialActivity={editingActivity}
        initialOrganization={selectedOrganization?.name || ''}
        userOptions={users}
        dealData={!isNewDeal && deal ? {
          dealId: deal.id,
          dealName: deal.name || undefined,
          personId: deal.personId || undefined,
          personName: person?.name || undefined,
          organization: selectedOrganization?.name || undefined,
          organizationId: deal.organizationId || undefined,
          phone: person?.phone || undefined,
          instagramId: person?.instagramId || undefined,
        } : undefined}
        onSave={async (v: ActivityFormValues) => {
          // For Notes tab, auto-generate a subject from the first line of the note
          const rawSubject = v.subject?.trim() || '';
          const autoSubject =
            !rawSubject && activeTab === 'Notes' && v.notes && v.notes.trim()
              ? v.notes.trim().split('\n')[0].slice(0, 80)
              : rawSubject;

          if (!autoSubject) {
            alert('Subject is required');
            return;
          }
          try {
            // If no date is provided, default to today's date in dd/MM/yyyy format (backend format)
            let activityDate = v.date;
            if (!activityDate) {
              const today = new Date();
              const dd = String(today.getDate()).padStart(2, '0');
              const mm = String(today.getMonth() + 1).padStart(2, '0');
              const yyyy = today.getFullYear();
              activityDate = `${dd}/${mm}/${yyyy}`;
            } else if (activityDate.includes('-')) {
              // Convert yyyy-MM-dd to dd/MM/yyyy if needed
              const parts = activityDate.split('-');
              if (parts.length === 3) {
                activityDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
              }
            }

            const isoDateForDateTime = (() => {
              if (!v.date) return undefined;
              if (v.date.includes('-')) return v.date;
              if (v.date.includes('/')) {
                const parts = v.date.split('/');
                if (parts.length === 3) {
                  return `${parts[2]}-${parts[1]}-${parts[0]}`;
                }
              }
              return undefined;
            })();

            const selectedType = (() => {
              // When creating a new entry from the Notes tab, tag it as a NOTE
              if (!editingActivity && activeTab === 'Notes') {
                return 'NOTE';
              }
              return v.type || v.category || 'ACTIVITY';
            })();
            const parentCategory = (() => {
              switch ((selectedType || '').toUpperCase()) {
                case 'CALL':
                  return 'CALL';
                case 'MEETING':
                case 'MEETING_SCHEDULER':
                  return 'MEETING_SCHEDULER';
                case 'FOLLOW_UP':
                case 'SEND_QUOTES':
                case 'TASK':
                case 'OTHER':
                case 'ACTIVITY':
                default:
                  return 'ACTIVITY';
              }
            })();

            const activityData: Partial<ActivityFormValues> = {
              subject: autoSubject,
              date: activityDate,
              dueDate: activityDate, // Set dueDate for filtering (same format)
              startTime: v.startTime || undefined,
              endTime: v.endTime || undefined,
              priority: v.priority ? v.priority.toUpperCase() : undefined,
              assignedUser: v.assignedUser || undefined,
              assignedUserId: v.assignedUserId || undefined,
              notes: v.notes || undefined,
              organization: v.organization || undefined,
              organizationId: v.organizationId || undefined,
              personId: v.personId || undefined,
              dealId: id ? Number(id) : undefined,
              phone: v.phone || undefined,
              instagramId: v.instagramId || undefined,
              // Use category from form if provided, otherwise default to ACTIVITY
              category: parentCategory,
              type: selectedType,
              dateTime: isoDateForDateTime ? `${isoDateForDateTime}T${v.startTime || '00:00'}:00` : undefined,
            };
            
            if (editingActivity) {
              // Update existing activity
              await activitiesApi.update(editingActivity.id, activityData as any);
              setIsActivityModalOpen(false);
              setEditingActivity(null);
              if (id && !isNewDeal) {
                await reloadActivities(Number(id));
              }
            } else {
              // Create new activity
              const createdActivity = await activitiesApi.create(activityData as any);
              setIsActivityModalOpen(false);
              if (id && !isNewDeal) {
                const dealIdNum = Number(id);
                // Add the newly created activity to the state immediately
                if (createdActivity && createdActivity.dealId === dealIdNum) {
                  setActivities(prev => {
                  // Check if activity already exists to avoid duplicates
                  const exists = prev.some(a => a.id === createdActivity.id);
                  if (exists) return prev;
                  return [...prev, createdActivity];
                });
                }
                // Also reload activities after a short delay to ensure we have the latest data
                setTimeout(async () => {
                  await reloadActivities(dealIdNum);
                }, 500);
              }
              // Show confirmation popup
              setShowActivityConfirmation(true);
            }
          } catch (error) {
            console.error('Failed to create activity:', error);
            alert('Failed to create activity');
          }
        }}
      />

      {/* Confirmation popup for successful activity creation */}
      {showActivityConfirmation && typeof document !== 'undefined' && document.body ? createPortal(
        <div 
          style={{
            position: 'fixed',
            top: '16px',
            right: '16px',
            zIndex: 1000002,
          }}
        >
          <div
            className="am-confirmation-modal"
            style={{
              margin: 0,
              width: '360px',
              maxWidth: 'calc(100vw - 32px)',
              padding: '16px 18px',
              borderRadius: '12px',
              boxShadow: '0 10px 24px rgba(0, 0, 0, 0.16)',
            }}
          >
            <div className="am-confirmation-icon">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" fill="#10b981" opacity="0.1"/>
                <path d="M9 12l2 2 4-4" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="12" cy="12" r="10" stroke="#10b981" strokeWidth="2"/>
              </svg>
            </div>
            <h3 className="am-confirmation-title">Activity Scheduled Successfully!</h3>
            <p className="am-confirmation-message">Your activity has been scheduled and saved.</p>
          </div>
        </div>,
        document.body
      ) : null}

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
    </div>
  );
}

