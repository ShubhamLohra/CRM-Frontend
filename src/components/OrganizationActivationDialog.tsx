import { useMemo, useState } from 'react';
import type { OrganizationActivationChecklist, OrganizationActivationProgress } from '../types/organization';
import './OrganizationOnboardingWizard.css';

interface OrganizationActivationDialogProps {
  isOpen: boolean;
  initialChecklist?: OrganizationActivationChecklist | null;
  initialProgress?: OrganizationActivationProgress | null;
  onClose: () => void;
  onActivate: (value: OrganizationActivationChecklist) => Promise<void>;
}

const ACTIVATION_ITEMS: { key: keyof OrganizationActivationChecklist; label: string }[] = [
  { key: 'vendorContract', label: 'Vendor Contract' },
  { key: 'onboardingFeeReceived', label: 'Onboarding fee' },
  { key: 'gmailAndLoginCredentials', label: 'Gmail and login credentials' },
  { key: 'phoneAndSimIssued', label: 'Phone and SIM card issued' },
  { key: 'calendarSetup', label: 'Calendar setup' },
  { key: 'pricingSheetSetup', label: 'Pricing sheet setup' },
  { key: 'igContactDetails', label: 'IG contact details' },
  { key: 'igVet', label: 'IG vet' },
  { key: 'whatsappSetup', label: 'WhatsApp setup' },
  { key: 'masterData', label: 'Master data' },
  { key: 'hrContractVerification', label: 'HR contract verification' },
  { key: 'hrPhoneUndertakingForm', label: 'HR phone undertaking form' },
  { key: 'chatbotSetup', label: 'Chatbot setup' },
  { key: 'quoteReady', label: 'Quote' },
  { key: 'clientContractReady', label: 'Client contract' },
  { key: 'adSetReady', label: 'Ad set' },
  { key: 'adBudgetReady', label: 'Ad budget' },
];

const createEmptyChecklist = (): OrganizationActivationChecklist =>
  ACTIVATION_ITEMS.reduce(
    (acc, item) => ({ ...acc, [item.key]: false }),
    {} as OrganizationActivationChecklist,
  );

export default function OrganizationActivationDialog({
  isOpen,
  initialChecklist,
  initialProgress,
  onClose,
  onActivate,
}: OrganizationActivationDialogProps) {
  const [checklist, setChecklist] = useState<OrganizationActivationChecklist>(() => ({
    ...createEmptyChecklist(),
    ...(initialChecklist ?? {}),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // These 4 items are compulsory for activation.
  const requiredKeys = [
    'vendorContract',
    'onboardingFeeReceived',
    'gmailAndLoginCredentials',
    'phoneAndSimIssued',
  ] as const satisfies ReadonlyArray<keyof OrganizationActivationChecklist>;

  const requiredChecked = requiredKeys.every((k) => !!checklist[k]);
  const alreadyActivated = initialProgress?.activated ?? false;

  /** Progress label + bar: totalCount from API; completed = current checked count (matches server after load/save). */
  const { completedCount, totalCount, percent } = useMemo(() => {
    const total =
      initialProgress?.totalCount != null && initialProgress.totalCount > 0
        ? initialProgress.totalCount
        : ACTIVATION_ITEMS.length;
    const completed = ACTIVATION_ITEMS.filter((item) => checklist[item.key]).length;
    const safeTotal = total > 0 ? total : ACTIVATION_ITEMS.length;
    return {
      completedCount: completed,
      totalCount: safeTotal,
      percent: (completed / safeTotal) * 100,
    };
  }, [checklist, initialProgress?.totalCount]);

  if (!isOpen) return null;

  const toggleItem = (key: keyof OrganizationActivationChecklist) => {
    setChecklist((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSave = async (): Promise<boolean> => {
    setSaving(true);
    setError(null);
    let ok = false;
    try {
      await onActivate(checklist);
      ok = true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save activation checklist.';
      setError(msg);
      ok = false;
    } finally {
      setSaving(false);
    }
    return ok;
  };

  const handleActivate = async () => {
    const saved = await handleSave();
    if (saved) onClose();
  };

  return (
    <div className="onboarding-wizard-overlay" onClick={onClose}>
      <div className="onboarding-wizard" onClick={(e) => e.stopPropagation()}>
        <header className="onboarding-wizard-header">
          <h2>Complete Setup</h2>
          <button
            className="onboarding-wizard-close"
            onClick={onClose}
            aria-label="Close activation dialog"
            type="button"
          >
            ×
          </button>
        </header>

        <div className="onboarding-wizard-progress">
          <div className="onboarding-wizard-progress-bar">
            <div
              className="onboarding-wizard-progress-fill"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="onboarding-wizard-progress-text">
            {completedCount} of {totalCount} checks complete
          </p>
        </div>

        <div className="onboarding-wizard-form activation-dialog-body">
          {error && <div className="onboarding-wizard-error">{error}</div>}

          <p className="onboarding-wizard-hint">
            To make this organization active, check these 4 items first:
            <br />
            Vendor contract, Onboarding fee, Gmail and login credentials, Phone and SIM card issues.
          </p>

          <ul className="activation-checklist">
            {ACTIVATION_ITEMS.map((item) => (
              <li key={item.key} className="activation-checklist-row">
                <label className="activation-checklist-label">
                  <input
                    type="checkbox"
                    checked={!!checklist[item.key]}
                    onChange={() => toggleItem(item.key)}
                  />
                  <span>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>

          <div className="onboarding-wizard-actions">
            <button
              type="button"
              className="onboarding-wizard-skip"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="onboarding-wizard-next"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            {requiredChecked && !alreadyActivated && (
              <button
                type="button"
                className="onboarding-wizard-activate"
                onClick={handleActivate}
                disabled={saving}
              >
                {saving ? 'Activating…' : 'Activate organization'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
