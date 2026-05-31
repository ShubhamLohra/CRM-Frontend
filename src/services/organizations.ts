import axios from 'axios';
import type {
  Organization,
  OrganizationOwner,
  OrganizationRequest,
  OrganizationCategory,
  OrganizationWithDetailsResponse,
  OrganizationDetailsUpdateRequest,
  OrganizationProgress,
  OrganizationActivationProgress,
  OrganizationActivationChecklist,
  BridesideVendor,
  VendorAsset,
  OrganizationEventPricingRow,
  VendorTeamMember,
  VendorData,
  ClientData,
  TeamSizeRow,
  TeamSizeRowsResponse,
  AdditionalInfoData,
  AdditionalInfoSaveRequest,
} from '../types/organization';
import { getStoredToken, logoutAndRedirect } from '../utils/authToken';
import { withApiBase } from '../config/api';

const api = axios.create({
  baseURL: withApiBase('/api/organizations'),
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    (config.headers = config.headers || {}).Authorization = `Bearer ${token}`;
  }
  // For FormData, let the browser set Content-Type with boundary
  if (config.data instanceof FormData) {
    delete (config.headers as Record<string, unknown>)['Content-Type'];
  }
  // Log all requests
  console.log('🔵 organizationsApi REQUEST:', {
    method: config.method?.toUpperCase(),
    url: config.url,
    baseURL: config.baseURL,
    fullURL: `${config.baseURL}${config.url}`,
    hasToken: !!token,
    timestamp: new Date().toISOString(),
  });
  return config;
});

api.interceptors.response.use(
  (response) => {
    // Log successful responses
    const baseURL = response.config?.baseURL || '';
    const url = response.config?.url || '';
    console.log('🔵 organizationsApi RESPONSE (success):', {
      status: response.status,
      statusText: response.statusText,
      url: url,
      fullURL: `${baseURL}${url}`,
      dataLength: Array.isArray(response.data?.data) ? response.data.data.length : 'N/A',
      timestamp: new Date().toISOString(),
    });
    return response;
  },
  (error) => {
    // Log error responses
    const errorBaseURL = error?.config?.baseURL || '';
    const errorURL = error?.config?.url || '';
    console.error('🔴 organizationsApi RESPONSE (error):', {
      status: error?.response?.status,
      statusText: error?.response?.statusText,
      url: errorURL,
      fullURL: `${errorBaseURL}${errorURL}`,
      message: error?.message,
      timestamp: new Date().toISOString(),
    });
    if (error?.response?.status === 401 || error?.response?.status === 403) {
      console.warn(`Unauthorized (${error?.response?.status}) when calling organizations API. Logging out.`);
      logoutAndRedirect();
    }
    return Promise.reject(error);
  },
);

const unwrap = <T,>(payload: any): T => {
  if (payload && typeof payload === 'object' && 'data' in payload && payload.data !== undefined) {
    return payload.data as T;
  }
  return payload as T;
};

type Envelope<T> = {
  success: boolean;
  message?: string;
  data: T;
};

type ActivationChecklistInstagramFields = {
  instagramId: string | null;
  instagramPassword: string | null;
};

const activationBool = (v: unknown): boolean =>
  v === true || v === 1 || v === '1';

/**
 * Normalize GET checklist: vendorContract (+ legacy contractSigned / vendor_contract), masterData (+ masterDataReady), igVet (+ igvet).
 */
function normalizeActivationChecklistFromApi(
  raw: Record<string, unknown> | null | undefined,
): OrganizationActivationChecklist {
  const r = raw ?? {};
  return {
    vendorContract: activationBool(
      r.vendorContract ?? r.contractSigned ?? r.vendor_contract,
    ),
    onboardingFeeReceived: activationBool(r.onboardingFeeReceived),
    gmailAndLoginCredentials: activationBool(r.gmailAndLoginCredentials),
    phoneAndSimIssued: activationBool(r.phoneAndSimIssued),
    calendarSetup: activationBool(r.calendarSetup),
    pricingSheetSetup: activationBool(r.pricingSheetSetup),
    igContactDetails: activationBool(r.igContactDetails),
    igVet: activationBool(r.igVet ?? r.igvet),
    whatsappSetup: activationBool(r.whatsappSetup),
    masterData: activationBool(r.masterData ?? r.masterDataReady),
    hrContractVerification: activationBool(r.hrContractVerification),
    hrPhoneUndertakingForm: activationBool(r.hrPhoneUndertakingForm),
    chatbotSetup: activationBool(r.chatbotSetup),
    quoteReady: activationBool(r.quoteReady),
    clientContractReady: activationBool(r.clientContractReady),
    adSetReady: activationBool(r.adSetReady),
    adBudgetReady: activationBool(r.adBudgetReady),
  };
}

/** PUT body: full checklist, canonical camelCase only (server expects every flag each save). */
function buildActivationChecklistPutBody(
  c: OrganizationActivationChecklist,
): OrganizationActivationChecklist {
  return {
    vendorContract: !!c.vendorContract,
    onboardingFeeReceived: !!c.onboardingFeeReceived,
    gmailAndLoginCredentials: !!c.gmailAndLoginCredentials,
    phoneAndSimIssued: !!c.phoneAndSimIssued,
    calendarSetup: !!c.calendarSetup,
    pricingSheetSetup: !!c.pricingSheetSetup,
    igContactDetails: !!c.igContactDetails,
    igVet: !!c.igVet,
    whatsappSetup: !!c.whatsappSetup,
    masterData: !!c.masterData,
    hrContractVerification: !!c.hrContractVerification,
    hrPhoneUndertakingForm: !!c.hrPhoneUndertakingForm,
    chatbotSetup: !!c.chatbotSetup,
    quoteReady: !!c.quoteReady,
    clientContractReady: !!c.clientContractReady,
    adSetReady: !!c.adSetReady,
    adBudgetReady: !!c.adBudgetReady,
  };
}

function pickFirstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed) return trimmed;
    }
  }
  return null;
}

function extractActivationChecklistInstagramFields(payload: unknown): ActivationChecklistInstagramFields {
  const data = (payload && typeof payload === 'object') ? (payload as Record<string, unknown>) : {};
  const checklist =
    data.checklist && typeof data.checklist === 'object'
      ? (data.checklist as Record<string, unknown>)
      : {};

  return {
    instagramId: pickFirstString(
      data.instagramId,
      data.instaId,
      data.instagramUsername,
      data.igId,
      checklist.instagramId,
      checklist.instaId,
      checklist.instagramUsername,
      checklist.igId,
    ),
    instagramPassword: pickFirstString(
      data.instagramPassword,
      data.instaPassword,
      data.igPassword,
      checklist.instagramPassword,
      checklist.instaPassword,
      checklist.igPassword,
    ),
  };
}

type OrganizationWithVendorsApiData = {
  organization: Organization;
  vendors: BridesideVendor[];
};

export const organizationsApi = {
  list: async (): Promise<Organization[]> => {
    const response = await api.get('');
    return unwrap<Organization[]>(response.data);
  },

  listAccessibleForCurrentUser: async (): Promise<Organization[]> => {
    console.log('🔵 organizationsApi.listAccessibleForCurrentUser: Making GET request to /api/organizations/accessible-for-current-user');
    const response = await api.get('/accessible-for-current-user');
    const responseBaseURL = response.config?.baseURL || '';
    const responseURL = response.config?.url || '';
    console.log('🔵 organizationsApi.listAccessibleForCurrentUser: Response received', {
      status: response.status,
      statusText: response.statusText,
      data: response.data,
      url: responseURL,
      fullUrl: `${responseBaseURL}${responseURL}`,
    });
    return unwrap<Organization[]>(response.data);
  },

  listCategories: async (): Promise<OrganizationCategory[]> => {
    const response = await api.get('/categories');
    return unwrap<OrganizationCategory[]>(response.data);
  },

  listOwners: async (): Promise<OrganizationOwner[]> => {
    const response = await api.get('/owners');
    return unwrap<OrganizationOwner[]>(response.data);
  },

  get: async (id: number): Promise<Organization> => {
    const response = await api.get(`/${id}`);
    return unwrap<Organization>(response.data);
  },

  /**
   * Get organization onboarding progress.
   * GET /api/organizations/{id}/progress
   */
  getProgress: async (id: number): Promise<OrganizationProgress> => {
    const response = await api.get(`/${id}/progress`);
    return unwrap<OrganizationProgress>(response.data);
  },

  /**
   * Get only active organizations (for pipeline creation dropdown).
   * Uses accessible-for-current-user and filters by isActive.
   */
  listActiveOrganizations: async (): Promise<Organization[]> => {
    const response = await api.get('/accessible-for-current-user');
    const orgs = unwrap<Organization[]>(response.data);
    return orgs.filter((o) => o.isActive === true);
  },

  listVendors: async (organizationId: number): Promise<BridesideVendor[]> => {
    const response = await api.get(`/${organizationId}/vendors`);
    const data = unwrap<BridesideVendor[]>(response.data);
    return Array.isArray(data) ? data : [];
  },

  listVendorAssets: async (
    organizationId: number,
    vendorId: number,
  ): Promise<VendorAsset[]> => {
    const response = await api.get(`/${organizationId}/vendors/${vendorId}/assets`);
    const data = unwrap<VendorAsset[]>(response.data);
    return Array.isArray(data) ? data : [];
  },

  /**
   * Create a vendor asset (when none exists).
   * POST /api/organizations/{organizationId}/vendors/{vendorId}/assets
   */
  createVendorAsset: async (
    organizationId: number,
    vendorId: number,
    payload: {
      phoneModel?: string | null;
      phoneIssuedBy?: string | null;
      simCard?: string | null;
      simIssuedBy?: string | null;
      issuedOn?: string | null;
    },
  ): Promise<VendorAsset> => {
    const response = await api.post(
      `/${organizationId}/vendors/${vendorId}/assets`,
      payload,
    );
    return unwrap<VendorAsset>(response.data);
  },

  updateVendorAsset: async (
    organizationId: number,
    vendorId: number,
    assetId: number,
    payload: {
      phoneModel?: string | null;
      phoneIssuedBy?: string | null;
      simCard?: string | null;
      simIssuedBy?: string | null;
      issuedOn?: string | null;
    },
  ): Promise<VendorAsset> => {
    const response = await api.put(
      `/${organizationId}/vendors/${vendorId}/assets/${assetId}`,
      payload,
    );
    return unwrap<VendorAsset>(response.data);
  },

  updateVendorDetails: async (
    organizationId: number,
    vendorId: number,
    payload: {
      vendorName?: string | null;
      username?: string | null;
      about?: string | null;
      contactNumber: string | null;
      officeStudioLocation: string | null;
      baseLocation: string | null;
      officialNumber: string | null;
      emailId: string | null;
      onboardingDate: string | null;
      teamSize: number | null;
      onboardingFee: number | null;
    },
  ): Promise<void> => {
    await api.put(`/${organizationId}/vendors/${vendorId}`, payload);
  },

  /**
   * Create a vendor entry for an organization (when list is empty).
   * Use when user wants to add vendor details for a new organization.
   */
  createVendor: async (
    organizationId: number,
    payload?: {
      username?: string;
      pipelineId?: number;
      igAccountId?: string;
      businessName?: string;
      vendorName?: string;
      about?: string;
      services?: string;
      contactNumber?: string;
      officeStudioLocation?: string;
      baseLocation?: string;
      officialNumber?: string;
      emailId?: string;
      onboardingDate?: string;
      teamSize?: number;
      onboardingFee?: number;
    },
  ): Promise<BridesideVendor> => {
    const response = await api.post(`/${organizationId}/vendors`, payload ?? {});
    return unwrap<BridesideVendor>(response.data);
  },

  /**
   * Update only the about field for a vendor (PATCH).
   * Use for the dedicated About section in Organization Details.
   */
  updateVendorAbout: async (
    organizationId: number,
    vendorId: number,
    about: string | null,
  ): Promise<void> => {
    await api.patch(`/${organizationId}/vendors/${vendorId}/about`, { about });
  },

  /**
   * Get client data (Quote Format, Client Contract Format PDFs).
   * GET /api/organizations/{organizationId}/client-data
   * Returns null if no record exists.
   */
  getClientData: async (organizationId: number): Promise<ClientData | null> => {
    const response = await api.get(`/${organizationId}/client-data`);
    const data = unwrap<ClientData | null>(response.data);
    return data ?? null;
  },

  /**
   * Upload quote format PDF.
   * POST /api/organizations/{organizationId}/client-data/quote-format/upload
   */
  uploadQuoteFormat: async (
    organizationId: number,
    file: File,
  ): Promise<ClientData> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post(
      `/${organizationId}/client-data/quote-format/upload`,
      formData,
    );
    return unwrap<ClientData>(response.data);
  },

  /**
   * Upload client contract format PDF.
   * POST /api/organizations/{organizationId}/client-data/client-contract-format/upload
   */
  uploadClientContractFormat: async (
    organizationId: number,
    file: File,
  ): Promise<ClientData> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post(
      `/${organizationId}/client-data/client-contract-format/upload`,
      formData,
    );
    return unwrap<ClientData>(response.data);
  },

  /**
   * Remove quote format PDF.
   * DELETE /api/organizations/{organizationId}/client-data/quote-format
   */
  removeQuoteFormat: async (
    organizationId: number,
  ): Promise<ClientData> => {
    const response = await api.delete(
      `/${organizationId}/client-data/quote-format`,
    );
    return unwrap<ClientData>(response.data);
  },

  /**
   * Remove client contract format PDF.
   * DELETE /api/organizations/{organizationId}/client-data/client-contract-format
   */
  removeClientContractFormat: async (
    organizationId: number,
  ): Promise<ClientData> => {
    const response = await api.delete(
      `/${organizationId}/client-data/client-contract-format`,
    );
    return unwrap<ClientData>(response.data);
  },

  /**
   * Get vendor data (Master Data Link, Calendar Sheet Link).
   * GET /api/organizations/{organizationId}/vendors/{vendorId}/vendor-data
   * Returns null if no record exists.
   */
  getVendorData: async (
    organizationId: number,
    vendorId: number,
  ): Promise<VendorData | null> => {
    const response = await api.get(
      `/${organizationId}/vendors/${vendorId}/vendor-data`,
    );
    const data = unwrap<VendorData | null>(response.data);
    return data ?? null;
  },

  /**
   * Save vendor data (upsert – create or update).
   * PUT /api/organizations/{organizationId}/vendors/{vendorId}/vendor-data
   */
  saveVendorData: async (
    organizationId: number,
    vendorId: number,
    payload: {
      masterDataLink?: string | null;
      calendarSheetLink?: string | null;
    },
  ): Promise<VendorData> => {
    const response = await api.put(
      `/${organizationId}/vendors/${vendorId}/vendor-data`,
      payload,
    );
    return unwrap<VendorData>(response.data);
  },

  /**
   * List team members for a vendor.
   * GET /api/organizations/{organizationId}/vendors/{vendorId}/team-members
   */
  listTeamMembers: async (
    organizationId: number,
    vendorId: number,
  ): Promise<VendorTeamMember[]> => {
    const response = await api.get(
      `/${organizationId}/vendors/${vendorId}/team-members`,
    );
    const data = unwrap<VendorTeamMember[]>(response.data);
    return Array.isArray(data) ? data : [];
  },

  /**
   * Create a team member for a vendor.
   * POST /api/organizations/{organizationId}/vendors/{vendorId}/team-members
   */
  createTeamMember: async (
    organizationId: number,
    vendorId: number,
    payload: { name: string; designation?: string | null; instagramId?: string | null },
  ): Promise<VendorTeamMember> => {
    const response = await api.post(
      `/${organizationId}/vendors/${vendorId}/team-members`,
      payload,
    );
    return unwrap<VendorTeamMember>(response.data);
  },

  /**
   * Update a team member.
   * PUT /api/organizations/{organizationId}/vendors/{vendorId}/team-members/{memberId}
   */
  updateTeamMember: async (
    organizationId: number,
    vendorId: number,
    memberId: number,
    payload: { name: string; designation?: string | null; instagramId?: string | null },
  ): Promise<VendorTeamMember> => {
    const response = await api.put(
      `/${organizationId}/vendors/${vendorId}/team-members/${memberId}`,
      payload,
    );
    return unwrap<VendorTeamMember>(response.data);
  },

  /**
   * Delete a team member.
   * DELETE /api/organizations/{organizationId}/vendors/{vendorId}/team-members/{memberId}
   */
  deleteTeamMember: async (
    organizationId: number,
    vendorId: number,
    memberId: number,
  ): Promise<void> => {
    await api.delete(
      `/${organizationId}/vendors/${vendorId}/team-members/${memberId}`,
    );
  },

  /**
   * Get team size rows for a vendor.
   * GET /api/organizations/{organizationId}/vendors/{vendorId}/team-size
   */
  getTeamSizeRows: async (
    organizationId: number,
    vendorId: number,
  ): Promise<TeamSizeRowsResponse> => {
    const response = await api.get(
      `/${organizationId}/vendors/${vendorId}/team-size`,
    );
    const data = unwrap<TeamSizeRowsResponse>(response.data);
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    return { rows };
  },

  /**
   * Save (replace) team size rows for a vendor.
   * PUT /api/organizations/{organizationId}/vendors/{vendorId}/team-size
   */
  saveTeamSizeRows: async (
    organizationId: number,
    vendorId: number,
    rows: TeamSizeRow[],
  ): Promise<TeamSizeRowsResponse> => {
    const response = await api.put(
      `/${organizationId}/vendors/${vendorId}/team-size`,
      { rows },
    );
    const data = unwrap<TeamSizeRowsResponse>(response.data);
    const savedRows = Array.isArray(data?.rows) ? data.rows : [];
    return { rows: savedRows };
  },

  /**
   * Get additional info for a vendor.
   * GET /api/organizations/{organizationId}/vendors/{vendorId}/additional-info
   */
  getAdditionalInfo: async (
    organizationId: number,
    vendorId: number,
  ): Promise<AdditionalInfoData | null> => {
    const response = await api.get(
      `/${organizationId}/vendors/${vendorId}/additional-info`,
    );
    const data = unwrap<AdditionalInfoData | null>(response.data);
    return data ?? null;
  },

  /**
   * Save additional info for a vendor.
   * PUT /api/organizations/{organizationId}/vendors/{vendorId}/additional-info
   */
  saveAdditionalInfo: async (
    organizationId: number,
    vendorId: number,
    payload: AdditionalInfoSaveRequest,
  ): Promise<AdditionalInfoData> => {
    const response = await api.put(
      `/${organizationId}/vendors/${vendorId}/additional-info`,
      payload,
    );
    return unwrap<AdditionalInfoData>(response.data);
  },

  /**
   * Upload vendor contract PDF.
   * POST /api/organizations/{organizationId}/vendors/{vendorId}/additional-info/vendor-contract/upload
   */
  uploadVendorContract: async (
    organizationId: number,
    vendorId: number,
    file: File,
  ): Promise<AdditionalInfoData> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post(
      `/${organizationId}/vendors/${vendorId}/additional-info/vendor-contract/upload`,
      formData,
    );
    return unwrap<AdditionalInfoData>(response.data);
  },

  /**
   * Upload vendor logo (image or PDF).
   * POST /api/organizations/{organizationId}/vendors/{vendorId}/additional-info/vendor-logo/upload
   */
  uploadVendorLogo: async (
    organizationId: number,
    vendorId: number,
    file: File,
  ): Promise<AdditionalInfoData> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post(
      `/${organizationId}/vendors/${vendorId}/additional-info/vendor-logo/upload`,
      formData,
    );
    return unwrap<AdditionalInfoData>(response.data);
  },

  /**
   * Save event pricing for a vendor.
   * PUT /api/organizations/{organizationId}/vendors/{vendorId}/event-pricing
   */
  saveEventPricing: async (
    organizationId: number,
    vendorId: number,
    payload: {
      eventPricing?: OrganizationEventPricingRow[] | null;
      eventPricingCurrent?: OrganizationEventPricingRow[] | null;
      eventPricingUpcoming?: OrganizationEventPricingRow[] | null;
    },
  ): Promise<BridesideVendor> => {
    const response = await api.put(
      `/${organizationId}/vendors/${vendorId}/event-pricing`,
      payload,
    );
    return unwrap<BridesideVendor>(response.data);
  },

  /**
   * Rich details endpoint used by the Organization Detail screen.
   *
   * Preferred:
   * - GET /api/organizations/:id/with-details (single call)
   *
   * Fallback:
   * - GET /api/organizations/:id (core org fields)
   * - GET /api/organizations/:id/vendors (vendor-specific fields)
   */
  getWithDetails: async (id: number): Promise<OrganizationWithDetailsResponse> => {
    let organization: Organization;
    let vendors: BridesideVendor[] = [];

    try {
      const withDetailsResp = await api.get<Envelope<OrganizationWithVendorsApiData>>(`/${id}/with-details`);
      const data = unwrap<OrganizationWithVendorsApiData>(withDetailsResp.data);
      organization = data.organization;
      vendors = Array.isArray(data.vendors) ? data.vendors : [];
    } catch (err) {
      const [orgResp, vendorsResp] = await Promise.all([
        api.get(`/${id}`),
        organizationsApi.listVendors(id).catch(() => [] as BridesideVendor[]),
      ]);
      organization = unwrap<Organization>(orgResp.data);
      vendors = vendorsResp;
    }

    const vendor = vendors[0] ?? null;

    const accountOwnerName = vendor?.accountOwner
      ? `${vendor.accountOwner.firstName ?? ''} ${vendor.accountOwner.lastName ?? ''}`.trim()
      : null;

    return {
      organization,
      orgOwnerName: organization.owner?.displayName ?? null,
      vendorId: vendor?.id ?? null,
      vendorsCount: vendors.length,
      vendorName: vendor?.vendorName ?? vendor?.businessName ?? null,
      personalPhone: vendor?.contactNumber ?? null,
      // UI expects a handle-style value; use vendor username.
      instagramId: vendor?.username ?? null,
      // Org manager is editable in the UI via Organization owner selection.
      orgManagerName: organization.owner?.displayName || accountOwnerName || null,
      studioOrOffice: vendor?.officeStudioLocation ?? null,
      baseLocation: vendor?.baseLocation ?? null,
      operationalNumber: vendor?.officialNumber ?? null,
      email: vendor?.emailId ?? null,
      onboardingDate: vendor?.onboardingDate ?? null,
      onboardingFee: vendor?.onboardingFee != null ? String(vendor.onboardingFee) : null,
      teamSize: vendor?.teamSize ?? null,
      about: vendor?.about ?? null,
      eventPricing: vendor?.eventPricing ?? undefined,
      eventPricingCurrent: vendor?.eventPricingCurrent ?? undefined,
      eventPricingUpcoming: vendor?.eventPricingUpcoming ?? undefined,
    };
  },

  create: async (payload: OrganizationRequest): Promise<Organization> => {
    const response = await api.post('', payload);
    return unwrap<Organization>(response.data);
  },

  update: async (id: number, payload: OrganizationRequest): Promise<Organization> => {
    const response = await api.put(`/${id}`, payload);
    return unwrap<Organization>(response.data);
  },

  remove: async (id: number): Promise<void> => {
    await api.delete(`/${id}`);
  },

  /**
   * Get activation checklist + progress for an organization.
   * GET /api/organizations/{id}/activation-checklist — data.completedCount, data.totalCount, data.checklist
   */
  getActivationChecklist: async (id: number): Promise<OrganizationActivationProgress> => {
    const response = await api.get(`/${id}/activation-checklist`);
    const data = unwrap<OrganizationActivationProgress>(response.data);
    return {
      ...data,
      checklist: normalizeActivationChecklistFromApi(
        data.checklist as unknown as Record<string, unknown>,
      ),
    };
  },

  getActivationChecklistInstagramFields: async (id: number): Promise<ActivationChecklistInstagramFields> => {
    const response = await api.get(`/${id}/activation-checklist`);
    const data = unwrap<Record<string, unknown>>(response.data);
    return extractActivationChecklistInstagramFields(data);
  },

  /**
   * Save activation checklist — PUT body must be the full flat checklist (every key explicit true/false).
   * Canonical keys: vendorContract, masterData, igVet, etc.
   */
  saveActivationChecklist: async (
    id: number,
    checklist: OrganizationActivationChecklist,
  ): Promise<OrganizationActivationProgress> => {
    const body = buildActivationChecklistPutBody(checklist);
    const response = await api.put(`/${id}/activation-checklist`, body);
    const data = unwrap<OrganizationActivationProgress>(response.data);
    return {
      ...data,
      checklist: normalizeActivationChecklistFromApi(
        data.checklist as unknown as Record<string, unknown>,
      ),
    };
  },

  patchActivationChecklistInstagramFields: async (
    id: number,
    payload: { instagramId?: string | null; instagramPassword?: string | null },
  ): Promise<ActivationChecklistInstagramFields> => {
    const body: Record<string, string | null> = {};
    if ('instagramId' in payload) {
      // Support backend variants for Instagram ID field name.
      body.instaId = payload.instagramId ?? null;
      body.instagramId = payload.instagramId ?? null;
    }
    if ('instagramPassword' in payload) body.instaPassword = payload.instagramPassword ?? null;
    const response = await api.patch(`/${id}/activation-checklist`, body);
    const data = unwrap<Record<string, unknown>>(response.data);
    return extractActivationChecklistInstagramFields(data);
  },

  /**
   * Save extended vendor profile information from the Organization Detail page.
   * Backend should implement PUT /api/organizations/:id/with-details.
   */
  updateDetails: async (
    id: number,
    payload: OrganizationDetailsUpdateRequest,
  ): Promise<OrganizationWithDetailsResponse> => {
    const response = await api.put(`/${id}/with-details`, payload);
    return unwrap<OrganizationWithDetailsResponse>(response.data);
  },
};


