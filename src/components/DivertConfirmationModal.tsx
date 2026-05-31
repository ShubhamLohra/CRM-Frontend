import { createPortal } from 'react-dom';
import './DivertConfirmationModal.css';

interface DivertConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onYes: () => void;
  onNo: () => void;
  dealName?: string;
}

export default function DivertConfirmationModal({
  isOpen,
  onClose,
  onYes,
  onNo,
  dealName,
}: DivertConfirmationModalProps) {
  if (!isOpen) return null;

  const handleYes = () => {
    onYes();
  };

  const handleNo = () => {
    onNo();
  };

  const modalContent = (
    <div className="divert-confirmation-overlay" onClick={onClose}>
      <div className="divert-confirmation-modal" onClick={(e) => e.stopPropagation()}>
        <div className="divert-confirmation-header">
          <h2>Divert Deal?</h2>
          <button 
            className="divert-confirmation-close" 
            onClick={onClose} 
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="divert-confirmation-content">
          {dealName && (
            <p className="divert-confirmation-deal-name">Deal: {dealName}</p>
          )}
          <p className="divert-confirmation-question">
            Do you want to divert this deal?
          </p>
        </div>

        <div className="divert-confirmation-actions">
          <button
            type="button"
            className="divert-confirmation-btn-no"
            onClick={handleNo}
          >
            No
          </button>
          <button
            type="button"
            className="divert-confirmation-btn-yes"
            onClick={handleYes}
          >
            Yes
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}

