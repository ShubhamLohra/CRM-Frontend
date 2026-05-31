import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import './CommittedStageRequirementsModal.css';
import type { Deal } from '../types/deal';

export interface RmMeetingScheduledServicesPayload {
  interestedInPlanning: boolean;
  interestedInDecor: boolean;
  interestedInVenue: boolean;
}

interface RmMeetingScheduledServicesModalProps {
  isOpen: boolean;
  deal: Deal | null;
  onClose: () => void;
  onConfirm: (payload: RmMeetingScheduledServicesPayload) => Promise<void>;
}

export default function RmMeetingScheduledServicesModal({
  isOpen,
  deal,
  onClose,
  onConfirm,
}: RmMeetingScheduledServicesModalProps) {
  const [planning, setPlanning] = useState(false);
  const [decor, setDecor] = useState(false);
  const [venue, setVenue] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !deal) return;
    setPlanning(Boolean(deal.interestedInPlanning));
    setDecor(Boolean(deal.interestedInDecor));
    setVenue(Boolean(deal.interestedInVenue));
    setError(null);
  }, [isOpen, deal?.id]);

  if (!isOpen || !deal) return null;

  const handleSubmit = async () => {
    if (!planning && !decor && !venue) {
      setError('Please select at least one service the deal is interested in.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onConfirm({
        interestedInPlanning: planning,
        interestedInDecor: decor,
        interestedInVenue: venue,
      });
    } catch (e: unknown) {
      const message =
        e && typeof e === 'object' && 'message' in e ? String((e as Error).message) : 'Failed to save.';
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="committed-stage-overlay" role="presentation" onClick={() => !saving && onClose()}>
      <div className="committed-stage-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2 className="committed-stage-title">Service interest</h2>
        <p className="committed-stage-helper">
          Select which services this deal is interested in before moving to <strong>Meeting Scheduled</strong> or any
          later stage on this pipeline (you can choose more than one).
        </p>
        <div className="committed-stage-section">
          <div className="committed-stage-label">Services</div>
          <div className="committed-stage-checkboxes">
            <button
              type="button"
              className={`committed-stage-service-option ${planning ? 'active' : ''}`}
              onClick={() => setPlanning((v) => !v)}
            >
              Planning
            </button>
            <button
              type="button"
              className={`committed-stage-service-option ${decor ? 'active' : ''}`}
              onClick={() => setDecor((v) => !v)}
            >
              Decor
            </button>
            <button
              type="button"
              className={`committed-stage-service-option ${venue ? 'active' : ''}`}
              onClick={() => setVenue((v) => !v)}
            >
              Venue
            </button>
          </div>
        </div>
        {error ? <p className="committed-stage-error">{error}</p> : null}
        <div className="committed-stage-actions">
          <button type="button" className="committed-stage-cancel-btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="committed-stage-submit-btn" onClick={() => void handleSubmit()} disabled={saving}>
            {saving ? 'Saving…' : 'Continue'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
