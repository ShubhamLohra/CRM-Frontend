import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { Person } from '../types/person';
import './MergePersonModal.css';

interface MergePersonModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMerge: (targetId: number, duplicateId: number, keepExisting: boolean) => Promise<void>;
  onCreateNew?: () => Promise<void>; // Optional callback for creating new anyway (unused but kept for interface compatibility)
  existingPerson: Person;
  newPersonData: {
    name: string;
    phone?: string;
    instagramId?: string;
    email?: string;
    organizationId?: number;
    organizationName?: string;
    ownerId?: number;
    categoryId?: number;
    source?: string;
    venue?: string;
    leadDate?: string;
    eventDate?: string;
  };
  matchType: 'phone' | 'instagram' | 'both';
}

export default function MergePersonModal({
  isOpen,
  onClose,
  onMerge,
  onCreateNew: _onCreateNew, // Unused but kept for interface compatibility
  existingPerson,
  newPersonData,
  matchType,
}: MergePersonModalProps) {
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keepExisting, setKeepExisting] = useState(true); // true = keep existing person, false = keep new person

  const handleMerge = async () => {
    setMerging(true);
    setError(null);
    try {
      // Merge based on which person to keep
      // The onMerge handler will handle the logic based on keepExisting flag
      // targetId and duplicateId are passed but the actual logic is in the parent component
      await onMerge(existingPerson.id, existingPerson.id, keepExisting);
      onClose();
    } catch (err: any) {
      console.error('Merge error:', err);
      const errorMessage = err?.response?.data?.message || 
                          err?.response?.data?.error || 
                          err?.message || 
                          'Failed to merge persons';
      setError(errorMessage);
      // Don't close modal on error so user can see the error message
    } finally {
      setMerging(false);
    }
  };


  if (!isOpen) return null;

  const getMatchMessage = () => {
    if (matchType === 'phone') {
      return `A bride with phone number ${newPersonData.phone} already exists.`;
    } else if (matchType === 'instagram') {
      return `A bride with Instagram ID ${newPersonData.instagramId} already exists.`;
    } else {
      return `A bride with phone number ${newPersonData.phone} and Instagram ID ${newPersonData.instagramId} already exists.`;
    }
  };

  return createPortal(
    <div
      className="merge-person-overlay"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onClose();
        }
      }}
    >
      <div className="merge-person-modal" onClick={(e) => e.stopPropagation()}>
        <div className="merge-person-header">
          <h2>Bride Already Exists</h2>
          <button
            className="merge-person-close"
            onClick={onClose}
            aria-label="Close"
            disabled={merging}
          >
            ×
          </button>
        </div>

        <div className="merge-person-content">
          <div className="merge-person-message">
            <p>{getMatchMessage()}</p>
            <p style={{ marginTop: '12px', fontWeight: 500 }}>
              Please merge both the brides as they are the same person.
            </p>
          </div>

          <div className="merge-person-selection">
            <p style={{ marginBottom: '16px', fontWeight: 500, color: '#111827' }}>
              Select which person to keep as the primary record:
            </p>
            <div className="merge-person-radio-group">
              <label className="merge-person-radio-option">
                <input
                  type="radio"
                  name="keepPerson"
                  value="existing"
                  checked={keepExisting}
                  onChange={() => setKeepExisting(true)}
                />
                <div className="merge-person-radio-content">
                  <span className="merge-person-radio-label">Keep Existing Bride</span>
                </div>
              </label>
              <label className="merge-person-radio-option">
                <input
                  type="radio"
                  name="keepPerson"
                  value="new"
                  checked={!keepExisting}
                  onChange={() => setKeepExisting(false)}
                />
                <div className="merge-person-radio-content">
                  <span className="merge-person-radio-label">Keep New Bride Data</span>
                  <span className="merge-person-radio-subtitle">(Will create new record)</span>
                </div>
              </label>
            </div>
          </div>

          <div className="merge-person-comparison">
            <div className={`merge-person-existing ${keepExisting ? 'merge-person-selected' : ''}`}>
              <h3>Existing Bride {keepExisting && <span className="merge-person-keep-badge">✓ Keep</span>}</h3>
              <div className="merge-person-details">
                <div className="merge-person-detail-row">
                  <span className="merge-person-label">Name:</span>
                  <span className="merge-person-value">{existingPerson.name || '-'}</span>
                </div>
                <div className="merge-person-detail-row">
                  <span className="merge-person-label">Phone:</span>
                  <span className="merge-person-value">{existingPerson.phone || '-'}</span>
                </div>
                <div className="merge-person-detail-row">
                  <span className="merge-person-label">Instagram ID:</span>
                  <span className="merge-person-value">{existingPerson.instagramId || '-'}</span>
                </div>
                {existingPerson.email && (
                  <div className="merge-person-detail-row">
                    <span className="merge-person-label">Email:</span>
                    <span className="merge-person-value">{existingPerson.email}</span>
                  </div>
                )}
                {existingPerson.organization && (
                  <div className="merge-person-detail-row">
                    <span className="merge-person-label">Organization:</span>
                    <span className="merge-person-value">{existingPerson.organization}</span>
                  </div>
                )}
              </div>
            </div>

            <div className={`merge-person-new ${!keepExisting ? 'merge-person-selected' : ''}`}>
              <h3>New Bride Data {!keepExisting && <span className="merge-person-keep-badge">✓ Keep</span>}</h3>
              <div className="merge-person-details">
                <div className="merge-person-detail-row">
                  <span className="merge-person-label">Name:</span>
                  <span className="merge-person-value">{newPersonData.name || '-'}</span>
                </div>
                <div className="merge-person-detail-row">
                  <span className="merge-person-label">Phone:</span>
                  <span className="merge-person-value">{newPersonData.phone || '-'}</span>
                </div>
                <div className="merge-person-detail-row">
                  <span className="merge-person-label">Instagram ID:</span>
                  <span className="merge-person-value">{newPersonData.instagramId || '-'}</span>
                </div>
                {newPersonData.email && (
                  <div className="merge-person-detail-row">
                    <span className="merge-person-label">Email:</span>
                    <span className="merge-person-value">{newPersonData.email}</span>
                  </div>
                )}
                {newPersonData.organizationName && (
                  <div className="merge-person-detail-row">
                    <span className="merge-person-label">Organization:</span>
                    <span className="merge-person-value">{newPersonData.organizationName}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {error && <div className="merge-person-error">{error}</div>}
        </div>

        <div className="merge-person-footer">
          <button
            type="button"
            className="merge-person-merge"
            onClick={handleMerge}
            disabled={merging}
          >
            {merging ? 'Merging...' : 'Merge Brides'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
