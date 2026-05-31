import type { Label } from './label';
import type { Person } from './person';
import type { Activity } from '../services/activities';

export type DealStatus = 'IN_PROGRESS' | 'WON' | 'LOST';

export type DealSource = 'Direct' | 'Divert' | 'Reference' | 'Planner' | 'TBS';

export type DealSubSource = 'Instagram' | 'Whatsapp' | 'Landing Page' | 'Email';

/** RM → SM soft assignment after Meeting Scheduled (backend). */
export type DealServiceAssignmentStatus = 'SOFT_ASSIGNED' | 'RELEASED' | string;

export interface DealServiceAssignment {
  assignmentId: number;
  serviceType: string;
  serviceManagerId: number;
  serviceManagerName?: string | null;
  serviceManagerPipelineId?: number | null;
  serviceManagerPipelineName?: string | null;
  status: DealServiceAssignmentStatus;
  commercialWon?: boolean;
  commercialWonAt?: string | null;
  commercialLost?: boolean;
  commercialLostAt?: string | null;
}

/** Child service deal linked from RM deal after Comitted (backend). */
export interface DealServiceDealSummary {
  dealId: number;
  serviceType: string;
  serviceManagerId?: number | null;
  serviceManagerName?: string | null;
  pipelineId?: number | null;
  pipelineName?: string | null;
  stageId?: number | null;
  stageName?: string | null;
  status?: DealStatus | string | null;
}

/** Copied RM deal linked from the original presales deal after Qualified. */
export interface DealRelationshipManagerDealSummary {
  dealId: number;
  serviceType?: string | null;
  ownerId?: number | null;
  ownerDisplayName?: string | null;
  pipelineId?: number | null;
  pipelineName?: string | null;
  stageId?: number | null;
  stageName?: string | null;
  status?: DealStatus | string | null;
}

export interface EventDateDetail {
  date: string;
  eventType?: string | null;
}

export interface Deal {
  id: number;
  name: string;
  value: number;
  personId?: number | null;
  personName?: string | null; // NEW: Person name included in deals API response
  pipelineId?: number | null;
  /** Denormalized pipeline name from list / sibling API. */
  pipelineName?: string | null;
  stageId?: number | null;
  /** Denormalized stage name from list / sibling API. */
  stageName?: string | null;
  sourceId?: number | null;
  organizationId?: number | null;
  categoryId?: number | string | null;
  eventType?: string | null;
  status: DealStatus;
  commissionAmount?: number | null;
  createdAt: string;
  updatedAt?: string | null;
  won_at?: string | null;
  lost_at?: string | null;
  venue?: string | null;
  googleCalendarEventId?: string | null;
  googleCalendarEventIds?: Record<string, string> | null;
  phoneNumber?: string | null;
  email?: string | null;
  finalThankYouSent?: boolean | null;
  eventDateAsked?: boolean | null;
  contactNumberAsked?: boolean | null;
  venueAsked?: boolean | null;
  eventDate?: string | null;
  eventDates?: string[] | null;
  eventDateDetails?: EventDateDetail[] | null;
  label?: Label | null; // Label object from API response (legacy, single label)
  labelId?: number | null; // Label ID for requests/responses (legacy, single label)
  labels?: Label[] | null; // Multiple label objects from API response
  labelIds?: number[] | null; // Multiple label IDs for requests/responses
  source?: DealSource | null;
  subSource?: DealSubSource | null;
  isDiverted?: boolean | null;
  referencedDealId?: number | null;
  referencedPipelineId?: number | null;
  lostReason?: string | null;
  clientBudget?: number | null;
  ownerId?: number | null;
  /** Presales rep user id stored when deal is handed off to Relationship Manager (mirror visibility). */
  previousPresalesOwnerId?: number | null;
  /** Denormalized owner display name from API (e.g. after RM handoff). */
  ownerDisplayName?: string | null;
  /** Denormalized display name from deal detail API when the viewer cannot load full user records */
  ownerName?: string | null;
  /** Embedded owner summary from deal detail API */
  owner?: {
    id: number;
    firstName?: string | null;
    lastName?: string | null;
    displayName?: string | null;
    email?: string | null;
  } | null;
  createdBy?: 'USER' | 'BOT' | null;
  createdByUserId?: number | null;
  createdByName?: string | null;
  probability?: number | null;
  expectedCloseDate?: string | null;
  city?: string | null;
  notes?: string | null;
  company?: boolean | null;
  planningBudget?: number | null;
  decorBudget?: number | null;
  venueBudget?: number | null;
  planningValue?: number | null;
  decorValue?: number | null;
  venueValue?: number | null;
  totalBudget?: number | null;
  totalValue?: number | null;
  planningRefundableToken?: number | null;
  venueNonRefundableToken?: number | null;
  planning_refundable_token?: number | null;
  venue_non_refundable_token?: number | null;
  /** RM pipeline: services of interest (see backend doc). */
  interestedInPlanning?: boolean | null;
  interestedInDecor?: boolean | null;
  interestedInVenue?: boolean | null;
  /** Soft Service Manager assignments (Meeting Scheduled). */
  serviceAssignments?: DealServiceAssignment[] | null;
  /** Child service deals after RM deal reaches Comitted. */
  serviceDeals?: DealServiceDealSummary[] | null;
  /** Copied RM deals created from the original presales deal after Qualified. */
  relationshipManagerDeals?: DealRelationshipManagerDealSummary[] | null;
  /** Present on child service deals — links back to RM deal. */
  parentRmDealId?: number | null;
  /** Present on copied RM/service child deals — links back to the original presales deal. */
  parentPresalesDealId?: number | null;
  /** RM owner id on child service deals for RM visibility. */
  previousRelationshipManagerId?: number | null;
  /** PLANNING | DECOR | VENUE on child service deals. */
  tbsServiceType?: string | null;
  /**
   * Linked deal on the other presales pipeline (Revaah ↔ TBS), embedded by GET /api/deals list/detail.
   * `undefined` = field not returned (legacy). `null` = no sibling. Object = summary to display.
   */
  crossPipelineSibling?: CrossPipelineSiblingSummary | null;
}

/** Read-only summary embedded on Deal or from GET /api/deals/{dealId}/cross-pipeline-sibling */
export interface CrossPipelineSiblingSummary {
  dealId: number;
  pipelineId: number;
  pipelineName: string | null;
  stageId: number | null;
  stageName: string | null;
  value: number;
  status: DealStatus;
  ownerId: number | null;
  ownerDisplayName: string | null;
}

export interface DealCreateRequest {
  name: string;
  value?: number | null;
  personId?: number | null;
  pipelineId?: number | null;
  stageId?: number | null;
  sourceId?: number | null;
  organizationId?: number | null;
  categoryId?: number | string | null;
  eventType?: string | null;
  status?: DealStatus;
  commissionAmount?: number | null;
  venue?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  finalThankYouSent?: boolean | null;
  eventDateAsked?: boolean | null;
  contactNumberAsked?: boolean | null;
  venueAsked?: boolean | null;
  eventDate?: string | null;
  eventDates?: string[] | null;
  eventDateDetails?: EventDateDetail[] | null;
  label?: string | null; // Legacy, single label
  labelId?: number | null; // Legacy, single label
  labelIds?: number[] | null; // Multiple label IDs
  source?: DealSource | null;
  subSource?: DealSubSource | null;
  referencedDealId?: number | null;
  ownerId?: number | null;
  createdBy?: 'USER' | 'BOT' | null;
  createdByUserId?: number | null;
  probability?: number | null;
  expectedCloseDate?: string | null;
  city?: string | null;
  notes?: string | null;
  company?: boolean | null;
  planningBudget?: number | null;
  decorBudget?: number | null;
  venueBudget?: number | null;
  planningValue?: number | null;
  decorValue?: number | null;
  venueValue?: number | null;
  totalBudget?: number | null;
  totalValue?: number | null;
  planningRefundableToken?: number | null;
  venueNonRefundableToken?: number | null;
  planning_refundable_token?: number | null;
  venue_non_refundable_token?: number | null;
}

export interface DealStageUpdateRequest {
  stageId: number;
  ownerId?: number;
  managerId?: number;
  salesOwnerId?: number;
  newOwnerId?: number;
}

export interface DealStatusUpdateRequest {
  status: DealStatus;
  lostReason?: string | null;
  value?: number | null;
  clientBudget?: number | null;
  lost_at?: string | null; // Optional: manually override lost_at timestamp when marking as LOST
}

export type ServiceCommercialStatus = 'WON' | 'LOST' | 'OPEN';

export interface ServiceCommercialStatusUpdate {
  serviceType: string;
  status: ServiceCommercialStatus;
  at?: string;
  serviceValue?: number;
  planningRefundableToken?: number;
  venueNonRefundableToken?: number;
}

export interface DealUpdateRequest {
  name?: string;
  value?: number | null;
  personId?: number | null;
  pipelineId?: number | null;
  stageId?: number | null;
  sourceId?: number | null;
  organizationId?: number | null;
  categoryId?: number | string | null;
  eventType?: string | null;
  status?: DealStatus;
  commissionAmount?: number | null;
  won_at?: string | null;
  lost_at?: string | null;
  venue?: string | null;
  phoneNumber?: string | null;
  email?: string | null;
  finalThankYouSent?: boolean | null;
  eventDateAsked?: boolean | null;
  contactNumberAsked?: boolean | null;
  venueAsked?: boolean | null;
  eventDate?: string | null;
  eventDates?: string[] | null;
  eventDateDetails?: EventDateDetail[] | null;
  label?: string | null; // Legacy, single label
  labelId?: number | null; // Legacy, single label
  labelIds?: number[] | null; // Multiple label IDs
  source?: DealSource | null;
  subSource?: DealSubSource | null;
  ownerId?: number | null;
  /** Some orgs/backend paths sync deal attribution with manager / sales owner ids. */
  managerId?: number | null;
  salesOwnerId?: number | null;
  probability?: number | null;
  expectedCloseDate?: string | null;
  city?: string | null;
  notes?: string | null;
  company?: boolean | null;
  planningBudget?: number | null;
  decorBudget?: number | null;
  venueBudget?: number | null;
  planningValue?: number | null;
  decorValue?: number | null;
  venueValue?: number | null;
  totalBudget?: number | null;
  totalValue?: number | null;
  planningRefundableToken?: number | null;
  venueNonRefundableToken?: number | null;
  planning_refundable_token?: number | null;
  venue_non_refundable_token?: number | null;
  interestedInPlanning?: boolean | null;
  interestedInDecor?: boolean | null;
  interestedInVenue?: boolean | null;
}

export interface DealCategory {
  id: string;
  label: string;
}

// Deal Detail Response - includes deal with related persons and activities
export interface DealDetailResponse {
  deal: Deal;
  persons: Person[];
  activities: Activity[];
}

// Won Deal Edit Requests
export type DealEditRequestStatus = 'PENDING' | 'PERMITTED' | 'REJECTED';

export interface DealEditRequest {
  id: number;
  dealId: number;
  currentDeal: Deal;
  changes: DealUpdateRequest | null;
  reason: string;
  status: DealEditRequestStatus;
  requestedByUserId: number;
  requestedByName: string;
  processedByUserId: number | null;
  processedByName: string | null;
  adminComment: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface DealEditRequestCreatePayload {
  reason: string;
  changes: DealUpdateRequest;
}
