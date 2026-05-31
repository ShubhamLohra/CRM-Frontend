export interface OrganizationOwner {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  displayName: string;
}

export interface Organization {
  id: number;
  name: string;
  category?: string | null;
  owner?: OrganizationOwner | null;
  address?: string | null;
  email?: string | null;
  googleCalendarId?: string | null;
  isActive?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface OrganizationProgress {
  organizationId: number;
  organizationDetailsComplete: boolean;
  assetInfoComplete: boolean;
  eventsPricingComplete: boolean;
  // New: derived from Organization Details "TEAM SIZE" section.
  // Optional because older backend versions may not send it yet.
  teamSizeComplete?: boolean;
  vendorDataComplete: boolean;
  clientDataComplete: boolean;
  // New: derived from Organization Details "ADDITIONAL INFO" section.
  // Optional because older backend versions may not send it yet.
  additionalInfoComplete?: boolean;
  teamMembersComplete: boolean;
  isActive: boolean;
  completedCount: number;
  totalCount: number;
  updatedAt: string;
}

/**
 * Flat checklist body for GET data.checklist and PUT body (all keys every save).
 * Backend canonical flag for “Vendor contract” is vendorContract (aliases on PUT: contractSigned, vendor_contract).
 */
export interface OrganizationActivationChecklist {
  vendorContract: boolean;
  onboardingFeeReceived: boolean;
  gmailAndLoginCredentials: boolean;
  phoneAndSimIssued: boolean;
  calendarSetup: boolean;
  pricingSheetSetup: boolean;
  igContactDetails: boolean;
  igVet: boolean;
  whatsappSetup: boolean;
  masterData: boolean;
  hrContractVerification: boolean;
  hrPhoneUndertakingForm: boolean;
  chatbotSetup: boolean;
  quoteReady: boolean;
  clientContractReady: boolean;
  adSetReady: boolean;
  adBudgetReady: boolean;
}

export interface OrganizationActivationProgress {
  organizationId: number;
  completedCount: number;
  totalCount: number;
  activated: boolean;
  checklist: OrganizationActivationChecklist;
  updatedAt: string;
}

export interface OrganizationRequest {
  name: string;
  category: string;
  ownerId?: number | null;
  email?: string | null;
  address?: string | null;
  googleCalendarId?: string | null;
}

export interface OrganizationCategory {
  /** When present, use for `managedCategoryId` on TBS user APIs (`categories.id`). */
  id?: number;
  code: string;
  label: string;
}


// Extended vendor profile types used by the Organization Detail page

// Brideside Vendors API (Organization Details page)
export interface BridesideVendorAccountOwner {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
}

export interface BridesideVendor {
  id: number;
  username: string;
  organizationId: number;
  pipelineId: number;
  igAccountId: string | null;
  vendorName?: string | null;
  businessName: string | null;
  /** Details of vendor services (plain text, can be long) */
  about: string | null;
  /** JSON string in API response (DB JSON column) */
  services: string | null;
  /** Event pricing (Photography/Planning/Decor: resource rows) */
  eventPricing?: OrganizationEventPricingRow[] | null;
  /** Event pricing current session (Makeup: Jan–Sep) */
  eventPricingCurrent?: OrganizationEventPricingRow[] | null;
  /** Event pricing upcoming session (Makeup: Oct–next Sep) */
  eventPricingUpcoming?: OrganizationEventPricingRow[] | null;
  accountOwner: BridesideVendorAccountOwner | null;

  contactNumber: string | null;
  officeStudioLocation: string | null;
  baseLocation: string | null;
  officialNumber: string | null;
  emailId: string | null;
  onboardingDate: string | null;
  teamSize: number | null;
  onboardingFee: number | null;

  createdAt: string;
  updatedAt: string;
}

export interface VendorAsset {
  id: number;
  vendorId: number;
  organizationId: number;
  phoneModel: string | null;
  phoneIssuedBy: string | null;
  simCard: string | null;
  simIssuedBy: string | null;
  issuedOn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationAssetInfo {
  phoneModel?: string | null;
  simCard?: string | null;
  issuedOn?: string | null; // ISO date string
  /** Person who issued the phone (device) to the vendor */
  phoneIssuedBy?: string | null;
  /** Person who issued the SIM to the vendor */
  simIssuedBy?: string | null;
}

export type OrganizationEventCode = 'Roka' | 'Mehendi' | 'Haldi' | 'Wedding' | 'Reception' | string;

/**
 * Per-artist pricing for a single event row (e.g. "Roka" for primary artist).
 */
export interface OrganizationArtistPricing {
  basePrice?: number | null;
  destinationPrice?: number | null;
  additionalMakeupPrice?: number | null;
  availabilityAtStudio?: string | null;
  policyNotes?: string | null;
  currency?: string | null;
  // Frontend-only helpers for displaying raw text like "30k", "1L"
  basePriceDisplay?: string | null;
  destinationPriceDisplay?: string | null;
  additionalMakeupPriceDisplay?: string | null;
}

/**
 * Team member as shown in the UI form (may include id when loaded from API).
 */
export interface OrganizationTeamMember {
  id?: number;
  name: string;
  designation?: string | null;
  instagramId?: string | null;
}

/**
 * Team member as returned by the Vendor Team Members API.
 */
export interface VendorTeamMember {
  id: number;
  vendorId: number;
  name: string;
  designation: string | null;
  instagramId: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * One row in the Team Size table (per vendor).
 */
export interface TeamSizeRow {
  id?: number;
  guestCount: string;
  eventType: string;
  photographer?: string;
  cinematographer?: string;
  drone?: string;
  notes?: string;
}

export interface TeamSizeRowsResponse {
  rows: TeamSizeRow[];
}

export type AdditionalCustomFieldType = 'number' | 'text' | 'mixed';

export interface AdditionalCustomField {
  id: number;
  label: string;
  type: AdditionalCustomFieldType;
  value: string;
}

export interface AdditionalInfoData {
  id?: number;
  vendorId?: number;
  startingPriceTwoDayWedding: string | null;
  weddingPerDay: string | null;
  turnaroundTime: string | null;
  photographyStyle: string | null;
  travelAccommodationSeparate: 'yes' | 'no' | null;
  vendorContractUrl: string | null;
  vendorLogoUrl: string | null;
  customFields: AdditionalCustomField[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AdditionalInfoSaveRequest {
  startingPriceTwoDayWedding?: string | null;
  weddingPerDay?: string | null;
  turnaroundTime?: string | null;
  photographyStyle?: string | null;
  travelAccommodationSeparate?: 'yes' | 'no' | '' | null;
  vendorContractUrl?: string | null;
  vendorLogoUrl?: string | null;
  customFields?: { label: string; type: AdditionalCustomFieldType; value: string }[];
}

export interface OrganizationEventPricingRow {
  /**
   * Short identifier for the event row (e.g. "Roka").
   */
  code: OrganizationEventCode;
  /**
   * Human-friendly label to render in the UI.
   */
  label: string;
  primary?: OrganizationArtistPricing | null;
  senior?: OrganizationArtistPricing | null;
  junior?: OrganizationArtistPricing | null;
}

export interface OrganizationLinks {
  vendorMasterDataUrl?: string | null;
  calendarSheetUrl?: string | null;
  quoteFormatUrl?: string | null;
  contractFormatUrl?: string | null;
}

/**
 * Client data as returned by the Client Data API (Quote Format, Client Contract Format PDFs).
 */
export interface ClientData {
  id: number;
  organizationId: number;
  quoteFormatUrl: string | null;
  clientContractFormatUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Vendor data as returned by the Vendor Data API (Master Data Link, Calendar Sheet Link).
 */
export interface VendorData {
  id: number;
  vendorId: number;
  masterDataLink: string | null;
  calendarSheetLink: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Shape returned by the upcoming GET /api/organizations/:id/with-details endpoint.
 * This keeps list payloads small while allowing the detail screen to use richer data.
 */
export interface OrganizationWithDetailsResponse {
  organization: Organization;
  // Summary / details panel
  orgOwnerName?: string | null;
  /**
   * When using the Brideside vendors API, the detail page edits vendor fields
   * via PUT /api/organizations/:organizationId/vendors/:vendorId.
   */
  vendorId?: number | null;
  /**
   * Count of vendor rows returned by GET /api/organizations/:id/vendors.
   * The Organization Detail page uses this to show an empty-state banner.
   */
  vendorsCount?: number | null;
  /**
   * Explicit vendor name field shown in the Organization Detail page.
   * This is separate from orgOwnerName / orgManagerName.
   */
  vendorName?: string | null;
  personalPhone?: string | null;
  instagramId?: string | null;
  orgManagerName?: string | null;
  studioOrOffice?: string | null;
  baseLocation?: string | null;
  operationalNumber?: string | null;
  email?: string | null;
  onboardingDate?: string | null; // ISO date string
  onboardingFee?: string | null;
  teamSize?: number | null;

  // Asset information section
  assetInfo?: OrganizationAssetInfo | null;

  // About + pricing + links on the right side
  about?: string | null;
  /** Event pricing (Photography/Planning/Decor) or fallback */
  eventPricing?: OrganizationEventPricingRow[];
  /** Event pricing current session (Makeup: Jan–Sep) */
  eventPricingCurrent?: OrganizationEventPricingRow[];
  /** Event pricing upcoming session (Makeup: Oct–next Sep) */
  eventPricingUpcoming?: OrganizationEventPricingRow[];
  links?: OrganizationLinks | null;
  teamMembers?: OrganizationTeamMember[] | null;
}

/**
 * Payload used when saving changes from the Organization Detail page.
 * Backend can partially update any of these fields.
 */
export interface OrganizationDetailsUpdateRequest {
  orgOwnerName?: string | null;
  /**
   * Vendor name field from the detail page.
   */
  vendorName?: string | null;
  personalPhone?: string | null;
  instagramId?: string | null;
  orgManagerName?: string | null;
  studioOrOffice?: string | null;
  baseLocation?: string | null;
  operationalNumber?: string | null;
  email?: string | null;
  onboardingDate?: string | null;
  onboardingFee?: string | null;
  teamSize?: number | null;
  assetInfo?: OrganizationAssetInfo | null;
  about?: string | null;
  eventPricing?: OrganizationEventPricingRow[];
  links?: OrganizationLinks | null;
  teamMembers?: OrganizationTeamMember[] | null;
}


