export type TbsUserRole = 'TBS_PRESALES' | 'TBS_REL_MANAGER' | 'TBS_SVC_MANAGER';

/** Service lane for `TBS_SVC_MANAGER` (backend onboarding / soft-assign routing). */
export type TbsServiceType = 'PLANNING' | 'DECOR' | 'VENUE';

/** Pre-sales deal lane (`users.tbs_presales_deal_lane`). Aliases normalized on read. */
export type TbsPresalesDealLane = 'AUTO_DIVERT' | 'DIRECT';

export interface User {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  active: boolean;
  passwordSet: boolean;
  managerId: number | null;
  managerName: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  totalMembers?: number;
  directReports?: number;
  isTbsUser?: boolean;
  tbsHomeOrganizationId?: number | null;
  tbsDefaultPipelineId?: number | null;
  /** TBS Pre-Sales vertical bucket (`categories.id`) when set. */
  managedCategoryId?: number | null;
  managedCategoryName?: string | null;
  /** Set for TBS Pre-Sales when backend returns it. */
  tbsPresalesDealLane?: TbsPresalesDealLane | string | null;
  /** Round-robin order for auto-diverted mirror deals (TBS home org); only when non-empty. */
  tbsAutodivertDealHandlerUserIds?: number[];
  /** Round-robin order for Direct Instagram / Whatsapp inbound deals; only when non-empty. */
  tbsSocialInboundDealHandlerUserIds?: number[];
  /** `TBS_SVC_MANAGER` only — which service pipeline family this user owns. */
  tbsServiceType?: TbsServiceType | string | null;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface CreateUserRequest {
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  managerId?: number | null;
  isTbsUser?: boolean;
  tbsOrganizationId?: number;
  /** TBS_PRESALES + isTbsUser only; order = round-robin order for auto-divert mirror deals. */
  tbsAutodivertDealHandlerUserIds?: number[];
  /** TBS_PRESALES + isTbsUser only; separate RR from autodivert. */
  tbsSocialInboundDealHandlerUserIds?: number[];
  /** Max 255; globally unique among pipelines (case-insensitive). TBS user create only. */
  tbsDefaultPipelineName?: string;
  /** TBS_PRESALES + isTbsUser; category-scoped mirror / social RR bucket. */
  managedCategoryId?: number;
  /** Required on create for `TBS_PRESALES` + `isTbsUser`. */
  tbsPresalesDealLane?: TbsPresalesDealLane;
  /** Required for `TBS_SVC_MANAGER` when backend expects explicit service lane. */
  tbsServiceType?: TbsServiceType;
}

export interface UpdateUserRequest {
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  managerId?: number | null;
  tbsOrganizationId?: number;
  /** TBS_PRESALES: omit = unchanged; [] = clear lane + reset cursor; non-empty = replace. */
  tbsAutodivertDealHandlerUserIds?: number[];
  tbsSocialInboundDealHandlerUserIds?: number[];
  /** TBS_PRESALES: send to update vertical; omit to keep existing. */
  managedCategoryId?: number;
  /** TBS_PRESALES: omit = unchanged; send valid lane to update. */
  tbsPresalesDealLane?: TbsPresalesDealLane;
  /** TBS_SVC_MANAGER: service lane for RM soft-assign / child deal routing. */
  tbsServiceType?: TbsServiceType;
}

export interface SetPasswordRequest {
  token: string;
  password: string;
  confirmPassword: string;
}

