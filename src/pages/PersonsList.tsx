import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { personsApi } from '../services/api';
import { dealsApi } from '../services/deals';
import type { Deal } from '../types/deal';
import type { Person, PersonFilters, FilterMeta, PersonFilterCondition, SavedPersonFilter } from '../types/person';
import FilterModal, { FilterCondition } from '../components/FilterModal';
import FilterChip from '../components/FilterChip';
import ColumnMenu from '../components/ColumnMenu';
import BulkEditModal from '../components/BulkEditModal';
import AddPersonModal from '../components/AddPersonModal';
import Loader from '../components/Loader';
import { clearAuthSession, getStoredUser } from '../utils/authToken';
import { exportPersonsToExcel } from '../utils/exportPersonsToExcel';
import './PersonsList.css';

const formatDateFromInput = (yyyyMMdd: string): string => {
  const [y, m, d] = yyyyMMdd.split('-');
  return `${d}/${m}/${y}`;
};

// Helper function to format date as YYYY-MM-DD
const formatDateYYYYMMDD = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Type guard to check if a value is an object with a name property
const hasNameProperty = (value: any): value is { name: string } => {
  return value && typeof value === 'object' && 'name' in value && typeof value.name === 'string';
};

// Calculate days difference between today and the provided date
const calculateDaysAway = (dateValue?: string | null): number | null => {
  if (!dateValue) return null;

  let targetDate: Date | null = null;
  if (/^\d{4}-\d{2}-\d{2}/.test(dateValue)) {
    targetDate = new Date(dateValue);
  } else if (dateValue.includes('/')) {
    const parts = dateValue.split('/');
    if (parts.length === 3) {
      const [d, m, y] = parts;
      targetDate = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
    }
  } else {
    const parsed = new Date(dateValue);
    if (!Number.isNaN(parsed.getTime())) {
      targetDate = parsed;
    }
  }

  if (!targetDate || Number.isNaN(targetDate.getTime())) {
    return null;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  targetDate.setHours(0, 0, 0, 0);

  const diffTime = targetDate.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  return diffDays;
};

// Format days away text
const formatDaysAway = (days: number): string => {
  if (days < 0) return `${Math.abs(days)} days ago`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${days} days away`;
};

const FILTERS_STORAGE_KEY = 'persons-list-filters';

// Helper function to load filters from localStorage
const loadFiltersFromStorage = (): PersonFilters => {
  try {
    const stored = localStorage.getItem(FILTERS_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      // Ensure page is reset to 0 on load (don't persist page number)
      return { ...parsed, page: 0 };
    }
  } catch (error) {
    console.error('Failed to load filters from localStorage:', error);
  }
  // Default to "Last 7 days" if no saved filters
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const startDate = new Date(today);
  startDate.setDate(startDate.getDate() - 7);
  const endDate = new Date(today);
  endDate.setHours(23, 59, 59, 999);
  
  // Format dates as DD/MM/YYYY for the API
  const formatDateDDMMYYYY = (date: Date): string => {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  };
  
  return { 
    page: 0, 
    size: 100,
    leadFrom: formatDateDDMMYYYY(startDate),
    leadTo: formatDateDDMMYYYY(endDate),
  };
};

// Helper function to save filters to localStorage
const saveFiltersToStorage = (filters: PersonFilters) => {
  try {
    // Don't save page number to localStorage (always start at page 0 on refresh)
    const { page, ...filtersToSave } = filters;
    localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filtersToSave));
  } catch (error) {
    console.error('Failed to save filters to localStorage:', error);
  }
};

export default function PersonsList() {
  const navigate = useNavigate();
  const location = useLocation();
  const [persons, setPersons] = useState<Person[]>([]);
  const [allDeals, setAllDeals] = useState<any[]>([]); // Store deals from optimized API for client-side filtering
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filters, setFilters] = useState<PersonFilters>(loadFiltersFromStorage());
  const hasLoadedOnce = useRef(false);
  const hasHandledOpenModal = useRef(false);
  const previousPathnameRef = useRef<string>(location.pathname);
  const [filterMeta, setFilterMeta] = useState<FilterMeta | null>(null);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loadedCount, setLoadedCount] = useState(0); // Track actual loaded count (before client-side filtering)
  const currentPageRef = useRef(0);
  const hasMoreRef = useRef(true);
  const filtersRef = useRef<PersonFilters>(filters);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement>(null);
  const [activeCustomFilters, setActiveCustomFilters] = useState<PersonFilterCondition[]>([]);
  const [savedFilters, setSavedFilters] = useState<SavedPersonFilter[]>([]);
  const [activeFilterName, setActiveFilterName] = useState<string | null>(null);
  const [showDeleteSuccess, setShowDeleteSuccess] = useState<boolean>(false);
  const [deletedPersonsCount, setDeletedPersonsCount] = useState<number>(0);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<boolean>(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [pendingBulkDelete, setPendingBulkDelete] = useState<boolean>(false);
  const [columnMenu, setColumnMenu] = useState<{
    isOpen: boolean;
    columnName: string;
    position: { top: number; left: number };
  } | null>(null);
  const [hiddenColumns, setHiddenColumns] = useState<Set<string>>(new Set());
  const [sortConfig, setSortConfig] = useState<{ field: string; direction: 'asc' | 'desc' } | null>(null);
  const [selectedPersons, setSelectedPersons] = useState<Set<number>>(new Set());
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [isAddPersonOpen, setIsAddPersonOpen] = useState(false);
  const [editPerson, setEditPerson] = useState<Person | null>(null);
  // Map to store deal counts per person (personId -> count)
  const [personDealCounts, setPersonDealCounts] = useState<Map<number, number>>(new Map());
  // Multi-select dropdown states
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [isOrganizationDropdownOpen, setIsOrganizationDropdownOpen] = useState(false);
  const [isManagerDropdownOpen, setIsManagerDropdownOpen] = useState(false);
  const [isLabelDropdownOpen, setIsLabelDropdownOpen] = useState(false);
  // Tooltip states for multi-select
  const [tooltipContent, setTooltipContent] = useState<string | null>(null);
  const [tooltipPosition, setTooltipPosition] = useState<{ x: number; y: number } | null>(null);
  // Date range filter states
  const [dateRange, setDateRange] = useState<{ start: string; end: string }>(() => {
    // Load from localStorage or default to "Last 7 days"
    try {
      const stored = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.leadFrom && parsed.leadTo) {
          // Convert DD/MM/YYYY to YYYY-MM-DD
          const convertToYYYYMMDD = (ddmmyyyy: string): string => {
            const parts = ddmmyyyy.split('/');
            if (parts.length === 3) {
              const [d, m, y] = parts;
              return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
            }
            return '';
          };
          return {
            start: convertToYYYYMMDD(parsed.leadFrom),
            end: convertToYYYYMMDD(parsed.leadTo),
          };
        }
      }
    } catch (error) {
      console.error('Failed to load date range from localStorage:', error);
    }
    // Default to "Last 7 days"
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - 7);
    const endDate = new Date(today);
    endDate.setHours(23, 59, 59, 999);
    return {
      start: formatDateYYYYMMDD(startDate),
      end: formatDateYYYYMMDD(endDate),
    };
  });
  const [selectedDateRangeOption, setSelectedDateRangeOption] = useState<string>(() => {
    // Check if localStorage has a saved date range, otherwise default to "Last 7 days"
    try {
      const stored = localStorage.getItem(FILTERS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed.leadFrom && parsed.leadTo) {
          // If there's a saved date range, don't set a preset option
          return '';
        }
      }
    } catch (error) {
      console.error('Failed to load date range option from localStorage:', error);
    }
    // Default to "Last 7 days"
    return 'Last 7 days';
  });
  const [isDateRangeDropdownOpen, setIsDateRangeDropdownOpen] = useState(false);
  const [isDateRangeModalOpen, setIsDateRangeModalOpen] = useState(false);
  const dateRangeDropdownRef = useRef<HTMLDivElement>(null);
  const [isCustomizeOpen, setIsCustomizeOpen] = useState(false);
  const [customizePos, setCustomizePos] = useState<{ x: number; y: number } | null>(null);
  const [tempHiddenColumns, setTempHiddenColumns] = useState<Set<string>>(new Set());
  const [rowMenu, setRowMenu] = useState<{ rowId: number; x: number; y: number } | null>(null);
  const [customizeSearch, setCustomizeSearch] = useState('');
  const [isAddCustomOpen, setIsAddCustomOpen] = useState(false);
  const [newField, setNewField] = useState<{ name: string; type: 'text' | 'date' | 'select' | '' }>({ name: '', type: '' });
  // Draggable column order (excludes the checkbox column)
  const defaultColumnsOrder = ['name','instagramId','source','subSource','email','phone','label','category','organization','manager','venue','eventDate','leadDate'];
  const [columnOrder, setColumnOrder] = useState<string[]>(defaultColumnsOrder);
  
  // Ensure category is always in columnOrder (in case user customized columns before category was added)
  useEffect(() => {
    if (!columnOrder.includes('category')) {
      const labelIndex = columnOrder.indexOf('label');
      if (labelIndex >= 0) {
        const newOrder = [...columnOrder];
        newOrder.splice(labelIndex + 1, 0, 'category');
        setColumnOrder(newOrder);
      } else {
        setColumnOrder([...columnOrder, 'category']);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only run once on mount
  const [draggingColumn, setDraggingColumn] = useState<string | null>(null);

  const normalizeConditionValue = (field: string, value: string): string => {
    if (!value) return value;
    // Remove leading/trailing whitespace and tab characters
    let normalized = value.trim().replace(/\t/g, '');
    // leadDate, dateFrom, dateTo, createdDate need DD/MM/YYYY format for backend
    const needsDateFormat = ['leadDate', 'dateFrom', 'dateTo', 'createdDate'].includes(field);
    if (needsDateFormat && normalized.includes('-')) {
      return formatDateFromInput(normalized);
    }
    // eventDate should stay in YYYY-MM-DD format (backend expects this format)
    // No conversion needed for eventDate
    return normalized;
  };

  // Helper function to format Instagram ID and create Instagram URL
  const getInstagramUrl = (instagramId: string | null | undefined): string | null => {
    if (!instagramId || !instagramId.trim()) return null;
    // Remove @ if present and trim whitespace
    const cleanedId = instagramId.replace(/^@/, '').trim();
    if (!cleanedId) return null;
    return `https://www.instagram.com/${cleanedId}/`;
  };

  const toBackendConditions = (conditions: FilterCondition[]): PersonFilterCondition[] =>
    conditions
      .filter(condition => condition.field && condition.value)
      .map(condition => ({
        field: condition.field,
        operator: condition.operator,
        value: normalizeConditionValue(condition.field, condition.value),
      }));

  const operatorLabels: Record<string, string> = {
    equals: 'is',
    contains: 'contains',
    startsWith: 'starts with',
    notEquals: 'is not',
    after: 'after',
    before: 'before',
    between: 'between',
  };

  const getOperatorLabel = (operator: string): string => operatorLabels[operator] || operator;


  const loadFilterMeta = async () => {
    try {
      const meta = await personsApi.getFilters();
      setFilterMeta(meta);
    } catch (error) {
      console.error('Failed to load filter metadata:', error);
    }
  };

  const loadSavedFilters = async () => {
    try {
      const filters = await personsApi.listCustomFilters();
      setSavedFilters(filters);
    } catch (error) {
      console.error('Failed to load saved filters:', error);
    }
  };

  // Update deal counts from loaded deals (no separate API call needed)
  useEffect(() => {
    // Count deals per person from the deals we already loaded
    const counts = new Map<number, number>();
    allDeals.forEach((deal: Deal) => {
      if (deal.personId) {
        const currentCount = counts.get(deal.personId) || 0;
        counts.set(deal.personId, currentCount + 1);
      }
    });
    setPersonDealCounts(counts);
  }, [allDeals]);

  const isLoadingRef = useRef(false);
  
  // Keep filtersRef in sync with filters state
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  // Deals are now loaded via the optimized API, so we don't need a separate loading state
  const [dealsLoading, setDealsLoading] = useState(false);

  const loadPersons = useCallback(async (filtersToUse?: PersonFilters, append: boolean = false) => {
    // Prevent multiple simultaneous loads using ref
    if (isLoadingRef.current) {
      console.log('Already loading, skipping...');
      return;
    }
    
    isLoadingRef.current = true;
    
    // Use the provided filters or fall back to current filters state
    const activeFilters = filtersToUse || filtersRef.current;
    
    // Deals are now loaded with persons via the optimized API, so no need to wait
    // This check can be removed, but keeping it for safety in case deals array is empty
    if (activeFilters.dealSource && allDeals.length === 0 && !hasLoadedOnce.current) {
      // On first load, deals will come with the response, so continue
    }
    
    // For infinite scroll, calculate page number
    const pageToUse = append ? currentPageRef.current + 1 : 0;
    const filtersWithPagination: PersonFilters = { ...activeFilters, page: pageToUse, size: 200 }; // Use 200 per page as per new API
    
    // Use loading state only for initial load, loadingMore for appending
    if (!hasLoadedOnce.current) {
      setLoading(true);
    } else if (append) {
      setLoadingMore(true);
    }
    
    try {
      console.log('Loading persons with filters:', filtersWithPagination, 'append:', append);
      // Use the new optimized API that returns persons with deals and activities
      const response = await personsApi.withDetails(filtersWithPagination);
      console.log('Persons with Details API response:', {
        page: response.pagination.page,
        totalPersons: response.totalPersons,
        paginationTotalElements: response.pagination.totalElements,
        personsLength: response.persons?.length || 0,
        dealsLength: response.deals?.length || 0,
        activitiesLength: response.activities?.length || 0,
        firstPerson: response.persons?.[0]?.name || 'none',
        requestedPage: pageToUse
      });
      
      // Store deals from the response
      if (append) {
        // Merge deals, avoiding duplicates
        setAllDeals(prev => {
          const existingIds = new Set(prev.map(d => d.id));
          const newDeals = response.deals.filter(d => !existingIds.has(d.id));
          return [...prev, ...newDeals];
        });
      } else {
        // Replace deals on initial load or filter change
        setAllDeals(response.deals || []);
      }
      
      // Only update if we got valid data
      if (response && response.persons) {
        const personsPage = response.persons;
        console.log('[loadPersons] Processing response:', {
          personsCount: personsPage.length,
          hasPipelineIds: !!(filtersWithPagination.pipelineId),
          pipelineIds: filtersWithPagination.pipelineId,
        });

        if (append) {
          // Update totalElements from API response (backend total count)
          setTotalElements(response.totalPersons || response.pagination.totalElements || 0);
          
          // Update loaded count: add the new persons from API response (before any filtering)
          setLoadedCount(prevLoaded => prevLoaded + response.persons.length);
          
          // Append new data to existing data - use functional update to get current persons
          setPersons(prev => {
            const existingIds = new Set(prev.map(p => p.id));
            const newContent = personsPage.filter(p => !existingIds.has(p.id));
            const mergedContent = [...prev, ...newContent];
            
            // If no new items arrived or we've already loaded all items, stop pagination
            if (newContent.length === 0 || mergedContent.length >= (response.pagination.totalElements ?? mergedContent.length)) {
              setHasMore(false);
              hasMoreRef.current = false;
            }
            
            // Apply deal source filter if active
            let filteredContent = mergedContent;
            if (activeFilters.dealSource && allDeals.length > 0) {
              const personIdsWithDealSource = new Set(
                allDeals
                  .filter(deal => deal.source === activeFilters.dealSource && deal.personId)
                  .map(deal => deal.personId)
              );
              filteredContent = mergedContent.filter(person => 
                personIdsWithDealSource.has(person.id)
              );
            }
            
            // Apply client-side filtering for name, phone, instagramId, email fields
            // This ensures accurate filtering regardless of backend q parameter behavior
            if (activeCustomFilters.length > 0) {
              filteredContent = filteredContent.filter(person => {
                return activeCustomFilters.every(condition => {
                  if (!condition.field || !condition.value) return true;
                  
                  const field = condition.field;
                  const operator = condition.operator;
                  // Normalize value: trim, remove tabs, and handle whitespace
                  const value = normalizeConditionValue(field, condition.value);
                  if (!value) return true; // Skip empty values
                  
                  // For exact matches (equals operator), do strict client-side filtering
                  if (operator === 'equals') {
                    if (field === 'name') {
                      const personName = person.name?.trim().toLowerCase() || '';
                      const filterValue = value.trim().toLowerCase();
                      return personName === filterValue;
                    }
                    if (field === 'phone') {
                      const personPhone = person.phone?.replace(/\s+/g, '').toLowerCase() || '';
                      const filterPhone = value.replace(/\s+/g, '').toLowerCase();
                      return personPhone === filterPhone;
                    }
                    if (field === 'instagramId') {
                      const personInsta = person.instagramId?.trim().replace(/^@/, '').toLowerCase() || '';
                      const filterInsta = value.trim().replace(/^@/, '').toLowerCase();
                      return personInsta === filterInsta;
                    }
                    if (field === 'email') {
                      const personEmail = person.email?.trim().toLowerCase() || '';
                      const filterEmail = value.trim().toLowerCase();
                      return personEmail === filterEmail;
                    }
                    if (field === 'eventDate') {
                      // Compare dates in YYYY-MM-DD format
                      const personEventDate = person.eventDate ? person.eventDate.split('T')[0] : '';
                      const filterDate = value.includes('T') ? value.split('T')[0] : value;
                      return personEventDate === filterDate;
                    }
                  }
                  
                  // For contains operator, do client-side filtering for accuracy
                  if (operator === 'contains') {
                    if (field === 'name') {
                      const personName = person.name?.toLowerCase() || '';
                      const filterValue = value.toLowerCase();
                      return personName.includes(filterValue);
                    }
                    if (field === 'phone') {
                      const personPhone = person.phone?.replace(/\s+/g, '').toLowerCase() || '';
                      const filterPhone = value.replace(/\s+/g, '').toLowerCase();
                      return personPhone.includes(filterPhone);
                    }
                    if (field === 'instagramId') {
                      const personInsta = person.instagramId?.trim().replace(/^@/, '').toLowerCase() || '';
                      const filterInsta = value.trim().replace(/^@/, '').toLowerCase();
                      return personInsta.includes(filterInsta);
                    }
                    if (field === 'email') {
                      const personEmail = person.email?.toLowerCase() || '';
                      const filterEmail = value.toLowerCase();
                      return personEmail.includes(filterEmail);
                    }
                  }
                  
                  // For startsWith operator
                  if (operator === 'startsWith') {
                    if (field === 'name') {
                      const personName = person.name?.toLowerCase() || '';
                      const filterValue = value.toLowerCase();
                      return personName.startsWith(filterValue);
                    }
                    if (field === 'phone') {
                      const personPhone = person.phone?.replace(/\s+/g, '').toLowerCase() || '';
                      const filterPhone = value.replace(/\s+/g, '').toLowerCase();
                      return personPhone.startsWith(filterPhone);
                    }
                    if (field === 'instagramId') {
                      const personInsta = person.instagramId?.trim().replace(/^@/, '').toLowerCase() || '';
                      const filterInsta = value.trim().replace(/^@/, '').toLowerCase();
                      return personInsta.startsWith(filterInsta);
                    }
                    if (field === 'email') {
                      const personEmail = person.email?.toLowerCase() || '';
                      const filterEmail = value.toLowerCase();
                      return personEmail.startsWith(filterEmail);
                    }
                  }
                  
                  // For date operators (after, before)
                  if (field === 'eventDate') {
                    const personEventDate = person.eventDate ? person.eventDate.split('T')[0] : '';
                    const filterDate = value.includes('T') ? value.split('T')[0] : value;
                    if (!personEventDate) return false; // No date means it doesn't match
                    
                    if (operator === 'after') {
                      return personEventDate > filterDate;
                    }
                    if (operator === 'before') {
                      return personEventDate < filterDate;
                    }
                  }
                  
                  // For other fields, return true (they're handled by backend or other filters)
                  return true;
                });
              });
            }
            
            // Don't update totalElements here - it should come from API response
            return filteredContent;
          });
        } else {
          // Replace data (initial load or filter change)
          let filteredContent = personsPage;
          
          // Client-side filtering by deal source
          if (activeFilters.dealSource && allDeals.length > 0) {
            console.log('Filtering persons by deal source:', activeFilters.dealSource, 'Total deals:', allDeals.length);
            const personIdsWithDealSource = new Set(
              allDeals
                .filter(deal => deal.source === activeFilters.dealSource && deal.personId)
                .map(deal => deal.personId)
            );
            console.log('Person IDs with deal source:', Array.from(personIdsWithDealSource));
            filteredContent = personsPage.filter(person => 
              personIdsWithDealSource.has(person.id)
            );
            console.log('Filtered persons count:', filteredContent.length, 'from', personsPage.length);
          }
          
          // Client-side filtering for name, phone, instagramId, email fields
          // This ensures accurate filtering regardless of backend q parameter behavior
          if (activeCustomFilters.length > 0) {
            filteredContent = filteredContent.filter(person => {
              return activeCustomFilters.every(condition => {
                if (!condition.field || !condition.value) return true;
                
                const field = condition.field;
                const operator = condition.operator;
                // Normalize value: trim, remove tabs, and handle whitespace
                const value = normalizeConditionValue(field, condition.value);
                if (!value) return true; // Skip empty values
                
                // For exact matches (equals operator), do strict client-side filtering
                if (operator === 'equals') {
                  if (field === 'name') {
                    const personName = person.name?.trim().toLowerCase() || '';
                    const filterValue = value.trim().toLowerCase();
                    return personName === filterValue;
                  }
                  if (field === 'phone') {
                    const personPhone = person.phone?.replace(/\s+/g, '').toLowerCase() || '';
                    const filterPhone = value.replace(/\s+/g, '').toLowerCase();
                    return personPhone === filterPhone;
                  }
                  if (field === 'instagramId') {
                    const personInsta = person.instagramId?.trim().replace(/^@/, '').toLowerCase() || '';
                    const filterInsta = value.trim().replace(/^@/, '').toLowerCase();
                    return personInsta === filterInsta;
                  }
                  if (field === 'email') {
                    const personEmail = person.email?.trim().toLowerCase() || '';
                    const filterEmail = value.trim().toLowerCase();
                    return personEmail === filterEmail;
                  }
                  if (field === 'eventDate') {
                    // Compare dates in YYYY-MM-DD format
                    const personEventDate = person.eventDate ? person.eventDate.split('T')[0] : '';
                    const filterDate = value.includes('T') ? value.split('T')[0] : value;
                    return personEventDate === filterDate;
                  }
                }
                
                // For contains operator, do client-side filtering for accuracy
                if (operator === 'contains') {
                  if (field === 'name') {
                    const personName = person.name?.toLowerCase() || '';
                    const filterValue = value.toLowerCase();
                    return personName.includes(filterValue);
                  }
                  if (field === 'phone') {
                    const personPhone = person.phone?.replace(/\s+/g, '').toLowerCase() || '';
                    const filterPhone = value.replace(/\s+/g, '').toLowerCase();
                    return personPhone.includes(filterPhone);
                  }
                  if (field === 'instagramId') {
                    const personInsta = person.instagramId?.trim().replace(/^@/, '').toLowerCase() || '';
                    const filterInsta = value.trim().replace(/^@/, '').toLowerCase();
                    return personInsta.includes(filterInsta);
                  }
                  if (field === 'email') {
                    const personEmail = person.email?.toLowerCase() || '';
                    const filterEmail = value.toLowerCase();
                    return personEmail.includes(filterEmail);
                  }
                }
                
                // For startsWith operator
                if (operator === 'startsWith') {
                  if (field === 'name') {
                    const personName = person.name?.toLowerCase() || '';
                    const filterValue = value.toLowerCase();
                    return personName.startsWith(filterValue);
                  }
                  if (field === 'phone') {
                    const personPhone = person.phone?.replace(/\s+/g, '').toLowerCase() || '';
                    const filterPhone = value.replace(/\s+/g, '').toLowerCase();
                    return personPhone.startsWith(filterPhone);
                  }
                  if (field === 'instagramId') {
                    const personInsta = person.instagramId?.trim().replace(/^@/, '').toLowerCase() || '';
                    const filterInsta = value.trim().replace(/^@/, '').toLowerCase();
                    return personInsta.startsWith(filterInsta);
                  }
                  if (field === 'email') {
                    const personEmail = person.email?.toLowerCase() || '';
                    const filterEmail = value.toLowerCase();
                    return personEmail.startsWith(filterEmail);
                  }
                }
                
                // For date operators (after, before)
                if (field === 'eventDate') {
                  const personEventDate = person.eventDate ? person.eventDate.split('T')[0] : '';
                  const filterDate = value.includes('T') ? value.split('T')[0] : value;
                  if (!personEventDate) return false; // No date means it doesn't match
                  
                  if (operator === 'after') {
                    return personEventDate > filterDate;
                  }
                  if (operator === 'before') {
                    return personEventDate < filterDate;
                  }
                }
                
                // For other fields, return true (they're handled by backend or other filters)
                return true;
              });
            });
          }
          
          setPersons(filteredContent);
          setHasMore(true);
          hasMoreRef.current = true;
          
          // Update loaded count: use the actual persons count from API response (before client-side filtering)
          setLoadedCount(response.persons.length);
          
          // Use totalPersons from API response (backend total count)
          setTotalElements(response.totalPersons || response.pagination.totalElements || 0);
          console.log('[loadPersons] Using API totalPersons:', {
            totalPersons: response.totalPersons,
            paginationTotalElements: response.pagination.totalElements,
            displayedPersons: filteredContent.length,
          });
        }
        
        // totalElements is set from API response in both append and non-append cases
        setTotalPages(response.pagination.totalPages || 0);
        // Use the page from response, but ensure it matches what we requested
        const responsePage = response.pagination.page ?? pageToUse;
        currentPageRef.current = responsePage;
        setCurrentPage(responsePage);
        
        // Update hasMore based on whether there are more pages
        const hasMorePages = response.pagination.hasNext;
        const totalCount = response.pagination.totalElements ?? response.persons.length;
        // For append, we'll update hasMore inside the setPersons callback
        if (!append) {
          const finalHasMore = hasMorePages && response.persons.length < totalCount;
          setHasMore(finalHasMore);
          hasMoreRef.current = finalHasMore;
        }
        
        hasLoadedOnce.current = true;
      } else {
        console.warn('Invalid response from API:', response);
      }
    } catch (error: any) {
      console.error('Failed to load persons:', error);
      // Don't clear existing data on error - keep what we have
      // Only clear if it's the first load
      if (!hasLoadedOnce.current) {
        setPersons([]);
        setLoadedCount(0);
      }
      if (error?.response?.status === 401) {
        clearAuthSession();
        navigate('/login', { replace: true });
      }
    } finally {
      isLoadingRef.current = false;
      setLoading(false);
      setLoadingMore(false);
    }
  }, [navigate, allDeals, dealsLoading, activeCustomFilters]);

  // Function to load a specific page
  const loadPage = useCallback(async (pageNumber: number) => {
    const activeFilters = filtersRef.current;
    const filtersWithPagination = { ...activeFilters, page: pageNumber, size: 200 };
    
    setLoading(true);
    
    try {
      const response = await personsApi.withDetails(filtersWithPagination);
      if (response && response.persons) {
        setPersons(response.persons);
        setAllDeals(response.deals || []);
        setTotalElements(response.totalPersons || response.pagination.totalElements || 0);
        setTotalPages(response.pagination.totalPages || 0);
        const responsePage = response.pagination.page ?? pageNumber;
        currentPageRef.current = responsePage;
        setCurrentPage(responsePage);
        setHasMore(response.pagination.hasNext);
        hasMoreRef.current = response.pagination.hasNext;
        hasLoadedOnce.current = true;
        
        // Calculate loaded count: (pageNumber + 1) * pageSize, but cap at totalElements
        const pageSize = 200;
        const calculatedLoadedCount = (responsePage + 1) * pageSize;
        const totalCount = response.totalPersons || response.pagination.totalElements || 0;
        const actualLoadedCount = Math.min(calculatedLoadedCount, totalCount);
        setLoadedCount(actualLoadedCount);
      }
    } catch (error: any) {
      console.error('Failed to load persons:', error);
      if (error?.response?.status === 401) {
        clearAuthSession();
        navigate('/login', { replace: true });
      }
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  // Handler for next page
  const handleNextPage = useCallback(() => {
    if (currentPage < totalPages - 1) {
      loadPage(currentPage + 1);
    }
  }, [currentPage, totalPages, loadPage]);

  // Handler for previous page
  const handlePrevPage = useCallback(() => {
    if (currentPage > 0) {
      loadPage(currentPage - 1);
    }
  }, [currentPage, loadPage]);

  useEffect(() => {
    loadFilterMeta();
    loadSavedFilters();
  }, []);

  // Close filter dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterDropdownOpen(false);
      }
    };

    if (isFilterDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isFilterDropdownOpen]);

  // Load all deals when dealSource filter is active
  useEffect(() => {
    if (filters.dealSource) {
      setDealsLoading(true);
      dealsApi.list()
        .then((response) => {
          const deals = Array.isArray(response) ? response : response.deals;
          setAllDeals(deals);
          setDealsLoading(false);
        })
        .catch(() => {
          setAllDeals([]);
          setDealsLoading(false);
        });
    } else {
      setAllDeals([]);
      setDealsLoading(false);
    }
  }, [filters.dealSource]);

  // Reset filters when component mounts if localStorage was cleared (navigated back from another page)
  // This runs on mount to check if we should reset filters
  useEffect(() => {
    // Check if we're on the persons page and localStorage is empty
    // This indicates we navigated back from another page (localStorage was cleared)
    const currentPath = location.pathname;
    if (currentPath === '/persons' || currentPath === '/persons/') {
      try {
        const stored = localStorage.getItem(FILTERS_STORAGE_KEY);
        if (!stored) {
          // localStorage is empty, explicitly reset all filters to default
          // This happens when navigating back from another page
          // Default to "Last 7 days"
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const startDate = new Date(today);
          startDate.setDate(startDate.getDate() - 7);
          const endDate = new Date(today);
          endDate.setHours(23, 59, 59, 999);
          
          // Format dates as DD/MM/YYYY for the API
          const formatDateDDMMYYYY = (date: Date): string => {
            const day = String(date.getDate()).padStart(2, '0');
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const year = date.getFullYear();
            return `${day}/${month}/${year}`;
          };
          
          const defaultFilters: PersonFilters = { 
            page: 0, 
            size: filters.size || 100,
            leadFrom: formatDateDDMMYYYY(startDate),
            leadTo: formatDateDDMMYYYY(endDate),
          };
          // Explicitly clear all filter properties to ensure UI updates
          console.log('Resetting filters - localStorage is empty (navigated back from another page)');
          // Force a complete reset by setting filters to a new object
          setFilters(defaultFilters);
        }
        // If localStorage has filters, they were already loaded in useState initialization
        // This means it's a page reload, so keep the filters
      } catch (error) {
        console.error('Failed to check/reset filters on mount:', error);
      }
    }
    // Only run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Check if modal should be opened from navigation state
  useEffect(() => {
    const state = location.state as any;
    const shouldOpen = state?.openModal === true;
    
    // Only open if we have openModal in state, modal is not already open, and we haven't handled it yet
    if (shouldOpen && !isAddPersonOpen && !hasHandledOpenModal.current) {
      hasHandledOpenModal.current = true;
      setIsAddPersonOpen(true);
      // Clear the state immediately using requestAnimationFrame to ensure it happens after state update
      requestAnimationFrame(() => {
        navigate(location.pathname, { replace: true, state: {} });
      });
    }
  }, [location.pathname, location.state, isAddPersonOpen, navigate]);
  
  // Reset the ref when modal is closed and state is cleared
  useEffect(() => {
    if (!isAddPersonOpen) {
      const state = location.state as any;
      if (!state?.openModal && hasHandledOpenModal.current) {
        // Small delay to ensure state is fully cleared
        const timer = setTimeout(() => {
          hasHandledOpenModal.current = false;
        }, 100);
        return () => clearTimeout(timer);
      }
    }
  }, [isAddPersonOpen, location.state]);

  // Save filters to localStorage whenever they change (except page changes)
  useEffect(() => {
    // Only save if we've loaded data at least once (to avoid saving on initial mount)
    // This ensures we don't save empty/default filters on first render
    if (hasLoadedOnce.current) {
      saveFiltersToStorage(filters);
    }
  }, [filters]);

  // Clear filters from localStorage when navigating away from Persons page
  useEffect(() => {
    const currentPath = location.pathname;
    const previousPath = previousPathnameRef.current;
    
    // If we were on the persons page and now we're on a different page, clear filters
    if ((previousPath === '/persons' || previousPath === '/persons/') && 
        currentPath !== '/persons' && currentPath !== '/persons/') {
      try {
        localStorage.removeItem(FILTERS_STORAGE_KEY);
        console.log('Cleared filters from localStorage - navigated away from Persons page');
    } catch (error) {
        console.error('Failed to clear filters from localStorage:', error);
      }
    }
    
    // Update the ref for next comparison
    previousPathnameRef.current = currentPath;
  }, [location.pathname]);

  // Clear localStorage on component unmount (when navigating away)
  // This ensures filters are cleared even if the pathname change detection doesn't fire
  useEffect(() => {
    return () => {
      // Cleanup: clear localStorage when component unmounts
      // This happens when navigating away from the Persons page
      try {
        localStorage.removeItem(FILTERS_STORAGE_KEY);
        console.log('Cleared filters from localStorage - component unmounting (navigating away)');
    } catch (error) {
        console.error('Failed to clear filters from localStorage on unmount:', error);
      }
    };
  }, []);


  // Handle filter changes: load full persons list for every role (no pipeline/org scoping on this page)
  useEffect(() => {
    console.log('[useEffect] Filters changed, loading persons...', filters);
    hasLoadedOnce.current = false;
    setLoadedCount(0);
    currentPageRef.current = 0;
    setCurrentPage(0);
    setHasMore(true);
    hasMoreRef.current = true;
    loadPersons(filters, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);


  // Re-filter persons when allDeals changes (if dealSource filter is active)
  useEffect(() => {
    if (filters.dealSource && allDeals.length > 0 && persons.length > 0 && !dealsLoading) {
      console.log('Re-filtering persons based on loaded deals...', { dealSource: filters.dealSource, dealsCount: allDeals.length, personsCount: persons.length });
      const personIdsWithDealSource = new Set(
        allDeals
          .filter(deal => deal.source === filters.dealSource && deal.personId)
          .map(deal => deal.personId)
      );
      const filteredPersons = persons.filter(person => 
        personIdsWithDealSource.has(person.id)
      );
      console.log('Filtered persons count:', filteredPersons.length, 'from', persons.length);
      if (filteredPersons.length !== persons.length) {
        setPersons(filteredPersons);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allDeals, filters.dealSource, dealsLoading]);

  // Infinite scroll handler - DISABLED in favor of pagination buttons
  // useEffect(() => {
  //   const handleScroll = () => {
  //     // Check if we're near the bottom of the page (within 300px)
  //     const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
  //     const windowHeight = window.innerHeight;
  //     const documentHeight = document.documentElement.scrollHeight;
  //     
  //     // If we're within 300px of the bottom and not already loading
  //     const distanceFromBottom = documentHeight - (scrollTop + windowHeight);
  //     if (distanceFromBottom <= 300) {
  //       // Use refs to get latest values to avoid stale closures
  //       const currentHasMore = hasMoreRef.current;
  //       const currentLoading = loading;
  //       const currentLoadingMore = loadingMore;
  //       
  //       if (currentHasMore && !currentLoading && !currentLoadingMore) {
  //         console.log('[PersonsList] Triggering infinite scroll load:', {
  //           distanceFromBottom,
  //           hasMore: currentHasMore,
  //           loading: currentLoading,
  //           loadingMore: currentLoadingMore,
  //           currentPage: currentPageRef.current
  //         });
  //         // Load next page using current filters
  //         const currentFilters = filtersRef.current;
  //         loadPersons(currentFilters, true);
  //       }
  //     }
  //   };

  //   // Use passive listener for better performance
  //   window.addEventListener('scroll', handleScroll, { passive: true });
  //   return () => {
  //     window.removeEventListener('scroll', handleScroll);
  //   };
  // }, [hasMore, loading, loadingMore, loadPersons]);

  // Close multi-select dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.multi-select-wrapper')) {
        setIsCategoryDropdownOpen(false);
        setIsOrganizationDropdownOpen(false);
        setIsManagerDropdownOpen(false);
        setIsLabelDropdownOpen(false);
      }
      // Close date range dropdown if clicking outside
      if (dateRangeDropdownRef.current && !dateRangeDropdownRef.current.contains(target)) {
        setIsDateRangeDropdownOpen(false);
      }
    };

    if (isCategoryDropdownOpen || isOrganizationDropdownOpen || isManagerDropdownOpen || isLabelDropdownOpen || isDateRangeDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [isCategoryDropdownOpen, isOrganizationDropdownOpen, isManagerDropdownOpen, isLabelDropdownOpen, isDateRangeDropdownOpen]);

  // Close other dropdowns when opening a new one
  const handleCategoryDropdownToggle = () => {
    setIsCategoryDropdownOpen(!isCategoryDropdownOpen);
    setIsOrganizationDropdownOpen(false);
    setIsManagerDropdownOpen(false);
    setIsLabelDropdownOpen(false);
  };

  const handleOrganizationDropdownToggle = () => {
    setIsOrganizationDropdownOpen(!isOrganizationDropdownOpen);
    setIsCategoryDropdownOpen(false);
    setIsManagerDropdownOpen(false);
    setIsLabelDropdownOpen(false);
  };

  const handleManagerDropdownToggle = () => {
    setIsManagerDropdownOpen(!isManagerDropdownOpen);
    setIsCategoryDropdownOpen(false);
    setIsOrganizationDropdownOpen(false);
    setIsLabelDropdownOpen(false);
  };

  const handleLabelDropdownToggle = () => {
    setIsLabelDropdownOpen(!isLabelDropdownOpen);
    setIsCategoryDropdownOpen(false);
    setIsOrganizationDropdownOpen(false);
    setIsManagerDropdownOpen(false);
  };

  // Helper function to format display text (first item + "...")
  const formatMultiSelectDisplay = (selectedNames: string[]): string => {
    if (selectedNames.length === 0) return '';
    if (selectedNames.length === 1) return selectedNames[0];
    return `${selectedNames[0]}...`;
  };

  // Handle tooltip show/hide
  const handleTooltipShow = (event: React.MouseEvent, content: string) => {
    if (!content) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    setTooltipPosition({ x: rect.left, y: rect.bottom + 8 });
    setTooltipContent(content);
  };

  const handleTooltipHide = () => {
    setTooltipContent(null);
    setTooltipPosition(null);
  };

  // Handle date range option selection
  const handleDateRangeOption = (option: string) => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    let startDate: Date;
    let endDate: Date = new Date(today);
    endDate.setHours(23, 59, 59, 999);

    switch (option) {
      case 'today':
        startDate = new Date(today);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Today');
        break;
      case 'yesterday':
        startDate = new Date(today);
        startDate.setDate(startDate.getDate() - 1);
        endDate = new Date(startDate);
        endDate.setHours(23, 59, 59, 999);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Yesterday');
        break;
      case 'thisWeek':
        startDate = new Date(today);
        startDate.setDate(today.getDate() - today.getDay()); // Start of week (Sunday)
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('This week');
        break;
      case 'lastWeek':
        startDate = new Date(today);
        startDate.setDate(today.getDate() - today.getDay() - 7); // Start of last week
        endDate = new Date(startDate);
        endDate.setDate(endDate.getDate() + 6); // End of last week
        endDate.setHours(23, 59, 59, 999);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last week');
        break;
      case 'thisMonth':
        startDate = new Date(today.getFullYear(), today.getMonth(), 1);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('This month');
        break;
      case 'lastMonth':
        startDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        endDate = new Date(today.getFullYear(), today.getMonth(), 0);
        endDate.setHours(23, 59, 59, 999);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last month');
        break;
      case 'last7Days':
        startDate = new Date(today);
        startDate.setDate(startDate.getDate() - 7);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last 7 days');
        break;
      case 'last30Days':
        startDate = new Date(today);
        startDate.setDate(startDate.getDate() - 30);
        setDateRange({
          start: formatDateYYYYMMDD(startDate),
          end: formatDateYYYYMMDD(endDate),
        });
        setSelectedDateRangeOption('Last 30 days');
        break;
      case 'all':
        // Clear date range to show all persons (no date filter)
        setDateRange({ start: '', end: '' });
        setSelectedDateRangeOption('All');
        break;
      case 'custom':
        setIsDateRangeModalOpen(true);
        setIsDateRangeDropdownOpen(false);
        return;
      default:
        return;
    }
    setIsDateRangeDropdownOpen(false);
  };

  const getDateRangeDisplayText = () => {
    if (selectedDateRangeOption) {
      return selectedDateRangeOption;
    }
    if (dateRange.start && dateRange.end) {
      const start = new Date(dateRange.start).toLocaleDateString();
      const end = new Date(dateRange.end).toLocaleDateString();
      return `${start} - ${end}`;
    }
    return 'Select Date Range';
  };

  // Sync dateRange with filters.leadFrom and leadTo
  useEffect(() => {
    if (dateRange.start && dateRange.end) {
      // Convert YYYY-MM-DD to DD/MM/YYYY format for filters
      const startFormatted = formatDateFromInput(dateRange.start);
      const endFormatted = formatDateFromInput(dateRange.end);
      setFilters(prev => ({
        ...prev,
        leadFrom: startFormatted,
        leadTo: endFormatted,
        page: 0,
      }));
      currentPageRef.current = 0;
    } else {
      // Clear date filters if dateRange is empty
      setFilters(prev => {
        const next = { ...prev };
        delete next.leadFrom;
        delete next.leadTo;
        return { ...next, page: 0 };
      });
      currentPageRef.current = 0;
    }
  }, [dateRange]);

  // Note: Custom filters are applied when saved, they work alongside manual filters
  // Manual filters from dropdowns take precedence

  // Helper function to get filtered managers based on selected category and organization
  const getFilteredManagers = useCallback(() => {
    if (!filterMeta?.ownerOptions) return [];
    
    const selectedCategoryIds = Array.isArray(filters.categoryId) 
      ? filters.categoryId 
      : filters.categoryId ? [filters.categoryId] : [];
    const selectedOrgIds = Array.isArray(filters.organizationId) 
      ? filters.organizationId 
      : filters.organizationId ? [filters.organizationId] : [];

    // If no category or organization selected, return all managers
    if (selectedCategoryIds.length === 0 && selectedOrgIds.length === 0) {
      return filterMeta.ownerOptions;
    }

    // Filter organizations based on selected category
    let filteredOrgs = filterMeta.organizationOptions || [];
    if (selectedCategoryIds.length > 0) {
      const selectedCategories = filterMeta.categoryOptions?.filter(cat => 
        selectedCategoryIds.includes(cat.id)
      ) || [];
      const categoryNames = selectedCategories.map(cat => cat.name?.toLowerCase().trim());
      
      filteredOrgs = filteredOrgs.filter(org => {
        if (!org.category) return false;
        return categoryNames.includes(org.category.toLowerCase().trim());
      });
    }

    // If specific organizations are selected, filter to only those
    if (selectedOrgIds.length > 0) {
      filteredOrgs = filteredOrgs.filter(org => selectedOrgIds.includes(org.id));
    }

    // Get unique owner IDs from filtered organizations
    const ownerIds = new Set<number>();
    filteredOrgs.forEach(org => {
      if (org.ownerId) {
        ownerIds.add(org.ownerId);
      }
    });

    // If we have owner IDs, filter managers to only those owners
    if (ownerIds.size > 0) {
      return filterMeta.ownerOptions.filter(owner => ownerIds.has(owner.id));
    }

    // If no owner IDs found, return all managers
    return filterMeta.ownerOptions;
  }, [filterMeta, filters.categoryId, filters.organizationId]);

  const handleMultiSelectChange = (
    key: 'categoryId' | 'organizationId' | 'ownerId' | 'label',
    value: number | string,
    checked: boolean
  ) => {
    setFilters(prev => {
      const next: PersonFilters = { ...prev };
      const currentValue = next[key];
      const currentArray = Array.isArray(currentValue) 
        ? currentValue 
        : currentValue ? [currentValue] : [];

      if (checked) {
        // Add to array if not already present
        if (!currentArray.includes(value)) {
          next[key] = [...currentArray, value] as any;
        }
      } else {
        // Remove from array
        const newArray = currentArray.filter(item => item !== value);
        next[key] = newArray.length > 0 ? (newArray as any) : undefined;
      }

      // Special handling for category: clear organization if it doesn't match
      if (key === 'categoryId' && next.organizationId) {
        const selectedCategoryIds = Array.isArray(next.categoryId) 
          ? next.categoryId 
          : next.categoryId ? [next.categoryId] : [];
        const selectedCategories = filterMeta?.categoryOptions?.filter(cat => 
          selectedCategoryIds.includes(cat.id)
        ) || [];
        const categoryNames = selectedCategories.map(cat => cat.name?.toLowerCase().trim());

        const currentOrgIds = Array.isArray(next.organizationId) 
          ? next.organizationId 
          : [next.organizationId];
        
        const validOrgIds = currentOrgIds.filter(orgId => {
          const org = filterMeta?.organizationOptions?.find(o => o.id === orgId);
          if (!org || !org.category) return false;
          return categoryNames.includes(org.category.toLowerCase().trim());
        });

        if (validOrgIds.length !== currentOrgIds.length) {
          next.organizationId = validOrgIds.length > 0 ? validOrgIds : undefined;
        }
      }

      // Special handling for organization: clear manager if it doesn't match
      if (key === 'organizationId' && next.ownerId) {
        // This will be handled by the filtered managers list
        // For now, we keep the ownerId and let the UI filter the options
      }

      return { ...next, page: 0 };
    });
    currentPageRef.current = 0;
  };

  const handleFilterChange = (key: keyof PersonFilters, value: string | undefined) => {
    setFilters(prev => {
      const next: PersonFilters = { ...prev };
      // Special handling for category: convert category name to categoryId
      if (key === 'category' && value) {
        const categoryOption = filterMeta?.categoryOptions?.find(cat => cat.name === value);
        if (categoryOption) {
          // When category changes, check if current organization matches the new category
          if (next.organizationId) {
            const currentOrg = filterMeta?.organizationOptions?.find(org => org.id === next.organizationId);
            if (currentOrg && currentOrg.category !== categoryOption.name) {
              // Clear organization filter if it doesn't match the new category
              delete next.organizationId;
              delete next.organization;
            }
          }
          next.categoryId = categoryOption.id;
          delete next.category; // Remove legacy category field
        } else {
          // Fallback: if category ID not found, use legacy category string
          (next as any).category = value;
          delete next.categoryId;
        }
      } else if (key === 'category' && !value) {
        // Clear both categoryId and legacy category
        delete next.categoryId;
        delete (next as any).category;
      } else if (key === 'organization' && value) {
        // Special handling for organization: convert organization name to organizationId
        const organizationOption = filterMeta?.organizationOptions?.find(org => org.name === value);
        if (organizationOption) {
          next.organizationId = organizationOption.id;
          delete next.organization; // Remove legacy organization field
        } else {
          // Fallback: if organization ID not found, use legacy organization string
          (next as any).organization = value;
          delete next.organizationId;
        }
      } else if (key === 'organization' && !value) {
        // Clear both organizationId and legacy organization
        delete next.organizationId;
        delete (next as any).organization;
      } else {
        (next as any)[key] = value || undefined;
      }
      return { ...next, page: 0 };
    });
    currentPageRef.current = 0;
  };

  const handlePersonClick = (id: number) => {
    navigate(`/persons/${id}`);
  };

  const handleEditPerson = (id: number) => {
    const found = persons.find(x => x.id === id) || null;
    setEditPerson(found);
    setIsAddPersonOpen(true);
  };

  const applyFilterConditions = (conditions: PersonFilterCondition[]) => {
    const customFilters: Partial<PersonFilters> = {};
    conditions.forEach(condition => {
      if (!condition.field || !condition.value) return;
      const value = normalizeConditionValue(condition.field, condition.value);
      switch (condition.field) {
        case 'category':
          if (condition.operator === 'equals') {
            // Find category ID from category name
            const categoryOption = filterMeta?.categoryOptions?.find(cat => cat.name === value);
            if (categoryOption) {
              customFilters.categoryId = categoryOption.id;
            } else {
              // Fallback to legacy category string if ID not found
              customFilters.category = value;
            }
          }
          break;
        case 'organization':
          if (condition.operator === 'equals') {
            // Try to find organization ID from name
            const orgOption = filterMeta?.organizationOptions?.find(org => org.name === value);
            if (orgOption) {
              customFilters.organizationId = orgOption.id;
            } else {
              customFilters.organization = value; // Fallback to name
            }
          }
          break;
        case 'manager':
          if (condition.operator === 'equals') {
            // Try to find owner ID from display name or email
            const ownerOption = filterMeta?.ownerOptions?.find(
              owner => owner.displayName === value || owner.email === value
            );
            if (ownerOption) {
              customFilters.ownerId = ownerOption.id;
            } else {
              // Fallback to legacy manager name
              customFilters.manager = value;
            }
          }
          break;
        case 'label':
          if (condition.operator === 'equals') customFilters.label = value;
          break;
        case 'source':
          if (condition.operator === 'equals') customFilters.source = value;
          break;
        case 'leadDate':
          if (condition.operator === 'equals') {
            customFilters.leadFrom = value;
            customFilters.leadTo = value;
          }
          break;
        case 'eventDate':
          if (condition.operator === 'equals') {
            // For equals, set the exact date (YYYY-MM-DD format expected by backend)
            customFilters.eventDate = value;
          } else if (condition.operator === 'after') {
            // For after, we'd need a different parameter, but for now use eventDate
            // Backend might need eventDateFrom/eventDateTo, but let's start with eventDate
            customFilters.eventDate = value;
          } else if (condition.operator === 'before') {
            customFilters.eventDate = value;
          }
          break;
        case 'dateFrom':
          customFilters.dateFrom = value;
          break;
        case 'dateTo':
          customFilters.dateTo = value;
          break;
        case 'name':
        case 'instagramId':
        case 'phone':
        case 'email':
          // For name, phone, instagramId, email - use q parameter for backend search
          // Client-side filtering will handle exact matches and operator-specific logic
          // Trim and clean the value before sending to backend
          const cleanedValue = value.trim().replace(/\t/g, '');
          if (cleanedValue) {
            customFilters.q = cleanedValue;
          }
          break;
        case 'q':
          // Clean the q value as well
          const cleanedQ = value.trim().replace(/\t/g, '');
          if (cleanedQ) {
            customFilters.q = cleanedQ;
          }
          break;
      }
    });
    setFilters(prev => ({ ...prev, ...customFilters, page: 0 }));
    currentPageRef.current = 0;
  };

  const handleSaveFilter = async (allConditions: FilterCondition[], anyConditions: FilterCondition[], filterName: string, _visibility?: string) => {
    // Combine all and any conditions for now (backend may need separate handling)
    const allConditionsPayload = toBackendConditions(allConditions);
    const anyConditionsPayload = toBackendConditions(anyConditions);
    const payload = [...allConditionsPayload, ...anyConditionsPayload];
    
    if (payload.length === 0) return;

    try {
      await personsApi.saveCustomFilter(filterName, payload);
      setActiveCustomFilters(payload);
      setActiveFilterName(filterName);
      applyFilterConditions(payload);
      // Reload saved filters to include the new one
      await loadSavedFilters();
    } catch (error: any) {
      console.error('Failed to save custom filter:', error);
      let errorMessage = 'Failed to save filter. Please try again.';
      
      // Handle 409 Conflict - likely duplicate filter name
      if (error?.response?.status === 409) {
        errorMessage = `A filter with the name "${filterName}" already exists. Please choose a different name.`;
      } else if (error?.response?.status === 400) {
        // Handle 400 Bad Request - validation error
        const errorData = error?.response?.data;
        if (errorData?.message) {
          errorMessage = `Invalid filter: ${errorData.message}`;
        } else {
          errorMessage = 'Invalid filter data. Please check your filter conditions.';
        }
      } else if (error?.response?.data?.message) {
        errorMessage = error.response.data.message;
      }
      
      alert(errorMessage);
    }
  };

  const handleSelectSavedFilter = (filter: SavedPersonFilter) => {
    // Set active custom filters first
    setActiveCustomFilters(filter.conditions);
    setActiveFilterName(filter.name);
    // Apply filter conditions to update the filters state (this will trigger loadPersons via useEffect)
    applyFilterConditions(filter.conditions);
    setIsFilterDropdownOpen(false);
    // Force a reload by resetting page
    currentPageRef.current = 0;
    setCurrentPage(0);
  };

  const handleDeleteFilter = async (filterName: string) => {
    if (!confirm(`Are you sure you want to delete the filter "${filterName}"?`)) {
      return;
    }

    try {
      await personsApi.deleteCustomFilter(filterName);
      // If the deleted filter was active, clear it
      if (activeFilterName === filterName) {
        setActiveCustomFilters([]);
        setActiveFilterName(null);
        // Reset filters to default
        const defaultFilters: PersonFilters = { 
          page: 0, 
          size: filters.size || 100,
        };
        setFilters(defaultFilters);
      }
      // Reload saved filters
      await loadSavedFilters();
    } catch (error) {
      console.error('Failed to delete filter:', error);
      alert('Failed to delete filter. Please try again.');
    }
  };


  const handleRemoveCustomFilter = () => {
    setFilters(prev => {
      const next: PersonFilters = { ...prev };
      activeCustomFilters.forEach(condition => {
        const value = normalizeConditionValue(condition.field, condition.value);
        switch (condition.field) {
          case 'category':
            // Remove both categoryId and legacy category
            const categoryOption = filterMeta?.categoryOptions?.find(cat => cat.name === value);
            if (categoryOption && next.categoryId === categoryOption.id) {
              delete next.categoryId;
            }
            if (next.category === value) delete next.category;
            break;
          case 'organization':
            if (next.organization === value || next.organizationId) {
              delete next.organization;
              delete next.organizationId;
            }
            break;
          case 'manager':
            // Remove both ownerId and legacy manager
            const ownerOption = filterMeta?.ownerOptions?.find(
              owner => owner.displayName === value || owner.email === value
            );
            if (ownerOption && next.ownerId === ownerOption.id) {
              delete next.ownerId;
            }
            if (next.manager === value) delete next.manager;
            break;
          case 'label':
            if (next.label === value) delete next.label;
            break;
          case 'source':
            if (next.source === value) delete next.source;
            break;
          case 'leadDate':
            if (next.leadFrom === value) delete next.leadFrom;
            if (next.leadTo === value) delete next.leadTo;
            break;
          case 'eventDate':
            if (next.eventDate === value) delete next.eventDate;
            break;
          case 'dateFrom':
            if (next.dateFrom === value) delete next.dateFrom;
            break;
          case 'dateTo':
            if (next.dateTo === value) delete next.dateTo;
            break;
          case 'name':
          case 'instagramId':
          case 'phone':
          case 'q':
            if (next.q === value) delete next.q;
            break;
        }
      });
      return { ...next, page: 0 };
    });
    currentPageRef.current = 0;
    setActiveCustomFilters([]);
    // Don't clear manual filters, just remove custom filter chips
  };


  // Comprehensive field list for Person, Deal, and Activity
  // Role-based: Admin and Category Manager see Owner field, Pre-sales and Sales do not
  const availableFilterFields = useMemo(() => {
    const storedUser = getStoredUser();
    const userRole = (storedUser?.role || '').toUpperCase();
    const isAdmin = userRole === 'ADMIN';
    const isCategoryManager = userRole === 'CATEGORY_MANAGER';
    
    // Owner field is only visible to Admin and Category Manager
    const shouldShowOwner = isAdmin || isCategoryManager;
    
    const personFields = [
      { value: 'name', label: 'Name', type: 'text' as const },
      { value: 'phone', label: 'Phone', type: 'text' as const },
      { value: 'email', label: 'Email', type: 'text' as const },
      { value: 'instagramId', label: 'Instagram ID', type: 'text' as const },
      { value: 'organization', label: 'Organization', type: 'select' as const },
      ...(shouldShowOwner ? [{ value: 'manager', label: 'Owner', type: 'select' as const }] : []),
      { value: 'label', label: 'Label', type: 'select' as const },
      { value: 'source', label: 'Source', type: 'select' as const },
      { value: 'category', label: 'Category', type: 'select' as const },
      { value: 'leadDate', label: 'Lead Date', type: 'date' as const },
      { value: 'venue', label: 'Venue', type: 'text' as const },
      { value: 'eventDate', label: 'Event Date', type: 'date' as const },
    ];

    // Removed all deal-related and activity-related fields from Persons page filter
    return personFields;
  }, [filterMeta]);

  const fieldOptions: Record<string, string[]> = useMemo(() => {
    if (!filterMeta) {
      return {
        label: [],
        source: [],
        category: [],
        organization: [],
        manager: [],
      };
    }
    
    const storedUser = getStoredUser();
    const userRole = (storedUser?.role || '').toUpperCase();
    const isAdmin = userRole === 'ADMIN';
    const isCategoryManager = userRole === 'CATEGORY_MANAGER';

    let managerOptions: string[] = [];
    if (isAdmin || isCategoryManager) {
      managerOptions = Array.isArray(filterMeta.managers) && filterMeta.managers.length > 0
        ? filterMeta.managers.filter(Boolean)
        : [];
    }
    
    return {
      label: Array.isArray(filterMeta.labelOptions) && filterMeta.labelOptions.length > 0
        ? filterMeta.labelOptions.map(option => option.code).filter(Boolean)
        : [],
      source: Array.isArray(filterMeta.sourceOptions) && filterMeta.sourceOptions.length > 0
        ? filterMeta.sourceOptions.map(option => option.code).filter(Boolean)
        : [],
      category: Array.isArray(filterMeta.categories) && filterMeta.categories.length > 0
        ? filterMeta.categories.filter(Boolean)
        : [],
      organization: Array.isArray(filterMeta.organizations) && filterMeta.organizations.length > 0
        ? filterMeta.organizations.filter(Boolean)
        : [],
      manager: managerOptions,
    };
  }, [filterMeta]);

  const handlePersonAdded = async () => {
    console.log('handlePersonAdded called - refreshing list...');
    
    // Clear all filters to ensure new person is visible
    // Reset to first page to show the new person
    const resetFilters = { 
      page: 0,
      size: filters.size || 10
    };
    
    // Clear localStorage when resetting filters after adding a person
    try {
      localStorage.removeItem(FILTERS_STORAGE_KEY);
    } catch (error) {
      console.error('Failed to clear filters from localStorage:', error);
    }
    
    // Clear date range filter to show all persons (not just "Last 7 days")
    // This ensures newly created persons are visible regardless of their leadDate
    setDateRange({ start: '', end: '' });
    setSelectedDateRangeOption('All');
    
    // Wait a bit for backend to process, then reset filters
    // This will trigger useEffect to reload the list
    setTimeout(() => {
      console.log('Resetting filters to:', resetFilters);
      setFilters(resetFilters);
      currentPageRef.current = 0;
    }, 500);
  };


  const handleColumnHeaderClick = (e: React.MouseEvent, columnName: string) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    setColumnMenu({
      isOpen: true,
      columnName,
      position: {
        top: rect.bottom + window.scrollY,
        left: rect.left + window.scrollX,
      },
    });
  };

  const handleSortAscending = () => {
    if (columnMenu) {
      setSortConfig({ field: columnMenu.columnName, direction: 'asc' });
      setFilters(prev => ({ ...prev, sort: `${columnMenu.columnName},asc`, page: 0 }));
      setColumnMenu(null);
    }
  };

  const handleSortDescending = () => {
    if (columnMenu) {
      setSortConfig({ field: columnMenu.columnName, direction: 'desc' });
      setFilters(prev => ({ ...prev, sort: `${columnMenu.columnName},desc`, page: 0 }));
      setColumnMenu(null);
    }
  };

  const handleHideColumn = () => {
    if (columnMenu) {
      setHiddenColumns(prev => new Set(prev).add(columnMenu.columnName));
      setColumnMenu(null);
    }
  };

  const handleInsertRight = () => {
    if (columnMenu) {
      // TODO: Implement insert column to right
      alert(`Insert column to right of "${columnMenu.columnName}" - to be implemented`);
      setColumnMenu(null);
    }
  };

  const handleInsertLeft = () => {
    if (columnMenu) {
      // TODO: Implement insert column to left
      alert(`Insert column to left of "${columnMenu.columnName}" - to be implemented`);
      setColumnMenu(null);
    }
  };

  // ----- Drag & drop reorder handlers -----
  const onDragStart = (col: string) => {
    setDraggingColumn(col);
  };

  const onDragOver = (e: React.DragEvent<HTMLTableCellElement>) => {
    e.preventDefault();
  };

  const onDrop = (targetCol: string) => {
    if (!draggingColumn || draggingColumn === targetCol) return;
    setColumnOrder(prev => {
      const next = [...prev];
      const fromIdx = next.indexOf(draggingColumn);
      const toIdx = next.indexOf(targetCol);
      if (fromIdx === -1 || toIdx === -1) return prev;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, draggingColumn);
      return next;
    });
    setDraggingColumn(null);
  };

  const getColumnDisplayName = (column: string): string => {
    const columnMap: Record<string, string> = {
      name: 'Name',
      instagramId: 'Instagram ID',
      source: 'Source',
      subSource: 'Sub Source',
      email: 'Email',
      phone: 'Phone',
      category: 'Category',
      organization: 'Organization',
      manager: 'Owner',
      label: 'Label',
      venue: 'Venue',
      eventDate: 'Event Date',
      leadDate: 'Lead Date',
    };
    return columnMap[column] || column;
  };

  // Styling for Source pill
  const getSourceStyle = (source?: string | null): React.CSSProperties => {
    const s = (source || '').toLowerCase();
    // base pill styles
    const base: React.CSSProperties = {
      display: 'inline-block',
      padding: '2px 8px',
      borderRadius: 12,
      fontSize: 12,
      fontWeight: 600,
      border: '1px solid transparent',
    };
    switch (s) {
      case 'instagram':
        return { ...base, background: '#fde2ea', color: '#c13584', borderColor: '#f5b1cc' }; // Instagram
      case 'whatsapp/call':
      case 'whatsapp':
        return { ...base, background: '#e6f8ed', color: '#ec4899', borderColor: '#bfeecf' }; // WhatsApp
      case 'reference':
        return { ...base, background: '#efe7fb', color: '#6f42c1', borderColor: '#dac8f4' }; // Purple
      case 'tbs':
        return { ...base, background: '#e7f1ff', color: '#0d6efd', borderColor: '#c9dfff' }; // Brand blue
      case 'planner':
      case 'direct':
        return { ...base, background: '#fff0e0', color: '#ff8c00', borderColor: '#ffd4a8' }; // Orange
      case 'divert':
        return { ...base, background: '#ffe3e3', color: '#c92a2a', borderColor: '#ffc9c9' }; // Red theme
      case 'mail':
      case 'email':
        return { ...base, background: '#e9f7f9', color: '#0aa2c0', borderColor: '#c6edf3' }; // Teal
      case 'website':
        return { ...base, background: '#eef0f2', color: '#495057', borderColor: '#d9dde1' }; // Gray
      default:
        return { ...base, background: '#f1f3f5', color: '#495057', borderColor: '#e9ecef' };
    }
  };

  // Styling for Label pill - same colors as summary labels in PersonDetail
  const getLabelStyle = (label?: string | null): React.CSSProperties => {
    const l = (label || '').toUpperCase();
    // base pill styles (same as source)
    const base: React.CSSProperties = {
      display: 'inline-block',
      padding: '2px 8px',
      borderRadius: 12,
      fontSize: 12,
      fontWeight: 600,
      border: '1px solid transparent',
    };
    
    // Color mapping matching PersonDetail.tsx getLabelColor function
    const colorMap: Record<string, { bg: string; text: string; border: string }> = {
      'CUSTOMER': { bg: '#fce7f3', text: '#ec4899', border: '#f9a8d4' },      // Mint green
      'HOT_LEAD': { bg: '#ffebee', text: '#F44336', border: '#ffcdd2' },      // Red
      'WARM_LEAD': { bg: '#fffde7', text: '#FFC107', border: '#fff9c4' },     // Yellow
      'COLD_LEAD': { bg: '#e3f2fd', text: '#2196F3', border: '#bbdefb' },     // Blue
      'NO_RESPONSE': { bg: '#f3e5f5', text: '#9C27B0', border: '#e1bee7' },   // Purple
      'PLANNER': { bg: '#fff3e0', text: '#FF9800', border: '#ffe0b2' },       // Orange
      'WEDDING': { bg: '#f5f5f5', text: '#9E9E9E', border: '#e0e0e0' },       // Light gray
      'PRE_WEDDING': { bg: '#fce4ec', text: '#E91E63', border: '#f8bbd0' },    // Pink
      'BRIDAL_MAKEUP': { bg: '#fce4ec', text: '#E91E63', border: '#f8bbd0' }, // Pink (similar to pre-wedding)
      'PARTY_MAKEUP': { bg: '#fff3e0', text: '#FF9800', border: '#ffe0b2' },   // Orange
      'ENGAGEMENT': { bg: '#e1f5fe', text: '#00BCD4', border: '#b2ebf2' },     // Cyan
      'RECEPTION': { bg: '#f3e5f5', text: '#9C27B0', border: '#e1bee7' },      // Purple
      'OTHER': { bg: '#f5f5f5', text: '#757575', border: '#e0e0e0' },          // Gray
    };

    const mapped = colorMap[l];
    if (mapped) {
      return { ...base, background: mapped.bg, color: mapped.text, borderColor: mapped.border };
    }
    
    // Default style for unknown labels
    return { ...base, background: '#f1f3f5', color: '#495057', borderColor: '#e9ecef' };
  };

  const getSortField = (): string | null => {
    if (!filters.sort) return null;
    return filters.sort.split(',')[0];
  };

  const getSortDirection = (): 'asc' | 'desc' | null => {
    if (!filters.sort) return null;
    const parts = filters.sort.split(',');
    return (parts[1] as 'asc' | 'desc') || null;
  };

  const openRowMenu = (e: React.MouseEvent, id: number) => {
    e.stopPropagation();
    setRowMenu({ rowId: id, x: e.clientX, y: e.clientY });
  };

  const closeRowMenu = () => setRowMenu(null);

  const handleExportToExcel = async () => {
    // Generate filename with current date and filters
    const dateStr = new Date().toISOString().split('T')[0];
    const filename = `persons_export_${dateStr}.xlsx`;
    await exportPersonsToExcel(persons, filename);
  };

  const handleDeleteRow = (id: number) => {
    setPendingDeleteId(id);
    setPendingBulkDelete(false);
    setShowDeleteConfirm(true);
      closeRowMenu();
  };

  const confirmDelete = async () => {
    // Close confirmation modal first
    setShowDeleteConfirm(false);
    const deleteId = pendingDeleteId;
    const isBulk = pendingBulkDelete;
    setPendingDeleteId(null);
    setPendingBulkDelete(false);

    if (isBulk) {
      // Handle bulk delete
      if (!selectedPersons.size) {
        return;
      }
      try {
        const idsToDelete = Array.from(selectedPersons);
        const count = selectedPersons.size;
        await personsApi.bulkDelete(idsToDelete);
        setSelectedPersons(new Set());
        // Show success confirmation
        setDeletedPersonsCount(count);
        setShowDeleteSuccess(true);
        // Reload persons after successful deletion
        await loadPersons();
      } catch (err: any) {
        console.error('Failed to delete persons:', err);
        const errorMessage = err?.response?.data?.message || err?.message || 'Failed to delete persons.';
        alert(`Failed to delete: ${errorMessage}`);
      }
    } else if (deleteId) {
      // Handle single delete
      try {
        await personsApi.delete(deleteId);
        // Remove from selected persons if it was selected
        setSelectedPersons(prev => {
          const next = new Set(prev);
          next.delete(deleteId);
          return next;
        });
        // Show success confirmation
        setDeletedPersonsCount(1);
        setShowDeleteSuccess(true);
        // Reload persons - if we're on a page that becomes empty, the backend should handle pagination
        await loadPersons();
      } catch (err: any) {
        console.error('Failed to delete person:', err);
        const errorMessage = err?.response?.data?.message || err?.message || 'Failed to delete person.';
        alert(`Failed to delete: ${errorMessage}`);
      }
    }
  };

  const cancelDelete = () => {
    setShowDeleteConfirm(false);
    setPendingDeleteId(null);
    setPendingBulkDelete(false);
  };

  const handleEditRow = (id: number) => {
    closeRowMenu();
    handleEditPerson(id);
  };

  const openCustomize = (e?: React.MouseEvent) => {
    setTempHiddenColumns(new Set(hiddenColumns));
    setCustomizeSearch('');
    if (e) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setCustomizePos({ x: rect.right + window.scrollX - 360, y: rect.bottom + window.scrollY + 8 });
    } else {
      setCustomizePos({ x: window.innerWidth - 380, y: 120 });
    }
    setIsCustomizeOpen(true);
  };

  const toggleTempColumn = (col: string) => {
    setTempHiddenColumns(prev => {
      const next = new Set(prev);
      if (next.has(col)) next.delete(col); else next.add(col);
      return next;
    });
  };

  const saveCustomize = () => {
    setHiddenColumns(new Set(tempHiddenColumns));
    setIsCustomizeOpen(false);
  };

  const addCustomField = () => {
    setIsAddCustomOpen(true);
    setNewField({ name: '', type: '' });
  };

  const saveCustomField = () => {
    const key = newField.name.trim().replace(/\s+/g, '_');
    if (!key) { alert('Enter field name'); return; }
    if (columnOrder.includes(key)) { alert('Field already exists'); return; }
    setColumnOrder(prev => [...prev, key]);
    setHiddenColumns(prev => new Set(prev));
    setIsAddCustomOpen(false);
  };

  const handleSelectPerson = (id: number, checked: boolean) => {
    setSelectedPersons(prev => {
      const newSet = new Set(prev);
      if (checked) {
        newSet.add(id);
      } else {
        newSet.delete(id);
      }
      return newSet;
    });
  };

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedPersons(new Set(persons.map(p => p.id)));
    } else {
      setSelectedPersons(new Set());
    }
  };

  const handleBulkEdit = async (updates: Record<string, string | null>) => {
    const ids = Array.from(selectedPersons);
    if (ids.length === 0) return;

    try {
      await Promise.all(
        ids.map(id => personsApi.update(id, updates))
      );
      setSelectedPersons(new Set());
      setIsBulkEditOpen(false);
      loadPersons();
    } catch (error) {
      console.error('Bulk update failed:', error);
      alert('Failed to update persons. Please try again.');
    }
  };

  const bulkEditFields = filterMeta ? [
    { field: 'name', label: 'Name', type: 'text' as const },
    { field: 'organization', label: 'Organization', type: 'select' as const, options: filterMeta.organizations },
    { field: 'manager', label: 'Manager', type: 'select' as const, options: filterMeta.managers },
    { field: 'category', label: 'Category', type: 'select' as const, options: filterMeta.categories },
    { field: 'label', label: 'Label', type: 'select' as const, options: filterMeta.labelOptions?.map(option => option.code) || [] },
    { field: 'instagramId', label: 'Instagram ID', type: 'text' as const },
    { field: 'phone', label: 'Phone', type: 'text' as const },
    { field: 'source', label: 'Person Source', type: 'select' as const, options: Array.isArray(filterMeta.sourceOptions) ? filterMeta.sourceOptions.map(option => option.code) : [] },
  ] : [];

  return (
    <div className="persons-list-container">
      <div className="filters-section">
        <div className="filters-top-row">
          {filterMeta && (
          <>
            {/* Category Multi-Select */}
            <div className="filter-group">
              <label htmlFor="category-filter">Category</label>
              <div className="multi-select-wrapper">
                <div 
                  className="multi-select-trigger"
                  onClick={handleCategoryDropdownToggle}
                  onMouseEnter={(e) => {
                    const selectedIds = Array.isArray(filters.categoryId) 
                      ? filters.categoryId 
                      : filters.categoryId ? [filters.categoryId] : [];
                    if (selectedIds.length === 0) return;
                    const selectedNames = selectedIds
                      .map(id => filterMeta?.categoryOptions?.find(cat => cat.id === id)?.name)
                      .filter(Boolean) as string[];
                    if (selectedNames.length > 1) {
                      handleTooltipShow(e, selectedNames.join(', '));
                    }
                  }}
                  onMouseLeave={handleTooltipHide}
                >
                  <span className="multi-select-value">
                    {(() => {
                      const selectedIds = Array.isArray(filters.categoryId) 
                        ? filters.categoryId 
                        : filters.categoryId ? [filters.categoryId] : [];
                      if (selectedIds.length === 0) return 'All Categories';
                      const selectedNames = selectedIds
                        .map(id => filterMeta?.categoryOptions?.find(cat => cat.id === id)?.name)
                        .filter(Boolean) as string[];
                      if (selectedNames.length === 0) return 'All Categories';
                      return formatMultiSelectDisplay(selectedNames);
                    })()}
                  </span>
                  <span className="multi-select-arrow">▼</span>
                </div>
                {isCategoryDropdownOpen && (
                  <>
                    <div 
                      className="multi-select-overlay"
                      onClick={() => setIsCategoryDropdownOpen(false)}
                    />
                    <div className="multi-select-dropdown">
                      {filterMeta?.categoryOptions?.map(cat => {
                        const selectedIds = Array.isArray(filters.categoryId) 
                          ? filters.categoryId 
                          : filters.categoryId ? [filters.categoryId] : [];
                        const isChecked = selectedIds.includes(cat.id);
                        return (
                          <label key={cat.id} className="multi-select-option">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                handleMultiSelectChange('categoryId', cat.id, e.target.checked);
                              }}
                            />
                            <span>{cat.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Organization Multi-Select */}
            <div className="filter-group">
              <label htmlFor="organization-filter">Organization</label>
              <div className="multi-select-wrapper">
                <div 
                  className="multi-select-trigger"
                  onClick={handleOrganizationDropdownToggle}
                  onMouseEnter={(e) => {
                    const selectedIds = Array.isArray(filters.organizationId) 
                      ? filters.organizationId 
                      : filters.organizationId ? [filters.organizationId] : [];
                    if (selectedIds.length === 0) return;
                    const selectedNames = selectedIds
                      .map(id => filterMeta?.organizationOptions?.find(org => org.id === id)?.name)
                      .filter(Boolean) as string[];
                    if (selectedNames.length > 1) {
                      handleTooltipShow(e, selectedNames.join(', '));
                    }
                  }}
                  onMouseLeave={handleTooltipHide}
                >
                  <span className="multi-select-value">
                    {(() => {
                      const selectedIds = Array.isArray(filters.organizationId) 
                        ? filters.organizationId 
                        : filters.organizationId ? [filters.organizationId] : [];
                      if (selectedIds.length === 0) return 'All Organizations';
                      const selectedNames = selectedIds
                        .map(id => filterMeta?.organizationOptions?.find(org => org.id === id)?.name)
                        .filter(Boolean) as string[];
                      if (selectedNames.length === 0) return 'All Organizations';
                      return formatMultiSelectDisplay(selectedNames);
                    })()}
                  </span>
                  <span className="multi-select-arrow">▼</span>
                </div>
                {isOrganizationDropdownOpen && (
                  <>
                    <div 
                      className="multi-select-overlay"
                      onClick={() => setIsOrganizationDropdownOpen(false)}
                    />
                    <div className="multi-select-dropdown">
                      {(() => {
                        // Filter organizations based on selected category
                        let filteredOrgs = filterMeta?.organizationOptions || [];
                        const selectedCategoryIds = Array.isArray(filters.categoryId) 
                          ? filters.categoryId 
                          : filters.categoryId ? [filters.categoryId] : [];
                        if (selectedCategoryIds.length > 0) {
                          const selectedCategories = filterMeta?.categoryOptions?.filter(cat => 
                            selectedCategoryIds.includes(cat.id)
                          ) || [];
                          const categoryNames = selectedCategories.map(cat => cat.name?.toLowerCase().trim());
                          filteredOrgs = filteredOrgs.filter(org => {
                            if (!org.category) return false;
                            return categoryNames.includes(org.category.toLowerCase().trim());
                          });
                        }
                        return filteredOrgs.map(org => {
                          const selectedIds = Array.isArray(filters.organizationId) 
                            ? filters.organizationId 
                            : filters.organizationId ? [filters.organizationId] : [];
                          const isChecked = selectedIds.includes(org.id);
                          return (
                            <label key={org.id} className="multi-select-option">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  handleMultiSelectChange('organizationId', org.id, e.target.checked);
                                }}
                              />
                              <span>{org.name}</span>
                            </label>
                          );
                        });
                      })()}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Manager Multi-Select */}
            <div className="filter-group">
              <label htmlFor="manager-filter">Owner</label>
              <div className="multi-select-wrapper">
                <div 
                  className="multi-select-trigger"
                  onClick={handleManagerDropdownToggle}
                  onMouseEnter={(e) => {
                    const selectedIds = Array.isArray(filters.ownerId) 
                      ? filters.ownerId 
                      : filters.ownerId ? [filters.ownerId] : [];
                    if (selectedIds.length === 0) return;
                    const selectedNames = selectedIds
                      .map(id => filterMeta?.ownerOptions?.find(owner => owner.id === id)?.displayName || 
                                 filterMeta?.ownerOptions?.find(owner => owner.id === id)?.email)
                      .filter(Boolean) as string[];
                    if (selectedNames.length > 1) {
                      handleTooltipShow(e, selectedNames.join(', '));
                    }
                  }}
                  onMouseLeave={handleTooltipHide}
                >
                  <span className="multi-select-value">
                    {(() => {
                      const selectedIds = Array.isArray(filters.ownerId) 
                        ? filters.ownerId 
                        : filters.ownerId ? [filters.ownerId] : [];
                      if (selectedIds.length === 0) return 'All Users';
                      const selectedNames = selectedIds
                        .map(id => filterMeta?.ownerOptions?.find(owner => owner.id === id)?.displayName ||
                                   filterMeta?.ownerOptions?.find(owner => owner.id === id)?.email)
                        .filter(Boolean) as string[];
                      if (selectedNames.length === 0) return 'All Users';
                      return formatMultiSelectDisplay(selectedNames);
                    })()}
                  </span>
                  <span className="multi-select-arrow">▼</span>
                </div>
                {isManagerDropdownOpen && (
                  <>
                    <div 
                      className="multi-select-overlay"
                      onClick={() => setIsManagerDropdownOpen(false)}
                    />
                    <div className="multi-select-dropdown">
                      {getFilteredManagers().map(owner => {
                        const selectedIds = Array.isArray(filters.ownerId) 
                          ? filters.ownerId 
                          : filters.ownerId ? [filters.ownerId] : [];
                        const isChecked = selectedIds.includes(owner.id);
                        return (
                          <label key={owner.id} className="multi-select-option">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                handleMultiSelectChange('ownerId', owner.id, e.target.checked);
                              }}
                            />
                            <span>{owner.displayName || owner.email}</span>
                          </label>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>

            {filterMeta.labelOptions && (
              <div className="filter-group">
                <label htmlFor="label-filter">Label</label>
                <div className="multi-select-wrapper">
                  <div 
                    className="multi-select-trigger"
                    onClick={handleLabelDropdownToggle}
                    onMouseEnter={(e) => {
                      const selectedLabels = Array.isArray(filters.label) 
                        ? filters.label 
                        : filters.label ? [filters.label] : [];
                      if (selectedLabels.length === 0) return;
                      const selectedNames = selectedLabels
                        .map(code => filterMeta?.labelOptions?.find(opt => opt.code === code)?.label)
                        .filter(Boolean) as string[];
                      if (selectedNames.length > 1) {
                        handleTooltipShow(e, selectedNames.join(', '));
                      }
                    }}
                    onMouseLeave={handleTooltipHide}
                  >
                    <span className="multi-select-value">
                      {(() => {
                        const selectedLabels = Array.isArray(filters.label) 
                          ? filters.label 
                          : filters.label ? [filters.label] : [];
                        if (selectedLabels.length === 0) return 'All Labels';
                        const selectedNames = selectedLabels
                          .map(code => filterMeta?.labelOptions?.find(opt => opt.code === code)?.label)
                          .filter(Boolean) as string[];
                        if (selectedNames.length === 0) return 'All Labels';
                        return formatMultiSelectDisplay(selectedNames);
                      })()}
                    </span>
                    <span className="multi-select-arrow">▼</span>
                  </div>
                  {isLabelDropdownOpen && (
                    <>
                      <div 
                        className="multi-select-overlay"
                        onClick={() => setIsLabelDropdownOpen(false)}
                      />
                      <div className="multi-select-dropdown">
                        {filterMeta.labelOptions.map(option => {
                          const selectedLabels = Array.isArray(filters.label) 
                            ? filters.label 
                            : filters.label ? [filters.label] : [];
                          const isChecked = selectedLabels.includes(option.code);
                          return (
                            <label key={option.code} className="multi-select-option">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  handleMultiSelectChange('label', option.code, e.target.checked);
                                }}
                              />
                              <span>{option.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {filterMeta.sourceOptions && Array.isArray(filterMeta.sourceOptions) && filterMeta.sourceOptions.length > 0 && (
              <div className="filter-group">
                <label htmlFor="source-filter">Person Source</label>
                <select
                  id="source-filter"
                  value={filters.source || ''}
                  onChange={(e) => handleFilterChange('source', e.target.value)}
                  className="filter-select"
                >
                  <option value="">All Sources</option>
                  {filterMeta.sourceOptions.map(option => (
                    <option key={option.code} value={option.code}>{option.label}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="filter-group">
              <label htmlFor="deal-source-filter">Deal Source</label>
              <select
                id="deal-source-filter"
                value={filters.dealSource || ''}
                onChange={(e) => handleFilterChange('dealSource', e.target.value)}
                className="filter-select"
              >
                <option value="">All Deal Sources</option>
                <option value="Direct">Direct</option>
                <option value="Divert">Divert</option>
                <option value="Reference">Reference</option>
                <option value="Planner">Planner</option>
                <option value="TBS">TBS</option>
              </select>
            </div>
          </>
        )}

        {/* Date Range Filter */}
        <div className="filter-group">
          <label htmlFor="date-range-filter">Date Range</label>
          <div style={{ position: 'relative' }} ref={dateRangeDropdownRef}>
            <button 
              className="filter-select"
              onClick={() => setIsDateRangeDropdownOpen(!isDateRangeDropdownOpen)}
              style={{
                padding: '10px 14px',
                border: '1.5px solid #e2e8f0',
                borderRadius: '8px',
                background: '#ffffff',
                cursor: 'pointer',
                fontSize: '14px',
                fontWeight: 500,
                color: '#0f172a',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                minWidth: '180px',
                justifyContent: 'space-between',
                width: '100%',
                fontFamily: 'inherit',
                transition: 'all 0.2s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#cbd5e1';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = '#e2e8f0';
              }}
            >
              <span>{getDateRangeDisplayText()}</span>
              <span style={{ fontSize: '10px', color: '#64748b' }}>▾</span>
            </button>
            {isDateRangeDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 4px)',
                  left: 0,
                  backgroundColor: '#fff',
                  border: '1.5px solid #e2e8f0',
                  borderRadius: '8px',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.12)',
                  minWidth: '200px',
                  zIndex: 1000,
                  overflow: 'hidden',
                }}
              >
                <button
                  onClick={() => handleDateRangeOption('today')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Today
                </button>
                <button
                  onClick={() => handleDateRangeOption('yesterday')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Yesterday
                </button>
                <button
                  onClick={() => handleDateRangeOption('thisWeek')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  This week
                </button>
                <button
                  onClick={() => handleDateRangeOption('lastWeek')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Last week
                </button>
                <button
                  onClick={() => handleDateRangeOption('thisMonth')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  This month
                </button>
                <button
                  onClick={() => handleDateRangeOption('lastMonth')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Last month
                </button>
                <button
                  onClick={() => handleDateRangeOption('last7Days')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Last 7 days
                </button>
                <button
                  onClick={() => handleDateRangeOption('last30Days')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Last 30 days
                </button>
                <button
                  onClick={() => handleDateRangeOption('all')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  All
                </button>
                <div style={{ height: '1px', background: '#e5e7eb', margin: '4px 0' }}></div>
                <button
                  onClick={() => handleDateRangeOption('custom')}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    textAlign: 'left',
                    border: 'none',
                    background: '#fff',
                    cursor: 'pointer',
                    fontSize: '14px',
                    color: '#0f172a',
                    transition: 'background-color 0.15s',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
                  onMouseLeave={(e) => e.currentTarget.style.background = '#fff'}
                >
                  Select date range
                </button>
              </div>
            )}
          </div>
        </div>
        
        {/* Add Bride Button */}
        <div className="persons-add-button-container">
          <button className="persons-add-btn" onClick={() => setIsAddPersonOpen(true)}>
            + Bride
          </button>
        </div>
        </div>
        
        <div className="filters-bottom-row">
          <div className="search-group">
            <label htmlFor="search-input">Search</label>
            <div className="search-input-wrapper">
              <input
                id="search-input"
                type="text"
                placeholder="Search..."
                value={filters.q || ''}
                onChange={(e) => handleFilterChange('q', e.target.value)}
                className="search-input"
              />
              <button onClick={() => loadPersons()} className="search-button">
                Search
              </button>
            </div>
          </div>
          
          <div className="export-group" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <div className="persons-filter-button-container" ref={filterDropdownRef}>
              <button 
                className="persons-filter-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsFilterDropdownOpen(!isFilterDropdownOpen);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ marginRight: '6px' }}>
                  <path d="M2 4H14M4 8H12M6 12H10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
                Filter
                <span style={{ marginLeft: '6px' }}>▾</span>
              </button>
              {isFilterDropdownOpen && (
                <div className="persons-filter-dropdown">
                  {savedFilters.length > 0 && (
                    <>
                      {savedFilters.map((filter, idx) => (
                        <div
                          key={idx}
                          className={`persons-filter-option ${activeFilterName === filter.name ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSavedFilter(filter);
                          }}
                        >
                          <span className="filter-padlock-icon">🔒</span>
                          <span className="filter-option-name">{filter.name}</span>
                          <button
                            className="filter-delete-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteFilter(filter.name);
                            }}
                            title="Delete filter"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <line x1="10" y1="11" x2="10" y2="17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                              <line x1="14" y1="11" x2="14" y2="17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                            </svg>
                          </button>
                        </div>
                      ))}
                      <div className="persons-filter-divider"></div>
                    </>
                  )}
                  <button
                    className="persons-filter-option add-filter-option"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsFilterModalOpen(true);
                      setIsFilterDropdownOpen(false);
                    }}
                  >
                    <span className="add-filter-icon">+</span>
                    <span>Add new filter</span>
                  </button>
                </div>
              )}
            </div>
            <button 
              onClick={handleExportToExcel}
              className="export-excel-button"
              title="Export visible persons to Excel"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
              </svg>
              Export
            </button>
          </div>
        </div>
      </div>

      {selectedPersons.size > 0 && (
        <div className="bulk-edit-bar">
          <span className="selected-count">{selectedPersons.size} selected</span>
          <button className="bulk-edit-button" onClick={() => setIsBulkEditOpen(true)}>
            Bulk edit
          </button>
          <button className="bulk-delete-button" onClick={() => {
            if (!selectedPersons.size) {
              alert('Please select at least one person to delete.');
              return;
            }
            setPendingDeleteId(null);
            setPendingBulkDelete(true);
            setShowDeleteConfirm(true);
          }}>
            Delete
          </button>
        </div>
      )}

      {activeCustomFilters.length > 0 && (
        <div className="active-filters-section">
          {activeCustomFilters.map((condition, idx) => {
            const field = availableFilterFields.find(f => f.value === condition.field);
            const normalizedValue = normalizeConditionValue(condition.field, condition.value);
            const labelParts = [
              field?.label || condition.field,
              getOperatorLabel(condition.operator),
              normalizedValue,
            ].filter(Boolean);
            const label = labelParts.join(' ');
            return (
              <FilterChip
                key={idx}
                label={label}
                onRemove={handleRemoveCustomFilter}
              />
            );
          })}
        </div>
      )}

      {!loading && totalElements > 0 && (
        <div style={{
          padding: '12px 0',
          fontSize: '14px',
          color: '#64748b',
          fontWeight: 500
        }}>
          {totalElements} {totalElements === 1 ? 'person' : 'persons'}
        </div>
      )}

      {loading ? (
        <Loader message="Loading persons..." size="large" />
      ) : (
        <div style={{ position: 'relative' }}>
          {loadingMore && (
            <div className="table-reloading-overlay">
              <div className="table-reloading-spinner">Loading more...</div>
            </div>
          )}
          <div className="table-wrapper">
          <table className="persons-table">
            <thead>
              <tr>
                <th className="checkbox-header">
                  <input
                    type="checkbox"
                    checked={persons.length > 0 && selectedPersons.size === persons.length}
                    onChange={(e) => handleSelectAll(e.target.checked)}
                  />
                </th>
                {columnOrder
                  .filter(c => !hiddenColumns.has(c))
                  .map(col => (
                  <th
                      key={col}
                    className="sortable-header"
                      draggable
                      onDragStart={() => onDragStart(col)}
                      onDragOver={onDragOver}
                      onDrop={() => onDrop(col)}
                      onClick={(e) => handleColumnHeaderClick(e, col)}
                    >
                      {getColumnDisplayName(col)}
                      {getSortField() === col && (
                      <span className="sort-indicator">
                        {getSortDirection() === 'asc' ? '↑' : '↓'}
                      </span>
                    )}
                  </th>
                  ))}
                <th style={{ width: 32, minWidth: 32, maxWidth: 32 }}>
                  <button
                    onClick={(e) => openCustomize(e)}
                    title="Customize columns"
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
                  >
                    ⚙️
                  </button>
                  </th>
              </tr>
            </thead>
            <tbody>
              {persons.length === 0 ? (
                <tr>
                  <td colSpan={columnOrder.filter(c => !hiddenColumns.has(c)).length + 2} className="empty-state-cell">
                    <div className="empty-state">
                      <h3>No persons found</h3>
                      <p>Try adjusting your filters or search criteria to find what you're looking for.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                persons.map(person => {
                  const dealCount = personDealCounts.get(person.id) || 0;
                  const hasFewDeals = dealCount <= 3;
                  return (
                <tr
                  key={person.id}
                  className={`person-row ${selectedPersons.has(person.id) ? 'selected' : ''} ${hasFewDeals ? 'few-deals' : ''}`}
                >
                  <td className="checkbox-cell" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedPersons.has(person.id)}
                      onChange={(e) => handleSelectPerson(person.id, e.target.checked)}
                    />
                  </td>
                  {columnOrder
                    .filter(c => !hiddenColumns.has(c))
                    .map(col => (
                      <td key={col} onClick={() => handlePersonClick(person.id)}>
                        {(() => {
                          switch (col) {
                            case 'name': return person.name || 'undefined';
                            case 'instagramId': {
                              const instagramId = person.instagramId;
                              if (!instagramId) return '-';
                              const instagramUrl = getInstagramUrl(instagramId);
                              return instagramUrl ? (
                                <a
                                  href={instagramUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  style={{ color: '#1976d2', textDecoration: 'underline', cursor: 'pointer' }}
                                >
                                  {instagramId}
                                </a>
                              ) : instagramId;
                            }
                            case 'source': {
                                const val = (person as any)?.source || '';
                              return val ? (
                                <span style={getSourceStyle(val)}>{val}</span>
                              ) : '-';
                            }
                              case 'subSource': {
                                const val = (person as any)?.subSource || '';
                                return val || '-';
                              }
                              case 'email': return person.email || '-';
                            case 'phone': return person.phone || '-';
                              case 'category': {
                                // Handle both string and object formats
                                if (person.categoryName) {
                                  return person.categoryName;
                                }
                                const categoryValue = (person as any).category;
                                if (hasNameProperty(categoryValue)) {
                                  return categoryValue.name;
                                }
                                return categoryValue || '-';
                              }
                            case 'organization': {
                                // Handle both string and object formats
                                if (person.organizationName) {
                                  return person.organizationName;
                                }
                                const orgValue = (person as any).organization;
                                if (hasNameProperty(orgValue)) {
                                  return orgValue.name;
                                }
                                return orgValue || '-';
                              }
                            case 'manager': return person.manager || '-';
                            case 'label': {
                              // Handle both old string format and new Label object format
                              let labelValue: string | null = null;
                              let labelName: string | null = null;
                              
                              const personLabel = person.label;
                              if (personLabel && typeof personLabel === 'object' && 'name' in personLabel) {
                                // New format: Label object
                                labelName = personLabel.name;
                                labelValue = personLabel.name; // Use name for styling
                              } else if (personLabel && typeof personLabel === 'string') {
                                // Old format: string enum
                                const labelStr: string = personLabel;
                                labelValue = labelStr;
                                const labelOption = filterMeta?.labelOptions?.find(opt => opt.code === labelStr);
                                labelName = labelOption?.label || labelStr.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase());
                              }
                              
                              if (!labelName) return '-';
                              return (
                                <span style={getLabelStyle(labelValue || labelName)}>{labelName}</span>
                              );
                            }
                            case 'venue': return person.venue || '-';
                            case 'eventDate': {
                              const eventDate = person.eventDate;
                              if (!eventDate) {
                                return '-';
                              }
                              return eventDate;
                            }
                            case 'leadDate': {
                              const leadDate = person.leadDate || person.createdDate;
                              if (!leadDate) {
                                return '-';
                              }
                              const daysAway = calculateDaysAway(leadDate);
                              if (daysAway === null) {
                                return leadDate;
                              }
                              const daysText = formatDaysAway(daysAway);
                              const dateColor = '#333'; // match default table text color
                              const daysColor = '#8b4513'; // Reddish-brown color for days away
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                  <span style={{ fontSize: '14px', color: dateColor, fontWeight: '500' }}>{leadDate}</span>
                                  <span style={{ fontSize: '14px', color: daysColor }}>{daysText}</span>
                                </div>
                              );
                            }
                            default: return '-';
                          }
                        })()}
                      </td>
                    ))}
                  <td style={{ width: 32, minWidth: 32, maxWidth: 32 }} onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={(e) => openRowMenu(e, person.id)}
                      title="Row actions"
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
                    >
                      ⋯
                    </button>
                  </td>
                </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>

          {rowMenu && (
            <div
              onClick={closeRowMenu}
              style={{ position: 'fixed', inset: 0 }}
            >
              <div
                style={{ position: 'absolute', top: rowMenu.y, left: rowMenu.x, background: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,0.15)', borderRadius: 6 }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid #eee' }}
                  onClick={() => handleEditRow(rowMenu.rowId)}
                >
                  Edit
                </div>
                <div
                  style={{ padding: '8px 12px', cursor: 'pointer' }}
                  onClick={() => handleDeleteRow(rowMenu.rowId)}
                >
                  Delete
                </div>
              </div>
            </div>
          )}

          {loadingMore && (
            <div style={{ 
              display: 'flex', 
              justifyContent: 'center', 
              alignItems: 'center', 
              padding: '20px',
              marginTop: '20px'
            }}>
              <Loader />
              <span style={{ marginLeft: '12px', color: '#64748b', fontSize: '14px' }}>
                Loading more persons...
              </span>
            </div>
          )}
          {persons.length > 0 && (() => {
            // Use the tracked loadedCount (actual loaded persons before client-side filtering)
            const actualLoadedCount = loadedCount > 0 ? loadedCount : persons.length;
            // Use totalPersons from API for the total count
            const totalCount = totalElements || actualLoadedCount;
            const canGoPrev = currentPage > 0;
            const canGoNext = currentPage < totalPages - 1;
            
            return (
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '20px',
                borderTop: '1px solid #e5e7eb',
                backgroundColor: '#f9fafb',
                flexWrap: 'wrap',
                gap: '16px'
              }}>
                <div style={{ fontSize: '14px', color: '#6b7280' }}>
                  Showing {actualLoadedCount} of {totalCount} {totalCount === 1 ? 'person' : 'persons'}
                  {totalPages > 0 && (
                    <span style={{ marginLeft: '8px', color: '#9ca3af' }}>
                      (Page {currentPage + 1} of {totalPages})
                    </span>
                  )}
                </div>
                
                {totalPages > 1 && (
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button
                      onClick={handlePrevPage}
                      disabled={!canGoPrev || loading}
                      style={{
                        padding: '8px 16px',
                        fontSize: '14px',
                        fontWeight: '500',
                        color: canGoPrev ? '#374151' : '#9ca3af',
                        backgroundColor: canGoPrev ? '#ffffff' : '#f3f4f6',
                        border: '1px solid',
                        borderColor: canGoPrev ? '#d1d5db' : '#e5e7eb',
                        borderRadius: '6px',
                        cursor: canGoPrev && !loading ? 'pointer' : 'not-allowed',
                        transition: 'all 0.2s',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                      onMouseEnter={(e) => {
                        if (canGoPrev && !loading) {
                          e.currentTarget.style.backgroundColor = '#f9fafb';
                          e.currentTarget.style.borderColor = '#9ca3af';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (canGoPrev && !loading) {
                          e.currentTarget.style.backgroundColor = '#ffffff';
                          e.currentTarget.style.borderColor = '#d1d5db';
                        }
                      }}
                    >
                      ← Previous
                    </button>
                    <button
                      onClick={handleNextPage}
                      disabled={!canGoNext || loading}
                      style={{
                        padding: '8px 16px',
                        fontSize: '14px',
                        fontWeight: '500',
                        color: canGoNext ? '#374151' : '#9ca3af',
                        backgroundColor: canGoNext ? '#ffffff' : '#f3f4f6',
                        border: '1px solid',
                        borderColor: canGoNext ? '#d1d5db' : '#e5e7eb',
                        borderRadius: '6px',
                        cursor: canGoNext && !loading ? 'pointer' : 'not-allowed',
                        transition: 'all 0.2s',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                      onMouseEnter={(e) => {
                        if (canGoNext && !loading) {
                          e.currentTarget.style.backgroundColor = '#f9fafb';
                          e.currentTarget.style.borderColor = '#9ca3af';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (canGoNext && !loading) {
                          e.currentTarget.style.backgroundColor = '#ffffff';
                          e.currentTarget.style.borderColor = '#d1d5db';
                        }
                      }}
                    >
                      Next →
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
          {!hasMore && persons.length > 0 && totalElements > 0 && persons.length >= totalElements && (
            <div style={{ 
              textAlign: 'center', 
              padding: '10px 20px',
              color: '#64748b',
              fontSize: '14px',
              borderTop: '1px solid #e5e7eb',
              backgroundColor: '#f9fafb'
            }}>
              All persons loaded
            </div>
          )}
        </div>
      )}

      <FilterModal
        isOpen={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        onSave={handleSaveFilter}
        availableFields={availableFilterFields}
        fieldOptions={fieldOptions}
        defaultFilterName="Person"
        showVisibility={false}
      />

      {columnMenu && (
        <ColumnMenu
          isOpen={columnMenu.isOpen}
          columnName={columnMenu.columnName}
          currentSort={sortConfig || undefined}
          position={columnMenu.position}
          onClose={() => setColumnMenu(null)}
          onSortAscending={handleSortAscending}
          onSortDescending={handleSortDescending}
          onHideColumn={handleHideColumn}
          onInsertRight={handleInsertRight}
          onInsertLeft={handleInsertLeft}
        />
      )}

      <BulkEditModal
        isOpen={isBulkEditOpen}
        onClose={() => setIsBulkEditOpen(false)}
        onSave={handleBulkEdit}
        fields={bulkEditFields}
        selectedPersons={persons.filter(p => selectedPersons.has(p.id))}
      />

      <AddPersonModal
        isOpen={isAddPersonOpen}
        onClose={() => {
          setIsAddPersonOpen(false);
          // Clear location state using navigate to properly update React Router's location state
          // This will trigger the useEffect to reset hasHandledOpenModal.current
          navigate(location.pathname, { replace: true, state: {} });
        }}
        onSuccess={handlePersonAdded}
        filterMeta={filterMeta || undefined}
        mode={editPerson ? 'edit' : 'create'}
        person={editPerson}
      />

      {isCustomizeOpen && (
        <div onClick={() => setIsCustomizeOpen(false)} style={{ position: 'fixed', inset: 0 }}>
          <div className="customize-modal" onClick={e => e.stopPropagation()} style={{ position: 'absolute', top: (customizePos?.y || 100), left: (customizePos?.x || (window.innerWidth - 380)), width: 360, background: '#fff', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.2)', padding: 12 }}>
            <div className="customize-header">
              <h3>Customize columns</h3>
            </div>
            <div className="customize-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <input
                  type="text"
                  value={customizeSearch}
                  onChange={e => setCustomizeSearch(e.target.value)}
                  placeholder="Search..."
                  style={{ width: '65%', padding: '6px 8px' }}
                />
                <button onClick={addCustomField} style={{ background: '#007bff', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 4 }}>+ Custom field</button>
              </div>
              <div style={{ maxHeight: 360, overflow: 'auto' }}>
                <div style={{ fontWeight: 600, fontSize: 12, color: '#666', margin: '8px 0' }}>VISIBLE</div>
                {columnOrder
                  .filter(col => !tempHiddenColumns.has(col))
                  .filter(col => getColumnDisplayName(col).toLowerCase().includes(customizeSearch.toLowerCase()))
                  .map(col => (
                    <label key={col} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0' }}>
                      <input
                        type="checkbox"
                        checked={!tempHiddenColumns.has(col)}
                        onChange={() => toggleTempColumn(col)}
                      />
                      <span>{getColumnDisplayName(col)}</span>
                    </label>
                  ))}

                <div style={{ fontWeight: 600, fontSize: 12, color: '#666', margin: '12px 0 8px' }}>NOT VISIBLE</div>
                {columnOrder
                  .filter(col => tempHiddenColumns.has(col))
                  .filter(col => getColumnDisplayName(col).toLowerCase().includes(customizeSearch.toLowerCase()))
                  .map(col => (
                    <label key={col} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0' }}>
                      <input
                        type="checkbox"
                        checked={!tempHiddenColumns.has(col)}
                        onChange={() => toggleTempColumn(col)}
                      />
                      <span>{getColumnDisplayName(col)}</span>
                    </label>
                  ))}
              </div>
            </div>
            <div className="customize-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button onClick={() => setIsCustomizeOpen(false)} style={{ background: '#dc3545', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 4 }}>Cancel</button>
              <button onClick={saveCustomize} style={{ background: '#28a745', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 4 }}>Save</button>
            </div>
          </div>
        </div>
      )}

      {isAddCustomOpen && (
        <div onClick={() => setIsAddCustomOpen(false)} style={{ position: 'fixed', inset: 0 }}>
          <div className="customize-modal" onClick={e => e.stopPropagation()} style={{ position: 'absolute', top: (customizePos?.y || 120) + 20, left: (customizePos?.x || (window.innerWidth - 380)), width: 360, background: '#fff', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.2)', padding: 12 }}>
            <div className="customize-header">
              <h3>Add person field</h3>
            </div>
            <div className="customize-body" style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6 }}>
                <span>Field name (required)</span>
                <input
                  type="text"
                  value={newField.name}
                  onChange={e => setNewField(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Enter field name"
                  style={{ padding: '6px 8px' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                <span>Field type (required)</span>
                <select
                  value={newField.type}
                  onChange={e => setNewField(prev => ({ ...prev, type: e.target.value as any }))}
                  style={{ padding: '6px 8px' }}
                >
                  <option value="">Select type</option>
                  <option value="text">Text</option>
                  <option value="date">Date</option>
                  <option value="select">Single option</option>
                </select>
              </label>
            </div>
            <div className="customize-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button onClick={() => setIsAddCustomOpen(false)} style={{ background: '#dc3545', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 4 }}>Cancel</button>
              <button onClick={saveCustomField} disabled={!newField.name || !newField.type} style={{ background: '#28a745', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 4, opacity: (!newField.name || !newField.type) ? 0.6 : 1 }}>Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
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
            zIndex: 100000,
            animation: 'fadeIn 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            padding: '20px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              cancelDelete();
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              cancelDelete();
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
                background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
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
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                  </svg>
                </div>
                <h2
                  id="delete-confirm-title"
                  style={{
                    margin: 0,
                    fontSize: '20px',
                    fontWeight: 600,
                    color: '#ffffff',
                    lineHeight: '1.2'
                  }}
                >
                  Confirm Deletion
                </h2>
              </div>
              <button
                onClick={cancelDelete}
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
                {pendingBulkDelete ? (
                  <>
                    The selected <strong>{selectedPersons.size} person(s)</strong> will be deleted permanently. Do you want to continue?
                  </>
                ) : (
                  <>
                    This person will be deleted permanently. Do you want to continue?
                  </>
                )}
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
                onClick={cancelDelete}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: '#374151',
                  backgroundColor: '#ffffff',
                  border: '1.5px solid #e5e7eb',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = '#f9fafb';
                  e.currentTarget.style.borderColor = '#d1d5db';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = '#ffffff';
                  e.currentTarget.style.borderColor = '#e5e7eb';
                }}
              >
                Cancel
              </button>
              <button
                onClick={confirmDelete}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: '#ffffff',
                  backgroundColor: '#ef4444',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  transition: 'background-color 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#dc2626'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ef4444'}
              >
                Delete
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Success Confirmation Modal */}
      {showDeleteSuccess && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-success-title"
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
            zIndex: 100000,
            animation: 'fadeIn 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            padding: '20px'
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowDeleteSuccess(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setShowDeleteSuccess(false);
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
                background: 'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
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
                  id="delete-success-title"
                  style={{
                    margin: 0,
                    fontSize: '20px',
                    fontWeight: 600,
                    color: '#ffffff',
                    lineHeight: '1.2'
                  }}
                >
                  Person Deleted Successfully!
                </h2>
              </div>
              <button
                onClick={() => setShowDeleteSuccess(false)}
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
                {deletedPersonsCount === 1 ? (
                  <>
                    Person has been deleted successfully!
                  </>
                ) : (
                  <>
                    <strong>{deletedPersonsCount} person(s)</strong> have been deleted successfully!
                  </>
                )}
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
                onClick={() => setShowDeleteSuccess(false)}
                style={{
                  padding: '10px 20px',
                  fontSize: '14px',
                  fontWeight: 500,
                  color: '#ffffff',
                  backgroundColor: '#ec4899',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  transition: 'background-color 0.2s'
                }}
                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#be185d'}
                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ec4899'}
              >
                OK
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Multi-Select Tooltip */}
      {tooltipContent && tooltipPosition && createPortal(
        <div
          className="multi-select-tooltip"
          style={{
            position: 'fixed',
            left: `${tooltipPosition.x}px`,
            top: `${tooltipPosition.y}px`,
            zIndex: 10000,
            pointerEvents: 'none'
          }}
        >
          {tooltipContent}
        </div>,
        document.body
      )}

      {/* Custom Date Range Modal */}
      {isDateRangeModalOpen && createPortal(
        <div
          onClick={() => setIsDateRangeModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#fff',
              padding: '24px',
              borderRadius: '8px',
              minWidth: '400px',
              boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
            }}
          >
            <h3 style={{ margin: '0 0 16px 0', fontSize: '18px', fontWeight: 600 }}>Select Date Range</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: 500 }}>
                  Start Date
                </label>
                <input
                  type="date"
                  value={dateRange.start}
                  onChange={(e) => setDateRange(prev => ({ ...prev, start: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: '1px solid #ddd',
                    borderRadius: '4px',
                    fontSize: '14px',
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', marginBottom: '6px', fontSize: '14px', fontWeight: 500 }}>
                  End Date
                </label>
                <input
                  type="date"
                  value={dateRange.end}
                  onChange={(e) => setDateRange(prev => ({ ...prev, end: e.target.value }))}
                  min={dateRange.start || undefined}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: '1px solid #ddd',
                    borderRadius: '4px',
                    fontSize: '14px',
                  }}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: '12px', marginTop: '20px', justifyContent: 'flex-end' }}>
              <button
                onClick={() => {
                  setIsDateRangeModalOpen(false);
                  setDateRange({ start: '', end: '' });
                  setSelectedDateRangeOption('');
                }}
                style={{
                  padding: '8px 16px',
                  border: '1px solid #ddd',
                  borderRadius: '4px',
                  backgroundColor: '#fff',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: 500,
                }}
              >
                Clear
              </button>
              <button
                onClick={() => {
                  if (dateRange.start && dateRange.end) {
                    setIsDateRangeModalOpen(false);
                    setSelectedDateRangeOption(''); // Clear preset option when using custom range
                  }
                }}
                disabled={!dateRange.start || !dateRange.end}
                style={{
                  padding: '8px 16px',
                  border: 'none',
                  borderRadius: '4px',
                  backgroundColor: (!dateRange.start || !dateRange.end) ? '#ccc' : '#ec4899',
                  color: 'white',
                  cursor: (!dateRange.start || !dateRange.end) ? 'not-allowed' : 'pointer',
                  fontSize: '14px',
                  fontWeight: 500,
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

