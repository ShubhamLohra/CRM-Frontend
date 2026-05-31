import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './MarkAsLostModal.css';
import { pipelinesApi } from '../services/pipelines';
import { dealsApi } from '../services/deals';
import { labelsApi } from '../services/labels';
import type { Pipeline } from '../types/pipeline';
import type { DealServiceAssignment } from '../types/deal';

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

interface MarkAsLostModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (
    lostReason: string,
    dealValue?: number,
    clientBudget?: number,
    pipelineIds?: number[],
    serviceOutcomes?: Array<{ serviceType: string; at?: string }>,
  ) => Promise<void>;
  dealName?: string;
  currentValue?: number;
  dealId?: number;
  currentPipelineId?: number | null;
  serviceAssignments?: DealServiceAssignment[] | null;
}

const LOST_REASONS = [
  'Slot not opened',
  'Not Interested',
  'Date postponed',
  'Not Available',
  'Ghosted',
  'Budget',
  'Booked Someone else',
] as const;

export default function MarkAsLostModal({
  isOpen,
  onClose,
  onConfirm,
  dealName,
  currentValue,
  dealId,
  currentPipelineId,
  serviceAssignments,
}: MarkAsLostModalProps) {
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [dealValue, setDealValue] = useState<string>('');
  const [clientBudget, setClientBudget] = useState<string>('');
  const [dealValueDisplay, setDealValueDisplay] = useState<string>('');
  const [clientBudgetDisplay, setClientBudgetDisplay] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [selectedPipelineIds, setSelectedPipelineIds] = useState<number[]>([]);
  const [loadingPipelines, setLoadingPipelines] = useState(false);
  const [selectedServices, setSelectedServices] = useState<Record<string, boolean>>({});
  const dealValueInputRef = useRef<HTMLInputElement>(null);
  const availableServices = (serviceAssignments || []).filter((assignment) => {
    const type = (assignment.serviceType || '').toUpperCase();
    const isKnownService = type === 'PLANNING' || type === 'DECOR' || type === 'VENUE';
    // In LOST modal, only show services that are still OPEN.
    return isKnownService && !assignment.commercialWon && !assignment.commercialLost;
  });
  const isRmServiceLostFlow = availableServices.length > 0;

  const toggleServiceSelection = (serviceType: string) => {
    setSelectedServices((prev) => {
      const next = { ...prev, [serviceType]: !prev[serviceType] };
      return next;
    });
    setError(null);
  };


  // Explicitly check if Budget reason is selected
  const isBudgetReason = selectedReason.trim() === 'Budget';
  // Check if Divert reason is selected
  const isDivertReason = selectedReason.trim() === 'Divert';
  
  // Debug log (remove in production if needed)
  useEffect(() => {
    if (isOpen && selectedReason) {
      console.log('Selected reason:', selectedReason, 'isBudgetReason:', isBudgetReason);
    }
  }, [selectedReason, isOpen, isBudgetReason]);

  // Load pipelines when Divert is selected
  useEffect(() => {
    if (isOpen && isDivertReason && dealId) {
      loadPipelines();
      loadDivertLabel();
    } else {
      setPipelines([]);
      setSelectedPipelineIds([]);
    }
  }, [isOpen, isDivertReason, dealId]);

  const loadDivertLabel = async () => {
    try {
      const labels = await labelsApi.list();
      let divertLabel = labels.find(l => l.name.toLowerCase() === 'divert');
      
      if (!divertLabel) {
        divertLabel = await labelsApi.create({
          name: 'divert',
          color: '#3b82f6',
        });
      }
      
      // Label is loaded/created but not stored in state as it's not currently used
    } catch (err) {
      console.error('Failed to load/create divert label:', err);
    }
  };

  const loadPipelines = async () => {
    if (!dealId) return;
    
    setLoadingPipelines(true);
    setError(null);
    try {
      let availablePipelines: Pipeline[] = [];
      try {
        availablePipelines = await dealsApi.getAvailablePipelines(dealId);
      } catch (err) {
        console.error('Failed to get available pipelines for this deal:', err);
        throw new Error('Could not load pipelines for diversion. Please try again.');
      }
      
      const filteredPipelines = availablePipelines.filter((p) => p.id !== currentPipelineId);
      
      if (filteredPipelines.length === 0) {
        setError('No available pipelines to divert to. All pipelines may already have this deal.');
        setPipelines([]);
        setLoadingPipelines(false);
        return;
      }
      
      const needsStageLoading = filteredPipelines.some(p => !p.stages || p.stages.length === 0);
      
      let pipelinesWithStages: Pipeline[] = filteredPipelines;
      if (needsStageLoading) {
        pipelinesWithStages = await Promise.all(
          filteredPipelines.map(async (pipeline) => {
            if (pipeline.stages && pipeline.stages.length > 0) {
              return pipeline;
            }
            try {
              const fullPipeline = await pipelinesApi.get(pipeline.id);
              return fullPipeline;
            } catch {
              return pipeline;
            }
          })
        );
      }
      
      setPipelines(pipelinesWithStages);
    } catch (err: any) {
      console.error('Failed to load pipelines:', err);
      setError(err.message || 'Failed to load pipelines. Please try again.');
    } finally {
      setLoadingPipelines(false);
    }
  };

  const findDiversionStage = (pipeline: Pipeline): number | null => {
    const diversionStage = pipeline.stages?.find(
      (stage) => stage.name.toLowerCase().includes('diversion')
    );
    return diversionStage?.id ?? null;
  };

  const handlePipelineToggle = (pipelineId: number) => {
    setSelectedPipelineIds((prev) =>
      prev.includes(pipelineId)
        ? prev.filter((id) => id !== pipelineId)
        : [...prev, pipelineId]
    );
    setError(null);
  };

  // Initialize values when modal opens
  useEffect(() => {
    if (isOpen) {
      const initialValue = currentValue && currentValue > 0 ? currentValue.toString() : '';
      setDealValue(initialValue);
      setDealValueDisplay(initialValue ? formatIndianCurrency(initialValue) : '');
      setClientBudget('');
      setClientBudgetDisplay('');
      setError(null);
      setSelectedPipelineIds([]);
      setSelectedServices({});
    } else {
      // Reset when modal closes
      setSelectedReason('');
      setDealValue('');
      setClientBudget('');
      setDealValueDisplay('');
      setClientBudgetDisplay('');
      setSelectedPipelineIds([]);
      setPipelines([]);
      setSelectedServices({});
    }
  }, [isOpen, currentValue]);


  // Focus first input when Budget is selected
  useEffect(() => {
    if (isOpen && isBudgetReason && dealValueInputRef.current) {
      setTimeout(() => {
        dealValueInputRef.current?.focus();
      }, 100);
    }
  }, [isOpen, isBudgetReason]);

  const handleSubmit = async () => {
    if (!selectedReason) {
      setError('Please select a reason');
      return;
    }

    const selectedServiceOutcomes = Object.entries(selectedServices)
      .filter(([, isSelected]) => isSelected)
      .map(([serviceType]) => ({
        serviceType,
      }));
    if (isRmServiceLostFlow && selectedServiceOutcomes.length === 0) {
      setError('Please select at least one service outcome before marking deal WON/LOST.');
      return;
    }

    // If Divert is selected, validate pipeline selection
    if (isDivertReason) {
      if (selectedPipelineIds.length === 0) {
        setError('Please select at least one pipeline to divert to');
        return;
      }
      
      // Validate that all selected pipelines have diversion stages
      const pipelinesWithoutDiversionStage = selectedPipelineIds.filter(pipelineId => {
        const pipeline = pipelines.find(p => p.id === pipelineId);
        return pipeline && !findDiversionStage(pipeline);
      });
      
      if (pipelinesWithoutDiversionStage.length > 0) {
        setError('One or more selected pipelines do not have a diversion stage');
        return;
      }
    }

    // If Budget is selected, validate both fields
    if (isBudgetReason) {
      const trimmedDealValue = parseIndianCurrency(dealValue.trim());
      const trimmedClientBudget = parseIndianCurrency(clientBudget.trim());

      if (!trimmedDealValue) {
        setError('Please enter the deal value');
        return;
      }

      if (!trimmedClientBudget) {
        setError('Please enter the client budget');
        return;
      }

      const numericDealValue = Number(trimmedDealValue);
      const numericClientBudget = Number(trimmedClientBudget);

      if (isNaN(numericDealValue) || numericDealValue <= 0) {
        setError('Please enter a valid deal value greater than 0');
        return;
      }

      if (isNaN(numericClientBudget) || numericClientBudget <= 0) {
        setError('Please enter a valid client budget greater than 0');
        return;
      }

      setSaving(true);
      setError(null);

      try {
        await onConfirm(
          selectedReason,
          numericDealValue,
          numericClientBudget,
          isDivertReason ? selectedPipelineIds : undefined,
          selectedServiceOutcomes,
        );
        // Reset state on success
        setSelectedReason('');
        setDealValue('');
        setClientBudget('');
        setDealValueDisplay('');
        setClientBudgetDisplay('');
        setSelectedPipelineIds([]);
        setSelectedServices({});
        onClose();
      } catch (err: any) {
        console.error('Failed to mark deal as lost:', err);
        setError(err?.response?.data?.message || err?.message || 'Failed to mark deal as lost. Please try again.');
      } finally {
        setSaving(false);
      }
    } else {
      // For non-Budget reasons, proceed normally
      setSaving(true);
      setError(null);

      try {
        await onConfirm(
          selectedReason,
          undefined,
          undefined,
          isDivertReason ? selectedPipelineIds : undefined,
          selectedServiceOutcomes,
        );
        // Reset state on success
        setSelectedReason('');
        setSelectedPipelineIds([]);
        setSelectedServices({});
        onClose();
      } catch (err: any) {
        console.error('Failed to mark deal as lost:', err);
        setError(err?.response?.data?.message || err?.message || 'Failed to mark deal as lost. Please try again.');
      } finally {
        setSaving(false);
      }
    }
  };

  const handleClose = () => {
    if (saving) return;
    setSelectedReason('');
    setDealValue('');
    setClientBudget('');
    setDealValueDisplay('');
    setClientBudgetDisplay('');
    setError(null);
    setSelectedServices({});
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !saving) {
      handleSubmit();
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <div className="mark-as-lost-overlay" onClick={handleClose}>
      <div className="mark-as-lost-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mark-as-lost-header">
          <h2>Mark Deal as Lost</h2>
          <button className="mark-as-lost-close" onClick={handleClose} aria-label="Close" disabled={saving}>
            ×
          </button>
        </div>

        <div className="mark-as-lost-content">
          {dealName && (
            <p className="mark-as-lost-deal-name">Deal: {dealName}</p>
          )}
          <p className="mark-as-lost-description">
            Please select a reason for marking this deal as lost:
          </p>

          <div className="mark-as-lost-reasons">
            {LOST_REASONS.map((reason) => (
              <label 
                key={reason} 
                className={`mark-as-lost-reason-item ${selectedReason === reason ? 'mark-as-lost-reason-item-selected' : ''} ${saving ? 'mark-as-lost-reason-item-disabled' : ''}`}
              >
                <input
                  type="radio"
                  name="lostReason"
                  value={reason}
                  checked={selectedReason === reason}
                  onChange={(e) => {
                    setSelectedReason(e.target.value);
                    setError(null);
                  }}
                  disabled={saving}
                />
                <span className="mark-as-lost-reason-label">{reason}</span>
              </label>
            ))}
          </div>

          {isRmServiceLostFlow && (
            <div className="mark-as-lost-budget-fields" data-budget-reason-selected="true">
            <div className="mark-as-lost-input-group">
              <label className="mark-as-lost-input-label">Lost at which service(s)?</label>
              <div className="mark-as-lost-services-list">
                {availableServices.map((assignment) => {
                  const serviceType = assignment.serviceType.toUpperCase();
                  return (
                    <div key={assignment.assignmentId || serviceType} className="mark-as-lost-service-item">
                      <label className="mark-as-lost-service-label">
                        <input
                          type="checkbox"
                          className="mark-as-lost-service-checkbox"
                          checked={Boolean(selectedServices[serviceType])}
                          onChange={() => toggleServiceSelection(serviceType)}
                          disabled={saving}
                        />
                        <span className="mark-as-lost-service-text">{serviceType}</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          )}

          {isBudgetReason ? (
            <div className="mark-as-lost-budget-fields" data-budget-reason-selected="true">
              <div className="mark-as-lost-input-group">
                <label htmlFor="deal-value-input" className="mark-as-lost-input-label">
                  Deal Value (₹) *
                </label>
                <input
                  ref={dealValueInputRef}
                  id="deal-value-input"
                  type="text"
                  className="mark-as-lost-input"
                  value={dealValueDisplay}
                  onChange={(e) => {
                    const rawValue = parseIndianCurrency(e.target.value);
                    setDealValue(rawValue);
                    // Always format the display value with commas
                    if (rawValue) {
                      setDealValueDisplay(formatIndianCurrency(rawValue));
                    } else {
                      setDealValueDisplay('');
                    }
                    setError(null);
                  }}
                  onBlur={() => {
                    // Ensure the value is formatted with commas on blur
                    if (dealValue) {
                      setDealValueDisplay(formatIndianCurrency(dealValue));
                    } else {
                      setDealValueDisplay('');
                    }
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Enter deal value"
                  disabled={saving}
                />
              </div>

              <div className="mark-as-lost-input-group">
                <label htmlFor="client-budget-input" className="mark-as-lost-input-label">
                  Client Budget (₹) *
                </label>
                <input
                  id="client-budget-input"
                  type="text"
                  className="mark-as-lost-input"
                  value={clientBudgetDisplay}
                  onChange={(e) => {
                    const rawValue = parseIndianCurrency(e.target.value);
                    setClientBudget(rawValue);
                    // Always format the display value with commas
                    if (rawValue) {
                      setClientBudgetDisplay(formatIndianCurrency(rawValue));
                    } else {
                      setClientBudgetDisplay('');
                    }
                    setError(null);
                  }}
                  onBlur={() => {
                    // Ensure the value is formatted with commas on blur
                    if (clientBudget) {
                      setClientBudgetDisplay(formatIndianCurrency(clientBudget));
                    } else {
                      setClientBudgetDisplay('');
                    }
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="Enter client budget"
                  disabled={saving}
                />
              </div>
            </div>
          ) : null}

          {isDivertReason ? (
            <div className="mark-as-lost-divert-fields">
              <p className="mark-as-lost-divert-description">
                Select one or more pipelines to divert this deal to. The deal will be marked as lost and diverted to the selected pipeline(s).
              </p>
              
              {loadingPipelines ? (
                <div className="mark-as-lost-loading">Loading pipelines...</div>
              ) : pipelines.length === 0 ? (
                <div className="mark-as-lost-error">No available pipelines to divert to.</div>
              ) : (
                <div className="mark-as-lost-pipelines">
                  {pipelines.map((pipeline) => {
                    const hasDiversionStage = findDiversionStage(pipeline) !== null;
                    return (
                      <label 
                        key={pipeline.id} 
                        className={`mark-as-lost-pipeline-item ${!hasDiversionStage ? 'mark-as-lost-pipeline-item-warning' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={selectedPipelineIds.includes(pipeline.id)}
                          onChange={() => handlePipelineToggle(pipeline.id)}
                          disabled={saving || !hasDiversionStage}
                        />
                        <span className="mark-as-lost-pipeline-name">{pipeline.name}</span>
                        {!hasDiversionStage && (
                          <span className="mark-as-lost-pipeline-warning">(No diversion stage)</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {error && <div className="mark-as-lost-error">{error}</div>}
        </div>

        <div className="mark-as-lost-actions">
          <button
            type="button"
            className="mark-as-lost-btn-cancel"
            onClick={handleClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className="mark-as-lost-btn-confirm"
            onClick={handleSubmit}
            disabled={
              saving || 
              !selectedReason || 
              (isBudgetReason && (!dealValue.trim() || !clientBudget.trim())) ||
              (isDivertReason && (loadingPipelines || selectedPipelineIds.length === 0))
            }
          >
            {saving ? 'Processing...' : isDivertReason ? 'Mark as Lost & Divert' : 'Mark as Lost'}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
