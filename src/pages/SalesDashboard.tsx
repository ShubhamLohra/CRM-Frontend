import { useEffect, useMemo, useState } from 'react';
import './RoleDashboards.css';
import './SalesDashboard.css';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
  Filler,
  type ChartOptions,
} from 'chart.js';
import {
  salesDashboardApi,
  type DealStatusMonthlySummaryResponse,
  type RevenueSummaryResponse,
  type ActivityMonthlySummaryResponse,
  type PipelinePerformanceResponse,
  type DashboardSummaryResponse,
  type LostReasonsData,
  type LostReasonsByOrganizationData,
  type LostReasonSlice,
  type LostDealsByStagePerOrganizationData,
  type TargetVsAchievementResponse,
  type SalesDashboardQuery,
} from '../services/salesDashboard';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  ArcElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
  Filler,
);

const PIPELINE_PALETTE = [
  '#f59e0b', '#0ea5e9', '#a855f7', '#22c55e', '#ec4899',
  '#6366f1', '#f97316', '#14b8a6', '#e11d48', '#eab308',
];

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** X-axis order for lost-deals-by-stage line chart (matches pipeline stage sequence). */
const LOST_DEALS_STAGE_RANK: Record<string, number> = {
  'lead in': 0,
  qualified: 1,
  'contact made': 2,
  'follow up': 3,
  'meeting schedule': 4,
  'meeting scheduled': 4,
  'contract shared': 5,
  diversion: 6,
};

function sortStagesByPipelineOrder<
  T extends { stageName: string; pipelineName?: string },
>(stages: T[]): T[] {
  const rank = (stageName: string) => {
    const n = stageName.trim().toLowerCase();
    if (n in LOST_DEALS_STAGE_RANK) return LOST_DEALS_STAGE_RANK[n];
    return 1000;
  };
  return [...stages].sort((a, b) => {
    const ra = rank(a.stageName);
    const rb = rank(b.stageName);
    if (ra !== rb) return ra - rb;
    const byName = (a.stageName || '').localeCompare(b.stageName || '', undefined, { sensitivity: 'base' });
    if (byName !== 0) return byName;
    return (a.pipelineName || '').localeCompare(b.pipelineName || '', undefined, { sensitivity: 'base' });
  });
}

const formatCurrency = (value: number | null | undefined): string => {
  if (value == null) return '-';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
};

export default function SalesDashboard() {
  const [dashSummary, setDashSummary] = useState<DashboardSummaryResponse | null>(null);
  const [monthlyStatus, setMonthlyStatus] = useState<DealStatusMonthlySummaryResponse | null>(null);
  const [activityMonthly, setActivityMonthly] = useState<ActivityMonthlySummaryResponse | null>(null);
  const [revenueSummary, setRevenueSummary] = useState<RevenueSummaryResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [performanceView, setPerformanceView] = useState<'deals' | 'activity'>('deals');
  const [metric, setMetric] = useState<'deals' | 'amount'>('deals');
  const [activityMetric, setActivityMetric] = useState<'count' | 'minutes'>('count');
  const [selectedPipeline, setSelectedPipeline] = useState<number>(0);
  const [pipelinePerformance, setPipelinePerformance] = useState<PipelinePerformanceResponse | null>(null);
  const [targetVsAchievement, setTargetVsAchievement] = useState<TargetVsAchievementResponse | null>(null);
  const [pipelineStatus, setPipelineStatus] = useState<'won' | 'lost' | 'inProgress'>('won');
  const [pipelineMetric, setPipelineMetric] = useState<'count' | 'amount'>('amount');

  /* Lost reasons (API pie) — organization only; no pipeline filter */
  const [lostReasonView, setLostReasonView] = useState<'aggregate' | 'byOrganization'>('aggregate');
  const [lostReasonsAggregate, setLostReasonsAggregate] = useState<LostReasonsData | null>(null);
  const [lostReasonsByOrg, setLostReasonsByOrg] = useState<LostReasonsByOrganizationData | null>(null);
  const [selectedLostOrgId, setSelectedLostOrgId] = useState<number>(0);
  const [lostReasonsLoading, setLostReasonsLoading] = useState(false);
  const [lostReasonsError, setLostReasonsError] = useState<string | null>(null);

  const [lostByStageData, setLostByStageData] = useState<LostDealsByStagePerOrganizationData | null>(null);
  const [lostByStageOrgId, setLostByStageOrgId] = useState<number>(0);
  const [lostByStageLoading, setLostByStageLoading] = useState(false);
  const [lostByStageError, setLostByStageError] = useState<string | null>(null);
  const [lostByStageMetric, setLostByStageMetric] = useState<'count' | 'value'>('count');

  /** YYYY-MM-DD; both set or both empty — API rejects a single date */
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [filterPipelineId, setFilterPipelineId] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  /** Full list for Pipeline dropdown — always loaded without pipelineId so selection doesn’t shrink the list */
  const [pipelineListForDropdown, setPipelineListForDropdown] = useState<
    { pipelineId: number; pipelineName: string }[]
  >([]);

  const dateFilterInvalid =
    Boolean(filterDateFrom.trim()) !== Boolean(filterDateTo.trim());

  const apiQuery = useMemo((): SalesDashboardQuery => {
    const q: SalesDashboardQuery = {};
    const from = filterDateFrom.trim();
    const to = filterDateTo.trim();
    if (from && to) {
      q.dateFrom = from;
      q.dateTo = to;
    }
    if (filterPipelineId > 0) q.pipelineId = filterPipelineId;
    return q;
  }, [filterDateFrom, filterDateTo, filterPipelineId]);

  const pipelineListQuery = useMemo((): SalesDashboardQuery => {
    const q: SalesDashboardQuery = {};
    const from = filterDateFrom.trim();
    const to = filterDateTo.trim();
    if (from && to) {
      q.dateFrom = from;
      q.dateTo = to;
    }
    return q;
  }, [filterDateFrom, filterDateTo]);

  useEffect(() => {
    if (dateFilterInvalid) return;
    let cancelled = false;
    (async () => {
      try {
        const perf = await salesDashboardApi.getPipelinePerformance(pipelineListQuery);
        if (cancelled) return;
        const rows = perf.pipelines ?? [];
        setPipelineListForDropdown(
          rows.map((p) => ({
            pipelineId: p.pipelineId,
            pipelineName: p.pipelineName || `Pipeline ${p.pipelineId}`,
          })),
        );
      } catch {
        if (!cancelled) setPipelineListForDropdown((prev) => prev);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pipelineListQuery, dateFilterInvalid, refreshKey]);

  useEffect(() => {
    if (dateFilterInvalid) return;
    let cancelled = false;

    const loadDashboard = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const yearStart = `${selectedYear}-01-01`;
        const yearEnd = `${selectedYear}-12-31`;
        const revenueQ: SalesDashboardQuery = {
          ...apiQuery,
          ...(!apiQuery.dateFrom && { dateFrom: yearStart, dateTo: yearEnd }),
        };

        const [summaryData, monthlyData, activityData, revenueData, pipelinePerfData] = await Promise.all([
          salesDashboardApi.getSummary(apiQuery),
          salesDashboardApi.getDealsStatusMonthly(selectedYear, apiQuery),
          salesDashboardApi.getActivitiesMonthly(selectedYear, apiQuery),
          salesDashboardApi.getRevenue(revenueQ),
          salesDashboardApi.getPipelinePerformance(apiQuery),
        ]);

        if (cancelled) return;
        setDashSummary(summaryData);
        setMonthlyStatus(monthlyData);
        setActivityMonthly(activityData);
        setRevenueSummary(revenueData);
        setPipelinePerformance(pipelinePerfData);
        if (filterPipelineId === 0 && pipelinePerfData.pipelines?.length) {
          setPipelineListForDropdown(
            pipelinePerfData.pipelines.map((p) => ({
              pipelineId: p.pipelineId,
              pipelineName: p.pipelineName || `Pipeline ${p.pipelineId}`,
            })),
          );
        }

        try {
          const targets = await salesDashboardApi.getTargetVsAchievement(selectedYear, apiQuery);
          if (!cancelled) setTargetVsAchievement(targets);
        } catch {
          if (!cancelled) setTargetVsAchievement(null);
        }
      } catch (err: any) {
        if (cancelled) return;
        console.error('Failed to load sales dashboard:', err);
        setError(err?.response?.data?.message || err?.message || 'Failed to load dashboard data');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadDashboard();
    return () => { cancelled = true; };
  }, [selectedYear, apiQuery, dateFilterInvalid, refreshKey]);

  useEffect(() => {
    if (dateFilterInvalid) return;
    let cancelled = false;
    const load = async () => {
      setLostReasonsLoading(true);
      setLostReasonsError(null);
      try {
        if (lostReasonView === 'aggregate') {
          const data = await salesDashboardApi.getLostReasons(apiQuery);
          if (!cancelled) {
            setLostReasonsAggregate(data);
            setLostReasonsByOrg(null);
          }
        } else {
          const data = await salesDashboardApi.getLostReasonsByOrganization(apiQuery);
          if (!cancelled) {
            setLostReasonsByOrg(data);
            setLostReasonsAggregate(null);
            const orgs = data.organizations ?? [];
            if (orgs.length) setSelectedLostOrgId((prev) =>
              orgs.some((o) => o.organizationId === prev) ? prev : orgs[0].organizationId,
            );
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setLostReasonsError(err?.response?.data?.message || err?.message || 'Failed to load lost reasons');
          setLostReasonsAggregate(null);
          setLostReasonsByOrg(null);
        }
      } finally {
        if (!cancelled) setLostReasonsLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [lostReasonView, selectedYear, apiQuery, dateFilterInvalid]);

  useEffect(() => {
    if (dateFilterInvalid) return;
    let cancelled = false;
    (async () => {
      setLostByStageLoading(true);
      setLostByStageError(null);
      try {
        const data = await salesDashboardApi.getLostDealsByStagePerOrganization(apiQuery);
        if (cancelled) return;
        setLostByStageData(data);
        const orgs = data.organizations ?? [];
        if (orgs.length) {
          setLostByStageOrgId((prev) =>
            orgs.some((o) => o.organizationId === prev) ? prev : orgs[0].organizationId,
          );
        }
      } catch (err: any) {
        if (!cancelled) {
          setLostByStageError(err?.response?.data?.message || err?.message || 'Failed to load lost deals by stage');
          setLostByStageData(null);
        }
      } finally {
        if (!cancelled) setLostByStageLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [selectedYear, apiQuery, dateFilterInvalid]);

  const selectedLostByStageOrg = useMemo(() => {
    if (!lostByStageData?.organizations?.length) return null;
    return (
      lostByStageData.organizations.find((o) => o.organizationId === lostByStageOrgId) ??
      lostByStageData.organizations[0]
    );
  }, [lostByStageData, lostByStageOrgId]);

  const lostByStagesOrdered = useMemo(
    () => sortStagesByPipelineOrder(selectedLostByStageOrg?.stages ?? []),
    [selectedLostByStageOrg],
  );

  const lostByStageLineData = useMemo(() => {
    const stages = lostByStagesOrdered;
    if (!stages.length) return null;
    const labels = stages.map((s) => s.stageName);
    const isValue = lostByStageMetric === 'value';
    const data = stages.map((s) => (isValue ? s.lostValue : s.lostCount));
    return {
      labels,
      datasets: [
        {
          label: isValue ? 'Lost value' : 'Lost deals',
          data,
          borderColor: '#be185d',
          backgroundColor: 'rgba(190, 24, 93, 0.12)',
          borderWidth: 2,
          pointBackgroundColor: '#be185d',
          pointBorderColor: '#fff',
          pointBorderWidth: 2,
          pointRadius: 5,
          pointHoverRadius: 7,
          tension: 0.25,
          fill: true,
        },
      ],
    };
  }, [lostByStagesOrdered, lostByStageMetric]);

  const lostByStageLineOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: { display: true, position: 'top' as const },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.y ?? 0;
              return lostByStageMetric === 'value' ? formatCurrency(v) : `${v} deals`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Stage', color: '#64748b', font: { size: 12, weight: 700 } },
          grid: { display: false },
          ticks: {
            color: '#64748b',
            maxRotation: 45,
            minRotation: 0,
            autoSkip: true,
            maxTicksLimit: 24,
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(148, 163, 184, 0.15)' },
          ticks: {
            color: '#64748b',
            callback: (value) =>
              lostByStageMetric === 'value' ? formatCurrency(Number(value)) : value,
          },
        },
      },
    }),
    [lostByStageMetric],
  );

  const dealsChartData = useMemo(() => {
    const months = monthlyStatus?.months ?? [];
    if (!months.length) return null;

    const isAmount = metric === 'amount';

    const getMonthValue = (
      monthIndex: number,
      getter: (m: typeof months[0]) => number,
    ) => {
      const row = months.find((m) => m.month === monthIndex + 1);
      return row ? getter(row) : 0;
    };

    return {
      labels: MONTH_LABELS,
      datasets: [
        {
          label: 'Won',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isAmount ? m.wonValue : m.wonCount)),
          ),
          backgroundColor: '#22c55e',
          borderRadius: 4,
        },
        {
          label: 'Lost',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isAmount ? m.lostValue : m.lostCount)),
          ),
          backgroundColor: '#ef4444',
          borderRadius: 4,
        },
        {
          label: 'In Progress',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isAmount ? m.inProgressValue : m.inProgressCount)),
          ),
          backgroundColor: '#facc15',
          borderRadius: 4,
        },
      ],
    };
  }, [monthlyStatus, metric]);

  const activityChartData = useMemo(() => {
    const months = activityMonthly?.months ?? [];
    if (!months.length) return null;

    const isMinutes = activityMetric === 'minutes';

    const getMonthValue = (
      monthIndex: number,
      getter: (m: typeof months[0]) => number,
    ) => {
      const row = months.find((m) => m.month === monthIndex + 1);
      return row ? getter(row) : 0;
    };

    return {
      labels: MONTH_LABELS,
      datasets: [
        {
          label: 'Calls',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isMinutes ? m.totalCallMinutes : m.callCount)),
          ),
          backgroundColor: '#0ea5e9',
          borderRadius: 4,
        },
        {
          label: 'Meetings',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isMinutes ? m.totalMeetingMinutes : m.meetingCount)),
          ),
          backgroundColor: '#a855f7',
          borderRadius: 4,
        },
      ],
    };
  }, [activityMonthly, activityMetric]);

  const chartData = performanceView === 'deals' ? dealsChartData : activityChartData;

  const chartOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'index' as const,
          intersect: false,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          padding: 12,
          callbacks: {
            label: (ctx) => {
              const label = ctx.dataset.label || '';
              const val = ctx.parsed.y ?? 0;
              if (performanceView === 'activity') {
                return activityMetric === 'minutes'
                  ? `${label}: ${val} mins`
                  : `${label}: ${val}`;
              }
              return metric === 'amount'
                ? `${label}: ${formatCurrency(val)}`
                : `${label}: ${val} deals`;
            },
            footer: (items) => {
              if (!items.length) return '';
              const total = items.reduce((sum, item) => sum + (item.parsed.y ?? 0), 0);
              if (performanceView === 'activity') {
                return activityMetric === 'minutes'
                  ? `Total: ${total} mins`
                  : `Total: ${total}`;
              }
              return metric === 'amount'
                ? `Total: ${formatCurrency(total)}`
                : `Total: ${total} deals`;
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          ticks: { color: '#64748b', font: { size: 12 } },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          grid: { color: 'rgba(148, 163, 184, 0.15)' },
          ticks: {
            color: '#64748b',
            font: { size: 11 },
            callback: function (value) {
              if (performanceView === 'deals' && metric === 'amount') return formatCurrency(Number(value));
              return value;
            },
          },
        },
      },
    }),
    [metric, performanceView, activityMetric],
  );

  const formatNumber = (n: number) =>
    new Intl.NumberFormat('en-IN').format(n);

  const revenueDisplay = useMemo(() => {
    if (!revenueSummary) return null;
    if (selectedPipeline > 0) {
      const p = revenueSummary.pipelines.find((pl) => pl.pipelineId === selectedPipeline);
      if (!p) return { totalDeals: 0, totalDealValue: 0, totalCommission: 0 };
      return { totalDeals: p.totalDeals, totalDealValue: p.totalDealValue, totalCommission: p.totalCommission };
    }
    return {
      totalDeals: revenueSummary.totalDeals,
      totalDealValue: revenueSummary.totalDealValue,
      totalCommission: revenueSummary.totalCommission,
    };
  }, [revenueSummary, selectedPipeline]);

  const pipelinePieEntries = useMemo(() => {
    const pipelines = pipelinePerformance?.pipelines ?? [];
    if (!pipelines.length) return [];

    return pipelines.map((p) => {
      let value = 0;
      if (pipelineStatus === 'won') value = pipelineMetric === 'amount' ? p.wonValue : p.wonCount;
      else if (pipelineStatus === 'lost') value = pipelineMetric === 'amount' ? p.lostValue : p.lostCount;
      else value = pipelineMetric === 'amount' ? p.inProgressValue : p.inProgressCount;
      return { name: p.pipelineName, value };
    }).filter((e) => e.value > 0);
  }, [pipelinePerformance, pipelineStatus, pipelineMetric]);

  const pipelinePieData = useMemo(() => {
    if (!pipelinePieEntries.length) return null;
    return {
      labels: pipelinePieEntries.map((e) => e.name),
      datasets: [{
        data: pipelinePieEntries.map((e) => e.value),
        backgroundColor: pipelinePieEntries.map((_, i) => PIPELINE_PALETTE[i % PIPELINE_PALETTE.length]),
        borderColor: 'transparent',
        borderWidth: 0,
      }],
    };
  }, [pipelinePieEntries]);

  const pipelinePieOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const label = ctx.label || '';
              const val = ctx.parsed ?? 0;
              if (!val) return '';
              if (pipelineMetric === 'count') return `${label}: ${val}`;
              return `${label}: ${formatCurrency(val)}`;
            },
          },
        },
      },
      cutout: '0%',
    }),
    [pipelineMetric],
  );

  const pipelinePieTotal = useMemo(
    () => pipelinePieEntries.reduce((s, e) => s + e.value, 0),
    [pipelinePieEntries],
  );

  const lostReasonSlices: LostReasonSlice[] = useMemo(() => {
    if (lostReasonView === 'aggregate' && lostReasonsAggregate?.reasons?.length)
      return lostReasonsAggregate.reasons;
    if (lostReasonView === 'byOrganization' && lostReasonsByOrg && selectedLostOrgId) {
      const o = lostReasonsByOrg.organizations.find((x) => x.organizationId === selectedLostOrgId);
      return o?.reasons ?? [];
    }
    return [];
  }, [lostReasonView, lostReasonsAggregate, lostReasonsByOrg, selectedLostOrgId]);

  const lostReasonTotal = useMemo(() => {
    if (lostReasonView === 'aggregate' && lostReasonsAggregate) return lostReasonsAggregate.totalLostDeals;
    if (lostReasonView === 'byOrganization' && lostReasonsByOrg && selectedLostOrgId) {
      const o = lostReasonsByOrg.organizations.find((x) => x.organizationId === selectedLostOrgId);
      return o?.totalLostDeals ?? 0;
    }
    return 0;
  }, [lostReasonView, lostReasonsAggregate, lostReasonsByOrg, selectedLostOrgId]);

  const lostReasonPieData = useMemo(() => {
    if (!lostReasonSlices.length && lostReasonTotal === 0) return null;
    if (!lostReasonSlices.length) {
      return {
        labels: ['No reasons recorded'],
        datasets: [{
          data: [1],
          backgroundColor: ['#e2e8f0'],
          borderColor: 'transparent',
          borderWidth: 0,
        }],
      };
    }
    return {
      labels: lostReasonSlices.map((r) => r.reason),
      datasets: [{
        data: lostReasonSlices.map((r) => r.count),
        backgroundColor: lostReasonSlices.map((_, i) => PIPELINE_PALETTE[i % PIPELINE_PALETTE.length]),
        borderColor: 'transparent',
        borderWidth: 0,
      }],
    };
  }, [lostReasonSlices, lostReasonTotal]);

  const lostReasonPieOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx) => {
              const i = ctx.dataIndex;
              const r = lostReasonSlices[i];
              if (!r) return '';
              return `${r.reason}: ${r.count} (${Number(r.percentage).toFixed(1)}%)`;
            },
          },
        },
      },
      cutout: '45%',
    }),
    [lostReasonSlices],
  );

  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 5 }, (_, i) => currentYear - i);

  const pipelineFilterOptions = useMemo(() => {
    const m = new Map<number, string>();
    for (const p of pipelineListForDropdown) {
      m.set(p.pipelineId, p.pipelineName);
    }
    if (filterPipelineId > 0 && !m.has(filterPipelineId)) {
      const name =
        pipelinePerformance?.pipelines?.find((x) => x.pipelineId === filterPipelineId)?.pipelineName ??
        revenueSummary?.pipelines?.find((x) => x.pipelineId === filterPipelineId)?.pipelineName ??
        `Pipeline ${filterPipelineId}`;
      m.set(filterPipelineId, name);
    }
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [
    pipelineListForDropdown,
    filterPipelineId,
    pipelinePerformance,
    revenueSummary,
  ]);

  return (
    <div className="role-dashboard-page">
      {/* Year + API filters (dates paired; pipeline = org pipeline) */}
      <div className="sales-toolbar sales-toolbar-filters">
        <div className="sales-year-picker">
          <label htmlFor="year-select">Year</label>
          <select
            id="year-select"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
        </div>
        <div className="sales-filter-dates">
          <label htmlFor="sales-date-from">From</label>
          <input
            id="sales-date-from"
            type="date"
            className="sales-date-input"
            value={filterDateFrom}
            onChange={(e) => setFilterDateFrom(e.target.value)}
          />
          <label htmlFor="sales-date-to">To</label>
          <input
            id="sales-date-to"
            type="date"
            className="sales-date-input"
            value={filterDateTo}
            onChange={(e) => setFilterDateTo(e.target.value)}
          />
        </div>
        <div className="sales-year-picker">
          <label htmlFor="sales-pipeline-filter">Pipeline</label>
          <select
            id="sales-pipeline-filter"
            className="sales-pipeline-select"
            value={filterPipelineId}
            onChange={(e) => setFilterPipelineId(Number(e.target.value))}
          >
            <option value={0}>All pipelines</option>
            {pipelineFilterOptions.map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </div>
      </div>
      {dateFilterInvalid && (
        <div className="sales-filter-hint error" role="alert">
          Set both <strong>From</strong> and <strong>To</strong>, or leave both empty (API requires both dates together).
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="sales-loading">
          <div className="sales-loading-spinner" />
          <span>Loading dashboard...</span>
        </div>
      )}

      {/* Error State */}
      {error && !isLoading && (
        <div className="sales-error">
          <span>{error}</span>
          <button type="button" onClick={() => setRefreshKey((k) => k + 1)}>Retry</button>
        </div>
      )}

      {/* Summary Cards */}
      {!isLoading && !error && dashSummary && (
        <section className="sales-summary-cards">
          <div className="sales-summary-card">
            <div className="sales-summary-dot" style={{ background: '#22c55e' }} />
            <div className="sales-summary-info">
              <span className="sales-summary-label">Won</span>
              <span className="sales-summary-count">{dashSummary.wonDeals} deals</span>
            </div>
            <span className="sales-summary-value">{formatCurrency(dashSummary.wonDealValue)}</span>
          </div>
          <div className="sales-summary-card">
            <div className="sales-summary-dot" style={{ background: '#ef4444' }} />
            <div className="sales-summary-info">
              <span className="sales-summary-label">Lost</span>
              <span className="sales-summary-count">{dashSummary.lostDeals} deals</span>
            </div>
            <span className="sales-summary-value">{formatCurrency(dashSummary.lostDealValue)}</span>
          </div>
          <div className="sales-summary-card">
            <div className="sales-summary-dot" style={{ background: '#facc15' }} />
            <div className="sales-summary-info">
              <span className="sales-summary-label">In Progress</span>
              <span className="sales-summary-count">{dashSummary.inProgressDeals} deals</span>
            </div>
            <span className="sales-summary-value">{formatCurrency(dashSummary.inProgressDealValue)}</span>
          </div>
          <div className="sales-summary-card">
            <div className="sales-summary-dot" style={{ background: '#be185d' }} />
            <div className="sales-summary-info">
              <span className="sales-summary-label">Commission</span>
              <span className="sales-summary-count">{formatCurrency(dashSummary.totalCommission)}</span>
            </div>
          </div>
          <div className="sales-summary-card">
            <div className="sales-summary-dot" style={{ background: '#2563eb' }} />
            <div className="sales-summary-info">
              <span className="sales-summary-label">Won value</span>
              <span className="sales-summary-count">{formatCurrency(dashSummary.wonValueYtd)}</span>
            </div>
          </div>
          <div className="sales-summary-card">
            <div className="sales-summary-dot" style={{ background: '#6366f1' }} />
            <div className="sales-summary-info">
              <span className="sales-summary-label">Activities</span>
              <span className="sales-summary-count">{formatNumber(dashSummary.totalActivities)}</span>
            </div>
            <span className="sales-summary-value">{dashSummary.pendingActivities} pending</span>
          </div>
        </section>
      )}

      {/* Revenue Card */}
      {!isLoading && !error && revenueDisplay && (
        <article className="role-dashboard-card sales-revenue-card">
          <header className="sales-revenue-header">
            <h2>Revenue</h2>
            <select
              className="sales-pipeline-select"
              value={selectedPipeline}
              onChange={(e) => setSelectedPipeline(Number(e.target.value))}
            >
              <option value={0}>All Pipelines</option>
              {revenueSummary?.pipelines?.map((p) => (
                <option key={p.pipelineId} value={p.pipelineId}>
                  {p.pipelineName || `Pipeline ${p.pipelineId}`}
                </option>
              ))}
            </select>
          </header>
          <div className="sales-revenue-grid">
            <div className="sales-revenue-stat">
              <span className="sales-revenue-stat-label">Deal Value</span>
              <span className="sales-revenue-stat-value">{formatCurrency(revenueDisplay.totalDealValue)}</span>
            </div>
            <div className="sales-revenue-stat">
              <span className="sales-revenue-stat-label">Commission</span>
              <span className="sales-revenue-stat-value">{formatCurrency(revenueDisplay.totalCommission)}</span>
            </div>
            <div className="sales-revenue-stat">
              <span className="sales-revenue-stat-label">Total Deals</span>
              <span className="sales-revenue-stat-value">{revenueDisplay.totalDeals}</span>
            </div>
          </div>
        </article>
      )}

      {/* Target vs achievement (GET /target-vs-achievement) */}
      {!isLoading && !error && targetVsAchievement?.targets?.length ? (
        <article className="role-dashboard-card sales-revenue-card">
          <header className="sales-revenue-header">
            <h2>Target vs achievement · {targetVsAchievement.year}</h2>
            <span className="sales-target-sub">
              {targetVsAchievement.dateFrom && targetVsAchievement.dateTo
                ? `${targetVsAchievement.dateFrom} → ${targetVsAchievement.dateTo}`
                : 'Full year (matches Target page when unfiltered)'}
              {targetVsAchievement.pipelineId != null ? ` · Pipeline ${targetVsAchievement.pipelineId}` : ''}
            </span>
          </header>
          <div className="sales-target-table-wrap">
            <table className="sales-target-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Category</th>
                  <th>Basis</th>
                  <th>Target</th>
                  <th>Achieved</th>
                  <th>%</th>
                  <th>Incentive %</th>
                  <th>Incentive</th>
                </tr>
              </thead>
              <tbody>
                {targetVsAchievement.targets.map((t, i) => (
                  <tr key={`${t.category}-${t.periodStart}-${i}`}>
                    <td>
                      {t.month != null && t.year != null
                        ? `${MONTH_LABELS[(t.month - 1 + 12) % 12]} ${t.year}`
                        : t.periodStart}
                    </td>
                    <td>{t.category}</td>
                    <td>{t.achievedBasis === 'DEAL_COUNT' ? 'Deals' : 'Commission'}</td>
                    <td>{t.targetAmount != null ? formatCurrency(t.targetAmount) : '—'}</td>
                    <td>
                      {t.achievedBasis === 'DEAL_COUNT'
                        ? String(Math.round(t.achievedAmount))
                        : formatCurrency(t.achievedAmount)}
                    </td>
                    <td>{t.achievementPercentage != null ? `${t.achievementPercentage.toFixed(1)}%` : '—'}</td>
                    <td>{t.incentivePercent.toFixed(1)}%</td>
                    <td>{formatCurrency(t.incentiveAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      ) : null}

      {/* Performance + Pipeline row */}
      {!isLoading && !error && (
        <section className="sales-charts-row">
        <article className="role-dashboard-card sales-chart-card">
          <header className="sales-chart-header">
            <div className="sales-chart-title-row">
              <h2>Performance</h2>
              <select
                className="sales-view-select"
                value={performanceView}
                onChange={(e) => setPerformanceView(e.target.value as 'deals' | 'activity')}
              >
                <option value="deals">Deals</option>
                <option value="activity">Activity</option>
              </select>
            </div>
            <div className="sales-chart-controls">
              {performanceView === 'deals' ? (
                <>
                  <div className="sales-chart-legend">
                    <div className="sales-legend-item">
                      <span className="sales-legend-dot" style={{ background: '#22c55e' }} />
                      <span>Won</span>
                    </div>
                    <div className="sales-legend-item">
                      <span className="sales-legend-dot" style={{ background: '#ef4444' }} />
                      <span>Lost</span>
                    </div>
                    <div className="sales-legend-item">
                      <span className="sales-legend-dot" style={{ background: '#facc15' }} />
                      <span>In Progress</span>
                    </div>
                  </div>
                  <div className="sales-metric-toggle">
                    <span className="sales-metric-label">Metric:</span>
                    <label className="sales-metric-option">
                      <input
                        type="radio"
                        name="salesMetric"
                        value="deals"
                        checked={metric === 'deals'}
                        onChange={() => setMetric('deals')}
                      />
                      Count
                    </label>
                    <label className="sales-metric-option">
                      <input
                        type="radio"
                        name="salesMetric"
                        value="amount"
                        checked={metric === 'amount'}
                        onChange={() => setMetric('amount')}
                      />
                      Amount
                    </label>
                  </div>
                </>
              ) : (
                <>
                  <div className="sales-chart-legend">
                    <div className="sales-legend-item">
                      <span className="sales-legend-dot" style={{ background: '#0ea5e9' }} />
                      <span>Calls</span>
                    </div>
                    <div className="sales-legend-item">
                      <span className="sales-legend-dot" style={{ background: '#a855f7' }} />
                      <span>Meetings</span>
                    </div>
                  </div>
                  <div className="sales-metric-toggle">
                    <span className="sales-metric-label">Metric:</span>
                    <label className="sales-metric-option">
                      <input
                        type="radio"
                        name="activityMetric"
                        value="count"
                        checked={activityMetric === 'count'}
                        onChange={() => setActivityMetric('count')}
                      />
                      Count
                    </label>
                    <label className="sales-metric-option">
                      <input
                        type="radio"
                        name="activityMetric"
                        value="minutes"
                        checked={activityMetric === 'minutes'}
                        onChange={() => setActivityMetric('minutes')}
                      />
                      Minutes
                    </label>
                  </div>
                </>
              )}
            </div>
          </header>

          {!chartData && (
            <div className="analytics-empty">
              No {performanceView === 'deals' ? 'deals' : 'activities'} found for {selectedYear}.
            </div>
          )}

          {chartData && (
            <div className="sales-chart-container">
              <Bar data={chartData} options={chartOptions} />
            </div>
          )}
        </article>

        <article className="role-dashboard-card sales-chart-card sales-pie-card">
          <header className="sales-chart-header">
            <div>
              <h2>Pipeline Performance</h2>
            </div>
            <div className="sales-chart-controls">
              <div className="sales-metric-toggle">
                <span className="sales-metric-label">Status:</span>
                <select
                  className="sales-view-select"
                  value={pipelineStatus}
                  onChange={(e) => setPipelineStatus(e.target.value as 'won' | 'lost' | 'inProgress')}
                >
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                  <option value="inProgress">In Progress</option>
                </select>
              </div>
              <div className="sales-metric-toggle">
                <span className="sales-metric-label">Metric:</span>
                <label className="sales-metric-option">
                  <input
                    type="radio"
                    name="pipelineMetric"
                    value="count"
                    checked={pipelineMetric === 'count'}
                    onChange={() => setPipelineMetric('count')}
                  />
                  Count
                </label>
                <label className="sales-metric-option">
                  <input
                    type="radio"
                    name="pipelineMetric"
                    value="amount"
                    checked={pipelineMetric === 'amount'}
                    onChange={() => setPipelineMetric('amount')}
                  />
                  Amount
                </label>
              </div>
            </div>
          </header>

          {!pipelinePieData && (
            <div className="analytics-empty">
              No pipeline data available.
            </div>
          )}

          {pipelinePieData && (
            <div className="sales-pie-layout">
              <div className="sales-pie-chart-wrapper">
                <Doughnut data={pipelinePieData} options={pipelinePieOptions} />
              </div>
              <div className="sales-pie-legend">
                {pipelinePieEntries.map((entry, idx) => {
                  const pct = pipelinePieTotal > 0 ? ((entry.value / pipelinePieTotal) * 100).toFixed(1) : '0';
                  return (
                    <div key={idx} className="sales-pie-legend-item">
                      <span
                        className="sales-pie-legend-dot"
                        style={{ background: PIPELINE_PALETTE[idx % PIPELINE_PALETTE.length] }}
                      />
                      <div className="sales-pie-legend-info">
                        <span className="sales-pie-legend-name">{entry.name}</span>
                        <span className="sales-pie-legend-value">
                          {pipelineMetric === 'amount' ? formatCurrency(entry.value) : entry.value}
                          {' '}({pct}%)
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </article>
        </section>
      )}

      {!isLoading && !error && (
        <section className="sales-charts-row sales-lost-reasons-section">
        <article className="role-dashboard-card sales-chart-card sales-pie-card sales-lost-reasons-card">
          <header className="sales-chart-header">
            <div className="sales-chart-title-row">
              <h2>Lost reasons</h2>
              <select
                className="sales-view-select"
                value={lostReasonView}
                onChange={(e) => {
                  setLostReasonView(e.target.value as typeof lostReasonView);
                  setLostReasonsError(null);
                }}
                aria-label="Lost reasons view"
              >
                <option value="aggregate">All (aggregate)</option>
                <option value="byOrganization">By organization</option>
              </select>
            </div>
            <div className="sales-lost-reasons-controls">
              {lostReasonView === 'byOrganization' && lostReasonsByOrg && (
                <select
                  className="sales-pipeline-select"
                  value={selectedLostOrgId}
                  onChange={(e) => setSelectedLostOrgId(Number(e.target.value))}
                  aria-label="Organization"
                >
                  {lostReasonsByOrg.organizations.map((o) => (
                    <option key={o.organizationId} value={o.organizationId}>
                      {o.organizationName} ({o.totalLostDeals} lost)
                    </option>
                  ))}
                </select>
              )}
            </div>
          </header>

          {lostReasonsLoading && (
            <div className="analytics-empty">Loading lost reasons…</div>
          )}
          {lostReasonsError && !lostReasonsLoading && (
            <div className="sales-lost-reasons-error">{lostReasonsError}</div>
          )}
          {!lostReasonsLoading && !lostReasonsError && lostReasonView === 'byOrganization' &&
            (lostReasonsByOrg?.organizations?.length ?? 0) === 0 && (
            <div className="analytics-empty">No lost deals by organization for this filter.</div>
          )}
          {!lostReasonsLoading && !lostReasonsError && lostReasonPieData && (
            <div className="sales-pie-layout">
              <div className="sales-pie-chart-wrapper">
                <Doughnut data={lostReasonPieData} options={lostReasonPieOptions} />
              </div>
              <div className="sales-pie-legend">
                <div className="sales-lost-reasons-meta">
                  Total lost deals: <strong>{lostReasonTotal}</strong>
                </div>
                {lostReasonSlices.map((r, idx) => (
                  <div key={`${r.reason}-${idx}`} className="sales-pie-legend-item">
                    <span
                      className="sales-pie-legend-dot"
                      style={{
                        background:
                          lostReasonSlices.length > 0
                            ? PIPELINE_PALETTE[idx % PIPELINE_PALETTE.length]
                            : '#e2e8f0',
                      }}
                    />
                    <div className="sales-pie-legend-info">
                      <span className="sales-pie-legend-name">{r.reason}</span>
                      <span className="sales-pie-legend-value">
                        {r.count} ({Number(r.percentage).toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </article>
        </section>
      )}

      {!isLoading && !error && (
        <section className="sales-lost-by-stage-section">
          <article className="role-dashboard-card sales-chart-card sales-lost-by-stage-card">
            <header className="sales-chart-header">
              <div className="sales-chart-title-row">
                <h2>Lost deals by stage</h2>
                {lostByStageData && lostByStageData.organizations.length > 0 && (
                  <select
                    className="sales-view-select"
                    value={lostByStageOrgId}
                    onChange={(e) => setLostByStageOrgId(Number(e.target.value))}
                    aria-label="Organization"
                  >
                    {lostByStageData.organizations.map((o) => (
                      <option key={o.organizationId} value={o.organizationId}>
                        {o.organizationName} ({o.totalLostDeals} lost)
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {selectedLostByStageOrg && (
                <div className="sales-lost-by-stage-meta">
                  <span>
                    Total: <strong>{selectedLostByStageOrg.totalLostDeals}</strong> deals ·{' '}
                    <strong>{formatCurrency(selectedLostByStageOrg.totalLostValue)}</strong>
                  </span>
                  {selectedLostByStageOrg.organizationCategory && (
                    <span className="sales-lost-by-stage-cat">
                      {selectedLostByStageOrg.organizationCategory}
                    </span>
                  )}
                </div>
              )}
              <div className="sales-metric-toggle sales-lost-by-stage-toggle">
                <span className="sales-metric-label">Show:</span>
                <label className="sales-metric-option">
                  <input
                    type="radio"
                    name="lostByStageMetric"
                    checked={lostByStageMetric === 'count'}
                    onChange={() => setLostByStageMetric('count')}
                  />
                  Count
                </label>
                <label className="sales-metric-option">
                  <input
                    type="radio"
                    name="lostByStageMetric"
                    checked={lostByStageMetric === 'value'}
                    onChange={() => setLostByStageMetric('value')}
                  />
                  Value
                </label>
              </div>
            </header>

            {lostByStageLoading && (
              <div className="analytics-empty">Loading lost deals by stage…</div>
            )}
            {lostByStageError && !lostByStageLoading && (
              <div className="sales-lost-reasons-error">{lostByStageError}</div>
            )}
            {!lostByStageLoading &&
              !lostByStageError &&
              (!lostByStageData?.organizations?.length || !lostByStagesOrdered.length) && (
                <div className="analytics-empty">No lost deals by stage for this organization.</div>
              )}
            {!lostByStageLoading && !lostByStageError && lostByStageLineData && (
              <div className="sales-lost-by-stage-body">
                <div className="sales-lost-by-stage-chart sales-lost-by-stage-line-chart">
                  <Line data={lostByStageLineData} options={lostByStageLineOptions} />
                </div>
                <div className="sales-lost-by-stage-table-wrap">
                  <table className="sales-lost-by-stage-table">
                    <thead>
                      <tr>
                        <th>Stage</th>
                        <th>Pipeline</th>
                        <th className="num">Lost</th>
                        <th className="num">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lostByStagesOrdered.map((row, idx) => (
                        <tr key={`${row.stageId ?? 'x'}-${row.pipelineId}-${idx}`}>
                          <td>{row.stageName}</td>
                          <td>{row.pipelineName}</td>
                          <td className="num">{row.lostCount}</td>
                          <td className="num">{formatCurrency(row.lostValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </article>
        </section>
      )}

    </div>
  );
}
