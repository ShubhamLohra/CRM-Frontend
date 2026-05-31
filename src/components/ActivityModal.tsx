import { useEffect, useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import './ActivityModal.css';
import { activitiesApi, type Activity } from '../services/activities';
import { dealsApi } from '../services/deals';
import { personsApi } from '../services/api';
import { organizationsApi } from '../services/organizations';
import type { Deal } from '../types/deal';
import type { Person } from '../types/person';
import type { Organization } from '../types/organization';
import type { User } from '../types/user';
import { SERVICE_CATEGORY_OPTIONS } from '../types/target';
import { getStoredUser, type StoredAuthUser } from '../utils/authToken';

function normalizeUserId(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

/** Minimal `User` for the assignee dropdown when the session user is not in `userOptions`. */
function buildUserFromStoredAuth(session: StoredAuthUser): User | null {
  const id = normalizeUserId(session.userId);
  if (id == null) return null;
  return {
    id,
    email: session.email ?? '',
    firstName: session.firstName ?? '',
    lastName: session.lastName ?? '',
    role: session.role ?? '',
    active: true,
    passwordSet: true,
    managerId: null,
    managerName: null,
    createdAt: '',
    lastLoginAt: null,
  };
}

export interface ActivityFormValues {
  subject: string;
  category?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  priority?: string;
  type?: string;
  assignedUser?: string;
  assignedUserId?: number;
  phone?: string;
  instagramId?: string;
  notes?: string;
  personName?: string;
  organization?: string;
  organizationId?: number;
  personId?: number;
  dealId?: number;
  dealName?: string;
  dueDate?: string;
  dateTime?: string;
  serviceCategory?: string;
}

type QuickSubjectOption = {
  key: string;
  label: string;
  type: string;
  icon: JSX.Element;
};

const QUICK_SUBJECT_OPTIONS: QuickSubjectOption[] = [
  { key: 'follow-up', label: 'Follow up', type: 'ACTIVITY', icon: (
    <svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path fill="currentColor" d="M6 3a1 1 0 0 0-1 1v16a1 1 0 0 0 1.447.894L12 18.118l5.553 2.776A1 1 0 0 0 19 20V4a1 1 0 0 0-1.447-.894L12 5.882 6.447 3.106A1 1 0 0 0 6 3Z"/></svg>
  )},
  { key: 'call', label: 'Call', type: 'CALL', icon: (
    <svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path fill="currentColor" d="M6.62 10.79a15.053 15.053 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 .96-.26l3.2.8a1 1 0 0 1 .74.97V20a1 1 0 0 1-1 1C10.745 21 3 13.255 3 3a1 1 0 0 1 1-1h3.31a1 1 0 0 1 .97.74l.8 3.2a1 1 0 0 1-.26.96l-2.2 2.2Z"/></svg>
  )},
  { key: 'send-quote', label: 'Send Quote', type: 'ACTIVITY', icon: (
    <svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path fill="currentColor" d="M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v14h12V5H6Zm2 3h8v2H8V8Zm0 4h8v2H8v-2Z"/></svg>
  )},
  { key: 'meeting', label: 'Meeting', type: 'MEETING', icon: (
    <svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path fill="currentColor" d="M7 7a3 3 0 1 1 6 0v2a3 3 0 1 1-6 0V7Zm8 3a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm-2.5 3a4.5 4.5 0 0 1 4.5 4.5V19a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-1.5A4.5 4.5 0 0 1 12.5 13Zm4.2.023A5.5 5.5 0 0 1 22 18.5V19a1 1 0 0 1-1 1h-2v-1.5a6.5 6.5 0 0 0-3.279-5.477Z"/></svg>
  )},
  { key: 'contract', label: 'Contract Send', type: 'ACTIVITY', icon: (
    <svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path fill="currentColor" d="M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm8 2H6v16h12V8h-4V4Zm-6 9h8v2H8v-2Zm0-4h8v2H8v-2Z"/></svg>
  )},
  { key: 'share-links', label: 'Share worklinks', type: 'ACTIVITY', icon: (
    <svg viewBox="0 0 24 24" role="img" aria-hidden="true"><path fill="currentColor" d="M14 7a3 3 0 0 1 5.995-.176L20 7v2a3 3 0 0 1-5.995.176L14 9V8h-2v8h2v-1a3 3 0 0 1 5.995-.176L20 15v2a3 3 0 0 1-5.995.176L14 17v-1h-4v1a3 3 0 0 1-5.995.176L4 17v-2a3 3 0 0 1 5.995-.176L10 15v1h4v-8h-4v1a3 3 0 0 1-5.995.176L4 9V7a3 3 0 0 1 5.995-.176L10 7v1h4V7Z"/></svg>
  )},
];

export default function ActivityModal({
  isOpen,
  onClose,
  onSave,
  initialOrganization,
  initialCategory = 'Activity',
  initialActivity,
  initialServiceCategory = 'PHOTOGRAPHY',
  userOptions = [],
  dealData,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSave: (values: ActivityFormValues & { id?: number }) => Promise<void> | void;
  initialOrganization?: string;
  initialCategory?: 'Activity' | 'Call' | 'Meeting scheduler';
  initialActivity?: Activity | null;
  initialServiceCategory?: string;
  userOptions?: User[];
  dealData?: {
    dealName?: string;
    personName?: string;
    organization?: string;
    organizationId?: number;
    phone?: string;
    instagramId?: string;
    dealId?: number;
    personId?: number;
  };
}) {
  const [values, setValues] = useState<ActivityFormValues>({ subject: '' });
  const [_categories, setCategories] = useState<Array<{ id: string; label: string }>>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [dealOptions, setDealOptions] = useState<Deal[]>([]);
  const [personOptions, setPersonOptions] = useState<Person[]>([]);
  const [organizationLookup, setOrganizationLookup] = useState<Record<number, string>>({});
  // State variables for organizations
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [filteredOrganizations, setFilteredOrganizations] = useState<Organization[]>([]);
  const [showOrgSuggestions, setShowOrgSuggestions] = useState(false);
  const [dealInput, setDealInput] = useState('');
  const [filteredDeals, setFilteredDeals] = useState<Deal[]>([]);
  const [showDealSuggestions, setShowDealSuggestions] = useState(false);
  const dealInputRef = useRef<HTMLInputElement>(null);
  const dealSuggestionsRef = useRef<HTMLDivElement>(null);
  const [personInput, setPersonInput] = useState('');
  const [serviceCategory, setServiceCategory] = useState<string>(initialServiceCategory);
  const [filteredUserOptions, setFilteredUserOptions] = useState<User[]>([]);
  const [showNotesInfo, setShowNotesInfo] = useState(false);
  const infoIconRef = useRef<HTMLButtonElement>(null);
  const [saveAttempted, setSaveAttempted] = useState(false);

  const getUserDisplayName = (user: User) => {
    const first = (user.firstName || '').trim();
    const last = (user.lastName || '').trim();
    const fullName = [first, last].filter(Boolean).join(' ');
    return fullName || user.email || `User ${user.id}`;
  };

  const update = (k: keyof ActivityFormValues, v: string | number) => {
    if (k === 'personId') {
      setValues({ ...values, [k]: typeof v === 'number' ? v : (v === '' ? undefined : parseInt(v as string, 10)) });
    } else if (k === 'dealId') {
      setValues({ ...values, [k]: typeof v === 'number' ? v : (v === '' ? undefined : parseInt(v as string, 10)) });
    } else {
      setValues({ ...values, [k]: v as string });
    }
  };

  const loadCategories = async () => {
    if (categoryLoading) return;
    setCategoryLoading(true);
    try {
      const data = await activitiesApi.listCategories();
      const normalized = (data ?? []).map((category) => ({
        id: category.code,
        label: category.label,
      }));
      console.debug('Loaded activity categories:', normalized);
      setCategories(normalized);
    } catch (err: any) {
      console.error('Failed to load categories:', err);
    } finally {
      setCategoryLoading(false);
    }
  };

  // Unused function - kept for potential future use
  // const loadOrganizations = async () => {
  //   try {
  //     const orgs = await organizationsApi.list();
  //     setOrganizations(orgs ?? []);
  //     setFilteredOrganizations(orgs ?? []);
  //   } catch (err: any) {
  //     console.error('Failed to load organizations:', err);
  //     setOrganizations([]);
  //     setFilteredOrganizations([]);
  //   }
  // };

  const deriveTypeFromCategory = (cat?: string) => {
    if (cat === 'Call') return 'CALL';
    if (cat === 'Meeting scheduler') return 'MEETING';
    return 'ACTIVITY';
  };

  const toInputDate = (value?: string | null) => {
    if (!value) return '';
    if (value.includes('/')) {
      const [d, m, y] = value.split('/');
      if (d && m && y) {
        return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      }
    }
    return value;
  };

  const mapActivityTypeToCategory = (activityType?: string): string | undefined => {
    if (!activityType) return undefined;
    switch (activityType.toUpperCase()) {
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
  };

  const prevIsOpenRef = useRef(false);

  useEffect(() => {
    // Only initialize values when modal transitions from closed to open
    // This prevents resetting form values when dependencies change while modal is open
    if (isOpen && !prevIsOpenRef.current) {
      // Clear validation errors when modal opens
      setValidationError(null);
      setSaveAttempted(false);
      
      const baseType = initialActivity?.type || deriveTypeFromCategory(initialCategory);
      const baseCategory =
        mapActivityTypeToCategory(initialActivity?.type || baseType) || 'ACTIVITY';
      
      // If dealData is provided (opened from deals), pre-fill with deal information
      const dealName = dealData?.dealName || initialActivity?.dealName || '';
      const personName = dealData?.personName || '';
      const organization = dealData?.organization || initialActivity?.organization || initialOrganization || '';
      const phone = dealData?.phone || initialActivity?.phone || undefined;
      const instagramId = dealData?.instagramId || initialActivity?.instagramId || undefined;
      const dealId = dealData?.dealId || initialActivity?.dealId || undefined;
      const personId = dealData?.personId || initialActivity?.personId || undefined;
      const organizationId = dealData?.organizationId || initialActivity?.organizationId || undefined;

      let assignedUser = initialActivity?.assignedUser || undefined;
      let assignedUserId = normalizeUserId(initialActivity?.assignedUserId);
      if (assignedUserId === undefined && !initialActivity?.id) {
        const session = getStoredUser();
        const sessionUserId = normalizeUserId(session?.userId);
        if (sessionUserId != null && session) {
          const sessionMatch = userOptions.find((u) => normalizeUserId(u.id) === sessionUserId);
          if (sessionMatch) {
            assignedUserId = sessionMatch.id;
            assignedUser = getUserDisplayName(sessionMatch);
          } else {
            const synthetic = buildUserFromStoredAuth(session);
            if (synthetic) {
              assignedUserId = synthetic.id;
              assignedUser = getUserDisplayName(synthetic);
            }
          }
        }
      }
      
      setValues({
        subject: initialActivity?.subject || '',
        organization: organization,
        organizationId: organizationId,
        type: baseType,
        category: baseCategory,
        date: toInputDate(initialActivity?.date),
        startTime: initialActivity?.startTime || undefined,
        endTime: initialActivity?.endTime || undefined,
        priority: initialActivity?.priority || undefined,
        assignedUser,
        assignedUserId,
        phone: phone,
        instagramId: instagramId,
        notes: initialActivity?.notes || undefined,
        personId: personId,
        dealId: dealId,
        dealName: dealName,
      });
      setDealInput(dealName);
      setPersonInput(personName);
      setServiceCategory(initialServiceCategory || 'PHOTOGRAPHY');
      void loadCategories();
    }
    // Update ref to track current state
    prevIsOpenRef.current = isOpen;
  }, [isOpen, initialOrganization, initialCategory, initialActivity, initialServiceCategory, dealData, userOptions]);

  // Pre-fill or upgrade assignee from session when options load; do not override a different chosen user
  useEffect(() => {
    if (!isOpen) return;
    if (initialActivity?.id != null) return;
    const session = getStoredUser();
    const uid = normalizeUserId(session?.userId);
    if (uid == null || !session) return;

    setValues((prev) => {
      const prevId = normalizeUserId(prev.assignedUserId);
      if (prevId != null && prevId !== uid) {
        return prev;
      }
      const sessionMatch = userOptions.find((u) => normalizeUserId(u.id) === uid);
      if (sessionMatch) {
        return {
          ...prev,
          assignedUserId: sessionMatch.id,
          assignedUser: getUserDisplayName(sessionMatch),
        };
      }
      const synthetic = buildUserFromStoredAuth(session);
      if (!synthetic) return prev;
      return {
        ...prev,
        assignedUserId: synthetic.id,
        assignedUser: getUserDisplayName(synthetic),
      };
    });
  }, [isOpen, initialActivity?.id, userOptions]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const loadLinkedOptions = async () => {
      try {
        const [dealsResponse, personsResponse, organizations] = await Promise.all([
          dealsApi.list().catch(() => ({ deals: [], totalCount: 0 })),
          personsApi.list({ page: 0, size: 500 }).catch(() => ({ content: [] })),
          organizationsApi.list().catch(() => []),
        ]);
        if (cancelled) return;
        const dealsList = Array.isArray(dealsResponse) ? dealsResponse : (dealsResponse?.deals ?? []);
        // Deduplicate deals by ID
        const uniqueDeals = dealsList.filter((deal: Deal, index: number, self: Deal[]) =>
          index === self.findIndex((d: Deal) => d.id === deal.id)
        );
        setDealOptions(uniqueDeals);
        // Initialize filtered deals with all deals (limited to 10 for initial display)
        setFilteredDeals(uniqueDeals.slice(0, 10));
        setPersonOptions(personsResponse?.content ?? []);
        const orgs = organizations ?? [];
        // Store organizations for potential future use (setters are used, but state variables are not read)
        setOrganizations(orgs);
        setFilteredOrganizations(orgs);
        const lookup: Record<number, string> = {};
        orgs.forEach((org: Organization) => {
          if (org?.id) {
            lookup[org.id] = org.name;
          }
        });
        setOrganizationLookup(lookup);
        // User filtering will happen in useEffect when organizations are set
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load deal/person options for activities:', error);
        }
      }
    };
    loadLinkedOptions();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Filter users when service category, organizations, or userOptions change
  useEffect(() => {
    if (isOpen && userOptions.length > 0) {
      // Show only Sales, Pre-Sales, and Category Manager users (exclude Admin)
      const filtered = userOptions.filter((user) => {
        const role = (user.role || '').toUpperCase();
        return (
          role === 'SALES' ||
          role === 'PRESALES' ||
          role === 'PRE_SALES' ||
          role === 'PRE-SALES' ||
          role === 'CATEGORY_MANAGER'
        );
      });
      setFilteredUserOptions(filtered);
    }
  }, [serviceCategory, organizations, userOptions, isOpen]);

  // Close info popup when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (infoIconRef.current && !infoIconRef.current.contains(event.target as Node)) {
        setShowNotesInfo(false);
      }
      // Close deal suggestions when clicking outside
      if (
        dealInputRef.current &&
        dealSuggestionsRef.current &&
        !dealInputRef.current.contains(event.target as Node) &&
        !dealSuggestionsRef.current.contains(event.target as Node)
      ) {
        setShowDealSuggestions(false);
      }
    };

    if (showNotesInfo || showDealSuggestions) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [showNotesInfo, showDealSuggestions]);

  const toIsoDate = (dateStr?: string): string | undefined => {
    if (!dateStr) return undefined;
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/');
      if (parts.length === 3) {
        return `${parts[2]}-${parts[1]}-${parts[0]}`;
      }
    }
    return dateStr;
  };

  const formatDateForBackend = (dateStr?: string): string | undefined => {
    if (!dateStr) return undefined;
    // Convert yyyy-MM-dd to dd/MM/yyyy for backend
    if (dateStr.includes('-')) {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
    }
    return dateStr;
  };

  const handleDealInputChange = (value: string) => {
    setDealInput(value);
    
    // Always show suggestions when user is typing/editing
    // Filter deals based on search query
    if (value.trim()) {
      const query = value.toLowerCase().trim();
      const filtered = dealOptions.filter((deal) =>
        deal.name?.toLowerCase().includes(query)
      );
      // Deduplicate filtered results by ID
      const uniqueFiltered = filtered.filter((deal, index, self) =>
        index === self.findIndex((d) => d.id === deal.id)
      );
      setFilteredDeals(uniqueFiltered);
      // Show suggestions when user is actively typing
      setShowDealSuggestions(true);
    } else {
      // If input is cleared, hide suggestions
      setFilteredDeals([]);
      setShowDealSuggestions(false);
    }

    // Check for exact match
    const trimmed = value.trim();
    const matchingDeal = dealOptions.find(
      (d) => d.name?.toLowerCase() === trimmed.toLowerCase(),
    );
    
    setValues((prev) => {
      const next: ActivityFormValues = { ...prev };

      if (!trimmed) {
        next.dealId = undefined;
        next.dealName = undefined;
        next.personId = undefined;
        next.organization = '';
        next.organizationId = undefined;
        next.phone = '';
        next.instagramId = '';
        setPersonInput('');
        return next;
      }

      if (!matchingDeal) {
        next.dealId = undefined;
        next.dealName = trimmed;
        next.personId = undefined;
        next.organization = '';
        next.organizationId = undefined;
        next.phone = '';
        next.instagramId = '';
        setPersonInput('');
        return next;
      }

      // If exact match found, auto-fill related data
      if (matchingDeal.name) {
        setDealInput(matchingDeal.name);
      }

      next.dealId = matchingDeal.id || undefined;
      next.dealName = matchingDeal.name || trimmed;

      if (matchingDeal.personId) {
        next.personId = matchingDeal.personId;
        const relatedPerson = personOptions.find((p) => p.id === matchingDeal.personId);
        if (relatedPerson) {
          setPersonInput(relatedPerson.name || '');
          if (relatedPerson.organization || relatedPerson.organizationName) {
            next.organization = relatedPerson.organization || relatedPerson.organizationName || next.organization;
          }
          if (relatedPerson.phone) {
            next.phone = relatedPerson.phone;
          }
          if (relatedPerson.instagramId) {
            next.instagramId = relatedPerson.instagramId;
          }
        }
      } else {
        setPersonInput('');
        next.personId = undefined;
        next.phone = '';
        next.instagramId = '';
      }

      if (matchingDeal.organizationId) {
        next.organizationId = matchingDeal.organizationId;
        const orgName = organizationLookup[matchingDeal.organizationId];
        if (orgName) {
          next.organization = orgName;
        }
      }

      return next;
    });
  };

  const handleDealSelect = (deal: Deal) => {
    setDealInput(deal.name || '');
    // Close suggestions immediately after selection
    setShowDealSuggestions(false);
    setFilteredDeals([]);
    
    setValues((prev) => {
      const next: ActivityFormValues = { ...prev };
      next.dealId = deal.id || undefined;
      next.dealName = deal.name || '';

      if (deal.personId) {
        next.personId = deal.personId;
        const relatedPerson = personOptions.find((p) => p.id === deal.personId);
        if (relatedPerson) {
          setPersonInput(relatedPerson.name || '');
          if (relatedPerson.organization || relatedPerson.organizationName) {
            next.organization = relatedPerson.organization || relatedPerson.organizationName || next.organization;
          }
          if (relatedPerson.phone) {
            next.phone = relatedPerson.phone;
          }
          if (relatedPerson.instagramId) {
            next.instagramId = relatedPerson.instagramId;
          }
        }
      } else {
        setPersonInput('');
        next.personId = undefined;
        next.phone = '';
        next.instagramId = '';
      }

      if (deal.organizationId) {
        next.organizationId = deal.organizationId;
        const orgName = organizationLookup[deal.organizationId];
        if (orgName) {
          next.organization = orgName;
        }
      }

      return next;
    });
    
    // Blur the input to remove focus
    if (dealInputRef.current) {
      dealInputRef.current.blur();
    }
  };

  const handlePersonInputChange = (value: string) => {
    const trimmed = value.trim();
    setPersonInput(value);
    if (!trimmed) {
      setValues((prev) => ({ ...prev, personId: undefined, organization: '', phone: '', instagramId: '' }));
      return;
    }
    const person = personOptions.find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (person?.name) {
      setPersonInput(person.name);
    }
    setValues((prev) => {
      const next: ActivityFormValues = { ...prev, personId: person?.id };
      if (person) {
        // If person found, set organization from person
        next.organization = person.organization || person.organizationName || '';
        // Try to find organizationId from organization name
        if (next.organization) {
          const matchingOrg = organizations.find(
            (org: Organization) => org.name?.toLowerCase() === next.organization?.toLowerCase()
          );
          if (matchingOrg?.id) {
            next.organizationId = matchingOrg.id;
          }
        }
        next.phone = person.phone || next.phone;
        next.instagramId = person.instagramId || next.instagramId;
      } else {
        // If no person found, clear organization that was set from person
        next.organization = '';
        next.organizationId = undefined;
        next.phone = '';
        next.instagramId = '';
      }
      return next;
    });
  };

  const hasRequiredFields =
    !!values.subject?.trim() &&
    !!values.date &&
    !!values.assignedUserId;

  const handleSave = async () => {
    setSaveAttempted(true);
    // Clear previous validation errors
    setValidationError(null);

    // Validate mandatory fields before saving
    if (!hasRequiredFields) {
      if (!values.assignedUserId) {
        setValidationError('Please select an assigned user');
      } else {
        setValidationError('Please fill all mandatory fields before saving');
      }
      // Scroll to the assigned user field
      const assignedUserField = document.querySelector('.am-field:has(select[value*="assignedUser"])') as HTMLElement;
      if (assignedUserField) {
        assignedUserField.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    try {
      const isoDate = toIsoDate(values.date);
      const activityType = values.type || values.category;
      const parentCategory = mapActivityTypeToCategory(activityType);
      const formattedValues = {
        ...values,
        date: formatDateForBackend(values.date),
        dueDate: formatDateForBackend(values.date),
        dateTime: isoDate ? `${isoDate}T${values.startTime || '00:00'}:00` : undefined,
        // Convert priority to uppercase to match backend enum values
        priority: values.priority ? values.priority.toUpperCase() : undefined,
        type: activityType,
        category: parentCategory,
        serviceCategory,
        dealName: values.dealName?.trim() || undefined,
        phone: values.phone || undefined,
        instagramId: values.instagramId || undefined,
        assignedUserId: values.assignedUserId || undefined,
      };
      await onSave({ ...formattedValues, id: initialActivity?.id });
      // Don't show confirmation here - parent component (ActivitiesList) handles it
      // Close modal immediately after successful save
      onClose();
    } catch (error) {
      console.error('Error saving activity:', error);
      setValidationError('Failed to save activity. Please try again.');
      // Don't show confirmation on error
    }
  };

  const assignableUserOptions = useMemo(() => {
    const base =
      filteredUserOptions.length > 0 ? filteredUserOptions : userOptions;
    const aid = normalizeUserId(values.assignedUserId);
    if (aid == null) return base;
    if (base.some((u) => normalizeUserId(u.id) === aid)) return base;
    const missing = userOptions.find((u) => normalizeUserId(u.id) === aid);
    if (missing) return [...base, missing];
    const session = getStoredUser();
    const synthetic =
      session && normalizeUserId(session.userId) === aid
        ? buildUserFromStoredAuth(session)
        : null;
    return synthetic ? [...base, synthetic] : base;
  }, [filteredUserOptions, userOptions, values.assignedUserId]);

  // Don't render anything if modal is not open
  if (!isOpen) return null;

  const showDateError = saveAttempted && !values.date;
  const showAssignedUserError = saveAttempted && !values.assignedUserId;
  const showSubjectError = saveAttempted && !values.subject?.trim();

  const modalContent = (
    <div className="am-overlay" onClick={onClose}>
      <div className="am-modal" onClick={(e) => e.stopPropagation()}>
        <div className="am-header">
          <h2>Schedule activity</h2>
          <button className="am-close" onClick={onClose}>×</button>
        </div>

        <div className="am-content">
          <div className="am-grid">
            <label className="am-field full">
              <span>Subject</span>
              <input className="am-input" placeholder="Subject" value={values.subject} onChange={(e) => update('subject', e.target.value)} />
              {showSubjectError && (
                <span style={{ color: '#ef4444', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  Subject is required
                </span>
              )}
            </label>
            <div className="am-quick-subjects">
              {QUICK_SUBJECT_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={`am-quick-btn ${values.subject === option.label ? 'active' : ''}`}
                  onClick={() => {
                    setValues(prev => ({
                      ...prev,
                      subject: option.label,
                      type: option.type,
                      category: option.type === 'CALL' ? 'CALL' : option.type === 'MEETING' ? 'MEETING_SCHEDULER' : 'ACTIVITY',
                    }));
                  }}
                  aria-label={option.label}
                >
                  <span className="am-quick-icon">{option.icon}</span>
                  <div className="am-quick-tooltip">{option.label}</div>
                </button>
              ))}
            </div>

            <label className="am-field">
              <span>Date</span>
              <input 
                className="am-input" 
                type="date" 
                value={values.date || ''} 
                onChange={(e) => update('date', e.target.value)}
                onClick={(e) => {
                  (e.currentTarget as HTMLInputElement).showPicker?.();
                }}
                style={{ cursor: 'pointer' }}
              />
              {showDateError && (
                <span style={{ color: '#ef4444', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  Date is required
                </span>
              )}
            </label>
            <label className="am-field">
              <span>Start time</span>
              <input 
                className="am-input" 
                type="time" 
                value={values.startTime || ''} 
                onChange={(e) => update('startTime', e.target.value)}
                onClick={(e) => {
                  (e.currentTarget as HTMLInputElement).showPicker?.();
                }}
                style={{ cursor: 'pointer' }}
              />
            </label>
            <label className="am-field">
              <span>End time</span>
              <input 
                className="am-input" 
                type="time" 
                value={values.endTime || ''} 
                onChange={(e) => update('endTime', e.target.value)}
                onClick={(e) => {
                  (e.currentTarget as HTMLInputElement).showPicker?.();
                }}
                style={{ cursor: 'pointer' }}
              />
            </label>

            <label className="am-field">
              <span>Activity type</span>
              <div style={{ position: 'relative' }}>
                <select
                  className="am-input"
                  value={values.type || 'ACTIVITY'}
                  onChange={(e) => {
                    const { value } = e.target;
                    setValues(prev => ({
                      ...prev,
                      type: value || 'ACTIVITY',
                      category: value === 'CALL' ? 'CALL' : value === 'MEETING' ? 'MEETING_SCHEDULER' : 'ACTIVITY',
                    }));
                  }}
                >
                  <option value="ACTIVITY">Activity</option>
                  <option value="CALL">Call</option>
                  <option value="MEETING">Meeting</option>
                </select>
                <div className="am-input-tooltip" data-tooltip={values.type === 'CALL' ? 'Call' : values.type === 'MEETING' ? 'Meeting' : 'Activity'}>
                  {values.type === 'CALL' ? 'Call' : values.type === 'MEETING' ? 'Meeting' : 'Activity'}
                </div>
              </div>
            </label>
            {!dealData && (
              <label className="am-field">
                <span>Category</span>
                <div style={{ position: 'relative' }}>
                  <select
                    className="am-input"
                    value={serviceCategory}
                    onChange={(e) => {
                      const newCategory = e.target.value;
                      setServiceCategory(newCategory);
                    }}
                  >
                    {SERVICE_CATEGORY_OPTIONS.map((option) => (
                      <option key={option.code} value={option.code}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <div className="am-input-tooltip" data-tooltip={SERVICE_CATEGORY_OPTIONS.find(opt => opt.code === serviceCategory)?.label || 'Category'}>
                    {SERVICE_CATEGORY_OPTIONS.find(opt => opt.code === serviceCategory)?.label || 'Category'}
                  </div>
                </div>
              </label>
            )}
            <label className="am-field">
              <span>Priority</span>
              <div style={{ position: 'relative' }}>
                <select 
                  className="am-input" 
                  value={values.priority || ''} 
                  onChange={(e) => update('priority', e.target.value)}
                >
                  <option value="">Select priority</option>
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                </select>
                <div className="am-input-tooltip" data-tooltip={values.priority ? (values.priority === 'LOW' ? 'Low' : values.priority === 'MEDIUM' ? 'Medium' : values.priority === 'HIGH' ? 'High' : values.priority) : 'Select priority'}>
                  {values.priority ? (values.priority === 'LOW' ? 'Low' : values.priority === 'MEDIUM' ? 'Medium' : values.priority === 'HIGH' ? 'High' : values.priority) : 'Select priority'}
                </div>
              </div>
            </label>
            <label className="am-field">
              <span>Assigned user <span style={{ color: '#ef4444' }}>*</span></span>
              <div style={{ position: 'relative' }}>
                <select
                  className={`am-input ${(validationError && !values.assignedUserId) || showAssignedUserError ? 'am-input-error' : ''}`}
                  value={values.assignedUser || ''}
                  onChange={(e) => {
                    const selectedLabel = e.target.value;
                    update('assignedUser', selectedLabel);
                    // Clear validation error when user selects someone
                    if (selectedLabel) {
                      setValidationError(null);
                    }
                    // Find the user by display name and set the userId (search in filtered users)
                    if (selectedLabel) {
                      const selectedUser = assignableUserOptions.find((user) => {
                        const label = getUserDisplayName(user);
                        return label === selectedLabel;
                      });
                      if (selectedUser?.id) {
                        setValues((prev) => ({ ...prev, assignedUserId: selectedUser.id }));
                      } else {
                        setValues((prev) => ({ ...prev, assignedUserId: undefined }));
                      }
                    } else {
                      setValues((prev) => ({ ...prev, assignedUserId: undefined }));
                    }
                  }}
                >
                  <option value="" hidden>Select a user</option>
                  {assignableUserOptions.map((user) => {
                    const label = getUserDisplayName(user);
                    return (
                      <option key={user.id} value={label}>
                        {label}
                      </option>
                    );
                  })}
                </select>
                <div className="am-input-tooltip" data-tooltip={values.assignedUser || 'Select a user'}>
                  {values.assignedUser || 'Select a user'}
                </div>
              </div>
              {(validationError && !values.assignedUserId) || showAssignedUserError ? (
                <span style={{ color: '#ef4444', fontSize: '12px', marginTop: '4px', display: 'block' }}>
                  {validationError || 'Assigned user is required'}
                </span>
              ) : null}
            </label>
            <label className="am-field">
              <span>Phone</span>
              <input
                className="am-input"
                placeholder="Phone number"
                value={values.phone || ''}
                onChange={(e) => update('phone', e.target.value)}
                disabled={!!dealData}
                readOnly={!!dealData}
              />
            </label>
            <label className="am-field">
              <span>Instagram ID</span>
              <input
                className="am-input"
                placeholder="Instagram ID"
                value={values.instagramId || ''}
                onChange={(e) => update('instagramId', e.target.value)}
                disabled={!!dealData}
                readOnly={!!dealData}
              />
            </label>

            <label className="am-field full">
              <span className="am-label-with-info">
                Notes (not visible to event guests)
                <button
                  type="button"
                  ref={infoIconRef}
                  className="am-info-icon"
                  onClick={(e) => {
                    e.preventDefault();
                    setShowNotesInfo(!showNotesInfo);
                  }}
                  aria-label="Information about notes"
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/>
                  </svg>
                  {showNotesInfo && (
                    <div className="am-info-popup">
                      Notes added here are not visible to event guests. This is for internal team use only.
                    </div>
                  )}
                </button>
              </span>
              <textarea className="am-textarea" value={values.notes || ''} onChange={(e) => update('notes', e.target.value)} />
            </label>

            <label className="am-field full">
              <span>Deal or Lead</span>
              <div style={{ position: 'relative' }}>
              <input
                  ref={dealInputRef}
                className="am-input"
                placeholder="Deal name"
                value={dealInput}
                onChange={(e) => handleDealInputChange(e.target.value)}
                  onFocus={() => {
                    // Only show suggestions if user is actively typing/editing
                    // Don't show on focus if there's already a selected value (exact match)
                    const trimmed = dealInput.trim();
                    if (trimmed) {
                      // Check if current input matches a deal exactly
                      const exactMatch = dealOptions.find(
                        (d) => d.name?.toLowerCase() === trimmed.toLowerCase()
                      );
                      // Only show suggestions if it's not an exact match (user is editing)
                      if (!exactMatch) {
                        const query = trimmed.toLowerCase();
                        const filtered = dealOptions.filter((deal) =>
                          deal.name?.toLowerCase().includes(query)
                        );
                        // Deduplicate filtered results by ID
                        const uniqueFiltered = filtered.filter((deal, index, self) =>
                          index === self.findIndex((d) => d.id === deal.id)
                        );
                        setFilteredDeals(uniqueFiltered);
                        setShowDealSuggestions(true);
                      }
                    } else {
                      // Show all deals when focused and input is empty
                      setFilteredDeals(dealOptions.slice(0, 10)); // Limit to first 10 for performance
                      setShowDealSuggestions(true);
                    }
                  }}
                disabled={!!dealData}
                readOnly={!!dealData}
              />
                {showDealSuggestions && filteredDeals.length > 0 && !dealData && (
                  <div
                    ref={dealSuggestionsRef}
                    className="am-suggestions"
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 1000,
                      background: 'white',
                      border: '1px solid #ccc',
                      borderRadius: '8px',
                      maxHeight: '200px',
                      overflowY: 'auto',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
                      marginTop: '4px',
                    }}
                  >
                    {filteredDeals.map((deal) => (
                      <div
                        key={deal.id}
                        className="am-suggestion-item"
                        style={{
                          padding: '10px 12px',
                          cursor: 'pointer',
                          borderBottom: '1px solid #eee',
                          transition: 'background-color 0.2s',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = '#f5f5f5';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'white';
                        }}
                        onClick={() => handleDealSelect(deal)}
                      >
                        <div style={{ fontWeight: 500, color: '#0f172a' }}>{deal.name}</div>
                        {deal.personId && (() => {
                          const person = personOptions.find(p => p.id === deal.personId);
                          return person ? (
                            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                              Person: {person.name}
                            </div>
                          ) : null;
                        })()}
                        {deal.organizationId && organizationLookup[deal.organizationId] && (
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                            Org: {organizationLookup[deal.organizationId]}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </label>

            <label className="am-field full">
              <span>People</span>
              <input
                className="am-input"
                placeholder="Person name"
                value={personInput}
                onChange={(e) => handlePersonInputChange(e.target.value)}
                disabled={!!dealData}
                readOnly={!!dealData}
              />
            </label>

            <label className="am-field full">
              <span>Organization</span>
              <div style={{ position: 'relative' }}>
                <input
                  className="am-input"
                  value={values.organization || ''}
                  onChange={(e) => {
                    const orgName = e.target.value;
                    update('organization', orgName);
                    // Try to find organizationId from organization name
                    if (orgName) {
                      const matchingOrg = organizations.find(
                        (org: Organization) => org.name?.toLowerCase() === orgName.toLowerCase()
                      );
                      if (matchingOrg?.id) {
                        setValues((prev) => ({ ...prev, organizationId: matchingOrg.id }));
                      } else {
                        setValues((prev) => ({ ...prev, organizationId: undefined }));
                      }
                    } else {
                      setValues((prev) => ({ ...prev, organizationId: undefined }));
                    }
                  }}
                  placeholder="Organization name"
                  disabled={!!dealData}
                  readOnly={!!dealData}
                  onFocus={() => setShowOrgSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowOrgSuggestions(false), 200)}
                />
                {showOrgSuggestions && filteredOrganizations.length > 0 && (
                  <div className="am-suggestions" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 1000, background: 'white', border: '1px solid #ccc', maxHeight: '200px', overflowY: 'auto' }}>
                    {filteredOrganizations.map((org: Organization) => (
                      <div
                        key={org.id}
                        className="am-suggestion-item"
                        style={{ padding: '8px', cursor: 'pointer', borderBottom: '1px solid #eee' }}
                        onClick={() => {
                          setValues((prev) => ({
                            ...prev,
                            organization: org.name || '',
                            organizationId: org.id,
                          }));
                          setShowOrgSuggestions(false);
                        }}
                      >
                        {org.name}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </label>
          </div>
        </div>

        <div className="am-footer">
          <button className="am-btn" onClick={onClose}>Cancel</button>
          <button
            className="am-btn primary"
            onClick={handleSave}
            style={!hasRequiredFields ? { opacity: 0.7 } : undefined}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );

  return modalContent ? createPortal(modalContent, document.body) : null;
}

