import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './DealValueModal.css';
import type { DealSource, DealSubSource, DealServiceAssignment } from '../types/deal';
import type { DealEventTypeByDateMapping } from '../types/calendar';

const formatTbsServiceType = (value: string | null | undefined): string => {
  if (value === 'PLANNING') return 'Planning';
  if (value === 'DECOR') return 'Decor';
  if (value === 'VENUE') return 'Venue';
  return value || 'Service';
};

// Source and Sub-Source constants
const DEAL_SOURCE_OPTIONS: Array<{ value: DealSource; label: string }> = [
  { value: 'Direct', label: 'Direct' },
  { value: 'Divert', label: 'Divert' },
  { value: 'Reference', label: 'Reference' },
  { value: 'Planner', label: 'Planner' },
  { value: 'TBS', label: 'TBS' },
];

const DEAL_SUB_SOURCE_OPTIONS: Array<{ value: DealSubSource; label: string }> = [
  { value: 'Instagram', label: 'Instagram' },
  { value: 'Whatsapp', label: 'Whatsapp' },
  { value: 'Landing Page', label: 'Landing Page' },
  { value: 'Email', label: 'Email' },
];

// Format number in Indian format (thousands, lakhs, crores)
const formatIndianCurrency = (value: number | string): string => {
  if (value === '' || value === null || value === undefined) return '';
  const numValue = typeof value === 'string' ? parseFloat(value.replace(/,/g, '')) : value;
  if (isNaN(numValue)) return '';
  
  // Use Indian locale for proper formatting
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format(numValue);
};

// Parse formatted Indian currency string to number
const parseIndianCurrency = (value: string): string => {
  // Remove all commas and return the numeric string
  return value.replace(/,/g, '');
};

const getServiceValueByType = (
  serviceType: string,
  values: {
    planningValue?: number | null;
    decorValue?: number | null;
    venueValue?: number | null;
  },
): number => {
  if (serviceType === 'PLANNING') return Number(values.planningValue || 0);
  if (serviceType === 'DECOR') return Number(values.decorValue || 0);
  if (serviceType === 'VENUE') return Number(values.venueValue || 0);
  return 0;
};

interface DealValueModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (
    dealValue: number,
    commissionAmount?: number,
    source?: DealSource,
    subSource?: DealSubSource,
    eventMappings?: DealEventTypeByDateMapping[],
    serviceOutcomes?: Array<{
      serviceType: string;
      serviceValue: number;
      planningRefundableToken?: number;
      venueNonRefundableToken?: number;
    }>,
  ) => Promise<void>;
  dealName?: string;
  currentValue?: number;
  currentCommission?: number | null;
  dealSource?: DealSource | null;
  dealSubSource?: DealSubSource | null;
  currentEventDate?: string | null;
  currentEventType?: string | null;
  currentEventMappings?: DealEventTypeByDateMapping[] | null;
  isStageChange?: boolean;
  serviceAssignments?: DealServiceAssignment[] | null;
  currentPlanningValue?: number | null;
  currentDecorValue?: number | null;
  currentVenueValue?: number | null;
  currentPlanningRefundableToken?: number | null;
  currentVenueNonRefundableToken?: number | null;
}

export default function DealValueModal({
  isOpen,
  onClose,
  onConfirm,
  dealName,
  currentValue,
  currentCommission,
  dealSource,
  dealSubSource,
  currentEventDate,
  currentEventType,
  currentEventMappings,
  isStageChange = false,
  serviceAssignments,
  currentPlanningValue,
  currentDecorValue,
  currentVenueValue,
  currentPlanningRefundableToken,
  currentVenueNonRefundableToken,
}: DealValueModalProps) {
  const [dealValue, setDealValue] = useState<string>('');
  const [commissionAmount, setCommissionAmount] = useState<string>('');
  const [dealValueDisplay, setDealValueDisplay] = useState<string>('');
  const [commissionDisplay, setCommissionDisplay] = useState<string>('');
  const [commissionPercentage, setCommissionPercentage] = useState<string>('');
  const [dealValueFocused, setDealValueFocused] = useState<boolean>(false);
  const [commissionFocused, setCommissionFocused] = useState<boolean>(false);
  const [source, setSource] = useState<DealSource | ''>('');
  const [subSource, setSubSource] = useState<DealSubSource | ''>('');
  const [eventRows, setEventRows] = useState<DealEventTypeByDateMapping[]>([{ eventDate: '', eventType: '', team: '' }]);
  const [contractShared, setContractShared] = useState<boolean>(false);
  const [whatsappGroupCreated, setWhatsappGroupCreated] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedServices, setSelectedServices] = useState<Record<string, boolean>>({});
  const [serviceValues, setServiceValues] = useState<Record<string, string>>({});
  const [planningRefundableToken, setPlanningRefundableToken] = useState<string>('');
  const [venueNonRefundableToken, setVenueNonRefundableToken] = useState<string>('');
  const [isCommissionManuallyEdited, setIsCommissionManuallyEdited] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Calculate commission based on source when deal value or source changes
  // Only auto-calculate if commission has not been manually edited
  useEffect(() => {
    // Skip auto-calculation if user is currently editing the commission field
    if (commissionFocused) {
      return;
    }
    
    // Skip auto-calculation if user has manually edited the commission
    if (isCommissionManuallyEdited) {
      return;
    }
    
    if (isOpen && dealValue && !isNaN(parseFloat(parseIndianCurrency(dealValue)))) {
      const value = parseFloat(parseIndianCurrency(dealValue));
      if (value > 0) {
        // Determine commission rate based on source (use current source state, fallback to prop)
        const currentSource = source || dealSource;
        
        // Only auto-calculate if source is set
        if (currentSource) {
          let commissionRate = 0.10; // Default 10% for Direct, Reference, Planner, TBS
          if (currentSource === 'Divert') {
            commissionRate = 0.15; // 15% for Divert
          }
          
          // Calculate the actual commission amount (not percentage)
          // e.g., if deal value is 100000 and rate is 0.10, commission = 10000 (not 10)
          const calculatedCommission = value * commissionRate;
          const commissionStr = calculatedCommission.toFixed(2);
          
          // Auto-update the commission amount
          setCommissionAmount(commissionStr);
          setCommissionDisplay(formatIndianCurrency(commissionStr));
        } else {
          // If no source is selected, clear commission
          setCommissionAmount('');
          setCommissionDisplay('');
        }
      } else {
        setCommissionAmount('');
        setCommissionDisplay('');
      }
    } else if (isOpen && (!dealValue || dealValue.trim() === '')) {
      // If deal value is empty, clear commission
      setCommissionAmount('');
      setCommissionDisplay('');
    }
  }, [dealValue, source, dealSource, isOpen, commissionFocused, isCommissionManuallyEdited]);

  // Auto-calculate commission percentage when commission amount or deal value changes
  useEffect(() => {
    if (isOpen && commissionAmount && dealValue) {
      const commissionNum = parseFloat(parseIndianCurrency(commissionAmount));
      const dealValueNum = parseFloat(parseIndianCurrency(dealValue));
      
      if (!isNaN(commissionNum) && !isNaN(dealValueNum) && dealValueNum > 0) {
        const percentage = (commissionNum / dealValueNum) * 100;
        setCommissionPercentage(percentage.toFixed(2));
      } else {
        setCommissionPercentage('');
      }
    } else {
      setCommissionPercentage('');
    }
  }, [commissionAmount, dealValue, isOpen]);

  useEffect(() => {
    if (isOpen) {
      // Set initial value if provided
      const initialValue = currentValue && currentValue > 0 ? currentValue.toString() : '';
      setDealValue(initialValue);
      setDealValueDisplay(formatIndianCurrency(initialValue));
      
      // Set initial source and subSource
      setSource(dealSource || '');
      setSubSource(dealSubSource || '');
      const validMappings = Array.isArray(currentEventMappings)
        ? currentEventMappings.filter((m) => m && (m.eventDate || m.eventType))
        : [];
      if (validMappings.length > 0) {
        setEventRows(validMappings.map((m) => ({ eventDate: m.eventDate || '', eventType: m.eventType || '', team: m.team || '' })));
      } else {
        setEventRows([{ eventDate: currentEventDate || '', eventType: currentEventType || '', team: '' }]);
      }
      setContractShared(false);
      setWhatsappGroupCreated(false);
      
      // Reset the manual edit flag on modal open - allow auto-calculation to work
      // The commission will be auto-calculated by the other useEffect if deal value and source are available
      setIsCommissionManuallyEdited(false);
      
      // Set initial commission if provided, but allow it to be recalculated if source/value changes
      if (currentCommission && currentCommission > 0) {
        const commissionStr = currentCommission.toString();
        setCommissionAmount(commissionStr);
        setCommissionDisplay(formatIndianCurrency(commissionStr));
        
        // Calculate initial percentage if both deal value and commission are available
        if (initialValue && parseFloat(initialValue) > 0) {
          const percentage = (currentCommission / parseFloat(initialValue)) * 100;
          setCommissionPercentage(percentage.toFixed(2));
        }
      } else {
        setCommissionAmount('');
        setCommissionDisplay('');
        setCommissionPercentage('');
      }
      setError(null);
      setSelectedServices({});
      setServiceValues({
        PLANNING:
          currentPlanningValue != null && currentPlanningValue > 0 ? String(currentPlanningValue) : '',
        DECOR: currentDecorValue != null && currentDecorValue > 0 ? String(currentDecorValue) : '',
        VENUE: currentVenueValue != null && currentVenueValue > 0 ? String(currentVenueValue) : '',
      });
      setPlanningRefundableToken(
        currentPlanningRefundableToken != null && currentPlanningRefundableToken > 0
          ? String(currentPlanningRefundableToken)
          : '',
      );
      setVenueNonRefundableToken(
        currentVenueNonRefundableToken != null && currentVenueNonRefundableToken > 0
          ? String(currentVenueNonRefundableToken)
          : '',
      );
      setDealValueFocused(false);
      setCommissionFocused(false);
      // Focus input after modal opens
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 100);
    } else {
      // Reset when modal closes
      setIsCommissionManuallyEdited(false);
    }
  }, [
    isOpen,
    currentValue,
    currentCommission,
    dealSource,
    dealSubSource,
    currentEventDate,
    currentEventType,
    currentEventMappings,
    currentPlanningValue,
    currentDecorValue,
    currentVenueValue,
    currentPlanningRefundableToken,
    currentVenueNonRefundableToken,
  ]);

  const availableServices = (serviceAssignments || []).filter((assignment) => {
    const type = (assignment.serviceType || '').toUpperCase();
    const isKnownService = type === 'PLANNING' || type === 'DECOR' || type === 'VENUE';
    // In WON modal, only show services that are still OPEN.
    return isKnownService && !assignment.commercialWon && !assignment.commercialLost;
  });
  const isRmServiceWonFlow = !isStageChange && availableServices.length > 0;

  const toggleServiceSelection = (serviceType: string) => {
    setSelectedServices((prev) => {
      const next = { ...prev, [serviceType]: !prev[serviceType] };
      return next;
    });
    setError(null);
  };

  useEffect(() => {
    if (isStageChange || !isRmServiceWonFlow) return;
    const alreadyWonTotal = (serviceAssignments || []).reduce((sum, assignment) => {
      if (!assignment.commercialWon) return sum;
      return (
        sum +
        getServiceValueByType(assignment.serviceType?.toUpperCase() || '', {
          planningValue: currentPlanningValue,
          decorValue: currentDecorValue,
          venueValue: currentVenueValue,
        })
      );
    }, 0);
    const selectedServiceTypes = Object.entries(selectedServices)
      .filter(([, isSelected]) => isSelected)
      .map(([serviceType]) => serviceType);
    const selectedTotal = selectedServiceTypes.reduce((sum, serviceType) => {
      const parsed = Number(parseIndianCurrency((serviceValues[serviceType] || '').trim()));
      if (!Number.isFinite(parsed) || parsed <= 0) return sum;
      return sum + parsed;
    }, 0);
    const total = alreadyWonTotal + selectedTotal;
    const nextValue = total > 0 ? String(total) : '';
    setDealValue(nextValue);
    setDealValueDisplay(formatIndianCurrency(nextValue));
  }, [
    selectedServices,
    serviceValues,
    isStageChange,
    isRmServiceWonFlow,
    serviceAssignments,
    currentPlanningValue,
    currentDecorValue,
    currentVenueValue,
  ]);

  const handleSubmit = async () => {
    const trimmedValue = parseIndianCurrency(dealValue.trim());
    
    if (!trimmedValue) {
      setError('Please enter a deal value');
      return;
    }

    const numericValue = Number(trimmedValue);
    
    if (isNaN(numericValue)) {
      setError('Please enter a valid number');
      return;
    }

    if (numericValue <= 0) {
      setError('Deal value must be greater than 0');
      return;
    }

    if (!isStageChange && (!contractShared || !whatsappGroupCreated)) {
      setError('Please confirm contract is shared and WhatsApp group is created');
      return;
    }

    if (!isStageChange && isRmServiceWonFlow) {
      const selected = Object.entries(selectedServices)
        .filter(([, isSelected]) => isSelected)
        .map(([serviceType]) => serviceType);
      if (selected.length === 0) {
        setError('Please select at least one service outcome before marking deal WON/LOST.');
        return;
      }
      const hasMissingServiceValue = selected.some((serviceType) => {
        const parsed = Number(parseIndianCurrency((serviceValues[serviceType] || '').trim()));
        return !Number.isFinite(parsed) || parsed <= 0;
      });
      if (hasMissingServiceValue) {
        setError('Please enter valid value for each selected service.');
        return;
      }
    }

    const normalizedRows = eventRows
      .map((row) => ({
        eventDate: (row.eventDate || '').trim(),
        eventType: (row.eventType || '').trim(),
        team: (row.team || '').trim(),
      }))
      .filter((row) => row.eventDate || row.eventType || row.team);

    if (!isStageChange && normalizedRows.length === 0) {
      setError('Please add at least one event date and type');
      return;
    }

    if (!isStageChange) {
      const hasInvalidRow = normalizedRows.some((row) => !row.eventDate || !row.eventType || !row.team);
      if (hasInvalidRow) {
        setError('Each event row needs event date, event type, and team');
        return;
      }

      const seenDates = new Set<string>();
      for (const row of normalizedRows) {
        if (seenDates.has(row.eventDate)) {
          setError('Duplicate event date in same request is not allowed');
          return;
        }
        seenDates.add(row.eventDate);
      }

      // Keep only complete rows with required fields
      if (normalizedRows.length === 0) {
        setError('Please add at least one event row');
        return;
      }
    }

    // Parse commission amount if provided (only for WON status, not for stage changes)
    let parsedCommission: number | undefined = undefined;
    
    if (!isStageChange && !isRmServiceWonFlow) {
      // IMPORTANT: Ensure we're sending the actual amount value (e.g., 10000), NOT the percentage (e.g., 10)
      // The commissionAmount state should contain the actual currency amount, not the percentage
      const trimmedCommission = parseIndianCurrency(commissionAmount.trim());
      
      if (trimmedCommission && trimmedCommission !== '') {
        const commissionNum = Number(trimmedCommission);
        if (!isNaN(commissionNum) && commissionNum >= 0) {
          // The commission should be the actual rupee/currency amount, not a percentage
          // For example: if deal value is 100,000 and commission rate is 10%, the commission amount should be 10,000
          // We're sending the actual calculated/edited amount, not the percentage rate
          parsedCommission = commissionNum;
          
          // Validation: If the commission seems suspiciously small (like a percentage), warn the user
          // But don't block submission - let the backend handle validation
          const currentSource = source || dealSource;
          if (currentSource && commissionNum > 0 && commissionNum < numericValue * 0.01) {
            // Commission is less than 1% of deal value - might be a mistake, but allow it
            console.warn('Commission amount seems unusually low compared to deal value');
          }
        }
      }
    }

    // Get source and subSource (only include subSource if source is Direct)
    // For stage changes, don't require source/subSource or commission
    const finalSource = isStageChange ? undefined : (source || undefined);
    const finalSubSource = isStageChange ? undefined : ((source === 'Direct' && subSource) ? subSource : undefined);
    const finalCommission = (isStageChange || isRmServiceWonFlow) ? undefined : parsedCommission;

    setSaving(true);
    setError(null);

    try {
      await onConfirm(
        numericValue,
        finalCommission,
        finalSource as DealSource | undefined,
        finalSubSource,
        isStageChange ? undefined : normalizedRows,
        isStageChange
          ? undefined
          : Object.entries(selectedServices)
              .filter(([, isSelected]) => isSelected)
              .map(([serviceType]) => ({
                serviceType,
                serviceValue: Number(parseIndianCurrency((serviceValues[serviceType] || '').trim())),
                ...(serviceType === 'PLANNING' &&
                planningRefundableToken.trim() &&
                Number(parseIndianCurrency(planningRefundableToken.trim())) > 0
                  ? {
                      planningRefundableToken: Number(
                        parseIndianCurrency(planningRefundableToken.trim()),
                      ),
                    }
                  : {}),
                ...(serviceType === 'VENUE' &&
                venueNonRefundableToken.trim() &&
                Number(parseIndianCurrency(venueNonRefundableToken.trim())) > 0
                  ? {
                      venueNonRefundableToken: Number(
                        parseIndianCurrency(venueNonRefundableToken.trim()),
                      ),
                    }
                  : {}),
              })),
      );
      // Reset state on success
      setDealValue('');
      setCommissionAmount('');
      onClose();
    } catch (err: any) {
      console.error('Failed to update deal value:', err);
      setError(err?.response?.data?.message || err?.message || 'Failed to update deal value. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (saving) return;
    setDealValue('');
    setCommissionAmount('');
    setDealValueDisplay('');
    setCommissionDisplay('');
    setCommissionPercentage('');
    setSource('');
    setSubSource('');
    setEventRows([{ eventDate: '', eventType: '', team: '' }]);
    setContractShared(false);
    setWhatsappGroupCreated(false);
    setIsCommissionManuallyEdited(false);
    setSelectedServices({});
    setServiceValues({});
    setPlanningRefundableToken('');
    setVenueNonRefundableToken('');
    setError(null);
    onClose();
  };

  const handleEventRowChange = (
    index: number,
    field: 'eventDate' | 'eventType' | 'team',
    value: string,
  ) => {
    setEventRows((prev) => prev.map((row, rowIndex) => (
      rowIndex === index ? { ...row, [field]: value } : row
    )));
    setError(null);
  };

  const addEventRow = () => {
    setEventRows((prev) => [...prev, { eventDate: '', eventType: '', team: '' }]);
    setError(null);
  };

  const removeEventRow = (index: number) => {
    setEventRows((prev) => {
      if (prev.length <= 1) return [{ eventDate: '', eventType: '', team: '' }];
      return prev.filter((_, rowIndex) => rowIndex !== index);
    });
    setError(null);
  };

  const handleSourceChange = (newSource: DealSource | '') => {
    setSource(newSource);
    // Clear subSource if source is not Direct
    if (newSource !== 'Direct') {
      setSubSource('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !saving) {
      e.preventDefault();
      void handleSubmit();
    } else if (e.key === 'Escape') {
      handleClose();
    }
  };

  if (!isOpen) return null;

  return createPortal(
    <div className="deal-value-overlay" onClick={handleClose}>
      <div className="deal-value-modal" onClick={(e) => e.stopPropagation()}>
        <div className="deal-value-header">
          <h2>{isStageChange ? 'Add Deal Value' : 'Mark Deal as WON'}</h2>
          <button 
            className="deal-value-close" 
            onClick={handleClose} 
            aria-label="Close" 
            disabled={saving}
          >
            ×
          </button>
        </div>

        <div className="deal-value-content">
          {dealName && (
            <p className="deal-value-deal-name">Deal: {dealName}</p>
          )}
          <p className="deal-value-description">
            {isStageChange 
              ? 'Please enter the deal value to move the deal to the next stage.'
              : (currentValue && currentValue > 0
                  ? `Please review and update the deal value${isRmServiceWonFlow ? '' : ', commission'}, and source to mark this deal as WON:`
                  : `Please enter the deal value${isRmServiceWonFlow ? '' : ', commission'}, and source to mark this deal as WON:`)}
          </p>

          {!isStageChange && isRmServiceWonFlow && (
            <div className="deal-value-input-group">
              <label className="deal-value-label">Won at which service(s)?</label>
              <div className="deal-value-events-list">
                {availableServices.map((assignment) => {
                  const serviceType = assignment.serviceType.toUpperCase();
                  const isSelected = Boolean(selectedServices[serviceType]);
                  const serviceDisplayName = formatTbsServiceType(serviceType);
                  return (
                    <div key={assignment.assignmentId || serviceType} className="deal-value-service-row">
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleServiceSelection(serviceType)}
                          disabled={saving}
                        />
                        <span>{serviceDisplayName}</span>
                      </label>
                      <input
                        type="text"
                        className="deal-value-input"
                        placeholder={`${serviceDisplayName} Value`}
                        aria-label={`${serviceDisplayName} Value`}
                        value={serviceValues[serviceType] || ''}
                        onChange={(e) =>
                          setServiceValues((prev) => ({
                            ...prev,
                            [serviceType]: parseIndianCurrency(e.target.value),
                          }))
                        }
                        disabled={saving || !isSelected}
                      />
                      {serviceType === 'PLANNING' && isSelected && (
                        <input
                          type="text"
                          className="deal-value-input"
                          placeholder="Planning Refundable Token (optional)"
                          value={planningRefundableToken}
                          onChange={(e) =>
                            setPlanningRefundableToken(parseIndianCurrency(e.target.value))
                          }
                          disabled={saving}
                        />
                      )}
                      {serviceType === 'VENUE' && isSelected && (
                        <input
                          type="text"
                          className="deal-value-input"
                          placeholder="Venue Non-Refundable Token (optional)"
                          value={venueNonRefundableToken}
                          onChange={(e) =>
                            setVenueNonRefundableToken(parseIndianCurrency(e.target.value))
                          }
                          disabled={saving}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!isStageChange && (
            <>
              <div className="deal-value-input-group">
                <label htmlFor="source-input" className="deal-value-label">
                  Deal Source
                </label>
                <select
                  id="source-input"
                  className="deal-value-input"
                  value={source}
                  onChange={(e) => handleSourceChange(e.target.value as DealSource | '')}
                  disabled={saving}
                >
                  <option value="">Select Source</option>
                  {DEAL_SOURCE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              {source === 'Direct' && (
                <div className="deal-value-input-group">
                  <label htmlFor="sub-source-input" className="deal-value-label">
                    Sub-Source
                  </label>
                  <select
                    id="sub-source-input"
                    className="deal-value-input"
                    value={subSource}
                    onChange={(e) => setSubSource(e.target.value as DealSubSource | '')}
                    disabled={saving}
                  >
                    <option value="">Select Sub-Source (Optional)</option>
                    {DEAL_SUB_SOURCE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {!isStageChange && (
            <>
              <div className="deal-value-input-group">
                <label className="deal-value-label">
                  Events *
                </label>
                <div className="deal-value-events-list">
                  {eventRows.map((row, index) => (
                    <div key={`event-row-${index}`} className="deal-value-event-row">
                      <input
                        type="date"
                        className="deal-value-input deal-value-event-date"
                        value={row.eventDate || ''}
                        onChange={(e) => handleEventRowChange(index, 'eventDate', e.target.value)}
                        disabled={saving}
                      />
                      <input
                        type="text"
                        className="deal-value-input deal-value-event-type"
                        value={row.eventType || ''}
                        onChange={(e) => handleEventRowChange(index, 'eventType', e.target.value)}
                        placeholder="Event type (e.g. Wedding)"
                        disabled={saving}
                      />
                      <input
                        type="text"
                        className="deal-value-input deal-value-event-team"
                        value={row.team || ''}
                        onChange={(e) => handleEventRowChange(index, 'team', e.target.value)}
                        placeholder="Team/Slot"
                        disabled={saving}
                      />
                      <button
                        type="button"
                        className="deal-value-event-remove"
                        onClick={() => removeEventRow(index)}
                        disabled={saving || eventRows.length === 1}
                        aria-label="Remove event row"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="deal-value-event-add"
                  onClick={addEventRow}
                  disabled={saving}
                >
                  + Add event
                </button>
              </div>
            </>
          )}

          <div className="deal-value-input-group">
            <label htmlFor="deal-value-input" className="deal-value-label">
              Deal Value (₹) *
            </label>
            <input
              ref={inputRef}
              id="deal-value-input"
              type="text"
              className="deal-value-input"
              value={dealValueFocused ? dealValue : dealValueDisplay}
              onChange={(e) => {
                const rawValue = parseIndianCurrency(e.target.value);
                setDealValue(rawValue);
                if (!dealValueFocused) {
                  setDealValueDisplay(formatIndianCurrency(rawValue));
                }
                setError(null);
              }}
              onFocus={() => {
                setDealValueFocused(true);
                setDealValueDisplay(dealValue);
              }}
              onBlur={() => {
                setDealValueFocused(false);
                setDealValueDisplay(formatIndianCurrency(dealValue));
              }}
              onKeyDown={handleKeyDown}
              placeholder="Enter amount"
              disabled={saving || isRmServiceWonFlow}
              autoFocus
            />
            {error && (
              <p className="deal-value-error">{error}</p>
            )}
          </div>

          {!isStageChange && !isRmServiceWonFlow && (
            <div className="deal-value-input-group">
              <label htmlFor="commission-input" className="deal-value-label">
                Commission Amount (₹)
              </label>
              <input
                id="commission-input"
                type="text"
                className="deal-value-input"
                value={commissionFocused ? commissionAmount : commissionDisplay}
                onChange={(e) => {
                  const rawValue = parseIndianCurrency(e.target.value);
                  setCommissionAmount(rawValue);
                  setIsCommissionManuallyEdited(true); // Mark as manually edited when user types
                  if (!commissionFocused) {
                    setCommissionDisplay(formatIndianCurrency(rawValue));
                  }
                  setError(null);
                }}
                onFocus={() => {
                  setCommissionFocused(true);
                  setCommissionDisplay(commissionAmount);
                }}
                onBlur={() => {
                  setCommissionFocused(false);
                  setCommissionDisplay(formatIndianCurrency(commissionAmount));
                }}
                placeholder="Auto-calculated"
                disabled={saving}
              />
              {dealValue && !isNaN(parseFloat(parseIndianCurrency(dealValue))) && (
                <small style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px', display: 'block' }}>
                  Default: {(source || dealSource) === 'Divert' ? '15%' : '10%'} of deal value (₹{formatIndianCurrency((parseFloat(parseIndianCurrency(dealValue)) * ((source || dealSource) === 'Divert' ? 0.15 : 0.10)).toFixed(2))})
                </small>
              )}
            </div>
          )}

          {!isStageChange && !isRmServiceWonFlow && commissionPercentage && (
            <div className="deal-value-input-group">
              <small style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px', display: 'block' }}>
                Commission Percentage: {commissionPercentage}%
              </small>
            </div>
          )}

          {!isStageChange && (
            <div className="deal-value-checkbox-group">
              <label className="deal-value-checkbox-item">
                <input
                  type="checkbox"
                  checked={contractShared}
                  onChange={(e) => {
                    setContractShared(e.target.checked);
                    setError(null);
                  }}
                  disabled={saving}
                />
                <span>Contract Shared</span>
              </label>
              <label className="deal-value-checkbox-item">
                <input
                  type="checkbox"
                  checked={whatsappGroupCreated}
                  onChange={(e) => {
                    setWhatsappGroupCreated(e.target.checked);
                    setError(null);
                  }}
                  disabled={saving}
                />
                <span>WhatsApp Group Created</span>
              </label>
            </div>
          )}
        </div>

        <div className="deal-value-footer">
          <button
            className="deal-value-cancel"
            onClick={handleClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            className="deal-value-submit"
            onClick={handleSubmit}
            disabled={saving || !dealValue.trim() || (!isStageChange && (!contractShared || !whatsappGroupCreated))}
          >
            {saving ? 'Saving...' : isStageChange ? 'Save & Move to Next Stage' : 'Save & Mark as WON'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

