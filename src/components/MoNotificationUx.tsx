import { createPortal } from 'react-dom';
import './MoNotificationUx.css';

export type NotificationType = 'error' | 'success' | 'warning' | 'info';

interface MoNotificationUxProps {
  isOpen: boolean;
  message: string;
  type?: NotificationType;
  onClose: () => void;
  duration?: number; // Auto-close duration in milliseconds (0 = no auto-close)
}

export default function MoNotificationUx({
  isOpen,
  message,
  type = 'error',
  onClose,
  duration = 0,
}: MoNotificationUxProps) {
  if (!isOpen || !message) return null;

  // Auto-close functionality
  if (duration > 0) {
    setTimeout(() => {
      onClose();
    }, duration);
  }

  const getIcon = () => {
    switch (type) {
      case 'error':
        return (
          <svg className="mo-notification-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2L1 21H23L12 2Z" fill="#FCD34D" stroke="#F59E0B" strokeWidth="1.5"/>
            <path d="M12 9V13M12 17H12.01" stroke="#92400E" strokeWidth="2" strokeLinecap="round"/>
          </svg>
        );
      case 'success':
        return (
          <svg className="mo-notification-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="12" cy="12" r="10" fill="#10B981" stroke="#059669" strokeWidth="1.5"/>
            <path d="M8 12L11 15L16 9" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        );
      case 'warning':
        return (
          <svg className="mo-notification-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2L1 21H23L12 2Z" fill="#FCD34D" stroke="#F59E0B" strokeWidth="1.5"/>
            <path d="M12 9V13M12 17H12.01" stroke="#92400E" strokeWidth="2" strokeLinecap="round"/>
          </svg>
        );
      case 'info':
        return (
          <svg className="mo-notification-icon" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="12" cy="12" r="10" fill="#3B82F6" stroke="#2563EB" strokeWidth="1.5"/>
            <path d="M12 8V12M12 16H12.01" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round"/>
          </svg>
        );
      default:
        return null;
    }
  };

  return createPortal(
    <div 
      className="mo-notification-overlay" 
      onClick={onClose}
    >
      <div 
        className={`mo-notification mo-notification-${type}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mo-notification-icon-wrapper">
          {getIcon()}
        </div>
        <div className="mo-notification-content">
          <div className="mo-notification-message">{message}</div>
        </div>
        <button 
          className="mo-notification-close" 
          onClick={onClose}
          aria-label="Close"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 4L4 12M4 4L12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>
    </div>,
    document.body
  );
}

