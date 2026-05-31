import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import './DivertDealModal.css';
import { pipelinesApi } from '../services/pipelines';
import { dealsApi } from '../services/deals';
import { labelsApi } from '../services/labels';
import { organizationsApi } from '../services/organizations';
import { teamsApi } from '../services/teams';
import type { Pipeline } from '../types/pipeline';
import type { DealStatus } from '../types/deal';
import { getAllEventDates } from '../utils/dealDates';

interface PipelineOrganizationGroup {
  key: string;
  name: string;
  pipelines: Pipeline[];
}

interface DivertDealModalProps {
  isOpen: boolean;
  onClose: () => void;
  dealId: number;
  currentPipelineId: number | null;
  onSuccess: () => void;
  transferService?: 'Planning' | 'Decor' | 'Venue' | null;
}

export default function DivertDealModal({
  isOpen,
  onClose,
  dealId,
  currentPipelineId,
  onSuccess,
  transferService = null,
}: DivertDealModalProps) {
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [selectedOrganizationKeys, setSelectedOrganizationKeys] = useState<string[]>([]);
  const [selectedPipelineIds, setSelectedPipelineIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [divertLabelId, setDivertLabelId] = useState<number | null>(null);
  const [showNotesPopup, setShowNotesPopup] = useState(false);
  const [divertNotes, setDivertNotes] = useState('');
  const [notesError, setNotesError] = useState<string | null>(null);
  const [preparingNotes, setPreparingNotes] = useState(false);
  const [notesPopupSkipped, setNotesPopupSkipped] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadPipelines();
      loadDivertLabel();
      setSelectedOrganizationKeys([]);
      setSelectedPipelineIds([]);
      setError(null);
      setShowNotesPopup(false);
      setDivertNotes('');
      setNotesError(null);
      setPreparingNotes(false);
      setNotesPopupSkipped(false);
    }
  }, [isOpen]);

  const organizationGroups: PipelineOrganizationGroup[] = pipelines.reduce<PipelineOrganizationGroup[]>(
    (groups, pipeline) => {
      const key = pipeline.organization?.id
        ? `org-${pipeline.organization.id}`
        : `pipeline-${pipeline.id}`;
      const name =
        pipeline.organization?.name?.trim() ||
        `Organization for ${pipeline.name}`;

      const existingGroup = groups.find((group) => group.key === key);
      if (existingGroup) {
        existingGroup.pipelines.push(pipeline);
        return groups;
      }

      groups.push({
        key,
        name,
        pipelines: [pipeline],
      });
      return groups;
    },
    []
  );

  useEffect(() => {
    const validOrganizationKeys = new Set(organizationGroups.map((group) => group.key));
    const validPipelineIds = new Set(pipelines.map((pipeline) => pipeline.id));

    setSelectedOrganizationKeys((prev) => prev.filter((key) => validOrganizationKeys.has(key)));
    setSelectedPipelineIds((prev) => prev.filter((id) => validPipelineIds.has(id)));
  }, [organizationGroups, pipelines]);

  const loadDivertLabel = async () => {
    try {
      // Load all labels and find or create "divert" label
      const labels = await labelsApi.list();
      let divertLabel = labels.find(l => l.name.toLowerCase() === 'divert');
      
      // If divert label doesn't exist, create it
      if (!divertLabel) {
        divertLabel = await labelsApi.create({
          name: 'divert',
          color: '#3b82f6', // Blue color matching the divert source indicator
        });
      }
      
      setDivertLabelId(divertLabel.id);
    } catch (err) {
      console.error('Failed to load/create divert label:', err);
      // Continue without label if it fails
    }
  };

  const loadPipelines = async () => {
    setLoading(true);
    setError(null);
    try {
      // OPTIMIZATION: Trust the backend API to handle filtering
      // The getAvailablePipelines endpoint should already exclude:
      // - Pipelines where deal is already diverted
      // - Pipelines with matching deals (if backend supports it)
      
      // Use the endpoint to get available pipelines (excludes pipelines where deal is already diverted)
      let availablePipelines: Pipeline[] = [];
      try {
        availablePipelines = await dealsApi.getAvailablePipelines(dealId);
        console.log('[DivertDealModal] Available pipelines from API:', availablePipelines.length);
      } catch (err) {
        console.error('[DivertDealModal] Failed to get available pipelines for this deal:', err);
        throw new Error('Could not load pipelines for diversion. Please try again.');
      }
      
      // Filter out the current pipeline (don't show self pipeline)
      const filteredPipelines = availablePipelines.filter((p) => p.id !== currentPipelineId);
      
      // If no pipelines available, show error
      if (filteredPipelines.length === 0) {
        setError('No available pipelines to divert to. All pipelines may already have this deal.');
        setPipelines([]);
        setLoading(false);
        return;
      }
      
      // Load stages for each pipeline in parallel (only if stages are not already included)
      // Most APIs return stages with pipelines, so check first
      const needsStageLoading = filteredPipelines.some(p => !p.stages || p.stages.length === 0);
      
      let pipelinesWithStages: Pipeline[] = filteredPipelines;
      if (needsStageLoading) {
        // Only load stages if they're missing
        pipelinesWithStages = await Promise.all(
          filteredPipelines.map(async (pipeline) => {
            // If pipeline already has stages, return as-is
            if (pipeline.stages && pipeline.stages.length > 0) {
              return pipeline;
            }
            // Otherwise, fetch full pipeline with stages
            try {
              const fullPipeline = await pipelinesApi.get(pipeline.id);
              return fullPipeline;
            } catch {
              // If we can't load stages, return the pipeline without stages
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
      setLoading(false);
    }
  };

  const handlePipelineToggle = (pipelineId: number) => {
    setSelectedPipelineIds((prev) =>
      prev.includes(pipelineId)
        ? prev.filter((id) => id !== pipelineId)
        : [...prev, pipelineId]
    );
  };

  const handleOrganizationToggle = (group: PipelineOrganizationGroup) => {
    const isSelected = selectedOrganizationKeys.includes(group.key);
    const isSinglePipelineGroup = group.pipelines.length === 1;
    const onlyPipelineId = group.pipelines[0]?.id;

    if (isSelected) {
      setSelectedOrganizationKeys((prev) => prev.filter((key) => key !== group.key));
      setSelectedPipelineIds((prev) =>
        prev.filter((id) => !group.pipelines.some((pipeline) => pipeline.id === id))
      );
      return;
    }

    setSelectedOrganizationKeys((prev) => [...prev, group.key]);
    if (isSinglePipelineGroup && onlyPipelineId) {
      setSelectedPipelineIds((prev) =>
        prev.includes(onlyPipelineId) ? prev : [...prev, onlyPipelineId]
      );
    }
  };

  const handleToggleAllPipelinesForOrganization = (group: PipelineOrganizationGroup) => {
    const groupPipelineIds = group.pipelines.map((pipeline) => pipeline.id);
    const allSelected = groupPipelineIds.every((id) => selectedPipelineIds.includes(id));

    setSelectedPipelineIds((prev) => {
      if (allSelected) {
        return prev.filter((id) => !groupPipelineIds.includes(id));
      }

      const next = new Set(prev);
      groupPipelineIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  const findDiversionStage = (pipeline: Pipeline): number | null => {
    const diversionStage = pipeline.stages?.find(
      (stage) => stage.name.toLowerCase().includes('diversion')
    );
    return diversionStage?.id ?? null;
  };

  const handleOpenNotesPopup = async () => {
    if (selectedPipelineIds.length === 0) {
      setError('Please select at least one organization and pipeline');
      return;
    }

    setPreparingNotes(true);
    setError(null);
    setNotesError(null);

    try {
      const dealDetailResponse = await dealsApi.get(dealId);
      setDivertNotes(dealDetailResponse.deal.notes ?? '');
      setShowNotesPopup(true);
    } catch (err: any) {
      console.error('Failed to load deal notes:', err);
      setError(
        err.response?.data?.message || err.message || 'Failed to load deal. Please try again.',
      );
    } finally {
      setPreparingNotes(false);
    }
  };

  const handleSaveAndCopy = async () => {
    if (selectedPipelineIds.length === 0) {
      setError('Please select at least one organization and pipeline');
      return;
    }

    if (notesPopupSkipped) {
      void executeDivert(true, '');
      return;
    }

    await handleOpenNotesPopup();
  };

  const handleNotesPopupCancel = () => {
    if (saving) return;
    setShowNotesPopup(false);
    setNotesError(null);
    setNotesPopupSkipped(true);
  };

  const handleNotesConfirm = () => {
    void executeDivert(true, divertNotes);
  };

  const executeDivert = async (copy: boolean, notesValue: string) => {
    if (selectedPipelineIds.length === 0) {
      setError('Please select at least one organization and pipeline');
      return;
    }

    setSaving(true);
    setError(null);
    setNotesError(null);

    try {
      const dealDetailResponse = await dealsApi.get(dealId);
      const currentDeal = dealDetailResponse.deal;
      const notesToSave = notesValue.trim() || null;
      const teams = await teamsApi.list().catch(() => []);
      const teamManagerById = new Map<number, number | null>(
        teams.map((team) => [team.id, team.manager?.id ?? null])
      );
      const accessibleOrganizations = await organizationsApi.listAccessibleForCurrentUser().catch(() => []);
      const organizationOwnerById = new Map<number, number | null>(
        accessibleOrganizations.map((org) => [org.id, org.owner?.id ?? null])
      );

      // For each selected pipeline, find the diversion stage and create/update the deal
      const promises = selectedPipelineIds.map(async (pipelineId) => {
        const pipeline = pipelines.find((p) => p.id === pipelineId);
        if (!pipeline) return;

        const diversionStageId = findDiversionStage(pipeline);
        if (!diversionStageId) {
          throw new Error(`No diversion stage found in pipeline: ${pipeline.name}`);
        }

        // Create a new diverted deal in the selected pipeline
        // Use the new pipeline's organization, or fall back to current deal's organization if pipeline doesn't have one
        const newOrganizationId = pipeline.organization?.id ?? currentDeal.organizationId;
        if (!newOrganizationId) {
          throw new Error(`No organization found for pipeline: ${pipeline.name}`);
        }

        const destinationTeamId = pipeline.teamId ?? pipeline.team?.id ?? null;
        if (!destinationTeamId) {
          throw new Error(`No team found for destination pipeline: ${pipeline.name}`);
        }
        const ownerId = teamManagerById.get(destinationTeamId) ?? null;
        if (!ownerId) {
          throw new Error(`No team manager found for destination pipeline: ${pipeline.name}`);
        }

        if (!organizationOwnerById.has(newOrganizationId)) {
          try {
            const destinationOrg = await organizationsApi.get(newOrganizationId);
            organizationOwnerById.set(newOrganizationId, destinationOrg.owner?.id ?? null);
          } catch (ownerErr) {
            console.warn(
              `[DivertDealModal] Failed to fetch owner for organization ${newOrganizationId}:`,
              ownerErr
            );
            organizationOwnerById.set(newOrganizationId, null);
          }
        }
        
        const dealData = {
          name: currentDeal.name,
          value: currentDeal.value,
          organizationId: newOrganizationId,
          personId: currentDeal.personId,
          categoryId: currentDeal.categoryId,
          pipelineId: pipelineId,
          stageId: diversionStageId,
          status: 'IN_PROGRESS' as DealStatus, // Always set to IN_PROGRESS when diverting
          venue: currentDeal.venue,
          phoneNumber: currentDeal.phoneNumber,
          email: currentDeal.email,
          notes: notesToSave,
          eventType: currentDeal.eventType,
          eventDates: getAllEventDates(currentDeal),
          source: 'Divert' as const, // Set source to Divert
          labelId: divertLabelId || undefined, // Use labelId instead of label string
          referencedDealId: dealId, // Link to the original deal
          ownerId,
          planningBudget: transferService === 'Planning' ? currentDeal.planningBudget : null,
          planningValue: transferService === 'Planning' ? currentDeal.planningValue : null,
          planningRefundableToken: transferService === 'Planning'
            ? (currentDeal.planningRefundableToken ?? currentDeal.planning_refundable_token ?? null)
            : null,
          planning_refundable_token: transferService === 'Planning'
            ? (currentDeal.planningRefundableToken ?? currentDeal.planning_refundable_token ?? null)
            : null,
          decorBudget: transferService === 'Decor' ? currentDeal.decorBudget : null,
          decorValue: transferService === 'Decor' ? currentDeal.decorValue : null,
          venueBudget: transferService === 'Venue' ? currentDeal.venueBudget : null,
          venueValue: transferService === 'Venue' ? currentDeal.venueValue : null,
          venueNonRefundableToken: transferService === 'Venue'
            ? (currentDeal.venueNonRefundableToken ?? currentDeal.venue_non_refundable_token ?? null)
            : null,
          venue_non_refundable_token: transferService === 'Venue'
            ? (currentDeal.venueNonRefundableToken ?? currentDeal.venue_non_refundable_token ?? null)
            : null,
        };

        return dealsApi.create(dealData);
      });

      await Promise.all(promises);

      // If not copying, remove the deal from current pipeline
      if (!copy && currentPipelineId) {
        await dealsApi.remove(dealId);
      }

      setShowNotesPopup(false);
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Failed to divert deal:', err);
      const message =
        err.response?.data?.message || err.message || 'Failed to divert deal. Please try again.';
      if (showNotesPopup) {
        setNotesError(message);
      } else {
        setError(message);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <>
    <div className="divert-deal-overlay" onClick={showNotesPopup ? undefined : onClose}>
      <div className="divert-deal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="divert-deal-header">
          <h2>{transferService ? `Transfer Deal - ${transferService}` : 'Divert Deal'}</h2>
          <button className="divert-deal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="divert-deal-content">
          <p className="divert-deal-description">
            Select one or more organizations. If an organization has multiple pipelines, select the destination pipeline(s).
          </p>

          {loading ? (
            <div className="divert-deal-loading">Loading pipelines...</div>
          ) : error && !saving ? (
            <div className="divert-deal-error">{error}</div>
          ) : (
            <div className="divert-deal-organizations">
              {organizationGroups.length === 0 ? (
                <div className="divert-deal-empty">No available organizations</div>
              ) : (
                organizationGroups.map((group) => {
                  const isOrgSelected = selectedOrganizationKeys.includes(group.key);
                  const isSinglePipelineGroup = group.pipelines.length === 1;
                  const allPipelinesSelected = group.pipelines.every((pipeline) =>
                    selectedPipelineIds.includes(pipeline.id)
                  );

                  return (
                    <div key={group.key} className="divert-deal-organization-item">
                      <label className="divert-deal-org-header">
                        <input
                          type="checkbox"
                          checked={isOrgSelected}
                          onChange={() => handleOrganizationToggle(group)}
                          disabled={saving}
                        />
                        <span className="divert-deal-org-name">{group.name}</span>
                      </label>

                      {isOrgSelected && !isSinglePipelineGroup && (
                        <div className="divert-deal-org-pipelines">
                          <label className="divert-deal-select-all-item">
                            <input
                              type="checkbox"
                              checked={allPipelinesSelected}
                              onChange={() => handleToggleAllPipelinesForOrganization(group)}
                              disabled={saving}
                            />
                            <span>Select all pipelines</span>
                          </label>

                          {group.pipelines.map((pipeline) => (
                            <label key={pipeline.id} className="divert-deal-pipeline-item">
                              <input
                                type="checkbox"
                                checked={selectedPipelineIds.includes(pipeline.id)}
                                onChange={() => handlePipelineToggle(pipeline.id)}
                                disabled={saving}
                              />
                              <span className="divert-deal-pipeline-name">{pipeline.name}</span>
                              {!findDiversionStage(pipeline) && (
                                <span className="divert-deal-warning">(No diversion stage)</span>
                              )}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {error && saving && <div className="divert-deal-error">{error}</div>}
        </div>

        <div className="divert-deal-actions">
          <button
            type="button"
            className="divert-deal-btn-cancel"
            onClick={onClose}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            type="button"
            className="divert-deal-btn-save-copy"
            onClick={() => void handleSaveAndCopy()}
            disabled={saving || preparingNotes || selectedPipelineIds.length === 0}
          >
            {preparingNotes || saving ? 'Saving...' : 'Save and Copy'}
          </button>
        </div>
      </div>
    </div>

    {showNotesPopup && (
      <div className="divert-deal-notes-overlay" onClick={handleNotesPopupCancel}>
        <div className="divert-deal-notes-modal" onClick={(e) => e.stopPropagation()}>
          <div className="divert-deal-notes-header">
            <h3>Deal notes</h3>
            <button
              type="button"
              className="divert-deal-close"
              onClick={handleNotesPopupCancel}
              aria-label="Close"
              disabled={saving}
            >
              ×
            </button>
          </div>
          <div className="divert-deal-notes-content">
            <p className="divert-deal-notes-description">
              Pre-filled from this deal. Edits apply only to diverted copies in the selected pipeline(s); this deal&apos;s notes stay unchanged.
            </p>
            <textarea
              className="divert-deal-notes-textarea"
              placeholder="Add internal notes about this deal..."
              value={divertNotes}
              onChange={(e) => {
                setDivertNotes(e.target.value);
                setNotesError(null);
              }}
              disabled={saving}
              rows={6}
            />
            {notesError && <div className="divert-deal-error">{notesError}</div>}
          </div>
          <div className="divert-deal-notes-actions">
            <button
              type="button"
              className="divert-deal-btn-cancel"
              onClick={handleNotesPopupCancel}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="divert-deal-btn-save-copy"
              onClick={handleNotesConfirm}
              disabled={saving}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );

  return createPortal(modalContent, document.body);
}

