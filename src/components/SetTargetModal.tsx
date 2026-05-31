import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './SetTargetModal.css';
import type { CategoryOption, PeriodType, TargetCategory, TargetUpsertRequest } from '../types/target';
import type { User } from '../types/user';
import type { Organization } from '../types/organization';
import { usersApi } from '../services/users';
import { organizationsApi } from '../services/organizations';
import { targetsApi } from '../services/targets';
import { pipelinesApi } from '../services/pipelines';
import { teamsApi } from '../services/teams';
import type { Pipeline } from '../types/pipeline';
import type { Team } from '../types/team';

type AssigneeType = 'SALES' | 'PRE_SALES';
type AmountUnit = 'INR' | 'USD';

interface SetTargetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: () => Promise<void> | void;
  categories: CategoryOption[];
  defaultCategory?: TargetCategory;
  defaultUserId?: number;
  /**
   * Optional default assignee type. When opening the modal from the
   * Pre-Sales tab we pass PRE_SALES so the form is tailored to pre-sales.
   */
  defaultAssigneeType?: AssigneeType;
}

const DEFAULT_PERIOD: PeriodType = 'MONTHLY';

const PERIOD_OPTIONS: { label: string; value: PeriodType }[] = [
  { label: 'Monthly', value: 'MONTHLY' },
  { label: 'Quarterly', value: 'QUARTERLY' },
  { label: 'Half-yearly', value: 'HALF_YEARLY' },
  { label: 'Yearly', value: 'YEARLY' },
];

const ASSIGNEE_OPTIONS: { label: string; value: AssigneeType }[] = [
  { label: 'Sales', value: 'SALES' },
  { label: 'Pre Sales', value: 'PRE_SALES' },
];

const AMOUNT_UNITS: { label: string; value: AmountUnit }[] = [
  { label: 'INR', value: 'INR' },
  { label: 'USD', value: 'USD' },
];

const normalizeRole = (role?: string | null): string => (role || '').replace(/-/g, '_').toUpperCase();

/** First calendar month of the target period is April 2026 or later (deal-count target allowed) */
const isDealCountPeriodAllowed = (firstMonth: number, year: number): boolean =>
  year > 2026 || (year === 2026 && firstMonth >= 4);

export default function SetTargetModal({
  isOpen,
  onClose,
  onCreated,
  categories,
  defaultCategory,
  defaultUserId,
  defaultAssigneeType,
}: SetTargetModalProps) {
  const [selectedCategory, setSelectedCategory] = useState<TargetCategory | ''>('');
  const [assigneeType, setAssigneeType] = useState<AssigneeType>('SALES');
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [periodType, setPeriodType] = useState<PeriodType>(DEFAULT_PERIOD);
  const [periodYear, setPeriodYear] = useState<number>(new Date().getFullYear());
  const [periodMonth, setPeriodMonth] = useState<number | ''>(new Date().getMonth() + 1);
  const [periodQuarter, setPeriodQuarter] = useState<number | ''>('');
  const [periodHalf, setPeriodHalf] = useState<number | ''>('');
  const [amountUnit, setAmountUnit] = useState<AmountUnit>('INR');
  const [amountInput, setAmountInput] = useState<string>('');
  const [targetDealCountInput, setTargetDealCountInput] = useState<string>('');
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [allOrganizations, setAllOrganizations] = useState<Organization[]>([]); // Store all orgs
  const [selectedOrganizationIds, setSelectedOrganizationIds] = useState<number[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showOrgDropdown, setShowOrgDropdown] = useState<boolean>(false);
  const [orgSearch, setOrgSearch] = useState<string>('');
  const orgDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    Promise.all([
      usersApi.list().catch(() => []),
      organizationsApi.list().catch(() => []),
      pipelinesApi.list().catch(() => []),
      teamsApi.list().catch(() => []),
    ])
      .then(([usersResponse, orgs, pipelinesResponse, teamsResponse]) => {
        setUsers(usersResponse ?? []);
        setAllOrganizations(orgs ?? []);
        // Don't set organizations here - let the filtering effect handle it
        // This ensures only valid organizations are shown
        setPipelines(pipelinesResponse ?? []);
        setTeams(teamsResponse ?? []);
        if (defaultCategory && categories.some((cat) => cat.code === defaultCategory)) {
          setSelectedCategory(defaultCategory);
        } else if (categories.length > 0) {
          setSelectedCategory((prev) => prev || categories[0].code);
        }
      })
      .catch(() => {
        setError('Failed to load dropdown data. Please try again.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [isOpen, categories, defaultCategory]);

  // When the modal opens, align the assignee type with the context (Sales / Pre-Sales tab)
  useEffect(() => {
    if (!isOpen) return;
    setAssigneeType(defaultAssigneeType ?? 'SALES');
  }, [isOpen, defaultAssigneeType]);

  useEffect(() => {
    if (!isOpen) return;
    setAmountInput('');
    setTargetDealCountInput('');
    setSelectedOrganizationIds([]);
    setOrgSearch('');
    setShowOrgDropdown(false);
    const now = new Date();
    setPeriodType(DEFAULT_PERIOD);
    setPeriodYear(now.getFullYear());
    setPeriodMonth(now.getMonth() + 1);
    setPeriodQuarter('');
    setPeriodHalf('');
    if (defaultUserId) {
      setSelectedUserId(defaultUserId.toString());
    } else {
      setSelectedUserId('');
    }
  }, [isOpen, defaultUserId]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedOrganizationIds([]);
  }, [isOpen, selectedCategory, assigneeType]);

  // Clear selected organizations when user changes
  useEffect(() => {
    setSelectedOrganizationIds([]);
  }, [selectedUserId]);

  useEffect(() => {
    if (!showOrgDropdown) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (orgDropdownRef.current && !orgDropdownRef.current.contains(event.target as Node)) {
        setShowOrgDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showOrgDropdown]);

  // Filter users based on assign type, team membership, and (when possible) pipelines for the selected category
  const filteredUsers = useMemo(() => {
    let userList: User[] = [];

    if (assigneeType === 'PRE_SALES') {
      // Support both "PRE_SALES" and "PRESALES" style role values from backend
      userList = users.filter((user) => {
        const role = normalizeRole(user.role);
        return role === 'PRE_SALES' || role === 'PRESALES';
      });
    } else {
      userList = users.filter((user) => normalizeRole(user.role) === 'SALES');
    }

    // If we have team information, further refine the list; otherwise fall back to role only.
    if (teams.length > 0) {
      if (assigneeType === 'SALES') {
        const managerIds = new Set(
          teams.map((team) => team.manager?.id).filter((id): id is number => id !== undefined && id !== null)
        );
        userList = userList.filter((user) => managerIds.has(user.id));
      } else {
        // Pre Sales: show users who are team members
        const memberIds = new Set(
          teams.flatMap((team) => team.members.map((member) => member.id))
        );
        // If there are no members defined, keep all pre-sales users; otherwise restrict.
        if (memberIds.size > 0) {
          userList = userList.filter((user) => memberIds.has(user.id));
        }
      }
    }

    // Keep a copy of the base list (role + team) so we can fall back if category filter removes everyone
    const baseUserList = [...userList];

    // Further narrow users to only those whose teams have pipelines in the selected category
    if (selectedCategory && pipelines.length && teams.length) {
      const normalizeCategoryForComparison = (cat: string): string =>
        cat
          .toUpperCase()
          .replace(/_/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

      const selectedCategoryNormalized = normalizeCategoryForComparison(selectedCategory);

      const teamIdsForCategory = new Set(
        pipelines
          .filter((pipeline) => {
            if (!pipeline.category || !pipeline.teamId) return false;
            const pipelineCategoryNormalized = normalizeCategoryForComparison(pipeline.category);
            return pipelineCategoryNormalized === selectedCategoryNormalized;
          })
          .map((pipeline) => pipeline.teamId!) // non-null after filter
      );

      if (teamIdsForCategory.size > 0) {
        let narrowed: User[] = [...userList];

        if (assigneeType === 'SALES') {
          // Keep sales users who manage teams that have pipelines in this category
          narrowed = userList.filter((user) =>
            teams.some(
              (team) =>
                team.manager?.id === user.id &&
                team.id !== undefined &&
                teamIdsForCategory.has(team.id)
            )
          );
        } else {
          // Keep pre-sales users who are members of teams that have pipelines in this category
          narrowed = userList.filter((user) =>
            teams.some(
              (team) =>
                team.id !== undefined &&
                teamIdsForCategory.has(team.id) &&
                team.members.some((member) => member.id === user.id)
            )
          );
        }

        // If category-based narrowing removed all users (due to incomplete team/pipeline wiring),
        // fall back to the base list so admins can still select pre-sales users.
        if (narrowed.length > 0) {
          userList = narrowed;
        } else {
          userList = baseUserList;
        }
      }
    }

    return userList.sort((a, b) => (a.firstName || '').localeCompare(b.firstName || ''));
  }, [users, assigneeType, teams, pipelines, selectedCategory]);

  // Filter organizations based on user and their pipeline associations
  // Only show organizations that are connected to the selected team manager through pipelines
  useEffect(() => {
    // If no user or category is selected, show no organizations (both are required)
    if (!selectedUserId || !selectedCategory || !allOrganizations.length) {
      setOrganizations([]);
      setSelectedOrganizationIds([]);
      return;
    }

    const userId = Number(selectedUserId);
    if (Number.isNaN(userId)) {
      setOrganizations([]);
      setSelectedOrganizationIds([]);
      return;
    }

    // Find teams where the user is manager (for Sales) or member (for Pre Sales)
    const relevantTeams = teams.filter((team) => {
      if (assigneeType === 'SALES') {
        return team.manager?.id === userId;
      } else {
        // Pre Sales
        return team.members.some((member) => member.id === userId);
      }
    });

    const relevantTeamIds = new Set(relevantTeams.map((team) => team.id));

    // If no relevant teams found, show no organizations
    if (relevantTeamIds.size === 0) {
      setOrganizations([]);
      setSelectedOrganizationIds([]);
      return;
    }

    // Normalize category for comparison
    const normalizeCategoryForComparison = (cat: string): string => {
      return cat
        .toUpperCase()
        .replace(/_/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const selectedCategoryNormalized = normalizeCategoryForComparison(selectedCategory);

    // Filter pipelines by:
    // 1. Team is in relevant teams (teams where user is manager/member)
    // 2. Organization exists
    // 3. Category matches selected category
    const relevantPipelines = pipelines.filter((pipeline) => {
      if (!pipeline.category) return false;
      const pipelineCategoryNormalized = normalizeCategoryForComparison(pipeline.category);
      const categoryMatch = pipelineCategoryNormalized === selectedCategoryNormalized;
      const teamMatch = pipeline.teamId && relevantTeamIds.has(pipeline.teamId);
      const hasOrganization = pipeline.organization?.id !== undefined && pipeline.organization?.id !== null;
      return categoryMatch && teamMatch && hasOrganization;
    });

    // Get unique organization IDs from relevant pipelines
    const relevantOrgIds = new Set(
      relevantPipelines
        .map((p) => p.organization?.id)
        .filter((id): id is number => id !== undefined && id !== null)
    );

    // Filter organizations to only those connected through pipelines
    const filtered = allOrganizations.filter((org) => relevantOrgIds.has(org.id));

    setOrganizations(filtered);

    // Clear selected organizations that are no longer in the filtered list
    setSelectedOrganizationIds((prev) => prev.filter((id) => relevantOrgIds.has(id)));
  }, [selectedCategory, selectedUserId, assigneeType, pipelines, teams, allOrganizations]);

  const filteredOrganizations = useMemo(() => {
    if (!orgSearch.trim()) return organizations;
    const term = orgSearch.trim().toLowerCase();
    return organizations.filter((org) => org.name?.toLowerCase().includes(term));
  }, [organizations, orgSearch]);

  const selectedOrganizations = useMemo(
    () => organizations.filter((org) => selectedOrganizationIds.includes(org.id)),
    [organizations, selectedOrganizationIds],
  );

  const toggleOrganization = (orgId: number) => {
    setSelectedOrganizationIds((prev) => {
      if (prev.includes(orgId)) {
        return prev.filter((id) => id !== orgId);
      }
      return [...prev, orgId];
    });
  };

  const clearOrganizations = () => {
    setSelectedOrganizationIds([]);
    setShowOrgDropdown(false);
  };

  const convertAmount = (): number => {
    const numeric = Number(amountInput);
    if (!Number.isFinite(numeric)) return 0;
    return numeric;
  };

  const getPeriodFirstMonth = (): number => {
    switch (periodType) {
      case 'MONTHLY':
        return typeof periodMonth === 'number' ? periodMonth : 1;
      case 'QUARTERLY':
        return typeof periodQuarter === 'number' ? (periodQuarter - 1) * 3 + 1 : 1;
      case 'HALF_YEARLY':
        return typeof periodHalf === 'number' ? (periodHalf === 1 ? 1 : 7) : 1;
      case 'YEARLY':
      default:
        return 1;
    }
  };

  const periodAllowsDealCount =
    assigneeType === 'SALES' && isDealCountPeriodAllowed(getPeriodFirstMonth(), periodYear);

  if (!isOpen) {
    return null;
  }

  const buildPeriodPayload = () => {
    const payload: {
      year: number;
      month?: number;
      monthStart?: number;
      quarter?: number;
      halfYear?: number;
    } = {
      year: periodYear,
    };

    switch (periodType) {
      case 'MONTHLY':
        if (typeof periodMonth !== 'number') {
          throw new Error('Select a valid month for the target period.');
        }
        payload.month = periodMonth;
        payload.monthStart = periodMonth;
        break;
      case 'QUARTERLY':
        if (typeof periodQuarter !== 'number') {
          throw new Error('Select a quarter for the target period.');
        }
        payload.quarter = periodQuarter;
        payload.month = (periodQuarter - 1) * 3 + 1;
        payload.monthStart = payload.month;
        break;
      case 'HALF_YEARLY':
        if (typeof periodHalf !== 'number') {
          throw new Error('Select a half-year for the target period.');
        }
        payload.halfYear = periodHalf;
        payload.month = periodHalf === 1 ? 1 : 7;
        payload.monthStart = payload.month;
        break;
      case 'YEARLY':
      default:
        payload.monthStart = 1;
        break;
    }

    return payload;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (!selectedCategory) {
      setError('Please select a category.');
      return;
    }
    if (!selectedUserId) {
      setError('Please select a user.');
      return;
    }
    if (!amountInput || Number(amountInput) <= 0) {
      setError('Enter a positive target value.');
      return;
    }

    let periodFields;
    try {
      periodFields = buildPeriodPayload();
    } catch (err: any) {
      setError(err?.message || 'Select a valid time period.');
      return;
    }

    // Validate that all selected organizations are valid for the selected user
    const validOrgIds = new Set(organizations.map((org) => org.id));
    const invalidOrgIds = selectedOrganizationIds.filter((id) => !validOrgIds.has(id));
    if (invalidOrgIds.length > 0) {
      const invalidOrgs = allOrganizations.filter((org) => invalidOrgIds.includes(org.id));
      const invalidNames = invalidOrgs.map((org) => org.name).join(', ');
      setError(
        `The following organizations are not connected to the selected user through pipelines: ${invalidNames}. Please remove them and try again.`
      );
      return;
    }

    const targetAmount = convertAmount();
    const createPayload: TargetUpsertRequest = {
      userId: Number(selectedUserId),
      category: selectedCategory,
      periodType,
      ...periodFields,
      organizationIds: selectedOrganizationIds,
      targetAmount,
    };

    if (periodAllowsDealCount) {
      const raw = targetDealCountInput.trim();
      if (raw === '') {
        createPayload.targetDealCount = null;
      } else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
          setError('Deal count must be a whole number ≥ 0.');
          return;
        }
        createPayload.targetDealCount = n;
      }
    }

    setSubmitting(true);
    try {
      await targetsApi.create(createPayload);
      await onCreated();
      onClose();
    } catch (err: any) {
      let message = 'Failed to create target. Please try again.';
      
      if (err?.response?.data) {
        // Try different possible error message formats
        message = 
          err.response.data.message ||
          err.response.data.error ||
          (typeof err.response.data === 'string' ? err.response.data : message);
      } else if (err?.message) {
        message = err.message;
      }
      
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div className="set-target-modal-overlay">
      <div className="set-target-modal">
        <div className="set-target-modal-header">
          <h2>Set Target</h2>
          <button type="button" className="set-target-close" onClick={onClose} aria-label="Close modal">
            ×
          </button>
        </div>
        <form className="set-target-form" onSubmit={handleSubmit}>
          {error && <div className="set-target-error">{error}</div>}
          <div className="set-target-grid">
            <label className="set-target-field">
              <span>Category</span>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value as TargetCategory)}
                disabled={loading}
              >
                <option value="">Select category</option>
                {categories.map((cat) => (
                  <option key={cat.code} value={cat.code}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="set-target-field">
              <span>Assign</span>
              <select
                value={assigneeType}
                onChange={(e) => setAssigneeType(e.target.value as AssigneeType)}
                disabled={loading}
              >
                {ASSIGNEE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="set-target-field">
              <span>User</span>
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                disabled={filteredUsers.length === 0}
              >
                <option value="">Select user</option>
                {filteredUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {`${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email}
                  </option>
                ))}
              </select>
              {filteredUsers.length === 0 && (
                <small className="set-target-hint">No users found for this role.</small>
              )}
            </label>
          <label className="set-target-field">
            <span>Pipeline / Organization</span>
            <div className="set-target-multi" ref={orgDropdownRef}>
              <button
                type="button"
                className={`set-target-multi-trigger${selectedOrganizations.length === 0 ? ' placeholder' : ''}`}
                onClick={() => setShowOrgDropdown((open) => !open)}
                disabled={!selectedUserId || organizations.length === 0}
              >
                {selectedOrganizations.length === 0 && <span>All organizations</span>}
                {selectedOrganizations.length > 0 && (
                  <div className="set-target-multi-tags">
                    {selectedOrganizations.map((org) => (
                      <span key={org.id} className="set-target-tag">
                        {org.name}
                        <span
                          className="set-target-tag-remove"
                          role="button"
                          tabIndex={0}
                          aria-label={`Remove ${org.name}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleOrganization(org.id);
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              event.stopPropagation();
                              toggleOrganization(org.id);
                            }
                          }}
                        >
                          ×
                        </span>
                      </span>
                    ))}
                  </div>
                )}
                <span className="set-target-multi-caret">▾</span>
              </button>
              {showOrgDropdown && (
                <div className="set-target-multi-dropdown">
                  <div className="set-target-multi-search">
                    <input
                      type="text"
                      placeholder="Search pipelines/organizations"
                      value={orgSearch}
                      onChange={(e) => setOrgSearch(e.target.value)}
                      autoFocus
                    />
                  </div>
                  <button type="button" className="set-target-multi-option special" onClick={clearOrganizations}>
                    All organizations
                    {selectedOrganizationIds.length === 0 && <span className="set-target-check">✓</span>}
                  </button>
                  <div className="set-target-multi-options">
                    {filteredOrganizations.map((org) => {
                      const isSelected = selectedOrganizationIds.includes(org.id);
                      return (
                        <button
                          key={org.id}
                          type="button"
                          className={`set-target-multi-option${isSelected ? ' selected' : ''}`}
                          onClick={() => toggleOrganization(org.id)}
                        >
                          <span>{org.name}</span>
                          {isSelected && <span className="set-target-check">✓</span>}
                        </button>
                      );
                    })}
                    {filteredOrganizations.length === 0 && (
                      <div className="set-target-empty">No matches found.</div>
                    )}
                  </div>
                </div>
              )}
            </div>
            <small className="set-target-hint">
              {!selectedUserId
                ? 'Please select a user first to see connected organizations'
                : organizations.length === 0
                ? 'No organizations found connected to this user through pipelines'
                : 'Select multiple pipelines/organizations connected to the selected user'}
            </small>
          </label>
            <label className="set-target-field">
              <span>Frequency</span>
              <select
                value={periodType}
                onChange={(e) => {
                  const nextType = e.target.value as PeriodType;
                  setPeriodType(nextType);
                  if (nextType === 'MONTHLY' && typeof periodMonth !== 'number') {
                    setPeriodMonth(1);
                  }
                  if (nextType === 'QUARTERLY' && typeof periodQuarter !== 'number') {
                    setPeriodQuarter(1);
                  }
                  if (nextType === 'HALF_YEARLY' && typeof periodHalf !== 'number') {
                    setPeriodHalf(1);
                  }
                }}
              >
                {PERIOD_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="set-target-field">
              <span>Year</span>
              <input
                type="number"
                value={periodYear}
                onChange={(e) => setPeriodYear(Number(e.target.value))}
                min={2000}
                max={2100}
              />
            </div>
            {periodType === 'MONTHLY' && (
              <div className="set-target-field">
                <span>Month</span>
                <select
                  value={periodMonth === '' ? '' : periodMonth}
                  onChange={(e) => setPeriodMonth(Number(e.target.value))}
                >
                  <option value="" disabled>
                    Select month
                  </option>
                  {[
                    'January',
                    'February',
                    'March',
                    'April',
                    'May',
                    'June',
                    'July',
                    'August',
                    'September',
                    'October',
                    'November',
                    'December',
                  ].map((label, index) => (
                    <option key={label} value={index + 1}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {periodType === 'QUARTERLY' && (
              <div className="set-target-field">
                <span>Quarter</span>
                <select
                  value={periodQuarter === '' ? '' : periodQuarter}
                  onChange={(e) => setPeriodQuarter(Number(e.target.value))}
                >
                  <option value="" disabled>
                    Select quarter
                  </option>
                  <option value={1}>Q1 (Jan - Mar)</option>
                  <option value={2}>Q2 (Apr - Jun)</option>
                  <option value={3}>Q3 (Jul - Sep)</option>
                  <option value={4}>Q4 (Oct - Dec)</option>
                </select>
              </div>
            )}
            {periodType === 'HALF_YEARLY' && (
              <div className="set-target-field">
                <span>Half-year</span>
                <select
                  value={periodHalf === '' ? '' : periodHalf}
                  onChange={(e) => setPeriodHalf(Number(e.target.value))}
                >
                  <option value="" disabled>
                    Select half-year
                  </option>
                  <option value={1}>H1 (Jan - Jun)</option>
                  <option value={2}>H2 (Jul - Dec)</option>
                </select>
              </div>
            )}
            <div className="set-target-field set-target-amount">
              <span>{assigneeType === 'PRE_SALES' ? 'Target (diverted deals)' : 'Target'}</span>
              <div className="set-target-amount-row">
                {assigneeType !== 'PRE_SALES' && (
                  <select value={amountUnit} onChange={(e) => setAmountUnit(e.target.value as AmountUnit)}>
                    {AMOUNT_UNITS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Insert value"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                />
              </div>
            </div>
            {periodAllowsDealCount && (
              <label className="set-target-field">
                <span>Count</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={targetDealCountInput}
                  onChange={(e) => setTargetDealCountInput(e.target.value)}
                />
              </label>
            )}
          </div>
          <div className="set-target-actions">
            <button type="button" className="set-target-cancel" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="set-target-save" disabled={submitting || loading}>
              {submitting ? 'Saving...' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

