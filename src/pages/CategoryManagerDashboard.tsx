import { useEffect, useMemo, useState } from 'react';
import './RoleDashboards.css';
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
  type ChartOptions,
  type TooltipItem,
} from 'chart.js';
import {
  categoryManagerDashboardApi,
  type SummaryResponse,
  type RevenueSummaryResponse,
  type DealStatusMonthlySummaryResponse,
  type DealStatusMonthlyByUserResponse,
  type DealStatusMonthlyByPipelineResponse,
  type MonthlyWonDealsBySalesUserResponse,
  type SalesPipelinesResponse,
  type LostReasonSummaryResponse,
  type LostReasonsByPipelineResponse,
  type LostReasonsByUserResponse,
  type OrganizationDealsStatusResponse,
  type UserActivitiesBySalesUserMonthlyResponse,
} from '../services/categoryManager';
import { dealsApi, type LostByStageResponse } from '../services/deals';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, LineElement, PointElement, Tooltip, Legend);

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const USER_PALETTE = [
  '#0ea5e9',
  '#a855f7',
  '#f97316',
  '#22c55e',
  '#ec4899',
  '#6366f1',
  '#eab308',
  '#14b8a6',
];

const ORG_PALETTE = [
  '#f59e0b',
  '#f97316',
  '#f97373',
  '#f973b6',
  '#a855f7',
  '#22c55e',
  '#0ea5e9',
  '#6366f1',
  '#facc15',
  '#e11d48',
  '#14b8a6',
  '#94a3b8',
];

export default function CategoryManagerDashboard() {
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [revenueSummary, setRevenueSummary] = useState<RevenueSummaryResponse | null>(null);
  const [monthlyStatus, setMonthlyStatus] = useState<DealStatusMonthlySummaryResponse | null>(null);
  const [lostReasons, setLostReasons] = useState<LostReasonSummaryResponse | null>(null);
  const [orgDealsStatus, setOrgDealsStatus] = useState<OrganizationDealsStatusResponse | null>(null);
  const [userActivitiesMonthly, setUserActivitiesMonthly] =
    useState<UserActivitiesBySalesUserMonthlyResponse | null>(null);
  const [monthlyWonDealsBySalesUser, setMonthlyWonDealsBySalesUser] =
    useState<MonthlyWonDealsBySalesUserResponse | null>(null);
  const [dealsStatusMonthlyByUser, setDealsStatusMonthlyByUser] =
    useState<DealStatusMonthlyByUserResponse | null>(null);
  const [dealsStatusMonthlyByPipeline, setDealsStatusMonthlyByPipeline] =
    useState<DealStatusMonthlyByPipelineResponse | null>(null);
  const [salesPipelines, setSalesPipelines] = useState<SalesPipelinesResponse | null>(null);
  
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [salesPerformanceFilter, setSalesPerformanceFilter] = useState<
    'won' | 'lost' | 'in_progress' | 'calls' | 'meeting' | 'activity' | 'commission_ratio'
  >('won');
  const [salesPerformanceMetric, setSalesPerformanceMetric] = useState<'deals' | 'amount'>('deals');
  const [salesPerformanceUserFilter, setSalesPerformanceUserFilter] = useState<number>(0); // 0 = all users
  const [pipelineFilter, setPipelineFilter] = useState<number>(0); // 0 = all pipelines
  const [dealsMetric, setDealsMetric] = useState<'deals' | 'amount'>('deals');
  
  // Organization performance filters (using categories since org data not available)
  const [orgMetric, setOrgMetric] = useState<'count' | 'amount'>('amount');
  const [orgStatus, setOrgStatus] = useState<'won' | 'lost'>('won');
  const [orgSelectedMonth, setOrgSelectedMonth] = useState<number>(0); // 0 = all months

  // Lost reasons (Manager and Pipeline from top filters; Category stays in card)
  const [lostReasonsCategoryFilter, setLostReasonsCategoryFilter] = useState<string>('');
  const [lostReasonsByPipeline, setLostReasonsByPipeline] = useState<LostReasonsByPipelineResponse | null>(null);
  const [lostReasonsByUser, setLostReasonsByUser] = useState<LostReasonsByUserResponse | null>(null);
  const [lostByStage, setLostByStage] = useState<LostByStageResponse | null>(null);

  // Load dashboard data
  useEffect(() => {
    let cancelled = false;

    const loadDashboard = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const yearStart = new Date(selectedYear, 0, 1);
        const yearEnd = new Date(selectedYear, 11, 31);
        
        const [
          summaryData,
          revenueData,
          monthlyData,
          lostReasonsData,
          orgDealsStatusData,
          activitiesMonthlyData,
          dealsStatusByUserData,
          dealsStatusByPipelineData,
          salesPipelinesData,
          monthlyWonDealsData,
          lostByStageResp,
        ] = await Promise.all([
          categoryManagerDashboardApi.getSummary(),
          categoryManagerDashboardApi.getRevenueSummary({
            dateFrom: yearStart.toISOString().split('T')[0],
            dateTo: yearEnd.toISOString().split('T')[0],
          }),
          categoryManagerDashboardApi.getDealsStatusMonthly(selectedYear),
          categoryManagerDashboardApi.getLostReasons(),
          categoryManagerDashboardApi.getOrganizationDealsStatus(selectedYear),
          categoryManagerDashboardApi.getMonthlyUserActivitiesBySalesUser(selectedYear),
          categoryManagerDashboardApi.getDealsStatusMonthlyByUser(selectedYear),
          categoryManagerDashboardApi.getDealsStatusMonthlyByPipeline(selectedYear),
          categoryManagerDashboardApi.getSalesPipelines(),
          categoryManagerDashboardApi.getMonthlyWonDealsBySalesUser(selectedYear),
          dealsApi.getLostByStage().catch(() => null),
        ]);

        if (cancelled) return;

        setSummary(summaryData);
        setRevenueSummary(revenueData);
        setMonthlyStatus(monthlyData);
        setLostReasons(lostReasonsData);
        setOrgDealsStatus(orgDealsStatusData);
        setUserActivitiesMonthly(activitiesMonthlyData);
        setDealsStatusMonthlyByUser(dealsStatusByUserData);
        setDealsStatusMonthlyByPipeline(dealsStatusByPipelineData);
        setSalesPipelines(salesPipelinesData);
        setMonthlyWonDealsBySalesUser(monthlyWonDealsData);
        setLostByStage(lostByStageResp ?? null);
      } catch (err: any) {
        if (cancelled) return;
        console.error('Failed to load dashboard:', err);
        setError(err?.response?.data?.message || err?.message || 'Failed to load dashboard data');
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadDashboard();

    return () => {
      cancelled = true;
    };
  }, [selectedYear]);

  // Load lost reasons by pipeline and by user (for Lost reasons filters)
  useEffect(() => {
    let cancelled = false;
    const category = lostReasonsCategoryFilter.trim() || undefined;

    const load = async () => {
      try {
        const [byPipeline, byUser] = await Promise.all([
          categoryManagerDashboardApi.getLostReasonsByPipeline({ category }),
          categoryManagerDashboardApi.getLostReasonsByUser({ category }),
        ]);
        if (cancelled) return;
        setLostReasonsByPipeline(byPipeline);
        setLostReasonsByUser(byUser);
      } catch (err) {
        if (!cancelled) console.error('Failed to load lost reasons by pipeline/user:', err);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [lostReasonsCategoryFilter]);

  // Default category for Category Manager: if they only have a single category in
  // revenueSummary, automatically apply that to lost reasons + lost-by-stage charts
  useEffect(() => {
    if (!lostReasonsCategoryFilter && revenueSummary?.categories?.length === 1) {
      const onlyCategory = revenueSummary.categories[0]?.category ?? '';
      if (onlyCategory) {
        setLostReasonsCategoryFilter(onlyCategory);
      }
    }
  }, [revenueSummary, lostReasonsCategoryFilter]);

  // When a pipeline is selected, automatically set the Manager filter to that pipeline's owner
  useEffect(() => {
    if (!salesPipelines || pipelineFilter <= 0) return;

    const owner = salesPipelines.users.find((user) =>
      user.pipelines?.some((p) => p.pipelineId === pipelineFilter),
    );

    if (owner && owner.userId !== salesPerformanceUserFilter) {
      setSalesPerformanceUserFilter(owner.userId);
    }
  }, [pipelineFilter, salesPipelines, salesPerformanceUserFilter]);

  const formatCurrency = (value: number | null | undefined): string => {
    if (value == null) return '-';
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(value);
  };

  // X-axis order for lost-by-stage graph (same as Admin dashboard)
  const LOST_STAGE_ORDER = [
    'Lead In',
    'Qualified',
    'Contact Made',
    'Follow Up',
    'Meeting Schedule',
    'Contract Shared',
    'Diversion',
  ];

  // Lost deals by stage for this Category Manager (optionally filtered by category dropdown)
  const lostByStageChartData = useMemo(() => {
    const stages = lostByStage?.stages ?? [];
    if (!stages.length) return null;

    const normalize = (name: string) =>
      name
        .toLowerCase()
        .replace(/&/g, 'and')
        .replace(/[^a-z0-9]/g, '');

    const selectedCategory = lostReasonsCategoryFilter.trim() || null;

    const stageByKey = new Map<string, { count: number; totalDays: number }>();
    for (const s of stages) {
      const key = normalize(s.stageName);

      let count = s.lostCount;
      if (selectedCategory && Array.isArray(s.categories)) {
        const target = normalize(selectedCategory);
        const match = s.categories.find((c) => normalize(String(c.category ?? '')) === target);
        count = match ? match.lostCount : 0;
      }

      const prev = stageByKey.get(key) ?? { count: 0, totalDays: 0 };
      const newCount = prev.count + count;
      const avgDays = Number.isFinite(s.avgDaysToLost) ? s.avgDaysToLost : 0;
      const newTotalDays = prev.totalDays + count * avgDays;
      stageByKey.set(key, { count: newCount, totalDays: newTotalDays });
    }

    const labels: string[] = [];
    const counts: number[] = [];
    const avgDaysSeries: number[] = [];
    for (const orderLabel of LOST_STAGE_ORDER) {
      const key = normalize(orderLabel);
      const stats =
        stageByKey.get(key) ??
        (key === normalize('Meeting Schedule') ? stageByKey.get(normalize('Meeting Scheduled')) : undefined);
      labels.push(orderLabel);
      const count = stats?.count ?? 0;
      const avgDays =
        stats && stats.count > 0 ? stats.totalDays / stats.count : 0;
      counts.push(count);
      avgDaysSeries.push(avgDays);
    }

    return {
      labels,
      datasets: [
        {
          label: selectedCategory ? `Lost deals – ${selectedCategory}` : 'Lost deals count',
          data: counts,
          borderColor: '#ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.08)',
          borderWidth: 2,
          fill: true,
          tension: 0.2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#ef4444',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          yAxisID: 'y',
          order: 1,
        },
        {
          label: 'Avg days to lost',
          data: avgDaysSeries,
          borderColor: '#0ea5e9',
          backgroundColor: 'rgba(14, 165, 233, 0.18)',
          borderWidth: 2,
          fill: true,
          tension: 0.2,
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: '#0ea5e9',
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
          yAxisID: 'y1',
          order: 2,
        },
      ],
    };
  }, [lostByStage, lostReasonsCategoryFilter]);

  const lostByStageChartOptions: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          mode: 'nearest',
          intersect: true,
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#fecaca',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'line'>) => {
              const value = ctx.parsed.y ?? 0;
              if (ctx.datasetIndex === 0) {
                return [`Lost deals: ${Number(value).toFixed(0)}`];
              }
              if (ctx.datasetIndex === 1) {
                return [`Avg days to lost: ${Number(value).toFixed(2)} days`];
              }
              return `${ctx.formattedValue}`;
            },
          },
        },
      },
      scales: {
        x: {
          title: { display: true, text: 'Stage' },
          ticks: { maxRotation: 45, minRotation: 0 },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Lost deals count' },
          ticks: { precision: 0 },
        },
        y1: {
          position: 'right',
          beginAtZero: true,
          title: { display: true, text: 'Avg days to lost' },
          grid: { drawOnChartArea: false },
        },
      },
    }),
    [],
  );

  // Calculate revenue and deal count filtered by pipeline or manager
  const filteredRevenue = useMemo(() => {
    // Priority: Pipeline filter > Manager filter > All (summary)
    
    // Pipeline filter: calculate from dealsStatusMonthlyByPipeline
    if (pipelineFilter > 0 && dealsStatusMonthlyByPipeline?.pipelines?.length) {
      const pipeline = dealsStatusMonthlyByPipeline.pipelines.find(
        (p) => p.pipelineId === pipelineFilter
      );
      
      if (pipeline?.months?.length) {
        const totalWonValue = pipeline.months.reduce((sum, m) => sum + (m.wonValue ?? 0), 0);
        const totalWonDeals = pipeline.months.reduce((sum, m) => sum + (m.wonCount ?? 0), 0);
        return { totalWonValue, totalWonDeals };
      }
      
      return { totalWonValue: 0, totalWonDeals: 0 };
    }

    // Manager filter: calculate from dealsStatusMonthlyByUser
    if (salesPerformanceUserFilter > 0) {
      if (!dealsStatusMonthlyByUser?.users?.length) {
        return { totalWonValue: 0, totalWonDeals: 0 };
      }

      const user = dealsStatusMonthlyByUser.users.find(
        (u) => u.userId === salesPerformanceUserFilter,
      );

      if (!user?.months?.length) {
        return { totalWonValue: 0, totalWonDeals: 0 };
      }

      const totalWonValue = user.months.reduce((sum, m) => sum + (m.wonValue ?? 0), 0);
      const totalWonDeals = user.months.reduce((sum, m) => sum + (m.wonCount ?? 0), 0);

      return { totalWonValue, totalWonDeals };
    }

    // All: use summary totals
    return {
      totalWonValue: summary?.totalWonValue ?? 0,
      totalWonDeals: summary?.totalWonDeals ?? 0,
    };
  }, [summary, dealsStatusMonthlyByUser, dealsStatusMonthlyByPipeline, salesPerformanceUserFilter, pipelineFilter]);

  // Get available users for Sales Performance filter
  const availableSalesUsers = useMemo(() => {
    const userMap = new Map<number, { userId: number; userName: string }>();
    
    // Collect users from monthly status (for deals-based filters)
    if (monthlyStatus?.months) {
      monthlyStatus.months.forEach((month) => {
        if (month.users && Array.isArray(month.users)) {
          month.users.forEach((user) => {
            if (!userMap.has(user.userId)) {
              userMap.set(user.userId, {
                userId: user.userId,
                userName: user.userName || user.email || `User ${user.userId}`,
              });
            }
          });
        }
      });
    }
    
    // Collect users from activities (for activity-based filters)
    if (userActivitiesMonthly?.users) {
      userActivitiesMonthly.users.forEach((user) => {
        if (!userMap.has(user.userId)) {
          userMap.set(user.userId, {
            userId: user.userId,
            userName: user.userName || user.email || `User ${user.userId}`,
          });
        }
      });
    }
    
    // Collect users from deals status by user (for Deals chart manager filter)
    if (dealsStatusMonthlyByUser?.users) {
      dealsStatusMonthlyByUser.users.forEach((user) => {
        if (!userMap.has(user.userId)) {
          userMap.set(user.userId, {
            userId: user.userId,
            userName: user.userName || user.email || `User ${user.userId}`,
          });
        }
      });
    }
    
    return Array.from(userMap.values()).sort((a, b) => 
      a.userName.localeCompare(b.userName)
    );
  }, [monthlyStatus, userActivitiesMonthly, dealsStatusMonthlyByUser]);

  // Sales Performance Chart Data - based on monthly breakdown by user or pipeline
  const salesPerformanceChartData = useMemo(() => {
    const isActivityFilter =
      salesPerformanceFilter === 'calls' ||
      salesPerformanceFilter === 'meeting' ||
      salesPerformanceFilter === 'activity';

    // Commission ratio uses monthly won deals by sales user with commission
    if (salesPerformanceFilter === 'commission_ratio') {
      if (!monthlyWonDealsBySalesUser?.users?.length) {
        return null;
      }

      let users = monthlyWonDealsBySalesUser.users;

      // Filter by selected user if a specific user is selected
      if (salesPerformanceUserFilter > 0) {
        users = users.filter((u) => u.userId === salesPerformanceUserFilter);
        if (users.length === 0) return null;
      }

      // First pass: compute total commission per month across *all* users in scope
      const totalCommissionByMonth = new Array(12).fill(0);
      monthlyWonDealsBySalesUser.users.forEach((user) => {
        (user.months ?? []).forEach((m) => {
          const idx = (m.month ?? 0) - 1;
          if (idx < 0 || idx >= 12) return;
          const commission = m.totalDealCommission ?? 0;
          totalCommissionByMonth[idx] += commission;
        });
      });

      const datasets = users.slice(0, 8).map((user, index) => {
        const commissionAmounts = new Array(12).fill(0);
        const commissionPercentages = new Array(12).fill(0);

        (user.months ?? []).forEach((m) => {
          const idx = (m.month ?? 0) - 1;
          if (idx < 0 || idx >= 12) return;

          const commission = m.totalDealCommission ?? 0;
          commissionAmounts[idx] = commission;
          const totalForMonth = totalCommissionByMonth[idx] ?? 0;
          const percentage =
            totalForMonth > 0 ? (commission / totalForMonth) * 100 : 0;
          commissionPercentages[idx] = percentage;
        });

        const data = salesPerformanceMetric === 'deals' ? commissionAmounts : commissionPercentages;

        return {
          label: user.userName || user.email || `User ${user.userId}`,
          data,
          backgroundColor: USER_PALETTE[index % USER_PALETTE.length],
        };
      });

      return {
        labels: MONTH_LABELS,
        datasets,
      };
    }

    // Activity-based filters (calls / meeting / activity) use the user activities endpoint
    if (isActivityFilter) {
      if (!userActivitiesMonthly?.users?.length) {
        return null;
      }

      let users = userActivitiesMonthly.users;
      
      // Filter by selected user if a specific user is selected
      if (salesPerformanceUserFilter > 0) {
        users = users.filter((u) => u.userId === salesPerformanceUserFilter);
        if (users.length === 0) return null;
      }

      const datasets = users.slice(0, 8).map((user, index) => {
        const counts = new Array(12).fill(0);
        const minutes = new Array(12).fill(0);

        (user.months ?? []).forEach((m) => {
          const idx = (m.month ?? 0) - 1;
          if (idx < 0 || idx >= 12) return;

          if (salesPerformanceFilter === 'calls') {
            counts[idx] = m.callCount ?? 0;
            minutes[idx] = m.totalCallMinutes ?? 0;
          } else if (salesPerformanceFilter === 'meeting') {
            counts[idx] = m.meetingCount ?? 0;
            minutes[idx] = m.totalMeetingMinutes ?? 0;
          } else {
            const totalActivities = m.totalActivities ?? 0;
            const callCount = m.callCount ?? 0;
            const meetingCount = m.meetingCount ?? 0;
            const activityCountForMonth = Math.max(
              0,
              totalActivities - callCount - meetingCount,
            );
            counts[idx] = activityCountForMonth;
            // No separate minutes value for generic activities; reuse count
            minutes[idx] = activityCountForMonth;
          }
        });

        const data = salesPerformanceMetric === 'deals' ? counts : minutes;

        return {
          label: user.userName || user.email || `User ${user.userId}`,
          data,
          backgroundColor: USER_PALETTE[index % USER_PALETTE.length],
        };
      });

      return {
        labels: MONTH_LABELS,
        datasets,
      };
    }

    // Deals-based filters (won / lost / in progress)
    // When a pipeline is selected, show deals only from that pipeline;
    // otherwise, use monthly status by user.

    // Pipeline-specific view using dealsStatusMonthlyByPipeline
    if (
      pipelineFilter > 0 &&
      dealsStatusMonthlyByPipeline?.pipelines &&
      dealsStatusMonthlyByPipeline.pipelines.length
    ) {
      const pipeline = dealsStatusMonthlyByPipeline.pipelines.find(
        (p) => p.pipelineId === pipelineFilter,
      );
      const months = pipeline?.months ?? [];
      if (!months.length) return null;

      const datasetLabel =
        salesPerformanceFilter === 'won'
          ? 'Won'
          : salesPerformanceFilter === 'lost'
          ? 'Lost'
          : 'In Progress';

      const data = MONTH_LABELS.map((_, idx) => {
        const monthRow = months.find((m) => m.month === idx + 1);
        if (!monthRow) return 0;

        if (salesPerformanceFilter === 'won') {
          return salesPerformanceMetric === 'deals'
            ? monthRow.wonCount
            : monthRow.wonValue;
        }
        if (salesPerformanceFilter === 'lost') {
          return salesPerformanceMetric === 'deals'
            ? monthRow.lostCount
            : monthRow.lostValue;
        }
        // in_progress
        return salesPerformanceMetric === 'deals'
          ? monthRow.inProgressCount
          : monthRow.inProgressValue;
      });

      return {
        labels: MONTH_LABELS,
        datasets: [
          {
            label: datasetLabel,
            data,
            backgroundColor: USER_PALETTE[0],
          },
        ],
      };
    }

    // No pipeline filter: use monthly status by user
    if (!monthlyStatus?.months.length) return null;

    const months = monthlyStatus.months.sort((a, b) => a.month - b.month);
    
    // Collect all unique users from all months
    const userMap = new Map<number, { userId: number; userName: string; email: string }>();
    
    months.forEach((month) => {
      if (month.users && Array.isArray(month.users)) {
        month.users.forEach((user) => {
          // Filter by selected user if a specific user is selected
          if (salesPerformanceUserFilter > 0 && user.userId !== salesPerformanceUserFilter) {
            return;
          }
          if (!userMap.has(user.userId)) {
            userMap.set(user.userId, {
              userId: user.userId,
              userName: user.userName || user.email || `User ${user.userId}`,
              email: user.email || '',
            });
          }
        });
      }
    });

    // If no users found in monthly breakdown, fall back to showing overall monthly totals
    if (userMap.size === 0) {
      return {
        labels: months.map((m) => MONTH_LABELS[m.month - 1]),
        datasets: [
          {
            label: salesPerformanceFilter === 'won' ? 'Won' : salesPerformanceFilter === 'lost' ? 'Lost' : 'In Progress',
            data: months.map((m) => {
              if (salesPerformanceFilter === 'won') {
                return salesPerformanceMetric === 'deals' ? m.wonCount : m.wonValue;
              } else if (salesPerformanceFilter === 'lost') {
                return salesPerformanceMetric === 'deals' ? m.lostCount : m.lostValue;
              } else {
                return salesPerformanceMetric === 'deals' ? m.inProgressCount : m.inProgressValue;
              }
            }),
            backgroundColor: USER_PALETTE[0],
          },
        ],
      };
    }

    // Create datasets for each user with their monthly data
    const datasets = Array.from(userMap.values()).slice(0, 8).map((userInfo, index) => {
      const monthlyData = months.map((month) => {
        // Find user data for this month
        const userData = month.users?.find((u) => u.userId === userInfo.userId);
        
        if (!userData) return 0;

        // Return the appropriate value based on filter and metric
        if (salesPerformanceFilter === 'won') {
          return salesPerformanceMetric === 'deals' ? userData.wonCount : userData.wonValue;
        } else if (salesPerformanceFilter === 'lost') {
          return salesPerformanceMetric === 'deals' ? userData.lostCount : userData.lostValue;
        } else {
          return salesPerformanceMetric === 'deals' ? userData.inProgressCount : userData.inProgressValue;
        }
      });

      return {
        label: userInfo.userName,
        data: monthlyData,
        backgroundColor: USER_PALETTE[index % USER_PALETTE.length],
      };
    });

    return {
      labels: months.map((m) => MONTH_LABELS[m.month - 1]),
      datasets,
    };
  }, [
    monthlyStatus,
    userActivitiesMonthly,
    monthlyWonDealsBySalesUser,
    dealsStatusMonthlyByPipeline,
    salesPerformanceFilter,
    salesPerformanceMetric,
    salesPerformanceUserFilter,
    pipelineFilter,
  ]);

  // Deals Chart Data - by Pipeline (when pipeline filter set) or by User (filtered by Manager)
  const dealsChartData = useMemo(() => {
    const isAmount = dealsMetric === 'amount';

    // Pipeline filter: use deals-status-monthly-by-pipeline for selected pipeline
    if (pipelineFilter > 0 && dealsStatusMonthlyByPipeline?.pipelines?.length) {
      const pipeline = dealsStatusMonthlyByPipeline.pipelines.find(
        (p) => p.pipelineId === pipelineFilter
      );
      const months = pipeline?.months ?? [];
      if (!months.length) return null;

      const getMonthValue = (
        monthIndex: number,
        getter: (m: { month: number; wonCount: number; wonValue: number; lostCount: number; lostValue: number; inProgressCount: number; inProgressValue: number }) => number
      ) => {
        const monthRow = months.find((m) => m.month === monthIndex + 1);
        return monthRow ? getter(monthRow) : 0;
      };

      return {
        labels: MONTH_LABELS,
        datasets: [
          {
            label: 'Won',
            data: MONTH_LABELS.map((_, i) =>
              getMonthValue(i, (m) => (isAmount ? m.wonValue : m.wonCount))
            ),
            backgroundColor: '#22c55e',
          },
          {
            label: 'Lost',
            data: MONTH_LABELS.map((_, i) =>
              getMonthValue(i, (m) => (isAmount ? m.lostValue : m.lostCount))
            ),
            backgroundColor: '#ef4444',
          },
          {
            label: 'In Progress',
            data: MONTH_LABELS.map((_, i) =>
              getMonthValue(i, (m) => (isAmount ? m.inProgressValue : m.inProgressCount))
            ),
            backgroundColor: '#facc15',
          },
        ],
      };
    }

    // No pipeline filter: use deals-status-monthly-by-user, filtered by Manager
    const users = dealsStatusMonthlyByUser?.users ?? [];
    if (!users.length) return null;

    const filteredUsers =
      salesPerformanceUserFilter > 0
        ? users.filter((u) => u.userId === salesPerformanceUserFilter)
        : users;

    if (!filteredUsers.length) return null;

    const getMonthValue = (
      monthIndex: number,
      getter: (m: { month: number; wonCount: number; wonValue: number; lostCount: number; lostValue: number; inProgressCount: number; inProgressValue: number }) => number
    ) => {
      let total = 0;
      filteredUsers.forEach((user) => {
        const monthRow = user.months?.find((m) => m.month === monthIndex + 1);
        if (monthRow) total += getter(monthRow);
      });
      return total;
    };

    return {
      labels: MONTH_LABELS,
      datasets: [
        {
          label: 'Won',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isAmount ? m.wonValue : m.wonCount))
          ),
          backgroundColor: '#22c55e',
        },
        {
          label: 'Lost',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isAmount ? m.lostValue : m.lostCount))
          ),
          backgroundColor: '#ef4444',
        },
        {
          label: 'In Progress',
          data: MONTH_LABELS.map((_, i) =>
            getMonthValue(i, (m) => (isAmount ? m.inProgressValue : m.inProgressCount))
          ),
          backgroundColor: '#facc15',
        },
      ],
    };
  }, [dealsStatusMonthlyByUser, dealsStatusMonthlyByPipeline, salesPerformanceUserFilter, pipelineFilter, dealsMetric]);

  const chartOptions: ChartOptions<'bar'> = useMemo(
    () => {
      const isActivityFilter =
        salesPerformanceFilter === 'calls' ||
        salesPerformanceFilter === 'meeting' ||
        salesPerformanceFilter === 'activity';

      return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            display: false,
          },
          tooltip: {
            mode: 'index',
            intersect: false,
            backgroundColor: '#ffffff',
            titleColor: '#0f172a',
            bodyColor: '#0f172a',
            borderColor: '#e5e7eb',
            borderWidth: 1,
            callbacks: {
              label: (ctx: TooltipItem<'bar'>) => {
                const label = ctx.dataset.label || '';
                const val = ctx.parsed.y ?? 0;

                // Activity filters: show count or minutes without currency
                if (isActivityFilter) {
                  if (salesPerformanceMetric === 'deals') {
                    return `${label}: ${val}`;
                  }
                  return `${label}: ${val} minutes`;
                }

                // Commission ratio: amount => ₹, metric "amount" => percentage
                if (salesPerformanceFilter === 'commission_ratio') {
                  if (salesPerformanceMetric === 'deals') {
                    return `${label}: ${formatCurrency(val)}`;
                  }
                  return `${label}: ${val.toFixed(1)}%`;
                }

                // Deals vs deal amount
                if (salesPerformanceMetric === 'deals') {
                  return `${label}: ${val} deals`;
                }
                return `${label}: ${formatCurrency(val)}`;
              },
              footer: (items: TooltipItem<'bar'>[]) => {
                if (!items.length) return '';

                const total = items.reduce(
                  (sum: number, item: TooltipItem<'bar'>) => sum + (item.parsed.y ?? 0),
                  0,
                );

                // Activity filters: total count or total minutes
                if (isActivityFilter) {
                  if (salesPerformanceMetric === 'deals') {
                    return `Total: ${total}`;
                  }
                  return `Total minutes: ${total}`;
                }

                // Commission ratio: show total commission amount or total percentage
                if (salesPerformanceFilter === 'commission_ratio') {
                  if (salesPerformanceMetric === 'deals') {
                    return `Total commission (all users): ${formatCurrency(total)}`;
                  }
                  return `Total percentage (all users): ${total.toFixed(1)}%`;
                }

                // Deals-based filters: total deals or total amount
                if (salesPerformanceMetric === 'deals') {
                  return `Total deals (all users): ${total}`;
                }
                return `Total amount (all users): ${formatCurrency(total)}`;
              },
            },
          },
        },
        scales: {
          x: {
            stacked: true,
          },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: {
              callback: function (value) {
                // For activity filters, always show plain numbers (no currency)
                if (isActivityFilter) {
                  return value;
                }

                // Commission ratio: show ₹ for amount metric, % for percentage metric
                if (salesPerformanceFilter === 'commission_ratio') {
                  if (salesPerformanceMetric === 'deals') {
                    return formatCurrency(Number(value));
                  }
                  return `${Number(value).toFixed(0)}%`;
                }

                if (salesPerformanceMetric === 'amount' || dealsMetric === 'amount') {
                  return formatCurrency(Number(value));
                }
                return value;
              },
            },
          },
        },
      };
    },
    [salesPerformanceFilter, salesPerformanceMetric, dealsMetric],
  );

  const dealsChartOptions: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: false, // We show custom legend in the UI
      },
      tooltip: {
        mode: 'index',
        intersect: false,
        backgroundColor: '#ffffff',
        titleColor: '#0f172a',
        bodyColor: '#0f172a',
        borderColor: '#e5e7eb',
        borderWidth: 1,
        callbacks: {
          label: function(context) {
            const label = context.dataset.label || '';
            const value = context.parsed.y;
            if (dealsMetric === 'amount') {
              return `${label}: ${formatCurrency(value)}`;
            }
            return `${label}: ${value}`;
          },
        },
      },
    },
    scales: {
      x: {
        stacked: true,
      },
      y: {
        stacked: true,
        beginAtZero: true,
        ticks: {
          callback: function(value) {
            if (dealsMetric === 'amount') {
              return formatCurrency(Number(value));
            }
            return value;
          },
        },
      },
    },
  };

  // Organization Performance Pie Chart Data
  const orgPieEntries = useMemo(() => {
    if (!orgDealsStatus || !orgDealsStatus.organizations?.length) {
      return [];
    }

    const orgEntries = orgDealsStatus.organizations
      .map((org) => {
        let value = 0;

        if (orgSelectedMonth && orgSelectedMonth >= 1 && orgSelectedMonth <= 12) {
          const monthRow = org.months?.find((m) => m.month === orgSelectedMonth);
          if (orgStatus === 'won') {
            value = orgMetric === 'count' ? (monthRow?.wonCount ?? 0) : (monthRow?.wonValue ?? 0);
          } else {
            value = orgMetric === 'count' ? (monthRow?.lostCount ?? 0) : (monthRow?.lostValue ?? 0);
          }
        } else {
          if (orgStatus === 'won') {
            value = orgMetric === 'count' ? (org.wonCountAll ?? 0) : (org.wonValueAll ?? 0);
          } else {
            value = orgMetric === 'count' ? (org.lostCountAll ?? 0) : (org.lostValueAll ?? 0);
          }
        }

        return {
          organizationId: org.organizationId,
          organizationName: org.organizationName || `Org #${org.organizationId}`,
          value,
        };
      })
      .filter((e) => e.value > 0);

    if (!orgEntries.length) return [];

    return orgEntries.sort((a, b) => b.value - a.value);
  }, [orgDealsStatus, orgSelectedMonth, orgMetric, orgStatus]);

  const orgPieData = useMemo(() => {
    if (!orgPieEntries.length) return null;

    return {
      labels: orgPieEntries.map((e) => e.organizationName),
      datasets: [
        {
          data: orgPieEntries.map((e) => e.value),
          backgroundColor: orgPieEntries.map((_, idx) => ORG_PALETTE[idx % ORG_PALETTE.length]),
          borderColor: 'transparent',
          borderWidth: 0,
        },
      ],
    };
  }, [orgPieEntries]);

  const orgPieOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'doughnut'>) => {
              const label = ctx.label || '';
              const val = ctx.parsed ?? 0;
              if (!val) return '';
              if (orgMetric === 'count') {
                return `${label}: ${val}`;
              }
              return `${label}: ${formatCurrency(val)}`;
            },
          },
        },
      },
      cutout: '0%', // full pie
    }),
    [orgMetric],
  );

  // Lost Reasons Donut Chart
  const LOST_REASON_ORDER = [
    'Slot Not Open',
    'Not Interested',
    'Date Postponed',
    'Not Available',
    'Ghosted',
    'Budget Issue',
    'Booked Someone Else',
  ];

  const normalizedLostReasons = useMemo(() => {
    let apiReasons: { reason: string; count: number }[] = [];

    if (pipelineFilter > 0 && lostReasonsByPipeline?.pipelines?.length) {
      const pipeline = lostReasonsByPipeline.pipelines.find(
        (p) => p.pipelineId === pipelineFilter,
      );
      apiReasons = pipeline?.reasons ?? [];
    } else if (salesPerformanceUserFilter > 0 && lostReasonsByUser?.users?.length) {
      const user = lostReasonsByUser.users.find((u) => u.userId === salesPerformanceUserFilter);
      apiReasons = user?.reasons ?? [];
    } else {
      apiReasons = lostReasons?.reasons ?? [];
    }

    const byReason = new Map<string, number>();
    apiReasons.forEach((r) => {
      const key = (r.reason ?? '').trim();
      if (!key) return;
      byReason.set(key, (byReason.get(key) ?? 0) + (r.count ?? 0));
    });

    const ordered = LOST_REASON_ORDER.map((reason) => ({
      reason,
      count: byReason.get(reason) ?? 0,
    }));

    const extras = Array.from(byReason.entries())
      .filter(([reason]) => !LOST_REASON_ORDER.includes(reason))
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => ({ reason, count }));

    return [...ordered, ...extras];
  }, [
    lostReasons,
    lostReasonsByPipeline,
    lostReasonsByUser,
    pipelineFilter,
    salesPerformanceUserFilter,
  ]);

  const lostReasonsData = useMemo(() => {
    if (!normalizedLostReasons.length) {
      return null;
    }

    const labels = normalizedLostReasons.map((r) => r.reason);
    const counts = normalizedLostReasons.map((r) => r.count);

    return {
      labels,
      datasets: [
        {
          data: counts,
          backgroundColor: labels.map((_, idx) => ORG_PALETTE[idx % ORG_PALETTE.length]),
          borderColor: 'transparent',
          borderWidth: 0,
        },
      ],
    };
  }, [normalizedLostReasons]);

  const lostReasonsTotal = useMemo(
    () => normalizedLostReasons.reduce((sum, r) => sum + (r.count ?? 0), 0),
    [normalizedLostReasons],
  );

  const lostReasonsOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          backgroundColor: '#ffffff',
          titleColor: '#0f172a',
          bodyColor: '#0f172a',
          borderColor: '#e5e7eb',
          borderWidth: 1,
          callbacks: {
            label: (ctx: TooltipItem<'doughnut'>) => {
              const label = ctx.label || '';
              const val = ctx.parsed ?? 0;
              if (!val || !lostReasonsTotal) return '';
              const pct = (val / lostReasonsTotal) * 100;
              return `${label}: ${val} (${pct.toFixed(1)}%)`;
            },
          },
        },
      },
      cutout: '60%',
    }),
    [lostReasonsTotal],
  );

  return (
    <div className="role-dashboard-page">
      {/* Top filters */}
      <div style={{
        marginBottom: '24px',
        padding: '16px',
        background: '#ffffff',
        borderRadius: '8px',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.1)',
        display: 'flex',
        flexWrap: 'wrap',
        gap: '24px',
        alignItems: 'flex-end',
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '200px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Manager</label>
          <select
            value={salesPerformanceUserFilter}
            onChange={(e) => setSalesPerformanceUserFilter(Number(e.target.value))}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer',
            }}
          >
            <option value={0}>All</option>
            {availableSalesUsers.map((user) => (
              <option key={user.userId} value={user.userId}>
                {user.userName}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '200px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Pipeline</label>
          <select
            value={pipelineFilter}
            onChange={(e) => setPipelineFilter(Number(e.target.value))}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer',
            }}
          >
            <option value={0}>All</option>
            {revenueSummary?.pipelines?.map((p) => (
              <option key={p.pipelineId} value={p.pipelineId}>
                {p.pipelineName || `Pipeline ${p.pipelineId}`}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '150px' }}>
          <label style={{ fontSize: '0.875rem', fontWeight: 500, color: '#374151' }}>Year</label>
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            style={{
              padding: '8px 12px',
              border: '1px solid #d1d5db',
              borderRadius: '6px',
              fontSize: '0.875rem',
              background: '#ffffff',
              cursor: 'pointer',
            }}
          >
            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div style={{
          padding: '12px 16px',
          background: '#fee2e2',
          border: '1px solid #ef4444',
          borderRadius: '8px',
          color: '#b91c1c',
          marginBottom: '24px',
        }}>
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="analytics-empty">Loading dashboard data…</div>
      ) : (
        <section className="role-dashboard-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {/* Revenue Card */}
          <article className="role-dashboard-card admin-revenue-card">
            <header className="admin-revenue-header">
              <span className="admin-revenue-label">Revenue till date</span>
            </header>
            <div className="admin-revenue-value-wrapper">
              <span className="admin-revenue-value">
                {formatCurrency(filteredRevenue.totalWonValue)}
              </span>
            </div>
            <div style={{ marginTop: 4, fontSize: '0.8rem', color: '#64748b', textAlign: 'center' }}>
              {pipelineFilter > 0
                ? 'Total value of WON deals for selected pipeline'
                : salesPerformanceUserFilter > 0
                ? 'Total value of WON deals for selected manager'
                : 'Total value of all WON deals till today'}
              {filteredRevenue.totalWonDeals > 0 && (
                <span style={{ display: 'block', marginTop: '4px', fontWeight: 500 }}>
                  ({filteredRevenue.totalWonDeals} {filteredRevenue.totalWonDeals === 1 ? 'deal' : 'deals'})
                </span>
              )}
            </div>
          </article>

          {/* Sales Performance Card */}
          <article className="role-dashboard-card admin-sales-card">
            <header className="admin-sales-header">
              <div>
                <h2>Sales performance</h2>
              </div>
              <div className="admin-sales-toggle">
                <span className="admin-sales-filter-label">Filter</span>
                <select
                  className="admin-sales-filter"
                  value={salesPerformanceFilter}
                  onChange={(e) => {
                    const value = e.target.value as typeof salesPerformanceFilter;
                    setSalesPerformanceFilter(value);
                    // For "Activity" we always show count only, so force metric to "deals"
                    if (value === 'activity') {
                      setSalesPerformanceMetric('deals');
                    }
                  }}
                >
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                  <option value="in_progress">In Progress</option>
                  <option value="calls">Calls</option>
                  <option value="meeting">Meeting</option>
                  <option value="activity">Activity</option>
                  <option value="commission_ratio">Commission ratio</option>
                </select>
                <div className="admin-sales-metric-toggle">
                  <span>Metric:</span>
                  <label className="admin-sales-metric-option">
                    <input
                      type="radio"
                      name="salesPerformanceMetric"
                      value="deals"
                      checked={salesPerformanceMetric === 'deals'}
                      onChange={() => setSalesPerformanceMetric('deals')}
                    />
                  {salesPerformanceFilter === 'calls' ||
                  salesPerformanceFilter === 'meeting' ||
                  salesPerformanceFilter === 'activity'
                    ? 'Count'
                    : salesPerformanceFilter === 'commission_ratio'
                      ? 'Amount'
                      : 'Deals'}
                  </label>
                {salesPerformanceFilter !== 'activity' && (
                  <label className="admin-sales-metric-option">
                    <input
                      type="radio"
                      name="salesPerformanceMetric"
                      value="amount"
                      checked={salesPerformanceMetric === 'amount'}
                      onChange={() => setSalesPerformanceMetric('amount')}
                    />
                    {salesPerformanceFilter === 'calls' || salesPerformanceFilter === 'meeting'
                      ? 'Minutes'
                      : salesPerformanceFilter === 'commission_ratio'
                        ? 'Percentage'
                        : 'Deal amount'}
                  </label>
                )}
                </div>
              </div>
            </header>

            {!salesPerformanceChartData && !isLoading && (
              <div className="analytics-empty">
                No data available for selected filter.
              </div>
            )}

            {salesPerformanceChartData && (
              <div style={{ height: 'clamp(240px, 34vh, 320px)' }}>
                <Bar data={salesPerformanceChartData} options={chartOptions} />
              </div>
            )}
          </article>

          {/* Deals Card */}
          <article className="role-dashboard-card admin-sales-card">
            <header className="admin-sales-header">
              <div>
                <h2>Deals</h2>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: '0.8rem', color: '#64748b' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 10, height: 10, borderRadius: '999px', background: '#22c55e' }} />
                    <span>Won</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 10, height: 10, borderRadius: '999px', background: '#ef4444' }} />
                    <span>Lost</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 10, height: 10, borderRadius: '999px', background: '#facc15' }} />
                    <span>Open</span>
                  </div>
                </div>
                <div className="admin-sales-metric-toggle">
                  <span>Metric:</span>
                  <label className="admin-sales-metric-option">
                    <input
                      type="radio"
                      name="dealsMetric"
                      value="deals"
                      checked={dealsMetric === 'deals'}
                      onChange={() => setDealsMetric('deals')}
                    />
                    Count
                  </label>
                  <label className="admin-sales-metric-option">
                    <input
                      type="radio"
                      name="dealsMetric"
                      value="amount"
                      checked={dealsMetric === 'amount'}
                      onChange={() => setDealsMetric('amount')}
                    />
                    Amount
                  </label>
                </div>
              </div>
            </header>

            {!dealsChartData && !isLoading && (
              <div className="analytics-empty">
                No deals found for the selected year.
              </div>
            )}

            {dealsChartData && (
              <div style={{ height: 'clamp(240px, 34vh, 320px)' }}>
                <Bar data={dealsChartData} options={dealsChartOptions} />
              </div>
            )}
          </article>
        </section>
      )}

      {/* Additional Widgets Section */}
      {!isLoading && (
        <section className="role-dashboard-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          {/* Organization Performance Pie Chart */}
          <article className="role-dashboard-card admin-sales-card">
            <header className="admin-sales-header">
              <div>
                <h2>Organization performance</h2>
              </div>
              <div className="admin-sales-toggle">
                <div className="admin-sales-metric-toggle">
                  <span>Metric:</span>
                  <label className="admin-sales-metric-option">
                    <input
                      type="radio"
                      name="orgMetric"
                      value="count"
                      checked={orgMetric === 'count'}
                      onChange={() => setOrgMetric('count')}
                    />
                    Count
                  </label>
                  <label className="admin-sales-metric-option">
                    <input
                      type="radio"
                      name="orgMetric"
                      value="amount"
                      checked={orgMetric === 'amount'}
                      onChange={() => setOrgMetric('amount')}
                    />
                    Amount
                  </label>
                </div>
                <div className="admin-sales-metric-toggle">
                  <span>Status:</span>
                  <select
                    className="admin-sales-filter"
                    value={orgStatus}
                    onChange={(e) => setOrgStatus(e.target.value as 'won' | 'lost')}
                  >
                    <option value="won">Won</option>
                    <option value="lost">Lost</option>
                  </select>
                </div>
                <div className="admin-sales-metric-toggle">
                  <span>Month:</span>
                  <select
                    className="admin-sales-filter"
                    value={orgSelectedMonth}
                    onChange={(e) => setOrgSelectedMonth(Number(e.target.value))}
                  >
                    <option value={0}>All</option>
                    {MONTH_LABELS.map((label, idx) => (
                      <option key={label} value={idx + 1}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </header>

            {isLoading && !orgPieData && (
              <div className="analytics-empty">Loading organization summary…</div>
            )}

            {!isLoading && !orgPieData && (
              <div className="analytics-empty">
                No organization summary available for the selected year.
              </div>
            )}

            {orgPieData && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 24,
                  minHeight: 'clamp(240px, 32vh, 280px)',
                }}
              >
                <div style={{ flex: '0 1 200px', minWidth: 180, height: 'clamp(220px, 30vh, 260px)' }}>
                  <Doughnut data={orgPieData} options={orgPieOptions} />
                </div>
                <div
                  style={{
                    flex: '1 1 260px',
                    minWidth: 260,
                    maxHeight: 'clamp(160px, 26vh, 220px)',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    rowGap: 6,
                    fontSize: '0.8rem',
                    color: '#475569',
                  }}
                >
                  {orgPieEntries.map((e, idx) => (
                    <div
                      key={`${e.organizationId}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        maxWidth: '100%',
                        whiteSpace: 'normal',
                        overflowWrap: 'anywhere',
                      }}
                      title={e.organizationName}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '999px',
                          flexShrink: 0,
                          background: (orgPieData.datasets[0].backgroundColor as string[])[idx],
                        }}
                      />
                      <span style={{ flex: 1, minWidth: 0 }}>{e.organizationName}</span>
                      <span style={{ fontWeight: 600, color: '#0f172a', flexShrink: 0 }}>
                        {orgMetric === 'count'
                          ? e.value.toLocaleString('en-IN')
                          : `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(e.value)}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </article>

          {/* Lost Reasons Donut Chart */}
          <article className="role-dashboard-card admin-sales-card">
            <header className="admin-sales-header">
              <div>
                <h2>Lost reasons</h2>
              </div>
              <div className="admin-sales-toggle">
                <div className="admin-sales-metric-toggle">
                  <span>Category:</span>
                  <select
                    className="admin-sales-filter"
                    value={lostReasonsCategoryFilter}
                    onChange={(e) => setLostReasonsCategoryFilter(e.target.value)}
                  >
                    <option value="">All</option>
                    {revenueSummary?.categories?.map((c) => (
                      <option key={c.category} value={c.category}>
                        {c.category}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </header>

            {!lostReasonsData && (
              <div className="analytics-empty">Loading lost reasons…</div>
            )}

            {lostReasonsData && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 24,
                  minHeight: 'clamp(240px, 32vh, 280px)',
                }}
              >
                <div style={{ flex: '0 1 200px', minWidth: 180, height: 'clamp(220px, 30vh, 260px)' }}>
                  <Doughnut data={lostReasonsData} options={lostReasonsOptions} />
                </div>
                <div
                  style={{
                    flex: '1 1 260px',
                    minWidth: 260,
                    maxHeight: 'clamp(160px, 26vh, 220px)',
                    overflowY: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    rowGap: 6,
                    fontSize: '0.8rem',
                    color: '#475569',
                  }}
                >
                  {normalizedLostReasons.map((r, idx) => (
                    <div
                      key={`${r.reason}-${idx}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        maxWidth: '100%',
                        whiteSpace: 'normal',
                        overflowWrap: 'anywhere',
                      }}
                      title={r.reason}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '999px',
                          flexShrink: 0,
                          background: (lostReasonsData.datasets[0].backgroundColor as string[])[idx],
                        }}
                      />
                      <span>
                        {r.reason} – {r.count}
                        {lostReasonsTotal > 0 && (
                          <> ({((r.count / lostReasonsTotal) * 100).toFixed(1)}%)</>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </article>

          {/* Lost deals by stage (line chart) */}
          <article className="role-dashboard-card admin-sales-card" style={{ borderColor: '#fecaca' }}>
            <header className="admin-sales-header">
              <div>
                <h2>Lost deals by stage</h2>
              </div>
            </header>

            {!lostByStageChartData && (
              <div className="analytics-empty">No lost deals by stage data available.</div>
            )}

            {lostByStageChartData && (
              <div style={{ height: 'clamp(260px, 40vh, 460px)' }}>
                <Line data={lostByStageChartData} options={lostByStageChartOptions} />
              </div>
            )}
          </article>
        </section>
      )}
    </div>
  );
}
