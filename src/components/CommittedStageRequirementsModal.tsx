import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import './CommittedStageRequirementsModal.css';
import type { Deal } from '../types/deal';
import CityAutocomplete from './CityAutocomplete';
import { withApiBase } from '../config/api';
import { formatIndianCurrency, parseIndianCurrency } from '../utils/indianNumberFormat';

function safeBudgetNumber(raw: string): number {
  const n = Number.parseFloat(parseIndianCurrency((raw || '').trim()));
  return Number.isFinite(n) ? n : 0;
}

/** Committed flow: sum planning + venue + decor for services that are included. */
function computeCommittedTotalEstimatedBudget(
  includePlanning: boolean,
  includeVenue: boolean,
  includeDecor: boolean,
  planningBudget: string,
  venueBudget: string,
  decorBudget: string,
): { raw: string; display: string } {
  let sum = 0;
  if (includePlanning) sum += safeBudgetNumber(planningBudget);
  if (includeVenue) sum += safeBudgetNumber(venueBudget);
  if (includeDecor) sum += safeBudgetNumber(decorBudget);
  if (sum <= 0) return { raw: '', display: '' };
  const raw = String(sum);
  return { raw, display: formatIndianCurrency(raw) };
}

interface VenueSuggestion {
  description: string;
  placeId: string;
  mainText: string;
  secondaryText: string;
}

interface CommittedStageRequirementsPayload {
  includePlanning: boolean;
  includeVenue: boolean;
  includeDecor: boolean;
  whatsappGroupCreated: boolean;
  planningBudget: string;
  planningRefundableToken: string;
  venueBudget: string;
  decorBudget: string;
  totalEstimatedBudget: string;
  city: string;
  eventDate: string;
  venue: string;
}

type ServiceOption = 'Planning' | 'Venue' | 'Decor';

export type CommittedStageRequirementsMode = 'committed' | 'qualified';

interface CommittedStageRequirementsModalProps {
  isOpen: boolean;
  deal?: Deal | null;
  onClose: () => void;
  onConfirm: (payload: CommittedStageRequirementsPayload) => Promise<void>;
  allowedServices?: ServiceOption[];
  lockServiceSelection?: boolean;
  mode?: CommittedStageRequirementsMode;
}

export default function CommittedStageRequirementsModal({
  isOpen,
  deal,
  onClose,
  onConfirm,
  allowedServices,
  lockServiceSelection = false,
  mode = 'committed',
}: CommittedStageRequirementsModalProps) {
  const isQualifiedMode = mode === 'qualified';
  const [includePlanning, setIncludePlanning] = useState(false);
  const [includeVenue, setIncludeVenue] = useState(false);
  const [includeDecor, setIncludeDecor] = useState(false);
  const [whatsappGroupCreated, setWhatsappGroupCreated] = useState(false);
  const [planningBudget, setPlanningBudget] = useState('');
  const [planningBudgetDisplay, setPlanningBudgetDisplay] = useState('');
  const [planningRefundableToken, setPlanningRefundableToken] = useState('');
  const [planningRefundableTokenDisplay, setPlanningRefundableTokenDisplay] = useState('');
  const [venueBudget, setVenueBudget] = useState('');
  const [venueBudgetDisplay, setVenueBudgetDisplay] = useState('');
  const [decorBudget, setDecorBudget] = useState('');
  const [decorBudgetDisplay, setDecorBudgetDisplay] = useState('');
  const [totalEstimatedBudget, setTotalEstimatedBudget] = useState('');
  const [totalEstimatedBudgetDisplay, setTotalEstimatedBudgetDisplay] = useState('');
  const [city, setCity] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [venue, setVenue] = useState('');
  const [venueSuggestions, setVenueSuggestions] = useState<VenueSuggestion[]>([]);
  const [showVenueSuggestions, setShowVenueSuggestions] = useState(false);
  const venueInputRef = useRef<HTMLInputElement | null>(null);
  const venueSuggestionsRef = useRef<HTMLDivElement | null>(null);
  const venueDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const allowedSet = new Set<ServiceOption>(allowedServices ?? ['Planning', 'Venue', 'Decor']);

  const fetchVenueSuggestions = useCallback(async (query: string) => {
    if (!query || query.trim().length < 2) {
      setVenueSuggestions([]);
      setShowVenueSuggestions(false);
      return;
    }
    try {
      const url = withApiBase(`/api/venues/autocomplete?input=${encodeURIComponent(query)}`);
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      });
      if (!response.ok) {
        setVenueSuggestions([]);
        setShowVenueSuggestions(false);
        return;
      }
      const data = await response.json();
      let mapped: VenueSuggestion[] = [];
      if (data?.predictions && Array.isArray(data.predictions)) {
        mapped = data.predictions.map((p: any) => ({
          description: p.description || '',
          placeId: p.place_id || p.reference || '',
          mainText: p.structured_formatting?.main_text || p.description || '',
          secondaryText: p.structured_formatting?.secondary_text || '',
        }));
      } else if (Array.isArray(data)) {
        mapped = data as VenueSuggestion[];
      }
      setVenueSuggestions(mapped);
      setShowVenueSuggestions(mapped.length > 0);
    } catch {
      setVenueSuggestions([]);
      setShowVenueSuggestions(false);
    }
  }, []);

  const handleVenueInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setVenue(value);
      if (venueDebounceRef.current) clearTimeout(venueDebounceRef.current);
      venueDebounceRef.current = setTimeout(() => {
        void fetchVenueSuggestions(value);
      }, 300);
    },
    [fetchVenueSuggestions],
  );

  useEffect(() => {
    if (!showVenueSuggestions) return;
    const handleClickOutside = (event: MouseEvent) => {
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
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showVenueSuggestions]);

  useEffect(() => {
    return () => {
      if (venueDebounceRef.current) clearTimeout(venueDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isOpen || !deal) return;
    let incPlanning = false;
    let incVenue = false;
    let incDecor = false;
    if (isQualifiedMode) {
      const ip = deal.interestedInPlanning === true;
      const id = deal.interestedInDecor === true;
      const iv = deal.interestedInVenue === true;
      if (ip || id || iv) {
        incPlanning = ip;
        incVenue = iv;
        incDecor = id;
      } else {
        incPlanning =
          deal.planningBudget != null ||
          deal.planningValue != null ||
          deal.planningRefundableToken != null ||
          deal.planning_refundable_token != null;
        incVenue = deal.venueBudget != null || deal.venueValue != null;
        incDecor = deal.decorBudget != null || deal.decorValue != null;
      }
      setIncludePlanning(incPlanning);
      setIncludeVenue(incVenue);
      setIncludeDecor(incDecor);
    } else if (lockServiceSelection && allowedServices && allowedServices.length > 0) {
      incPlanning = allowedSet.has('Planning');
      incVenue = allowedSet.has('Venue');
      incDecor = allowedSet.has('Decor');
      setIncludePlanning(incPlanning);
      setIncludeVenue(incVenue);
      setIncludeDecor(incDecor);
    } else {
      incPlanning = deal.planningBudget != null;
      incVenue = deal.venueBudget != null;
      incDecor = deal.decorBudget != null;
      setIncludePlanning(incPlanning);
      setIncludeVenue(incVenue);
      setIncludeDecor(incDecor);
    }
    setWhatsappGroupCreated(Boolean((deal as any).whatsappGroupCreated));
    const pb = deal.planningBudget != null ? String(deal.planningBudget) : '';
    const vb = deal.venueBudget != null ? String(deal.venueBudget) : '';
    const db = deal.decorBudget != null ? String(deal.decorBudget) : '';
    setPlanningBudget(pb);
    setPlanningBudgetDisplay(pb ? formatIndianCurrency(pb) : '');
    const prtRaw =
      deal.planningRefundableToken != null
        ? String(deal.planningRefundableToken)
        : deal.planning_refundable_token != null
          ? String(deal.planning_refundable_token)
          : '';
    setPlanningRefundableToken(prtRaw);
    setPlanningRefundableTokenDisplay(prtRaw ? formatIndianCurrency(prtRaw) : '');
    setVenueBudget(vb);
    setVenueBudgetDisplay(vb ? formatIndianCurrency(vb) : '');
    setDecorBudget(db);
    setDecorBudgetDisplay(db ? formatIndianCurrency(db) : '');
    {
      const { raw, display } = computeCommittedTotalEstimatedBudget(
        incPlanning,
        incVenue,
        incDecor,
        pb,
        vb,
        db,
      );
      setTotalEstimatedBudget(raw);
      setTotalEstimatedBudgetDisplay(display);
    }
    setCity(deal.city || '');
    setEventDate((deal.eventDate || '').slice(0, 10));
    setVenue(deal.venue || '');
    setVenueSuggestions([]);
    setShowVenueSuggestions(false);
    setError(null);
  }, [
    isOpen,
    deal?.id,
    deal?.interestedInPlanning,
    deal?.interestedInDecor,
    deal?.interestedInVenue,
    lockServiceSelection,
    isQualifiedMode,
    JSON.stringify(allowedServices),
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const { raw, display } = computeCommittedTotalEstimatedBudget(
      includePlanning,
      includeVenue,
      includeDecor,
      planningBudget,
      venueBudget,
      decorBudget,
    );
    setTotalEstimatedBudget(raw);
    setTotalEstimatedBudgetDisplay(display);
  }, [
    isOpen,
    includePlanning,
    includeVenue,
    includeDecor,
    planningBudget,
    venueBudget,
    decorBudget,
  ]);

  if (!isOpen || !deal) return null;

  const handleSubmit = async () => {
    if (!includePlanning && !includeVenue && !includeDecor) {
      setError(
        isQualifiedMode
          ? 'Select at least one interested service, then add budgets if you have them.'
          : 'Please select at least one service.',
      );
      return;
    }
    if (!isQualifiedMode) {
      if (!whatsappGroupCreated) {
        setError('Please confirm WhatsApp group is created.');
        return;
      }
      if (includePlanning && !planningBudget.trim()) {
        setError('Please enter planning budget.');
        return;
      }
      if (includePlanning && !planningRefundableToken.trim()) {
        setError('Please enter planning refundable token.');
        return;
      }
      if (includeVenue && !venueBudget.trim()) {
        setError('Please enter venue budget.');
        return;
      }
      if (includeDecor && !decorBudget.trim()) {
        setError('Please enter decor budget.');
        return;
      }
      if (!totalEstimatedBudget.trim()) {
        setError('Total estimated budget is calculated from planning, venue, and decor budgets. Please enter those amounts.');
        return;
      }
      if (!city.trim()) {
        setError('Please enter venue city.');
        return;
      }
      if (!eventDate) {
        setError('Please enter event date.');
        return;
      }
    }

    setSaving(true);
    setError(null);
    try {
      const totalPayload = computeCommittedTotalEstimatedBudget(
        includePlanning,
        includeVenue,
        includeDecor,
        planningBudget,
        venueBudget,
        decorBudget,
      ).raw;
      await onConfirm({
        includePlanning,
        includeVenue,
        includeDecor,
        whatsappGroupCreated,
        planningBudget,
        planningRefundableToken,
        venueBudget,
        decorBudget,
        totalEstimatedBudget: totalPayload,
        city,
        eventDate,
        venue,
      });
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Failed to save stage details.');
    } finally {
      setSaving(false);
    }
  };

  const requiredMark = isQualifiedMode ? '' : ' *';

  return createPortal(
    <div className="committed-stage-overlay" onClick={() => !saving && onClose()}>
      <div className="committed-stage-modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="committed-stage-title">
          {isQualifiedMode ? 'Qualified Stage Requirements' : 'Committed Stage Requirements'}
        </h3>
        <p className="committed-stage-subtitle">{deal.name}</p>
        <p className="committed-stage-helper">
          {isQualifiedMode
            ? 'Choose interested services first. Budgets appear only for the services you select (amounts optional). Venue city and name are always available below.'
            : 'Fields marked with * are required before moving stage.'}
        </p>

        <div className="committed-stage-section">
          <label className="committed-stage-label">
            {isQualifiedMode ? 'Interested services *' : 'Services Required *'}
          </label>
          <div className="committed-stage-checkboxes">
            {allowedSet.has('Planning') && (
              <button
                type="button"
                className={`committed-stage-service-option ${includePlanning ? 'active' : ''}`}
                onClick={() => {
                  if (isQualifiedMode) {
                    setIncludePlanning((prev) => {
                      const next = !prev;
                      if (!next) {
                        setPlanningBudget('');
                        setPlanningBudgetDisplay('');
                        setPlanningRefundableToken('');
                        setPlanningRefundableTokenDisplay('');
                      }
                      return next;
                    });
                  } else {
                    setIncludePlanning((prev) => !prev);
                  }
                  setError(null);
                }}
                disabled={saving || lockServiceSelection}
              >
                <span>Planning</span>
              </button>
            )}
            {allowedSet.has('Venue') && (
              <button
                type="button"
                className={`committed-stage-service-option ${includeVenue ? 'active' : ''}`}
                onClick={() => {
                  if (isQualifiedMode) {
                    setIncludeVenue((prev) => {
                      const next = !prev;
                      if (!next) {
                        setVenueBudget('');
                        setVenueBudgetDisplay('');
                      }
                      return next;
                    });
                  } else {
                    setIncludeVenue((prev) => !prev);
                  }
                  setError(null);
                }}
                disabled={saving || lockServiceSelection}
              >
                <span>Venue</span>
              </button>
            )}
            {allowedSet.has('Decor') && (
              <button
                type="button"
                className={`committed-stage-service-option ${includeDecor ? 'active' : ''}`}
                onClick={() => {
                  if (isQualifiedMode) {
                    setIncludeDecor((prev) => {
                      const next = !prev;
                      if (!next) {
                        setDecorBudget('');
                        setDecorBudgetDisplay('');
                      }
                      return next;
                    });
                  } else {
                    setIncludeDecor((prev) => !prev);
                  }
                  setError(null);
                }}
                disabled={saving || lockServiceSelection}
              >
                <span>Decor</span>
              </button>
            )}
          </div>
          {!isQualifiedMode && (
            <label className="committed-stage-whatsapp-option">
              <input
                type="checkbox"
                checked={whatsappGroupCreated}
                onChange={(e) => setWhatsappGroupCreated(e.target.checked)}
                disabled={saving}
              />
              <span>WhatsApp Group Created *</span>
            </label>
          )}
        </div>

        <div className="committed-stage-section">
          <label className="committed-stage-label">Budgets</label>
          {includePlanning && (
            <div className="committed-stage-field">
              <label className="committed-stage-field-label">{`Planning Budget${requiredMark}`}</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Enter planning budget"
                value={planningBudgetDisplay}
                onChange={(e) => {
                  const rawValue = parseIndianCurrency(e.target.value);
                  setPlanningBudget(rawValue);
                  setPlanningBudgetDisplay(rawValue ? formatIndianCurrency(rawValue) : '');
                  setError(null);
                }}
                onBlur={() =>
                  setPlanningBudgetDisplay(planningBudget ? formatIndianCurrency(planningBudget) : '')
                }
                disabled={saving}
                className="committed-stage-input"
              />
            </div>
          )}
          {includePlanning && (
            <div className="committed-stage-field">
              <label className="committed-stage-field-label">{`Planning Refundable Token${requiredMark}`}</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Enter planning refundable token"
                value={planningRefundableTokenDisplay}
                onChange={(e) => {
                  const rawValue = parseIndianCurrency(e.target.value);
                  setPlanningRefundableToken(rawValue);
                  setPlanningRefundableTokenDisplay(rawValue ? formatIndianCurrency(rawValue) : '');
                  setError(null);
                }}
                onBlur={() =>
                  setPlanningRefundableTokenDisplay(
                    planningRefundableToken ? formatIndianCurrency(planningRefundableToken) : '',
                  )
                }
                disabled={saving}
                className="committed-stage-input"
              />
            </div>
          )}
          {includeVenue && (
            <div className="committed-stage-field">
              <label className="committed-stage-field-label">{`Venue Budget${requiredMark}`}</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Enter venue budget"
                value={venueBudgetDisplay}
                onChange={(e) => {
                  const rawValue = parseIndianCurrency(e.target.value);
                  setVenueBudget(rawValue);
                  setVenueBudgetDisplay(rawValue ? formatIndianCurrency(rawValue) : '');
                  setError(null);
                }}
                onBlur={() => setVenueBudgetDisplay(venueBudget ? formatIndianCurrency(venueBudget) : '')}
                disabled={saving}
                className="committed-stage-input"
              />
            </div>
          )}
          {includeDecor && (
            <div className="committed-stage-field">
              <label className="committed-stage-field-label">{`Decor Budget${requiredMark}`}</label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Enter decor budget"
                value={decorBudgetDisplay}
                onChange={(e) => {
                  const rawValue = parseIndianCurrency(e.target.value);
                  setDecorBudget(rawValue);
                  setDecorBudgetDisplay(rawValue ? formatIndianCurrency(rawValue) : '');
                  setError(null);
                }}
                onBlur={() => setDecorBudgetDisplay(decorBudget ? formatIndianCurrency(decorBudget) : '')}
                disabled={saving}
                className="committed-stage-input"
              />
            </div>
          )}
          {!isQualifiedMode && (
            <div className="committed-stage-field">
              <label className="committed-stage-field-label">Total Estimated Budget *</label>
              <input
                type="text"
                readOnly
                aria-readonly="true"
                title="Planning + Venue + Decor budgets (selected services)"
                placeholder="—"
                value={totalEstimatedBudgetDisplay}
                disabled={saving}
                className="committed-stage-input committed-stage-input-readonly"
              />
              <p className="committed-stage-field-hint">Auto-calculated from planning, venue, and decor budgets.</p>
            </div>
          )}
        </div>

        <div className="committed-stage-section">
          <label className="committed-stage-label">{isQualifiedMode ? 'Venue Information' : 'Event Information'}</label>
          <div className="committed-stage-field">
            <label className="committed-stage-field-label">{`Venue City${requiredMark}`}</label>
            <CityAutocomplete
              value={city}
              onChange={(value) => setCity(value)}
              onSelect={(value) => setCity(value)}
              showAllOnFocus
              allowTyping
              usePortal={false}
              placeholder="Enter city (e.g. Jaipur)"
              className=""
            />
          </div>
          {isQualifiedMode && (
            <div className="committed-stage-field" style={{ position: 'relative' }}>
              <label className="committed-stage-field-label">Venue</label>
              <input
                ref={venueInputRef}
                type="text"
                value={venue}
                onChange={handleVenueInputChange}
                onFocus={() => {
                  if (venueSuggestions.length > 0) {
                    setShowVenueSuggestions(true);
                  } else if (venue.trim().length >= 2) {
                    void fetchVenueSuggestions(venue);
                  }
                }}
                disabled={saving}
                className="committed-stage-input"
                placeholder="Search for a venue..."
                autoComplete="off"
              />
              {showVenueSuggestions && venueSuggestions.length > 0 && (
                <div ref={venueSuggestionsRef} className="committed-stage-venue-suggestions">
                  {venueSuggestions.map((suggestion, index) => (
                    <div
                      key={suggestion.placeId || index}
                      className="committed-stage-venue-suggestion-item"
                      onClick={() => {
                        setVenue(suggestion.description);
                        setShowVenueSuggestions(false);
                        setVenueSuggestions([]);
                      }}
                    >
                      <div className="committed-stage-venue-suggestion-main">{suggestion.mainText}</div>
                      {suggestion.secondaryText && (
                        <div className="committed-stage-venue-suggestion-secondary">
                          {suggestion.secondaryText}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {!isQualifiedMode && (
            <div className="committed-stage-field">
              <label className="committed-stage-field-label">Event Date *</label>
              <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} disabled={saving} className="committed-stage-input" />
            </div>
          )}
        </div>

        {error && <p className="committed-stage-error">{error}</p>}

        <div className="committed-stage-actions">
          <button className="committed-stage-cancel-btn" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="committed-stage-submit-btn" type="button" onClick={() => void handleSubmit()} disabled={saving}>{saving ? 'Saving...' : 'Save & Move'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
