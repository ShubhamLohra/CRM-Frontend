import { useState, useEffect, useRef, useCallback, type ChangeEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { cityOptions } from '../utils/cityOptions';
import './CityAutocomplete.css';

export interface CityAutocompleteProps {
  /** Current value of the city input */
  value: string;
  /** Callback when city value changes */
  onChange: (value: string) => void;
  /** Callback when a city is selected from the dropdown */
  onSelect?: (city: string) => void;
  /** Placeholder text for the input */
  placeholder?: string;
  /** Whether the input is disabled */
  disabled?: boolean;
  /** HTML id for the input element */
  id?: string;
  /** HTML name attribute for the input */
  name?: string;
  /** CSS class name for the wrapper */
  className?: string;
  /** Callback when input loses focus */
  onBlur?: () => void;
  /** Whether to auto-focus the input */
  autoFocus?: boolean;
  /** Whether to show all cities in a dropdown when the field is focused and empty */
  showAllOnFocus?: boolean;
  /** Whether to render suggestions in a portal attached to document.body (helps avoid clipping in some layouts) */
  usePortal?: boolean;
  /** Whether the user is allowed to type to search; if false, behaves like a pure dropdown */
  allowTyping?: boolean;
  /** Whether to show a clear/unselect option when a value is selected */
  allowClear?: boolean;
}

/**
 * Searchable city autocomplete component with client-side filtering
 */
export default function CityAutocomplete({
  value,
  onChange,
  onSelect,
  placeholder = 'Select a city',
  disabled = false,
  id,
  name,
  className = '',
  onBlur,
  autoFocus = false,
  showAllOnFocus = false,
  usePortal = true,
  allowTyping = false,
  allowClear = true,
}: CityAutocompleteProps) {
  const [filteredCities, setFilteredCities] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [searchQuery, setSearchQuery] = useState('');
  const [positionUpdate, setPositionUpdate] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  /**
   * Filter cities based on search query
   */
  const filterCities = useCallback((query: string) => {
    const effectiveQuery = allowTyping ? query : '';
    const trimmedQuery = effectiveQuery.trim().toLowerCase();
    let filtered: string[];

    if (!trimmedQuery) {
      if (!showAllOnFocus) {
        setFilteredCities([]);
        setShowSuggestions(false);
        setHighlightedIndex(-1);
        return;
      }
      filtered = [...cityOptions];
    } else {
      filtered = cityOptions.filter((city) => {
        const cityLower = city.toLowerCase();
        // Match if city name (before comma) contains the query
        const cityName = cityLower.split(',')[0].trim();
        return cityName.includes(trimmedQuery);
      });
    }

    // Sort results: exact matches first, then starts with, then contains
    const sorted = filtered.sort((a, b) => {
      const aLower = a.toLowerCase();
      const bLower = b.toLowerCase();
      const aName = aLower.split(',')[0].trim();
      const bName = bLower.split(',')[0].trim();

      if (!trimmedQuery) {
        // No query – sort alphabetically by city name
        return aName.localeCompare(bName);
      }

      // Exact match first
      if (aName === trimmedQuery && bName !== trimmedQuery) return -1;
      if (bName === trimmedQuery && aName !== trimmedQuery) return 1;
      
      // Starts with query
      if (aName.startsWith(trimmedQuery) && !bName.startsWith(trimmedQuery)) return -1;
      if (bName.startsWith(trimmedQuery) && !aName.startsWith(trimmedQuery)) return 1;
      
      // Alphabetical order
      return aName.localeCompare(bName);
    });

    setFilteredCities(sorted);
    setShowSuggestions(sorted.length > 0);
    setHighlightedIndex(-1);
  }, [showAllOnFocus, allowTyping]);

  /**
   * Handle input change
   */
  const handleInputChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    if (!allowTyping) {
      return;
    }
    const newValue = e.target.value;
    setSearchQuery(newValue);
    onChange(newValue);
    filterCities(newValue);
  }, [allowTyping, onChange, filterCities]);

  /**
   * Handle city selection from suggestions
   */
  const handleSelectCity = useCallback((city: string) => {
    onChange(city);
    if (onSelect) {
      onSelect(city);
    }
    setSearchQuery(city);
    setShowSuggestions(false);
    setFilteredCities([]);
    setHighlightedIndex(-1);
    inputRef.current?.blur();
  }, [onChange, onSelect]);

  /**
   * Handle keyboard navigation
   */
  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || filteredCities.length === 0) {
      if (e.key === 'Enter' && onBlur) {
        onBlur();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex((prev) =>
          prev < filteredCities.length - 1 ? prev + 1 : prev
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : -1));
        break;
      case 'Enter':
        e.preventDefault();
        if (highlightedIndex >= 0 && highlightedIndex < filteredCities.length) {
          handleSelectCity(filteredCities[highlightedIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setShowSuggestions(false);
        setFilteredCities([]);
        setHighlightedIndex(-1);
        inputRef.current?.blur();
        break;
    }
  }, [showSuggestions, filteredCities, highlightedIndex, handleSelectCity, onBlur]);

  /**
   * Handle input focus
   */
  const handleFocus = useCallback(() => {
    if (showAllOnFocus) {
      // Always show full city list on focus for multi-select style fields
      filterCities('');
    } else if (searchQuery.trim().length > 0) {
      filterCities(searchQuery);
    }
  }, [searchQuery, filterCities, showAllOnFocus]);

  /**
   * Handle input blur
   */
  const handleInputBlur = useCallback(() => {
    // Delay to allow click events on suggestions to fire first
    setTimeout(() => {
      // Only close if we're not clicking on a suggestion
      if (!suggestionsRef.current?.contains(document.activeElement)) {
        setShowSuggestions(false);
        if (onBlur) {
          onBlur();
        }
      }
    }, 250);
  }, [onBlur]);

  /**
   * Scroll highlighted item into view
   */
  useEffect(() => {
    if (highlightedIndex >= 0 && suggestionsRef.current) {
      const clearOffset = allowClear && (value || searchQuery) ? 1 : 0;
      const domIndex = highlightedIndex + clearOffset;
      const highlightedElement = suggestionsRef.current.children[domIndex] as HTMLElement;
      if (highlightedElement) {
        highlightedElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, [highlightedIndex, allowClear, value, searchQuery]);

  /**
   * Close suggestions when clicking outside
   */
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        wrapperRef.current && 
        !wrapperRef.current.contains(target) &&
        suggestionsRef.current &&
        !suggestionsRef.current.contains(target)
      ) {
        setShowSuggestions(false);
      }
    };

    if (showSuggestions) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showSuggestions]);

  /**
   * Initialize search query from value
   */
  useEffect(() => {
    if (value) {
      setSearchQuery(value);
    }
  }, [value]);

  /**
   * Update suggestions position on scroll/resize when using portal
   */
  useEffect(() => {
    if (!showSuggestions || !inputRef.current) return;

    const updatePosition = () => {
      // Force re-render to recalculate position
      setPositionUpdate(prev => prev + 1);
    };

    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);

    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [showSuggestions, positionUpdate]);

  // Extract input-specific classes (like deal-field-input, venue-input, form-input, person-field-input)
  const isFormInput = className && className.includes('form-input');
  const isInputSpecificClass = className && (className.includes('deal-field-input') || className.includes('venue-input') || className.includes('person-field-input'));
  const inputClassName = isFormInput || isInputSpecificClass ? className : '';
  const wrapperClassName = isFormInput ? 'form-input' : (className && !isInputSpecificClass ? className : '');

  return (
    <div className={`city-autocomplete-wrapper ${wrapperClassName}`} ref={wrapperRef}>
      <input
        ref={inputRef}
        type="text"
        id={id}
        name={name}
        className={inputClassName || 'city-autocomplete-input'}
        value={searchQuery}
        onChange={handleInputChange}
        onFocus={handleFocus}
        onBlur={handleInputBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoFocus={autoFocus}
        readOnly={!allowTyping}
      />
      {showSuggestions && filteredCities.length > 0 && (() => {
        const baseSuggestionsElement = (
          <div className="city-autocomplete-suggestions" ref={suggestionsRef}>
            {allowClear && (value || searchQuery) && (
              <div
                key="__clear__"
                className="city-autocomplete-suggestion city-autocomplete-clear"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectCity('');
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSelectCity('');
                }}
              >
                Clear selection
              </div>
            )}
            {filteredCities.map((city, index) => (
              <div
                key={city}
                className={`city-autocomplete-suggestion ${
                  index === highlightedIndex ? 'highlighted' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectCity(city);
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSelectCity(city);
                }}
                onMouseEnter={() => setHighlightedIndex(index)}
              >
                {city}
              </div>
            ))}
          </div>
        );

        if (!usePortal) {
          // Render suggestions directly under the input, constrained by the modal/container
          return baseSuggestionsElement;
        }

        const inputRect = inputRef.current?.getBoundingClientRect();
        const suggestionsStyle: React.CSSProperties = {
          position: 'fixed',
          top: inputRect ? inputRect.bottom + 4 : 0,
          left: inputRect ? inputRect.left : 0,
          width: inputRect ? inputRect.width : 'auto',
          zIndex: 10001,
        };

        // Use portal to render outside the component hierarchy to avoid overflow clipping
        return createPortal(
          <div className="city-autocomplete-suggestions" ref={suggestionsRef} style={suggestionsStyle}>
            {baseSuggestionsElement.props.children}
          </div>,
          document.body
        );
      })()}
    </div>
  );
}

