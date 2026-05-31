/**
 * Example usage of VenueAutocomplete component
 * 
 * This file demonstrates how to use the VenueAutocomplete component
 * in different scenarios within a CRM application.
 */

import { useState } from 'react';
import VenueAutocomplete, { type VenueSuggestion } from './VenueAutocomplete';

// Example 1: Basic usage in a form
export function BasicVenueExample() {
  const [venue, setVenue] = useState('');

  const handleVenueSelect = (selectedVenue: VenueSuggestion) => {
    console.log('Selected venue:', selectedVenue);
    // The venue.description is automatically set as the value
  };

  return (
    <div>
      <label htmlFor="venue-input">Venue</label>
      <VenueAutocomplete
        id="venue-input"
        name="venue"
        value={venue}
        onChange={setVenue}
        onSelect={handleVenueSelect}
        placeholder="Search for a venue..."
      />
    </div>
  );
}

// Example 2: Usage with location-based search
export function LocationBasedVenueExample() {
  const [venue, setVenue] = useState('');
  const [latitude, setLatitude] = useState<number | undefined>(19.0760);
  const [longitude, setLongitude] = useState<number | undefined>(72.8777);

  // Get user's location (optional)
  const getUserLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLatitude(position.coords.latitude);
          setLongitude(position.coords.longitude);
        },
        (error) => {
          console.error('Error getting location:', error);
        }
      );
    }
  };

  return (
    <div>
      <label htmlFor="venue-location-input">Venue (with location)</label>
      <VenueAutocomplete
        id="venue-location-input"
        name="venue"
        value={venue}
        onChange={setVenue}
        latitude={latitude}
        longitude={longitude}
        placeholder="Search for venues near you..."
      />
      <button onClick={getUserLocation}>Use My Location</button>
    </div>
  );
}

// Example 3: Usage in a deal creation form
export function DealFormVenueExample() {
  const [formData, setFormData] = useState({
    name: '',
    value: '',
    venue: '',
  });

  const handleVenueSelect = (venue: VenueSuggestion) => {
    // Store the full description for the backend
    setFormData(prev => ({
      ...prev,
      venue: venue.description,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Create deal with venue
    // Note: In a real implementation, you would get the token from your auth system
    // const token = getStoredToken(); // Example: import from auth utils
    const token = 'your-auth-token'; // Replace with actual token retrieval
    
    try {
      const response = await fetch('/api/deals', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...formData,
          venue: formData.venue, // Full description from autocomplete
        }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to create deal');
      }
      
      const result = await response.json();
      console.log('Deal created:', result);
      // Handle success...
    } catch (error) {
      console.error('Error creating deal:', error);
      // Handle error...
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <div>
        <label htmlFor="deal-name">Deal Name</label>
        <input
          id="deal-name"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
        />
      </div>
      
      <div>
        <label htmlFor="deal-venue">Venue</label>
        <VenueAutocomplete
          id="deal-venue"
          name="venue"
          value={formData.venue}
          onChange={(value) => setFormData({ ...formData, venue: value })}
          onSelect={handleVenueSelect}
        />
      </div>
      
      <button type="submit">Create Deal</button>
    </form>
  );
}

// Example 4: Disabled state
export function DisabledVenueExample() {
  const [venue, setVenue] = useState('Taj Palace Hotel, Mumbai');
  const [isDisabled, setIsDisabled] = useState(false);

  return (
    <div>
      <label htmlFor="venue-disabled-input">Venue</label>
      <VenueAutocomplete
        id="venue-disabled-input"
        value={venue}
        onChange={setVenue}
        disabled={isDisabled}
      />
      <button onClick={() => setIsDisabled(!isDisabled)}>
        {isDisabled ? 'Enable' : 'Disable'}
      </button>
    </div>
  );
}

// Example 5: With error display
export function VenueWithErrorExample() {
  const [venue, setVenue] = useState('');

  return (
    <div>
      <label htmlFor="venue-error-input">Venue</label>
      <VenueAutocomplete
        id="venue-error-input"
        value={venue}
        onChange={setVenue}
        showError={true}
      />
    </div>
  );
}


