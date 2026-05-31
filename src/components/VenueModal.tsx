import { useState, useEffect, useRef, useCallback, ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import './VenueModal.css';
import { withApiBase } from '../config/api';
import CityAutocomplete from './CityAutocomplete';

interface VenueSuggestion {
  description: string;
  placeId: string;
  mainText: string;
  secondaryText: string;
  distanceMeters?: number;
}

interface VenueModalProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * Called when the user confirms the modal.
   * - venue: required venue string
   * - city: city string when provided or required
   * - labelName: optional label name (for makeup category)
   */
  onConfirm: (venue: string, city?: string | null, labelName?: string | null) => Promise<void>;
  dealName?: string;
  currentVenue?: string | null;
  currentCity?: string | null;
  organizationCategory?: string | null;
  currentLabelId?: number | null;
}

const LABEL_OPTIONS = [
  { value: 'Party Makeup', label: 'Party Makeup' },
  { value: 'Bridal Makeup', label: 'Bridal Makeup' },
];

export default function VenueModal({
  isOpen,
  onClose,
  onConfirm,
  dealName,
  currentVenue,
  currentCity,
  organizationCategory,
  currentLabelId,
}: VenueModalProps) {
  const [venue, setVenue] = useState<string>('');
  const [city, setCity] = useState<string>('');
  const [selectedLabel, setSelectedLabel] = useState<string>('');
  const [venueSuggestions, setVenueSuggestions] = useState<VenueSuggestion[]>([]);
  const [showVenueSuggestions, setShowVenueSuggestions] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const venueSuggestionsRef = useRef<HTMLDivElement>(null);
  const debounceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  const isMakeupCategory = organizationCategory?.toLowerCase() === 'makeup';
  const venueAlreadySet = currentVenue && currentVenue.trim() !== '';
  const cityAlreadySet = currentCity && currentCity.trim() !== '';
  const needsVenue = !venueAlreadySet;
  const needsCity = !cityAlreadySet;
  const needsLabel = isMakeupCategory && !currentLabelId;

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

      // Debug logging to see what we're getting
      console.log('[VenueModal] API Response:', {
        url,
        status: response.status,
        data,
        hasPredictions: data?.predictions && Array.isArray(data.predictions),
        predictionsLength: data?.predictions?.length || 0,
      });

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

        console.log('[VenueModal] Mapped suggestions:', mappedSuggestions.length, 'items');
        setVenueSuggestions(mappedSuggestions);
        setShowVenueSuggestions(mappedSuggestions.length > 0);
        
        // Debug: Log if we have suggestions but they're not showing
        if (mappedSuggestions.length > 0) {
          console.log('[VenueModal] First suggestion:', mappedSuggestions[0]);
        }
      } else if (Array.isArray(data)) {
        // Fallback: if it's already an array (for backward compatibility)
        console.log('[VenueModal] Setting suggestions (direct array):', data.length, 'items');
        setVenueSuggestions(data);
        setShowVenueSuggestions(data.length > 0);
      } else {
        console.warn('[VenueModal] Unexpected response format:', typeof data, data);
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
    setVenue(value);
    setError(null);

    // Clear previous timeout
    if (debounceTimeoutRef.current) {
      clearTimeout(debounceTimeoutRef.current);
    }

    // Debounce API calls
    debounceTimeoutRef.current = setTimeout(() => {
      void fetchVenueSuggestions(value);
    }, 300);
  }, [fetchVenueSuggestions]);

  // Close venue suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        inputRef.current &&
        venueSuggestionsRef.current &&
        !inputRef.current.contains(target) &&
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

  // Cleanup debounce timeout on unmount
  useEffect(() => {
    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      // Set initial venue if provided
      const initialVenue = currentVenue || '';
      setVenue(initialVenue);
       // Set initial city if provided
      const initialCity = currentCity || '';
      setCity(initialCity);
      setSelectedLabel('');
      setError(null);
      setVenueSuggestions([]);
      setShowVenueSuggestions(false);
      
      // Focus input after modal opens
      setTimeout(() => {
        if (needsVenue) {
          inputRef.current?.focus();
          if (initialVenue) {
            inputRef.current?.select();
          }
        }
      }, 100);
    }
  }, [isOpen, currentVenue, needsVenue]);

  const handleSubmit = async () => {
    const trimmedVenue = venue.trim();
    const trimmedCity = city.trim();
    
    // Validate venue if needed
    if (needsVenue && !trimmedVenue) {
      setError('Please enter a venue');
      return;
    }
    
    // Validate city if needed
    if (needsCity && !trimmedCity) {
      setError('Please select a city');
      return;
    }

    // Validate label if needed
    if (needsLabel && !selectedLabel) {
      setError('Please select a label');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      // If venue is already set, pass it; otherwise use the entered venue
      const venueToSubmit = venueAlreadySet ? currentVenue! : trimmedVenue;
      // Pass label only if makeup category and label is selected
      const labelToSubmit = needsLabel ? selectedLabel : null;
      await onConfirm(venueToSubmit, trimmedCity || null, labelToSubmit);
      // Reset state on success
      setVenue('');
      setCity('');
      setSelectedLabel('');
      setVenueSuggestions([]);
      setShowVenueSuggestions(false);
      onClose();
    } catch (err: any) {
      console.error('Failed to update venue:', err);
      setError(err?.response?.data?.message || err?.message || 'Failed to update venue. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (saving) return;
    setVenue('');
    setCity('');
    setSelectedLabel('');
    setVenueSuggestions([]);
    setShowVenueSuggestions(false);
    setError(null);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !saving) {
      e.preventDefault();
      void handleSubmit();
    } else if (e.key === 'Escape') {
      handleClose();
    }
  };

  const handleSuggestionClick = (suggestion: VenueSuggestion) => {
    setVenue(suggestion.description);
    setShowVenueSuggestions(false);
    setVenueSuggestions([]);
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="venue-overlay" onClick={handleClose}>
      <div className="venue-modal" onClick={(e) => e.stopPropagation()}>
        <div className="venue-header">
          <h2>Add Venue</h2>
          <button 
            className="venue-close" 
            onClick={handleClose} 
            aria-label="Close" 
            disabled={saving}
          >
            ×
          </button>
        </div>

        <div className="venue-content">
          {dealName && (
            <p className="venue-deal-name">Deal: {dealName}</p>
          )}
          <p className="venue-description">
            {venueAlreadySet && cityAlreadySet
              ? 'Please select a label to move the deal to the next stage.'
              : needsLabel
              ? 'Please enter the missing venue and city details, then select a label to move the deal to the next stage.'
              : needsVenue && needsCity
              ? 'Please enter the venue and city to move the deal to the next stage.'
              : needsVenue
              ? 'Please enter the venue to move the deal to the next stage.'
              : 'Please select the city to move the deal to the next stage.'}
          </p>

          {needsVenue && (
            <div className="venue-input-group" style={{ position: 'relative', zIndex: 1 }}>
              <label htmlFor="venue-input" className="venue-label">
                Venue *
              </label>
              <input
                ref={inputRef}
                id="venue-input"
                type="text"
                className="venue-input"
                value={venue}
                onChange={handleVenueInputChange}
                onFocus={() => {
                  // Show suggestions if we have them
                  if (venueSuggestions.length > 0) {
                    console.log('[VenueModal] Focus: Showing', venueSuggestions.length, 'suggestions');
                    setShowVenueSuggestions(true);
                  }
                  // If we have input but no suggestions, trigger a search
                  else if (venue && venue.trim().length >= 2) {
                    console.log('[VenueModal] Focus: Triggering search for', venue);
                    void fetchVenueSuggestions(venue);
                  }
                }}
                onKeyDown={handleKeyDown}
                placeholder="Search for a venue..."
                disabled={saving}
                autoComplete="off"
              />
              {showVenueSuggestions && venueSuggestions.length > 0 && (
                <div
                  ref={venueSuggestionsRef}
                  className="venue-suggestions"
                  style={{ zIndex: 10001 }}
                >
                  {venueSuggestions.map((suggestion, index) => (
                    <div
                      key={suggestion.placeId || index}
                      className="venue-suggestion-item"
                      onClick={() => handleSuggestionClick(suggestion)}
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
              {/* Debug: Show if we have suggestions but they're not displaying */}
              {import.meta.env.DEV && venueSuggestions.length > 0 && !showVenueSuggestions && (
                <div style={{ 
                  position: 'absolute', 
                  top: '100%', 
                  left: 0, 
                  background: 'yellow', 
                  padding: '4px', 
                  fontSize: '10px',
                  zIndex: 10002 
                }}>
                  DEBUG: {venueSuggestions.length} suggestions available but not showing
                </div>
              )}
            </div>
          )}

          {/* City input (optional) */}
          <div className="venue-input-group">
            <label htmlFor="city-input" className="venue-label">
              City {needsCity ? '*' : ''}
            </label>
            <CityAutocomplete
              id="city-input"
              value={city}
              onChange={setCity}
              showAllOnFocus
              placeholder="Select a city"
              disabled={saving}
              className="venue-input"
            />
          </div>

          {needsLabel && (
            <div className="venue-input-group">
              <label className="venue-label">
                Label *
              </label>
              <div className="venue-label-options">
                {LABEL_OPTIONS.map((option) => {
                  const isBridal = option.value.toLowerCase().includes('bridal');
                  const isSelected = selectedLabel === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`venue-label-option ${isSelected ? 'selected' : ''}`}
                      style={{
                        backgroundColor: isSelected 
                          ? (isBridal ? '#E91E63' : '#FF9800')
                          : 'transparent',
                        color: isSelected ? 'white' : (isBridal ? '#E91E63' : '#FF9800'),
                        borderColor: isBridal ? '#E91E63' : '#FF9800',
                      }}
                      onClick={() => {
                        setSelectedLabel(option.value);
                        setError(null);
                      }}
                      disabled={saving}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <p className="venue-error">{error}</p>
          )}
        </div>

        <div className="venue-footer">
          <button
            className="venue-cancel"
            onClick={handleClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            className="venue-submit"
            onClick={handleSubmit}
            disabled={saving || (needsVenue && !venue.trim()) || (needsCity && !city.trim()) || (needsLabel && !selectedLabel)}
          >
            {saving ? 'Saving...' : 'Save & Move to Next Stage'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

