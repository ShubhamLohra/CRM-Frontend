import { FormEvent, useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import './Users.css';
import Loader from '../components/Loader';
import { usersApi } from '../services/users';
import { organizationsApi } from '../services/organizations';
import type { User, TbsUserRole, TbsPresalesDealLane, TbsServiceType, CreateUserRequest, UpdateUserRequest } from '../types/user';
import { pipelinesApi } from '../services/pipelines';
import type { OrganizationCategory } from '../types/organization';
import { getStoredUser } from '../utils/authToken';
import {
  TBS_SVC_MANAGER_ORG_OPTIONS,
  getTbsSvcManagerOrgIdForServiceType,
  getTbsSvcManagerServiceTypeForOrgId,
} from '../config/tbsOnboarding';

const PIPELINE_DUPLICATE_MESSAGE = 'A pipeline with the same name already exists';
const TBS_DEFAULT_PIPELINE_NAME_MAX = 255;

const PIPELINE_DUPLICATE_USER_MESSAGE =
  "Pipeline name already in use\n\nAnother pipeline already uses this name. Enter a different name for this team member's default pipeline below, then click Send invite again.";

function normalizePresalesDealLaneFromApi(raw?: string | null): TbsPresalesDealLane | undefined {
  if (raw == null || !String(raw).trim()) return undefined;
  const u = String(raw).trim().toUpperCase();
  if (u === 'AUTO_DIVERT' || u === 'AUTODIVERT' || u === 'AUTO-DIVERT') return 'AUTO_DIVERT';
  if (u === 'DIRECT' || u === 'DIRECT_SOCIAL' || u === 'SOCIAL_INBOUND') return 'DIRECT';
  return undefined;
}

type SortKey = 'name' | 'role' | 'status' | 'createdAt' | 'lastLoginAt';
type SortDirection = 'asc' | 'desc';

const ALLOWED_ROLES = ['ADMIN', 'CATEGORY_MANAGER', 'SALES', 'PRESALES'] as const;
type AllowedRole = (typeof ALLOWED_ROLES)[number];

const TBS_ROLES: readonly TbsUserRole[] = ['TBS_PRESALES', 'TBS_REL_MANAGER', 'TBS_SVC_MANAGER'];

/** Backend may still return pre-migration role names until DB rows are renamed. */
const LEGACY_TBS_ROLE_TO_CANONICAL: Record<string, TbsUserRole> = {
  TBS_PRE_SALES: 'TBS_PRESALES',
  TBS_RELATIONSHIP_MANAGER: 'TBS_REL_MANAGER',
  TBS_SERVICE_MANAGER: 'TBS_SVC_MANAGER',
};

const resolveTbsRole = (role: string): TbsUserRole | null => {
  if (TBS_ROLES.includes(role as TbsUserRole)) return role as TbsUserRole;
  return LEGACY_TBS_ROLE_TO_CANONICAL[role] ?? null;
};

const ROLE_LABELS: Record<AllowedRole, string> = {
  ADMIN: 'Admin',
  CATEGORY_MANAGER: 'Category Manager',
  SALES: 'Sales',
  PRESALES: 'Pre-Sales',
};

const TBS_ROLE_LABELS: Record<TbsUserRole, string> = {
  TBS_PRESALES: 'TBS Pre-Sales',
  TBS_REL_MANAGER: 'TBS Relationship Manager',
  TBS_SVC_MANAGER: 'TBS Service Manager',
};

const ROLE_OPTIONS: Array<{ value: AllowedRole; label: string; requiresManager: boolean }> = [
  { value: 'ADMIN', label: ROLE_LABELS.ADMIN, requiresManager: false },
  { value: 'CATEGORY_MANAGER', label: ROLE_LABELS.CATEGORY_MANAGER, requiresManager: false },
  { value: 'SALES', label: ROLE_LABELS.SALES, requiresManager: true },
  { value: 'PRESALES', label: ROLE_LABELS.PRESALES, requiresManager: true },
];

type InviteFlow = 'acceltancy' | 'tbs';

type InviteFormState = {
  userKind: InviteFlow;
  firstName: string;
  lastName: string;
  email: string;
  role: AllowedRole;
  managerId: string;
  tbsRole: TbsUserRole;
  tbsOrganizationId: string;
  /** Optional override for default TBS pipeline name (max 255; globally unique). */
  tbsDefaultPipelineName: string;
  /** `categories.id` when API exposes it; empty = omit. */
  managedCategoryId: string;
  /** Required on create for TBS Pre-Sales (`tbsPresalesDealLane`). */
  tbsPresalesDealLane: TbsPresalesDealLane;
  /** Required on invite for `TBS_SVC_MANAGER` when backend expects explicit service lane. */
  tbsServiceType: string;
};

const INVITE_FORM_INITIAL: InviteFormState = {
  userKind: 'acceltancy',
  firstName: '',
  lastName: '',
  email: '',
  role: ROLE_OPTIONS[0]?.value ?? 'CATEGORY_MANAGER',
  managerId: '',
  tbsRole: 'TBS_PRESALES',
  tbsOrganizationId: '',
  tbsDefaultPipelineName: '',
  managedCategoryId: '',
  tbsPresalesDealLane: 'AUTO_DIVERT',
  tbsServiceType: '',
};

const TBS_SERVICE_TYPE_OPTIONS: Array<{ value: TbsServiceType; label: string }> = [
  { value: 'PLANNING', label: 'Planning' },
  { value: 'DECOR', label: 'Decor' },
  { value: 'VENUE', label: 'Venue' },
];

const isTbsUserRecord = (user: User): boolean =>
  user.isTbsUser === true || resolveTbsRole(user.role) !== null;

const formatDate = (value: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
};

const getUserRoleLabel = (role: string): string => {
  const tbs = resolveTbsRole(role);
  if (tbs) return TBS_ROLE_LABELS[tbs];
  return (
    ROLE_LABELS[role as AllowedRole] ??
    role.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
  );
};

const buildAvatar = (user: User): string => {
  const initials = [user.firstName, user.lastName]
    .filter(Boolean)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  if (initials.length > 0) return initials;
  return user.email?.[0]?.toUpperCase() ?? '?';
};

export default function Users() {
  const location = useLocation();
  const navigate = useNavigate();
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteLoadingId, setDeleteLoadingId] = useState<number | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | AllowedRole | TbsUserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('createdAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [refreshing, setRefreshing] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);
  const [showDuplicateEmailToast, setShowDuplicateEmailToast] = useState(false);
  const [inviteForm, setInviteForm] = useState(INVITE_FORM_INITIAL);
  const hasHandledOpenModal = useRef(false);
  const [invitePipelineDuplicate, setInvitePipelineDuplicate] = useState(false);
  const [pipelineAvailabilityHint, setPipelineAvailabilityHint] = useState<string | null>(null);
  const [pipelineAvailabilityLoading, setPipelineAvailabilityLoading] = useState(false);
  const [tbsCategoryOptions, setTbsCategoryOptions] = useState<OrganizationCategory[]>([]);
  const editPresalesSnapshot = useRef<{
    managedCategoryId: string;
    tbsPresalesDealLane?: TbsPresalesDealLane;
  } | null>(null);

  // Edit user state
  const [editOpen, setEditOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editForm, setEditForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    role: 'CATEGORY_MANAGER' as string,
    managerId: '',
    tbsOrganizationId: '',
    managedCategoryId: '',
    tbsPresalesDealLane: 'AUTO_DIVERT' as TbsPresalesDealLane,
    tbsServiceType: '' as string,
  });
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [isDetailVisible, setIsDetailVisible] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'tree'>('table');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [selectedSalesId, setSelectedSalesId] = useState<number | null>(null);

  const currentUser = useMemo(() => getStoredUser(), []);
  const isAdmin = (currentUser?.role ?? '').toUpperCase() === 'ADMIN';
  const isCategoryManager = (currentUser?.role ?? '').toUpperCase() === 'CATEGORY_MANAGER';
  // Allow both Admin and Category Manager to see edit/delete actions
  const showActionsColumn = isAdmin || isCategoryManager;
  const canLoadTbsCategoryOptions = isAdmin || isCategoryManager;

  const loadUsers = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      try {
        if (!silent) setLoading(true);
        setError(null);
        if (!silent) setDeleteError(null);
        const data = await usersApi.list();
        setUsers(data);
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Failed to load users.';
        setError(message);
      } finally {
        if (!silent) setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (!inviteSuccess) return;
    const timer = window.setTimeout(() => setInviteSuccess(null), 4000);
    return () => window.clearTimeout(timer);
  }, [inviteSuccess]);

  // Check if modal should be opened from navigation state
  useEffect(() => {
    const state = (location as any)?.state;
    if (state?.openModal && !inviteOpen && !hasHandledOpenModal.current) {
      hasHandledOpenModal.current = true;
      setInviteForm({ ...INVITE_FORM_INITIAL });
      setInvitePipelineDuplicate(false);
      setPipelineAvailabilityHint(null);
      setInviteOpen(true);
      // Clear the state to prevent reopening on re-render
      requestAnimationFrame(() => {
        navigate(location.pathname, { replace: true, state: {} });
      });
    }
  }, [location.pathname, (location as any)?.state, inviteOpen, navigate]);
  
  // Reset the ref when modal is closed and state is cleared
  useEffect(() => {
    if (!inviteOpen) {
      const state = (location as any)?.state;
      if (!state?.openModal && hasHandledOpenModal.current) {
        const timer = setTimeout(() => {
          hasHandledOpenModal.current = false;
        }, 100);
        return () => clearTimeout(timer);
      }
    }
  }, [inviteOpen, (location as any)?.state]);

  const uniqueRoles = useMemo(() => {
    const set = new Set<string>();
    users.forEach((user) => {
      if (ALLOWED_ROLES.includes(user.role as AllowedRole)) set.add(user.role);
      const tbs = resolveTbsRole(user.role);
      if (tbs) set.add(tbs);
    });
    return Array.from(set).sort((a, b) => getUserRoleLabel(a).localeCompare(getUserRoleLabel(b)));
  }, [users]);

  const managerOptions = useMemo(() => {
  const excludeUserId = editOpen && editingUser ? editingUser.id : null;
  
  // Show all active users as manager options, regardless of the selected role
  return users
    .filter((user) => user.active && user.id !== excludeUserId)
    .slice()
    .sort((a, b) => {
      const nameA = `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim().toLowerCase();
      const nameB = `${b.firstName ?? ''} ${b.lastName ?? ''}`.trim().toLowerCase();
      return nameA.localeCompare(nameB);
    });
}, [users, editOpen, editingUser]);

  const editingUserIsTbs = Boolean(editingUser && isTbsUserRecord(editingUser));
  const inviteIsTbs = inviteForm.userKind === 'tbs';

  const resolvedDefaultPipelineNameForCheck = useCallback((): string => {
    const override = inviteForm.tbsDefaultPipelineName.trim();
    if (override) return override.slice(0, TBS_DEFAULT_PIPELINE_NAME_MAX);
    const fromName = `${inviteForm.firstName.trim()} ${inviteForm.lastName.trim()}`.trim();
    if (fromName) return fromName.slice(0, TBS_DEFAULT_PIPELINE_NAME_MAX);
    return inviteForm.email.trim().slice(0, TBS_DEFAULT_PIPELINE_NAME_MAX);
  }, [inviteForm.tbsDefaultPipelineName, inviteForm.firstName, inviteForm.lastName, inviteForm.email]);

  const categoriesWithNumericId = useMemo(
    () => tbsCategoryOptions.filter((c) => typeof c.id === 'number' && Number.isFinite(c.id)),
    [tbsCategoryOptions],
  );

  useEffect(() => {
    const needCategories =
      (inviteOpen && inviteForm.userKind === 'tbs' && inviteForm.tbsRole === 'TBS_PRESALES') ||
      (editOpen && editingUserIsTbs && editForm.role === 'TBS_PRESALES');
    if (!needCategories || !canLoadTbsCategoryOptions) return;
    let cancelled = false;
    void (async () => {
      try {
        const list = await organizationsApi.listCategories();
        if (!cancelled) setTbsCategoryOptions(list);
      } catch {
        if (!cancelled) setTbsCategoryOptions([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    inviteOpen,
    inviteForm.userKind,
    inviteForm.tbsRole,
    editOpen,
    editingUserIsTbs,
    editForm.role,
    canLoadTbsCategoryOptions,
  ]);

  useEffect(() => {
    if (!inviteOpen || !inviteIsTbs || !isAdmin) {
      setPipelineAvailabilityHint(null);
      setPipelineAvailabilityLoading(false);
      return;
    }
    const name = resolvedDefaultPipelineNameForCheck();
    if (!name) {
      setPipelineAvailabilityHint(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        setPipelineAvailabilityLoading(true);
        try {
          const r = await pipelinesApi.checkName(name);
          if (!cancelled) {
            setPipelineAvailabilityHint(
              r.available ? `“${r.nameChecked}” is available.` : `“${r.nameChecked}” is already taken.`,
            );
          }
        } catch {
          if (!cancelled) setPipelineAvailabilityHint(null);
        } finally {
          if (!cancelled) setPipelineAvailabilityLoading(false);
        }
      })();
    }, 650);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inviteOpen, inviteIsTbs, isAdmin, resolvedDefaultPipelineNameForCheck]);

  const requiresManager = useMemo(() => {
    if (inviteOpen && inviteIsTbs) return false;
    if (editOpen && editingUserIsTbs) return false;
    const role = editOpen ? editForm.role : inviteForm.role;
    return ROLE_OPTIONS.find((option) => option.value === role as AllowedRole)?.requiresManager ?? false;
  }, [inviteOpen, inviteIsTbs, inviteForm.role, editOpen, editingUserIsTbs, editForm.role]);

const filteredUsers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users
      .filter((user) => {
        if (roleFilter !== 'ALL') {
          const userRoleKey = resolveTbsRole(user.role) ?? user.role;
          const filterKey = resolveTbsRole(roleFilter) ?? roleFilter;
          if (userRoleKey !== filterKey) return false;
        }
        if (statusFilter === 'ACTIVE' && !user.active) return false;
        if (statusFilter === 'INACTIVE' && user.active) return false;

        if (term.length === 0) return true;
        const haystack = [
          user.firstName,
          user.lastName,
          user.email,
          user.role,
          user.managerName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(term);
      })
      .sort((a, b) => {
        const direction = sortDirection === 'asc' ? 1 : -1;
        switch (sortKey) {
          case 'name': {
            const nameA = `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim().toLowerCase();
            const nameB = `${b.firstName ?? ''} ${b.lastName ?? ''}`.trim().toLowerCase();
            return nameA.localeCompare(nameB) * direction;
          }
          case 'role':
            return getUserRoleLabel(a.role).localeCompare(getUserRoleLabel(b.role)) * direction;
          case 'status': {
            const delta = Number(a.active) - Number(b.active);
            return delta * direction;
          }
          case 'lastLoginAt': {
            const timeA = a.lastLoginAt ? new Date(a.lastLoginAt).getTime() : 0;
            const timeB = b.lastLoginAt ? new Date(b.lastLoginAt).getTime() : 0;
            return (timeA - timeB) * direction;
          }
          case 'createdAt':
          default: {
            const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
            const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
            return (timeA - timeB) * direction;
          }
        }
      });
  }, [users, search, roleFilter, statusFilter, sortKey, sortDirection]);

  useEffect(() => {
    if (filteredUsers.length === 0) {
      if (selectedUser) {
        setSelectedUser(null);
      }
      return;
    }
    if (!selectedUser || !filteredUsers.some((user) => user.id === selectedUser.id)) {
      setSelectedUser(filteredUsers[0]);
      setIsDetailVisible(true);
    }
  }, [filteredUsers, selectedUser]);

  const admins = useMemo(() => users.filter((user) => user.role === 'ADMIN'), [users]);
  const categoryManagers = useMemo(() => users.filter((user) => user.role === 'CATEGORY_MANAGER'), [users]);
  const salesUsers = useMemo(() => users.filter((user) => user.role === 'SALES'), [users]);
  const preSalesUsers = useMemo(() => users.filter((user) => user.role === 'PRESALES'), [users]);

  useEffect(() => {
    if (viewMode !== 'tree') return;
    if (categoryManagers.length === 0) {
      setSelectedCategoryId(null);
      setSelectedSalesId(null);
      return;
    }
    if (!selectedCategoryId || !categoryManagers.some((cm) => cm.id === selectedCategoryId)) {
      setSelectedCategoryId(categoryManagers[0].id);
      setSelectedSalesId(null);
      return;
    }
    const linkedSales = salesUsers.filter((sales) => sales.managerId === selectedCategoryId);
    if (
      selectedSalesId &&
      !linkedSales.some((sales) => sales.id === selectedSalesId)
    ) {
      setSelectedSalesId(linkedSales[0]?.id ?? null);
    } else if (!selectedSalesId && linkedSales.length > 0) {
      setSelectedSalesId(linkedSales[0].id);
    }
  }, [viewMode, categoryManagers, salesUsers, selectedCategoryId, selectedSalesId]);

  const selectedCategory = useMemo(
    () => categoryManagers.find((manager) => manager.id === selectedCategoryId) ?? null,
    [categoryManagers, selectedCategoryId],
  );

  const salesForSelectedCategory = useMemo(() => {
    if (!selectedCategory) return [];
    return salesUsers.filter((sales) => sales.managerId === selectedCategory.id);
  }, [salesUsers, selectedCategory]);

  const selectedSales = useMemo(
    () => salesForSelectedCategory.find((sales) => sales.id === selectedSalesId) ?? null,
    [salesForSelectedCategory, selectedSalesId],
  );

  const preSalesForSelectedSales = useMemo(() => {
    if (!selectedSales) return [];
    return preSalesUsers.filter((preSales) => preSales.managerId === selectedSales.id);
  }, [preSalesUsers, selectedSales]);

  const handleSort = (key: SortKey) => {
    setSortKey((prevKey) => {
      if (prevKey === key) {
        setSortDirection((prevDir) => (prevDir === 'asc' ? 'desc' : 'asc'));
        return prevKey;
      }
      setSortDirection(key === 'createdAt' || key === 'lastLoginAt' ? 'desc' : 'asc');
      return key;
    });
  };

  const sortIndicator = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDirection === 'asc' ? '▲' : '▼';
  };

  const handleInviteFieldChange = (key: keyof InviteFormState, value: string) => {
    if (key === 'tbsPresalesDealLane') {
      if (value !== 'AUTO_DIVERT' && value !== 'DIRECT') return;
      setInviteForm((prev) => ({ ...prev, tbsPresalesDealLane: value as TbsPresalesDealLane }));
      return;
    }
    if (key === 'userKind') {
      setInviteForm((prev) => ({
        ...prev,
        userKind: value as InviteFlow,
        managerId: '',
        tbsOrganizationId: '',
        tbsDefaultPipelineName: '',
        managedCategoryId: '',
        tbsPresalesDealLane: 'AUTO_DIVERT',
        tbsServiceType: '',
      }));
      return;
    }
    if (key === 'tbsRole') {
      const nextRole = value as TbsUserRole;
      setInviteForm((prev) => {
        let org = nextRole === 'TBS_SVC_MANAGER' ? prev.tbsOrganizationId : '';
        let st = nextRole === 'TBS_SVC_MANAGER' ? prev.tbsServiceType : '';
        if (nextRole === 'TBS_SVC_MANAGER') {
          if (org.trim()) {
            const mapped = getTbsSvcManagerServiceTypeForOrgId(Number(org));
            if (mapped) st = mapped;
          } else if (st === 'PLANNING' || st === 'DECOR' || st === 'VENUE') {
            const oid = getTbsSvcManagerOrgIdForServiceType(st);
            org = oid != null ? String(oid) : '';
          }
          if (org.trim() && st) {
            const fromOrg = getTbsSvcManagerServiceTypeForOrgId(Number(org));
            if (fromOrg && fromOrg !== st) st = fromOrg;
          }
        }
        return {
          ...prev,
          tbsRole: nextRole,
          tbsOrganizationId: org,
          tbsServiceType: st,
          ...(nextRole !== 'TBS_PRESALES'
            ? {
                managedCategoryId: '',
                tbsPresalesDealLane: 'AUTO_DIVERT',
              }
            : {}),
        };
      });
      return;
    }
    if (key === 'role') {
      setInviteForm((prev) => ({
        ...prev,
        role: value as AllowedRole,
        managerId: '',
      }));
      return;
    }
    if (key === 'tbsOrganizationId') {
      setInviteForm((prev) => {
        if (prev.tbsRole !== 'TBS_SVC_MANAGER') {
          return { ...prev, tbsOrganizationId: value };
        }
        const nextSt =
          value.trim() === ''
            ? ''
            : getTbsSvcManagerServiceTypeForOrgId(Number(value)) ?? '';
        return { ...prev, tbsOrganizationId: value, tbsServiceType: nextSt };
      });
      return;
    }
    if (key === 'tbsServiceType') {
      setInviteForm((prev) => {
        if (prev.tbsRole !== 'TBS_SVC_MANAGER') {
          return { ...prev, tbsServiceType: value };
        }
        if (!value.trim()) {
          return { ...prev, tbsServiceType: '', tbsOrganizationId: '' };
        }
        const orgId = getTbsSvcManagerOrgIdForServiceType(value as TbsServiceType);
        return {
          ...prev,
          tbsServiceType: value,
          tbsOrganizationId: orgId != null ? String(orgId) : prev.tbsOrganizationId,
        };
      });
      return;
    }

    if (key === 'tbsDefaultPipelineName') {
      setInvitePipelineDuplicate(false);
    }
    setInviteForm((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const closeInviteModal = (force = false) => {
    if (inviteLoading && !force) return;
    setInviteOpen(false);
    setInviteError(null);
    setInvitePipelineDuplicate(false);
    setPipelineAvailabilityHint(null);
    setInviteForm({ ...INVITE_FORM_INITIAL });
    hasHandledOpenModal.current = false;
    // Clear location state to prevent modal from reopening
    navigate(location.pathname, { replace: true, state: {} });
  };

  const handleInviteSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!inviteForm.firstName.trim() || !inviteForm.lastName.trim()) {
      setInviteError('First and last name are required.');
      return;
    }
    if (!inviteForm.email.trim()) {
      setInviteError('Email address is required.');
      return;
    }
    if (!inviteForm.email.includes('@')) {
      setInviteError('Please enter a valid email address.');
      return;
    }
    if (!inviteIsTbs && requiresManager && !inviteForm.managerId) {
      setInviteError('Select a manager for this role.');
      return;
    }
    if (inviteIsTbs && inviteForm.tbsRole === 'TBS_SVC_MANAGER' && !inviteForm.tbsOrganizationId) {
      setInviteError('Select an organization for this role.');
      return;
    }
    if (inviteIsTbs && inviteForm.tbsRole === 'TBS_SVC_MANAGER' && !inviteForm.tbsServiceType.trim()) {
      setInviteError('Select a service type (Planning, Decor, or Venue) for this Service Manager.');
      return;
    }

    setInviteLoading(true);
    setInviteError(null);
    setInvitePipelineDuplicate(false);
    try {
      let payload: CreateUserRequest;
      if (inviteIsTbs) {
        payload = {
          email: inviteForm.email.trim(),
          firstName: inviteForm.firstName.trim(),
          lastName: inviteForm.lastName.trim(),
          role: inviteForm.tbsRole,
          isTbsUser: true,
        };
        if (inviteForm.tbsRole === 'TBS_SVC_MANAGER') {
          const oid = Number(inviteForm.tbsOrganizationId);
          payload.tbsOrganizationId = oid;
          const mapped = getTbsSvcManagerServiceTypeForOrgId(oid);
          payload.tbsServiceType = (mapped ?? inviteForm.tbsServiceType.trim()) as TbsServiceType;
        }
        const pipe = inviteForm.tbsDefaultPipelineName.trim();
        if (pipe) {
          payload.tbsDefaultPipelineName = pipe.slice(0, TBS_DEFAULT_PIPELINE_NAME_MAX);
        }
        if (inviteForm.tbsRole === 'TBS_PRESALES') {
          const mid = inviteForm.managedCategoryId.trim();
          if (mid) payload.managedCategoryId = Number(mid);
          payload.tbsPresalesDealLane = inviteForm.tbsPresalesDealLane;
        }
      } else {
        payload = {
          email: inviteForm.email.trim(),
          firstName: inviteForm.firstName.trim(),
          lastName: inviteForm.lastName.trim(),
          role: inviteForm.role,
          ...(inviteForm.managerId ? { managerId: Number(inviteForm.managerId) } : {}),
        };
      }
      const created = await usersApi.createUser(payload);
      setInviteSuccess(`Invitation sent to ${created.email}.`);
      setInvitePipelineDuplicate(false);
      closeInviteModal(true);
      await loadUsers();
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to invite user.';
      const normalized = typeof message === 'string' ? message.trim() : String(message);
      if (normalized === PIPELINE_DUPLICATE_MESSAGE) {
        setInvitePipelineDuplicate(true);
        setShowDuplicateEmailToast(false);
        setInviteError(PIPELINE_DUPLICATE_USER_MESSAGE);
        return;
      }
      const errorMessage = normalized.toLowerCase();
      const looksLikeEmailConflict =
        (errorMessage.includes('email') || errorMessage.includes('user')) &&
        (errorMessage.includes('already exists') ||
          errorMessage.includes('duplicate') ||
          errorMessage.includes('taken') ||
          errorMessage.includes('exist'));

      if (looksLikeEmailConflict) {
        setInvitePipelineDuplicate(false);
        setShowDuplicateEmailToast(true);
      } else {
        setInvitePipelineDuplicate(false);
        setInviteError(normalized);
      }
    } finally {
      setInviteLoading(false);
    }
  };

  const handleEditUser = (user: User) => {
    if (!isAdmin) return;
    setEditingUser(user);
    const tbs = isTbsUserRecord(user);
    const resolvedTbs = tbs ? resolveTbsRole(user.role) : null;
    const savedLane = normalizePresalesDealLaneFromApi(
      typeof user.tbsPresalesDealLane === 'string' ? user.tbsPresalesDealLane : undefined,
    );
    const smOrgId =
      tbs && resolvedTbs === 'TBS_SVC_MANAGER' && user.tbsHomeOrganizationId != null
        ? String(user.tbsHomeOrganizationId)
        : '';
    let smServiceType =
      user.tbsServiceType === 'PLANNING' ||
      user.tbsServiceType === 'DECOR' ||
      user.tbsServiceType === 'VENUE'
        ? user.tbsServiceType
        : '';
    if (smOrgId) {
      const mapped = getTbsSvcManagerServiceTypeForOrgId(Number(smOrgId));
      if (mapped) smServiceType = mapped;
    }
    setEditForm({
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      email: user.email || '',
      role: tbs ? resolvedTbs ?? user.role : (user.role as AllowedRole) || 'CATEGORY_MANAGER',
      managerId: tbs ? '' : user.managerId ? user.managerId.toString() : '',
      tbsOrganizationId: smOrgId,
      managedCategoryId: user.managedCategoryId != null ? String(user.managedCategoryId) : '',
      tbsPresalesDealLane: savedLane ?? 'AUTO_DIVERT',
      tbsServiceType: smServiceType,
    });
    if (tbs && resolvedTbs === 'TBS_PRESALES') {
      editPresalesSnapshot.current = {
        managedCategoryId: user.managedCategoryId != null ? String(user.managedCategoryId) : '',
        tbsPresalesDealLane: savedLane,
      };
    } else {
      editPresalesSnapshot.current = null;
    }
    setEditError(null);
    setEditSuccess(null);
    setEditOpen(true);
  };

  const closeEditModal = (force = false) => {
    if (editLoading && !force) return;
    setEditOpen(false);
    setEditError(null);
    setEditSuccess(null);
    setEditingUser(null);
    setEditForm({
      firstName: '',
      lastName: '',
      email: '',
      role: 'CATEGORY_MANAGER',
      managerId: '',
      tbsOrganizationId: '',
      managedCategoryId: '',
      tbsPresalesDealLane: 'AUTO_DIVERT',
      tbsServiceType: '',
    });
    editPresalesSnapshot.current = null;
  };

  const handleEditFieldChange = (key: keyof typeof editForm, value: string) => {
    if (key === 'tbsPresalesDealLane') {
      if (value !== 'AUTO_DIVERT' && value !== 'DIRECT') return;
      setEditForm((prev) => ({ ...prev, tbsPresalesDealLane: value as TbsPresalesDealLane }));
      return;
    }
    if (key === 'role') {
      setEditForm((prev) => {
        let org = value === 'TBS_SVC_MANAGER' ? prev.tbsOrganizationId : '';
        let st = value === 'TBS_SVC_MANAGER' ? prev.tbsServiceType : '';
        if (value === 'TBS_SVC_MANAGER') {
          if (org.trim()) {
            const mapped = getTbsSvcManagerServiceTypeForOrgId(Number(org));
            if (mapped) st = mapped;
          } else if (st === 'PLANNING' || st === 'DECOR' || st === 'VENUE') {
            const oid = getTbsSvcManagerOrgIdForServiceType(st);
            org = oid != null ? String(oid) : '';
          }
          if (org.trim() && st) {
            const fromOrg = getTbsSvcManagerServiceTypeForOrgId(Number(org));
            if (fromOrg && fromOrg !== st) st = fromOrg;
          }
        }
        return {
          ...prev,
          role: value,
          managerId: '',
          tbsOrganizationId: org,
          tbsServiceType: st,
          ...(value !== 'TBS_PRESALES'
            ? {
                managedCategoryId: '',
                tbsPresalesDealLane: 'AUTO_DIVERT',
              }
            : {}),
        };
      });
      return;
    }
    if (key === 'tbsOrganizationId') {
      setEditForm((prev) => {
        if (prev.role !== 'TBS_SVC_MANAGER') {
          return { ...prev, tbsOrganizationId: value };
        }
        const nextSt =
          value.trim() === ''
            ? ''
            : getTbsSvcManagerServiceTypeForOrgId(Number(value)) ?? '';
        return { ...prev, tbsOrganizationId: value, tbsServiceType: nextSt };
      });
      return;
    }
    if (key === 'tbsServiceType') {
      setEditForm((prev) => {
        if (prev.role !== 'TBS_SVC_MANAGER') {
          return { ...prev, tbsServiceType: value };
        }
        if (!value.trim()) {
          return { ...prev, tbsServiceType: '', tbsOrganizationId: '' };
        }
        const orgId = getTbsSvcManagerOrgIdForServiceType(value as TbsServiceType);
        return {
          ...prev,
          tbsServiceType: value,
          tbsOrganizationId: orgId != null ? String(orgId) : prev.tbsOrganizationId,
        };
      });
      return;
    }

    setEditForm((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const handleEditSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingUser) return;

    if (!editForm.firstName.trim() || !editForm.lastName.trim()) {
      setEditError('First and last name are required.');
      return;
    }
    if (!editForm.email.trim()) {
      setEditError('Email address is required.');
      return;
    }
    if (!editForm.email.includes('@')) {
      setEditError('Please enter a valid email address.');
      return;
    }
    if (!editingUserIsTbs && requiresManager && !editForm.managerId) {
      setEditError('Select a manager for this role.');
      return;
    }
    if (
      editingUserIsTbs &&
      editForm.role === 'TBS_SVC_MANAGER' &&
      !editForm.tbsOrganizationId
    ) {
      setEditError('Select an organization for this role.');
      return;
    }
    if (
      editingUserIsTbs &&
      editForm.role === 'TBS_SVC_MANAGER' &&
      !editForm.tbsServiceType.trim()
    ) {
      setEditError('Select a service type (Planning, Decor, or Venue) for this Service Manager.');
      return;
    }

    setEditLoading(true);
    setEditError(null);
    setEditSuccess(null);
    try {
      let payload: UpdateUserRequest;
      if (editingUserIsTbs) {
        payload = {
          email: editForm.email.trim(),
          firstName: editForm.firstName.trim(),
          lastName: editForm.lastName.trim(),
          role: editForm.role,
          managerId: null,
        };
        if (editForm.role === 'TBS_SVC_MANAGER') {
          const oid = Number(editForm.tbsOrganizationId);
          payload.tbsOrganizationId = oid;
          const mapped = getTbsSvcManagerServiceTypeForOrgId(oid);
          payload.tbsServiceType = (mapped ?? editForm.tbsServiceType.trim()) as TbsServiceType;
        }
        if (editForm.role === 'TBS_PRESALES' && editPresalesSnapshot.current) {
          const snap = editPresalesSnapshot.current;
          const nextManaged = (editForm.managedCategoryId || '').trim();
          const snapManaged = (snap.managedCategoryId || '').trim();
          if (snapManaged !== nextManaged && nextManaged) {
            payload.managedCategoryId = Number(nextManaged);
          }
          const savedLane = snap.tbsPresalesDealLane;
          const draftLane = editForm.tbsPresalesDealLane;
          const shouldSendLane =
            savedLane === undefined ? draftLane !== 'AUTO_DIVERT' : draftLane !== savedLane;
          if (shouldSendLane) {
            payload.tbsPresalesDealLane = draftLane;
          }
        }
      } else {
        payload = {
          email: editForm.email.trim(),
          firstName: editForm.firstName.trim(),
          lastName: editForm.lastName.trim(),
          role: editForm.role,
          managerId: editForm.managerId ? Number(editForm.managerId) : null,
        };
      }
      const updated = await usersApi.updateUser(editingUser.id, payload);
      setEditSuccess(`User ${updated.email} updated successfully.`);
      closeEditModal(true);
      await loadUsers();
      // Update selected user if it was the one being edited
      if (selectedUser?.id === editingUser.id) {
        setSelectedUser(updated);
      }
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to update user.';
      setEditError(message);
    } finally {
      setEditLoading(false);
    }
  };

  const handleDeleteUser = async (user: User) => {
    if (!isAdmin) return;
    if (currentUser?.userId && currentUser.userId === user.id) {
      setDeleteError("You can't delete your own account.");
      return;
    }

    const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
    const label = fullName.length > 0 ? fullName : user.email;
    const confirmed = window.confirm(`Delete ${label}? This action cannot be undone.`);
    if (!confirmed) return;

    try {
      setDeleteLoadingId(user.id);
      setDeleteError(null);
      await usersApi.deleteUser(user.id);
      setUsers((prev) => prev.filter((item) => item.id !== user.id));
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to delete user.';
      setDeleteError(message);
    } finally {
      setDeleteLoadingId(null);
    }
  };

  const renderDetailPanel = () => {
    if (!selectedUser) {
      return null;
    }

    if (!isDetailVisible) {
      return (
        <div className="detail-card-slot">
          <button className="detail-reopen" type="button" onClick={() => setIsDetailVisible(true)}>
            Show details
          </button>
        </div>
      );
    }

    const displayName =
      [selectedUser.firstName, selectedUser.lastName].filter(Boolean).join(' ').trim() || selectedUser.email;

    const totalMembers = selectedUser.totalMembers ?? 0;
    const directReports = selectedUser.directReports ?? 0;

    return (
      <div className="detail-card-slot">
        <aside className="detail-card-overlay">
          <div className="user-detail-card">
            <button
              className="detail-close-btn"
              type="button"
              aria-label="Close user details"
              onClick={() => setIsDetailVisible(false)}
            >
              ×
            </button>
            <div className="detail-card-header-section">
              <div className="detail-name-section">
                <div className="detail-avatar">{buildAvatar(selectedUser)}</div>
                <p className="detail-user-name">{displayName}</p>
                <span className="detail-role-pill">{getUserRoleLabel(selectedUser.role)}</span>
                <p className="detail-user-email">{selectedUser.email}</p>
              </div>
              <div className="detail-stats-section">
                <div className="stat-box">
                  <div className="stat-number">{totalMembers}</div>
                  <div className="stat-label">Total Members</div>
                </div>
                <div className="stat-box">
                  <div className="stat-number">{directReports}</div>
                  <div className="stat-label">Direct Reports</div>
                </div>
              </div>
            </div>

            <div className="detail-info-section">
              <div className="detail-info-line">
                <span className="detail-info-label">Status:</span>
                <span className="detail-info-value">{selectedUser.active ? 'Active' : 'Inactive'}</span>
              </div>
              <div className="detail-info-line">
                <span className="detail-info-label">Role:</span>
                <span className="detail-info-value">{getUserRoleLabel(selectedUser.role)}</span>
              </div>
              <div className="detail-info-line">
                <span className="detail-info-label">Manager:</span>
                <span className="detail-info-value">{selectedUser.managerName ?? '—'}</span>
              </div>
              <div className="detail-info-line">
                <span className="detail-info-label">Created:</span>
                <span className="detail-info-value">{formatDate(selectedUser.createdAt)}</span>
              </div>
              <div className="detail-info-line">
                <span className="detail-info-label">Last login:</span>
                <span className="detail-info-value">{formatDate(selectedUser.lastLoginAt)}</span>
              </div>
              {isTbsUserRecord(selectedUser) && (
                <>
                  <div className="detail-info-line">
                    <span className="detail-info-label">User type:</span>
                    <span className="detail-info-value">TBS</span>
                  </div>
                  {selectedUser.tbsHomeOrganizationId != null && (
                    <div className="detail-info-line">
                      <span className="detail-info-label">TBS home organization:</span>
                      <span className="detail-info-value">{selectedUser.tbsHomeOrganizationId}</span>
                    </div>
                  )}
                  {selectedUser.tbsDefaultPipelineId != null && (
                    <div className="detail-info-line">
                      <span className="detail-info-label">TBS default pipeline:</span>
                      <span className="detail-info-value">{selectedUser.tbsDefaultPipelineId}</span>
                    </div>
                  )}
                  {(selectedUser.managedCategoryName || selectedUser.managedCategoryId != null) && (
                    <div className="detail-info-line">
                      <span className="detail-info-label">TBS managed category:</span>
                      <span className="detail-info-value">
                        {selectedUser.managedCategoryName ??
                          (selectedUser.managedCategoryId != null
                            ? `Id ${selectedUser.managedCategoryId}`
                            : '—')}
                      </span>
                    </div>
                  )}
                  {resolveTbsRole(selectedUser.role) === 'TBS_SVC_MANAGER' &&
                    selectedUser.tbsServiceType != null &&
                    String(selectedUser.tbsServiceType).trim() !== '' && (
                      <div className="detail-info-line">
                        <span className="detail-info-label">TBS service type:</span>
                        <span className="detail-info-value">{String(selectedUser.tbsServiceType)}</span>
                      </div>
                    )}
                  {resolveTbsRole(selectedUser.role) === 'TBS_PRESALES' &&
                    selectedUser.tbsPresalesDealLane != null &&
                    String(selectedUser.tbsPresalesDealLane).trim() !== '' && (
                      <div className="detail-info-line">
                        <span className="detail-info-label">Pre-sales deal lane:</span>
                        <span className="detail-info-value">
                          {normalizePresalesDealLaneFromApi(String(selectedUser.tbsPresalesDealLane)) === 'DIRECT'
                            ? 'DIRECT (direct / social inbound)'
                            : normalizePresalesDealLaneFromApi(String(selectedUser.tbsPresalesDealLane)) ===
                                'AUTO_DIVERT'
                              ? 'AUTO_DIVERT (auto-divert mirrors)'
                              : String(selectedUser.tbsPresalesDealLane)}
                        </span>
                      </div>
                    )}
                </>
              )}
            </div>

            <div className="detail-card-actions">
              <button className="detail-action-btn" type="button" title="Email user">
                ✉
              </button>
              <button className="detail-action-btn" type="button" title="Call user">
                📞
              </button>
              <button className="detail-action-btn" type="button" title="Message user">
                💬
              </button>
              <button
                className="detail-action-btn"
                type="button"
                title="Clear selection"
                onClick={() => setSelectedUser(null)}
              >
                ✕
              </button>
            </div>
          </div>
        </aside>
      </div>
    );
  };

  const renderTreeView = () => (
    <div className="tree-board">
      <div className="org-grid">
          <div className="org-col admin-col">
          <div className="org-title">
            admin <span className="title-badge">{admins.length}</span>
          </div>
            <div className="avatar-stack">
            {admins.map((admin) => (
              <button
                key={admin.id}
                type="button"
                className={`avatar-small ${selectedUser?.id === admin.id ? 'active' : ''}`}
                onClick={() => {
                  setSelectedUser(admin);
                  setIsDetailVisible(true);
                  setSelectedCategoryId(null);
                  setSelectedSalesId(null);
                }}
              >
                {buildAvatar(admin)}
              </button>
            ))}
            </div>
          </div>

          <div className="org-col cm-col">
          <div className="org-title">
            category manager <span className="title-badge">{categoryManagers.length}</span>
          </div>
            <div className="cm-stack">
            {categoryManagers.map((manager) => {
              const initials = buildAvatar(manager);
              const isActive = selectedCategory?.id === manager.id;
                return (
                <button
                  key={manager.id}
                  type="button"
                    className={`cm-circle ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedCategoryId(manager.id);
                    const firstSales = salesUsers.find((sales) => sales.managerId === manager.id);
                    setSelectedSalesId(firstSales?.id ?? null);
                    setSelectedUser(manager);
                    setIsDetailVisible(true);
                  }}
                  >
                    <div className="cm-circle-inner">
                      <div className="cm-avatar">{initials}</div>
                    <div className="cm-name">
                      {[manager.firstName, manager.lastName].filter(Boolean).join(' ') || manager.email}
                    </div>
                  </div>
                </button>
              );
              })}
            </div>
          </div>

          <div className="org-col sales-col">
          <div className="column-title">
            sales <span className="title-badge">{salesForSelectedCategory.length}</span>
          </div>
          {!selectedCategory ? (
              <div className="placeholder-msg">Select Category Manager</div>
          ) : salesForSelectedCategory.length === 0 ? (
            <div className="placeholder-msg">No sales reps for this manager</div>
          ) : (
            <div className="column-list with-sales-connectors">
              {salesForSelectedCategory.map((sales) => (
                <button
                  key={sales.id}
                  type="button"
                  className={`board-pill sales ${selectedSales?.id === sales.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedSalesId(sales.id);
                    setSelectedUser(sales);
                    setIsDetailVisible(true);
                  }}
                >
                  <div className="board-pill-avatar">{buildAvatar(sales)}</div>
                    <div className="board-pill-info">
                    <div className="board-pill-name">
                      {[sales.firstName, sales.lastName].filter(Boolean).join(' ') || sales.email}
                    </div>
                    <div className="board-pill-role">Sales Rep</div>
                    <div className="board-pill-email">{sales.email}</div>
                  </div>
                  <span className="row-badge">
                    {preSalesUsers.filter((pre) => pre.managerId === sales.id).length}
                  </span>
                </button>
              ))}
            </div>
            )}
          </div>

          <div className="org-col presales-col">
          <div className="column-title">
            pre sales <span className="title-badge">{preSalesForSelectedSales.length}</span>
          </div>
          {!selectedSales ? (
              <div className="placeholder-msg">Select Sales Rep</div>
          ) : preSalesForSelectedSales.length === 0 ? (
            <div className="placeholder-msg">No pre-sales for this rep</div>
          ) : (
            <div className="column-list with-presales-connectors">
              {preSalesForSelectedSales.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  className={`board-pill small presales ${selectedUser?.id === member.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectedUser(member);
                    setIsDetailVisible(true);
                  }}
                >
                  <div className="board-pill-avatar">{buildAvatar(member)}</div>
                    <div className="board-pill-info">
                    <div className="board-pill-name">
                      {[member.firstName, member.lastName].filter(Boolean).join(' ') || member.email}
                    </div>
                    <div className="board-pill-role">Pre Sales</div>
                    <div className="board-pill-email">{member.email}</div>
                  </div>
                </button>
              ))}
            </div>
            )}
          {renderDetailPanel()}
        </div>
      </div>
    </div>
  );

  return (
    <div className="users-page">
      <header className="users-header">
        <div>
          <p>Review account access, roles, and activity across your team.</p>
        </div>
      </header>

      <section className="users-filters">
        <input
          type="search"
          placeholder="Search name, email, role, manager…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="users-search"
        />
        <div className="users-filter-group">
          <label htmlFor="users-role-filter">Role</label>
          <select
            id="users-role-filter"
            value={roleFilter}
            onChange={(event) =>
              setRoleFilter(
                event.target.value === 'ALL' ? 'ALL' : (event.target.value as AllowedRole | TbsUserRole),
              )
            }
          >
            <option value="ALL">All roles</option>
            {uniqueRoles.map((role) => (
              <option key={role} value={role}>
                {getUserRoleLabel(role)}
              </option>
            ))}
          </select>
              </div>
        <div className="users-filter-group">
          <label htmlFor="users-status-filter">Status</label>
          <select
            id="users-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
          >
            <option value="ALL">All users</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
                    </div>
        <div className="users-filter-group">
          <label htmlFor="users-layout-filter">Layout</label>
          <select
            id="users-layout-filter"
            value={viewMode}
            onChange={(event) => setViewMode(event.target.value as typeof viewMode)}
          >
            <option value="table">Table view</option>
            <option value="tree">Tree view</option>
          </select>
        </div>
      </section>

      {error && (
        <div className="users-error">
          <span>{error}</span>
          <button onClick={() => void loadUsers()}>Try again</button>
            </div>
            )}

      {inviteSuccess && (
        <div className="users-success">
          <span>{inviteSuccess}</span>
          <button type="button" onClick={() => setInviteSuccess(null)}>
            Dismiss
          </button>
            </div>
            )}
      
      {editSuccess && (
        <div className="users-success">
          <span>{editSuccess}</span>
          <button type="button" onClick={() => setEditSuccess(null)}>
            Dismiss
          </button>
        </div>
      )}

      {loading && !refreshing ? (
        <Loader message="Loading users..." size="large" />
      ) : filteredUsers.length === 0 ? (
        <div className="users-empty">
          <h2>No users found</h2>
          <p>Adjust your filters or invite new team members.</p>
        </div>
        ) : viewMode === 'table' ? (
        <div className="users-content">
          <div className="users-table-wrapper">
          <table className="users-table">
              <thead>
                <tr>
                <th data-sortable onClick={() => handleSort('name')}>
                  User {sortIndicator('name')}
                </th>
                <th data-sortable onClick={() => handleSort('role')}>
                  Role {sortIndicator('role')}
                </th>
                <th>
                  Manager
                </th>
                <th data-sortable onClick={() => handleSort('status')}>
                  Status {sortIndicator('status')}
                </th>
                <th data-sortable onClick={() => handleSort('createdAt')}>
                  Created {sortIndicator('createdAt')}
                </th>
                <th data-sortable onClick={() => handleSort('lastLoginAt')}>
                  Last login {sortIndicator('lastLoginAt')}
                </th>
                {showActionsColumn && <th className="users-actions-heading">Actions</th>}
                </tr>
              </thead>
              <tbody>
              {filteredUsers.map((user) => {
                const isSelected = selectedUser?.id === user.id;
                    return (
        <tr
                  key={user.id}
                  className={isSelected ? 'selected' : undefined}
                  onClick={() => {
                    setSelectedUser(user);
                    setIsDetailVisible(true);
                  }}
                >
                  <td data-label="User">
                    <div className="users-user-cell">
                      <div className="users-avatar">{buildAvatar(user)}</div>
                      <div>
                        <div className="users-name">
                          {[user.firstName, user.lastName].filter(Boolean).join(' ') || user.email}
                        </div>
                        <div className="users-email">{user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td data-label="Role">
                    <span className="users-role-pill">{getUserRoleLabel(user.role)}</span>
                  </td>
                  <td data-label="Manager">
                    {user.managerName ? (
                      <span className="users-manager">{user.managerName}</span>
                    ) : (
                      <span className="users-manager muted">—</span>
                    )}
                  </td>
                  <td data-label="Status">
                    <span className={`users-status ${user.active ? 'active' : 'inactive'}`}>
                      {user.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td data-label="Created">{formatDate(user.createdAt)}</td>
                  <td data-label="Last login">{formatDate(user.lastLoginAt)}</td>
                  {showActionsColumn && (
                    <td data-label="Actions" className="users-actions-cell">
                      <div className="users-actions-buttons">
                        <button
                          type="button"
                          className="users-edit"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleEditUser(user);
                          }}
                          disabled={editLoading}
                        >
                          Edit
                        </button>
                        {currentUser?.userId === user.id ? (
                          <span className="users-action-placeholder">—</span>
                        ) : (
                          <button
                            type="button"
                            className="users-delete"
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleDeleteUser(user);
                            }}
                            disabled={deleteLoadingId === user.id}
                          >
                            {deleteLoadingId === user.id ? 'Deleting…' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                      </tr>
              )})}
              </tbody>
            </table>
          {showActionsColumn && deleteError && (
            <div className="users-inline-error">
              <span>{deleteError}</span>
              <button type="button" onClick={() => setDeleteError(null)}>
                Dismiss
              </button>
          </div>
        )}
              </div>
            </div>
        ) : (
          renderTreeView()
        )}

      {inviteOpen &&
        createPortal(
          <div className="users-modal-overlay" onClick={() => closeInviteModal(false)}>
            <div className="users-modal" onClick={(event) => event.stopPropagation()}>
            <header className="users-modal-header">
              <h2>Invite user</h2>
              <button
                type="button"
                className="users-modal-close"
                onClick={() => closeInviteModal(false)}
                disabled={inviteLoading}
              >
                ×
              </button>
            </header>
            <p className="users-modal-subtitle">
              Send an invitation so the user can set their password and join your team.
            </p>
            <form className="users-modal-form" onSubmit={handleInviteSubmit}>
              <label className="users-modal-label">
                User type
                <select
                  value={inviteForm.userKind}
                  onChange={(event) => handleInviteFieldChange('userKind', event.target.value)}
                  disabled={inviteLoading}
                >
                  <option value="acceltancy">Acceltancy</option>
                  <option value="tbs">TBS</option>
                </select>
              </label>
              <label className="users-modal-label">
                First name
                <input
                  type="text"
                  value={inviteForm.firstName}
                  onChange={(event) => handleInviteFieldChange('firstName', event.target.value)}
                  placeholder="Taylor"
                  disabled={inviteLoading}
                  required
                />
              </label>
              <label className="users-modal-label">
                Last name
                <input
                  type="text"
                  value={inviteForm.lastName}
                  onChange={(event) => handleInviteFieldChange('lastName', event.target.value)}
                  placeholder="Jordan"
                  disabled={inviteLoading}
                  required
                />
              </label>
              <label className="users-modal-label">
                Email
                <input
                  type="email"
                  value={inviteForm.email}
                  onChange={(event) => handleInviteFieldChange('email', event.target.value)}
                  placeholder="taylor.jordan@example.com"
                  disabled={inviteLoading}
                  required
                />
              </label>
              {inviteIsTbs ? (
                <>
                  <label className="users-modal-label">
                    TBS role
                    <select
                      value={inviteForm.tbsRole}
                      onChange={(event) => handleInviteFieldChange('tbsRole', event.target.value)}
                      disabled={inviteLoading}
                    >
                      {TBS_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {TBS_ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {inviteForm.tbsRole === 'TBS_SVC_MANAGER' ? (
                    <>
                    <label className="users-modal-label">
                      Organization
                      <select
                        value={inviteForm.tbsOrganizationId}
                        onChange={(event) =>
                          handleInviteFieldChange('tbsOrganizationId', event.target.value)
                        }
                        disabled={inviteLoading}
                        required
                      >
                        <option value="">Select organization</option>
                        {TBS_SVC_MANAGER_ORG_OPTIONS.map((opt) => (
                          <option key={opt.id} value={String(opt.id)}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="users-modal-label">
                      Service type
                      {inviteForm.tbsOrganizationId.trim() ? (
                        <input
                          type="text"
                          readOnly
                          value={
                            TBS_SERVICE_TYPE_OPTIONS.find((o) => o.value === inviteForm.tbsServiceType)
                              ?.label ?? inviteForm.tbsServiceType
                          }
                          disabled
                        />
                      ) : (
                        <select
                          value={inviteForm.tbsServiceType}
                          onChange={(event) =>
                            handleInviteFieldChange('tbsServiceType', event.target.value)
                          }
                          disabled={inviteLoading}
                          required
                        >
                          <option value=""></option>
                          {TBS_SERVICE_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                    </>
                  ) : (
                    <label className="users-modal-label">
                      Organization
                      <input
                        type="text"
                        readOnly
                        value="Organization: TBS Test (auto-assigned)"
                        disabled
                      />
                      <span className="users-modal-hint">
                        Pre-Sales and Relationship Manager users are assigned to TBS Test by the system.
                      </span>
                    </label>
                  )}
                  <label className="users-modal-label">
                    Default pipeline name (optional)
                    <input
                      type="text"
                      value={inviteForm.tbsDefaultPipelineName}
                      onChange={(event) => handleInviteFieldChange('tbsDefaultPipelineName', event.target.value)}
                      placeholder={`e.g. ${[inviteForm.firstName, inviteForm.lastName].filter(Boolean).join(' ').trim() || inviteForm.email || 'First Last'}`}
                      maxLength={TBS_DEFAULT_PIPELINE_NAME_MAX}
                      disabled={inviteLoading}
                    />
                    <span className="users-modal-hint">
                      Leave blank to use first and last name, or email if needed. Names are globally unique among
                      non-deleted pipelines (case-insensitive).
                    </span>
                  </label>
                  {isAdmin && inviteIsTbs && (
                    <div className="users-pipeline-check-row">
                      {pipelineAvailabilityLoading ? (
                        <span className="users-modal-hint">Checking pipeline name…</span>
                      ) : pipelineAvailabilityHint ? (
                        <span className="users-modal-hint users-pipeline-check-hint">{pipelineAvailabilityHint}</span>
                      ) : null}
                    </div>
                  )}
                  {inviteForm.tbsRole === 'TBS_PRESALES' && (
                    <div className="users-tbs-presales-extras">
                      <fieldset className="users-presales-setup-fieldset">
                        <legend className="users-presales-setup-legend">Pre-sales deal lane (required)</legend>
                        <p className="users-presales-setup-lead">
                          Required on create. This user is assigned to one lane only: auto-divert mirrors or direct
                          inbound social.
                        </p>
                        <label className="users-presales-setup-option">
                          <input
                            type="radio"
                            name="tbsPresalesDealLane"
                            value="AUTO_DIVERT"
                            checked={inviteForm.tbsPresalesDealLane === 'AUTO_DIVERT'}
                            onChange={() => handleInviteFieldChange('tbsPresalesDealLane', 'AUTO_DIVERT')}
                            disabled={inviteLoading}
                          />
                          <span>
                            <strong>Auto-divert mirrors</strong>
                            <span className="users-presales-setup-sub">
                              Auto-diverted mirror deals on the TBS home org.
                            </span>
                          </span>
                        </label>
                        <label className="users-presales-setup-option">
                          <input
                            type="radio"
                            name="tbsPresalesDealLane"
                            value="DIRECT"
                            checked={inviteForm.tbsPresalesDealLane === 'DIRECT'}
                            onChange={() => handleInviteFieldChange('tbsPresalesDealLane', 'DIRECT')}
                            disabled={inviteLoading}
                          />
                          <span>
                            <strong>Direct Instagram / Whatsapp</strong>
                            <span className="users-presales-setup-sub">
                              Inbound social deals (Direct + Instagram or Whatsapp)
                            </span>
                          </span>
                        </label>
                      </fieldset>
                      {categoriesWithNumericId.length > 0 && (
                        <label className="users-modal-label">
                          Vertical / managed category (optional)
                          <select
                            value={inviteForm.managedCategoryId}
                            onChange={(event) => handleInviteFieldChange('managedCategoryId', event.target.value)}
                            disabled={inviteLoading}
                          >
                            <option value="">None</option>
                            {categoriesWithNumericId.map((c) => (
                              <option key={c.id} value={String(c.id)}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <span className="users-modal-hint">
                            Buckets this pre-sales user for category-scoped mirror and social routing with others on
                            the same home org.
                          </span>
                        </label>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <label className="users-modal-label">
                    Role
                    <select
                      value={inviteForm.role}
                      onChange={(event) => handleInviteFieldChange('role', event.target.value)}
                      disabled={inviteLoading}
                    >
                      {ROLE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="users-modal-label">
                    Manager
                    {requiresManager ? (
                      <>
                        <select
                          value={inviteForm.managerId}
                          onChange={(event) => handleInviteFieldChange('managerId', event.target.value)}
                          disabled={inviteLoading || managerOptions.length === 0}
                          required
                        >
                          <option value="">
                            {managerOptions.length === 0
                              ? 'No eligible managers available'
                              : 'Select manager'}
                          </option>
                          {managerOptions.map((manager) => (
                            <option key={manager.id} value={manager.id}>
                              {[manager.firstName, manager.lastName].filter(Boolean).join(' ') || manager.email} ·{' '}
                              {getUserRoleLabel(manager.role)}
                            </option>
                          ))}
                        </select>
                        <span className="users-modal-hint">
                          {managerOptions.length > 0
                            ? inviteForm.role === 'SALES'
                              ? 'Assign a Category Manager who oversees this sales rep.'
                              : 'Assign a Sales user who this pre-sales member supports.'
                            : 'No eligible managers found. Add one first.'}
                        </span>
                      </>
                    ) : (
                      <input type="text" value="Not required" disabled />
                    )}
                  </label>
                </>
              )}
              {inviteError && (
                <div
                  className={
                    invitePipelineDuplicate
                      ? 'users-modal-warn users-modal-warn-preline'
                      : 'users-modal-error'
                  }
                  role="alert"
                >
                  {inviteError}
                </div>
              )}
              <div className="users-modal-actions">
                <button
                  type="button"
                  className="users-modal-cancel"
                  onClick={() => closeInviteModal(false)}
                  disabled={inviteLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="users-modal-submit" disabled={inviteLoading}>
                  {inviteLoading ? (
                    <span className="users-modal-submit-content">
                      <span className="users-button-spinner" />
                      Sending…
                    </span>
                  ) : (
                    'Send invite'
                  )}
                </button>
                    </div>
            </form>
            </div>
          </div>,
          document.body,
        )}

      {editOpen &&
        editingUser &&
        createPortal(
          <div className="users-modal-overlay" onClick={() => closeEditModal(false)}>
            <div className="users-modal" onClick={(event) => event.stopPropagation()}>
            <header className="users-modal-header">
              <h2>Edit user</h2>
              <button
                type="button"
                className="users-modal-close"
                onClick={() => closeEditModal(false)}
                disabled={editLoading}
              >
                ×
              </button>
            </header>
            <p className="users-modal-subtitle">
              Update user information, role, and manager assignment.
            </p>
            <form className="users-modal-form" onSubmit={handleEditSubmit}>
              <label className="users-modal-label">
                First name
                <input
                  type="text"
                  value={editForm.firstName}
                  onChange={(event) => handleEditFieldChange('firstName', event.target.value)}
                  placeholder="Taylor"
                  disabled={editLoading}
                  required
                />
              </label>
              <label className="users-modal-label">
                Last name
                <input
                  type="text"
                  value={editForm.lastName}
                  onChange={(event) => handleEditFieldChange('lastName', event.target.value)}
                  placeholder="Jordan"
                  disabled={editLoading}
                  required
                />
              </label>
              <label className="users-modal-label">
                Email
                <input
                  type="email"
                  value={editForm.email}
                  onChange={(event) => handleEditFieldChange('email', event.target.value)}
                  placeholder="taylor.jordan@example.com"
                  disabled={editLoading}
                  required
                />
              </label>
              <label className="users-modal-label">
                Role
                <select
                  value={editForm.role}
                  onChange={(event) => handleEditFieldChange('role', event.target.value)}
                  disabled={editLoading}
                >
                  {editingUserIsTbs
                    ? TBS_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {TBS_ROLE_LABELS[r]}
                        </option>
                      ))
                    : ROLE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                </select>
              </label>
              {editingUserIsTbs ? (
                <>
                  {editForm.role === 'TBS_SVC_MANAGER' ? (
                    <>
                    <label className="users-modal-label">
                      Organization
                      <select
                        value={editForm.tbsOrganizationId}
                        onChange={(event) => handleEditFieldChange('tbsOrganizationId', event.target.value)}
                        disabled={editLoading}
                        required
                      >
                        <option value="">Select organization</option>
                        {TBS_SVC_MANAGER_ORG_OPTIONS.map((opt) => (
                          <option key={opt.id} value={String(opt.id)}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="users-modal-label">
                      Service type
                      {editForm.tbsOrganizationId.trim() ? (
                        <input
                          type="text"
                          readOnly
                          value={
                            TBS_SERVICE_TYPE_OPTIONS.find((o) => o.value === editForm.tbsServiceType)?.label ??
                            editForm.tbsServiceType
                          }
                          disabled
                        />
                      ) : (
                        <select
                          value={editForm.tbsServiceType}
                          onChange={(event) => handleEditFieldChange('tbsServiceType', event.target.value)}
                          disabled={editLoading}
                          required
                        >
                          <option value=""></option>
                          {TBS_SERVICE_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                    </>
                  ) : (
                    <label className="users-modal-label">
                      Organization
                      <input
                        type="text"
                        readOnly
                        value="Organization: TBS Test (auto-assigned)"
                        disabled
                      />
                    </label>
                  )}
                  {editForm.role === 'TBS_PRESALES' && (
                    <div className="users-tbs-presales-extras">
                      <p className="users-modal-hint">
                        Default pipeline name is set at invite time. On save, only fields you change (for example
                        category or deal lane) are sent.
                      </p>
                      <fieldset className="users-presales-setup-fieldset">
                        <legend className="users-presales-setup-legend">Pre-sales deal lane</legend>
                        <p className="users-presales-setup-lead">
                          Changing lane and saving updates the user. If you do not change it, the previous value is kept.
                        </p>
                        <label className="users-presales-setup-option">
                          <input
                            type="radio"
                            name="editTbsPresalesDealLane"
                            value="AUTO_DIVERT"
                            checked={editForm.tbsPresalesDealLane === 'AUTO_DIVERT'}
                            onChange={() => handleEditFieldChange('tbsPresalesDealLane', 'AUTO_DIVERT')}
                            disabled={editLoading}
                          />
                          <span>
                            <strong>Auto-divert mirrors</strong>
                            <span className="users-presales-setup-sub">
                              Auto-diverted mirror deals on the TBS home org.
                            </span>
                          </span>
                        </label>
                        <label className="users-presales-setup-option">
                          <input
                            type="radio"
                            name="editTbsPresalesDealLane"
                            value="DIRECT"
                            checked={editForm.tbsPresalesDealLane === 'DIRECT'}
                            onChange={() => handleEditFieldChange('tbsPresalesDealLane', 'DIRECT')}
                            disabled={editLoading}
                          />
                          <span>
                            <strong>Direct Instagram / Whatsapp</strong>
                            <span className="users-presales-setup-sub">
                              Inbound social deals (Direct + Instagram or Whatsapp)
                            </span>
                          </span>
                        </label>
                      </fieldset>
                      {categoriesWithNumericId.length > 0 && (
                        <label className="users-modal-label">
                          Vertical / managed category
                          <select
                            value={editForm.managedCategoryId}
                            onChange={(event) => handleEditFieldChange('managedCategoryId', event.target.value)}
                            disabled={editLoading}
                          >
                            <option value="">Unchanged / none selected</option>
                            {categoriesWithNumericId.map((c) => (
                              <option key={c.id} value={String(c.id)}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <label className="users-modal-label">
                  Manager
                  {requiresManager ? (
                    <>
                      <select
                        value={editForm.managerId}
                        onChange={(event) => handleEditFieldChange('managerId', event.target.value)}
                        disabled={editLoading || managerOptions.length === 0}
                        required
                      >
                        <option value="">
                          {managerOptions.length === 0
                            ? 'No eligible managers available'
                            : 'Select manager'}
                        </option>
                        {managerOptions.map((manager) => (
                          <option key={manager.id} value={manager.id}>
                            {[manager.firstName, manager.lastName].filter(Boolean).join(' ') || manager.email} ·{' '}
                            {getUserRoleLabel(manager.role)}
                          </option>
                        ))}
                      </select>
                      <span className="users-modal-hint">
                        {managerOptions.length > 0
                          ? editForm.role === 'SALES'
                            ? 'Assign a Category Manager who oversees this sales rep.'
                            : 'Assign a Sales user who this pre-sales member supports.'
                          : 'No eligible managers found. Add one first.'}
                      </span>
                    </>
                  ) : (
                    <input type="text" value="Not required" disabled />
                  )}
                </label>
              )}
              {editError && <div className="users-modal-error">{editError}</div>}
              {editSuccess && <div className="users-modal-success">{editSuccess}</div>}
              <div className="users-modal-actions">
                <button
                  type="button"
                  className="users-modal-cancel"
                  onClick={() => closeEditModal(false)}
                  disabled={editLoading}
                >
                  Cancel
                </button>
                <button type="submit" className="users-modal-submit" disabled={editLoading}>
                  {editLoading ? (
                    <span className="users-modal-submit-content">
                      <span className="users-button-spinner" />
                      Updating…
                    </span>
                  ) : (
                    'Update user'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body,
        )}

      {/* Duplicate Email Toast Notification */}
      {showDuplicateEmailToast && createPortal(
        <div className="users-toast-overlay" onClick={() => setShowDuplicateEmailToast(false)}>
          <div className="users-toast users-toast-error" onClick={(e) => e.stopPropagation()}>
            <div className="users-toast-icon-wrapper">
              <svg className="users-toast-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" stroke="#DC2626" strokeWidth="2" fill="none"/>
                <path d="M12 8V12M12 16H12.01" stroke="#DC2626" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </div>
            <div className="users-toast-content">
              <div className="users-toast-message">The user is already exist with the provided email Address</div>
            </div>
            <div className="users-toast-actions">
              <button 
                className="users-toast-ok-btn" 
                onClick={() => setShowDuplicateEmailToast(false)}
              >
                OK
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
        </div>
  );
}

