import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Filler,
  Tooltip,
  Legend,
  type ChartOptions,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import {
  presalesApi,
  type DealStatusMonthlyMonth,
  type ActivityMonthlyMonth,
  type SummaryResponse,
  type LostDealsByStageResponse,
} from '../services/presales';
import type { TargetVsAchievementResponse } from '../services/salesDashboard';
import './PreSalesDashboard.css';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Filler,
  Tooltip,
  Legend,
);

const MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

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

const COLOR_WON = '#22c55e';
const COLOR_LOST = '#ef4444';
const COLOR_PROGRESS = '#eab308';
const COLOR_CALLS = '#3b82f6';
const COLOR_MEETINGS = '#8b5cf6';

function emptyDealMonth(month: number): DealStatusMonthlyMonth {
  return {
    month,
    wonCount: 0,
    wonValue: 0,
    lostCount: 0,
    lostValue: 0,
    inProgressCount: 0,
    inProgressValue: 0,
  };
}

function emptyActivityMonth(month: number): ActivityMonthlyMonth {
  return {
    month,
    totalActivities: 0,
    callCount: 0,
    totalCallMinutes: 0,
    meetingCount: 0,
    totalMeetingMinutes: 0,
  };
}

function normalizeDealMonths(apiMonths: DealStatusMonthlyMonth[]): DealStatusMonthlyMonth[] {
  const byMonth = new Map<number, DealStatusMonthlyMonth>();
  for (const m of apiMonths || []) {
    if (m && typeof m.month === 'number' && m.month >= 1 && m.month <= 12) {
      byMonth.set(m.month, { ...emptyDealMonth(m.month), ...m });
    }
  }
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    return byMonth.get(month) || emptyDealMonth(month);
  });
}

function normalizeActivityMonths(apiMonths: ActivityMonthlyMonth[]): ActivityMonthlyMonth[] {
  const byMonth = new Map<number, ActivityMonthlyMonth>();
  for (const m of apiMonths || []) {
    if (m && typeof m.month === 'number' && m.month >= 1 && m.month <= 12) {
      byMonth.set(m.month, { ...emptyActivityMonth(m.month), ...m });
    }
  }
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    return byMonth.get(month) || emptyActivityMonth(month);
  });
}

function formatInr(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n || 0);
}

type ActivityMetric = 'count' | 'minutes';
type View = 'deals' | 'activities';

export default function PreSalesDashboard() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [view, setView] = useState<View>('deals');
  const [activityMetric, setActivityMetric] = useState<ActivityMetric>('count');

  const [dealRows, setDealRows] = useState<DealStatusMonthlyMonth[]>(() =>
    Array.from({ length: 12 }, (_, i) => emptyDealMonth(i + 1)),
  );
  const [activityRows, setActivityRows] = useState<ActivityMonthlyMonth[]>(() =>
    Array.from({ length: 12 }, (_, i) => emptyActivityMonth(i + 1)),
  );
  const [dataYear, setDataYear] = useState(currentYear);
  const [loading, setLoading] = useState(true);
  const [dealsError, setDealsError] = useState<string | null>(null);
  const [activitiesError, setActivitiesError] = useState<string | null>(null);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [lostByStage, setLostByStage] = useState<LostDealsByStageResponse | null>(null);
  const [lostByStageError, setLostByStageError] = useState<string | null>(null);
  const [lostStagePipelineKey, setLostStagePipelineKey] = useState<string>('all');
  const [targetVsAchievement, setTargetVsAchievement] = useState<TargetVsAchievementResponse | null>(null);

  const load = useCallback(async (y: number) => {
    setLoading(true);
    setDealsError(null);
    setActivitiesError(null);
    setSummaryError(null);
    setLostByStageError(null);
    const [dealsResult, activitiesResult, summaryResult, lostStageResult, targetResult] =
      await Promise.allSettled([
        presalesApi.getDealsStatusMonthly(y),
        presalesApi.getActivitiesMonthly(y),
        presalesApi.getDashboardSummary(),
        presalesApi.getLostDealsByStage(),
        presalesApi.getTargetVsAchievement(y),
      ]);

    if (dealsResult.status === 'fulfilled') {
      setDataYear(dealsResult.value.year ?? y);
      setDealRows(normalizeDealMonths(dealsResult.value.months || []));
    } else {
      setDealsError(dealsResult.reason instanceof Error ? dealsResult.reason.message : 'Deals failed');
      setDealRows(Array.from({ length: 12 }, (_, i) => emptyDealMonth(i + 1)));
    }

    if (activitiesResult.status === 'fulfilled') {
      if (dealsResult.status !== 'fulfilled') {
        setDataYear(activitiesResult.value.year ?? y);
      }
      setActivityRows(normalizeActivityMonths(activitiesResult.value.months || []));
    } else {
      setActivitiesError(
        activitiesResult.reason instanceof Error ? activitiesResult.reason.message : 'Activities failed',
      );
      setActivityRows(Array.from({ length: 12 }, (_, i) => emptyActivityMonth(i + 1)));
    }

    if (summaryResult.status === 'fulfilled') {
      setSummary(summaryResult.value);
    } else {
      setSummary(null);
      setSummaryError(
        summaryResult.reason instanceof Error ? summaryResult.reason.message : 'Summary failed',
      );
    }

    if (lostStageResult.status === 'fulfilled') {
      setLostByStage(lostStageResult.value);
    } else {
      setLostByStage(null);
      setLostByStageError(
        lostStageResult.reason instanceof Error
          ? lostStageResult.reason.message
          : 'Lost deals by stage failed',
      );
    }

    if (targetResult.status === 'fulfilled') {
      setTargetVsAchievement(targetResult.value);
    } else {
      setTargetVsAchievement(null);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    load(year);
  }, [year, load]);

  const yearOptions = useMemo(() => {
    const out: number[] = [];
    for (let y = currentYear + 1; y >= currentYear - 5; y--) out.push(y);
    return out;
  }, [currentYear]);

  const maxDealStack = useMemo(() => {
    return dealRows.reduce(
      (max, r) => Math.max(max, r.wonCount + r.lostCount + r.inProgressCount),
      0,
    );
  }, [dealRows]);

  const yMaxDeals = useMemo(() => {
    if (maxDealStack <= 0) return 50;
    const step = 50;
    return Math.ceil(maxDealStack / step) * step || step;
  }, [maxDealStack]);

  const dealChartData = useMemo(() => {
    const won = dealRows.map((r) => r.wonCount);
    const lost = dealRows.map((r) => r.lostCount);
    const prog = dealRows.map((r) => r.inProgressCount);
    return {
      labels: MONTH_NAMES,
      datasets: [
        {
          label: 'Won',
          data: won,
          backgroundColor: COLOR_WON,
          borderRadius: { topLeft: 0, topRight: 0, bottomLeft: 4, bottomRight: 4 },
          borderSkipped: false,
        },
        {
          label: 'Lost',
          data: lost,
          backgroundColor: COLOR_LOST,
          borderRadius: 0,
          borderSkipped: false,
        },
        {
          label: 'In Progress',
          data: prog,
          backgroundColor: COLOR_PROGRESS,
          borderRadius: { topLeft: 4, topRight: 4, bottomLeft: 0, bottomRight: 0 },
          borderSkipped: false,
        },
      ],
    };
  }, [dealRows]);

  const dealChartOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#fff',
          titleColor: '#0f172a',
          bodyColor: '#334155',
          borderColor: '#e2e8f0',
          borderWidth: 1,
          padding: 14,
          cornerRadius: 10,
          displayColors: false,
          titleFont: { size: 15, weight: 700 },
          bodyFont: { size: 13 },
          callbacks: {
            title(items) {
              return items[0]?.label ?? '';
            },
            label(ctx) {
              const i = ctx.dataIndex;
              const r = dealRows[i];
              if (!r) return '';
              if (ctx.datasetIndex === 0) return `Won: ${r.wonCount} deals`;
              if (ctx.datasetIndex === 1) return `Lost: ${r.lostCount} deals`;
              return `In Progress: ${r.inProgressCount} deals`;
            },
            labelTextColor(ctx) {
              if (ctx.datasetIndex === 0) return COLOR_WON;
              if (ctx.datasetIndex === 1) return COLOR_LOST;
              return '#a16207';
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { color: '#f1f5f9', lineWidth: 1 },
          ticks: { color: '#64748b', font: { size: 12 } },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          max: yMaxDeals,
          grid: { color: '#f1f5f9' },
          ticks: {
            color: '#94a3b8',
            precision: 0,
            callback(v) {
              return v;
            },
          },
        },
      },
    }),
    [dealRows, yMaxDeals],
  );

  const maxActivityStack = useMemo(() => {
    return activityRows.reduce((max, r) => {
      const a =
        activityMetric === 'count'
          ? r.callCount + r.meetingCount
          : r.totalCallMinutes + r.totalMeetingMinutes;
      return Math.max(max, a);
    }, 0);
  }, [activityRows, activityMetric]);

  const yMaxActivities = useMemo(() => {
    if (maxActivityStack <= 0) return activityMetric === 'count' ? 20 : 60;
    const step =
      activityMetric === 'count'
        ? Math.max(5, Math.ceil(maxActivityStack / 8) * 5)
        : Math.max(30, Math.ceil(maxActivityStack / 8) * 15);
    return Math.ceil(maxActivityStack / step) * step || step;
  }, [maxActivityStack, activityMetric]);

  const activityChartData = useMemo(() => {
    const calls =
      activityMetric === 'count'
        ? activityRows.map((r) => r.callCount)
        : activityRows.map((r) => r.totalCallMinutes);
    const meetings =
      activityMetric === 'count'
        ? activityRows.map((r) => r.meetingCount)
        : activityRows.map((r) => r.totalMeetingMinutes);
    return {
      labels: MONTH_NAMES,
      datasets: [
        {
          label: 'Calls',
          data: calls,
          backgroundColor: COLOR_CALLS,
          borderRadius: { topLeft: 0, topRight: 0, bottomLeft: 4, bottomRight: 4 },
          borderSkipped: false,
        },
        {
          label: 'Meetings',
          data: meetings,
          backgroundColor: COLOR_MEETINGS,
          borderRadius: { topLeft: 4, topRight: 4, bottomLeft: 0, bottomRight: 0 },
          borderSkipped: false,
        },
      ],
    };
  }, [activityRows, activityMetric]);

  const activityChartOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#fff',
          titleColor: '#0f172a',
          bodyColor: '#334155',
          borderColor: '#e2e8f0',
          borderWidth: 1,
          padding: 14,
          cornerRadius: 10,
          displayColors: false,
          titleFont: { size: 15, weight: 700 },
          bodyFont: { size: 13 },
          callbacks: {
            title(items) {
              return items[0]?.label ?? '';
            },
            afterBody(ctx) {
              const i = ctx[0]?.dataIndex ?? 0;
              const r = activityRows[i];
              if (!r) return [];
              if (activityMetric === 'count') {
                return [`Total activities: ${r.totalActivities}`];
              }
              const totalMin = r.totalCallMinutes + r.totalMeetingMinutes;
              return [`Total minutes: ${totalMin}`];
            },
            label(ctx) {
              const i = ctx.dataIndex;
              const r = activityRows[i];
              if (!r) return '';
              if (activityMetric === 'count') {
                if (ctx.datasetIndex === 0) return `Calls: ${r.callCount}`;
                return `Meetings: ${r.meetingCount}`;
              }
              if (ctx.datasetIndex === 0) return `Calls: ${r.totalCallMinutes} min`;
              return `Meetings: ${r.totalMeetingMinutes} min`;
            },
            labelTextColor(ctx) {
              return ctx.datasetIndex === 0 ? COLOR_CALLS : COLOR_MEETINGS;
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          grid: { color: '#f1f5f9', lineWidth: 1 },
          ticks: { color: '#64748b', font: { size: 12 } },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          max: yMaxActivities,
          grid: { color: '#f1f5f9' },
          ticks: {
            color: '#94a3b8',
            precision: 0,
            callback(v) {
              if (activityMetric === 'minutes' && typeof v === 'number') return `${v} min`;
              return v;
            },
          },
        },
      },
    }),
    [activityRows, activityMetric, yMaxActivities],
  );

  const blockError = dealsError && activitiesError;

  const lostPipelineOptions = useMemo(() => {
    if (!lostByStage?.stages?.length) return [] as { key: string; name: string; deals: number }[];
    const m = new Map<string, { name: string; deals: number }>();
    for (const s of lostByStage.stages) {
      const k =
        s.pipelineId != null && s.pipelineId !== undefined
          ? `p-${s.pipelineId}`
          : `n-${s.pipelineName || 'x'}`;
      if (!m.has(k)) m.set(k, { name: s.pipelineName || '—', deals: 0 });
      const e = m.get(k)!;
      e.deals += s.lostCount || 0;
    }
    return Array.from(m.entries()).map(([key, v]) => ({ key, ...v }));
  }, [lostByStage]);

  const lostFilteredStages = useMemo(() => {
    const stages = lostByStage?.stages || [];
    if (!stages.length) return [];
    if (lostStagePipelineKey === 'all') return sortStagesByPipelineOrder(stages);
    const filtered = stages.filter((s) => {
      const k =
        s.pipelineId != null && s.pipelineId !== undefined
          ? `p-${s.pipelineId}`
          : `n-${s.pipelineName || 'x'}`;
      return k === lostStagePipelineKey;
    });
    return sortStagesByPipelineOrder(filtered);
  }, [lostByStage, lostStagePipelineKey]);

  const lostFilteredTotals = useMemo(() => {
    return lostFilteredStages.reduce((acc, s) => acc + (s.lostCount || 0), 0);
  }, [lostFilteredStages]);

  const lostLineData = useMemo(() => {
    const rows = lostFilteredStages;
    return {
      labels: rows.map((r) => r.stageName || '—'),
      datasets: [
        {
          label: 'Lost deals',
          data: rows.map((r) => r.lostCount || 0),
          borderColor: '#a21caf',
          backgroundColor: 'rgba(168, 85, 247, 0.12)',
          fill: true,
          tension: 0.35,
          pointRadius: 5,
          pointBackgroundColor: '#a21caf',
          pointBorderColor: '#fff',
          pointBorderWidth: 2,
        },
      ],
    };
  }, [lostFilteredStages]);

  const lostLineOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          align: 'start',
          labels: {
            usePointStyle: true,
            boxWidth: 8,
            padding: 16,
            font: { size: 11, weight: 600 },
            color: '#6b21a8',
          },
        },
        tooltip: {
          callbacks: {
            label(ctx) {
              const v = ctx.parsed.y;
              return `${v ?? 0} deals`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Stage', color: '#64748b', font: { size: 11, weight: 600 } },
          grid: { display: false },
          ticks: { color: '#64748b', maxRotation: 45, minRotation: 0, font: { size: 10 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: '#f1f5f9' },
          ticks: {
            color: '#94a3b8',
            callback(v) {
              return v;
            },
          },
        },
      },
    }),
    [],
  );

  useEffect(() => {
    if (lostPipelineOptions.length === 1) setLostStagePipelineKey(lostPipelineOptions[0].key);
  }, [lostByStage?.stages]);

  function SummaryCard({ s }: { s: SummaryResponse }) {
    const n = (v: unknown) => (typeof v === 'number' && !Number.isNaN(v) ? v : 0);
    const won = n(s.wonDeals);
    const lost = n(s.lostDeals);
    const open = n(s.inProgressDeals);
    const initial = (s.userName || '?').trim().charAt(0).toUpperCase();
    const rows = [
      { key: 'total', label: 'Total', count: n(s.totalDeals), tone: 'neutral' as const },
      { key: 'won', label: 'Won', count: won, tone: 'won' as const },
      { key: 'lost', label: 'Lost', count: lost, tone: 'lost' as const },
      { key: 'open', label: 'In progress', count: open, tone: 'open' as const },
    ];
    return (
      <div className="presales-summary-card presales-summary-v2">
        <div className="presales-summary-hero">
          <div className="presales-summary-avatar" aria-hidden>
            {initial}
          </div>
          <div className="presales-summary-hero-text">
            <div className="presales-summary-hero-top">
              <h2 className="presales-summary-name">{s.userName || '—'}</h2>
              <span className="presales-summary-badge">Overview</span>
            </div>
            <p className="presales-summary-email">{s.email || '—'}</p>
          </div>
        </div>

        <div className="presales-summary-body">
          <div className="presales-summary-panel presales-summary-panel-deals">
            <div className="presales-summary-panel-head">
              <h3>Deals</h3>
              <p className="presales-summary-panel-sub">Count by status</p>
            </div>
            <div className="presales-summary-table-wrap">
              <table className="presales-summary-table">
                <thead>
                  <tr>
                    <th scope="col">Status</th>
                    <th scope="col" className="presales-summary-th-num">
                      Deals
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className={`presales-summary-tr presales-summary-tr--${r.tone}`}>
                      <th scope="row">{r.label}</th>
                      <td className="presales-summary-td-num">{r.count.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="presales-summary-panel presales-summary-panel-act">
            <div className="presales-summary-panel-head">
              <h3>Activities</h3>
              <p className="presales-summary-panel-sub">This period</p>
            </div>
            <div className="presales-summary-chips">
              <div className="presales-summary-chip">
                <span className="presales-summary-chip-label">Total</span>
                <span className="presales-summary-chip-value">
                  {n(s.totalActivities).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="presales-summary-chip presales-summary-chip-pending">
                <span className="presales-summary-chip-label">Pending</span>
                <span className="presales-summary-chip-value">
                  {n(s.pendingActivities).toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="presales-dash-page">
      {loading && <div className="performance-card presales-dash-msg">Loading…</div>}
      {!loading && summary && <SummaryCard s={summary} />}
      {!loading && summaryError && !summary && (
        <div className="performance-card presales-dash-msg error presales-summary-error">
          Summary: {summaryError}
        </div>
      )}
      {!loading && targetVsAchievement?.targets?.length ? (
        <div className="performance-card presales-target-card">
          <div className="performance-card-toolbar" style={{ marginBottom: 12 }}>
            <div className="performance-card-toolbar-left">
              <h2 className="performance-title">Target vs achievement · {targetVsAchievement.year}</h2>
              <p className="performance-subline" style={{ margin: 0 }}>
                Presales — achieved = won deal count; incentive per policy
              </p>
            </div>
          </div>
          <div className="presales-summary-table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
            <table className="presales-summary-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Category</th>
                  <th>Basis</th>
                  <th className="presales-summary-th-num">Target</th>
                  <th className="presales-summary-th-num">Achieved</th>
                  <th className="presales-summary-th-num">%</th>
                  <th className="presales-summary-th-num">Incentive</th>
                </tr>
              </thead>
              <tbody>
                {targetVsAchievement.targets.map((t, i) => (
                  <tr key={`${t.category}-${t.periodStart}-${i}`}>
                    <td>
                      {t.month != null && t.year != null
                        ? `${MONTH_NAMES[(t.month - 1 + 12) % 12]} ${t.year}`
                        : t.periodStart}
                    </td>
                    <td>{t.category}</td>
                    <td>{t.achievedBasis === 'DEAL_COUNT' ? 'Deals' : 'Commission'}</td>
                    <td className="presales-summary-td-num">
                      {t.targetAmount != null ? formatInr(t.targetAmount) : '—'}
                    </td>
                    <td className="presales-summary-td-num">
                      {t.achievedBasis === 'DEAL_COUNT'
                        ? Math.round(t.achievedAmount).toLocaleString('en-IN')
                        : formatInr(t.achievedAmount)}
                    </td>
                    <td className="presales-summary-td-num">
                      {t.achievementPercentage != null ? `${t.achievementPercentage.toFixed(1)}%` : '—'}
                    </td>
                    <td className="presales-summary-td-num">{formatInr(t.incentiveAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
      {!loading && lostByStage && (
        <div className="performance-card presales-lost-stage-card presales-lost-stage-v2">
          <div className="presales-lost-stage-toolbar presales-lost-stage-toolbar-one-row">
            <div className="presales-lost-toolbar-left">
              <h2 className="performance-title presales-lost-title">Lost deals by stage</h2>
              <div className="performance-select-wrap presales-lost-pipeline-select">
                <select
                  className="performance-select"
                  aria-label="Pipeline"
                  value={lostStagePipelineKey}
                  onChange={(e) => setLostStagePipelineKey(e.target.value)}
                >
                  {lostPipelineOptions.length > 1 && (
                    <option value="all">
                      All pipelines (
                      {lostByStage.totalLostDeals?.toLocaleString('en-IN') ?? 0} lost)
                    </option>
                  )}
                  {lostPipelineOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.name} ({opt.deals.toLocaleString('en-IN')} lost)
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="presales-lost-toolbar-right" aria-hidden={lostFilteredStages.length === 0}>
              <span className="presales-lost-total-line">
                Total:{' '}
                <strong>{lostFilteredTotals.toLocaleString('en-IN')}</strong> deals
              </span>
              {lostByStage.category != null && lostByStage.category !== '' && (
                <span className="presales-lost-category-pill">{lostByStage.category}</span>
              )}
            </div>
          </div>

          {lostFilteredStages.length === 0 ? (
            <p className="presales-dash-msg">No lost deals for this selection.</p>
          ) : (
            <div className="presales-lost-stage-split">
              <div className="presales-lost-stage-chart">
                <div className="presales-lost-chart-inner">
                  <Line data={lostLineData} options={lostLineOptions} />
                </div>
              </div>
              <div className="presales-lost-stage-table-side">
                <div className="presales-summary-table-wrap presales-lost-table-scroll">
                  <table className="presales-summary-table presales-lost-stage-table">
                    <thead>
                      <tr>
                        <th scope="col">Stage</th>
                        <th scope="col">Pipeline</th>
                        <th scope="col" className="presales-summary-th-num">
                          Lost
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {lostFilteredStages.map((row, idx) => (
                        <tr key={`${row.pipelineId}-${row.stageId}-${idx}`}>
                          <td>{row.stageName || '—'}</td>
                          <td>{row.pipelineName || '—'}</td>
                          <td className="presales-summary-td-num">
                            {(row.lostCount ?? 0).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      {!loading && lostByStageError && !lostByStage && (
        <div className="performance-card presales-dash-msg error">Lost by stage: {lostByStageError}</div>
      )}
      {!loading && blockError && (
        <div className="performance-card presales-dash-msg error">
          {dealsError}
          <br />
          {activitiesError}
        </div>
      )}
      {!loading && !blockError && (
        <>
          {/* Deals card */}
          {!dealsError && (
            <div className="performance-card">
              <div className="performance-card-toolbar">
                <div className="performance-card-toolbar-left">
                  <h2 className="performance-title">Performance</h2>
                  <div className="performance-select-wrap">
                    <select
                      className="performance-select"
                      aria-label="Dataset"
                      value={view}
                      onChange={(e) => setView(e.target.value as View)}
                    >
                      <option value="deals">Deals</option>
                      <option value="activities">Activities</option>
                    </select>
                  </div>
                </div>
                {view === 'deals' && (
                  <div className="performance-card-toolbar-right">
                    <div className="performance-legend" aria-hidden>
                      <span className="performance-legend-item">
                        <i className="dot dot-won" /> Won
                      </span>
                      <span className="performance-legend-item">
                        <i className="dot dot-lost" /> Lost
                      </span>
                      <span className="performance-legend-item">
                        <i className="dot dot-progress" /> In Progress
                      </span>
                    </div>
                    <div className="performance-year-wrap">
                      <label htmlFor="presales-year">Year</label>
                      <select
                        id="presales-year"
                        className="performance-year-select"
                        value={year}
                        onChange={(e) => setYear(Number(e.target.value))}
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {view === 'activities' && !activitiesError && (
                  <div className="performance-card-toolbar-right">
                    <div className="performance-legend" aria-hidden>
                      <span className="performance-legend-item">
                        <i className="dot" style={{ background: COLOR_CALLS }} /> Calls
                      </span>
                      <span className="performance-legend-item">
                        <i className="dot" style={{ background: COLOR_MEETINGS }} /> Meetings
                      </span>
                    </div>
                    <div className="performance-metric" role="radiogroup" aria-label="Activity metric">
                      <span className="performance-metric-label">Metric:</span>
                      <label className="performance-radio">
                        <input
                          type="radio"
                          name="actMetric"
                          checked={activityMetric === 'count'}
                          onChange={() => setActivityMetric('count')}
                        />
                        Count
                      </label>
                      <label className="performance-radio">
                        <input
                          type="radio"
                          name="actMetric"
                          checked={activityMetric === 'minutes'}
                          onChange={() => setActivityMetric('minutes')}
                        />
                        Minutes
                      </label>
                    </div>
                    <div className="performance-year-wrap">
                      <label htmlFor="presales-year-act">Year</label>
                      <select
                        id="presales-year-act"
                        className="performance-year-select"
                        value={year}
                        onChange={(e) => setYear(Number(e.target.value))}
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {view === 'activities' && activitiesError && (
                  <div className="performance-card-toolbar-right">
                    <span className="presales-inline-error">{activitiesError}</span>
                    <div className="performance-year-wrap">
                      <label htmlFor="presales-year-act2">Year</label>
                      <select
                        id="presales-year-act2"
                        className="performance-year-select"
                        value={year}
                        onChange={(e) => setYear(Number(e.target.value))}
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
              {view === 'deals' && (
                <>
                  <p className="performance-subline">Deal status by month · {dataYear}</p>
                  <div className="performance-chart-wrap">
                    <Bar data={dealChartData} options={dealChartOptions} />
                  </div>
                </>
              )}
              {view === 'activities' && !activitiesError && (
                <>
                  <p className="performance-subline">
                    Calls & meetings by month · {dataYear}
                  </p>
                  <div className="performance-chart-wrap">
                    <Bar data={activityChartData} options={activityChartOptions} />
                  </div>
                </>
              )}
              {view === 'activities' && activitiesError && (
                <p className="performance-subline error">{activitiesError}</p>
              )}
            </div>
          )}

          {dealsError && !activitiesError && (
            <div className="performance-card presales-dash-msg error">{dealsError}</div>
          )}

          {/* Activities-only card if deals failed but activities ok */}
          {dealsError && !activitiesError && (
            <div className="performance-card performance-card-spaced">
              <div className="performance-card-toolbar">
                <div className="performance-card-toolbar-left">
                  <h2 className="performance-title">Performance</h2>
                  <span className="performance-select performance-select-static">Activities</span>
                </div>
                <div className="performance-card-toolbar-right">
                  <div className="performance-legend" aria-hidden>
                    <span className="performance-legend-item">
                      <i className="dot" style={{ background: COLOR_CALLS }} /> Calls
                    </span>
                    <span className="performance-legend-item">
                      <i className="dot" style={{ background: COLOR_MEETINGS }} /> Meetings
                    </span>
                  </div>
                  <div className="performance-metric" role="radiogroup" aria-label="Activity metric">
                    <span className="performance-metric-label">Metric:</span>
                    <label className="performance-radio">
                      <input
                        type="radio"
                        name="actMetric2"
                        checked={activityMetric === 'count'}
                        onChange={() => setActivityMetric('count')}
                      />
                      Count
                    </label>
                    <label className="performance-radio">
                      <input
                        type="radio"
                        name="actMetric2"
                        checked={activityMetric === 'minutes'}
                        onChange={() => setActivityMetric('minutes')}
                      />
                      Minutes
                    </label>
                  </div>
                  <div className="performance-year-wrap">
                    <label htmlFor="presales-year-b">Year</label>
                    <select
                      id="presales-year-b"
                      className="performance-year-select"
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
              <p className="performance-subline">Calls & meetings by month · {dataYear}</p>
              <div className="performance-chart-wrap">
                <Bar data={activityChartData} options={activityChartOptions} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
