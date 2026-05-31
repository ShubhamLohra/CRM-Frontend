import { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { ChangeEvent } from 'react';
import type { Person, PersonOwner, PersonRequest, FilterMeta, PersonCategory } from '../types/person';
import type { Label } from '../types/label';
import { personsApi } from '../services/api';
import { organizationsApi } from '../services/organizations';
import { dealsApi } from '../services/deals';
import { labelsApi } from '../services/labels';
import { usersApi } from '../services/users';
import type { Organization } from '../types/organization';
import { getStoredUser } from '../utils/authToken';
import MergePersonModal from './MergePersonModal';
import { withApiBase } from '../config/api';
import CityAutocomplete from './CityAutocomplete';
import './AddPersonModal.css';

interface AddPersonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  mode?: 'create' | 'edit';
  person?: Person | null;
  filterMeta?: FilterMeta | null;
  initialName?: string; // Pre-fill name when creating from deal form
}

type PersonFormState = {
  name: string;
  organizationId: string;
  phone: string;
  email: string;
  instagramId: string;
  label: string;
  category: string;
  source: string;
  subSource: string;
  ownerId: string;
  leadDate: string;
  venue: string;
  eventDate: string;
  city: string;
};

const todayIsoDate = (): string => new Date().toISOString().slice(0, 10);

/** When true, deal/person create should omit owner so the backend can assign from the social-inbound round-robin pool. */
const isSocialInboundRoundRobinLane = (source: string, subSource: string): boolean =>
  source === 'Direct' && (subSource === 'Instagram' || subSource === 'Whatsapp');

export default function AddPersonModal({
  isOpen,
  onClose,
  onSuccess,
  mode = 'create',
  person,
  initialName,
}: AddPersonModalProps) {
  const storedUser = useMemo(() => getStoredUser(), []);

  const [form, setForm] = useState<PersonFormState>({
    name: '',
    organizationId: '',
    phone: '',
    email: '',
    instagramId: '',
    label: '',
    category: '',
    source: '',
    subSource: '',
    ownerId: '',
    leadDate: todayIsoDate(),
    venue: '',
    eventDate: '',
    city: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuccessConfirmation, setShowSuccessConfirmation] = useState<boolean>(false);
  const [createdPersonName, setCreatedPersonName] = useState<string>('');
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [duplicatePerson, setDuplicatePerson] = useState<Person | null>(null);
  const [pendingPayload, setPendingPayload] = useState<PersonRequest | null>(null);
  const [showDuplicateToast, setShowDuplicateToast] = useState(false);

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [owners, setOwners] = useState<PersonOwner[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<number | null>(null);
  const [categories, setCategories] = useState<PersonCategory[]>([]);
  const [sources, setSources] = useState<Array<{ code: string; label: string }>>([]);
  const [subSources, setSubSources] = useState<Array<{ code: string; label: string }>>([]);
  const [labelsDropdownOpen, setLabelsDropdownOpen] = useState(false);
  const [newLabelModalOpen, setNewLabelModalOpen] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('#FFC107');
  const [labelSearchQuery, setLabelSearchQuery] = useState('');
  const [isOrganizationDropdownOpen, setIsOrganizationDropdownOpen] = useState(false);
  const [organizationSearchQuery, setOrganizationSearchQuery] = useState('');
  const [isOwnerDropdownOpen, setIsOwnerDropdownOpen] = useState(false);
  const [ownerSearchQuery, setOwnerSearchQuery] = useState('');
  
  // Date picker states
  const [leadDatePickerOpen, setLeadDatePickerOpen] = useState(false);
  const [eventDatePickerOpen, setEventDatePickerOpen] = useState(false);
  const [leadDateCalendarMonth, setLeadDateCalendarMonth] = useState(new Date());
  const [eventDateCalendarMonth, setEventDateCalendarMonth] = useState(new Date());
  const [leadDatePickerPosition, setLeadDatePickerPosition] = useState({ top: 0, left: 0 });
  const [eventDatePickerPosition, setEventDatePickerPosition] = useState({ top: 0, left: 0 });
  const leadDateInputRef = useRef<HTMLInputElement>(null);
  const eventDateInputRef = useRef<HTMLInputElement>(null);
  
  // Venue autocomplete states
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
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  // Helper functions for date picker
  const formatDateYYYYMMDD = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  
  const formatDateForDisplay = (dateString: string): string => {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return dateString;
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day} - ${month} - ${year}`;
  };
  
  const getCalendarDays = (month: Date): Date[] => {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const firstDay = new Date(year, monthIndex, 1);
    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - startDate.getDay());
    
    const days: Date[] = [];
    for (let i = 0; i < 42; i++) {
      const day = new Date(startDate);
      day.setDate(startDate.getDate() + i);
      days.push(new Date(day));
    }
    return days;
  };

  useEffect(() => {
    if (!isOpen) return;

    const loadOptions = async () => {
      try {
        const [orgs, allUsers, labelOptions, categoryOptions, sourceOptions, subSourceOptions] = await Promise.all([
          organizationsApi.list(),
          usersApi.list(),
          labelsApi.list(),
          personsApi.listCategories().catch((err) => {
            console.error('Failed to load categories from API:', err);
            return [];
          }),
          dealsApi.listSources().catch((err) => {
            console.error('Failed to load deal sources from API, using fallback:', err);
            // Fallback to hardcoded deal sources if API fails
            return [
              { code: 'Direct', label: 'Direct' },
              { code: 'Divert', label: 'Divert' },
              { code: 'Reference', label: 'Reference' },
              { code: 'Planner', label: 'Planner' },
              { code: 'TBS', label: 'TBS' },
            ];
          }),
          dealsApi.listSubSources().catch((err) => {
            console.error('Failed to load deal sub sources from API, using fallback:', err);
            // Fallback to hardcoded deal sub sources if API fails
            return [
              { code: 'Instagram', label: 'Instagram' },
              { code: 'Whatsapp', label: 'Whatsapp' },
              { code: 'Landing Page', label: 'Landing Page' },
              { code: 'Email', label: 'Email' },
            ];
          }),
        ]);
        setOrganizations(orgs);
        // Convert all users to PersonOwner format
        const ownerOptions: PersonOwner[] = allUsers
          .filter((user) => user.active)
          .map((user) => ({
            id: user.id,
            firstName: user.firstName || null,
            lastName: user.lastName || null,
            email: user.email,
            displayName: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || `User ${user.id}`,
          }));
        setOwners(ownerOptions);
        setLabels(labelOptions);
        // Show all categories from backend
        setCategories(categoryOptions);
        setSources(sourceOptions);
        setSubSources(subSourceOptions);
        console.log('Loaded deal sources:', sourceOptions);
        console.log('Loaded deal sub sources:', subSourceOptions);
      } catch (err) {
        console.error('Failed to load person dropdown data', err);
      }
    };

    void loadOptions();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setShowSuccessConfirmation(false);
      setCreatedPersonName('');
      setIsOwnerDropdownOpen(false);
      setOwnerSearchQuery('');
      return;
    }

    setForm({
      name: person?.name || initialName || '',
      organizationId: person?.organizationId ? String(person.organizationId) : '',
      phone: person?.phone || '',
      email: person?.email || '',
      instagramId: person?.instagramId || '',
      label: typeof person?.label === 'string' ? person.label : '',
      category: person?.categoryId ? String(person.categoryId) : '',
      source: person?.source || '',
      subSource: (person as any)?.subSource || '',
      ownerId: person?.ownerId ? String(person.ownerId) : '',
      leadDate: person?.leadDate || todayIsoDate(),
      venue: (person as any)?.venue || (person as any)?.weddingVenue || '',
      eventDate: (person as any)?.eventDate || (person as any)?.weddingDate || '',
      city: (person as any)?.city || '',
    });
      // Set selected label ID from person.label or person.labelId
      if (person?.label?.id) {
        setSelectedLabelId(person.label.id);
      } else if (person?.labelId) {
        setSelectedLabelId(person.labelId);
      } else {
        setSelectedLabelId(null);
      }
    setError(null);
    setSaving(false);
  }, [isOpen, person, initialName]);

  // Auto-select owner when organization is selected (skip for Direct + Instagram/Whatsapp so backend social pool RR can apply)
  useEffect(() => {
    if (!isOpen || !form.organizationId || !organizations.length) return;
    if (isSocialInboundRoundRobinLane(form.source, form.subSource)) {
      setForm((prev) => (prev.ownerId === '' ? prev : { ...prev, ownerId: '' }));
      return;
    }

    const selectedOrg = organizations.find((org) => org.id === Number(form.organizationId));
    if (selectedOrg?.owner?.id) {
      const ownerId = selectedOrg.owner.id;
      const ownerExists = owners.some((owner) => owner.id === ownerId);
      if (ownerExists) {
        setForm((prev) => ({ ...prev, ownerId: String(ownerId) }));
      }
    }
  }, [isOpen, form.organizationId, form.source, form.subSource, organizations, owners]);

  // Auto-select category when organization is selected
  useEffect(() => {
    if (!isOpen || !form.organizationId || !organizations.length || !categories.length) return;
    // Only auto-select if category is not already set (to avoid overwriting user selection)
    if (form.category) return;
    
    const selectedOrg = organizations.find(org => org.id === Number(form.organizationId));
    if (selectedOrg?.category) {
      // Find matching category by name (case-insensitive)
      const matchingCategory = categories.find(cat => 
        cat.name?.toLowerCase().trim() === selectedOrg.category?.toLowerCase().trim()
      );
      if (matchingCategory) {
        setForm((prev) => ({ ...prev, category: String(matchingCategory.id) }));
      }
    }
  }, [isOpen, form.organizationId, form.category, organizations, categories]);

  // Auto-select default owner (logged-in user) if no owner is set and no organization is selected
  useEffect(() => {
    if (!isOpen || !!form.ownerId || !storedUser?.email || form.organizationId) return;
    if (isSocialInboundRoundRobinLane(form.source, form.subSource)) return;
    const defaultOwner = owners.find((owner) => owner.email === storedUser.email);
    if (defaultOwner) {
      setForm((prev) => ({ ...prev, ownerId: String(defaultOwner.id) }));
    }
  }, [isOpen, owners, storedUser, form.ownerId, form.organizationId, form.source, form.subSource]);

  const handleChange = (field: keyof PersonFormState, value: string) => {
    setForm((prev) => {
      let next: PersonFormState;
      if (field === 'source' && value !== 'Direct') {
        next = { ...prev, source: value, subSource: '' };
      } else if (field === 'organizationId') {
        next = { ...prev, organizationId: value, category: '' };
      } else {
        next = { ...prev, [field]: value };
      }
      if (field !== 'ownerId' && isSocialInboundRoundRobinLane(next.source, next.subSource)) {
        next = { ...next, ownerId: '' };
      }
      return next;
    });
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
      
      // Optionally select the newly created label
      setSelectedLabelId(createdLabel.id);
    } catch (error) {
      console.error('Failed to create label:', error);
      alert('Failed to create label');
    }
  };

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

  // Handle venue input change
  const handleVenueInputChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setForm(prev => ({ ...prev, venue: value }));

    // Clear previous timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }

    // Debounce API calls
    debounceTimeoutRef.current = setTimeout(() => {
      void fetchVenueSuggestions(value);
    }, 300);
  }, [fetchVenueSuggestions]);

  // Cleanup debounce timeout on unmount
  useEffect(() => {
    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, []);

  // Recalculate calendar position when it opens with viewport awareness
  useEffect(() => {
    if (leadDatePickerOpen && leadDateInputRef.current) {
      const rect = leadDateInputRef.current.getBoundingClientRect();
      const calendarHeight = 400;
      const calendarWidth = 300;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const spaceBelow = viewportHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const spaceRight = viewportWidth - rect.left;
      const spaceLeft = rect.left;
      const minSpace = 8;
      
      let top = rect.bottom + 8;
      let left = rect.left;
      
      // If not enough space below but enough above, show above
      if (spaceBelow < calendarHeight && spaceAbove >= calendarHeight) {
        top = Math.max(minSpace, rect.top - calendarHeight - 8);
      } else if (spaceBelow < calendarHeight && spaceAbove < calendarHeight) {
        // If not enough space on either side, position from bottom
        top = Math.max(minSpace, viewportHeight - calendarHeight - minSpace);
      } else {
        // Default: show below, but ensure it doesn't go off-screen
        const maxTop = viewportHeight - calendarHeight - minSpace;
        top = Math.min(Math.max(top, minSpace), maxTop);
      }
      
      // Handle horizontal positioning
      if (spaceRight < calendarWidth && spaceLeft < calendarWidth) {
        left = Math.max(minSpace, (viewportWidth - calendarWidth) / 2);
      } else if (spaceRight < calendarWidth) {
        left = Math.max(minSpace, viewportWidth - calendarWidth - minSpace);
      } else {
        left = Math.max(minSpace, left);
      }
      
      setLeadDatePickerPosition({ top, left });
    }
  }, [leadDatePickerOpen]);

  useEffect(() => {
    if (eventDatePickerOpen && eventDateInputRef.current) {
      const rect = eventDateInputRef.current.getBoundingClientRect();
      const calendarHeight = 400;
      const calendarWidth = 300;
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const spaceBelow = viewportHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const spaceRight = viewportWidth - rect.left;
      const spaceLeft = rect.left;
      const minSpace = 8;
      
      let top = rect.bottom + 8;
      let left = rect.left;
      
      // If not enough space below but enough above, show above
      if (spaceBelow < calendarHeight && spaceAbove >= calendarHeight) {
        top = Math.max(minSpace, rect.top - calendarHeight - 8);
      } else if (spaceBelow < calendarHeight && spaceAbove < calendarHeight) {
        // If not enough space on either side, position from bottom
        top = Math.max(minSpace, viewportHeight - calendarHeight - minSpace);
      } else {
        // Default: show below, but ensure it doesn't go off-screen
        const maxTop = viewportHeight - calendarHeight - minSpace;
        top = Math.min(Math.max(top, minSpace), maxTop);
      }
      
      // Handle horizontal positioning
      if (spaceRight < calendarWidth && spaceLeft < calendarWidth) {
        left = Math.max(minSpace, (viewportWidth - calendarWidth) / 2);
      } else if (spaceRight < calendarWidth) {
        left = Math.max(minSpace, viewportWidth - calendarWidth - minSpace);
      } else {
        left = Math.max(minSpace, left);
      }
      
      setEventDatePickerPosition({ top, left });
    }
  }, [eventDatePickerOpen]);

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

  // Recalculate calendar position when it opens
  useEffect(() => {
    if (leadDatePickerOpen && leadDateInputRef.current) {
      const rect = leadDateInputRef.current.getBoundingClientRect();
      setLeadDatePickerPosition({
        top: rect.bottom + 8,
        left: rect.left
      });
    }
  }, [leadDatePickerOpen]);

  useEffect(() => {
    if (eventDatePickerOpen && eventDateInputRef.current) {
      const rect = eventDateInputRef.current.getBoundingClientRect();
      setEventDatePickerPosition({
        top: rect.bottom + 8,
        left: rect.left
      });
    }
  }, [eventDatePickerOpen]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim()) {
      setError('Name is required.');
      return;
    }
    if (!form.source || !form.source.trim()) {
      setError('Source is required.');
      return;
    }
    
    // For create mode, either phone or instagramId is required
    if (mode === 'create') {
      const phoneTrimmed = form.phone.trim();
      const instagramIdTrimmed = form.instagramId.trim();
      if (!phoneTrimmed && !instagramIdTrimmed) {
        setError('Instagram ID or Mobile is compulsory to create a person');
        return;
      }
    }
    
    setSaving(true);
    setError(null);
    try {
      const payload: PersonRequest = {
        name: form.name.trim(),
        organizationId: form.organizationId ? Number(form.organizationId) : undefined,
        ...(form.ownerId ? { ownerId: Number(form.ownerId) } : {}),
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        instagramId: form.instagramId.trim() || undefined,
        leadDate: form.leadDate || undefined,
        // Convert empty strings to undefined for enum fields - backend expects null/undefined, not empty string
        label: form.label && form.label.trim() ? form.label.trim() : undefined,
        labelId: selectedLabelId || undefined,
        categoryId: form.category && form.category.trim() ? Number(form.category) : undefined,
        source: form.source && form.source.trim() ? form.source.trim() : undefined,
        subSource: form.subSource && form.subSource.trim() ? form.subSource.trim() : undefined,
        venue: form.venue && form.venue.trim() ? form.venue.trim() : undefined,
        city: form.city && form.city.trim() ? form.city.trim() : undefined,
        eventDate: form.eventDate || undefined,
      };

      // Check for duplicates before creating/updating
      if (mode === 'create') {
        // Check for duplicates by phone or Instagram ID
        const phoneToCheck = form.phone.trim() || undefined;
        const instagramToCheck = form.instagramId.trim() || undefined;
        
        if (phoneToCheck || instagramToCheck) {
          const duplicates = await personsApi.checkDuplicates(phoneToCheck, instagramToCheck);
          
          if (duplicates.length > 0) {
            // Found a duplicate - show toast notification and merge modal
            const duplicate = duplicates[0]; // Take the first match
            setDuplicatePerson(duplicate);
            setPendingPayload(payload);
            setShowDuplicateToast(true);
            setShowMergeModal(true);
            setSaving(false);
            return;
          }
        }
      } else if (mode === 'edit' && person?.id != null) {
        // For edit mode, check if phone or Instagram ID is being added/changed
        const phoneChanged = form.phone.trim() && form.phone.trim() !== (person.phone || '');
        const instagramChanged = form.instagramId.trim() && form.instagramId.trim() !== (person.instagramId || '');
        
        if (phoneChanged || instagramChanged) {
          const phoneToCheck = phoneChanged ? form.phone.trim() : undefined;
          const instagramToCheck = instagramChanged ? form.instagramId.trim() : undefined;
          
          if (phoneToCheck || instagramToCheck) {
            const duplicates = await personsApi.checkDuplicates(phoneToCheck, instagramToCheck, person.id);
            
          if (duplicates.length > 0) {
            // Found a duplicate - show toast notification and merge modal
            const duplicate = duplicates[0];
            setDuplicatePerson(duplicate);
            setPendingPayload(payload);
            setShowDuplicateToast(true);
            setShowMergeModal(true);
            setSaving(false);
            return;
          }
          }
        }
      }

      // No duplicates found, proceed with create/update
      if (mode === 'edit' && person?.id != null) {
        await personsApi.update(person.id, payload);
        onClose();
        onSuccess();
      } else {
        const createdPerson = await personsApi.create(payload);
        // Show success confirmation for new person creation
        setCreatedPersonName(createdPerson.name);
        setShowSuccessConfirmation(true);
        // Don't close modal yet, wait for user to close the success confirmation
      }
    } catch (err: any) {
      // Check if backend returned duplicate person error
      const errorData = err?.response?.data;
      const errorMessage = errorData?.message || err?.message || '';
      
      // Check if this is a duplicate error with person data
      if (errorData?.data && errorData?.data?.id && 
          (errorMessage.toLowerCase().includes('already exists') || 
           errorMessage.toLowerCase().includes('duplicate'))) {
        // Backend detected duplicate and returned the existing person
        const duplicatePersonData = errorData.data;
        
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
        
        // Reconstruct payload from form data for merge
        const mergePayload: PersonRequest = {
          name: form.name.trim(),
          organizationId: form.organizationId ? Number(form.organizationId) : undefined,
          ...(form.ownerId ? { ownerId: Number(form.ownerId) } : {}),
          phone: form.phone.trim() || undefined,
          email: form.email.trim() || undefined,
          instagramId: form.instagramId.trim() || undefined,
          leadDate: form.leadDate || undefined,
          label: form.label && form.label.trim() ? form.label.trim() : undefined,
          labelId: selectedLabelId || undefined,
          categoryId: form.category && form.category.trim() ? Number(form.category) : undefined,
          source: form.source && form.source.trim() ? form.source.trim() : undefined,
          subSource: form.subSource && form.subSource.trim() ? form.subSource.trim() : undefined,
          venue: form.venue && form.venue.trim() ? form.venue.trim() : undefined,
          eventDate: form.eventDate || undefined,
        };
        
        setDuplicatePerson(duplicate);
        setPendingPayload(mergePayload);
        setShowDuplicateToast(true);
        setShowMergeModal(true);
        setSaving(false);
        return;
      }
      
      // Not a duplicate error, show regular error message
      setError(errorMessage || 'Failed to save person.');
    } finally {
      setSaving(false);
    }
  };

  const handleMerge = async (targetId: number, _duplicateId: number, keepExisting: boolean) => {
    if (!pendingPayload) return;
    
    setSaving(true);
    try {
      if (keepExisting) {
        // Keep existing person (targetId is the duplicate person that already exists)
        // In create mode, we just update the existing person with new data
        // No merge needed since we're not creating a new person
        await personsApi.update(targetId, pendingPayload);
      } else {
        // Keep new person - we can't create with duplicate phone/Instagram ID
        // So we update the duplicate person with new data, then it becomes the "new" person
        // This effectively keeps the new data by updating the duplicate
        await personsApi.update(targetId, pendingPayload);
        // Note: In create mode with "Keep New", we're essentially updating the duplicate
        // to have the new data, which achieves the same result as creating new + merging
      }
      
      // Close modals and refresh
      setShowMergeModal(false);
      setShowDuplicateToast(false);
      setDuplicatePerson(null);
      setPendingPayload(null);
      onClose();
      onSuccess();
    } catch (err: any) {
      throw err; // Let MergePersonModal handle the error
    } finally {
      setSaving(false);
    }
  };

  const handleCreateNewAnyway = async () => {
    if (!pendingPayload) return;
    
    setSaving(true);
    try {
      // Create the new person anyway, ignoring the duplicate
      const createdPerson = await personsApi.create(pendingPayload);
      setCreatedPersonName(createdPerson.name);
      setShowMergeModal(false);
      setDuplicatePerson(null);
      setPendingPayload(null);
      setShowSuccessConfirmation(true);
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

  const ownerOptions = owners;

  if (!isOpen) return null;

  return (
    <>
      {createPortal(
        <div className="person-modal-overlay" onClick={onClose}>
      <div className="person-modal" onClick={event => event.stopPropagation()}>
        <header className="person-modal-header">
          <h2>{mode === 'edit' ? 'Edit bride' : 'Add bride'}</h2>
          <button className="person-modal-close" onClick={onClose} aria-label="Close person modal">
            ×
            </button>
        </header>

        <form className="person-form" onSubmit={handleSubmit}>
          <div className="person-field">
            <label htmlFor="person-name">Name</label>
                    <input
              id="person-name"
                      type="text"
              value={form.name}
              onChange={(event) => handleChange('name', event.target.value)}
              required
            />
            </div>

          <div className="person-field">
            <label htmlFor="person-organization">Organization</label>
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => {
                  setIsOrganizationDropdownOpen(!isOrganizationDropdownOpen);
                  if (!isOrganizationDropdownOpen) {
                    setIsOwnerDropdownOpen(false);
                    setOwnerSearchQuery('');
                  }
                }}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  border: '1.5px solid #e2e8f0',
                  borderRadius: '8px',
                  background: '#fff',
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontSize: '13px',
                  color: form.organizationId ? '#111827' : '#6b7280',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = '#cbd5e1';
                  e.currentTarget.style.background = '#fafbfc';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = '#e2e8f0';
                  e.currentTarget.style.background = '#fff';
                }}
              >
                <span>
                  {form.organizationId 
                    ? organizations.find(org => org.id === Number(form.organizationId))?.name || 'Select organization…'
                    : 'Select organization…'}
                </span>
                <span style={{ fontSize: '10px', color: '#64748b', marginLeft: '8px' }}>▾</span>
              </button>
              {isOrganizationDropdownOpen && (
                <>
                  <div 
                    style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999 }}
                    onClick={() => {
                      setIsOrganizationDropdownOpen(false);
                      setOrganizationSearchQuery('');
                    }}
                  />
                  <div style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    background: '#fff',
                    border: '1.5px solid #d1d5db',
                    borderRadius: '8px',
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
                        placeholder="Search for organizations"
                        value={organizationSearchQuery}
                        onChange={(e) => setOrganizationSearchQuery(e.target.value)}
                        style={{
                          flex: 1,
                          border: 'none',
                          outline: 'none',
                          fontSize: '13px',
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </div>
                    {/* Organizations list - scrollable */}
                    <div 
                      className="person-organization-dropdown-list"
                      style={{
                        maxHeight: '250px',
                        overflowY: 'auto',
                      }}>
                      <div
                        onClick={() => {
                          handleChange('organizationId', '');
                          setIsOrganizationDropdownOpen(false);
                          setOrganizationSearchQuery('');
                        }}
                        style={{
                          padding: '10px 14px',
                          cursor: 'pointer',
                          background: !form.organizationId ? '#f3f4f6' : '#fff',
                          borderBottom: '1px solid #f3f4f6',
                          fontSize: '13px',
                          color: '#374151',
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                        onMouseLeave={(e) => e.currentTarget.style.background = !form.organizationId ? '#f3f4f6' : '#fff'}
                      >
                        Select organization…
                      </div>
                      {organizations
                        .filter(org => org.name.toLowerCase().includes(organizationSearchQuery.toLowerCase()))
                        .map((org) => {
                          const isSelected = form.organizationId === String(org.id);
                          return (
                            <div
                              key={org.id}
                              onClick={() => {
                                handleChange('organizationId', String(org.id));
                                setIsOrganizationDropdownOpen(false);
                                setOrganizationSearchQuery('');
                              }}
                              style={{
                                padding: '10px 14px',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                background: isSelected ? '#f3f4f6' : '#fff',
                                borderBottom: '1px solid #f3f4f6',
                                fontSize: '13px',
                                color: '#374151',
                              }}
                              onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                              onMouseLeave={(e) => e.currentTarget.style.background = isSelected ? '#f3f4f6' : '#fff'}
                            >
                              <span style={{ flex: 1 }}>{org.name}</span>
                              {isSelected && <span style={{ color: '#10b981' }}>✓</span>}
                            </div>
                          );
                        })}
                      {organizations.filter(org => org.name.toLowerCase().includes(organizationSearchQuery.toLowerCase())).length === 0 && (
                        <div style={{ padding: '12px', color: '#6b7280', textAlign: 'center', fontSize: '13px' }}>
                          No organizations found
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="person-field-group">
            <div className="person-field">
              <label htmlFor="person-phone">Phone {mode === 'create' && <span style={{ color: '#6b7280', fontSize: '11px', fontWeight: 'normal' }}>(Required if no Instagram ID)</span>}</label>
                      <input
                id="person-phone"
                type="tel"
                value={form.phone}
                onChange={(event) => handleChange('phone', event.target.value)}
                placeholder="e.g. +91 98765 43210"
              />
                      </div>
            <div className="person-field">
              <label htmlFor="person-email">Email</label>
                      <input
                id="person-email"
                type="email"
                value={form.email}
                onChange={(event) => handleChange('email', event.target.value)}
                placeholder="name@example.com"
              />
                      </div>
            </div>

          <div className="person-field-group">
            <div className="person-field">
              <label htmlFor="person-owner">Owner</label>
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setIsOwnerDropdownOpen(!isOwnerDropdownOpen)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: '8px',
                    background: '#fff',
                    textAlign: 'left',
                    cursor: 'pointer',
                    fontSize: '13px',
                    color: form.ownerId ? '#111827' : '#6b7280',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = '#cbd5e1';
                    e.currentTarget.style.background = '#fafbfc';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = '#e2e8f0';
                    e.currentTarget.style.background = '#fff';
                  }}
                >
                  <span>
                    {form.ownerId
                      ? ownerOptions.find((owner) => owner.id === Number(form.ownerId))?.displayName || 'Select owner…'
                      : 'Select owner…'}
                  </span>
                  <span style={{ fontSize: '10px', color: '#64748b', marginLeft: '8px' }}>▾</span>
                </button>
                {isOwnerDropdownOpen && (
                  <>
                    <div
                      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999 }}
                      onClick={() => {
                        setIsOwnerDropdownOpen(false);
                        setOwnerSearchQuery('');
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        background: '#fff',
                        border: '1.5px solid #d1d5db',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
                        zIndex: 1000,
                        display: 'flex',
                        flexDirection: 'column',
                        marginTop: '4px',
                      }}
                    >
                      {/* Search bar */}
                      <div
                        style={{
                          padding: '8px',
                          borderBottom: '1px solid #e5e7eb',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <span style={{ fontSize: '14px' }}>🔍</span>
                        <input
                          type="text"
                          placeholder="Search for users"
                          value={ownerSearchQuery}
                          onChange={(e) => setOwnerSearchQuery(e.target.value)}
                          style={{
                            flex: 1,
                            border: 'none',
                            outline: 'none',
                            fontSize: '13px',
                          }}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </div>
                      {/* Users list - scrollable */}
                      <div
                        className="person-organization-dropdown-list"
                        style={{
                          maxHeight: '250px',
                          overflowY: 'auto',
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        <div
                          onClick={() => {
                            handleChange('ownerId', '');
                            setIsOwnerDropdownOpen(false);
                            setOwnerSearchQuery('');
                          }}
                          style={{
                            padding: '10px 14px',
                            cursor: 'pointer',
                            background: !form.ownerId ? '#f3f4f6' : '#fff',
                            borderBottom: '1px solid #f3f4f6',
                            fontSize: '13px',
                            color: '#374151',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = '#f8fafc')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = !form.ownerId ? '#f3f4f6' : '#fff')}
                        >
                          Select owner…
                        </div>
                        {ownerOptions
                          .filter((owner) => {
                            const searchLower = ownerSearchQuery.toLowerCase();
                            const name = owner.displayName?.toLowerCase() || '';
                            const email = owner.email?.toLowerCase() || '';
                            return name.includes(searchLower) || email.includes(searchLower);
                          })
                          .map((owner) => {
                            const isSelected = form.ownerId === String(owner.id);
                            return (
                              <div
                                key={owner.id}
                                onClick={() => {
                                  handleChange('ownerId', String(owner.id));
                                  setIsOwnerDropdownOpen(false);
                                  setOwnerSearchQuery('');
                                }}
                                style={{
                                  padding: '10px 14px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '10px',
                                  background: isSelected ? '#f3f4f6' : '#fff',
                                  borderBottom: '1px solid #f3f4f6',
                                  fontSize: '13px',
                                  color: '#374151',
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = '#f8fafc')}
                                onMouseLeave={(e) => (e.currentTarget.style.background = isSelected ? '#f3f4f6' : '#fff')}
                              >
                                <span style={{ flex: 1 }}>{owner.displayName}</span>
                                {isSelected && <span style={{ color: '#10b981' }}>✓</span>}
                              </div>
                            );
                          })}
                        {ownerOptions.filter((owner) => {
                          const searchLower = ownerSearchQuery.toLowerCase();
                          const name = owner.displayName?.toLowerCase() || '';
                          const email = owner.email?.toLowerCase() || '';
                          return name.includes(searchLower) || email.includes(searchLower);
                        }).length === 0 && (
                          <div style={{ padding: '12px', color: '#6b7280', textAlign: 'center', fontSize: '13px' }}>
                            No users found
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="person-field">
              <label htmlFor="person-instagram">Instagram ID {mode === 'create' && <span style={{ color: '#6b7280', fontSize: '11px', fontWeight: 'normal' }}>(Required if no Phone)</span>}</label>
                  <input
                id="person-instagram"
                type="text"
                value={form.instagramId}
                onChange={(event) => handleChange('instagramId', event.target.value)}
                placeholder="@username"
                  />
                </div>
                </div>

          <div className="person-field-group">
            <div className="person-field">
              <label htmlFor="person-label">Labels</label>
              <div style={{ position: 'relative' }}>
                {/* Display selected label */}
                {selectedLabelId && labels.find(l => l.id === selectedLabelId) && (
                  <div style={{ marginBottom: '8px' }}>
                    <span
                      style={{
                        backgroundColor: (labels.find(l => l.id === selectedLabelId)?.color || '#1976d2') + '20',
                        color: labels.find(l => l.id === selectedLabelId)?.color || '#1976d2',
                        padding: '2px 8px',
                        borderRadius: '12px',
                        fontSize: '12px',
                        fontWeight: 500,
                        border: `1px solid ${labels.find(l => l.id === selectedLabelId)?.color || '#1976d2'}`,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      {labels.find(l => l.id === selectedLabelId)?.name}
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
                          color: labels.find(l => l.id === selectedLabelId)?.color || '#1976d2',
                          lineHeight: 1,
                        }}
                      >
                        ×
                      </button>
                    </span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setLabelsDropdownOpen(!labelsDropdownOpen)}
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
                  {selectedLabelId ? labels.find(l => l.id === selectedLabelId)?.name || 'Select label' : 'Select label…'}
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
                            const isSelected = selectedLabelId === label.id;
                            return (
                              <div
                                key={label.id}
                                onClick={() => {
                                  setSelectedLabelId(isSelected ? null : label.id);
                                  setLabelsDropdownOpen(false);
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
                                {isSelected && <span style={{ color: '#10b981' }}>✓</span>}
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
            <div className="person-field">
              <label htmlFor="person-category">Category</label>
                  <select
                id="person-category"
                value={form.category}
                onChange={(event) => handleChange('category', event.target.value)}
              >
                <option value="">Select category…</option>
                {categories.map((option) => (
                  <option key={option.id} value={String(option.id)}>{option.name}</option>
                    ))}
                  </select>
                </div>
            <div className="person-field">
              <label htmlFor="person-source">Bride Source <span style={{ color: 'red' }}>*</span></label>
                  <select
                id="person-source"
                value={form.source}
                onChange={(event) => handleChange('source', event.target.value)}
                required
              >
                <option value="">Select source…</option>
                {sources.map((option) => (
                  <option key={option.code} value={option.code}>{option.label}</option>
                    ))}
                  </select>
                </div>
            {form.source === 'Direct' && (
              <div className="person-field">
                <label htmlFor="person-sub-source">Bride Sub Source</label>
                    <select
                  id="person-sub-source"
                  value={form.subSource}
                  onChange={(event) => handleChange('subSource', event.target.value)}
                >
                  <option value="">Select sub source…</option>
                  {subSources.map((option) => (
                    <option key={option.code} value={option.code}>{option.label}</option>
                      ))}
                    </select>
                  </div>
            )}
                </div>

          <div className="person-field-group">
            <div className="person-field">
              <label htmlFor="person-lead-date">Lead Date</label>
              <div className="person-date-input-wrapper">
                <input
                  id="person-lead-date"
                  type="text"
                  value={formatDateForDisplay(form.leadDate)}
                  onChange={() => {}}
                  ref={leadDateInputRef}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!saving && !leadDatePickerOpen) {
                      // Calculate position after a small delay to ensure DOM is ready
                      setTimeout(() => {
                        if (leadDateInputRef.current) {
                          const rect = leadDateInputRef.current.getBoundingClientRect();
                          setLeadDatePickerPosition({
                            top: rect.bottom + 8,
                            left: rect.left
                          });
                        }
                      }, 0);
                      setLeadDatePickerOpen(true);
                      if (form.leadDate) {
                        setLeadDateCalendarMonth(new Date(form.leadDate));
                      } else {
                        setLeadDateCalendarMonth(new Date());
                      }
                    }
                  }}
                  onFocus={(e) => {
                    e.target.blur();
                  }}
                  placeholder="dd - mm - yyyy"
                  readOnly
                />
                <span 
                  className="person-date-icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!saving) {
                      if (leadDatePickerOpen) {
                        setLeadDatePickerOpen(false);
                      } else {
                        if (leadDateInputRef.current) {
                          const rect = leadDateInputRef.current.getBoundingClientRect();
                          setLeadDatePickerPosition({
                            top: rect.bottom + 8,
                            left: rect.left
                          });
                        }
                        setLeadDatePickerOpen(true);
                        if (form.leadDate) {
                          setLeadDateCalendarMonth(new Date(form.leadDate));
                        } else {
                          setLeadDateCalendarMonth(new Date());
                        }
                      }
                    }
                  }}
                  style={{ cursor: 'pointer', pointerEvents: 'auto' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="16" y1="2" x2="16" y2="6"></line>
                    <line x1="8" y1="2" x2="8" y2="6"></line>
                    <line x1="3" y1="10" x2="21" y2="10"></line>
                  </svg>
                </span>
              </div>
            </div>
            <div className="person-field">
              <label htmlFor="person-event-date">Event Date</label>
              <div className="person-date-input-wrapper">
                <input
                  id="person-event-date"
                  type="text"
                  ref={eventDateInputRef}
                  value={formatDateForDisplay(form.eventDate)}
                  onChange={() => {}}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!saving && !eventDatePickerOpen) {
                      if (eventDateInputRef.current) {
                        const rect = eventDateInputRef.current.getBoundingClientRect();
                        setEventDatePickerPosition({
                          top: rect.bottom + 8,
                          left: rect.left
                        });
                      }
                      setEventDatePickerOpen(true);
                      if (form.eventDate) {
                        setEventDateCalendarMonth(new Date(form.eventDate));
                      } else {
                        setEventDateCalendarMonth(new Date());
                      }
                    }
                  }}
                  onFocus={(e) => {
                    e.target.blur();
                  }}
                  placeholder="dd - mm - yyyy"
                  readOnly
                />
                <span 
                  className="person-date-icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!saving) {
                      if (eventDatePickerOpen) {
                        setEventDatePickerOpen(false);
                      } else {
                        if (eventDateInputRef.current) {
                          const rect = eventDateInputRef.current.getBoundingClientRect();
                          setEventDatePickerPosition({
                            top: rect.bottom + 8,
                            left: rect.left
                          });
                        }
                        setEventDatePickerOpen(true);
                        if (form.eventDate) {
                          setEventDateCalendarMonth(new Date(form.eventDate));
                        } else {
                          setEventDateCalendarMonth(new Date());
                        }
                      }
                    }
                  }}
                  style={{ cursor: 'pointer', pointerEvents: 'auto' }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="16" y1="2" x2="16" y2="6"></line>
                    <line x1="8" y1="2" x2="8" y2="6"></line>
                    <line x1="3" y1="10" x2="21" y2="10"></line>
                  </svg>
                </span>
              </div>
            </div>
          </div>

          <div className="person-field">
            <label htmlFor="person-venue">Venue</label>
            <div style={{ position: 'relative', width: '100%' }}>
              <input
                ref={venueInputRef}
                id="person-venue"
                type="text"
                value={form.venue}
                onChange={handleVenueInputChange}
                onFocus={() => {
                  if (form.venue && venueSuggestions.length > 0) {
                    setShowVenueSuggestions(true);
                  }
                }}
                placeholder="Search for a venue..."
                autoComplete="off"
              />
              {showVenueSuggestions && venueSuggestions.length > 0 && (
                <div
                  ref={venueSuggestionsRef}
                  className="person-venue-suggestions"
                >
                  {venueSuggestions.map((suggestion, index) => (
                    <div
                      key={suggestion.placeId || index}
                      className="person-venue-suggestion-item"
                      onClick={() => {
                        setForm(prev => ({ ...prev, venue: suggestion.description }));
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

          <div className="person-field">
            <label htmlFor="person-city">City</label>
            <CityAutocomplete
              id="person-city"
              value={form.city}
              onChange={(value) => setForm(prev => ({ ...prev, city: value }))}
              onSelect={(city) => setForm(prev => ({ ...prev, city: city }))}
              placeholder="Select a city"
              showAllOnFocus
              disabled={saving}
              className="person-field-input"
            />
          </div>

          {error && <div className="person-error">{error}</div>}

          <footer className="person-modal-footer">
            <button type="button" className="person-cancel" onClick={onClose} disabled={saving}>
                  Cancel
                </button>
            <button type="submit" className="person-save" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
                </button>
          </footer>
        </form>
        </div>
      </div>,
      document.body
      )}

      {/* Success Confirmation Modal */}
      {showSuccessConfirmation && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="success-confirmation-title"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100001,
            animation: 'fadeIn 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            padding: '20px'
          }}
          onClick={() => {
            setShowSuccessConfirmation(false);
            onClose();
            onSuccess();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setShowSuccessConfirmation(false);
              onClose();
              onSuccess();
            }
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              boxShadow: '0 20px 60px rgba(0, 0, 0, 0.3)',
              width: '100%',
              maxWidth: '480px',
              overflow: 'hidden',
              animation: 'slideUp 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              style={{
                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                padding: '20px 24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    background: 'rgba(255, 255, 255, 0.2)',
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
                  Person Created Successfully!
                </h2>
              </div>
              <button
                onClick={() => {
                  setShowSuccessConfirmation(false);
                  onClose();
                  onSuccess();
                }}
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
                Person <strong>"{createdPersonName}"</strong> has been created successfully!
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
              <button
                onClick={() => {
                  setShowSuccessConfirmation(false);
                  onClose();
                  onSuccess();
                }}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: '#ffffff',
                  backgroundColor: '#10b981',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  transition: 'background-color 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#059669'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#10b981'}
              >
                OK
              </button>
            </div>
          </div>
        </div>,
        document.body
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
      {/* Calendar portals - rendered separately outside modal portal */}
      {leadDatePickerOpen && createPortal(
        <>
          <div 
            className="person-date-picker-overlay"
            onClick={() => setLeadDatePickerOpen(false)}
            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999998 }}
          />
          <div 
            className="person-date-picker"
            style={{
              position: 'fixed',
              top: (() => {
                const inputRect = leadDateInputRef.current?.getBoundingClientRect();
                if (!inputRect) {
                  return leadDatePickerPosition.top > 0 ? `${leadDatePickerPosition.top}px` : '50%';
                }
                const calendarHeight = 320;
                const viewportHeight = window.innerHeight;
                const spaceBelow = viewportHeight - inputRect.bottom - 8;
                const spaceAbove = inputRect.top - 8;
                const minSpace = 8;
                
                // If not enough space below but enough above, show above
                if (spaceBelow < calendarHeight && spaceAbove >= calendarHeight) {
                  return `${Math.max(minSpace, inputRect.top - calendarHeight - 8)}px`;
                }
                // If not enough space below and above, position from bottom with margin
                if (spaceBelow < calendarHeight && spaceAbove < calendarHeight) {
                  return `${Math.max(minSpace, viewportHeight - calendarHeight - minSpace)}px`;
                }
                // Default: show below, but ensure it doesn't go off-screen
                const topPosition = inputRect.bottom + 8;
                const maxTop = viewportHeight - calendarHeight - minSpace;
                return `${Math.min(Math.max(topPosition, minSpace), maxTop)}px`;
              })(),
              left: (() => {
                const inputRect = leadDateInputRef.current?.getBoundingClientRect();
                if (!inputRect) {
                  return leadDatePickerPosition.left > 0 ? `${leadDatePickerPosition.left}px` : '50%';
                }
                const calendarWidth = 300;
                const viewportWidth = window.innerWidth;
                const spaceRight = viewportWidth - inputRect.left;
                const spaceLeft = inputRect.left;
                
                // If calendar would overflow right edge, align to right edge or center
                if (spaceRight < calendarWidth && spaceLeft < calendarWidth) {
                  return `${Math.max(8, (viewportWidth - calendarWidth) / 2)}px`;
                }
                if (spaceRight < calendarWidth) {
                  return `${Math.max(8, viewportWidth - calendarWidth - 8)}px`;
                }
                return `${Math.max(8, inputRect.left)}px`;
              })(),
              zIndex: 999999,
              visibility: 'visible',
              opacity: 1,
              display: 'block',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="person-date-picker-header">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const prev = new Date(leadDateCalendarMonth);
                  prev.setMonth(prev.getMonth() - 1);
                  setLeadDateCalendarMonth(prev);
                }}
                className="person-date-picker-nav"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
              </button>
              <div className="person-date-picker-month">
                {leadDateCalendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const next = new Date(leadDateCalendarMonth);
                  next.setMonth(next.getMonth() + 1);
                  setLeadDateCalendarMonth(next);
                }}
                className="person-date-picker-nav"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            </div>
            <div className="person-date-picker-weekdays">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day, idx) => (
                <div key={idx} className="person-date-picker-weekday">{day}</div>
              ))}
            </div>
            <div className="person-date-picker-days">
              {getCalendarDays(leadDateCalendarMonth).map((day, idx) => {
                const isCurrentMonth = day.getMonth() === leadDateCalendarMonth.getMonth();
                const isSelected = form.leadDate && formatDateYYYYMMDD(day) === form.leadDate;
                const isToday = formatDateYYYYMMDD(day) === formatDateYYYYMMDD(new Date());
                return (
                  <div
                    key={idx}
                    className={`person-date-picker-day ${isCurrentMonth ? '' : 'other-month'} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleChange('leadDate', formatDateYYYYMMDD(day));
                      setLeadDatePickerOpen(false);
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
                onClick={(e) => {
                  e.stopPropagation();
                  handleChange('leadDate', '');
                  setLeadDatePickerOpen(false);
                }}
                className="person-date-picker-clear"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const today = new Date();
                  handleChange('leadDate', formatDateYYYYMMDD(today));
                  setLeadDateCalendarMonth(today);
                  setLeadDatePickerOpen(false);
                }}
                className="person-date-picker-today"
              >
                Today
              </button>
            </div>
          </div>
        </>,
        document.body
      )}
      {eventDatePickerOpen && createPortal(
        <>
          <div 
            className="person-date-picker-overlay"
            onClick={() => setEventDatePickerOpen(false)}
            style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999998 }}
          />
          <div 
            className="person-date-picker"
            style={{
              position: 'fixed',
              top: (() => {
                const inputRect = eventDateInputRef.current?.getBoundingClientRect();
                if (!inputRect) {
                  return eventDatePickerPosition.top > 0 ? `${eventDatePickerPosition.top}px` : '50%';
                }
                const calendarHeight = 320;
                const viewportHeight = window.innerHeight;
                const spaceBelow = viewportHeight - inputRect.bottom - 8;
                const spaceAbove = inputRect.top - 8;
                const minSpace = 8;
                
                // If not enough space below but enough above, show above
                if (spaceBelow < calendarHeight && spaceAbove >= calendarHeight) {
                  return `${Math.max(minSpace, inputRect.top - calendarHeight - 8)}px`;
                }
                // If not enough space below and above, position from bottom with margin
                if (spaceBelow < calendarHeight && spaceAbove < calendarHeight) {
                  return `${Math.max(minSpace, viewportHeight - calendarHeight - minSpace)}px`;
                }
                // Default: show below, but ensure it doesn't go off-screen
                const topPosition = inputRect.bottom + 8;
                const maxTop = viewportHeight - calendarHeight - minSpace;
                return `${Math.min(Math.max(topPosition, minSpace), maxTop)}px`;
              })(),
              left: (() => {
                const inputRect = eventDateInputRef.current?.getBoundingClientRect();
                if (!inputRect) {
                  return eventDatePickerPosition.left > 0 ? `${eventDatePickerPosition.left}px` : '50%';
                }
                const calendarWidth = 300;
                const viewportWidth = window.innerWidth;
                const spaceRight = viewportWidth - inputRect.left;
                const spaceLeft = inputRect.left;
                
                // If calendar would overflow right edge, align to right edge or center
                if (spaceRight < calendarWidth && spaceLeft < calendarWidth) {
                  return `${Math.max(8, (viewportWidth - calendarWidth) / 2)}px`;
                }
                if (spaceRight < calendarWidth) {
                  return `${Math.max(8, viewportWidth - calendarWidth - 8)}px`;
                }
                return `${Math.max(8, inputRect.left)}px`;
              })(),
              zIndex: 999999,
              visibility: 'visible',
              opacity: 1,
              display: 'block',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="person-date-picker-header">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const prev = new Date(eventDateCalendarMonth);
                  prev.setMonth(prev.getMonth() - 1);
                  setEventDateCalendarMonth(prev);
                }}
                className="person-date-picker-nav"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
              </button>
              <div className="person-date-picker-month">
                {eventDateCalendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const next = new Date(eventDateCalendarMonth);
                  next.setMonth(next.getMonth() + 1);
                  setEventDateCalendarMonth(next);
                }}
                className="person-date-picker-nav"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            </div>
            <div className="person-date-picker-weekdays">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day, idx) => (
                <div key={idx} className="person-date-picker-weekday">{day}</div>
              ))}
            </div>
            <div className="person-date-picker-days">
              {getCalendarDays(eventDateCalendarMonth).map((day, idx) => {
                const isCurrentMonth = day.getMonth() === eventDateCalendarMonth.getMonth();
                const isSelected = form.eventDate && formatDateYYYYMMDD(day) === form.eventDate;
                const isToday = formatDateYYYYMMDD(day) === formatDateYYYYMMDD(new Date());
                return (
                  <div
                    key={idx}
                    className={`person-date-picker-day ${isCurrentMonth ? '' : 'other-month'} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleChange('eventDate', formatDateYYYYMMDD(day));
                      setEventDatePickerOpen(false);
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
                onClick={(e) => {
                  e.stopPropagation();
                  handleChange('eventDate', '');
                  setEventDatePickerOpen(false);
                }}
                className="person-date-picker-clear"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const today = new Date();
                  handleChange('eventDate', formatDateYYYYMMDD(today));
                  setEventDateCalendarMonth(today);
                  setEventDatePickerOpen(false);
                }}
                className="person-date-picker-today"
              >
                Today
              </button>
            </div>
          </div>
        </>,
        document.body
      )}

      {/* Duplicate Detection Toast Notification */}
      {showDuplicateToast && duplicatePerson && pendingPayload && createPortal(
        <div className="person-duplicate-toast-overlay" onClick={() => setShowDuplicateToast(false)}>
          <div className="person-duplicate-toast" onClick={(e) => e.stopPropagation()}>
            <div className="person-duplicate-toast-icon-wrapper">
              <svg className="person-duplicate-toast-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="12" cy="12" r="10" stroke="#DC2626" strokeWidth="2" fill="none"/>
                <path d="M12 8V12M12 16H12.01" stroke="#DC2626" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </div>
            <div className="person-duplicate-toast-content">
              <div className="person-duplicate-toast-message">{getDuplicateMessage()}</div>
            </div>
            <div className="person-duplicate-toast-actions">
              <button 
                className="person-duplicate-toast-ok-btn" 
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
      {showMergeModal && duplicatePerson && pendingPayload && (
        <MergePersonModal
          isOpen={showMergeModal}
          onClose={handleMergeModalClose}
          onMerge={handleMerge}
          onCreateNew={handleCreateNewAnyway}
          existingPerson={duplicatePerson}
          newPersonData={{
            name: pendingPayload.name || '',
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
    </>
  );
}

