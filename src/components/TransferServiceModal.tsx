import { useState } from 'react';
import { createPortal } from 'react-dom';
import './TransferServiceModal.css';

type TransferService = 'Planning' | 'Decor' | 'Venue';

interface TransferServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (service: TransferService) => void;
}

export default function TransferServiceModal({ isOpen, onClose, onConfirm }: TransferServiceModalProps) {
  const [selected, setSelected] = useState<TransferService>('Planning');

  if (!isOpen) return null;

  return createPortal(
    <div className="transfer-service-overlay" onClick={onClose}>
      <div className="transfer-service-modal" onClick={(e) => e.stopPropagation()}>
        <h3 className="transfer-service-title">Transfer Deal</h3>
        <p className="transfer-service-subtitle">Choose which service you want to transfer.</p>
        <div className="transfer-service-options">
          {(['Planning', 'Decor', 'Venue'] as TransferService[]).map((service) => (
            <button
              key={service}
              type="button"
              onClick={() => setSelected(service)}
              className={`transfer-service-option ${selected === service ? 'active' : ''}`}
            >
              {service}
            </button>
          ))}
        </div>
        <div className="transfer-service-actions">
          <button className="transfer-service-cancel" type="button" onClick={onClose}>Cancel</button>
          <button className="transfer-service-continue" type="button" onClick={() => onConfirm(selected)}>Continue</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

