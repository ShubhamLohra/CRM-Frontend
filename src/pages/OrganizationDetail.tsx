import { useEffect, useMemo, useState, useRef } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { organizationsApi } from '../services/organizations';
import type {
  Organization,
  OrganizationProgress,
  OrganizationActivationProgress,
  OrganizationWithDetailsResponse,
  OrganizationEventPricingRow,
  OrganizationCategory,
  OrganizationOwner,
  OrganizationTeamMember,
  TeamSizeRow as ApiTeamSizeRow,
  AdditionalCustomField as ApiAdditionalCustomField,
  AdditionalInfoSaveRequest,
} from '../types/organization';
import CityAutocomplete from '../components/CityAutocomplete';
import Loader from '../components/Loader';
import OrganizationOnboardingWizard from '../components/OrganizationOnboardingWizard';
import OrganizationActivationDialog from '../components/OrganizationActivationDialog';
import './OrganizationDetail.css';

type ArtistLevel = 'primary' | 'senior' | 'junior';
type PricingSession = 'current' | 'upcoming';
type SectionKey =
  | 'summary'
  | 'details'
  | 'asset'
  | 'about'
  | 'pricing'
  | 'teamSize'
  | 'vendor'
  | 'client'
  | 'additional'
  | 'teamMembers';

type TeamSizeRow = {
  guestCount: string;
  eventType: string;
  photographer: string;
  cinematographer: string;
  drone: string;
  notes: string;
};

type AdditionalCustomFieldType = 'number' | 'text' | 'mixed';

interface AdditionalCustomField {
  id: number;
  label: string;
  type: AdditionalCustomFieldType;
  value: string;
}

const DEFAULT_EVENT_ROWS: OrganizationEventPricingRow[] = [
  { code: 'Roka', label: 'Roka' },
  { code: 'Mehendi', label: 'Mehendi' },
  { code: 'Haldi', label: 'Haldi' },
  { code: 'Wedding', label: 'Wedding' },
  { code: 'Reception', label: 'Reception' },
];

const PHOTOGRAPHY_DEFAULT_RESOURCES: OrganizationEventPricingRow[] = [
  { code: 'Candid Photographer', label: 'Candid Photographer' },
  { code: 'Cinematographer', label: 'Cinematographer' },
  { code: 'Traditional Photographer', label: 'Traditional Photographer' },
  { code: 'Traditional Videographer', label: 'Traditional Videographer' },
  { code: 'Drone', label: 'Drone' },
  { code: 'Album', label: 'Album' },
  { code: 'Same Day Edit', label: 'Same Day Edit' },
];

const DEFAULT_TEAM_SIZE_ROWS: TeamSizeRow[] = [
  { guestCount: '0-100', eventType: 'Small Events', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: '0-100', eventType: 'Wedding & Engagement', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: '100-200', eventType: 'All', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: '200-300', eventType: 'All', photographer: '', cinematographer: '', drone: '', notes: '' },
  { guestCount: 'More than 300', eventType: 'All', photographer: '', cinematographer: '', drone: '', notes: '' },
];

interface OrganizationDetailFormState {
  vendorName: string;
  personalPhone: string;
  instagramId: string;
  instagramPassword: string;
  orgManagerName: string;
  studioOrOffice: string;
  baseLocation: string;
  category: string;
  teamSize: string;
  operationalNumber: string;
  email: string;
  onboardingDate: string;
  onboardingFee: string;
  assetPhoneModel: string;
  assetSimCard: string;
  assetIssuedOn: string;
  assetPhoneIssuedBy: string;
  assetSimIssuedBy: string;
  about: string;
  // Two separate price tables: current (Jan–Sep) and upcoming (Oct–next Sep).
  eventPricingCurrent: OrganizationEventPricingRow[];
  eventPricingUpcoming: OrganizationEventPricingRow[];
  vendorMasterDataUrl: string;
  calendarSheetUrl: string;
  quoteFormatUrl: string;
  contractFormatUrl: string;
  teamMembers: OrganizationTeamMember[];
  // Additional info section fields
  additionalStartingPriceTwoDayWedding: string;
  additionalWeddingPerDay: string;
  additionalTurnaroundTime: string;
  additionalPhotographyStyle: string;
  additionalTravelAccommodationCharges: string;
  additionalVendorContractUrl: string;
  additionalVendorLogoUrl: string;
}

export default function OrganizationDetail() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<OrganizationProgress | null>(null);
  const [activationProgress, setActivationProgress] = useState<OrganizationActivationProgress | null>(null);
  const [onboardingWizardOpen, setOnboardingWizardOpen] = useState(false);
  const [activationDialogOpen, setActivationDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingSection, setSavingSection] = useState<SectionKey | 'all' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: 'Saved',
    message: 'Changes were saved successfully.',
  });
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [form, setForm] = useState<OrganizationDetailFormState | null>(null);
  const [originalForm, setOriginalForm] = useState<OrganizationDetailFormState | null>(null);
  const [vendorsCount, setVendorsCount] = useState<number | null>(null);
  const [vendorId, setVendorId] = useState<number | null>(null);
  const [assetId, setAssetId] = useState<number | null>(null);
  const [ownerOptions, setOwnerOptions] = useState<OrganizationOwner[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<OrganizationCategory[]>([]);
  const [selectedOwnerId, setSelectedOwnerId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Record<SectionKey, boolean>>({
    summary: false,
    details: false,
    asset: false,
    about: false,
    pricing: false,
    teamSize: false,
    vendor: false,
    client: false,
    additional: false,
    teamMembers: false,
  });
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [detailsExpanded, setDetailsExpanded] = useState(true);
  const [assetExpanded, setAssetExpanded] = useState(true);
  const [aboutExpanded, setAboutExpanded] = useState(true);
  const [eventsExpanded, setEventsExpanded] = useState(true);
  const [vendorExpanded, setVendorExpanded] = useState(true);
  const [clientExpanded, setClientExpanded] = useState(true);
  const [additionalExpanded, setAdditionalExpanded] = useState(false);
  const [teamSizeExpanded, setTeamSizeExpanded] = useState(true);
  const [teamSizeRows, setTeamSizeRows] = useState<TeamSizeRow[]>(DEFAULT_TEAM_SIZE_ROWS);
  const [originalTeamSizeRows, setOriginalTeamSizeRows] = useState<TeamSizeRow[]>(DEFAULT_TEAM_SIZE_ROWS);
  const [additionalCustomFields, setAdditionalCustomFields] = useState<AdditionalCustomField[]>([]);
  const [originalAdditionalCustomFields, setOriginalAdditionalCustomFields] = useState<AdditionalCustomField[]>([]);
  const [isAddAdditionalFieldOpen, setIsAddAdditionalFieldOpen] = useState(false);
  const [newAdditionalFieldName, setNewAdditionalFieldName] = useState('');
  const [newAdditionalFieldType, setNewAdditionalFieldType] =
    useState<AdditionalCustomFieldType>('text');
  const [isAddTeamSizeRowOpen, setIsAddTeamSizeRowOpen] = useState(false);
  const [newTeamSizeGuestCount, setNewTeamSizeGuestCount] = useState('');
  const [newTeamSizeEventType, setNewTeamSizeEventType] = useState('');
  const [activePricingSession, setActivePricingSession] = useState<PricingSession>('current');
  const [activeArtist, setActiveArtist] = useState<ArtistLevel>('primary');
  const [isAddEventOpen, setIsAddEventOpen] = useState(false);
  const [newEventName, setNewEventName] = useState('');
  const [openEventMenuIndex, setOpenEventMenuIndex] = useState<number | null>(null);
  const aboutTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [teamMembersExpanded, setTeamMembersExpanded] = useState(false);
  const [isAddMemberOpen, setIsAddMemberOpen] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberDesignation, setNewMemberDesignation] = useState('');
  const [newMemberInstagram, setNewMemberInstagram] = useState('');

  const activationSummary = useMemo(() => {
    const checklistValues = activationProgress?.checklist
      ? Object.values(activationProgress.checklist)
      : [];
    const totalFromChecklist = checklistValues.length || 17;
    const completedFromChecklist = checklistValues.filter(Boolean).length;
    const total = activationProgress?.totalCount || totalFromChecklist;
    const completed =
      checklistValues.length > 0
        ? completedFromChecklist
        : activationProgress?.completedCount != null
          ? activationProgress.completedCount
          : 0;
    const percent = total > 0 ? (completed / total) * 100 : 0;
    return { completed, total, percent };
  }, [activationProgress]);

  const requiredActivationChecklistComplete = useMemo(() => {
    const c = activationProgress?.checklist;
    if (!c) return false;
    return (
      c.vendorContract &&
      c.onboardingFeeReceived &&
      c.gmailAndLoginCredentials &&
      c.phoneAndSimIssued
    );
  }, [activationProgress]);

  // Close the event actions menu when clicking anywhere else on the page
  useEffect(() => {
    if (openEventMenuIndex === null) return;
    const handleClick = () => {
      setOpenEventMenuIndex(null);
    };
    document.addEventListener('click', handleClick);
    return () => {
      document.removeEventListener('click', handleClick);
    };
  }, [openEventMenuIndex]);

  const orgId = useMemo(() => {
    if (!id) return null;
    const numeric = Number(id);
    return Number.isNaN(numeric) ? null : numeric;
  }, [id]);

  useEffect(() => {
    if (!confirm.open) return;
    const t = window.setTimeout(() => setConfirm((prev) => ({ ...prev, open: false })), 2200);
    return () => window.clearTimeout(t);
  }, [confirm.open]);

  useEffect(() => {
    const loadLookups = async () => {
      const [owners, categories] = await Promise.all([
        organizationsApi.listOwners().catch(() => [] as OrganizationOwner[]),
        organizationsApi.listCategories().catch(() => [] as OrganizationCategory[]),
      ]);
      setOwnerOptions(Array.isArray(owners) ? owners : []);
      setCategoryOptions(Array.isArray(categories) ? categories : []);
    };
    void loadLookups();
  }, []);

  useEffect(() => {
    if (!organization) return;
    setSelectedOwnerId(organization.owner?.id ?? null);
  }, [organization]);

  useEffect(() => {
    if (!orgId) {
      setError('Invalid organization id.');
      setLoading(false);
      return;
    }

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [data, clientData, progressData, activationData, activationInstagram] = await Promise.all([
          organizationsApi.getWithDetails(orgId),
          organizationsApi.getClientData(orgId).catch(() => null),
          organizationsApi.getProgress(orgId).catch(() => null),
          organizationsApi.getActivationChecklist(orgId).catch(() => null),
          organizationsApi.getActivationChecklistInstagramFields(orgId).catch(() => null),
        ]);
        setProgress(progressData);
        setActivationProgress(activationData);
        setOrganization(data.organization);
        let nextForm = mapResponseToForm(data);
        if (activationInstagram?.instagramId != null) {
          nextForm = {
            ...nextForm,
            instagramId: activationInstagram.instagramId,
          };
        }
        if (activationInstagram?.instagramPassword != null) {
          nextForm = {
            ...nextForm,
            instagramPassword: activationInstagram.instagramPassword,
          };
        }
        if (clientData) {
          nextForm = {
            ...nextForm,
            quoteFormatUrl: clientData.quoteFormatUrl ?? '',
            contractFormatUrl: clientData.clientContractFormatUrl ?? '',
          };
        }
        const vid = data.vendorId != null ? Number(data.vendorId) : null;
        setVendorsCount(data.vendorsCount != null ? Number(data.vendorsCount) : null);
        setVendorId(vid);
        setSelectedOwnerId(data.organization.owner?.id ?? null);

        if (vid) {
          try {
            const [assets, teamMembers, vendorData, teamSizeData, additionalInfoData] = await Promise.all([
              organizationsApi.listVendorAssets(orgId, vid),
              organizationsApi.listTeamMembers(orgId, vid).catch(() => []),
              organizationsApi.getVendorData(orgId, vid).catch(() => null),
              organizationsApi.getTeamSizeRows(orgId, vid).catch(() => ({ rows: [] })),
              organizationsApi.getAdditionalInfo(orgId, vid).catch(() => null),
            ]);
            const asset = assets[0] ?? null;
            if (asset) {
              setAssetId(asset.id);
              nextForm = {
                ...nextForm,
                assetPhoneModel: asset.phoneModel ?? '',
                assetPhoneIssuedBy: asset.phoneIssuedBy ?? '',
                assetSimCard: asset.simCard ?? '',
                assetSimIssuedBy: asset.simIssuedBy ?? '',
                assetIssuedOn: asset.issuedOn ? (asset.issuedOn.includes('T') ? asset.issuedOn.split('T')[0] : asset.issuedOn) : '',
              };
            } else {
              setAssetId(null);
            }
            nextForm = {
              ...nextForm,
              teamMembers: teamMembers.map((m) => ({
                id: m.id,
                name: m.name,
                designation: m.designation ?? null,
                instagramId: m.instagramId ?? null,
              })),
            };
            if (vendorData) {
              nextForm = {
                ...nextForm,
                vendorMasterDataUrl: vendorData.masterDataLink ?? '',
                calendarSheetUrl: vendorData.calendarSheetLink ?? '',
              };
            }
            const teamSizeUiRows = (teamSizeData.rows?.length ?? 0) > 0
              ? teamSizeData.rows.map((r: ApiTeamSizeRow) => ({
                  guestCount: r.guestCount ?? '',
                  eventType: r.eventType ?? '',
                  photographer: r.photographer ?? '',
                  cinematographer: r.cinematographer ?? '',
                  drone: r.drone ?? '',
                  notes: r.notes ?? '',
                }))
              : DEFAULT_TEAM_SIZE_ROWS;
            setTeamSizeRows(teamSizeUiRows);
            setOriginalTeamSizeRows(teamSizeUiRows);
            if (additionalInfoData) {
              nextForm = {
                ...nextForm,
                additionalStartingPriceTwoDayWedding: additionalInfoData.startingPriceTwoDayWedding ?? '',
                additionalWeddingPerDay: additionalInfoData.weddingPerDay ?? '',
                additionalTurnaroundTime: additionalInfoData.turnaroundTime ?? '',
                additionalPhotographyStyle: additionalInfoData.photographyStyle ?? '',
                additionalTravelAccommodationCharges: additionalInfoData.travelAccommodationSeparate ?? '',
                additionalVendorContractUrl: additionalInfoData.vendorContractUrl ?? '',
                additionalVendorLogoUrl: additionalInfoData.vendorLogoUrl ?? '',
              };
              const customFields: AdditionalCustomField[] = (additionalInfoData.customFields ?? []).map(
                (f: ApiAdditionalCustomField) => ({
                  id: f.id,
                  label: f.label,
                  type: f.type as AdditionalCustomFieldType,
                  value: f.value ?? '',
                }),
              );
              setAdditionalCustomFields(customFields);
              setOriginalAdditionalCustomFields(customFields);
            } else {
              setAdditionalCustomFields([]);
              setOriginalAdditionalCustomFields([]);
            }
          } catch {
            setAssetId(null);
          }
        } else {
          setAssetId(null);
          setTeamSizeRows(DEFAULT_TEAM_SIZE_ROWS);
          setOriginalTeamSizeRows(DEFAULT_TEAM_SIZE_ROWS);
          setAdditionalCustomFields([]);
          setOriginalAdditionalCustomFields([]);
        }

        setForm(nextForm);
        setOriginalForm(cloneFormState(nextForm));
        setEditing({
          summary: false,
          details: false,
          asset: false,
          about: false,
          pricing: false,
          teamSize: false,
          vendor: false,
          client: false,
          additional: false,
          teamMembers: false,
        });
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Failed to load organization details.';
        setError(message);
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [orgId]);

  useEffect(() => {
    const state = location.state as { openOnboardingWizard?: boolean } | null;
    const searchParams = new URLSearchParams(location.search);
    const fromState = Boolean(state?.openOnboardingWizard);
    const fromSearch = searchParams.get('openOnboarding') === '1';
    if ((fromState || fromSearch) && orgId) {
      setOnboardingWizardOpen(true);
      navigate({ pathname: location.pathname, search: '' }, { replace: true, state: {} });
    }
  }, [location.state, location.search, location.pathname, orgId, navigate]);

  const handleFieldChange = (field: keyof OrganizationDetailFormState, value: string) => {
    if (!form) return;
    setForm({ ...form, [field]: value });
  };

  const handleOwnerChange = (nextValue: string) => {
    const nextId = nextValue ? Number(nextValue) : null;
    setSelectedOwnerId(Number.isNaN(Number(nextValue)) ? null : nextId);
    if (!form) return;
    const owner = ownerOptions.find((o) => o.id === nextId);
    if (owner) {
      setForm({
        ...form,
        orgManagerName: owner.displayName || `${owner.firstName} ${owner.lastName}`.trim(),
      });
    } else {
      setForm({ ...form, orgManagerName: '' });
    }
  };

  const handleArtistPricingChange = (
    index: number,
    field:
      | 'basePrice'
      | 'destinationPrice'
      | 'additionalMakeupPrice'
      | 'availabilityAtStudio'
      | 'policyNotes',
    rawValue: string,
  ) => {
    const artistKey = activeArtist;
    const session = activePricingSession;

    setForm((prev) => {
      if (!prev) return prev;
      const source = session === 'current' ? prev.eventPricingCurrent : prev.eventPricingUpcoming;
      const updated = [...source];
      const currentRow = updated[index];
      if (!currentRow) return prev;

      const existing = (currentRow[artistKey] ?? {}) as any;

      let nextValue: any;
      if (field === 'availabilityAtStudio' || field === 'policyNotes') {
        nextValue = rawValue;
      } else {
        nextValue = parseAmountInput(rawValue);
      }

      updated[index] = {
        ...currentRow,
        [artistKey]: {
          ...existing,
          [field]: nextValue,
          currency: existing.currency ?? 'INR',
        },
      };

      if (session === 'current') {
        return { ...prev, eventPricingCurrent: updated };
      }
      return { ...prev, eventPricingUpcoming: updated };
    });
  };

  const handleAddEventRow = () => {
    setNewEventName('');
    setIsAddEventOpen(true);
  };

  const handleConfirmAddEvent = async () => {
    const trimmed = newEventName.trim();
    if (!trimmed) {
      setIsAddEventOpen(false);
      return;
    }
    const newRow: OrganizationEventPricingRow = {
      code: trimmed,
      label: trimmed,
      primary: null,
      senior: null,
      junior: null,
    };
    const session = activePricingSession;
    if (!form || !orgId) {
      setIsAddEventOpen(false);
      return;
    }
    const nextCurrent =
      session === 'current' ? [...form.eventPricingCurrent, newRow] : form.eventPricingCurrent;
    const nextUpcoming =
      session === 'upcoming' ? [...form.eventPricingUpcoming, newRow] : form.eventPricingUpcoming;

    setForm((prev) => {
      if (!prev) return prev;
      if (session === 'current') {
        return { ...prev, eventPricingCurrent: nextCurrent };
      }
      return { ...prev, eventPricingUpcoming: nextUpcoming };
    });
    setIsAddEventOpen(false);

    // Persist immediately to backend so the event survives on refresh (even without pricing)
    try {
      let effectiveVendorId = vendorId;
      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {});
        effectiveVendorId = created.id;
        setVendorId(created.id);
        setVendorsCount(1);
      }
      const categoryCode = (organization?.category ?? form.category ?? '').toUpperCase();
      const isMakeup = categoryCode === 'MAKEUP';
      const payload = buildEventPricingPayload(nextCurrent, nextUpcoming, isMakeup);
      await organizationsApi.saveEventPricing(orgId, effectiveVendorId, payload);
      setOriginalForm(
        cloneFormState({ ...form, eventPricingCurrent: nextCurrent, eventPricingUpcoming: nextUpcoming }),
      );
    } catch (err: any) {
      const message =
        err?.response?.data?.message || err?.message || 'Failed to save event. Please try again.';
      setError(message);
    }
  };

  const handleDeleteEventRow = (index: number) => {
    const session = activePricingSession;
    setForm((prev) => {
      if (!prev) return prev;
      if (session === 'current') {
        const next = prev.eventPricingCurrent.filter((_, i) => i !== index);
        return { ...prev, eventPricingCurrent: next };
      }
      const next = prev.eventPricingUpcoming.filter((_, i) => i !== index);
      return { ...prev, eventPricingUpcoming: next };
    });
    setOpenEventMenuIndex(null);
  };

  const handlePhotographyRowChange = (
    index: number,
    field: 'resource' | 'cost' | 'policyNotes',
    rawValue: string,
  ) => {
    setForm((prev) => {
      if (!prev) return prev;
      const updated = [...prev.eventPricingCurrent];
      const currentRow = updated[index] ?? {
        code: '',
        label: '',
        primary: null,
        senior: null,
        junior: null,
      };

      if (field === 'resource') {
        const name = rawValue;
        updated[index] = {
          ...currentRow,
          code: name,
          label: name,
        };
      } else {
        const existingPrimary = (currentRow.primary ?? {}) as any;
        if (field === 'cost') {
          const cost = parseAmountInput(rawValue);
          updated[index] = {
            ...currentRow,
            primary: {
              ...existingPrimary,
              basePrice: cost,
              currency: existingPrimary.currency ?? 'INR',
            },
          };
        } else {
          updated[index] = {
            ...currentRow,
            primary: {
              ...existingPrimary,
              policyNotes: rawValue,
              currency: existingPrimary.currency ?? 'INR',
            },
          };
        }
      }

      return { ...prev, eventPricingCurrent: updated };
    });
  };

  const handleBaseLocationSelect = (city: string) => {
    if (!form) return;
    const current = (form.baseLocation || '').trim();
    const parts = current
      ? current.split('/').map((p) => p.trim().toLowerCase()).filter(Boolean)
      : [];
    const cityKey = city.trim().toLowerCase();
    if (parts.includes(cityKey)) {
      // already present, don't duplicate
      return;
    }
    const next = current ? `${current} / ${city}` : city;
    setForm({ ...form, baseLocation: next });
  };

  const handleAddMemberRow = () => {
    setNewMemberName('');
    setNewMemberDesignation('');
    setNewMemberInstagram('');
    setIsAddMemberOpen(true);
  };

  const handleConfirmAddMember = () => {
    if (!form) return;
    const name = newMemberName.trim();
    if (!name) {
      setIsAddMemberOpen(false);
      return;
    }
    const member: OrganizationTeamMember = {
      name,
      designation: newMemberDesignation.trim() || null,
      instagramId: newMemberInstagram.trim() || null,
    };
    setForm({ ...form, teamMembers: [...form.teamMembers, member] });
    setIsAddMemberOpen(false);
  };

  const handleDeleteMemberRow = (index: number) => {
    if (!form) return;
    const next = form.teamMembers.filter((_, i) => i !== index);
    setForm({ ...form, teamMembers: next });
  };

  const handleSave = async () => {
    if (!form || !orgId) return;
    setSaving(true);
    setSavingSection('all');
    setError(null);
    setSaveMessage(null);
    try {
      // Update organization core fields (category / owner) if changed.
      if (organization) {
        const nextCategory = (form.category || '').trim();
        const currentCategory = (organization.category ?? '').trim();
        const nextOwnerId = selectedOwnerId ?? null;
        const currentOwnerId = organization.owner?.id ?? null;

        if ((nextCategory && nextCategory !== currentCategory) || nextOwnerId !== currentOwnerId) {
          const updatedOrg = await organizationsApi.update(orgId, {
            name: organization.name,
            category: nextCategory || (organization.category ?? ''),
            ownerId: nextOwnerId,
            address: organization.address ?? null,
            googleCalendarId: organization.googleCalendarId ?? null,
          });
          setOrganization(updatedOrg);
        }
      }

      const payload = buildVendorUpdatePayload(form);
      let effectiveVendorId = vendorId;

      if (!effectiveVendorId) {
        const created = await organizationsApi.createVendor(orgId, {
          about: payload.about ?? undefined,
          contactNumber: payload.contactNumber ?? undefined,
          officeStudioLocation: payload.officeStudioLocation ?? undefined,
          baseLocation: payload.baseLocation ?? undefined,
          officialNumber: payload.officialNumber ?? undefined,
          emailId: payload.emailId ?? undefined,
          onboardingDate: payload.onboardingDate ?? undefined,
          teamSize: payload.teamSize ?? undefined,
          onboardingFee: payload.onboardingFee ?? undefined,
          vendorName: payload.vendorName ?? undefined,
          username: payload.username ?? undefined,
        });
        effectiveVendorId = created.id;
      } else {
        await organizationsApi.updateVendorDetails(orgId, effectiveVendorId, payload);
      }

      const activationPatchPayload: { instagramId?: string | null; instagramPassword?: string | null } = {};
      const trimmedInstagramId = form.instagramId.trim();
      const trimmedInstagramPassword = form.instagramPassword.trim();
      if (trimmedInstagramId) activationPatchPayload.instagramId = trimmedInstagramId;
      if (trimmedInstagramPassword) activationPatchPayload.instagramPassword = trimmedInstagramPassword;
      if (Object.keys(activationPatchPayload).length > 0) {
        await organizationsApi.patchActivationChecklistInstagramFields(orgId, activationPatchPayload);
      }

      const categoryCode = (organization?.category ?? form.category ?? '').toUpperCase();
      const isMakeup = categoryCode === 'MAKEUP';
      const eventPricingPayload = buildEventPricingPayload(
        form.eventPricingCurrent,
        form.eventPricingUpcoming,
        isMakeup,
      );
      await organizationsApi.saveEventPricing(orgId, effectiveVendorId, eventPricingPayload);

      // Reload to reflect server state
      const refreshed = await organizationsApi.getWithDetails(orgId);
      const nextForm = mapResponseToForm(refreshed);
      const refreshedVendorId = refreshed.vendorId != null ? Number(refreshed.vendorId) : null;
      try {
        const [teamMembers, vendorData, clientData, assets, activationInstagramData] = await Promise.all([
          refreshedVendorId
            ? organizationsApi.listTeamMembers(orgId, refreshedVendorId)
            : Promise.resolve([]),
          refreshedVendorId
            ? organizationsApi.getVendorData(orgId, refreshedVendorId).catch(() => null)
            : Promise.resolve(null),
          organizationsApi.getClientData(orgId).catch(() => null),
          refreshedVendorId
            ? organizationsApi.listVendorAssets(orgId, refreshedVendorId).catch(() => [])
            : Promise.resolve([]),
          organizationsApi.getActivationChecklistInstagramFields(orgId).catch(() => null),
        ]);
        if (refreshedVendorId) {
          nextForm.teamMembers = teamMembers.map((m) => ({
            id: m.id,
            name: m.name,
            designation: m.designation ?? null,
            instagramId: m.instagramId ?? null,
          }));
          if (vendorData) {
            nextForm.vendorMasterDataUrl = vendorData.masterDataLink ?? '';
            nextForm.calendarSheetUrl = vendorData.calendarSheetLink ?? '';
          }
          const asset = assets[0] ?? null;
          if (asset) {
            setAssetId(asset.id);
            nextForm.assetPhoneModel = asset.phoneModel ?? '';
            nextForm.assetPhoneIssuedBy = asset.phoneIssuedBy ?? '';
            nextForm.assetSimCard = asset.simCard ?? '';
            nextForm.assetSimIssuedBy = asset.simIssuedBy ?? '';
            nextForm.assetIssuedOn = asset.issuedOn ? (asset.issuedOn.includes('T') ? asset.issuedOn.split('T')[0] : asset.issuedOn) : '';
          } else {
            setAssetId(null);
          }
        }
        if (clientData) {
          nextForm.quoteFormatUrl = clientData.quoteFormatUrl ?? '';
          nextForm.contractFormatUrl = clientData.clientContractFormatUrl ?? '';
        }
        if (activationInstagramData?.instagramId != null) {
          nextForm.instagramId = activationInstagramData.instagramId;
        }
        if (activationInstagramData?.instagramPassword != null) {
          nextForm.instagramPassword = activationInstagramData.instagramPassword;
        } else {
          // Some backends intentionally omit password in GET response.
          // Keep the just-entered value in-session so it does not appear lost after save.
          nextForm.instagramPassword = form.instagramPassword;
        }
      } catch {
        // Keep defaults if API fails
      }
      setOrganization(refreshed.organization);
      setForm(nextForm);
      setOriginalForm(cloneFormState(nextForm));
      setVendorsCount(refreshed.vendorsCount != null ? Number(refreshed.vendorsCount) : null);
      setVendorId(refreshedVendorId);
      const prog = await organizationsApi.getProgress(orgId).catch(() => null);
      if (prog) setProgress(prog);
      setSaveMessage('Vendor details saved.');
      setConfirm({ open: true, title: 'Saved', message: 'Vendor details were saved successfully.' });
      setEditing({
        summary: false,
        details: false,
        asset: false,
        about: false,
        pricing: false,
        teamSize: false,
        vendor: false,
        client: false,
        additional: false,
        teamMembers: false,
      });
    } catch (err: any) {
      const message =
        err?.response?.data?.message ||
        (err?.response?.status === 404
          ? 'Save API for organization details is not available yet. Please share the backend spec document with your backend developer.'
          : err?.message) ||
        'Failed to save organization details.';
      setError(message);
    } finally {
      setSaving(false);
      setSavingSection(null);
    }
  };

  const applySectionPatch = (section: SectionKey, source: OrganizationDetailFormState) => {
    const patch = pickSectionFormPatch(section, source);
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const handleCancelSection = (section: SectionKey) => {
    if (!originalForm) return;
    applySectionPatch(section, cloneFormState(originalForm));
    if (section === 'teamSize') {
      setTeamSizeRows([...originalTeamSizeRows]);
    }
    if (section === 'additional') {
      setAdditionalCustomFields([...originalAdditionalCustomFields]);
    }
    if (section === 'summary' || section === 'details') {
      setSelectedOwnerId(organization?.owner?.id ?? null);
    }
    setEditing((prev) => ({ ...prev, [section]: false }));
    setOpenEventMenuIndex(null);
    setIsAddEventOpen(false);
    setIsAddMemberOpen(false);
    setNewEventName('');
    setNewMemberName('');
    setNewMemberDesignation('');
    setNewMemberInstagram('');
  };

  const handleSaveSection = async (section: SectionKey) => {
    if (!form || !orgId) return;
    setSaving(true);
    setSavingSection(section);
    setError(null);
    setSaveMessage(null);
    try {
      // SUMMARY / DETAILS can update organization core fields (category / owner).
      if (section === 'summary' || section === 'details') {
        if (organization) {
          const nextCategory = (form.category || '').trim();
          const currentCategory = (organization.category ?? '').trim();
          const nextOwnerId = selectedOwnerId ?? null;
          const currentOwnerId = organization.owner?.id ?? null;

          if ((nextCategory && nextCategory !== currentCategory) || nextOwnerId !== currentOwnerId) {
            const updatedOrg = await organizationsApi.update(orgId, {
              name: organization.name,
              category: nextCategory || (organization.category ?? ''),
              ownerId: nextOwnerId,
              address: organization.address ?? null,
              googleCalendarId: organization.googleCalendarId ?? null,
            });
            setOrganization(updatedOrg);
          }
        }
      }

      if (section === 'summary' || section === 'details') {
        if (!vendorId) {
          setError('No vendor record found to update.');
          return;
        }
        await organizationsApi.updateVendorDetails(orgId, vendorId, buildVendorUpdatePayload(form));
        let nextSummaryDetailsForm = form;
        if (section === 'details') {
          const patchPayload: { instagramId?: string | null; instagramPassword?: string | null } = {};
          const trimmedInstagramId = form.instagramId.trim();
          const trimmedInstagramPassword = form.instagramPassword.trim();
          if (trimmedInstagramId) patchPayload.instagramId = trimmedInstagramId;
          if (trimmedInstagramPassword) patchPayload.instagramPassword = trimmedInstagramPassword;
          if (Object.keys(patchPayload).length > 0) {
            const patchedInstagram = await organizationsApi.patchActivationChecklistInstagramFields(orgId, patchPayload);
            nextSummaryDetailsForm = {
              ...nextSummaryDetailsForm,
              instagramId: patchedInstagram.instagramId ?? nextSummaryDetailsForm.instagramId,
              instagramPassword: patchedInstagram.instagramPassword ?? nextSummaryDetailsForm.instagramPassword,
            };
          }
        }
        setForm(nextSummaryDetailsForm);
        setOriginalForm(cloneFormState(nextSummaryDetailsForm));
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Changes were saved successfully.' });
        setEditing((prev) => ({ ...prev, [section]: false }));
      } else if (section === 'asset') {
        let effectiveVendorId = vendorId;
        if (!effectiveVendorId) {
          const created = await organizationsApi.createVendor(orgId, {});
          effectiveVendorId = created.id;
          setVendorId(created.id);
          setVendorsCount(1);
        }
        const assetPayload = buildAssetUpdatePayload(form);
        if (!assetId) {
          const created = await organizationsApi.createVendorAsset(orgId, effectiveVendorId, assetPayload);
          setAssetId(created.id);
        } else {
          await organizationsApi.updateVendorAsset(orgId, effectiveVendorId, assetId, assetPayload);
        }
        const assets = await organizationsApi.listVendorAssets(orgId, effectiveVendorId);
        const asset = assets[0] ?? null;
        if (asset && form) {
          const assetFormPatch = {
            assetPhoneModel: asset.phoneModel ?? '',
            assetPhoneIssuedBy: asset.phoneIssuedBy ?? '',
            assetSimCard: asset.simCard ?? '',
            assetSimIssuedBy: asset.simIssuedBy ?? '',
            assetIssuedOn: asset.issuedOn ? (asset.issuedOn.includes('T') ? asset.issuedOn.split('T')[0] : asset.issuedOn) : '',
          };
          setForm((prev) => (prev ? { ...prev, ...assetFormPatch } : prev));
          setOriginalForm((prev) => (prev ? { ...prev, ...assetFormPatch } : prev));
        }
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Asset details were saved successfully.' });
        setEditing((prev) => ({ ...prev, asset: false }));
      } else if (section === 'pricing') {
        let effectiveVendorId = vendorId;
        if (!effectiveVendorId) {
          const created = await organizationsApi.createVendor(orgId, {});
          effectiveVendorId = created.id;
          setVendorId(created.id);
          setVendorsCount(1);
        }
        if (!effectiveVendorId) {
          setError('No vendor record found to save event pricing.');
          return;
        }
        const categoryCode = (organization?.category ?? form.category ?? '').toUpperCase();
        const isMakeup = categoryCode === 'MAKEUP';
        const payload = buildEventPricingPayload(
          form.eventPricingCurrent,
          form.eventPricingUpcoming,
          isMakeup,
        );
        await organizationsApi.saveEventPricing(orgId, effectiveVendorId, payload);
        setOriginalForm(cloneFormState(form));
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Events pricing was saved successfully.' });
        setEditing((prev) => ({ ...prev, pricing: false }));
      } else if (section === 'about') {
        if (!vendorId) {
          const created = await organizationsApi.createVendor(orgId, {
            about: form.about.trim() || undefined,
          });
          setVendorId(created.id);
          setVendorsCount(1);
        } else {
          await organizationsApi.updateVendorAbout(orgId, vendorId, form.about.trim() || null);
        }
        setOriginalForm(cloneFormState(form));
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'About section was saved successfully.' });
        setEditing((prev) => ({ ...prev, about: false }));
      } else if (section === 'teamSize') {
        let effectiveVendorId = vendorId;
        if (!effectiveVendorId) {
          const created = await organizationsApi.createVendor(orgId, {});
          effectiveVendorId = created.id;
          setVendorId(created.id);
          setVendorsCount(1);
        }
        if (!effectiveVendorId) {
          setError('No vendor record found to save team size.');
          return;
        }
        const apiRows: ApiTeamSizeRow[] = teamSizeRows
          .filter((r) => r.guestCount.trim() && r.eventType.trim())
          .map((r) => ({
            guestCount: r.guestCount.trim(),
            eventType: r.eventType.trim(),
            photographer: r.photographer.trim() || undefined,
            cinematographer: r.cinematographer.trim() || undefined,
            drone: r.drone.trim() || undefined,
            notes: r.notes.trim() || undefined,
          }));
        const { rows } = await organizationsApi.saveTeamSizeRows(orgId, effectiveVendorId, apiRows);
        const savedUiRows = rows.map((r: ApiTeamSizeRow) => ({
          guestCount: r.guestCount ?? '',
          eventType: r.eventType ?? '',
          photographer: r.photographer ?? '',
          cinematographer: r.cinematographer ?? '',
          drone: r.drone ?? '',
          notes: r.notes ?? '',
        }));
        setTeamSizeRows(savedUiRows);
        setOriginalTeamSizeRows(savedUiRows);
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Team size details were saved successfully.' });
        setEditing((prev) => ({ ...prev, teamSize: false }));
      } else if (section === 'teamMembers') {
        let effectiveVendorId = vendorId;
        if (!effectiveVendorId) {
          const created = await organizationsApi.createVendor(orgId, {});
          effectiveVendorId = created.id;
          setVendorId(created.id);
          setVendorsCount(1);
        }
        if (!effectiveVendorId) {
          setError('No vendor record found to save team members.');
          return;
        }
        const original = originalForm?.teamMembers ?? [];
        const current = form.teamMembers;
        const originalById = new Map(original.filter((m) => m.id != null).map((m) => [m.id!, m]));
        const currentById = new Map(current.filter((m) => m.id != null).map((m) => [m.id!, m]));

        for (const member of current) {
          const payload = {
            name: member.name.trim(),
            designation: member.designation?.trim() || null,
            instagramId: member.instagramId?.trim() || null,
          };
          if (member.id != null) {
            const orig = originalById.get(member.id);
            if (
              orig &&
              (orig.name !== payload.name ||
                (orig.designation ?? null) !== payload.designation ||
                (orig.instagramId ?? null) !== payload.instagramId)
            ) {
              await organizationsApi.updateTeamMember(orgId, effectiveVendorId, member.id, payload);
            }
          } else {
            await organizationsApi.createTeamMember(orgId, effectiveVendorId, payload);
          }
        }
        for (const member of original) {
          if (member.id != null && !currentById.has(member.id)) {
            await organizationsApi.deleteTeamMember(orgId, effectiveVendorId, member.id);
          }
        }

        const refreshed = await organizationsApi.listTeamMembers(orgId, effectiveVendorId);
        const nextTeamMembers = refreshed.map((m) => ({
          id: m.id,
          name: m.name,
          designation: m.designation ?? null,
          instagramId: m.instagramId ?? null,
        }));
        setForm((prev) => (prev ? { ...prev, teamMembers: nextTeamMembers } : prev));
        setOriginalForm((prev) =>
          prev ? { ...prev, teamMembers: nextTeamMembers } : prev,
        );
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Team members were saved successfully.' });
        setEditing((prev) => ({ ...prev, teamMembers: false }));
      } else if (section === 'vendor') {
        let effectiveVendorId = vendorId;
        if (!effectiveVendorId) {
          const created = await organizationsApi.createVendor(orgId, {});
          effectiveVendorId = created.id;
          setVendorId(created.id);
          setVendorsCount(1);
        }
        if (!effectiveVendorId) {
          setError('No vendor record found to save vendor data.');
          return;
        }
        await organizationsApi.saveVendorData(orgId, effectiveVendorId, {
          masterDataLink: form.vendorMasterDataUrl.trim() || null,
          calendarSheetLink: form.calendarSheetUrl.trim() || null,
        });
        const refreshed = await organizationsApi.getVendorData(orgId, effectiveVendorId);
        const nextVendorMasterDataUrl = refreshed?.masterDataLink ?? '';
        const nextCalendarSheetUrl = refreshed?.calendarSheetLink ?? '';
        setForm((prev) =>
          prev
            ? {
                ...prev,
                vendorMasterDataUrl: nextVendorMasterDataUrl,
                calendarSheetUrl: nextCalendarSheetUrl,
              }
            : prev,
        );
        setOriginalForm((prev) =>
          prev
            ? {
                ...prev,
                vendorMasterDataUrl: nextVendorMasterDataUrl,
                calendarSheetUrl: nextCalendarSheetUrl,
              }
            : prev,
        );
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Vendor data was saved successfully.' });
        setEditing((prev) => ({ ...prev, vendor: false }));
      } else if (section === 'client') {
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Client data was saved successfully.' });
        setEditing((prev) => ({ ...prev, client: false }));
      } else if (section === 'additional') {
        let effectiveVendorId = vendorId;
        if (!effectiveVendorId) {
          const created = await organizationsApi.createVendor(orgId, {});
          effectiveVendorId = created.id;
          setVendorId(created.id);
          setVendorsCount(1);
        }
        if (!effectiveVendorId) {
          setError('No vendor record found to save additional info.');
          return;
        }
        const travelVal = form.additionalTravelAccommodationCharges.trim().toLowerCase();
        const payload: AdditionalInfoSaveRequest = {
          startingPriceTwoDayWedding: form.additionalStartingPriceTwoDayWedding.trim() || null,
          weddingPerDay: form.additionalWeddingPerDay.trim() || null,
          turnaroundTime: form.additionalTurnaroundTime.trim() || null,
          photographyStyle: form.additionalPhotographyStyle.trim() || null,
          travelAccommodationSeparate: travelVal === 'yes' || travelVal === 'no' ? travelVal : null,
          vendorContractUrl: form.additionalVendorContractUrl.trim() || null,
          vendorLogoUrl: form.additionalVendorLogoUrl.trim() || null,
          customFields: additionalCustomFields
            .filter((f) => f.label.trim())
            .map((f) => ({ label: f.label.trim(), type: f.type, value: f.value ?? '' })),
        };
        const saved = await organizationsApi.saveAdditionalInfo(orgId, effectiveVendorId, payload);
        setForm((prev) =>
          prev
            ? {
                ...prev,
                additionalStartingPriceTwoDayWedding: saved.startingPriceTwoDayWedding ?? '',
                additionalWeddingPerDay: saved.weddingPerDay ?? '',
                additionalTurnaroundTime: saved.turnaroundTime ?? '',
                additionalPhotographyStyle: saved.photographyStyle ?? '',
                additionalTravelAccommodationCharges: saved.travelAccommodationSeparate ?? '',
                additionalVendorContractUrl: saved.vendorContractUrl ?? '',
                additionalVendorLogoUrl: saved.vendorLogoUrl ?? '',
              }
            : prev,
        );
        setOriginalForm((prev) =>
          prev
            ? {
                ...prev,
                additionalStartingPriceTwoDayWedding: saved.startingPriceTwoDayWedding ?? '',
                additionalWeddingPerDay: saved.weddingPerDay ?? '',
                additionalTurnaroundTime: saved.turnaroundTime ?? '',
                additionalPhotographyStyle: saved.photographyStyle ?? '',
                additionalTravelAccommodationCharges: saved.travelAccommodationSeparate ?? '',
                additionalVendorContractUrl: saved.vendorContractUrl ?? '',
                additionalVendorLogoUrl: saved.vendorLogoUrl ?? '',
              }
            : prev,
        );
        const customFields: AdditionalCustomField[] = (saved.customFields ?? []).map((f) => ({
          id: f.id,
          label: f.label,
          type: f.type as AdditionalCustomFieldType,
          value: f.value ?? '',
        }));
        setAdditionalCustomFields(customFields);
        setOriginalAdditionalCustomFields(customFields);
        setSaveMessage('Saved.');
        setConfirm({ open: true, title: 'Saved', message: 'Additional info was saved successfully.' });
        setEditing((prev) => ({ ...prev, additional: false }));
      } else {
        setError('This section is not connected to the backend yet.');
      }
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Failed to save.';
      setError(message);
    } finally {
      organizationsApi.getProgress(orgId).then(setProgress).catch(() => {});
      setSaving(false);
      setSavingSection(null);
    }
  };

  if (loading) {
    return (
      <>
        <Loader message="Loading organization vendor details..." size="large" />
        {onboardingWizardOpen && orgId && (
          <OrganizationOnboardingWizard
            orgId={orgId}
            isOpen={onboardingWizardOpen}
            onClose={() => setOnboardingWizardOpen(false)}
            onComplete={async () => {
              const prog = await organizationsApi.getProgress(orgId);
              setProgress(prog);
            }}
          />
        )}
      </>
    );
  }

  if (error && (!form || !organization)) {
    return (
      <div className="org-detail-container">
        <header className="org-detail-header-bar">
          <div className="org-detail-header-left">
            <h1 className="org-detail-title">Organization details</h1>
            <p className="org-detail-subtitle">Unable to load this vendor&apos;s details.</p>
          </div>
        </header>
        <div className="org-detail-error-banner">{error}</div>
      </div>
    );
  }

  if (!form || !organization) {
    return (
      <div className="org-detail-container">
        <header className="org-detail-header-bar">
          <div className="org-detail-header-left">
            <h1 className="org-detail-title">Organization not found</h1>
          </div>
        </header>
      </div>
    );
  }

  const categoryCode = (form.category || organization.category || '').toUpperCase();
  const isMakeupCategory = categoryCode === 'MAKEUP';
  const isResourcePricingCategory =
    categoryCode === 'PHOTOGRAPHY' ||
    categoryCode === 'PLANNING' ||
    categoryCode === 'DECOR' ||
    categoryCode === 'BTS' ||
    categoryCode === 'PLANNING_AND_DECOR';
  const isAdditionalInfoVisible =
    categoryCode === 'PHOTOGRAPHY' ||
    categoryCode === 'PLANNING' ||
    categoryCode === 'DECOR' ||
    categoryCode === 'BTS' ||
    categoryCode === 'PLANNING_AND_DECOR';

  return (
    <div className="org-detail-container">
      {confirm.open && (
        <div
          className="org-detail-confirm-overlay"
          onClick={() => setConfirm((prev) => ({ ...prev, open: false }))}
        >
          <div className="org-detail-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="org-detail-confirm-title">{confirm.title}</h3>
            <p className="org-detail-confirm-message">{confirm.message}</p>
            <div className="org-detail-confirm-actions">
              <button
                type="button"
                className="org-detail-confirm-ok"
                onClick={() => setConfirm((prev) => ({ ...prev, open: false }))}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      {activationSummary && (
        <div className="org-detail-activation-toolbar">
          <div className="org-detail-activation-toolbar-progress">
            <div className="org-detail-progress-track org-detail-progress-track-inline">
              <div
                className="org-detail-progress-fill"
                style={{ width: `${Math.min(100, Math.max(0, activationSummary.percent))}%` }}
                aria-hidden
              />
            </div>
            <div className="org-detail-progress-info org-detail-progress-info-inline">
              <span className="org-detail-progress-count">
                {activationSummary.completed} of {activationSummary.total} checks complete
              </span>
              {progress &&
                (progress.isActive ? (
                  <span className="org-detail-progress-badge active">Ready for pipeline</span>
                ) : (
                  <span className="org-detail-progress-badge">Setup incomplete</span>
                ))}
            </div>
          </div>
          <div className="org-detail-activation-toolbar-actions org-detail-activation-toolbar-actions-top">
            {orgId && (
              <button
                type="button"
                className="org-detail-complete-setup-btn"
                onClick={() => setActivationDialogOpen(true)}
              >
                Complete Setup
              </button>
            )}
            {progress && !progress.isActive && orgId && requiredActivationChecklistComplete && (
              <button
                type="button"
                className="org-detail-activate-btn"
                onClick={async () => {
                  if (!orgId) return;
                  const prog = await organizationsApi.getProgress(orgId);
                  setProgress(prog);
                }}
              >
                Complete Setup
              </button>
            )}
            {progress?.isActive && (
              <span className="org-detail-activate-badge">Organization is Activated</span>
            )}
          </div>
        </div>
      )}

      <header className="org-detail-header-bar">
        <div className="org-detail-header-left">
          <h1 className="org-detail-title">{organization.name}</h1>
        </div>
        <div className="org-detail-header-right org-detail-header-row-with-title">
          {progress && progress.completedCount < progress.totalCount && (
            <button
              type="button"
              className="org-detail-complete-setup-btn"
              onClick={() => setOnboardingWizardOpen(true)}
            >
              Complete Organization Details
            </button>
          )}
          {saveMessage && <div className="org-detail-save-message">{saveMessage}</div>}
          <button
            type="button"
            className="org-detail-save-button"
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </header>

      {onboardingWizardOpen && orgId && (
        <OrganizationOnboardingWizard
          orgId={orgId}
          isOpen={onboardingWizardOpen}
          onClose={() => setOnboardingWizardOpen(false)}
          onComplete={async () => {
            const prog = await organizationsApi.getProgress(orgId);
            setProgress(prog);
          }}
        />
      )}
      {activationDialogOpen && orgId && form && (
        <OrganizationActivationDialog
          isOpen={activationDialogOpen}
          initialChecklist={activationProgress?.checklist}
          initialProgress={activationProgress ?? undefined}
          onClose={() => setActivationDialogOpen(false)}
          onActivate={async (updatedChecklist) => {
            const saved = await organizationsApi.saveActivationChecklist(orgId, updatedChecklist);
            setActivationProgress(saved);

            // Refresh backend progress so "Organization active" badge updates immediately.
            const prog = await organizationsApi.getProgress(orgId);
            setProgress(prog);
          }}
        />
      )}

      {error && <div className="org-detail-error-banner">{error}</div>}
      {vendorsCount === 0 && (
        <div className="org-detail-error-banner">
          No vendor data found for this organization.
        </div>
      )}

      <main className="org-detail-main">
        <section className="org-detail-left">
          <div className="org-detail-section">
            <SectionHeader
              title="SUMMARY"
              expanded={summaryExpanded}
              onToggle={() => setSummaryExpanded(!summaryExpanded)}
              isEditing={editing.summary}
              onEdit={() => setEditing((prev) => ({ ...prev, summary: true }))}
              onCancel={() => handleCancelSection('summary')}
              onSave={() => void handleSaveSection('summary')}
              saving={saving && savingSection === 'summary'}
            />
            {summaryExpanded && (
              <ClickableSectionBody
                section="summary"
                isEditing={editing.summary}
                onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
              >
                <FieldRow
                  label="Vendor name"
                  value={form.vendorName}
                  onChange={(value) => handleFieldChange('vendorName', value)}
                  disabled={!editing.summary}
                />
                <FieldRow
                  label="Contact Number"
                  value={form.personalPhone}
                  onChange={(value) => handleFieldChange('personalPhone', value)}
                  disabled={!editing.summary}
                />
                <div className="org-detail-field-row">
                  <div className="org-detail-field-label">Insta ID</div>
                  <div className="org-detail-field-input-wrapper">
                    {form.instagramId ? (
                      <a
                        href={`https://www.instagram.com/${form.instagramId.replace(/^@/, '')}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="org-detail-link-view-url"
                      >
                        {form.instagramId}
                      </a>
                    ) : (
                      <span>-</span>
                    )}
                  </div>
                </div>
                {editing.summary ? (
                  <SelectRow
                    label="Org Manager"
                    value={selectedOwnerId != null ? String(selectedOwnerId) : ''}
                    options={ownerOptions.map((o) => ({
                      value: String(o.id),
                      label: o.displayName || `${o.firstName} ${o.lastName}`.trim() || o.email,
                    }))}
                    onChange={handleOwnerChange}
                    placeholder="Select org manager…"
                  />
                ) : (
                  <FieldRow
                    label="Org Manager"
                    value={form.orgManagerName}
                    onChange={(value) => handleFieldChange('orgManagerName', value)}
                    disabled
                  />
                )}
              </ClickableSectionBody>
            )}
          </div>

          <div className="org-detail-section">
            <SectionHeader
              title="DETAILS"
              expanded={detailsExpanded}
              onToggle={() => setDetailsExpanded(!detailsExpanded)}
              isEditing={editing.details}
              onEdit={() => setEditing((prev) => ({ ...prev, details: true }))}
              onCancel={() => handleCancelSection('details')}
              onSave={() => void handleSaveSection('details')}
              saving={saving && savingSection === 'details'}
            />
            {detailsExpanded && (
              <ClickableSectionBody
                section="details"
                isEditing={editing.details}
                onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
              >
                <FieldRow
                  label="Vendor name"
                  value={form.vendorName}
                  onChange={(value) => handleFieldChange('vendorName', value)}
                  disabled={!editing.details}
                />
                <FieldRow
                  label="Studio / Office"
                  value={form.studioOrOffice}
                  onChange={(value) => handleFieldChange('studioOrOffice', value)}
                  disabled={!editing.details}
                />
                <div className="org-detail-field-row">
                  <div className="org-detail-field-label">Base location</div>
                  <div className="org-detail-field-input-wrapper">
                    <CityAutocomplete
                      value={form.baseLocation}
                      onChange={(value) => handleFieldChange('baseLocation', value)}
                      onSelect={handleBaseLocationSelect}
                      placeholder="Select base cities…"
                      showAllOnFocus
                      disabled={!editing.details}
                    />
                  </div>
                </div>
                {editing.details ? (
                  <SelectRow
                    label="Category"
                    value={form.category || organization.category || ''}
                    options={categoryOptions.map((c) => ({
                      value: c.code,
                      label: c.label ? `${c.label} (${c.code})` : c.code,
                    }))}
                    onChange={(value) => handleFieldChange('category', value)}
                    placeholder="Select category…"
                  />
                ) : (
                  <FieldRow
                    label="Category"
                    value={form.category || organization.category || ''}
                    onChange={(value) => handleFieldChange('category', value)}
                    disabled
                  />
                )}
                <FieldRow
                  label="Contact Number"
                  value={form.personalPhone}
                  onChange={(value) => handleFieldChange('personalPhone', value)}
                  disabled={!editing.details}
                />
                <FieldRow
                  label="Official Number"
                  value={form.operationalNumber}
                  onChange={(value) => handleFieldChange('operationalNumber', value)}
                  disabled={!editing.details}
                />
                {editing.details ? (
                  <FieldRow
                    label="Insta ID"
                    value={form.instagramId}
                    onChange={(value) => handleFieldChange('instagramId', value)}
                    disabled={false}
                  />
                ) : (
                  <div className="org-detail-field-row">
                    <div className="org-detail-field-label">Insta ID</div>
                    <div className="org-detail-field-input-wrapper">
                      {form.instagramId ? (
                        <a
                          href={`https://www.instagram.com/${form.instagramId.replace(/^@/, '')}/`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="org-detail-link-view-url"
                        >
                          {form.instagramId}
                        </a>
                      ) : (
                        <span>-</span>
                      )}
                    </div>
                  </div>
                )}
                <FieldRow
                  label="Insta Password"
                  value={form.instagramPassword}
                  onChange={(value) => handleFieldChange('instagramPassword', value)}
                  disabled={!editing.details}
                />
                <FieldRow
                  label="Email ID"
                  value={form.email}
                  onChange={(value) => handleFieldChange('email', value)}
                  disabled={!editing.details}
                />
                <FieldRow
                  label="Onboarding Date"
                  type="date"
                  value={form.onboardingDate}
                  onChange={(value) => handleFieldChange('onboardingDate', value)}
                  disabled={!editing.details}
                />
                <FieldRow
                  label={
                    isAdditionalInfoVisible
                      ? 'In-house team size'
                      : 'Team size'
                  }
                  value={form.teamSize}
                  onChange={(value) => handleFieldChange('teamSize', value)}
                  disabled={!editing.details}
                />
                <FieldRow
                  label="Onboarding Fee"
                  value={form.onboardingFee}
                  onChange={(value) => handleFieldChange('onboardingFee', value)}
                  disabled={!editing.details}
                />
                {editing.details ? (
                  <SelectRow
                    label="Org Manager"
                    value={selectedOwnerId != null ? String(selectedOwnerId) : ''}
                    options={ownerOptions.map((o) => ({
                      value: String(o.id),
                      label: o.displayName || `${o.firstName} ${o.lastName}`.trim() || o.email,
                    }))}
                    onChange={handleOwnerChange}
                    placeholder="Select org manager…"
                  />
                ) : (
                  <FieldRow
                    label="Org Manager"
                    value={form.orgManagerName}
                    onChange={(value) => handleFieldChange('orgManagerName', value)}
                    disabled
                  />
                )}
              </ClickableSectionBody>
            )}
          </div>

          <div className="org-detail-section">
            <SectionHeader
              title="ASSET INFO"
              expanded={assetExpanded}
              onToggle={() => setAssetExpanded(!assetExpanded)}
              isEditing={editing.asset}
              onEdit={() => setEditing((prev) => ({ ...prev, asset: true }))}
              onCancel={() => handleCancelSection('asset')}
              onSave={() => void handleSaveSection('asset')}
              saving={saving && savingSection === 'asset'}
            />
            {assetExpanded && (
              <ClickableSectionBody
                section="asset"
                isEditing={editing.asset}
                onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
              >
                <FieldRow
                  label="Phone Model"
                  value={form.assetPhoneModel}
                  onChange={(value) => handleFieldChange('assetPhoneModel', value)}
                  disabled={!editing.asset}
                />
                <FieldRow
                  label="Phone Issued By"
                  value={form.assetPhoneIssuedBy}
                  onChange={(value) => handleFieldChange('assetPhoneIssuedBy', value)}
                  disabled={!editing.asset}
                />
                <FieldRow
                  label="SIM Card"
                  value={form.assetSimCard}
                  onChange={(value) => handleFieldChange('assetSimCard', value)}
                  disabled={!editing.asset}
                />
                <FieldRow
                  label="SIM Issued By"
                  value={form.assetSimIssuedBy}
                  onChange={(value) => handleFieldChange('assetSimIssuedBy', value)}
                  disabled={!editing.asset}
                />
                <FieldRow
                  label="Issued On"
                  type="date"
                  value={form.assetIssuedOn}
                  onChange={(value) => handleFieldChange('assetIssuedOn', value)}
                  disabled={!editing.asset}
                />
              </ClickableSectionBody>
            )}
          </div>
        </section>

        <section className="org-detail-right">
          <div className="org-detail-section">
            <SectionHeader
              title="ABOUT"
              expanded={aboutExpanded}
              onToggle={() => setAboutExpanded(!aboutExpanded)}
              isEditing={editing.about}
              onEdit={() => setEditing((prev) => ({ ...prev, about: true }))}
              onCancel={() => handleCancelSection('about')}
              onSave={() => void handleSaveSection('about')}
              saving={saving && savingSection === 'about'}
            />
            {aboutExpanded && (
              <ClickableSectionBody
                section="about"
                isEditing={editing.about}
                onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
                className="org-detail-about-wrapper"
              >
                <textarea
                  ref={aboutTextareaRef}
                  className="org-detail-about-textarea"
                  placeholder="Add about content for this vendor…"
                  value={form.about}
                  onChange={(event) => handleFieldChange('about', event.target.value)}
                  rows={5}
                  readOnly={!editing.about}
                />
              </ClickableSectionBody>
            )}
          </div>

          <div className="org-detail-section">
            <SectionHeader
              title="EVENTS PRICING"
              expanded={eventsExpanded}
              onToggle={() => setEventsExpanded(!eventsExpanded)}
              isEditing={editing.pricing}
              onEdit={() => setEditing((prev) => ({ ...prev, pricing: true }))}
              onCancel={() => handleCancelSection('pricing')}
              onSave={() => void handleSaveSection('pricing')}
              saving={saving && savingSection === 'pricing'}
            />
            {eventsExpanded && (
              <ClickableSectionBody
                section="pricing"
                isEditing={editing.pricing}
                onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
              >
                {isMakeupCategory && (
                  <>
                    <div className="org-detail-session-toggle">
                      <button
                        type="button"
                        className={`org-detail-session-toggle-btn${
                          activePricingSession === 'current' ? ' active' : ''
                        }`}
                        onClick={() => setActivePricingSession('current')}
                      >
                        Current
                      </button>
                      <button
                        type="button"
                        className={`org-detail-session-toggle-btn${
                          activePricingSession === 'upcoming' ? ' active' : ''
                        }`}
                        onClick={() => setActivePricingSession('upcoming')}
                      >
                        Upcoming
                      </button>
                    </div>
                    <div className="org-detail-makeup-switch">
                      {/* Primary artist table */}
                      <div className="org-detail-makeup-artist">
                        <button
                          type="button"
                          className={`org-detail-makeup-artist-header ${
                            activeArtist === 'primary' ? 'active' : ''
                          }`}
                          onClick={() => setActiveArtist('primary')}
                        >
                          <span className="org-detail-makeup-artist-title">
                            {activeArtist === 'primary' ? '▼' : '▶'} Primary artist
                          </span>
                        </button>
                        {activeArtist === 'primary' && (
                          <table className="org-detail-events-table">
                            <thead>
                              <tr>
                                <th>Events</th>
                                <th>Base</th>
                                <th>Destination</th>
                                <th>Additional party makeup</th>
                                <th>Availability at studio</th>
                                <th>Policy / Notes</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {(activePricingSession === 'current'
                                ? form.eventPricingCurrent
                                : form.eventPricingUpcoming
                              ).map((row, index) => {
                                const artistPricing = (row.primary ?? {}) as any;
                                const isMenuOpen = openEventMenuIndex === index;
                                return (
                                  <tr
                                    key={`${row.code ?? ''}-${index}`}
                                    className={`org-detail-events-row${
                                      isMenuOpen ? ' org-detail-events-row-active' : ''
                                    }`}
                                  >
                                    <td>{row.label || row.code}</td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.basePrice != null
                                            ? formatAmount(artistPricing.basePrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'basePrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.destinationPrice != null
                                            ? formatAmount(artistPricing.destinationPrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'destinationPrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.additionalMakeupPrice != null
                                            ? formatAmount(artistPricing.additionalMakeupPrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'additionalMakeupPrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        className="org-detail-input"
                                        value={artistPricing.availabilityAtStudio ?? ''}
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'availabilityAtStudio',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        className="org-detail-input"
                                        value={artistPricing.policyNotes ?? ''}
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'policyNotes',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td className="org-detail-events-actions-cell">
                                      <button
                                        type="button"
                                        className="org-detail-events-actions-btn"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpenEventMenuIndex(
                                            openEventMenuIndex === index ? null : index,
                                          );
                                        }}
                                        disabled={!editing.pricing}
                                      >
                                        …
                                      </button>
                                      {isMenuOpen && (
                                        <div className="org-detail-events-menu">
                                          <button
                                            type="button"
                                            className="org-detail-events-menu-item danger"
                                            onClick={() => handleDeleteEventRow(index)}
                                            disabled={!editing.pricing}
                                          >
                                            Delete
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="org-detail-add-event-row">
                                <td colSpan={7}>
                                  <button
                                    type="button"
                                    className="org-detail-add-event-btn"
                                    onClick={handleAddEventRow}
                                    disabled={!editing.pricing}
                                  >
                                    + Add event
                                  </button>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </div>

                      {/* Senior artist table */}
                      <div className="org-detail-makeup-artist">
                        <button
                          type="button"
                          className={`org-detail-makeup-artist-header ${
                            activeArtist === 'senior' ? 'active' : ''
                          }`}
                          onClick={() => setActiveArtist('senior')}
                        >
                          <span className="org-detail-makeup-artist-title">
                            {activeArtist === 'senior' ? '▼' : '▶'} Senior artist
                          </span>
                        </button>
                        {activeArtist === 'senior' && (
                          <table className="org-detail-events-table">
                            <thead>
                              <tr>
                                <th>Events</th>
                                <th>Base</th>
                                <th>Destination</th>
                                <th>Additional party makeup</th>
                                <th>Availability at studio</th>
                                <th>Policy / Notes</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {(activePricingSession === 'current'
                                ? form.eventPricingCurrent
                                : form.eventPricingUpcoming
                              ).map((row, index) => {
                                const artistPricing = (row.senior ?? {}) as any;
                                const isMenuOpen = openEventMenuIndex === index;
                                return (
                                  <tr
                                    key={`${row.code ?? ''}-${index}`}
                                    className={`org-detail-events-row${
                                      isMenuOpen ? ' org-detail-events-row-active' : ''
                                    }`}
                                  >
                                    <td>{row.label || row.code}</td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.basePrice != null
                                            ? formatAmount(artistPricing.basePrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'basePrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.destinationPrice != null
                                            ? formatAmount(artistPricing.destinationPrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'destinationPrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.additionalMakeupPrice != null
                                            ? formatAmount(artistPricing.additionalMakeupPrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'additionalMakeupPrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        className="org-detail-input"
                                        value={artistPricing.availabilityAtStudio ?? ''}
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'availabilityAtStudio',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        className="org-detail-input"
                                        value={artistPricing.policyNotes ?? ''}
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'policyNotes',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td className="org-detail-events-actions-cell">
                                      <button
                                        type="button"
                                        className="org-detail-events-actions-btn"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpenEventMenuIndex(
                                            openEventMenuIndex === index ? null : index,
                                          );
                                        }}
                                        disabled={!editing.pricing}
                                      >
                                        …
                                      </button>
                                      {isMenuOpen && (
                                        <div className="org-detail-events-menu">
                                          <button
                                            type="button"
                                            className="org-detail-events-menu-item danger"
                                            onClick={() => handleDeleteEventRow(index)}
                                            disabled={!editing.pricing}
                                          >
                                            Delete
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="org-detail-add-event-row">
                                <td colSpan={7}>
                                  <button
                                    type="button"
                                    className="org-detail-add-event-btn"
                                    onClick={handleAddEventRow}
                                    disabled={!editing.pricing}
                                  >
                                    + Add event
                                  </button>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </div>

                      {/* Junior artist table */}
                      <div className="org-detail-makeup-artist">
                        <button
                          type="button"
                          className={`org-detail-makeup-artist-header ${
                            activeArtist === 'junior' ? 'active' : ''
                          }`}
                          onClick={() => setActiveArtist('junior')}
                        >
                          <span className="org-detail-makeup-artist-title">
                            {activeArtist === 'junior' ? '▼' : '▶'} Junior artist
                          </span>
                        </button>
                        {activeArtist === 'junior' && (
                          <table className="org-detail-events-table">
                            <thead>
                              <tr>
                                <th>Events</th>
                                <th>Base</th>
                                <th>Destination</th>
                                <th>Additional party makeup</th>
                                <th>Availability at studio</th>
                                <th>Policy / Notes</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {(activePricingSession === 'current'
                                ? form.eventPricingCurrent
                                : form.eventPricingUpcoming
                              ).map((row, index) => {
                                const artistPricing = (row.junior ?? {}) as any;
                                const isMenuOpen = openEventMenuIndex === index;
                                return (
                                  <tr
                                    key={`${row.code ?? ''}-${index}`}
                                    className={`org-detail-events-row${
                                      isMenuOpen ? ' org-detail-events-row-active' : ''
                                    }`}
                                  >
                                    <td>{row.label || row.code}</td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.basePrice != null
                                            ? formatAmount(artistPricing.basePrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'basePrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.destinationPrice != null
                                            ? formatAmount(artistPricing.destinationPrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'destinationPrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        className="org-detail-input"
                                        value={
                                          artistPricing.additionalMakeupPrice != null
                                            ? formatAmount(artistPricing.additionalMakeupPrice)
                                            : ''
                                        }
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'additionalMakeupPrice',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        className="org-detail-input"
                                        value={artistPricing.availabilityAtStudio ?? ''}
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'availabilityAtStudio',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="text"
                                        className="org-detail-input"
                                        value={artistPricing.policyNotes ?? ''}
                                        onChange={(event) =>
                                          handleArtistPricingChange(
                                            index,
                                            'policyNotes',
                                            event.target.value,
                                          )
                                        }
                                        disabled={!editing.pricing}
                                      />
                                    </td>
                                    <td className="org-detail-events-actions-cell">
                                      <button
                                        type="button"
                                        className="org-detail-events-actions-btn"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOpenEventMenuIndex(
                                            openEventMenuIndex === index ? null : index,
                                          );
                                        }}
                                        disabled={!editing.pricing}
                                      >
                                        …
                                      </button>
                                      {openEventMenuIndex === index && (
                                        <div className="org-detail-events-menu">
                                          <button
                                            type="button"
                                            className="org-detail-events-menu-item danger"
                                            onClick={() => handleDeleteEventRow(index)}
                                            disabled={!editing.pricing}
                                          >
                                            Delete
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="org-detail-add-event-row">
                                <td colSpan={7}>
                                  <button
                                    type="button"
                                    className="org-detail-add-event-btn"
                                    onClick={handleAddEventRow}
                                    disabled={!editing.pricing}
                                  >
                                    + Add event
                                  </button>
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {isResourcePricingCategory && (
                  <table className="org-detail-events-table org-detail-events-table-photography">
                    <thead>
                      <tr>
                        <th>Resource element</th>
                        <th>Cost Per Day</th>
                        <th>Notes / Policy</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.eventPricingCurrent.map((row, index) => {
                        const primary = (row.primary ?? {}) as any;
                        const isMenuOpen = openEventMenuIndex === index;
                        return (
                          <tr
                            key={`${row.code ?? ''}-${index}`}
                            className={`org-detail-events-row${
                              isMenuOpen ? ' org-detail-events-row-active' : ''
                            }`}
                          >
                            <td>
                              <input
                                type="text"
                                className="org-detail-input"
                                value={row.label || row.code}
                                onChange={(e) =>
                                  handlePhotographyRowChange(index, 'resource', e.target.value)
                                }
                                disabled={!editing.pricing}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                inputMode="numeric"
                                className="org-detail-input"
                                value={
                                  primary.basePrice != null ? formatAmount(primary.basePrice) : ''
                                }
                                onChange={(e) =>
                                  handlePhotographyRowChange(index, 'cost', e.target.value)
                                }
                                disabled={!editing.pricing}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                className="org-detail-input"
                                value={primary.policyNotes ?? ''}
                                onChange={(e) =>
                                  handlePhotographyRowChange(index, 'policyNotes', e.target.value)
                                }
                                disabled={!editing.pricing}
                              />
                            </td>
                            <td className="org-detail-events-actions-cell">
                              <button
                                type="button"
                                className="org-detail-events-actions-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenEventMenuIndex(
                                    openEventMenuIndex === index ? null : index,
                                  );
                                }}
                                disabled={!editing.pricing}
                              >
                                …
                              </button>
                              {isMenuOpen && (
                                <div className="org-detail-events-menu">
                                  <button
                                    type="button"
                                    className="org-detail-events-menu-item danger"
                                    onClick={() => handleDeleteEventRow(index)}
                                    disabled={!editing.pricing}
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="org-detail-add-event-row">
                        <td colSpan={4}>
                          <button
                            type="button"
                            className="org-detail-add-event-btn"
                            onClick={handleAddEventRow}
                            disabled={!editing.pricing}
                          >
                            + Resource
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}

                {!isMakeupCategory && !isResourcePricingCategory && (
                  <div style={{ fontSize: 13, color: '#6b7280' }}>
                    Event pricing layout is not configured for this organization category yet.
                  </div>
                )}
              </ClickableSectionBody>
            )}
          </div>

          {/* Team Size table section, collapsible, below Events Pricing */}
          {isAdditionalInfoVisible && (
            <div className="org-detail-section">
              <SectionHeader
                title="TEAM SIZE"
                expanded={teamSizeExpanded}
                onToggle={() => setTeamSizeExpanded(!teamSizeExpanded)}
                isEditing={editing.teamSize}
                onEdit={() => setEditing((prev) => ({ ...prev, teamSize: true }))}
                onCancel={() => handleCancelSection('teamSize')}
                onSave={() => void handleSaveSection('teamSize')}
                saving={saving && savingSection === 'teamSize'}
                inline
              />
              {teamSizeExpanded && (
                <ClickableSectionBody
                  section="teamSize"
                  isEditing={editing.teamSize}
                  onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
                >
                  <table className="org-detail-events-table org-detail-team-size-table">
                    <thead>
                      <tr>
                        <th>Guest count</th>
                        <th>Event type</th>
                        <th>Photographer</th>
                        <th>Cinematographer</th>
                        <th>Drone</th>
                        <th>Notes / Policy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {teamSizeRows.map((row, index) => (
                        <tr key={index} className="org-detail-events-row">
                          <td>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={row.guestCount}
                              onChange={(e) => {
                                const next = [...teamSizeRows];
                                next[index] = { ...next[index], guestCount: e.target.value };
                                setTeamSizeRows(next);
                              }}
                              disabled={!editing.teamSize}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={row.eventType}
                              onChange={(e) => {
                                const next = [...teamSizeRows];
                                next[index] = { ...next[index], eventType: e.target.value };
                                setTeamSizeRows(next);
                              }}
                              disabled={!editing.teamSize}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={row.photographer}
                              onChange={(e) => {
                                const next = [...teamSizeRows];
                                next[index] = { ...next[index], photographer: e.target.value };
                                setTeamSizeRows(next);
                              }}
                              disabled={!editing.teamSize}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={row.cinematographer}
                              onChange={(e) => {
                                const next = [...teamSizeRows];
                                next[index] = { ...next[index], cinematographer: e.target.value };
                                setTeamSizeRows(next);
                              }}
                              disabled={!editing.teamSize}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={row.drone}
                              onChange={(e) => {
                                const next = [...teamSizeRows];
                                next[index] = { ...next[index], drone: e.target.value };
                                setTeamSizeRows(next);
                              }}
                              disabled={!editing.teamSize}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={row.notes}
                              onChange={(e) => {
                                const next = [...teamSizeRows];
                                next[index] = { ...next[index], notes: e.target.value };
                                setTeamSizeRows(next);
                              }}
                              disabled={!editing.teamSize}
                            />
                          </td>
                        </tr>
                      ))}
                      {editing.teamSize && (
                        <tr className="org-detail-add-event-row">
                          <td colSpan={6}>
                            <button
                              type="button"
                              className="org-detail-add-event-btn"
                              onClick={() => {
                                setNewTeamSizeGuestCount('');
                                setNewTeamSizeEventType('');
                                setIsAddTeamSizeRowOpen(true);
                              }}
                            >
                              + Team size
                            </button>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </ClickableSectionBody>
              )}
            </div>
          )}

          <div className="org-detail-bottom-grid">
            <div className="org-detail-section">
              <SectionHeader
                title="VENDOR DATA"
                expanded={vendorExpanded}
                onToggle={() => setVendorExpanded(!vendorExpanded)}
                isEditing={editing.vendor}
                onEdit={() => setEditing((prev) => ({ ...prev, vendor: true }))}
                onCancel={() => handleCancelSection('vendor')}
                onSave={() => void handleSaveSection('vendor')}
                saving={saving && savingSection === 'vendor'}
                inline
              />
              {vendorExpanded && (
                <ClickableSectionBody
                  section="vendor"
                  isEditing={editing.vendor}
                  onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
                >
                  <LinkFieldRow
                    label="Master Data Link"
                    value={form.vendorMasterDataUrl}
                    onChange={(value) => handleFieldChange('vendorMasterDataUrl', value)}
                    disabled={!editing.vendor}
                  />
                  <LinkFieldRow
                    label="Calendar Sheet Link"
                    value={form.calendarSheetUrl}
                    onChange={(value) => handleFieldChange('calendarSheetUrl', value)}
                    disabled={!editing.vendor}
                  />
                </ClickableSectionBody>
              )}
            </div>

            <div className="org-detail-section">
              <SectionHeader
                title="CLIENT DATA"
                expanded={clientExpanded}
                onToggle={() => setClientExpanded(!clientExpanded)}
                isEditing={editing.client}
                onEdit={() => setEditing((prev) => ({ ...prev, client: true }))}
                onCancel={() => handleCancelSection('client')}
                onSave={() => void handleSaveSection('client')}
                saving={saving && savingSection === 'client'}
                inline
              />
              {clientExpanded && (
                <ClickableSectionBody
                  section="client"
                  isEditing={editing.client}
                  onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
                >
                  <PdfFieldRow
                    label="Quote Format"
                    value={form.quoteFormatUrl}
                    disabled={!editing.client}
                    onUpload={async (file) => {
                      if (!orgId) return;
                      const res = await organizationsApi.uploadQuoteFormat(orgId, file);
                      setForm((prev) =>
                        prev ? { ...prev, quoteFormatUrl: res.quoteFormatUrl ?? '' } : prev,
                      );
                      setOriginalForm((prev) =>
                        prev ? { ...prev, quoteFormatUrl: res.quoteFormatUrl ?? '' } : prev,
                      );
                    }}
                    onRemove={
                      editing.client && form.quoteFormatUrl
                        ? async () => {
                            if (!orgId) return;
                            const res = await organizationsApi.removeQuoteFormat(orgId);
                            setForm((prev) =>
                              prev ? { ...prev, quoteFormatUrl: res?.quoteFormatUrl ?? '' } : prev,
                            );
                            setOriginalForm((prev) =>
                              prev ? { ...prev, quoteFormatUrl: res?.quoteFormatUrl ?? '' } : prev,
                            );
                          }
                        : undefined
                    }
                  />
                  <PdfFieldRow
                    label="Client Contract Format"
                    value={form.contractFormatUrl}
                    disabled={!editing.client}
                    onUpload={async (file) => {
                      if (!orgId) return;
                      const res = await organizationsApi.uploadClientContractFormat(orgId, file);
                      setForm((prev) =>
                        prev ? { ...prev, contractFormatUrl: res.clientContractFormatUrl ?? '' } : prev,
                      );
                      setOriginalForm((prev) =>
                        prev ? { ...prev, contractFormatUrl: res.clientContractFormatUrl ?? '' } : prev,
                      );
                    }}
                    onRemove={
                      editing.client && form.contractFormatUrl
                        ? async () => {
                            if (!orgId) return;
                            const res = await organizationsApi.removeClientContractFormat(orgId);
                            setForm((prev) =>
                              prev ? { ...prev, contractFormatUrl: res?.clientContractFormatUrl ?? '' } : prev,
                            );
                            setOriginalForm((prev) =>
                              prev ? { ...prev, contractFormatUrl: res?.clientContractFormatUrl ?? '' } : prev,
                            );
                          }
                        : undefined
                    }
                  />
                </ClickableSectionBody>
              )}
            </div>
          </div>

          {isAdditionalInfoVisible && (
            <div className="org-detail-section">
              <SectionHeader
                title="ADDITIONAL INFO"
                expanded={additionalExpanded}
                onToggle={() => setAdditionalExpanded(!additionalExpanded)}
                isEditing={editing.additional}
                onEdit={() => setEditing((prev) => ({ ...prev, additional: true }))}
                onCancel={() => handleCancelSection('additional')}
                onSave={() => void handleSaveSection('additional')}
                saving={saving && savingSection === 'additional'}
              />
              {additionalExpanded && (
                <ClickableSectionBody
                  section="additional"
                  isEditing={editing.additional}
                  onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
                  className="org-detail-additional-body"
                >
                  {editing.additional && (
                    <div className="org-detail-additional-toolbar">
                      <button
                        type="button"
                        className="org-detail-add-event-btn"
                        onClick={() => {
                          setNewAdditionalFieldName('');
                          setNewAdditionalFieldType('text');
                          setIsAddAdditionalFieldOpen(true);
                        }}
                      >
                        + Additional field
                      </button>
                    </div>
                  )}
                  <FieldRow
                    label="Starting price for 2 day wedding"
                    value={form.additionalStartingPriceTwoDayWedding}
                    onChange={(value) => handleFieldChange('additionalStartingPriceTwoDayWedding', value)}
                  />
                  <FieldRow
                    label="Wedding take per day"
                    value={form.additionalWeddingPerDay}
                    onChange={(value) => handleFieldChange('additionalWeddingPerDay', value)}
                  />
                  <FieldRow
                    label="Turnaround time for edited photos / videos"
                    value={form.additionalTurnaroundTime}
                    onChange={(value) => handleFieldChange('additionalTurnaroundTime', value)}
                  />
                  <FieldRow
                    label="Specialize in photography style"
                    value={form.additionalPhotographyStyle}
                    onChange={(value) => handleFieldChange('additionalPhotographyStyle', value)}
                  />
                  <SelectRow
                    label="Charges for travel and accommodation separate"
                    value={form.additionalTravelAccommodationCharges}
                    onChange={(value) => handleFieldChange('additionalTravelAccommodationCharges', value)}
                    options={[
                      { value: 'yes', label: 'Yes' },
                      { value: 'no', label: 'No' },
                    ]}
                    placeholder="Select option"
                  />
                  <AdditionalInfoFileFieldRow
                    label="Vendor contract"
                    value={form.additionalVendorContractUrl}
                    disabled={!editing.additional}
                    onUpload={async (file) => {
                      if (!orgId) return;
                      let effectiveVendorId = vendorId;
                      if (!effectiveVendorId) {
                        const created = await organizationsApi.createVendor(orgId, {});
                        effectiveVendorId = created.id;
                        setVendorId(created.id);
                        setVendorsCount(1);
                      }
                      const updated = await organizationsApi.uploadVendorContract(orgId, effectiveVendorId, file);
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              additionalStartingPriceTwoDayWedding: updated.startingPriceTwoDayWedding ?? '',
                              additionalWeddingPerDay: updated.weddingPerDay ?? '',
                              additionalTurnaroundTime: updated.turnaroundTime ?? '',
                              additionalPhotographyStyle: updated.photographyStyle ?? '',
                              additionalTravelAccommodationCharges: updated.travelAccommodationSeparate ?? '',
                              additionalVendorContractUrl: updated.vendorContractUrl ?? '',
                              additionalVendorLogoUrl: updated.vendorLogoUrl ?? '',
                            }
                          : prev,
                      );
                      setOriginalForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              additionalStartingPriceTwoDayWedding: updated.startingPriceTwoDayWedding ?? '',
                              additionalWeddingPerDay: updated.weddingPerDay ?? '',
                              additionalTurnaroundTime: updated.turnaroundTime ?? '',
                              additionalPhotographyStyle: updated.photographyStyle ?? '',
                              additionalTravelAccommodationCharges: updated.travelAccommodationSeparate ?? '',
                              additionalVendorContractUrl: updated.vendorContractUrl ?? '',
                              additionalVendorLogoUrl: updated.vendorLogoUrl ?? '',
                            }
                          : prev,
                      );
                      const customFields: AdditionalCustomField[] = (updated.customFields ?? []).map((f) => ({
                        id: f.id,
                        label: f.label,
                        type: f.type as AdditionalCustomFieldType,
                        value: f.value ?? '',
                      }));
                      setAdditionalCustomFields(customFields);
                      setOriginalAdditionalCustomFields(customFields);
                    }}
                  />
                  <AdditionalInfoFileFieldRow
                    label="Vendor logo"
                    value={form.additionalVendorLogoUrl}
                    disabled={!editing.additional}
                    onUpload={async (file) => {
                      if (!orgId) return;
                      let effectiveVendorId = vendorId;
                      if (!effectiveVendorId) {
                        const created = await organizationsApi.createVendor(orgId, {});
                        effectiveVendorId = created.id;
                        setVendorId(created.id);
                        setVendorsCount(1);
                      }
                      const updated = await organizationsApi.uploadVendorLogo(orgId, effectiveVendorId, file);
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              additionalStartingPriceTwoDayWedding: updated.startingPriceTwoDayWedding ?? '',
                              additionalWeddingPerDay: updated.weddingPerDay ?? '',
                              additionalTurnaroundTime: updated.turnaroundTime ?? '',
                              additionalPhotographyStyle: updated.photographyStyle ?? '',
                              additionalTravelAccommodationCharges: updated.travelAccommodationSeparate ?? '',
                              additionalVendorContractUrl: updated.vendorContractUrl ?? '',
                              additionalVendorLogoUrl: updated.vendorLogoUrl ?? '',
                            }
                          : prev,
                      );
                      setOriginalForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              additionalStartingPriceTwoDayWedding: updated.startingPriceTwoDayWedding ?? '',
                              additionalWeddingPerDay: updated.weddingPerDay ?? '',
                              additionalTurnaroundTime: updated.turnaroundTime ?? '',
                              additionalPhotographyStyle: updated.photographyStyle ?? '',
                              additionalTravelAccommodationCharges: updated.travelAccommodationSeparate ?? '',
                              additionalVendorContractUrl: updated.vendorContractUrl ?? '',
                              additionalVendorLogoUrl: updated.vendorLogoUrl ?? '',
                            }
                          : prev,
                      );
                      const customFields: AdditionalCustomField[] = (updated.customFields ?? []).map((f) => ({
                        id: f.id,
                        label: f.label,
                        type: f.type as AdditionalCustomFieldType,
                        value: f.value ?? '',
                      }));
                      setAdditionalCustomFields(customFields);
                      setOriginalAdditionalCustomFields(customFields);
                    }}
                  />
                  {additionalCustomFields.map((field, index) => (
                    <div key={field.id} className="org-detail-field-row org-detail-additional-custom-field-row">
                      <FieldRow
                        label={field.label}
                        value={field.value ?? ''}
                        onChange={(value) => {
                          setAdditionalCustomFields((prev) => {
                            const next = [...prev];
                            if (next[index]) next[index] = { ...next[index], value };
                            return next;
                          });
                        }}
                        disabled={!editing.additional}
                      />
                      {editing.additional && (
                        <button
                          type="button"
                          className="org-detail-remove-custom-field-btn"
                          onClick={() => {
                            setAdditionalCustomFields((prev) => prev.filter((_, i) => i !== index));
                          }}
                          title="Remove field"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </ClickableSectionBody>
              )}
            </div>
          )}

          <div className="org-detail-section">
            <SectionHeader
              title="TEAM MEMBERS"
              expanded={teamMembersExpanded}
              onToggle={() => setTeamMembersExpanded(!teamMembersExpanded)}
              isEditing={editing.teamMembers}
              onEdit={() => setEditing((prev) => ({ ...prev, teamMembers: true }))}
              onCancel={() => handleCancelSection('teamMembers')}
              onSave={() => void handleSaveSection('teamMembers')}
              saving={saving && savingSection === 'teamMembers'}
            />
            {teamMembersExpanded && (
              <ClickableSectionBody
                section="teamMembers"
                isEditing={editing.teamMembers}
                onEnterEdit={(s) => setEditing((prev) => ({ ...prev, [s]: true }))}
              >
                <table className="org-detail-events-table">
                  <thead>
                    <tr>
                      <th>Team member</th>
                      <th>Designation</th>
                      <th>Instagram ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.teamMembers.map((member, index) => (
                      <tr key={member.id != null ? `member-${member.id}` : `member-new-${index}`} className="org-detail-events-row">
                        <td>
                          <input
                            type="text"
                            className="org-detail-input"
                            value={member.name}
                            onChange={(e) => {
                              const next = [...form.teamMembers];
                              next[index] = { ...next[index], name: e.target.value };
                              setForm({ ...form, teamMembers: next });
                            }}
                            disabled={!editing.teamMembers}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="org-detail-input"
                            value={member.designation ?? ''}
                            onChange={(e) => {
                              const next = [...form.teamMembers];
                              next[index] = { ...next[index], designation: e.target.value };
                              setForm({ ...form, teamMembers: next });
                            }}
                            disabled={!editing.teamMembers}
                          />
                        </td>
                        <td>
                          <div className="org-detail-team-instagram-cell">
                            <span className="org-detail-link-icon">@</span>
                            <input
                              type="text"
                              className="org-detail-input"
                              value={member.instagramId ?? ''}
                              onChange={(e) => {
                                const next = [...form.teamMembers];
                                next[index] = { ...next[index], instagramId: e.target.value };
                                setForm({ ...form, teamMembers: next });
                              }}
                              placeholder="handle"
                              disabled={!editing.teamMembers}
                            />
                            <button
                              type="button"
                              className="org-detail-events-actions-btn"
                              onClick={() => handleDeleteMemberRow(index)}
                              disabled={!editing.teamMembers}
                            >
                              …
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    <tr className="org-detail-add-event-row">
                      <td colSpan={3}>
                        <button
                          type="button"
                          className="org-detail-add-event-btn"
                          onClick={handleAddMemberRow}
                          disabled={!editing.teamMembers}
                        >
                          + Team member
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </ClickableSectionBody>
            )}
          </div>
        </section>
      </main>
      {isAddEventOpen && (
        <div
          className="org-detail-modal-overlay"
          onClick={() => setIsAddEventOpen(false)}
        >
          <div
            className="org-detail-add-event-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="org-detail-add-event-title">
              Add {isMakeupCategory ? 'event' : 'resource'}
            </h3>
            <input
              type="text"
              className="org-detail-input"
              placeholder={isMakeupCategory ? 'Enter event name' : 'Enter resource name'}
              value={newEventName}
              onChange={(e) => setNewEventName(e.target.value)}
            />
            <div className="org-detail-add-event-actions">
              <button
                type="button"
                className="org-detail-add-event-cancel"
                onClick={() => setIsAddEventOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="org-detail-add-event-save"
                onClick={handleConfirmAddEvent}
                disabled={!newEventName.trim()}
              >
                Add {isMakeupCategory ? 'event' : 'resource'}
              </button>
            </div>
          </div>
        </div>
      )}

      {isAddTeamSizeRowOpen && (
        <div
          className="org-detail-modal-overlay"
          onClick={() => setIsAddTeamSizeRowOpen(false)}
        >
          <div
            className="org-detail-add-event-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="org-detail-add-event-title">Add team size row</h3>
            <input
              type="text"
              className="org-detail-input"
              placeholder="Guest count range (e.g. 0-100)"
              value={newTeamSizeGuestCount}
              onChange={(e) => setNewTeamSizeGuestCount(e.target.value)}
            />
            <input
              type="text"
              className="org-detail-input"
              placeholder="Event type (e.g. Small Events)"
              value={newTeamSizeEventType}
              onChange={(e) => setNewTeamSizeEventType(e.target.value)}
            />
            <div className="org-detail-add-event-actions">
              <button
                type="button"
                className="org-detail-add-event-cancel"
                onClick={() => setIsAddTeamSizeRowOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="org-detail-add-event-save"
                onClick={() => {
                  const guest = newTeamSizeGuestCount.trim();
                  const evt = newTeamSizeEventType.trim();
                  if (!guest || !evt) {
                    setIsAddTeamSizeRowOpen(false);
                    return;
                  }
                  setTeamSizeRows((prev) => [
                    ...prev,
                    {
                      guestCount: guest,
                      eventType: evt,
                      photographer: '',
                      cinematographer: '',
                      drone: '',
                      notes: '',
                    },
                  ]);
                  setIsAddTeamSizeRowOpen(false);
                }}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}

      {isAddAdditionalFieldOpen && (
        <div
          className="org-detail-modal-overlay"
          onClick={() => setIsAddAdditionalFieldOpen(false)}
        >
          <div
            className="org-detail-add-event-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="org-detail-add-event-title">Add additional field</h3>
            <input
              type="text"
              className="org-detail-input"
              placeholder="Enter field label"
              value={newAdditionalFieldName}
              onChange={(e) => setNewAdditionalFieldName(e.target.value)}
            />
            <select
              className="org-detail-input"
              value={newAdditionalFieldType}
              onChange={(e) =>
                setNewAdditionalFieldType(e.target.value as AdditionalCustomFieldType)
              }
            >
              <option value="text">Text</option>
              <option value="number">Integer</option>
              <option value="mixed">Combined</option>
            </select>
            <div className="org-detail-add-event-actions">
              <button
                type="button"
                className="org-detail-add-event-cancel"
                onClick={() => setIsAddAdditionalFieldOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="org-detail-add-event-save"
                onClick={() => {
                  const trimmed = newAdditionalFieldName.trim();
                  if (!trimmed) {
                    setIsAddAdditionalFieldOpen(false);
                    return;
                  }
                  setAdditionalCustomFields((prev) => [
                    ...prev,
                    {
                      id: Date.now(),
                      label: trimmed,
                      type: newAdditionalFieldType,
                      value: '',
                    },
                  ]);
                  setIsAddAdditionalFieldOpen(false);
                }}
              >
                Add field
              </button>
            </div>
          </div>
        </div>
      )}
      {isAddMemberOpen && (
        <div
          className="org-detail-modal-overlay"
          onClick={() => setIsAddMemberOpen(false)}
        >
          <div
            className="org-detail-add-event-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="org-detail-add-event-title">Add team member</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <FieldRow
                label="Team member"
                value={newMemberName}
                onChange={setNewMemberName}
              />
              <FieldRow
                label="Designation"
                value={newMemberDesignation}
                onChange={setNewMemberDesignation}
              />
              <FieldRow
                label="Instagram ID"
                value={newMemberInstagram}
                onChange={setNewMemberInstagram}
              />
            </div>
            <div className="org-detail-add-event-actions">
              <button
                type="button"
                className="org-detail-add-event-cancel"
                onClick={() => setIsAddMemberOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="org-detail-add-event-save"
                onClick={handleConfirmAddMember}
                disabled={!newMemberName.trim()}
              >
                Add
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface FieldRowProps {
  label: string;
  value: string;
  type?: 'text' | 'date';
  onChange: (value: string) => void;
  disabled?: boolean;
}

function FieldRow({ label, value, type = 'text', onChange, disabled = false }: FieldRowProps) {
  return (
    <div className="org-detail-field-row">
      <div className="org-detail-field-label">{label}</div>
      <div className="org-detail-field-input-wrapper">
        <input
          type={type}
          className="org-detail-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
        />
      </div>
    </div>
  );
}

interface SelectRowOption {
  value: string;
  label: string;
}

interface SelectRowProps {
  label: string;
  value: string;
  options: SelectRowOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

function SelectRow({
  label,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  disabled = false,
}: SelectRowProps) {
  const isPlaceholder = value === '';
  return (
    <div className="org-detail-field-row">
      <div className="org-detail-field-label">{label}</div>
      <div className="org-detail-field-input-wrapper">
        <select
          className={`org-detail-input${isPlaceholder ? ' org-detail-input-placeholder' : ''}`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
        >
          {placeholder !== '' && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

interface LinkFieldRowProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

function LinkFieldRow({ label, value, onChange, disabled = false }: LinkFieldRowProps) {
  const trimmed = value.trim();
  const hasLink = trimmed.length > 0;
  const href = hasLink
    ? trimmed.startsWith('http://') || trimmed.startsWith('https://')
      ? trimmed
      : `https://${trimmed}`
    : '#';

  return (
    <div className="org-detail-field-row org-detail-link-row">
      <div className="org-detail-field-label">{label}</div>
      <div className="org-detail-field-input-wrapper">
        {disabled ? (
          hasLink ? (
            <div className="org-detail-link-preview">
              <span className="org-detail-link-icon">🔗</span>
              <a href={href} target="_blank" rel="noopener noreferrer">
                {trimmed}
              </a>
            </div>
          ) : (
            <input
              type="text"
              className="org-detail-input"
              value=""
              placeholder="Paste or type a URL"
              readOnly
              disabled
            />
          )
        ) : (
          <input
            type="text"
            className="org-detail-input"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="Paste or type a URL"
          />
        )}
      </div>
    </div>
  );
}

const PDF_MAX_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const ADDITIONAL_INFO_FILE_ACCEPT = 'application/pdf,.pdf,image/png,image/jpeg,image/jpg,image/gif,image/webp,.png,.jpg,.jpeg,.gif,.webp';
const ADDITIONAL_INFO_ALLOWED_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp'];

interface AdditionalInfoFileFieldRowProps {
  label: string;
  value: string;
  disabled?: boolean;
  onUpload: (file: File) => Promise<void>;
}

function AdditionalInfoFileFieldRow({
  label,
  value,
  disabled = false,
  onUpload,
}: AdditionalInfoFileFieldRowProps) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    if (!ADDITIONAL_INFO_ALLOWED_TYPES.includes(file.type)) {
      setUploadError('Please upload a PDF or image file (PNG, JPG, GIF, WebP).');
      return;
    }
    if (file.size > PDF_MAX_SIZE_BYTES) {
      setUploadError('File size must be 10MB or less.');
      return;
    }
    setUploading(true);
    try {
      await onUpload(file);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setUploadError(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const displayFileName = value
    ? (() => {
        try {
          const segment = value.split('/').pop()?.split('?')[0] ?? '';
          const decoded = decodeURIComponent(segment);
          const afterSlash = decoded.includes('/') ? decoded.slice(decoded.lastIndexOf('/') + 1) : decoded;
          const parts = afterSlash.split('-');
          return parts.length >= 3 ? parts.slice(2).join('-') : afterSlash;
        } catch {
          return value.split('/').pop()?.split('?')[0] || 'View file';
        }
      })()
    : null;
  const viewLikeVendor = disabled && !!value.trim();

  return (
    <div
      className={
        viewLikeVendor
          ? 'org-detail-field-row org-detail-link-row'
          : 'org-detail-field-row org-detail-pdf-row'
      }
    >
      <div className="org-detail-field-label">{label}</div>
      <div className="org-detail-field-input-wrapper org-detail-pdf-input-wrapper">
        {uploading && (
          <div className="org-detail-pdf-loader-overlay">
            <Loader message="Uploading…" size="small" />
          </div>
        )}
        <div className={viewLikeVendor ? undefined : 'org-detail-pdf-actions'}>
          {!value ? (
            <>
              {disabled ? (
                <input
                  type="text"
                  className="org-detail-input"
                  value=""
                  placeholder="No file uploaded"
                  readOnly
                  disabled
                />
              ) : (
                <>
                  <button
                    type="button"
                    className="org-detail-pdf-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    {uploading ? 'Uploading…' : 'Upload file'}
                  </button>
                  <input
                    type="file"
                    accept={ADDITIONAL_INFO_FILE_ACCEPT}
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                    disabled={uploading}
                  />
                </>
              )}
            </>
          ) : (
            <>
              {disabled ? (
                <div className="org-detail-link-preview org-detail-file-link-preview">
                  <span className="org-detail-link-icon">🔗</span>
                  <a href={value.trim()} target="_blank" rel="noopener noreferrer">
                    {displayFileName ?? value.trim()}
                  </a>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    className="org-detail-input"
                    value={displayFileName ?? ''}
                    readOnly
                  />
                  <a href={value.trim()} target="_blank" rel="noopener noreferrer" className="org-detail-pdf-view-link">
                    View
                  </a>
                  <button
                    type="button"
                    className="org-detail-pdf-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    {uploading ? 'Uploading…' : 'Upload new file'}
                  </button>
                  <input
                    type="file"
                    accept={ADDITIONAL_INFO_FILE_ACCEPT}
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                    disabled={uploading}
                  />
                </>
              )}
            </>
          )}
        </div>
        {uploadError && (
          <div className="org-detail-pdf-error" style={{ color: '#dc2626', fontSize: 13, marginTop: 4 }}>
            {uploadError}
          </div>
        )}
      </div>
    </div>
  );
}

interface PdfFieldRowProps {
  label: string;
  value: string;
  disabled?: boolean;
  onUpload: (file: File) => Promise<void>;
  onRemove?: () => Promise<void>;
}

function PdfFieldRow({
  label,
  value,
  disabled = false,
  onUpload,
  onRemove,
}: PdfFieldRowProps) {
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    if (file.type !== 'application/pdf') {
      setUploadError('Please upload a PDF file.');
      return;
    }
    if (file.size > PDF_MAX_SIZE_BYTES) {
      setUploadError('File size must be 10MB or less.');
      return;
    }
    setUploading(true);
    try {
      await onUpload(file);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setUploadError(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemove = async () => {
    if (!onRemove) return;
    setRemoving(true);
    setUploadError(null);
    try {
      await onRemove();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Remove failed.';
      setUploadError(msg);
    } finally {
      setRemoving(false);
    }
  };

  /** Extract display filename only (e.g. "flightticket.pdf" from path like ".../client-data%2F1773078805396-8575937d-flightticket.pdf"). */
  const displayFileName = value
    ? (() => {
        try {
          const segment = value.split('/').pop()?.split('?')[0] ?? '';
          const decoded = decodeURIComponent(segment);
          const afterSlash = decoded.includes('/') ? decoded.slice(decoded.lastIndexOf('/') + 1) : decoded;
          const parts = afterSlash.split('-');
          return parts.length >= 3 ? parts.slice(2).join('-') : afterSlash;
        } catch {
          return value.split('/').pop()?.split('?')[0] || 'View PDF';
        }
      })()
    : null;
  const isLoading = uploading || removing;
  /** View mode with file: same row styling as VENDOR DATA (link row + icon + URL). */
  const viewLikeVendor = disabled && !!value.trim();

  return (
    <div
      className={
        viewLikeVendor
          ? 'org-detail-field-row org-detail-link-row'
          : 'org-detail-field-row org-detail-pdf-row'
      }
    >
      <div className="org-detail-field-label">{label}</div>
      <div className="org-detail-field-input-wrapper org-detail-pdf-input-wrapper">
        {isLoading && (
          <div className="org-detail-pdf-loader-overlay">
            <Loader
              message={uploading ? 'Uploading PDF…' : 'Removing…'}
              size="small"
            />
          </div>
        )}
        <div className={viewLikeVendor ? undefined : 'org-detail-pdf-actions'}>
          {!value ? (
            <>
              {disabled ? (
                <input
                  type="text"
                  className="org-detail-input"
                  value=""
                  placeholder="No PDF uploaded"
                  readOnly
                  disabled
                />
              ) : (
                <>
                  <button
                    type="button"
                    className="org-detail-pdf-upload-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploading}
                  >
                    {uploading ? 'Uploading…' : 'Upload PDF'}
                  </button>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    ref={fileInputRef}
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                    disabled={uploading}
                  />
                </>
              )}
            </>
          ) : (
            <>
              {disabled ? (
                <div className="org-detail-link-preview">
                  <span className="org-detail-link-icon">🔗</span>
                  <a href={value.trim()} target="_blank" rel="noopener noreferrer">
                    {value.trim()}
                  </a>
                </div>
              ) : (
                <input
                  type="text"
                  className="org-detail-input"
                  value={displayFileName ?? ''}
                  readOnly
                />
              )}
              {onRemove && (
                <button
                  type="button"
                  className="org-detail-pdf-remove-btn"
                  onClick={handleRemove}
                  disabled={removing}
                >
                  {removing ? 'Removing…' : 'Remove'}
                </button>
              )}
            </>
          )}
        </div>
        {uploadError && (
          <div className="org-detail-pdf-error" style={{ color: '#dc2626', fontSize: 13, marginTop: 4 }}>
            {uploadError}
          </div>
        )}
      </div>
    </div>
  );
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function toDateOnly(value: string | null | undefined): string {
  if (!value) return '';
  // Handles "YYYY-MM-DD" and "YYYY-MM-DDTHH:mm:ss" shapes.
  return value.includes('T') ? value.split('T')[0] : value;
}

function cloneFormState(state: OrganizationDetailFormState): OrganizationDetailFormState {
  // Safe for this form state (plain JSON data).
  return JSON.parse(JSON.stringify(state)) as OrganizationDetailFormState;
}

function pickSectionFormPatch(
  section: SectionKey,
  source: OrganizationDetailFormState,
): Partial<OrganizationDetailFormState> {
  switch (section) {
    case 'summary':
      return {
        vendorName: source.vendorName,
        personalPhone: source.personalPhone,
        instagramId: source.instagramId,
        orgManagerName: source.orgManagerName,
      };
    case 'details':
      return {
        vendorName: source.vendorName,
        studioOrOffice: source.studioOrOffice,
        baseLocation: source.baseLocation,
        category: source.category,
        personalPhone: source.personalPhone,
        operationalNumber: source.operationalNumber,
        instagramId: source.instagramId,
        instagramPassword: source.instagramPassword,
        email: source.email,
        onboardingDate: source.onboardingDate,
        teamSize: source.teamSize,
        onboardingFee: source.onboardingFee,
        orgManagerName: source.orgManagerName,
      };
    case 'asset':
      return {
        assetPhoneModel: source.assetPhoneModel,
        assetPhoneIssuedBy: source.assetPhoneIssuedBy,
        assetSimCard: source.assetSimCard,
        assetSimIssuedBy: source.assetSimIssuedBy,
        assetIssuedOn: source.assetIssuedOn,
      };
    case 'about':
      return { about: source.about };
    case 'pricing':
      return {
        eventPricingCurrent: cloneFormState(source).eventPricingCurrent,
        eventPricingUpcoming: cloneFormState(source).eventPricingUpcoming,
      };
    case 'vendor':
      return {
        vendorMasterDataUrl: source.vendorMasterDataUrl,
        calendarSheetUrl: source.calendarSheetUrl,
      };
    case 'client':
      return {
        quoteFormatUrl: source.quoteFormatUrl,
        contractFormatUrl: source.contractFormatUrl,
      };
    case 'additional':
      return {
        additionalStartingPriceTwoDayWedding: source.additionalStartingPriceTwoDayWedding,
        additionalWeddingPerDay: source.additionalWeddingPerDay,
        additionalTurnaroundTime: source.additionalTurnaroundTime,
        additionalPhotographyStyle: source.additionalPhotographyStyle,
        additionalTravelAccommodationCharges: source.additionalTravelAccommodationCharges,
        additionalVendorContractUrl: source.additionalVendorContractUrl,
        additionalVendorLogoUrl: source.additionalVendorLogoUrl,
      };
    case 'teamSize':
      return {};
    case 'teamMembers':
      return { teamMembers: cloneFormState(source).teamMembers };
    default:
      return {};
  }
}

/** Format for LocalDateTime (onboardingDate): yyyy-MM-dd'T'HH:mm:ss. Avoids duplicate T+time. */
function toIsoDateTimeOrNull(value: string | null): string | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  const dateOnly = trimmed.includes('T') ? trimmed.split('T')[0] : trimmed;
  if (!dateOnly) return null;
  return `${dateOnly}T00:00:00`;
}

function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/,/g, '');
  const value = Number(normalized);
  return Number.isNaN(value) ? null : value;
}

function buildAssetUpdatePayload(form: OrganizationDetailFormState): {
  phoneModel?: string | null;
  phoneIssuedBy?: string | null;
  simCard?: string | null;
  simIssuedBy?: string | null;
  issuedOn?: string | null;
} {
  return {
    phoneModel: emptyToNull(form.assetPhoneModel),
    phoneIssuedBy: emptyToNull(form.assetPhoneIssuedBy),
    simCard: emptyToNull(form.assetSimCard),
    simIssuedBy: emptyToNull(form.assetSimIssuedBy),
    issuedOn: form.assetIssuedOn.trim() ? toDateOnly(form.assetIssuedOn) : null,
  };
}

/** Sanitize pricing row for API (strip frontend-only display fields) */
function sanitizePricingRow(row: OrganizationEventPricingRow): OrganizationEventPricingRow {
  const sanitizeArtist = (p: typeof row.primary) => {
    if (!p) return p;
    const { basePriceDisplay, destinationPriceDisplay, additionalMakeupPriceDisplay, ...rest } = p as any;
    return rest;
  };
  return {
    code: row.code,
    label: row.label,
    primary: sanitizeArtist(row.primary) ?? null,
    senior: sanitizeArtist(row.senior) ?? null,
    junior: sanitizeArtist(row.junior) ?? null,
  };
}

function buildEventPricingPayload(
  eventPricingCurrent: OrganizationEventPricingRow[],
  eventPricingUpcoming: OrganizationEventPricingRow[],
  isMakeupCategory: boolean,
): {
  eventPricing?: OrganizationEventPricingRow[] | null;
  eventPricingCurrent?: OrganizationEventPricingRow[] | null;
  eventPricingUpcoming?: OrganizationEventPricingRow[] | null;
} {
  const current = eventPricingCurrent.map(sanitizePricingRow);
  const upcoming = eventPricingUpcoming.map(sanitizePricingRow);
  if (isMakeupCategory) {
    return { eventPricing: null, eventPricingCurrent: current, eventPricingUpcoming: upcoming };
  }
  return { eventPricing: current, eventPricingCurrent: null, eventPricingUpcoming: null };
}

function buildVendorUpdatePayload(form: OrganizationDetailFormState): {
  vendorName?: string | null;
  username?: string | null;
  about?: string | null;
  contactNumber: string | null;
  officeStudioLocation: string | null;
  baseLocation: string | null;
  officialNumber: string | null;
  emailId: string | null;
  onboardingDate: string | null;
  teamSize: number | null;
  onboardingFee: number | null;
} {
  const teamSize =
    form.teamSize.trim() === ''
      ? null
      : Number.isNaN(Number(form.teamSize.trim()))
      ? null
      : Number(form.teamSize.trim());

  const username = emptyToNull(form.instagramId);

  return {
    vendorName: emptyToNull(form.vendorName),
    ...(username ? { username } : {}),
    about: emptyToNull(form.about),
    contactNumber: emptyToNull(form.personalPhone),
    officeStudioLocation: emptyToNull(form.studioOrOffice),
    baseLocation: emptyToNull(form.baseLocation),
    officialNumber: emptyToNull(form.operationalNumber),
    emailId: emptyToNull(form.email),
    onboardingDate: toIsoDateTimeOrNull(emptyToNull(form.onboardingDate)),
    teamSize,
    onboardingFee: parseNullableNumber(form.onboardingFee),
  };
}

/** Merge backend pricing rows with default rows so all options stay visible. */
function mergeWithDefaultRows(
  backendRows: OrganizationEventPricingRow[],
  defaultRows: OrganizationEventPricingRow[],
): OrganizationEventPricingRow[] {
  const byCode = new Map<string, OrganizationEventPricingRow>();
  for (const row of backendRows) {
    const key = (row.code ?? '').trim().toLowerCase();
    if (key) byCode.set(key, row);
  }
  const result: OrganizationEventPricingRow[] = [];
  const seen = new Set<string>();
  for (const def of defaultRows) {
    const key = (def.code ?? '').trim().toLowerCase();
    seen.add(key);
    const backend = key ? byCode.get(key) : null;
    result.push(
      backend
        ? { ...def, primary: backend.primary ?? null, senior: backend.senior ?? null, junior: backend.junior ?? null }
        : { ...def, primary: null, senior: null, junior: null },
    );
  }
  for (const row of backendRows) {
    const key = (row.code ?? '').trim().toLowerCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(row);
    }
  }
  return result;
}

function mapResponseToForm(data: OrganizationWithDetailsResponse): OrganizationDetailFormState {
  const organization = data.organization;

  // Build pricing rows for both "current" and "upcoming" tables.
  // Always merge with default rows so all options stay visible after save.
  const categoryCode = (organization.category || '').toUpperCase();

  const isResourceCategory =
    categoryCode === 'PHOTOGRAPHY' ||
    categoryCode === 'PLANNING' ||
    categoryCode === 'DECOR' ||
    categoryCode === 'BTS' ||
    categoryCode === 'PLANNING_AND_DECOR';

  const defaultRows = isResourceCategory ? PHOTOGRAPHY_DEFAULT_RESOURCES : DEFAULT_EVENT_ROWS;

  const hasCurrent = (data.eventPricingCurrent ?? []).length > 0;
  const hasUpcoming = (data.eventPricingUpcoming ?? []).length > 0;
  const hasEventPricing = (data.eventPricing ?? []).length > 0;

  let eventPricingCurrent: OrganizationEventPricingRow[];
  let eventPricingUpcoming: OrganizationEventPricingRow[];

  if (hasCurrent && hasUpcoming) {
    eventPricingCurrent = mergeWithDefaultRows(data.eventPricingCurrent!, defaultRows);
    eventPricingUpcoming = mergeWithDefaultRows(data.eventPricingUpcoming!, defaultRows);
  } else if (hasCurrent) {
    eventPricingCurrent = mergeWithDefaultRows(data.eventPricingCurrent!, defaultRows);
    eventPricingUpcoming = eventPricingCurrent.map((row) => ({
      code: row.code,
      label: row.label,
      primary: null,
      senior: null,
      junior: null,
    }));
  } else if (hasEventPricing) {
    eventPricingCurrent = mergeWithDefaultRows(data.eventPricing!, defaultRows);
    eventPricingUpcoming = eventPricingCurrent.map((row) => ({
      code: row.code,
      label: row.label,
      primary: null,
      senior: null,
      junior: null,
    }));
  } else {
    eventPricingCurrent = defaultRows.map((row) => ({
      code: row.code,
      label: row.label,
      primary: null,
      senior: null,
      junior: null,
    }));
    eventPricingUpcoming = eventPricingCurrent.map((row) => ({
      code: row.code,
      label: row.label,
      primary: null,
      senior: null,
      junior: null,
    }));
  }

  const teamMembers: OrganizationTeamMember[] =
    data.teamMembers && data.teamMembers.length > 0
      ? data.teamMembers
      : [];

  return {
    // Vendor name now comes from a dedicated backend field.
    vendorName: data.vendorName ?? '',
    personalPhone: data.personalPhone ?? '',
    instagramId: data.instagramId ?? '',
    instagramPassword: '',
    // Default Org Manager to the organization owner from the list page.
    orgManagerName: data.orgManagerName ?? organization.owner?.displayName ?? '',
    studioOrOffice: data.studioOrOffice ?? '',
    baseLocation: data.baseLocation ?? '',
    teamSize: data.teamSize != null ? String(data.teamSize) : '',
    category: organization.category ?? '',
    operationalNumber: data.operationalNumber ?? '',
    email: data.email ?? organization.address ?? '',
    onboardingDate: toDateOnly(data.onboardingDate) ?? '',
    onboardingFee: data.onboardingFee ?? '',
    assetPhoneModel: data.assetInfo?.phoneModel ?? '',
    assetSimCard: data.assetInfo?.simCard ?? '',
    assetIssuedOn: toDateOnly(data.assetInfo?.issuedOn) ?? '',
    assetPhoneIssuedBy: data.assetInfo?.phoneIssuedBy ?? '',
    assetSimIssuedBy: data.assetInfo?.simIssuedBy ?? '',
    about: data.about ?? '',
    eventPricingCurrent,
    eventPricingUpcoming,
    vendorMasterDataUrl: data.links?.vendorMasterDataUrl ?? '',
    calendarSheetUrl: data.links?.calendarSheetUrl ?? '',
    quoteFormatUrl: data.links?.quoteFormatUrl ?? '',
    contractFormatUrl: data.links?.contractFormatUrl ?? '',
    teamMembers,
    additionalStartingPriceTwoDayWedding: '',
    additionalWeddingPerDay: '',
    additionalTurnaroundTime: '',
    additionalPhotographyStyle: '',
    additionalTravelAccommodationCharges: '',
    additionalVendorContractUrl: '',
    additionalVendorLogoUrl: '',
  };
}

// Parse free-form amount input into a number (or null) supporting:
// - plain numbers: "30000"
// - with commas: "30,000"
// - "k" suffix: "30k" => 30000
// - "l" / "L" / "lac" / "lakh" suffix: "1L" => 100000
function parseAmountInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase().replace(/,/g, '');

  let multiplier = 1;
  let numericPart = lower;

  if (lower.endsWith('k')) {
    multiplier = 1000;
    numericPart = lower.slice(0, -1);
  } else if (lower.endsWith('l') || lower.endsWith('lac') || lower.endsWith('lakh')) {
    multiplier = 100000;
    numericPart = lower.replace(/lakh$|lac$|l$/,'');
  }

  const value = Number(numericPart.trim());
  if (Number.isNaN(value)) return null;
  return value * multiplier;
}

// Format a number as Indian-style currency grouping, e.g. 30000 -> "30,000"
function formatAmount(value: number): string {
  return value.toLocaleString('en-IN');
}

interface ClickableSectionBodyProps {
  section: SectionKey;
  isEditing: boolean;
  onEnterEdit: (s: SectionKey) => void;
  children: React.ReactNode;
  className?: string;
}

function ClickableSectionBody({
  section,
  isEditing,
  onEnterEdit,
  children,
  className = '',
}: ClickableSectionBodyProps) {
  const handleClick = () => {
    if (!isEditing) onEnterEdit(section);
  };
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onEnterEdit(section);
    }
  };
  return (
    <div
      className={`org-detail-section-body ${className}`.trim()}
      style={{ position: 'relative' }}
    >
      {children}
      {!isEditing && (
        <div
          className="org-detail-section-body-overlay"
          onClick={handleClick}
          onKeyDown={handleKeyDown}
          role="button"
          tabIndex={0}
          aria-label={`Click to edit ${section} section`}
        />
      )}
    </div>
  );
}

interface SectionHeaderProps {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  isEditing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  saving: boolean;
  inline?: boolean;
}

function SectionHeader({
  title,
  expanded,
  onToggle,
  isEditing,
  onEdit,
  onCancel,
  onSave,
  saving,
  inline = false,
}: SectionHeaderProps) {
  return (
    <div
      className={`org-detail-section-header${inline ? ' org-detail-section-header-inline' : ''}`}
      onClick={onToggle}
      style={{ cursor: 'pointer' }}
    >
      <span className="org-detail-section-title">
        {expanded ? '▼' : '▶'} {title}
      </span>
      <div className="org-detail-section-actions" onClick={(e) => e.stopPropagation()}>
        {!isEditing ? (
          <button
            type="button"
            className="org-detail-section-action-btn"
            onClick={onEdit}
            disabled={saving}
          >
            Edit
          </button>
        ) : (
          <>
            <button
              type="button"
              className="org-detail-section-action-btn"
              onClick={onCancel}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="org-detail-section-action-btn primary"
              onClick={onSave}
              disabled={saving}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

