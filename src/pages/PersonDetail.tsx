import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { personsApi } from '../services/api';
import { organizationsApi } from '../services/organizations';
import { labelsApi } from '../services/labels';
import { activitiesApi, type Activity } from '../services/activities';
import { dealsApi } from '../services/deals';
import { usersApi } from '../services/users';
import { clearAuthSession } from '../utils/authToken';
import { addToRecentlyViewed } from '../utils/recentlyViewed';
import type { Person, PersonSummary, PersonRequest, PersonOwner, PersonSourceOption, FilterMeta } from '../types/person';
import type { Organization } from '../types/organization';
import type { Deal } from '../types/deal';
import type { Label } from '../types/label';
import type { User } from '../types/user';
import ActivityModal, { type ActivityFormValues } from '../components/ActivityModal';
import MergePersonModal from '../components/MergePersonModal';
import VenueAutocomplete from '../components/VenueAutocomplete';
import CityAutocomplete from '../components/CityAutocomplete';
import Loader from '../components/Loader';
import './PersonDetail.css';

type ActiveTab = 'Activity' | 'Meeting scheduler' | 'Call' | 'Send quote' | 'Send Contract' | 'Share Worklinks';

export default function PersonDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const toActivitiesCategoryParam = (a: Activity): string => {
    const t = (a.type || a.category || '').toString().toUpperCase();
    if (t === 'CALL') return 'Call';
    if (t === 'MEETING' || t === 'MEETING_SCHEDULER') return 'Meeting scheduler';
    return 'Activity';
  };

  // Format deal status for display
  const formatDealStatus = (status: string) => {
    if (status === 'IN_PROGRESS') {
      return 'Open';
    }
    return status;
  };

  // Helper function to format Instagram ID and create Instagram URL
  const getInstagramUrl = (instagramId: string | null | undefined): string | null => {
    if (!instagramId || !instagramId.trim()) return null;
    // Remove @ if present and trim whitespace
    const cleanedId = instagramId.replace(/^@/, '').trim();
    if (!cleanedId) return null;
    return `https://www.instagram.com/${cleanedId}/`;
  };
  const [summary, setSummary] = useState<PersonSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('Activity');
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [_filterMeta, setFilterMeta] = useState<FilterMeta | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [_owners, setOwners] = useState<PersonOwner[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [sources, setSources] = useState<PersonSourceOption[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<number | null>(null);

  // Collapsible sections state
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [weddingDetailsExpanded, setWeddingDetailsExpanded] = useState(true);
  const [organizationExpanded, setOrganizationExpanded] = useState(true);
  const [dealsExpanded, setDealsExpanded] = useState(true);
  const [_focusExpanded, _setFocusExpanded] = useState(true);
  const [historyExpanded, setHistoryExpanded] = useState(true);
  const [weddingDetailsMenuOpen, setWeddingDetailsMenuOpen] = useState(false);
  const [showOnlyFilledFields, setShowOnlyFilledFields] = useState(false);
  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [editingField, setEditingField] = useState<string | null>(null); // Keep for date pickers
  const [_weddingDatePickerOpen, _setWeddingDatePickerOpen] = useState(false);
  const [leadDatePickerOpen, setLeadDatePickerOpen] = useState(false);
  const [_weddingDateCalendarMonth, _setWeddingDateCalendarMonth] = useState(new Date());
  const [leadDateCalendarMonth, setLeadDateCalendarMonth] = useState(new Date());
  const [labelsDropdownOpen, setLabelsDropdownOpen] = useState(false);
  const [orgLabelsDropdownOpen, setOrgLabelsDropdownOpen] = useState(false);
  const [newLabelModalOpen, setNewLabelModalOpen] = useState(false);
  const [labelSearchQuery, setLabelSearchQuery] = useState('');
  const [orgLabelSearchQuery, setOrgLabelSearchQuery] = useState('');
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#FFC107');
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [duplicatePerson, setDuplicatePerson] = useState<Person | null>(null);
  const [pendingPayload, setPendingPayload] = useState<PersonRequest | null>(null);
  const [showDuplicateToast, setShowDuplicateToast] = useState(false);
  const [activityUserOptions, setActivityUserOptions] = useState<User[]>([]);

  // Form state
  const [formData, setFormData] = useState<PersonRequest & { 
    weddingDate?: string;
    weddingVenue?: string;
    weddingItinerary?: string;
    organizationAddress?: string;
    city?: string;
  }>({
    name: '',
    phone: '',
    email: '',
    instagramId: '',
    label: '',
    source: '',
    leadDate: '',
    weddingDate: '',
    weddingVenue: '',
    weddingItinerary: '',
    organizationAddress: '',
    city: '',
  });

  useEffect(() => {
    if (id) {
      loadPersonWithDetails(Number(id));
    }
  }, [id]);

  useEffect(() => {
    loadDropdownData();
  }, []);

  const loadDropdownData = async () => {
    try {
      const [meta, orgs, ownerOptions, labelOptions, usersResult] = await Promise.allSettled([
        personsApi.getFilters(),
        organizationsApi.list(),
        personsApi.listOwners(),
        labelsApi.list(),
        usersApi.list(),
      ]);
      
      // Handle each result individually to prevent one failure from breaking everything
      if (meta.status === 'fulfilled') {
        setFilterMeta(meta.value);
        // Use sourceOptions from filterMeta instead of calling deals API
        if (meta.value.sourceOptions) {
          setSources(meta.value.sourceOptions);
        }
      } else {
        console.error('Failed to load filter meta:', meta.reason);
      }
      
      if (orgs.status === 'fulfilled') {
        setOrganizations(orgs.value);
      } else {
        console.error('Failed to load organizations:', orgs.reason);
        setOrganizations([]);
      }
      
      if (ownerOptions.status === 'fulfilled') {
        setOwners(ownerOptions.value);
      } else {
        console.error('Failed to load owners:', ownerOptions.reason);
      }
      
      if (labelOptions.status === 'fulfilled') {
        setLabels(labelOptions.value);
      } else {
        console.error('Failed to load labels:', labelOptions.reason);
        setLabels([]);
      }

      if (usersResult.status === 'fulfilled') {
        const list = usersResult.value ?? [];
        const upper = (role: string | undefined) => (role || '').toUpperCase();
        const presalesRoles = new Set(['PRESALES', 'PRE_SALES', 'PRE-SALES']);
        setActivityUserOptions(
          list.filter((u) => {
            const r = upper(u.role);
            return r === 'SALES' || r === 'CATEGORY_MANAGER' || presalesRoles.has(r);
          }),
        );
      } else {
        console.error('Failed to load users for activity modal:', usersResult.reason);
        setActivityUserOptions([]);
      }
    } catch (error) {
      console.error('Failed to load dropdown data:', error);
      // Set empty arrays to prevent crashes
      setOrganizations([]);
      setLabels([]);
      setSources([]);
    }
  };

  // Load person with details, deals, and activities in a single API call
  const loadPersonWithDetails = async (personId: number) => {
    setLoading(true);
    setLoadingActivities(true);
    try {
      console.log('[loadPersonWithDetails] Loading person details for personId:', personId);
      const data = await personsApi.getWithDetails(personId);
      
      const person = data.person;
      
      // Set summary with person data (maintaining compatibility with existing code)
      setSummary({
        person: person,
        dealsCount: data.deals?.length || 0,
      });
      
      // Set deals from the response
      setDeals(data.deals || []);
      console.log('[loadPersonWithDetails] Loaded deals:', data.deals?.length || 0);
      
      // Set activities from the response
      const personActivities = (data.activities || []).filter(
        (activity) => activity.personId === personId
      );
      setActivities(personActivities);
      console.log('[loadPersonWithDetails] Loaded activities:', personActivities.length);
      
      // Add to recently viewed
      addToRecentlyViewed({
        type: 'person',
        id: person.id,
        title: person.name,
        subtitle: person.organization || person.email || person.phone || undefined,
      });
      
      // Pre-fill form with person data
      // Handle null values explicitly - if backend returns null, set to empty string in form
      setFormData({
        name: person.name || '',
        phone: person.phone ?? '', // Use nullish coalescing to handle null explicitly
        email: person.email ?? '',
        instagramId: person.instagramId ?? '',
        label: typeof person.label === 'string' ? person.label : '',
        source: person.source ?? '',
        leadDate: person.leadDate ? formatDateForInput(person.leadDate) : '',
        venue: person.venue ?? '',
        city: (person as any).city ?? '',
        eventDate: person.eventDate ? formatDateForInput(person.eventDate) : '',
        organizationId: person.organizationId ?? undefined,
        ownerId: person.ownerId ?? undefined,
        weddingDate: '', // Would come from extended person data if available
        weddingVenue: person.venue ?? '', // Use venue from person data
        weddingItinerary: '', // Would come from extended person data if available
        organizationAddress: '',
      });
      
      // Set selected label ID from person.label or person.labelId
      if (person.label && typeof person.label === 'object' && 'id' in person.label) {
        setSelectedLabelId(person.label.id);
      } else if (person.labelId) {
        setSelectedLabelId(person.labelId);
      } else {
        setSelectedLabelId(null);
      }
    } catch (error: any) {
      console.error('Failed to load person details:', error);
      if (error?.response?.status === 401 || error?.response?.status === 403) {
        clearAuthSession();
        navigate('/login', { replace: true });
        return;
      }
      if (error?.response?.status === 404) {
        setSummary(null);
        alert('Person not found');
        return;
      }
      // Set error state but don't crash the component
      setSummary(null);
      setDeals([]);
      setActivities([]);
      // Show error message to user
      alert(`Failed to load person: ${error?.response?.data?.message || error?.message || 'Unknown error'}`);
    } finally {
      setLoading(false);
      setLoadingActivities(false);
    }
  };

  const formatDateForInput = (dateStr: string): string => {
    // Convert dd/MM/yyyy or yyyy-MM-dd to yyyy-MM-dd
    if (dateStr.includes('/')) {
      const [d, m, y] = dateStr.split('/');
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
    return dateStr;
  };

  const formatDateDDMMYYYY = (date: Date): string => {
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const yyyy = date.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  const formatDateYYYYMMDD = (date: Date): string => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  // Removed loadPersonDeals and loadActivities - now using loadPersonWithDetails which loads everything in one call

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
    const dateStr = activity.createdAt || activity.date || activity.dueDate;
    if (isToday(dateStr)) return 'deal-activity-today';
    if (isPast(dateStr)) return 'deal-activity-past';
    return 'deal-activity-future';
  };

  // Get focus activities (not done)
  const getFocusActivities = useMemo(() => {
    return activities.filter((activity) => !activity.done);
  }, [activities]);

  // Get history activities (done)
  const getHistoryActivities = useMemo(() => {
    return activities.filter((activity) => activity.done);
  }, [activities]);

  // Mark activity as done and move to history (or undo and move back to focus)
  // Also open the ActivityModal when marking as done so a follow-up can be scheduled immediately
  const markActivityDone = async (activityId: number, done: boolean) => {
    try {
      await activitiesApi.markDone(activityId, done);
      // Reload person details to get updated activities
      if (id) {
        await loadPersonWithDetails(Number(id));
      }
      setOpenMenuId(null); // Close menu after action

      // When marking as done (not when undoing), open the schedule activity modal
      if (done) {
        setIsActivityModalOpen(true);
      }
    } catch (error) {
      console.error('Failed to update activity:', error);
      alert('Failed to update activity');
    }
  };

  // Delete activity
  const handleDeleteActivity = async (activityId: number) => {
    if (!confirm('Are you sure you want to delete this activity?')) {
      return;
    }
    try {
      await activitiesApi.delete(activityId);
      // Reload person details after deletion to get updated activities
      if (id) {
        await loadPersonWithDetails(Number(id));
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

  // Handle activity creation
  const handleCreateActivity = async (values: ActivityFormValues) => {
    try {
      const activityData: any = {
        subject: values.subject || '',
        category: values.category || 'ACTIVITY',
        type: values.type || null,
        priority: values.priority ? values.priority.toUpperCase() : null,
        personId: id ? Number(id) : null,
        dealId: values.dealId || null,
        organization: values.organization || null,
        assignedUser: values.assignedUser || null,
        assignedUserId: values.assignedUserId || null,
        date: values.date || null,
        dueDate: values.date || null,
      };

      await activitiesApi.create(activityData);
      setIsActivityModalOpen(false);
      
      // Reload person details (includes activities)
      if (id) {
        await loadPersonWithDetails(Number(id));
      }
    } catch (error) {
      console.error('Failed to create activity:', error);
      alert('Failed to create activity');
    }
  };

  const parseDateDDMMYYYY = (dateStr: string): Date | null => {
    if (!dateStr) return null;
    // Try DD/MM/YYYY format first
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/');
      if (parts.length === 3) {
        const [dd, mm, yyyy] = parts.map(Number);
        return new Date(yyyy, mm - 1, dd);
      }
    }
    // Try YYYY-MM-DD format (ISO)
    if (dateStr.includes('-')) {
      const date = new Date(dateStr);
      if (!isNaN(date.getTime())) {
        return date;
      }
    }
    return null;
  };

  const getDateForDisplay = (dateStr?: string | null): string => {
    if (!dateStr) return '';
    const date = parseDateDDMMYYYY(dateStr);
    if (!date) return dateStr;
    return formatDateDDMMYYYY(date);
  };

  const getCalendarDays = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const firstDayOfWeek = firstDay.getDay();
    const daysInMonth = lastDay.getDate();
    
    const days = [];
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      days.push(new Date(year, month - 1, prevMonthLastDay - i));
    }
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(new Date(year, month, i));
    }
    const remainingDays = 42 - days.length;
    for (let i = 1; i <= remainingDays; i++) {
      days.push(new Date(year, month + 1, i));
    }
    return days;
  };

  const isFieldFilled = (value: string | null | undefined): boolean => {
    return !!value && value.trim() !== '';
  };

  const shouldShowField = (value: string | null | undefined): boolean => {
    if (!showOnlyFilledFields) return true; // Show all fields
    return isFieldFilled(value); // Show only filled fields
  };

  const handleFieldChange = (field: keyof typeof formData, value: string | number | undefined) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleSave = async () => {
    if (!id || !formData.name.trim()) {
      alert('Name is required');
      return;
    }

    setSaving(true);
    try {
      // Helper to process field: if empty string, send empty string to clear the field
      // Some backends may require empty string instead of null to clear fields
      const processField = (value: string | undefined | null): string | undefined => {
        if (value === undefined) return undefined; // Field not in formData, don't include
        const trimmed = (value || '').trim();
        // Send empty string for clearing - backend should interpret this as clear
        // If backend doesn't accept empty string, it may need to be handled on backend side
        return trimmed === '' ? '' : trimmed;
      };
      
      // Helper for enum fields: convert empty strings to null (backend expects null/undefined, not empty string)
      const processEnumField = (value: string | undefined | null): string | null | undefined => {
        if (value === undefined) return undefined;
        const trimmed = (value || '').trim();
        return trimmed === '' ? null : trimmed; // Enum fields: send null to clear, not undefined
      };

      // Build payload - always include phone, email, instagramId, leadDate if they exist in formData
      // This ensures we can clear them by sending null
      const payload: PersonRequest = {
        name: formData.name.trim(),
        organizationId: formData.organizationId,
        ownerId: formData.ownerId,
      };

      // Always include phone field when editing - this allows us to clear it by sending empty string
      // The phone field should always exist in formData when editing a person
      const phoneValue = processField(formData.phone);
      if (phoneValue !== undefined) {
        payload.phone = phoneValue; // This will be empty string if cleared, or the trimmed value
        console.log(`Phone field in formData: "${formData.phone}", processed value:`, phoneValue, 'Type:', typeof phoneValue);
      } else {
        console.warn('Phone field is undefined in formData - this should not happen when editing');
      }
      
      // Same for other fields
      if (formData.hasOwnProperty('email')) {
        const emailValue = processField(formData.email);
        if (emailValue !== undefined) {
          payload.email = emailValue;
        }
      }
      
      if (formData.hasOwnProperty('instagramId')) {
        const instagramValue = processField(formData.instagramId);
        if (instagramValue !== undefined) {
          payload.instagramId = instagramValue;
        }
      }
      
      if (formData.hasOwnProperty('leadDate')) {
        const leadDateValue = processField(formData.leadDate);
        if (leadDateValue !== undefined) {
          payload.leadDate = leadDateValue;
        }
      }
      
      if (formData.hasOwnProperty('venue')) {
        const venueValue = processField(formData.venue);
        if (venueValue !== undefined) {
          payload.venue = venueValue;
        }
      }

      if (formData.hasOwnProperty('city')) {
        const cityValue = processField(formData.city);
        if (cityValue !== undefined) {
          (payload as any).city = cityValue;
        }
      }
      
      if (formData.hasOwnProperty('eventDate')) {
        const eventDateValue = processField(formData.eventDate);
        if (eventDateValue !== undefined) {
          payload.eventDate = eventDateValue;
        }
      }
      
      // Enum fields
      if (formData.hasOwnProperty('label')) {
        const labelValue = processEnumField(formData.label);
        if (labelValue !== undefined) {
          payload.label = labelValue;
        }
      }
      
      if (formData.hasOwnProperty('source')) {
        const sourceValue = processEnumField(formData.source);
        if (sourceValue !== undefined) {
          payload.source = sourceValue;
        }
      }

      // Include labelId for the new labels system
      payload.labelId = selectedLabelId || null;

      // Check if phone or Instagram ID is being added/changed
      const currentPerson = summary?.person;
      if (currentPerson) {
        const phoneChanged = payload.phone && payload.phone.trim() && payload.phone.trim() !== (currentPerson.phone || '');
        const instagramChanged = payload.instagramId && payload.instagramId.trim() && payload.instagramId.trim() !== (currentPerson.instagramId || '');
        
        if (phoneChanged || instagramChanged) {
          // Only check the field that actually changed to avoid false positives
          // If phone changed, only check phone. If Instagram changed, only check Instagram.
          const phoneToCheck = phoneChanged ? payload.phone?.trim() : undefined;
          const instagramToCheck = instagramChanged ? payload.instagramId?.trim() : undefined;
          
          if (phoneToCheck || instagramToCheck) {
            const duplicates = await personsApi.checkDuplicates(
              phoneToCheck,
              instagramToCheck,
              Number(id)
            );
            
            // Double-check: filter out current person and ensure we have a real duplicate
            const realDuplicates = duplicates.filter(p => p.id !== Number(id));
            
            if (realDuplicates.length > 0) {
              // Found a duplicate - show toast notification and merge modal
              const duplicate = realDuplicates[0];
              setDuplicatePerson(duplicate);
              setPendingPayload(payload);
              setShowDuplicateToast(true);
              setShowMergeModal(true);
              setSaving(false);
              return;
            } else if (duplicates.length > 0 && duplicates[0].id === Number(id)) {
              // Backend returned current person as duplicate - this is wrong, skip duplicate check
              console.warn('Backend returned current person as duplicate, skipping duplicate check');
            }
          }
        }
      }

      // Log payload for debugging
      console.log('=== SAVE DEBUG ===');
      console.log('FormData phone value:', formData.phone, 'Type:', typeof formData.phone);
      console.log('Full payload:', JSON.stringify(payload, null, 2));
      console.log('Phone in payload:', payload.phone, 'Type:', typeof payload.phone, 'Is null?', payload.phone === null);
      console.log('==================');
      
      const updatedPerson = await personsApi.update(Number(id), payload);
      
      // Log response for debugging
      console.log('=== RESPONSE DEBUG ===');
      console.log('Updated person response:', updatedPerson);
      console.log('Phone value in response:', updatedPerson?.phone, 'Type:', typeof updatedPerson?.phone);
      console.log('======================');
      
      // Check if venue was changed and update all associated deals
      // Reuse currentPerson variable that was already declared above
      const venueChanged = currentPerson && 
        payload.venue !== undefined && 
        payload.venue !== null &&
        payload.venue.trim() !== (currentPerson.venue || '').trim();
      
      if (venueChanged && deals.length > 0 && payload.venue) {
        const newVenue = payload.venue.trim();
        console.log(`[PersonDetail] Venue changed from "${currentPerson.venue}" to "${newVenue}". Updating ${deals.length} deal(s)...`);
        
        // Update all deals associated with this person
        try {
          const updatePromises = deals.map(async (deal) => {
            try {
              await dealsApi.update(deal.id, { venue: newVenue });
              console.log(`[PersonDetail] Updated venue for deal ${deal.id} (${deal.name})`);
            } catch (error) {
              console.error(`[PersonDetail] Failed to update venue for deal ${deal.id}:`, error);
              // Continue updating other deals even if one fails
            }
          });
          
          await Promise.allSettled(updatePromises);
          console.log(`[PersonDetail] Finished updating venues for ${deals.length} deal(s)`);
        } catch (error) {
          console.error('[PersonDetail] Error updating deals with new venue:', error);
          // Don't fail the person update if deal updates fail
        }
      }
      
      // Update form data immediately with the response to reflect cleared values
      // This ensures the UI reflects the cleared value even if reload shows old data
      if (updatedPerson) {
        setFormData(prev => ({
          ...prev,
          phone: updatedPerson.phone ?? '',
          email: updatedPerson.email ?? '',
          instagramId: updatedPerson.instagramId ?? '',
          label: updatedPerson.label ?? '',
          source: updatedPerson.source ?? '',
          leadDate: updatedPerson.leadDate ? formatDateForInput(updatedPerson.leadDate) : '',
          venue: updatedPerson.venue ?? '',
          eventDate: updatedPerson.eventDate ? formatDateForInput(updatedPerson.eventDate) : '',
        }));
        
        // Also update summary to reflect the changes immediately
        setSummary(prev => prev ? {
          ...prev,
          person: {
            ...prev.person,
            phone: updatedPerson.phone ?? null,
            email: updatedPerson.email ?? null,
            instagramId: updatedPerson.instagramId ?? null,
            label: updatedPerson.label ?? null,
            source: updatedPerson.source ?? null,
            leadDate: updatedPerson.leadDate ?? null,
            venue: updatedPerson.venue ?? null,
            eventDate: updatedPerson.eventDate ?? null,
          }
        } : null);
      }
      
      // Reload data after save to ensure consistency (with a small delay to ensure backend has processed)
      setTimeout(async () => {
        await loadPersonWithDetails(Number(id));
      }, 100);
      
      // Notify other pages (like Deals) that a person was updated
      // This triggers a refresh of persons list in Deals.tsx
      window.dispatchEvent(new CustomEvent('personUpdated', { detail: { personId: Number(id) } }));
      
      // Also set a flag in localStorage to trigger refresh in other tabs/pages
      localStorage.setItem('personUpdated', Date.now().toString());
      
      setShowSuccessToast(true);
    } catch (error: any) {
      console.error('Failed to save person:', error);
      
      // Check if backend returned duplicate person error
      const errorData = error?.response?.data;
      const errorMessage = errorData?.message || error?.message || '';
      
      // Check if this is a duplicate error with person data
      if (errorData?.data && errorData?.data?.id && 
          (errorMessage.toLowerCase().includes('already exists') || 
           errorMessage.toLowerCase().includes('duplicate'))) {
        // Backend detected duplicate and returned person data
        const duplicatePersonData = errorData.data;
        const duplicatePersonId = duplicatePersonData.id;
        
        // If the duplicate person ID matches the current person being edited,
        // it means backend returned the wrong person. We need to find the actual duplicate.
        if (duplicatePersonId === Number(id)) {
          // Backend returned the current person as duplicate - find the actual duplicate
          // Reconstruct payload from formData to determine which field changed
          const currentPerson = summary?.person;
          const phoneValue = formData.phone?.trim() || '';
          const instagramValue = formData.instagramId?.trim() || '';
          const phoneChanged = phoneValue && phoneValue !== (currentPerson?.phone || '');
          const instagramChanged = instagramValue && instagramValue !== (currentPerson?.instagramId || '');
          
          // Only check the field that actually changed to avoid false matches
          const phoneToCheck = phoneChanged ? phoneValue : undefined;
          const instagramToCheck = instagramChanged ? instagramValue : undefined;
          
          if (phoneToCheck || instagramToCheck) {
            try {
              const actualDuplicates = await personsApi.checkDuplicates(
                phoneToCheck,
                instagramToCheck,
                Number(id) // Exclude current person
              );
              
              // Filter out current person in case backend doesn't respect excludeId
              const filteredDuplicates = actualDuplicates.filter(p => p.id !== Number(id));
              
              if (filteredDuplicates.length > 0) {
                // Found the actual duplicate - reconstruct payload for merge
                const mergePayload: PersonRequest = {
                  name: formData.name.trim(),
                  phone: phoneValue || undefined,
                  instagramId: instagramValue || undefined,
                  email: formData.email?.trim() || undefined,
                  organizationId: formData.organizationId || undefined,
                  ownerId: formData.ownerId || undefined,
                  categoryId: selectedLabelId || undefined,
                  source: formData.source?.trim() || undefined,
                  venue: formData.venue?.trim() || undefined,
                  leadDate: formData.leadDate || undefined,
                  eventDate: formData.eventDate || undefined,
                };
                
                setDuplicatePerson(filteredDuplicates[0]);
                setPendingPayload(mergePayload);
                setShowDuplicateToast(true);
                setShowMergeModal(true);
                setSaving(false);
                return;
              } else {
                // No actual duplicate found - backend might have returned wrong person
                console.warn('Backend returned current person as duplicate, but no actual duplicate found');
                // Don't show merge modal if no real duplicate exists
                alert('No duplicate person found. You can proceed with the update.');
                setSaving(false);
                return;
              }
            } catch (checkError) {
              console.error('Error checking for actual duplicate:', checkError);
              // Fall through to use the backend's response
            }
          }
        }
        
        // Use the duplicate person from backend response
        // Normalize the person data (convert to Person type)
        const duplicate: Person = {
          id: duplicatePersonData.id,
          name: duplicatePersonData.name || '',
          phone: duplicatePersonData.phone || null,
          instagramId: duplicatePersonData.instagramId || null,
          email: duplicatePersonData.email || null,
          organizationId: duplicatePersonData.organizationId || null,
          organizationName: duplicatePersonData.organizationName || null,
          organization: duplicatePersonData.organizationName || null,
          ownerId: duplicatePersonData.ownerId || null,
          ownerDisplayName: duplicatePersonData.ownerDisplayName || null,
          manager: duplicatePersonData.ownerDisplayName || null,
          categoryId: duplicatePersonData.categoryId || null,
          categoryName: duplicatePersonData.categoryName || null,
          category: duplicatePersonData.categoryName || null,
          source: duplicatePersonData.source || null,
          venue: duplicatePersonData.venue || null,
          leadDate: duplicatePersonData.leadDate || null,
          eventDate: duplicatePersonData.eventDate || null,
          createdAt: duplicatePersonData.createdAt || null,
          updatedAt: duplicatePersonData.updatedAt || null,
        };
        
        // Only show merge modal if duplicate is different from current person
        if (duplicate.id !== Number(id)) {
          // Reconstruct payload from formData for merge
          const mergePayload: PersonRequest = {
            name: formData.name.trim(),
            phone: formData.phone?.trim() || undefined,
            instagramId: formData.instagramId?.trim() || undefined,
            email: formData.email?.trim() || undefined,
            organizationId: formData.organizationId || undefined,
            ownerId: formData.ownerId || undefined,
            categoryId: selectedLabelId || undefined,
            source: formData.source?.trim() || undefined,
            venue: formData.venue?.trim() || undefined,
            leadDate: formData.leadDate || undefined,
            eventDate: formData.eventDate || undefined,
          };
          
          setDuplicatePerson(duplicate);
          setPendingPayload(mergePayload);
          setShowDuplicateToast(true);
          setShowMergeModal(true);
          setSaving(false);
          return;
        }
      }
      
      // Not a duplicate error, show regular error message
      alert(`Failed to save: ${errorMessage || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (id) {
      loadPersonWithDetails(Number(id));
    }
  };

  const handleMerge = async (_targetId: number, _duplicateId: number, keepExisting: boolean) => {
    if (!pendingPayload || !id) return;
    
    setSaving(true);
    try {
      if (keepExisting) {
        // Keep current person (being edited), merge new data into it
        // First merge the duplicate person into current person to get all associated data
        // (deals, activities, etc. from the duplicate person)
        if (duplicatePerson && duplicatePerson.id !== Number(id)) {
          await personsApi.merge(Number(id), [duplicatePerson.id]);
        }
        // Then update current person with new data (after merge, no duplicate conflict)
        await personsApi.update(Number(id), pendingPayload);
      } else {
        // Keep new person data - merge current person into duplicate first, then update duplicate with new data
        // We merge first to avoid duplicate conflicts when updating
        if (duplicatePerson) {
          // First merge current person (being edited) into the duplicate person
          if (duplicatePerson.id !== Number(id)) {
            await personsApi.merge(duplicatePerson.id, [Number(id)]);
          }
          
          // Then update duplicate person with the new data from pendingPayload
          // (After merge, updating with the same phone/Instagram won't conflict)
          await personsApi.update(duplicatePerson.id, pendingPayload);
          
          // Navigate to the duplicate person's page (now updated with new data)
          navigate(`/persons/${duplicatePerson.id}`);
          return;
        } else {
          throw new Error('Duplicate person not found');
        }
      }
      
      // Close merge modal and refresh
      setShowMergeModal(false);
      setShowDuplicateToast(false);
      setDuplicatePerson(null);
      setPendingPayload(null);
      
      // Reload person data
      await loadPersonWithDetails(Number(id));
      
      setShowSuccessToast(true);
    } catch (err: any) {
      throw err; // Let MergePersonModal handle the error
    } finally {
      setSaving(false);
    }
  };

  const handleMergeModalClose = () => {
    setShowMergeModal(false);
    setShowDuplicateToast(false);
    setDuplicatePerson(null);
    setPendingPayload(null);
    setSaving(false);
  };

  const getDuplicateMessage = () => {
    if (!duplicatePerson || !pendingPayload) return '';
    
    if (pendingPayload.phone && pendingPayload.instagramId && 
        duplicatePerson.phone && duplicatePerson.instagramId) {
      return `Bride already exists with phone number ${pendingPayload.phone} and Instagram ID ${pendingPayload.instagramId}. Please merge both brides.`;
    } else if (pendingPayload.phone && duplicatePerson.phone) {
      return `Bride already exists with phone number ${pendingPayload.phone}. Please merge both brides.`;
    } else if (pendingPayload.instagramId && duplicatePerson.instagramId) {
      return `Bride already exists with Instagram ID ${pendingPayload.instagramId}. Please merge both brides.`;
    }
    return 'Bride already exists. Please merge both brides.';
  };

  if (loading) {
    return <Loader message="Loading person details..." size="large" />;
  }

  if (!summary) {
    return <div className="person-detail-error">Person not found</div>;
  }

  const { person: _person } = summary;
  const selectedOrganization = organizations.find(org => org.id === formData.organizationId);

  const labelColors = [
    '#2196F3', // Blue
    '#ec4899', // Mint green
    '#FFC107', // Yellow
    '#F44336', // Red
    '#9C27B0', // Purple
    '#9E9E9E', // Light gray
    '#795548', // Brown
    '#FF9800', // Orange
    '#424242', // Dark gray
    '#E91E63', // Pink
  ];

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
      setSelectedLabelId(createdLabel.id);
    } catch (error) {
      console.error('Failed to create label:', error);
      alert('Failed to create label');
    }
  };


  const getSelectedLabel = (): Label | null => {
    return labels.find(l => l.id === selectedLabelId) || null;
  };


  // Navigate to deal creation page with person data
  const handleCreateDeal = () => {
    if (!id || !summary?.person) {
      alert('Person information not available');
      return;
    }

    // Navigate to deals page with state to open modal and pre-fill person name
    navigate('/deals', {
      state: {
        openModal: true,
        personName: summary.person.name,
      },
    });
  };

  // Early return if no ID
  if (!id) {
    return (
      <div className="person-detail-container">
        <div style={{ padding: '20px', textAlign: 'center' }}>
          <p>No person ID provided</p>
          <button onClick={() => navigate('/persons')}>Go back to Persons</button>
        </div>
      </div>
    );
  }

  return (
    <div className="person-detail-container">
      {/* Top Header Bar - Full Width */}
      <div className="person-detail-header-bar">
        <div className="person-header-left">
          <div className="person-header-icon">👤</div>
          <input
            type="text"
            className="person-header-name-input"
            value={formData.name}
            onChange={(e) => handleFieldChange('name', e.target.value)}
            placeholder="Full Name"
          />
        </div>
        <div className="person-header-right">
          <div className="person-deal-button-container">
            <button 
              className="person-deal-button"
              onClick={handleCreateDeal}
              disabled={!id || !summary?.person}
              title="Convert this person to a deal"
            >
              + Deal
              <span>▼</span>
            </button>
          </div>
          <button className="person-close-button" onClick={() => navigate('/persons')}>
            ×
          </button>
        </div>
      </div>

      {/* Toast Notification for Success */}
      {showSuccessToast && createPortal(
        <div className="person-detail-toast-overlay" onClick={() => setShowSuccessToast(false)}>
          <div className="person-detail-toast person-detail-toast-success" onClick={(e) => e.stopPropagation()}>
            <div className="person-detail-toast-icon-wrapper">
              <svg className="person-detail-toast-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M20 6L9 17l-5-5" stroke="#ec4899" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="12" cy="12" r="10" stroke="#ec4899" strokeWidth="2" fill="none"/>
              </svg>
            </div>
            <div className="person-detail-toast-content">
              <div className="person-detail-toast-message">Person updated successfully!</div>
            </div>
            <div className="person-detail-toast-actions">
              <button 
                className="person-detail-toast-ok-btn" 
                onClick={() => setShowSuccessToast(false)}
              >
                OK
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Main Content - Two Halves */}
      <div className="person-detail-main">
        {/* Left Sidebar */}
        <div className="person-detail-left">

        {/* Summary Section */}
        <div className="person-section">
          <div className="person-section-header">
            <span 
              className="person-section-title"
              onClick={() => setSummaryExpanded(!summaryExpanded)}
            >
              {summaryExpanded ? '▼' : '▶'} Summary
            </span>
          </div>
          {summaryExpanded && (
            <div className="person-section-content">
              <div className="person-field-row">
                <div className="person-labels-container">
                  {/* Display selected label */}
                  {getSelectedLabel() && (
                    <div style={{ marginBottom: '8px' }}>
                      <span
                        className="person-label-badge"
                        style={{
                          backgroundColor: (getSelectedLabel()?.color || '#1976d2') + '20',
                          color: getSelectedLabel()?.color || '#1976d2',
                          padding: '2px 8px',
                          borderRadius: '12px',
                          fontSize: '12px',
                          fontWeight: 500,
                          border: `1px solid ${getSelectedLabel()?.color || '#1976d2'}`,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        {getSelectedLabel()?.name}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLabelId(null);
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            padding: '0 2px',
                            fontSize: '14px',
                            color: getSelectedLabel()?.color || '#1976d2',
                            lineHeight: 1,
                          }}
                        >
                          ×
                        </button>
                      </span>
                    </div>
                  )}
                  <button 
                    className="person-add-button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLabelsDropdownOpen(!labelsDropdownOpen);
                    }}
                  >
                    <span>🏷️</span> {selectedLabelId ? 'Change label' : 'Add label'}
                  </button>
                  {labelsDropdownOpen && (
                    <>
                      <div 
                        className="person-labels-overlay"
                        onClick={() => setLabelsDropdownOpen(false)}
                      />
                      <div className="person-labels-dropdown">
                        <div className="person-labels-search">
                          <span className="person-labels-search-icon">🔍</span>
                          <input
                            type="text"
                            placeholder="Search for labels"
                            value={labelSearchQuery}
                            onChange={(e) => setLabelSearchQuery(e.target.value)}
                            className="person-labels-search-input"
                          />
                        </div>
                        <div className="person-labels-list">
                          {labels
                            .filter(label => 
                              label.name.toLowerCase().includes(labelSearchQuery.toLowerCase())
                            )
                            .map((label) => {
                              const isSelected = selectedLabelId === label.id;
                              return (
                                <div
                                  key={label.id}
                                  className={`person-label-item ${isSelected ? 'selected' : ''}`}
                                  style={{ 
                                    backgroundColor: label.color || '#1976d2',
                                    opacity: isSelected ? 1 : 0.7,
                                    border: isSelected ? '2px solid #fff' : 'none',
                                    boxShadow: isSelected ? '0 0 0 2px ' + (label.color || '#1976d2') : 'none',
                                  }}
                                  onClick={() => {
                                    setSelectedLabelId(isSelected ? null : label.id);
                                    setLabelsDropdownOpen(false);
                                  }}
                                >
                                  {isSelected && <span style={{ marginRight: '4px' }}>✓</span>}
                                  {label.name}
                                </div>
                              );
                            })}
                        </div>
                        <button
                          className="person-add-label-button"
                          onClick={() => {
                            setLabelsDropdownOpen(false);
                            setNewLabelModalOpen(true);
                          }}
                        >
                          <span>+</span> Create new label
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
              <div className="person-field-row">
                {editingField === 'email' ? (
                  <input
                    type="email"
                    className="person-field-input"
                    value={formData.email || ''}
                    onChange={(e) => handleFieldChange('email', e.target.value)}
                    placeholder="Email"
                    onBlur={() => {
                      void handleSave();
                      setEditingField(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                      if (e.key === 'Escape') {
                        setFormData(prev => ({ ...prev, email: summary?.person?.email ?? '' }));
                        setEditingField(null);
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    autoFocus
                  />
                ) : (
                  <div
                    className="person-field-display person-field-display-clickable"
                    onClick={() => setEditingField('email')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditingField('email'); } }}
                  >
                    <span className="person-field-icon">✉️</span>
                    {formData.email ? (
                      <span className="person-field-value">{formData.email}</span>
                    ) : (
                      <span className="person-field-placeholder">No email</span>
                    )}
                  </div>
                )}
              </div>
              <div className="person-field-row">
                {editingField === 'phone' ? (
                  <input
                    type="tel"
                    className="person-field-input"
                    value={formData.phone || ''}
                    onChange={(e) => handleFieldChange('phone', e.target.value)}
                    placeholder="Phone number"
                    onBlur={() => {
                      void handleSave();
                      setEditingField(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        (e.target as HTMLInputElement).blur();
                      }
                      if (e.key === 'Escape') {
                        setFormData(prev => ({ ...prev, phone: summary?.person?.phone ?? '' }));
                        setEditingField(null);
                        (e.target as HTMLInputElement).blur();
                      }
                    }}
                    autoFocus
                  />
                ) : (
                  <div
                    className="person-field-display person-field-display-clickable"
                    onClick={() => setEditingField('phone')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setEditingField('phone'); } }}
                  >
                    <span className="person-field-icon">📞</span>
                    {formData.phone ? (
                      <span className="person-field-value">{formData.phone}</span>
                    ) : (
                      <span className="person-field-placeholder">No phone</span>
                    )}
                  </div>
                )}
              </div>
              <div className="person-field-row">
                {selectedOrganization ? (
                  <div className="person-field-display">
                    <span className="person-field-icon">+</span>
                    <span className="person-field-value">{selectedOrganization.name}</span>
                  </div>
                ) : (
                  <div className="person-field-display">
                    <span className="person-field-icon">+</span>
                    <span className="person-field-placeholder">No organization</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Wedding Details Section */}
        <div className="person-section">
          <div className="person-section-header">
            <span 
              className="person-section-title"
              onClick={() => setWeddingDetailsExpanded(!weddingDetailsExpanded)}
            >
              {weddingDetailsExpanded ? '▼' : '▶'} Wedding Details
            </span>
            <div className="person-section-actions">
              <div className="person-section-menu-container">
                <span 
                  className="person-section-icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    setWeddingDetailsMenuOpen(!weddingDetailsMenuOpen);
                  }}
                >
                  ☰
                </span>
                {weddingDetailsMenuOpen && (
                  <>
                    <div 
                      className="person-section-menu-overlay"
                      onClick={() => setWeddingDetailsMenuOpen(false)}
                    />
                    <div className="person-section-menu">
                      <div 
                        className="person-section-menu-item"
                        onClick={() => {
                          setShowOnlyFilledFields(false);
                          setWeddingDetailsMenuOpen(false);
                        }}
                        title="Show all fields"
                      >
                        Show all fields
                      </div>
                      <div 
                        className="person-section-menu-item"
                        onClick={() => {
                          setShowOnlyFilledFields(true);
                          setWeddingDetailsMenuOpen(false);
                        }}
                        title="Show only filled fields"
                      >
                        Show only filled fields
                      </div>
                    </div>
                  </>
                )}
              </div>
              {editingSection !== 'weddingDetails' ? (
                <button
                  type="button"
                  className="person-section-edit-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingSection('weddingDetails');
                  }}
                  title="Edit wedding details"
                >
                  ✏️ Edit
                </button>
              ) : (
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="person-section-save-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingSection(null);
                      void handleSave();
                    }}
                    title="Save changes"
                  >
                    ✓ Save
                  </button>
                  <button
                    type="button"
                    className="person-section-cancel-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingSection(null);
                      handleCancel();
                    }}
                    title="Cancel editing"
                  >
                    ✕ Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
          {weddingDetailsExpanded && (
            <div className="person-section-content">
              {(shouldShowField(formData.name) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Person name</label>
                  {editingSection === 'weddingDetails' ? (
                    <input
                      type="text"
                      className="person-field-input"
                      value={formData.name || ''}
                      onChange={(e) => handleFieldChange('name', e.target.value)}
                      placeholder="Person name"
                    />
                  ) : (
                    <span className="person-field-value">
                      {formData.name || ''}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.weddingDate) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Wedding Date only</label>
                  {editingSection === 'weddingDetails' ? (
                    <input
                      type="date"
                      className="person-field-input"
                      value={formData.weddingDate ? (() => {
                        const parsed = parseDateDDMMYYYY(formData.weddingDate);
                        return parsed ? formatDateYYYYMMDD(parsed) : '';
                      })() : ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          const date = new Date(e.target.value);
                          handleFieldChange('weddingDate', formatDateYYYYMMDD(date));
                        } else {
                          handleFieldChange('weddingDate', undefined);
                        }
                      }}
                      placeholder="Wedding date"
                    />
                  ) : (
                    <span className="person-field-value">
                      {getDateForDisplay(formData.weddingDate) || ''}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.venue) || !showOnlyFilledFields) && (
                <div className="person-field-row" style={{ position: 'relative', zIndex: 'auto' }}>
                  <label className="person-field-label">Venue</label>
                  {editingSection === 'weddingDetails' ? (
                    <div style={{ width: '100%', position: 'relative' }}>
                      <VenueAutocomplete
                        value={formData.venue || ''}
                        onChange={(value) => handleFieldChange('venue', value)}
                        placeholder="Search for a venue..."
                        className="person-venue-autocomplete"
                      />
                    </div>
                  ) : (
                    <span className="person-field-value">
                      {formData.venue || ''}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.city) || !showOnlyFilledFields) && (
                <div className="person-field-row" style={{ position: 'relative', zIndex: 'auto' }}>
                  <label className="person-field-label">City</label>
                  {editingSection === 'weddingDetails' ? (
                    <div style={{ width: '100%', position: 'relative' }}>
                      <CityAutocomplete
                        value={formData.city || ''}
                        onChange={(value) => handleFieldChange('city', value)}
                        onSelect={(city) => handleFieldChange('city', city)}
                        placeholder="Select a city"
                        showAllOnFocus
                        className="person-field-input"
                      />
                    </div>
                  ) : (
                    <span className="person-field-value">
                      {formData.city || ''}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.eventDate) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Event Date</label>
                  {editingSection === 'weddingDetails' ? (
                    <input
                      type="date"
                      className="person-field-input"
                      value={formData.eventDate ? (() => {
                        const parsed = parseDateDDMMYYYY(formData.eventDate);
                        return parsed ? formatDateYYYYMMDD(parsed) : '';
                      })() : ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          const date = new Date(e.target.value);
                          handleFieldChange('eventDate', formatDateYYYYMMDD(date));
                        } else {
                          handleFieldChange('eventDate', undefined);
                        }
                      }}
                      placeholder="Event date"
                    />
                  ) : (
                    <span className="person-field-value">
                      {getDateForDisplay(formData.eventDate) || ''}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.weddingItinerary) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Wedding Itinerary</label>
                  {editingSection === 'weddingDetails' ? (
                    <input
                      type="text"
                      className="person-field-input"
                      value={formData.weddingItinerary || ''}
                      onChange={(e) => handleFieldChange('weddingItinerary', e.target.value)}
                      placeholder="Wedding itinerary"
                    />
                  ) : (
                    <span className="person-field-value">
                      {formData.weddingItinerary || ''}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.instagramId) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Instagram ID</label>
                  <div className="person-field-input-wrapper">
                    {editingField === 'instagramId' ? (
                      <input
                        type="text"
                        className="person-field-input"
                        value={formData.instagramId || ''}
                        onChange={(e) => handleFieldChange('instagramId', e.target.value)}
                        onBlur={() => setEditingField(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            setEditingField(null);
                          }
                        }}
                        autoFocus
                      />
                    ) : (
                      <>
                        {formData.instagramId ? (
                          <a
                            href={getInstagramUrl(formData.instagramId) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="person-field-value"
                            style={{ color: '#1976d2', textDecoration: 'underline', cursor: 'pointer' }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {formData.instagramId}
                          </a>
                        ) : (
                          <span className="person-field-value">
                            {formData.instagramId || ''}
                          </span>
                        )}
                        <button
                          type="button"
                          className="person-field-edit-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingField('instagramId');
                          }}
                          title="Edit Instagram ID"
                        >
                          ✏️
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
              {(shouldShowField(formData.source) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Person Source</label>
                  {editingSection === 'weddingDetails' ? (
                    <select
                      className="person-field-input"
                      value={formData.source || ''}
                      onChange={(e) => handleFieldChange('source', e.target.value)}
                    >
                      <option value="">Select Source</option>
                      {sources.map((option) => (
                        <option key={option.code} value={option.code}>{option.label}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="person-field-value">
                      {formData.source ? (
                        <span className="person-source-badge">{sources.find(s => s.code === formData.source)?.label || formData.source}</span>
                      ) : (
                        ''
                      )}
                    </span>
                  )}
                </div>
              )}
              {(shouldShowField(formData.leadDate) || !showOnlyFilledFields) && (
                <div className="person-field-row">
                  <label className="person-field-label">Lead Date</label>
                  {editingSection === 'weddingDetails' && (editingField === 'leadDate' || leadDatePickerOpen) ? (
                    <div className="person-date-input-container">
                      <input
                        type="text"
                        className="person-field-input"
                        placeholder="dd/mm/yyyy"
                        value={getDateForDisplay(formData.leadDate)}
                        onChange={(e) => {
                          const parsed = parseDateDDMMYYYY(e.target.value);
                          if (parsed) {
                            handleFieldChange('leadDate', formatDateYYYYMMDD(parsed));
                            setLeadDateCalendarMonth(parsed);
                          }
                        }}
                        onFocus={() => setLeadDatePickerOpen(true)}
                        autoFocus
                      />
                      {leadDatePickerOpen && (
                        <>
                          <div 
                            className="person-date-picker-overlay"
                            onClick={() => {
                              setLeadDatePickerOpen(false);
                              setEditingField(null);
                            }}
                          />
                          <div className="person-date-picker">
                            <div className="person-date-picker-header">
                              <button
                                type="button"
                                onClick={() => {
                                  const prev = new Date(leadDateCalendarMonth);
                                  prev.setMonth(prev.getMonth() - 1);
                                  setLeadDateCalendarMonth(prev);
                                }}
                                className="person-date-picker-nav"
                              >
                                ▲
                              </button>
                              <div className="person-date-picker-month">
                                {leadDateCalendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                                <span className="person-date-picker-dropdown">▼</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = new Date(leadDateCalendarMonth);
                                  next.setMonth(next.getMonth() + 1);
                                  setLeadDateCalendarMonth(next);
                                }}
                                className="person-date-picker-nav"
                              >
                                ▼
                              </button>
                            </div>
                            <div className="person-date-picker-weekdays">
                              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, idx) => (
                                <div key={idx} className="person-date-picker-weekday">{day}</div>
                              ))}
                            </div>
                            <div className="person-date-picker-days">
                              {getCalendarDays(leadDateCalendarMonth).map((day, idx) => {
                                const isCurrentMonth = day.getMonth() === leadDateCalendarMonth.getMonth();
                                const isSelected = formData.leadDate && formatDateYYYYMMDD(day) === formData.leadDate;
                                const isToday = formatDateYYYYMMDD(day) === formatDateYYYYMMDD(new Date());
                                return (
                                  <div
                                    key={idx}
                                    className={`person-date-picker-day ${isCurrentMonth ? '' : 'other-month'} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                                    onClick={() => {
                                      handleFieldChange('leadDate', formatDateYYYYMMDD(day));
                                      setLeadDatePickerOpen(false);
                                      setEditingField(null);
                                    }}
                                  >
                                    {day.getDate()}
                                  </div>
                                );
                              })}
                            </div>
                            <div className="person-date-picker-footer">
                              <button
                                type="button"
                                onClick={() => {
                                  handleFieldChange('leadDate', undefined);
                                  setLeadDatePickerOpen(false);
                                  setEditingField(null);
                                }}
                                className="person-date-picker-clear"
                              >
                                Clear
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const today = new Date();
                                  handleFieldChange('leadDate', formatDateYYYYMMDD(today));
                                  setLeadDateCalendarMonth(today);
                                  setLeadDatePickerOpen(false);
                                  setEditingField(null);
                                }}
                                className="person-date-picker-today"
                              >
                                Today
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  ) : editingSection === 'weddingDetails' ? (
                    <input
                      type="date"
                      className="person-field-input"
                      value={formData.leadDate ? formatDateYYYYMMDD(parseDateDDMMYYYY(formData.leadDate) || new Date()) : ''}
                      onChange={(e) => {
                        if (e.target.value) {
                          const date = new Date(e.target.value);
                          handleFieldChange('leadDate', formatDateYYYYMMDD(date));
                        } else {
                          handleFieldChange('leadDate', undefined);
                        }
                      }}
                      placeholder="Lead date"
                    />
                  ) : (
                    <span className="person-field-value">
                      {getDateForDisplay(formData.leadDate) || ''}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
            </div>

        {/* Organization Section */}
        <div className="person-section">
          <div className="person-section-header" onClick={() => setOrganizationExpanded(!organizationExpanded)}>
            <span className="person-section-title">
              {organizationExpanded ? '▼' : '▶'} Organization
            </span>
          </div>
          {organizationExpanded && (
            <div className="person-section-content">
              <div className="person-field-row">
                <span className="person-field-icon">🏢</span>
                <span className="person-field-value">
                  {selectedOrganization?.name || 'No organization'}
                </span>
            </div>
              <div className="person-field-row">
                <label className="person-field-label">Address</label>
                <span className="person-field-value">
                  {formData.organizationAddress || ''}
                </span>
            </div>
              <div className="person-field-row">
                <label className="person-field-label">Labels</label>
                <div className="person-labels-container">
                  {editingField === 'orgLabel' || orgLabelsDropdownOpen ? (
                    <div className="person-field-input person-label-select" style={{ borderColor: orgLabelsDropdownOpen ? '#ec4899' : '#ddd' }}>
                      {selectedLabelId ? (
                        <span className="person-label-badge" style={{ backgroundColor: labels.find(l => l.id === selectedLabelId)?.color || '#1976d2' }}>
                          {labels.find(l => l.id === selectedLabelId)?.name || 'Label'}
                        </span>
                      ) : (
                        <span className="person-label-placeholder">Select label...</span>
                      )}
                      <span className="person-label-chevron">▼</span>
                    </div>
                  ) : (
                    <div 
                      className="person-field-input person-label-select person-field-clickable"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOrgLabelsDropdownOpen(true);
                      }}
                    >
                      {selectedLabelId ? (
                        <span className="person-label-badge" style={{ backgroundColor: labels.find(l => l.id === selectedLabelId)?.color || '#1976d2' }}>
                          {labels.find(l => l.id === selectedLabelId)?.name || 'Label'}
                        </span>
                      ) : (
                        <span className="person-label-placeholder">Select label...</span>
                      )}
                      <span className="person-label-chevron">▼</span>
                    </div>
                  )}
                  {orgLabelsDropdownOpen && (
                    <>
                      <div 
                        className="person-labels-overlay"
                        onClick={() => setOrgLabelsDropdownOpen(false)}
                      />
                      <div className="person-labels-dropdown">
                        <div className="person-labels-search">
                          <span className="person-labels-search-icon">🔍</span>
                          <input
                            type="text"
                            placeholder="Search for labels"
                            value={orgLabelSearchQuery}
                            onChange={(e) => setOrgLabelSearchQuery(e.target.value)}
                            className="person-labels-search-input"
                          />
                        </div>
                        <div className="person-labels-list">
                          {[
                            { code: 'CUSTOMER', label: 'CUSTOMER', color: '#ec4899' },
                            { code: 'HOT_LEAD', label: 'HOT LEAD', color: '#F44336' },
                            { code: 'WARM_LEAD', label: 'WARM LEAD', color: '#FFC107' },
                            { code: 'COLD_LEAD', label: 'COLD LEAD', color: '#2196F3' },
                            { code: 'NO_RESPONSE', label: 'NO RESPONSE', color: '#9C27B0' },
                            { code: 'PLANNER', label: 'PLANNER', color: '#FF9800' },
                            { code: 'WEDDING', label: 'WEDDING', color: '#9E9E9E' },
                            { code: 'PRE_WEDDING', label: 'PRE WEDDING', color: '#E91E63' },
                          ]
                            .filter(label => 
                              label.label.toLowerCase().includes(orgLabelSearchQuery.toLowerCase())
                            )
                            .map((label) => (
                              <div
                                key={label.code}
                                className="person-label-item"
                                style={{ backgroundColor: label.color }}
                                onClick={() => {
                                  handleFieldChange('label', label.code);
                                  setOrgLabelsDropdownOpen(false);
                                  setOrgLabelSearchQuery('');
                                }}
                              >
                                {label.label}
                              </div>
                            ))}
                        </div>
                        <button
                          className="person-add-label-button"
                          onClick={() => {
                            setOrgLabelsDropdownOpen(false);
                            setNewLabelModalOpen(true);
                          }}
                        >
                          <span>+</span> Add label
                        </button>
                      </div>
                    </>
                  )}
                </div>
            </div>
            </div>
          )}
          </div>

        {/* Deals Section */}
        <div className="person-section">
          <div className="person-section-header" onClick={() => setDealsExpanded(!dealsExpanded)}>
            <span className="person-section-title">
              {dealsExpanded ? '▼' : '▶'} Deals {deals.length > 0 && `(${deals.length})`}
            </span>
          </div>
          {dealsExpanded && (
            <div className="person-section-content">
              {deals.length === 0 ? (
                <div className="person-empty-state">
                  <p>No deals associated with this person.</p>
                </div>
              ) : (
                <div className="person-deals-list">
                  {deals.map((deal) => (
                    <div 
                      key={deal.id} 
                      className="person-deal-item"
                      onClick={() => navigate(`/deals/${deal.id}`)}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="person-deal-item-header">
                        <span className="person-deal-name">{deal.name || 'Unnamed Deal'}</span>
                        {deal.status && (
                          <span className={`person-deal-status person-deal-status-${deal.status.toLowerCase()}`}>
                            {formatDealStatus(deal.status)}
                          </span>
                        )}
                      </div>
                      {deal.organizationId && (() => {
                        const org = organizations.find(o => o.id === deal.organizationId);
                        return org ? (
                          <div className="person-deal-org">
                            <span className="person-deal-org-icon">🏢</span>
                            <span>{org.name}</span>
                          </div>
                        ) : null;
                      })()}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        </div>

        {/* Right Main Content */}
        <div className="person-detail-right">
          {/* Tabs */}
        <div className="person-tabs">
          {(['Activity', 'Meeting scheduler', 'Call', 'Send quote', 'Send Contract', 'Share Worklinks'] as ActiveTab[]).map(tab => (
            <button
              key={tab}
              className={`person-tab ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Activity Input Area */}
        <div className="person-activity-input-area">
          <div 
            className="person-activity-placeholder"
            onClick={() => setIsActivityModalOpen(true)}
          >
            Click here to add an activity...
          </div>
        </div>

        {/* Focus Section */}
        <div className="person-focus-section">
          <div className="person-focus-header">
            <span className="person-focus-title">Focus ✓</span>
            <label className="person-expand-checkbox">
              <input type="checkbox" />
              Expand all items
            </label>
          </div>
          <div className="person-focus-content">
            {loadingActivities ? (
              <div>Loading activities...</div>
            ) : getFocusActivities.length === 0 ? (
              <div>No focus items yet. Scheduled activities, pinned notes, email drafts and scheduled emails will appear here.</div>
            ) : (
              <div className="deal-activity-list">
                {getFocusActivities.map((activity) => {
                  const activityDeal = deals.find(d => d.id === activity.dealId);
                  const activityOrg = activityDeal?.organizationId 
                    ? organizations.find(o => o.id === activityDeal.organizationId)
                    : null;
                  
                  return (
                    <div
                      key={activity.id}
                      className={`deal-activity-item ${getActivityColorClass(activity)}`}
                      onClick={() =>
                        navigate(
                          `/activities?activityId=${activity.id}&category=${encodeURIComponent(toActivitiesCategoryParam(activity))}`,
                        )
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigate(
                            `/activities?activityId=${activity.id}&category=${encodeURIComponent(toActivitiesCategoryParam(activity))}`,
                          );
                        }
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <div className="deal-activity-checkbox">
                        <input
                          type="checkbox"
                          checked={activity.done}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => markActivityDone(activity.id, e.target.checked)}
                        />
                      </div>
                      <div className="deal-activity-content">
                        <div className="deal-activity-subject">{activity.subject}</div>
                        <div className="deal-activity-meta">
                          <span className="deal-activity-date">
                            {formatActivityDate(activity.createdAt || activity.date || activity.dueDate)}
                          </span>
                          {summary?.person?.name && (
                            <>
                              <span className="deal-activity-separator">·</span>
                              <span className="deal-activity-person">
                                <span className="deal-activity-person-icon">👤</span>
                                {summary.person.name}
                              </span>
                            </>
                          )}
                          {activityDeal?.name && (
                            <>
                              <span className="deal-activity-separator">·</span>
                              <span className="deal-activity-deal">
                                <span className="deal-activity-deal-icon">₹</span>
                                {activityDeal.name}
                              </span>
                            </>
                          )}
                          {activityOrg?.name && (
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
                                {activityOrg.name}
                              </span>
                            </>
                          )}
                        </div>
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
                                markActivityDone(activity.id, !activity.done);
                              }}
                            >
                              {activity.done ? 'Mark as undone' : 'Mark as done'}
                            </div>
                            <div 
                              className="deal-activity-menu-item"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteActivity(activity.id);
                              }}
                            >
                              Delete
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <button 
            className="person-schedule-button"
            onClick={() => setIsActivityModalOpen(true)}
          >
            + Schedule an activity
          </button>
        </div>

        {/* History Section */}
        <div className="person-history-section">
          <div className="person-history-header" onClick={() => setHistoryExpanded(!historyExpanded)}>
            <span className="person-history-title">
              {historyExpanded ? '▼' : '▶'} History
            </span>
          </div>
          {historyExpanded && (
            <div className="person-history-content">
              {loadingActivities ? (
                <div>Loading history...</div>
              ) : getHistoryActivities.length === 0 ? (
                <div>No history yet.</div>
              ) : (
                <div className="deal-history-list">
                  {getHistoryActivities.map((activity) => {
                    const activityDeal = deals.find(d => d.id === activity.dealId);
                    const activityOrg = activityDeal?.organizationId 
                      ? organizations.find(o => o.id === activityDeal.organizationId)
                      : null;
                    
                    return (
                      <div
                        key={activity.id}
                        className={`deal-history-item ${getActivityColorClass(activity)}`}
                        onClick={() =>
                          navigate(
                            `/activities?activityId=${activity.id}&category=${encodeURIComponent(toActivitiesCategoryParam(activity))}`,
                          )
                        }
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            navigate(
                              `/activities?activityId=${activity.id}&category=${encodeURIComponent(toActivitiesCategoryParam(activity))}`,
                            );
                          }
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <div className="deal-history-timeline">
                          <div className="deal-history-dot"></div>
                        </div>
                        <div className="deal-history-checkbox">
                          <input
                            type="checkbox"
                            checked={activity.done}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => markActivityDone(activity.id, e.target.checked)}
                          />
                        </div>
                        <div className="deal-history-content-wrapper">
                          <div className="deal-history-header-row">
                            {activity.done && <span className="deal-history-checkmark">✓</span>}
                            <span className="deal-history-subject">{activity.subject}</span>
                          </div>
                          <div className="deal-history-meta">
                            <span className="deal-history-date">
                              {formatActivityDate(activity.createdAt || activity.date || activity.dueDate)}
                            </span>
                            {summary?.person?.name && (
                              <>
                                <span className="deal-history-separator">·</span>
                                <span className="deal-history-person">
                                  <span className="deal-history-person-icon">👤</span>
                                  {summary.person.name}
                                </span>
                              </>
                            )}
                            {activityDeal?.name && (
                              <>
                                <span className="deal-history-separator">·</span>
                                <span className="deal-history-deal">
                                  <span className="deal-history-deal-icon">₹</span>
                                  {activityDeal.name}
                                </span>
                              </>
                            )}
                            {activityOrg?.name && (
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
                                  {activityOrg.name}
                                </span>
                              </>
                            )}
                          </div>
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
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </div>

      {/* Bottom Action Buttons */}
      <div className="person-detail-footer">
        <button className="person-cancel-button" onClick={handleCancel} disabled={saving}>
          Cancel
        </button>
        <button className="person-save-button" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>

      {/* New Label Modal */}
      {newLabelModalOpen && (
        <>
          <div 
            className="person-modal-overlay"
            onClick={() => {
              setNewLabelModalOpen(false);
              setNewLabelName('');
              setNewLabelColor('#FFC107');
            }}
          />
          <div className="person-new-label-modal">
            <h2 className="person-modal-title">New label</h2>
            
            <div className="person-modal-field">
              <label className="person-modal-label">Label name</label>
              <input
                type="text"
                className="person-modal-input"
                placeholder="Label name"
                value={newLabelName}
                onChange={(e) => setNewLabelName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="person-modal-field">
              <label className="person-modal-label">Label color</label>
              <div className="person-color-picker">
                {labelColors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`person-color-option ${newLabelColor === color ? 'selected' : ''}`}
                    style={{ backgroundColor: color }}
                    onClick={() => setNewLabelColor(color)}
                  >
                    {newLabelColor === color && <span className="person-color-checkmark">✓</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="person-modal-footer">
              <button
                className="person-modal-cancel"
                onClick={() => {
                  setNewLabelModalOpen(false);
                  setNewLabelName('');
                  setNewLabelColor('#FFC107');
                }}
              >
                Cancel
              </button>
              <button
                className="person-modal-save"
                onClick={handleCreateLabel}
                disabled={!newLabelName.trim()}
              >
                Save
              </button>
            </div>
          </div>
        </>
      )}


      {/* Activity Modal */}
      <ActivityModal
        isOpen={isActivityModalOpen}
        onClose={() => setIsActivityModalOpen(false)}
        onSave={handleCreateActivity}
        initialOrganization={summary?.person?.organization || undefined}
        userOptions={activityUserOptions}
      />

      {/* Duplicate Detection Toast Notification */}
      {showDuplicateToast && duplicatePerson && pendingPayload && createPortal(
        <div className="person-detail-duplicate-toast-overlay" onClick={() => setShowDuplicateToast(false)}>
          <div className="person-detail-duplicate-toast" onClick={(e) => e.stopPropagation()}>
            <div className="person-detail-duplicate-toast-icon-wrapper">
              <svg className="person-detail-duplicate-toast-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" stroke="#DC2626" strokeWidth="2" fill="none"/>
                <path d="M12 8V12M12 16H12.01" stroke="#DC2626" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </div>
            <div className="person-detail-duplicate-toast-content">
              <div className="person-detail-duplicate-toast-message">{getDuplicateMessage()}</div>
            </div>
            <div className="person-detail-duplicate-toast-actions">
              <button 
                className="person-detail-duplicate-toast-ok-btn" 
                onClick={() => setShowDuplicateToast(false)}
              >
                OK
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Merge Person Modal */}
      {showMergeModal && duplicatePerson && pendingPayload && summary?.person && (
        <MergePersonModal
          isOpen={showMergeModal}
          onClose={handleMergeModalClose}
          onMerge={handleMerge}
          existingPerson={duplicatePerson}
          newPersonData={{
            name: pendingPayload.name || summary.person.name || '',
            phone: pendingPayload.phone || undefined,
            instagramId: pendingPayload.instagramId || undefined,
            email: pendingPayload.email || undefined,
            organizationId: pendingPayload.organizationId || undefined,
            organizationName: organizations.find(org => org.id === pendingPayload.organizationId)?.name,
            ownerId: pendingPayload.ownerId || undefined,
            categoryId: pendingPayload.categoryId || undefined,
            source: pendingPayload.source || undefined,
            venue: pendingPayload.venue || undefined,
            leadDate: pendingPayload.leadDate || undefined,
            eventDate: pendingPayload.eventDate || undefined,
          }}
          matchType={
            pendingPayload.phone && pendingPayload.instagramId && 
            duplicatePerson.phone && duplicatePerson.instagramId
              ? 'both'
              : pendingPayload.phone && duplicatePerson.phone
              ? 'phone'
              : 'instagram'
          }
        />
      )}
    </div>
  );
}
