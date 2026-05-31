import { useState } from 'react';
import './BrideDetails.css';
import { personsApi } from '../services/api';
import { pipelinesApi } from '../services/pipelines';
import { organizationsApi } from '../services/organizations';
import type { Deal, DealStatus } from '../types/deal';
import type { Person } from '../types/person';
import type { Pipeline } from '../types/pipeline';
import type { Organization } from '../types/organization';
import { exportBrideDetailsToExcel, type BrideDetailsRow } from '../utils/exportBrideDetailsToExcel';

type BrideCategoryKey = 'Photography' | 'Makeup' | 'Planning & Decor';

interface BrideDetailsData {
  persons: Person[];
  deals: Deal[];
  pipelines: Pipeline[];
  organizations: Organization[];
}

const ONE_MONTH_DAYS = 30;

const BRIDE_CATEGORIES: { key: BrideCategoryKey; description: string }[] = [
  {
    key: 'Photography',
    description: 'Export brides and deals linked to photography pipelines.',
  },
  {
    key: 'Makeup',
    description: 'Export brides and deals linked to makeup pipelines.',
  },
  {
    key: 'Planning & Decor',
    description: 'Export brides and deals linked to planning and decor pipelines.',
  },
];

const parseDate = (value?: string | null): Date | null => {
  if (!value) return null;

  let date: Date | null = null;

  // Try YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    date = new Date(value);
  } else if (value.includes('/')) {
    // Try DD/MM/YYYY
    const parts = value.split('/');
    if (parts.length === 3) {
      const [d, m, y] = parts;
      date = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
    }
  } else {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      date = parsed;
    }
  }

  if (!date || Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
};

const getDaysFromToday = (value?: string | null): number | null => {
  const target = parseDate(value);
  if (!target) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const diffMs = target.getTime() - today.getTime();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
};

const normalizeCategoryLabel = (category?: string | null): BrideCategoryKey | null => {
  if (!category) return null;
  const value = category.trim().toLowerCase();
  if (!value) return null;

  if (value.includes('photo')) return 'Photography';
  if (value.includes('make')) return 'Makeup';
  if (value.includes('plan') || value.includes('decor')) return 'Planning & Decor';

  return null;
};

const getReadableStatus = (status: DealStatus): string => {
  if (status === 'WON') return 'Won';
  if (status === 'IN_PROGRESS') return 'In Progress';
  return status;
};

const buildBrideRowsForCategory = (
  data: BrideDetailsData,
  categoryKey: BrideCategoryKey,
): BrideDetailsRow[] => {
  const personById = new Map<number, Person>();
  data.persons.forEach((p) => {
    personById.set(p.id, p);
  });

  const pipelineById = new Map<number, Pipeline>();
  data.pipelines.forEach((p) => {
    pipelineById.set(p.id, p);
  });

  const organizationById = new Map<number, Organization>();
  data.organizations.forEach((org) => {
    organizationById.set(org.id, org);
  });

  interface Aggregated {
    person: Person;
    deals: Deal[];
    pipelines: Pipeline[];
    organizationIds: Set<number>;
  }

  const aggregatedByPerson = new Map<number, Aggregated>();

  data.deals.forEach((deal) => {
    if (!deal.personId) return;
    if (!deal.pipelineId) return;
    if (deal.status !== 'IN_PROGRESS' && deal.status !== 'WON') return;

    const pipeline = pipelineById.get(deal.pipelineId);
    if (!pipeline) return;

    const normalizedCategory = normalizeCategoryLabel(pipeline.category || undefined);
    if (!normalizedCategory || normalizedCategory !== categoryKey) return;

    const person = personById.get(deal.personId);
    if (!person) return;

    const existing = aggregatedByPerson.get(person.id);
    if (!existing) {
      aggregatedByPerson.set(person.id, {
        person,
        deals: [deal],
        pipelines: [pipeline],
        organizationIds: new Set(deal.organizationId ? [deal.organizationId] : []),
      });
    } else {
      existing.deals.push(deal);
      if (!existing.pipelines.find((p) => p.id === pipeline.id)) {
        existing.pipelines.push(pipeline);
      }
      if (deal.organizationId) {
        existing.organizationIds.add(deal.organizationId);
      }
    }
  });

  const rows: BrideDetailsRow[] = [];

  aggregatedByPerson.forEach(({ person, deals, organizationIds }) => {
    const hasWon = deals.some((d) => d.status === 'WON');
    const allInProgress = deals.every((d) => d.status === 'IN_PROGRESS');

    if (!hasWon && !allInProgress) {
      return;
    }

    const status: DealStatus = hasWon ? 'WON' : 'IN_PROGRESS';

    const personEventDate = person.eventDate || null;
    const dealEventDate =
      deals
        .map((d) => d.eventDate || null)
        .filter((d): d is string => !!d)
        .sort()[0] || null;

    const effectiveEventDate = personEventDate || dealEventDate;

    if (effectiveEventDate) {
      const days = getDaysFromToday(effectiveEventDate);
      if (days !== null && days < ONE_MONTH_DAYS) {
        return;
      }
    }

    // Get organization names from organizationIds
    const organizationNames = Array.from(organizationIds)
      .map((orgId) => {
        const org = organizationById.get(orgId);
        return org?.name || null;
      })
      .filter((name): name is string => !!name)
      .filter((value, index, self) => self.indexOf(value) === index)
      .join(', ');

    // Deal Value: Only from WON deals, and only from organizations where the person won
    const wonDeals = deals.filter((d) => d.status === 'WON');
    let dealValue = 0;
    if (wonDeals.length > 0) {
      // Get deal value from won deals that have organizationId
      const wonDealValues = wonDeals
        .filter((d) => d.organizationId && organizationById.has(d.organizationId))
        .map((d) => d.value || 0);
      if (wonDealValues.length > 0) {
        // Use the first won deal's value (not sum)
        dealValue = wonDealValues[0];
      }
    }

    const firstDeal = deals[0];

    rows.push({
      brideName: person.name || firstDeal.personName || '',
      phoneNumber: person.phone || firstDeal.phoneNumber || '',
      instagramId: person.instagramId || '',
      venue: person.venue || firstDeal.venue || '',
      city: person.city || firstDeal.city || '',
      organizations: organizationNames,
      eventDate: effectiveEventDate || '',
      status: getReadableStatus(status),
      dealValue: dealValue,
    });
  });

  return rows;
};

export default function BrideDetails() {
  const [loadingCategory, setLoadingCategory] = useState<BrideCategoryKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cachedData, setCachedData] = useState<BrideDetailsData | null>(null);

  const loadDataIfNeeded = async (): Promise<BrideDetailsData> => {
    if (cachedData) {
      return cachedData;
    }

    const [personsWithDetails, pipelines, organizations] = await Promise.all([
      personsApi.withDetails({
        page: 0,
        size: 5000,
      }),
      pipelinesApi.list({ active: true, includeStages: false }),
      organizationsApi.list(),
    ]);

    const deals = (personsWithDetails.deals || []) as Deal[];

    const data: BrideDetailsData = {
      persons: personsWithDetails.persons,
      deals,
      pipelines,
      organizations,
    };

    setCachedData(data);
    return data;
  };

  const handleExport = async (category: BrideCategoryKey) => {
    try {
      setError(null);
      setLoadingCategory(category);

      const data = await loadDataIfNeeded();
      const rows = buildBrideRowsForCategory(data, category);

      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `${category.toLowerCase().replace(/\s+/g, '_')}_bride_details_${dateStr}.xlsx`;

      await exportBrideDetailsToExcel(rows, filename);
    } catch (err: any) {
      console.error('Failed to export bride details:', err);
      const message = err?.response?.data?.message || err?.message || 'Failed to export bride details.';
      setError(message);
    } finally {
      setLoadingCategory(null);
    }
  };

  return (
    <div className="bride-details-page">
      <div className="bride-details-header">
        <h1 className="bride-details-title">Bride Details Export</h1>
        <p className="bride-details-subtitle">
          Download Excel sheets with combined data from Bride and Deals filtered by category and status.
        </p>
      </div>

      <div className="bride-details-grid">
        {BRIDE_CATEGORIES.map(({ key, description }) => (
          <div key={key} className="bride-details-card">
            <div className="bride-details-card-header">
              <div className="bride-details-card-title">{key}</div>
              <span className="bride-details-card-tag">Category</span>
            </div>
            <div className="bride-details-card-body">{description}</div>
            <div className="bride-details-actions">
              <button
                type="button"
                className="bride-details-export-button"
                onClick={() => handleExport(key)}
                disabled={loadingCategory === key}
              >
                <svg
                  className="bride-details-export-icon"
                  viewBox="0 0 20 20"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M5 10L10 15L15 10"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M10 4V14.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {loadingCategory === key ? 'Exporting...' : 'Export to Excel'}
              </button>
            </div>
            {loadingCategory === key && (
              <div className="bride-details-loading">Fetching bride and deal data…</div>
            )}
            {error && <div className="bride-details-error">{error}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}


