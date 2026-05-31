import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import './PersonDropdown.css';

interface PersonDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  onImportData: () => void;
  onSyncContacts: () => void;
  buttonRef?: React.RefObject<HTMLDivElement>;
}

export default function PersonDropdown({
  isOpen,
  onClose,
  onImportData,
  onSyncContacts,
  buttonRef,
}: PersonDropdownProps) {
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen && buttonRef?.current && dropdownRef.current) {
      const buttonRect = buttonRef.current.getBoundingClientRect();
      dropdownRef.current.style.top = `${buttonRect.bottom + 4}px`;
      dropdownRef.current.style.right = `${window.innerWidth - buttonRect.right}px`;
    }
  }, [isOpen, buttonRef]);

  if (!isOpen) return null;

  return (
    <>
      <div className="person-dropdown-overlay" onClick={onClose} />
      {createPortal(
        <div ref={dropdownRef} className="person-dropdown">
          <div className="person-dropdown-item" onClick={onImportData}>
            <span className="dropdown-icon">⬇️</span>
            <span>Import data</span>
          </div>
          <div className="person-dropdown-item" onClick={onSyncContacts}>
            <span className="dropdown-icon">🔄</span>
            <span>Sync contacts</span>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

