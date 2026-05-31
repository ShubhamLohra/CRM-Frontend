import { useState, useEffect, useRef, useCallback, type ChangeEvent, type KeyboardEvent } from 'react';
import { withApiBase } from '../config/api';
import './VenueAutocomplete.css';

/**
 * Venue suggestion from OLA Maps API
 */
export interface VenueSuggestion {
  description: string;
  placeId: string;
  mainText: string;
  secondaryText: string;
  distanceMeters?: number;
}

/**
 * Props for VenueAutocomplete component
 */
export interface VenueAutocompleteProps {
  /** Current value of the venue input */
  value: string;
  /** Callback when venue value changes */
  onChange: (value: string) => void;
  /** Callback when a venue is selected from suggestions */
  onSelect?: (venue: VenueSuggestion) => void;
  /** Placeholder text for the input */
  placeholder?: string;
  /** Whether the input is disabled */
  disabled?: boolean;
  /** HTML id for the input element */
  id?: string;
  /** HTML name attribute for the input */
  name?: string;
  /** Optional latitude for location-based search */
  latitude?: number;
  /** Optional longitude for location-based search */
  longitude?: number;
  /** CSS class name for the wrapper */
  className?: string;
  /** Whether to show error messages */
  showError?: boolean;
}

/**
 * Reusable venue autocomplete component that integrates with OLA Maps API via backend
 */
export default function VenueAutocomplete({
  value,
  onChange,
  onSelect,
  placeholder = 'Search for a venue...',
  disabled = false,
  id,
  name,
  latitude,
  longitude,
  className = '',
  showError = true,
}: VenueAutocompleteProps) {
  const [suggestions, setSuggestions] = useState<VenueSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Fetch venue suggestions from backend API
   */
  const fetchVenueSuggestions = useCallback(async (query: string) => {
    if (!query || query.trim().length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Build URL with query parameters
      const trimmedQuery = query.trim();
      const params = new URLSearchParams({
        input: trimmedQuery,
      });

      // Add optional location parameters
      if (latitude !== undefined && longitude !== undefined) {
        params.append('latitude', latitude.toString());
        params.append('longitude', longitude.toString());
      }

      const url = withApiBase(`/api/venues/autocomplete?${params.toString()}`);

      // Debug logging in development
      if (import.meta.env.DEV) {
        console.log('[VenueAutocomplete] Fetching from:', url);
        console.log('[VenueAutocomplete] Query:', trimmedQuery);
        console.log('[VenueAutocomplete] Params:', params.toString());
      }

      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'same-origin',
      });

      // Debug logging
      if (import.meta.env.DEV) {
        console.log('[VenueAutocomplete] Response status:', response.status, response.statusText);
      }

      if (!response.ok) {
        let errorMessage = `Failed to fetch venue suggestions (${response.status})`;
        try {
          const errorData = await response.json();
          if (errorData.message) {
            errorMessage = errorData.message;
          }
        } catch {
          errorMessage = response.statusText || errorMessage;
        }
        throw new Error(errorMessage);
      }

      const data = await response.json();

      // Debug logging in development
      if (import.meta.env.DEV) {
        console.log('[VenueAutocomplete] API Response:', {
          url,
          data,
          hasPredictions: data?.predictions && Array.isArray(data.predictions),
          predictionsLength: data?.predictions?.length || 0,
        });
      }

      // Handle OLA API response format: { predictions: [...], status: "ok" }
      if (data?.predictions && Array.isArray(data.predictions)) {
        // Map OLA API format to our VenueSuggestion format
        const mappedSuggestions: VenueSuggestion[] = data.predictions.map((prediction: any) => ({
          description: prediction.description || '',
          placeId: prediction.place_id || prediction.reference || '',
          mainText: prediction.structured_formatting?.main_text || prediction.description || '',
          secondaryText: prediction.structured_formatting?.secondary_text || '',
          // distanceMeters is not in the OLA API response, so we'll leave it undefined
        }));

        setSuggestions(mappedSuggestions);
        // Always show suggestions if we have data
        setShowSuggestions(mappedSuggestions.length > 0);
        setHighlightedIndex(-1);
        
        // Debug logging
        if (import.meta.env.DEV) {
          console.log('[VenueAutocomplete] Mapped suggestions:', mappedSuggestions.length, 'items');
          console.log('[VenueAutocomplete] First suggestion:', mappedSuggestions[0]);
        }
      } else if (Array.isArray(data)) {
        // Fallback: if it's already an array (for backward compatibility)
        setSuggestions(data);
        setShowSuggestions(data.length > 0);
        setHighlightedIndex(-1);
      } else {
        console.warn('[VenueAutocomplete] Unexpected response format:', typeof data, data);
        setSuggestions([]);
        setShowSuggestions(false);
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch venue suggestions';
      
      // Handle CORS and network errors
      if (err instanceof TypeError && err.message.includes('fetch')) {
        setError('Unable to connect to server. Please check your connection.');
        console.error('Network error when fetching venue suggestions:', {
          error: err,
          url: withApiBase('/api/venues/autocomplete'),
        });
      } else {
        setError(errorMessage);
        console.error('Error fetching venue suggestions:', err);
      }
      
      setSuggestions([]);
      setShowSuggestions(false);
    } finally {
      setLoading(false);
    }
  }, [latitude, longitude]);

  /**
   * Debounced search handler
   */
  const handleInputChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const newValue = e.target.value;
    onChange(newValue);
    setError(null);

    // Clear previous timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }

    // If input is cleared or less than 2 characters, clear suggestions immediately
    if (newValue.trim().length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      setLoading(false);
      return;
    }

    // Debounce API calls (300ms)
    debounceTimeoutRef.current = setTimeout(() => {
      if (import.meta.env.DEV) {
        console.log('[VenueAutocomplete] Triggering search for:', newValue);
      }
      void fetchVenueSuggestions(newValue);
    }, 300);
  }, [onChange, fetchVenueSuggestions]);

  /**
   * Handle venue selection from suggestions
   */
  const handleSelectVenue = useCallback((venue: VenueSuggestion) => {
    onChange(venue.description);
    setShowSuggestions(false);
    setSuggestions([]);
    setHighlightedIndex(-1);
    setError(null);
    
    if (onSelect) {
      onSelect(venue);
    }
    
    // Focus back on input
    inputRef.current?.focus();
  }, [onChange, onSelect]);

  /**
   * Handle keyboard navigation
   */
  const handleKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) {
      if (e.key === 'Enter') {
        e.preventDefault();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex((prev) => 
          prev < suggestions.length - 1 ? prev + 1 : prev
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : -1));
        break;
      case 'Enter':
        e.preventDefault();
        if (highlightedIndex >= 0 && highlightedIndex < suggestions.length) {
          handleSelectVenue(suggestions[highlightedIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setShowSuggestions(false);
        setHighlightedIndex(-1);
        break;
    }
  }, [showSuggestions, suggestions, highlightedIndex, handleSelectVenue]);

  /**
   * Handle input focus
   */
  const handleFocus = useCallback(() => {
    // Show suggestions if we have them and input has at least 2 characters
    if (suggestions.length > 0 && value.trim().length >= 2) {
      setShowSuggestions(true);
    }
    // If input has 2+ characters but no suggestions yet, trigger a search
    else if (value.trim().length >= 2 && !loading && suggestions.length === 0) {
      void fetchVenueSuggestions(value);
    }
  }, [suggestions.length, value, loading, fetchVenueSuggestions]);

  /**
   * Close suggestions when clicking outside
   */
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        inputRef.current &&
        suggestionsRef.current &&
        !inputRef.current.contains(target) &&
        !suggestionsRef.current.contains(target)
      ) {
        setShowSuggestions(false);
        setHighlightedIndex(-1);
      }
    };

    if (showSuggestions) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [showSuggestions]);

  /**
   * Cleanup debounce timeout on unmount
   */
  useEffect(() => {
    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, []);

  return (
    <div className={`venue-autocomplete ${className}`}>
      <div className="venue-autocomplete-wrapper">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          value={value}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          className="venue-autocomplete-input"
          aria-autocomplete="list"
          aria-expanded={showSuggestions}
          aria-haspopup="listbox"
        />
        {loading && (
          <span className="venue-autocomplete-loading" aria-label="Loading suggestions">
            Searching...
          </span>
        )}
      </div>

      {showError && error && (
        <div className="venue-autocomplete-error" role="alert">
          {error}
        </div>
      )}

      {showSuggestions && suggestions.length > 0 && (
        <div
          ref={suggestionsRef}
          className="venue-autocomplete-suggestions"
          role="listbox"
        >
          {suggestions.map((venue, index) => (
            <div
              key={venue.placeId || index}
              className={`venue-autocomplete-suggestion ${
                index === highlightedIndex ? 'highlighted' : ''
              }`}
              onClick={() => handleSelectVenue(venue)}
              onMouseEnter={() => setHighlightedIndex(index)}
              role="option"
              aria-selected={index === highlightedIndex}
            >
              <div className="venue-suggestion-main">{venue.mainText}</div>
              {venue.secondaryText && (
                <div className="venue-suggestion-secondary">{venue.secondaryText}</div>
              )}
              {venue.distanceMeters !== undefined && (
                <div className="venue-suggestion-distance">
                  {(venue.distanceMeters / 1000).toFixed(1)} km away
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showSuggestions && !loading && value.trim().length >= 2 && suggestions.length === 0 && !error && (
        <div className="venue-autocomplete-no-results">
          No venues found. Try a different search term.
        </div>
      )}
    </div>
  );
}

