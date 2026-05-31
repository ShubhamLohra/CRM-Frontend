import { FormEvent, useEffect, useState } from 'react';
import { organizationsApi } from '../services/organizations';
import type {
  Organization,
  OrganizationProgress,
  OrganizationOwner,
  OrganizationCategory,
  OrganizationEventPricingRow,
  OrganizationTeamMember,
  TeamSizeRow,
  AdditionalInfoSaveRequest,
} from '../types/organization';
import Loader from './Loader';
import './OrganizationOnboardingWizard.css';

const DEFAULT_EVENT_ROWS: OrganizationEventPricingRow[] = [
  { code: 'Roka', label: 'Roka' },
  { code: 'Mehendi', label: 'Mehendi' },
  { code: 'Haldi', label: 'Haldi' },
  { code: 'Wedding', label: 'Wedding' },
  { code: 'Reception', label: 'Reception' },
];

const DEFAULT_TEAM_SIZE_ROWS: TeamSizeRow[] = [
  { guestCount: '0-100', eventType: 'Small Events', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: '0-100', eventType: 'Wedding & Engagement', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: '100-200', eventType: 'All', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: '200-300', eventType: 'All', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: 'More than 300', eventType: 'All', photographer: '', cinematographer: '', drone: '', notes: '' },
];

const STEPS = [
  { key: 'organizationDetailsComplete', label: 'Organization details', stepIndex: 0 },
  { key: 'assetInfoComplete', label: 'Asset info', stepIndex: 1 },
  { key: 'eventsPricingComplete', label: 'About & events pricing', stepIndex: 2 },
  // New: match OrganizationDetail "TEAM SIZE" section
  { key: 'teamSizeComplete', label: 'Team size', stepIndex: 3 },
  { key: 'vendorDataComplete', label: 'Vendor data', stepIndex: 4 },
  { key: 'clientDataComplete', label: 'Client data', stepIndex: 5 },
  // New: match OrganizationDetail "ADDITIONAL INFO" section
  { key: 'additionalInfoComplete', label: 'Additional info', stepIndex: 6 },
  { key: 'teamMembersComplete', label: 'Team members', stepIndex: 7 },
] as const;

interface OrganizationOnboardingWizardProps {
  orgId: number;
  isOpen: boolean;
  onClose: () => void;
  onComplete?: () => void;
}

export default function OrganizationOnboardingWizard({
  orgId,
  isOpen,
  onClose,
  onComplete,
}: OrganizationOnboardingWizardProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [progress, setProgress] = useState<OrganizationProgress | null>(null);
  const [ownerOptions, setOwnerOptions] = useState<OrganizationOwner[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<OrganizationCategory[]>([]);
  const [currentStep, setCurrentStep] = useState(0);
  const [vendorId, setVendorId] = useState<number | null>(null);
  const [assetId, setAssetId] = useState<number | null>(null);

  // Form state for each step
  const [orgName, setOrgName] = useState('');
  const [orgCategory, setOrgCategory] = useState('');
  const [ownerId, setOwnerId] = useState<string>('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [personalPhone, setPersonalPhone] = useState('');
  const [studioOrOffice, setStudioOrOffice] = useState('');
  const [baseLocation, setBaseLocation] = useState('');
  const [operationalNumber, setOperationalNumber] = useState('');
  const [instagramId, setInstagramId] = useState('');
  const [vendorEmail, setVendorEmail] = useState('');
  const [onboardingDate, setOnboardingDate] = useState('');
  const [teamSize, setTeamSize] = useState('');
  const [onboardingFee, setOnboardingFee] = useState('');
  const [assetPhoneModel, setAssetPhoneModel] = useState('');
  const [assetPhoneIssuedBy, setAssetPhoneIssuedBy] = useState('');
  const [assetSimCard, setAssetSimCard] = useState('');
  const [assetSimIssuedBy, setAssetSimIssuedBy] = useState('');
  const [assetIssuedOn, setAssetIssuedOn] = useState('');
  const [about, setAbout] = useState('');
  const [eventPricingCurrent, setEventPricingCurrent] = useState<OrganizationEventPricingRow[]>(DEFAULT_EVENT_ROWS);
  const [vendorMasterDataUrl, setVendorMasterDataUrl] = useState('');
  const [calendarSheetUrl, setCalendarSheetUrl] = useState('');
  const [quoteFormatFile, setQuoteFormatFile] = useState<File | null>(null);
  const [contractFormatFile, setContractFormatFile] = useState<File | null>(null);
  const [quoteFormatUrl, setQuoteFormatUrl] = useState('');
  const [contractFormatUrl, setContractFormatUrl] = useState('');

  // New step: Team size table (guest count/event type pricing matrix)
  const [teamSizeRows, setTeamSizeRows] = useState<TeamSizeRow[]>(DEFAULT_TEAM_SIZE_ROWS);

  // New step: Additional info section (fixed fields + contract/logo files)
  const [additionalStartingPriceTwoDayWedding, setAdditionalStartingPriceTwoDayWedding] = useState('');
  const [additionalWeddingPerDay, setAdditionalWeddingPerDay] = useState('');
  const [additionalTurnaroundTime, setAdditionalTurnaroundTime] = useState('');
  const [additionalPhotographyStyle, setAdditionalPhotographyStyle] = useState('');
  const [additionalTravelAccommodationCharges, setAdditionalTravelAccommodationCharges] = useState<'yes' | 'no' | ''>('');
  const [additionalVendorContractUrl, setAdditionalVendorContractUrl] = useState('');
  const [additionalVendorLogoUrl, setAdditionalVendorLogoUrl] = useState('');
  const [additionalContractFile, setAdditionalContractFile] = useState<File | null>(null);
  const [additionalLogoFile, setAdditionalLogoFile] = useState<File | null>(null);

  const [teamMembers, setTeamMembers] = useState<OrganizationTeamMember[]>([]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberDesignation, setNewMemberDesignation] = useState('');
  const [newMemberInstagram, setNewMemberInstagram] = useState('');

  useEffect(() => {
    if (!isOpen || !orgId) return;
    setLoading(true);
    setError(null);
    const load = async () => {
      try {
        const [org, prog, det, owners, categories] = await Promise.all([
          organizationsApi.get(orgId),
          organizationsApi.getProgress(orgId).catch(() => null),
          organizationsApi.getWithDetails(orgId).catch(() => null),
          organizationsApi.listOwners().catch(() => []),
          organizationsApi.listCategories().catch(() => []),
        ]);
        setOrganization(org);
        setProgress(prog);
        setOwnerOptions(owners);
        setCategoryOptions(categories);

        setOrgName(org.name ?? '');
        setOrgCategory(org.category ?? '');
        setOwnerId(org.owner?.id ? String(org.owner.id) : '');
        setAddress(org.address ?? '');
        setEmail(org.email ?? org.googleCalendarId ?? '');

        if (det) {
          setVendorName(det.vendorName ?? '');
          setPersonalPhone(det.personalPhone ?? '');
          setStudioOrOffice(det.studioOrOffice ?? '');
          setBaseLocation(det.baseLocation ?? '');
          setOperationalNumber(det.operationalNumber ?? '');
          setInstagramId(det.instagramId ?? '');
          setVendorEmail(det.email ?? '');
          setOnboardingDate(
            det.onboardingDate
              ? det.onboardingDate.includes('T')
                ? det.onboardingDate.split('T')[0]
                : det.onboardingDate
              : '',
          );
          setOnboardingFee(det.onboardingFee ?? '');
          setTeamSize(det.teamSize != null ? String(det.teamSize) : '');
          setAbout(det.about ?? '');
          setEventPricingCurrent(
            (det.eventPricingCurrent?.length ? det.eventPricingCurrent : det.eventPricing) ?? DEFAULT_EVENT_ROWS,
          );
          setVendorId(det.vendorId ?? null);
        }

        if (det?.vendorId) {
          const [assets, teamMembersList, vendorData, clientData, teamSizeData, additionalInfoData] = await Promise.all([
            organizationsApi.listVendorAssets(orgId, det.vendorId).catch(() => []),
            organizationsApi.listTeamMembers(orgId, det.vendorId).catch(() => []),
            organizationsApi.getVendorData(orgId, det.vendorId).catch(() => null),
            organizationsApi.getClientData(orgId).catch(() => null),
            organizationsApi.getTeamSizeRows(orgId, det.vendorId).catch(() => ({ rows: DEFAULT_TEAM_SIZE_ROWS })),
            organizationsApi.getAdditionalInfo(orgId, det.vendorId).catch(() => null),
          ]);
          const asset = assets[0];
          if (asset) {
            setAssetId(asset.id);
            setAssetPhoneModel(asset.phoneModel ?? '');
            setAssetPhoneIssuedBy(asset.phoneIssuedBy ?? '');
            setAssetSimCard(asset.simCard ?? '');
            setAssetSimIssuedBy(asset.simIssuedBy ?? '');
            setAssetIssuedOn(asset.issuedOn?.split('T')[0] ?? '');
          }
          if (vendorData) {
            setVendorMasterDataUrl(vendorData.masterDataLink ?? '');
            setCalendarSheetUrl(vendorData.calendarSheetLink ?? '');
          }
          if (clientData) {
            setQuoteFormatUrl(clientData.quoteFormatUrl ?? '');
            setContractFormatUrl(clientData.clientContractFormatUrl ?? '');
          }
          if (teamSizeData?.rows?.length) {
            setTeamSizeRows(teamSizeData.rows);
          } else {
            setTeamSizeRows(DEFAULT_TEAM_SIZE_ROWS);
          }
          setTeamMembers(teamMembersList);

          if (additionalInfoData) {
            setAdditionalStartingPriceTwoDayWedding(additionalInfoData.startingPriceTwoDayWedding ?? '');
            setAdditionalWeddingPerDay(additionalInfoData.weddingPerDay ?? '');
            setAdditionalTurnaroundTime(additionalInfoData.turnaroundTime ?? '');
            setAdditionalPhotographyStyle(additionalInfoData.photographyStyle ?? '');
            setAdditionalTravelAccommodationCharges(
              additionalInfoData.travelAccommodationSeparate === 'yes' || additionalInfoData.travelAccommodationSeparate === 'no'
                ? additionalInfoData.travelAccommodationSeparate
                : '',
            );
            setAdditionalVendorContractUrl(additionalInfoData.vendorContractUrl ?? '');
            setAdditionalVendorLogoUrl(additionalInfoData.vendorLogoUrl ?? '');
          } else {
            setAdditionalStartingPriceTwoDayWedding('');
            setAdditionalWeddingPerDay('');
            setAdditionalTurnaroundTime('');
            setAdditionalPhotographyStyle('');
            setAdditionalTravelAccommodationCharges('');
            setAdditionalVendorContractUrl('');
            setAdditionalVendorLogoUrl('');
          }
        }

        if (prog) {
          const isStepComplete = (stepKey: string) => {
            const v = (prog as any)?.[stepKey];
            if (v === undefined) return true; // unknown backend step -> do not block wizard
            return Boolean(v);
          };
          const firstIncomplete = STEPS.findIndex((s) => !isStepComplete(s.key));
          setCurrentStep(firstIncomplete >= 0 ? firstIncomplete : STEPS.length - 1);
        }
      } catch (err: any) {
        setError(err?.message ?? 'Failed to load organization.');
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [isOpen, orgId]);

  const refreshProgress = async () => {
    try {
      const prog = await organizationsApi.getProgress(orgId);
      setProgress(prog);
      return prog;
    } catch {
      return null;
    }
  };

  /** Get the step index of the first incomplete section. If all complete, returns last step (5). */
  const getFirstIncompleteStepIndex = (prog: OrganizationProgress | null): number => {
    if (!prog) return 0;
    const isStepComplete = (stepKey: string) => {
      const v = (prog as any)?.[stepKey];
      if (v === undefined) return true; // unknown backend step -> do not block wizard
      return Boolean(v);
    };
    const idx = STEPS.findIndex((s) => !isStepComplete(s.key));
    return idx >= 0 ? idx : STEPS.length - 1;
  };

  const handleStep1Save = async () => {
    setSaving(true);
    setError(null);
    try {
      await organizationsApi.update(orgId, {
        name: orgName.trim(),
        category: orgCategory.trim(),
        ownerId: ownerId ? Number(ownerId) : null,
        address: address.trim() || null,
        googleCalendarId: email.trim() || null,
      });
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {
          vendorName: vendorName.trim() || undefined,
          contactNumber: personalPhone.trim() || undefined,
          officeStudioLocation: studioOrOffice.trim() || undefined,
          baseLocation: baseLocation.trim() || undefined,
          officialNumber: operationalNumber.trim() || undefined,
          emailId: vendorEmail.trim() || undefined,
          username: instagramId.trim() || undefined,
          onboardingDate: (() => {
            const d = onboardingDate.trim();
            if (!d) return undefined;
            const dateOnly = d.includes('T') ? d.split('T')[0] : d;
            return dateOnly ? `${dateOnly}T00:00:00` : undefined;
          })(),
          teamSize: teamSize.trim() ? Number(teamSize) : undefined,
          onboardingFee: onboardingFee.trim() ? Number(onboardingFee) : undefined,
        });
        effectiveVendorId = created.id;
        setVendorId(created.id);
      } else {
        await organizationsApi.updateVendorDetails(orgId, effectiveVendorId, {
          vendorName: vendorName.trim() || null,
          contactNumber: personalPhone.trim() || null,
          officeStudioLocation: studioOrOffice.trim() || null,
          baseLocation: baseLocation.trim() || null,
          officialNumber: operationalNumber.trim() || null,
          emailId: vendorEmail.trim() || null,
          username: instagramId.trim() || null,
          onboardingDate: (() => {
            const d = onboardingDate.trim();
            if (!d) return null;
            const dateOnly = d.includes('T') ? d.split('T')[0] : d;
            return dateOnly ? `${dateOnly}T00:00:00` : null;
          })(),
          teamSize: teamSize.trim() ? Number(teamSize) : null,
          onboardingFee: onboardingFee.trim() ? Number(onboardingFee) : null,
        });
      }
      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleStep2Save = async () => {
    setSaving(true);
    setError(null);
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {});
        effectiveVendorId = created.id;
        setVendorId(created.id);
      }
      const payload = {
        phoneModel: assetPhoneModel.trim() || null,
        phoneIssuedBy: assetPhoneIssuedBy.trim() || null,
        simCard: assetSimCard.trim() || null,
        simIssuedBy: assetSimIssuedBy.trim() || null,
        issuedOn: (() => {
          const d = assetIssuedOn.trim();
          if (!d) return null;
          return d.includes('T') ? d.split('T')[0] : d;
        })(),
      };
      if (assetId) {
        await organizationsApi.updateVendorAsset(orgId, effectiveVendorId, assetId, payload);
      } else {
        const created = await organizationsApi.createVendorAsset(orgId, effectiveVendorId, payload);
        setAssetId(created.id);
      }
      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleStep3Save = async () => {
    setSaving(true);
    setError(null);
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, { about: about.trim() || undefined });
        effectiveVendorId = created.id;
        setVendorId(created.id);
      } else {
        await organizationsApi.updateVendorAbout(orgId, effectiveVendorId, about.trim() || null);
      }
      const categoryCode = (organization?.category ?? orgCategory).toUpperCase();
      const isMakeup = categoryCode === 'MAKEUP';
      const payload = isMakeup
        ? { eventPricingCurrent, eventPricingUpcoming: eventPricingCurrent }
        : { eventPricing: eventPricingCurrent };
      await organizationsApi.saveEventPricing(orgId, effectiveVendorId, payload);
      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleStep4Save = async () => {
    setSaving(true);
    setError(null);
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {});
        effectiveVendorId = created.id;
        setVendorId(created.id);
      }
      await organizationsApi.saveVendorData(orgId, effectiveVendorId, {
        masterDataLink: vendorMasterDataUrl.trim() || null,
        calendarSheetLink: calendarSheetUrl.trim() || null,
      });
      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleStep5Save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (quoteFormatFile) {
        await organizationsApi.uploadQuoteFormat(orgId, quoteFormatFile);
        setQuoteFormatFile(null);
      }
      if (contractFormatFile) {
        await organizationsApi.uploadClientContractFormat(orgId, contractFormatFile);
        setContractFormatFile(null);
      }
      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleTeamSizeSave = async () => {
    setSaving(true);
    setError(null);
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {});
        effectiveVendorId = created.id;
        setVendorId(created.id);
      }
      const apiRows = teamSizeRows
        .filter((r) => r.guestCount.trim() && r.eventType.trim())
        .map((r) => ({
          guestCount: r.guestCount.trim(),
          eventType: r.eventType.trim(),
          photographer: r.photographer?.trim() || undefined,
          cinematographer: r.cinematographer?.trim() || undefined,
          drone: r.drone?.trim() || undefined,
          notes: r.notes?.trim() || undefined,
        }));

      if (apiRows.length === 0) {
        setError('Add at least one team size row (guest count + event type).');
        return;
      }

      await organizationsApi.saveTeamSizeRows(orgId, effectiveVendorId, apiRows as TeamSizeRow[]);
      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdditionalInfoSave = async () => {
    setSaving(true);
    setError(null);
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {});
        effectiveVendorId = created.id;
        setVendorId(created.id);
      }

      const travelVal = additionalTravelAccommodationCharges.trim().toLowerCase();
      const payload: AdditionalInfoSaveRequest = {
        startingPriceTwoDayWedding: additionalStartingPriceTwoDayWedding.trim() || null,
        weddingPerDay: additionalWeddingPerDay.trim() || null,
        turnaroundTime: additionalTurnaroundTime.trim() || null,
        photographyStyle: additionalPhotographyStyle.trim() || null,
        travelAccommodationSeparate: travelVal === 'yes' || travelVal === 'no' ? (travelVal as 'yes' | 'no') : null,
        vendorContractUrl: additionalVendorContractUrl.trim() || null,
        vendorLogoUrl: additionalVendorLogoUrl.trim() || null,
      };

      await organizationsApi.saveAdditionalInfo(orgId, effectiveVendorId, payload);

      // Upload files (if provided). We intentionally do this after saving fields,
      // so the record exists and non-file fields aren't lost.
      if (additionalContractFile) {
        const updated = await organizationsApi.uploadVendorContract(orgId, effectiveVendorId, additionalContractFile);
        setAdditionalStartingPriceTwoDayWedding(updated.startingPriceTwoDayWedding ?? '');
        setAdditionalWeddingPerDay(updated.weddingPerDay ?? '');
        setAdditionalTurnaroundTime(updated.turnaroundTime ?? '');
        setAdditionalPhotographyStyle(updated.photographyStyle ?? '');
        setAdditionalTravelAccommodationCharges(
          updated.travelAccommodationSeparate === 'yes' || updated.travelAccommodationSeparate === 'no'
            ? updated.travelAccommodationSeparate
            : '',
        );
        setAdditionalVendorContractUrl(updated.vendorContractUrl ?? '');
        if (updated.vendorLogoUrl) setAdditionalVendorLogoUrl(updated.vendorLogoUrl);
        setAdditionalContractFile(null);
      }

      if (additionalLogoFile) {
        const updated = await organizationsApi.uploadVendorLogo(orgId, effectiveVendorId, additionalLogoFile);
        setAdditionalStartingPriceTwoDayWedding(updated.startingPriceTwoDayWedding ?? '');
        setAdditionalWeddingPerDay(updated.weddingPerDay ?? '');
        setAdditionalTurnaroundTime(updated.turnaroundTime ?? '');
        setAdditionalPhotographyStyle(updated.photographyStyle ?? '');
        setAdditionalTravelAccommodationCharges(
          updated.travelAccommodationSeparate === 'yes' || updated.travelAccommodationSeparate === 'no'
            ? updated.travelAccommodationSeparate
            : '',
        );
        setAdditionalVendorLogoUrl(updated.vendorLogoUrl ?? '');
        if (updated.vendorContractUrl) setAdditionalVendorContractUrl(updated.vendorContractUrl);
        setAdditionalLogoFile(null);
      }

      const prog = await refreshProgress();
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleTeamMembersSave = async () => {
    setSaving(true);
    setError(null);
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {});
        effectiveVendorId = created.id;
        setVendorId(created.id);
      }
      for (const m of teamMembers) {
        if (!m.id) {
          await organizationsApi.createTeamMember(orgId, effectiveVendorId, {
            name: m.name,
            designation: m.designation ?? null,
            instagramId: m.instagramId ?? null,
          });
        }
      }
      const refreshed = await organizationsApi.listTeamMembers(orgId, effectiveVendorId);
      setTeamMembers(refreshed.map((t) => ({ ...t, designation: t.designation ?? null, instagramId: t.instagramId ?? null })));
      const prog = await refreshProgress();
      if (prog?.isActive) {
        // If backend marks the org active, close and notify parent.
        onComplete?.();
        onClose();
        return;
      }
      setCurrentStep(getFirstIncompleteStepIndex(prog));
    } catch (err: any) {
      setError(err?.message ?? 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = () => {
    if (currentStep < STEPS.length - 1) setCurrentStep(currentStep + 1);
    else onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (currentStep === 0) void handleStep1Save();
    else if (currentStep === 1) void handleStep2Save();
    else if (currentStep === 2) void handleStep3Save();
    else if (currentStep === 3) void handleTeamSizeSave();
    else if (currentStep === 4) void handleStep4Save();
    else if (currentStep === 5) void handleStep5Save();
    else if (currentStep === 6) void handleAdditionalInfoSave();
    else if (currentStep === 7) void handleTeamMembersSave();
  };

  const addTeamMember = () => {
    const name = newMemberName.trim();
    if (!name) return;
    setTeamMembers([...teamMembers, { name, designation: newMemberDesignation.trim() || null, instagramId: newMemberInstagram.trim() || null }]);
    setNewMemberName('');
    setNewMemberDesignation('');
    setNewMemberInstagram('');
  };

  if (!isOpen) return null;

  return (
    <div className="onboarding-wizard-overlay" onClick={onClose}>
      <div className="onboarding-wizard" onClick={(e) => e.stopPropagation()}>
        <header className="onboarding-wizard-header">
          <h2>Complete organization setup</h2>
          <button className="onboarding-wizard-close" onClick={onClose} aria-label="Close">×</button>
        </header>

        {progress && (
          <div className="onboarding-wizard-progress">
            <div className="onboarding-wizard-progress-bar">
              <div
                className="onboarding-wizard-progress-fill"
                style={{ width: `${(progress.completedCount / progress.totalCount) * 100}%` }}
              />
            </div>
            <p className="onboarding-wizard-progress-text">
              {progress.completedCount} of {progress.totalCount} sections complete
              {progress.isActive && <span className="onboarding-wizard-badge">Ready for pipeline</span>}
            </p>
          </div>
        )}

        <div className="onboarding-wizard-steps">
          {STEPS.map((s, i) => (
            <button
              key={s.key}
              type="button"
              className={`onboarding-wizard-step ${i === currentStep ? 'active' : ''} ${(progress as any)?.[s.key] ? 'complete' : ''}`}
              onClick={() => setCurrentStep(i)}
            >
              <span className="onboarding-wizard-step-num">{i + 1}</span>
              {s.label}
            </button>
          ))}
        </div>

        {loading ? (
          <Loader message="Loading..." size="small" />
        ) : (
          <form className="onboarding-wizard-form" onSubmit={handleSubmit}>
            {error && <div className="onboarding-wizard-error">{error}</div>}

            {currentStep === 0 && (
              <div className="onboarding-wizard-step-content">
                <h3>Organization details</h3>
                <div className="onboarding-wizard-fields-grid">
                  <div className="onboarding-wizard-field">
                    <label>Organization name</label>
                    <input value={orgName} onChange={(e) => setOrgName(e.target.value)} required />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Category</label>
                    <select value={orgCategory} onChange={(e) => setOrgCategory(e.target.value)} required>
                      <option value="">Select category</option>
                      {categoryOptions.map((c) => (
                        <option key={c.code} value={c.code}>{c.label ?? c.code}</option>
                      ))}
                    </select>
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Owner</label>
                    <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                      <option value="">No owner</option>
                      {ownerOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.displayName ?? `${o.firstName} ${o.lastName}`}</option>
                      ))}
                    </select>
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Address</label>
                    <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Full address" />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Email</label>
                    <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Organization email" />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Vendor name</label>
                    <input value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Contact number</label>
                    <input value={personalPhone} onChange={(e) => setPersonalPhone(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Studio / Office</label>
                    <input value={studioOrOffice} onChange={(e) => setStudioOrOffice(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Base location</label>
                    <input value={baseLocation} onChange={(e) => setBaseLocation(e.target.value)} placeholder="City or cities" />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Official number</label>
                    <input value={operationalNumber} onChange={(e) => setOperationalNumber(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Instagram ID</label>
                    <input value={instagramId} onChange={(e) => setInstagramId(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Email ID</label>
                    <input type="email" value={vendorEmail} onChange={(e) => setVendorEmail(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Onboarding date</label>
                    <input type="date" value={onboardingDate} onChange={(e) => setOnboardingDate(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Team size</label>
                    <input type="number" value={teamSize} onChange={(e) => setTeamSize(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Onboarding fee</label>
                    <input value={onboardingFee} onChange={(e) => setOnboardingFee(e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {currentStep === 1 && (
              <div className="onboarding-wizard-step-content">
                <h3>Asset info</h3>
                <div className="onboarding-wizard-fields-grid">
                  <div className="onboarding-wizard-field">
                    <label>Phone model</label>
                    <input value={assetPhoneModel} onChange={(e) => setAssetPhoneModel(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Phone issued by</label>
                    <input value={assetPhoneIssuedBy} onChange={(e) => setAssetPhoneIssuedBy(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>SIM card</label>
                    <input value={assetSimCard} onChange={(e) => setAssetSimCard(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>SIM issued by</label>
                    <input value={assetSimIssuedBy} onChange={(e) => setAssetSimIssuedBy(e.target.value)} />
                  </div>
                  <div className="onboarding-wizard-field">
                    <label>Issued on</label>
                    <input type="date" value={assetIssuedOn} onChange={(e) => setAssetIssuedOn(e.target.value)} />
                  </div>
                </div>
              </div>
            )}

            {currentStep === 2 && (
              <div className="onboarding-wizard-step-content">
                <h3>About & events pricing</h3>
                <label>About</label>
                <textarea value={about} onChange={(e) => setAbout(e.target.value)} rows={4} />
                <p className="onboarding-wizard-hint">Add at least one event with pricing to complete this section.</p>
                <table className="onboarding-wizard-pricing-table">
                  <thead>
                    <tr><th>Event</th><th>Base price</th></tr>
                  </thead>
                  <tbody>
                    {eventPricingCurrent.map((row, i) => (
                      <tr key={row.code}>
                        <td>{row.label}</td>
                        <td>
                          <input
                            type="text"
                            value={(row.primary as any)?.basePrice ?? ''}
                            onChange={(e) => {
                              const next = [...eventPricingCurrent];
                              const r = next[i];
                              next[i] = { ...r, primary: { ...(r.primary ?? {}), basePrice: e.target.value ? Number(e.target.value) : null } };
                              setEventPricingCurrent(next);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

                {currentStep === 3 && (
                  <div className="onboarding-wizard-step-content">
                    <h3>Team size</h3>
                    <p className="onboarding-wizard-hint">Add at least one row with guest count and event type.</p>
                    <div className="onboarding-wizard-table-scroll">
                      <table className="onboarding-wizard-pricing-table onboarding-wizard-team-size-table">
                        <thead>
                          <tr>
                            <th>Guest count</th>
                            <th>Event type</th>
                            <th>Photographer</th>
                            <th>Cinematographer</th>
                            <th>Drone</th>
                            <th>Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {teamSizeRows.map((row, i) => (
                            <tr key={i}>
                              <td>
                                <input
                                  className="onboarding-wizard-table-input"
                                  value={row.guestCount}
                                  onChange={(e) => {
                                    const next = [...teamSizeRows];
                                    next[i] = { ...next[i], guestCount: e.target.value };
                                    setTeamSizeRows(next);
                                  }}
                                />
                              </td>
                              <td>
                                <input
                                  className="onboarding-wizard-table-input"
                                  value={row.eventType}
                                  onChange={(e) => {
                                    const next = [...teamSizeRows];
                                    next[i] = { ...next[i], eventType: e.target.value };
                                    setTeamSizeRows(next);
                                  }}
                                />
                              </td>
                              <td>
                                <input
                                  className="onboarding-wizard-table-input"
                                  value={row.photographer ?? ''}
                                  onChange={(e) => {
                                    const next = [...teamSizeRows];
                                    next[i] = { ...next[i], photographer: e.target.value };
                                    setTeamSizeRows(next);
                                  }}
                                />
                              </td>
                              <td>
                                <input
                                  className="onboarding-wizard-table-input"
                                  value={row.cinematographer ?? ''}
                                  onChange={(e) => {
                                    const next = [...teamSizeRows];
                                    next[i] = { ...next[i], cinematographer: e.target.value };
                                    setTeamSizeRows(next);
                                  }}
                                />
                              </td>
                              <td>
                                <input
                                  className="onboarding-wizard-table-input"
                                  value={row.drone ?? ''}
                                  onChange={(e) => {
                                    const next = [...teamSizeRows];
                                    next[i] = { ...next[i], drone: e.target.value };
                                    setTeamSizeRows(next);
                                  }}
                                />
                              </td>
                              <td>
                                <input
                                  className="onboarding-wizard-table-input"
                                  value={row.notes ?? ''}
                                  onChange={(e) => {
                                    const next = [...teamSizeRows];
                                    next[i] = { ...next[i], notes: e.target.value };
                                    setTeamSizeRows(next);
                                  }}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="onboarding-wizard-actions" style={{ justifyContent: 'flex-start', marginTop: 12 }}>
                      <button
                        type="button"
                        className="onboarding-wizard-next"
                        onClick={() => setTeamSizeRows((prev) => [...prev, { guestCount: '', eventType: '', photographer: '', cinematographer: '', drone: '', notes: '' }])}
                        disabled={saving}
                      >
                        + Add row
                      </button>
                    </div>
                  </div>
                )}

                {currentStep === 4 && (
                  <div className="onboarding-wizard-step-content">
                    <h3>Vendor data</h3>
                    <label>Master data link</label>
                    <input
                      type="url"
                      value={vendorMasterDataUrl}
                      onChange={(e) => setVendorMasterDataUrl(e.target.value)}
                      placeholder="https://..."
                    />
                    <label>Calendar sheet link</label>
                    <input
                      type="url"
                      value={calendarSheetUrl}
                      onChange={(e) => setCalendarSheetUrl(e.target.value)}
                      placeholder="https://..."
                    />
                    <p className="onboarding-wizard-hint">Add at least one link to complete this section.</p>
                  </div>
                )}

                {currentStep === 5 && (
                  <div className="onboarding-wizard-step-content">
                    <h3>Client data</h3>
                    <label>Quote format PDF</label>
                    {quoteFormatUrl ? (
                      <div>
                        <a href={quoteFormatUrl} target="_blank" rel="noreferrer">View quote format</a>
                        <input type="file" accept=".pdf" onChange={(e) => e.target.files?.[0] && setQuoteFormatFile(e.target.files[0])} />
                      </div>
                    ) : (
                      <input type="file" accept=".pdf" onChange={(e) => e.target.files?.[0] && setQuoteFormatFile(e.target.files[0])} />
                    )}
                    <label>Client contract format PDF</label>
                    {contractFormatUrl ? (
                      <div>
                        <a href={contractFormatUrl} target="_blank" rel="noreferrer">View contract format</a>
                        <input type="file" accept=".pdf" onChange={(e) => e.target.files?.[0] && setContractFormatFile(e.target.files[0])} />
                      </div>
                    ) : (
                      <input type="file" accept=".pdf" onChange={(e) => e.target.files?.[0] && setContractFormatFile(e.target.files[0])} />
                    )}
                    <p className="onboarding-wizard-hint">Upload both PDFs to complete this section.</p>
                  </div>
                )}

                {currentStep === 6 && (
                  <div className="onboarding-wizard-step-content">
                    <h3>Additional info</h3>
                    <div className="onboarding-wizard-fields-grid">
                      <div className="onboarding-wizard-field">
                        <label>Starting price for 2 day wedding</label>
                        <input value={additionalStartingPriceTwoDayWedding} onChange={(e) => setAdditionalStartingPriceTwoDayWedding(e.target.value)} />
                      </div>
                      <div className="onboarding-wizard-field">
                        <label>Wedding take per day</label>
                        <input value={additionalWeddingPerDay} onChange={(e) => setAdditionalWeddingPerDay(e.target.value)} />
                      </div>
                      <div className="onboarding-wizard-field">
                        <label>Turnaround time for edited photos / videos</label>
                        <input value={additionalTurnaroundTime} onChange={(e) => setAdditionalTurnaroundTime(e.target.value)} />
                      </div>
                      <div className="onboarding-wizard-field">
                        <label>Specialize in photography style</label>
                        <input value={additionalPhotographyStyle} onChange={(e) => setAdditionalPhotographyStyle(e.target.value)} />
                      </div>
                      <div className="onboarding-wizard-field">
                        <label>Charges for travel and accommodation separate</label>
                        <select value={additionalTravelAccommodationCharges} onChange={(e) => setAdditionalTravelAccommodationCharges(e.target.value as 'yes' | 'no' | '')}>
                          <option value="">Select option</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      </div>
                      <div className="onboarding-wizard-field">
                        <label>Vendor contract (PDF)</label>
                        {additionalVendorContractUrl ? (
                          <div>
                            <a href={additionalVendorContractUrl} target="_blank" rel="noreferrer">View vendor contract</a>
                          </div>
                        ) : null}
                        <input type="file" accept=".pdf" onChange={(e) => setAdditionalContractFile(e.target.files?.[0] ?? null)} />
                      </div>
                      <div className="onboarding-wizard-field">
                        <label>Vendor logo</label>
                        {additionalVendorLogoUrl ? (
                          <div>
                            <a href={additionalVendorLogoUrl} target="_blank" rel="noreferrer">View vendor logo</a>
                          </div>
                        ) : null}
                        <input
                          type="file"
                          accept=".pdf,image/*"
                          onChange={(e) => setAdditionalLogoFile(e.target.files?.[0] ?? null)}
                        />
                      </div>
                    </div>

                    <p className="onboarding-wizard-hint">Save to complete the additional info section.</p>
                  </div>
                )}

                {currentStep === 7 && (
                  <div className="onboarding-wizard-step-content">
                    <h3>Team members</h3>
                    <div className="onboarding-wizard-add-member">
                      <input value={newMemberName} onChange={(e) => setNewMemberName(e.target.value)} placeholder="Name" />
                      <input value={newMemberDesignation} onChange={(e) => setNewMemberDesignation(e.target.value)} placeholder="Designation" />
                      <input value={newMemberInstagram} onChange={(e) => setNewMemberInstagram(e.target.value)} placeholder="Instagram ID" />
                      <button type="button" className="onboarding-wizard-add-btn" onClick={addTeamMember}>Add member</button>
                    </div>
                    <ul className="onboarding-wizard-team-list">
                      {teamMembers.map((m, i) => (
                        <li key={i} className="onboarding-wizard-team-item">
                          <span className="onboarding-wizard-team-name">{m.name}</span>
                          {m.designation && <span className="onboarding-wizard-team-meta">{m.designation}</span>}
                          {m.instagramId && <span className="onboarding-wizard-team-meta">@{m.instagramId}</span>}
                        </li>
                      ))}
                    </ul>
                    <p className="onboarding-wizard-hint">Add at least one team member to complete this section.</p>
                  </div>
                )}

            <div className="onboarding-wizard-actions">
              <button type="button" className="onboarding-wizard-skip" onClick={handleSkip}>
                {currentStep < STEPS.length - 1 ? 'Skip' : 'Close'}
              </button>
              <button type="submit" className="onboarding-wizard-next" disabled={saving}>
                {saving ? 'Saving…' : currentStep < STEPS.length - 1 ? 'Save & next' : 'Save'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
