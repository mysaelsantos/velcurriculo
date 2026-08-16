import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeDollarSign,
  Award,
  BarChart3,
  Calculator,
  CheckCircle2,
  Clock,
  Database,
  FileText,
  Filter,
  Layers,
  Loader2,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { CustomDropdown } from '../components/CustomDropdown';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/Toast';
import {
  buildCommissionPreviewRows,
  cleanupOperationalTestData,
  deleteCommission,
  deleteCommissionGoal,
  deleteCommissionRule,
  deleteCommissionRuleTarget,
  deleteIncentivePlan,
  deleteIncentiveRule,
  getCashMovements,
  getCashSessions,
  getCommissionCalculationRuns,
  getCommissionGoals,
  getCommissionInsights,
  getCommissionPools,
  getCommissionRules,
  getCommissionRuleTiers,
  getCommissionRuleTargets,
  getIncentivePayouts,
  getIncentivePlans,
  getIncentiveRules,
  getOperationalCleanupPreview,
  saveCommission,
  saveIncentivePlan,
  saveIncentivePayout,
  saveIncentiveRule,
  saveCommissionGoal,
  saveCommissionRule,
  saveCommissionRuleTier,
  saveCommissionRuleTarget,
  simulateGoalProgress,
  syncAllClosedComandaCommissions,
} from '../lib/dataService';
import {
  Comanda,
  CashMovement,
  CashSession,
  Commission,
  CommissionCalculationRun,
  CommissionCalculationMode,
  CommissionGoal,
  CommissionPool,
  CommissionRule,
  CommissionRuleTier,
  CommissionRuleTarget,
  CommissionRuleTargetType,
  CommissionSimulationRow,
  CommissionSourceType,
  CommissionValueMode,
  IncentiveAudienceFunction,
  IncentiveMetric,
  IncentivePayrollTreatment,
  IncentivePayout,
  IncentivePlan,
  IncentiveRule,
  OperationalInsight,
  OperationalCleanupPreview,
  Subscription,
  TeamMember,
} from '../types';
import {
  BOOKING_CHANNEL_LABELS,
  COMPENSATION_PROFILE_LABELS,
  DEFAULT_STUDIO_RATES,
  GUEST_RENTAL_PERIOD_LABELS,
  normalizeBookingChannel,
  normalizeStudioPercent,
} from '../lib/studioCommissionEngine';

type ComissoesTab = 'resumo' | 'regras' | 'metas' | 'incentivos' | 'compartilhadas' | 'geradas' | 'simulador' | 'inteligencia' | 'auditoria';

interface ComissoesProps {
  currentUser?: TeamMember;
}

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const footerPrimaryBtn = 'h-11 flex-1 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const footerSecondaryBtn = 'h-11 flex-1 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted';
const inputCls = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/40';
const labelCls = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';

const sourceLabels: Record<CommissionSourceType, string> = {
  single_service: 'Sessão avulsa',
  project_service: 'Sessão de projeto',
  project_payment: 'Pagamento de projeto',
  subscription_service: 'Sessão legada',
  product_sale: 'Venda de produto',
  subscription_sale: 'Venda legada',
  goal_bonus: 'Bônus de meta',
  operational_bonus: 'Incentivo operacional',
  cash_balance_bonus: 'Incentivo de caixa',
  manual_adjustment: 'Ajuste manual',
  space_rental: 'Aluguel de maca',
};

const incentiveMetricLabels: Record<IncentiveMetric, string> = {
  revenue: 'Faturamento',
  service_sales: 'Sessões',
  product_sales: 'Produtos',
  subscription_sales: 'Projetos vendidos',
  attendance: 'Atendimentos',
  cash_balance: 'Fechamentos de caixa',
  cash_difference: 'Diferença de caixa',
  manual: 'Manual',
};

const audienceFunctionLabels: Record<IncentiveAudienceFunction, string> = {
  all: 'Toda a equipe',
  technician: 'Técnicos',
  attendant: 'Atendentes',
  cashier: 'Atendentes em função de caixa',
  manager: 'Gestão',
  sales: 'Vendas',
};

const payrollTreatmentLabels: Record<IncentivePayrollTreatment, string> = {
  clt_variable_pay: 'CLT · variável em folha',
  pj_mei_payable: 'PJ/MEI · repasse a pagar',
  informational: 'Somente indicador',
};

const modeLabels: Record<CommissionCalculationMode, string> = {
  individual: 'Individual',
  shared_pool: 'Compartilhada',
};

const valueModeLabels: Record<CommissionValueMode, string> = {
  percent: 'Percentual',
  fixed: 'Valor fixo',
  tiered: 'Faixas',
};

const sourceOptions = [
  { value: 'all', label: 'Todas as origens' },
  ...Object.entries(sourceLabels)
    .filter(([value]) => ['single_service', 'project_service', 'project_payment', 'product_sale', 'space_rental', 'manual_adjustment'].includes(value))
    .map(([value, label]) => ({ value, label })),
];

const bookingChannelOptions = Object.entries(BOOKING_CHANNEL_LABELS).map(([value, label]) => ({ value, label }));
const compensationProfileOptions = Object.entries(COMPENSATION_PROFILE_LABELS).map(([value, label]) => ({ value, label }));
const rentalPeriodOptions = Object.entries(GUEST_RENTAL_PERIOD_LABELS).map(([value, label]) => ({ value, label }));

const insightTone: Record<OperationalInsight['severity'], string> = {
  critical: 'border-red-500/30 bg-red-500/10 text-red-600',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-600',
  success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600',
  info: 'border-border bg-muted/20 text-muted-foreground',
};

const actionLabels: Record<OperationalInsight['suggestedAction'], string> = {
  review: 'Revisar',
  simulate: 'Simular',
  reprocess: 'Reprocessar',
  create_rule: 'Criar regra',
  adjust_goal: 'Ajustar meta',
  block_payment: 'Bloqueia pagamento',
  open_comanda: 'Abrir comanda',
  none: 'Informativo',
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const currentMonth = () => todayIso().slice(0, 7);
const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const normalizeRate = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return numeric <= 1 ? numeric * 100 : numeric;
};

const defaultRule = (): CommissionRule => ({
  id: crypto.randomUUID(),
  name: 'Nova regra de comissão',
  sourceType: 'single_service',
  calculationMode: 'individual',
  valueMode: 'percent',
  calculationModel: 'studio_share',
  bookingChannel: 'walk_in',
  compensationProfile: 'commission',
  studioRatePercent: DEFAULT_STUDIO_RATES.walk_in,
  ratePercent: 100 - DEFAULT_STUDIO_RATES.walk_in,
  fixedAmount: 0,
  capAmount: 0,
  periodScope: 'month',
  priority: 10,
  ruleVersion: 1,
  eligibleRole: 'Todos',
  eligibleMemberIds: [],
  active: true,
});

const defaultGoal = (): CommissionGoal => ({
  id: crypto.randomUUID(),
  name: 'Meta de comissão',
  targetMetric: 'revenue',
  targetValue: 10000,
  periodScope: 'month',
  rewardType: 'increase_rate',
  rewardValue: 5,
  active: true,
});

const defaultIncentivePlan = (currentUser?: TeamMember): IncentivePlan => ({
  id: crypto.randomUUID(),
  name: 'Novo incentivo',
  description: '',
  audienceFunction: 'attendant',
  eligibleRole: 'Todos',
  eligibleMemberIds: [],
  eligibleContractTypes: ['CLT', 'PJ', 'MEI'],
  periodScope: 'month',
  startsAt: `${currentMonth()}-01`,
  payrollTreatment: 'clt_variable_pay',
  status: 'draft',
  createdBy: currentUser?.id,
});

const defaultIncentiveRule = (planId: string): IncentiveRule => ({
  id: crypto.randomUUID(),
  planId,
  metric: 'subscription_sales',
  targetValue: 10,
  rewardType: 'fixed_bonus',
  rewardValue: 300,
  capAmount: 0,
  cashTolerance: 5,
  active: true,
});

function getComandaPeriod(comanda: Comanda) {
  return (comanda.closedAt || comanda.updatedAt || comanda.openedAt || new Date().toISOString()).slice(0, 7);
}

function sharedExampleRow(counts: number[], poolAmount: number) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  return counts.map((count, index) => ({
    name: `Técnico ${index + 1}`,
    count,
    share: total > 0 ? count / total : 0,
    amount: total > 0 ? roundMoney(poolAmount * (count / total)) : 0,
  }));
}

function memberMatchesIncentive(plan: IncentivePlan, member: TeamMember, unitMembersByMember: Map<string, string[]>) {
  if (plan.unitId) {
    const memberUnits = unitMembersByMember.get(member.id) || [];
    if (!memberUnits.includes(plan.unitId)) return false;
  }
  if (plan.eligibleRole && plan.eligibleRole !== 'Todos' && member.role !== plan.eligibleRole) return false;
  if (plan.eligibleMemberIds?.length && !plan.eligibleMemberIds.includes(member.id)) return false;
  if (plan.eligibleContractTypes?.length && member.contractType && !plan.eligibleContractTypes.includes(member.contractType)) return false;
  if (plan.audienceFunction === 'technician') return member.role === 'Technician';
  if (plan.audienceFunction === 'attendant' || plan.audienceFunction === 'cashier') return member.role === 'Attendant';
  if (plan.audienceFunction === 'manager') return member.role === 'Manager' || member.role === 'Admin';
  if (plan.audienceFunction === 'sales') return member.role === 'Sales Executive' || member.role === 'Attendant';
  return true;
}

function dateToPeriod(value?: string) {
  return (value || '').slice(0, 7);
}

function subscriptionValue(subscription: Subscription) {
  const planPrice = Number(subscription.plan?.price || 0);
  const explicit = Number(subscription.saleCommission || 0);
  return planPrice > 0 ? planPrice : explicit;
}

function calculateIncentiveMetric(params: {
  metric: IncentiveMetric;
  member: TeamMember;
  period: string;
  unitId: string;
  simulationRows: CommissionSimulationRow[];
  subscriptions: Subscription[];
  cashSessions: CashSession[];
  cashMovements: CashMovement[];
}) {
  const { metric, member, period, unitId, simulationRows, subscriptions, cashSessions, cashMovements } = params;
  const memberRows = simulationRows.filter(row => row.employeeId === member.id && (!period || row.period === period) && (unitId === 'all' || row.unitId === unitId));
  if (metric === 'revenue') return memberRows.reduce((sum, row) => sum + row.baseAmount, 0);
  if (metric === 'service_sales') return memberRows.filter(row => row.sourceType === 'single_service' || row.sourceType === 'subscription_service').reduce((sum, row) => sum + row.baseAmount, 0);
  if (metric === 'product_sales') return memberRows.filter(row => row.sourceType === 'product_sale').reduce((sum, row) => sum + row.baseAmount, 0);
  if (metric === 'attendance') return memberRows.filter(row => row.sourceType === 'single_service' || row.sourceType === 'subscription_service').reduce((sum, row) => sum + row.quantityWeight, 0);
  if (metric === 'subscription_sales') {
    return subscriptions
      .filter(subscription => subscription.soldBy === member.id)
      .filter(subscription => !period || dateToPeriod(subscription.createdAt || subscription.startDate) === period)
      .filter(subscription => unitId === 'all' || subscription.unitId === unitId)
      .reduce((sum, subscription) => sum + subscriptionValue(subscription), 0);
  }
  if (metric === 'cash_balance') {
    return cashSessions
      .filter(session => session.status === 'closed')
      .filter(session => session.technicianId === member.id || session.closedBy === member.id || session.openedBy === member.id)
      .filter(session => !period || dateToPeriod(session.closedAt || session.openedAt) === period)
      .filter(session => unitId === 'all' || session.unitId === unitId)
      .filter(session => Math.abs(Number(session.differenceAmount || 0)) <= 5)
      .length;
  }
  if (metric === 'cash_difference') {
    return cashSessions
      .filter(session => session.status === 'closed')
      .filter(session => session.technicianId === member.id || session.closedBy === member.id || session.openedBy === member.id)
      .filter(session => !period || dateToPeriod(session.closedAt || session.openedAt) === period)
      .filter(session => unitId === 'all' || session.unitId === unitId)
      .reduce((sum, session) => sum + Math.abs(Number(session.differenceAmount || 0)), 0);
  }
  return cashMovements
    .filter(movement => movement.technicianId === member.id || movement.createdBy === member.id)
    .filter(movement => !period || dateToPeriod(movement.createdAt) === period)
    .filter(movement => unitId === 'all' || movement.unitId === unitId)
    .reduce((sum, movement) => sum + Math.abs(Number(movement.amount || 0)), 0);
}

function calculateIncentivePayout(rule: IncentiveRule, metricValue: number) {
  if (!rule.active || rule.targetValue <= 0) return 0;
  const reached = rule.metric === 'cash_difference'
    ? metricValue <= rule.targetValue
    : metricValue >= rule.targetValue;
  if (!reached) return 0;
  let payout = 0;
  if (rule.rewardType === 'fixed_bonus') payout = Number(rule.rewardValue || 0);
  if (rule.rewardType === 'commission_rate') payout = metricValue * normalizeRate(rule.rewardValue) / 100;
  if (rule.rewardType === 'accelerator') payout = (metricValue - rule.targetValue) * normalizeRate(rule.acceleratorRate || rule.rewardValue) / 100;
  if (rule.capAmount && rule.capAmount > 0) payout = Math.min(payout, rule.capAmount);
  return roundMoney(Math.max(0, payout));
}

export default function Comissoes({ currentUser }: ComissoesProps) {
  const {
    members,
    services,
    products,
    subscriptionPlans,
    subscriptions,
    units,
    unitMembers,
    comandas,
    commissions,
    refresh,
  } = useAppData();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<ComissoesTab>('resumo');
  const [rules, setRules] = useState<CommissionRule[]>([]);
  const [tiers, setTiers] = useState<CommissionRuleTier[]>([]);
  const [targets, setTargets] = useState<CommissionRuleTarget[]>([]);
  const [goals, setGoals] = useState<CommissionGoal[]>([]);
  const [incentivePlans, setIncentivePlans] = useState<IncentivePlan[]>([]);
  const [incentiveRules, setIncentiveRules] = useState<IncentiveRule[]>([]);
  const [incentivePayouts, setIncentivePayouts] = useState<IncentivePayout[]>([]);
  const [cashSessions, setCashSessions] = useState<CashSession[]>([]);
  const [cashMovements, setCashMovements] = useState<CashMovement[]>([]);
  const [pools, setPools] = useState<CommissionPool[]>([]);
  const [calculationRuns, setCalculationRuns] = useState<CommissionCalculationRun[]>([]);
  const [cleanupPreview, setCleanupPreview] = useState<OperationalCleanupPreview | null>(null);
  const [commissionInsights, setCommissionInsights] = useState<OperationalInsight[]>([]);
  const [goalInsights, setGoalInsights] = useState<OperationalInsight[]>([]);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [isIncentiveModalOpen, setIsIncentiveModalOpen] = useState(false);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState(false);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<CommissionRule>(defaultRule());
  const [editingGoal, setEditingGoal] = useState<CommissionGoal>(defaultGoal());
  const [editingIncentivePlan, setEditingIncentivePlan] = useState<IncentivePlan>(defaultIncentivePlan(currentUser));
  const [editingIncentiveRule, setEditingIncentiveRule] = useState<IncentiveRule>(defaultIncentiveRule(editingIncentivePlan.id));
  const [tierDraft, setTierDraft] = useState({ metric: 'revenue', fromValue: '0', toValue: '', ratePercent: '', fixedBonus: '', capAmount: '' });
  const [targetDraft, setTargetDraft] = useState<{ targetType: CommissionRuleTargetType; targetId: string }>({ targetType: 'service', targetId: '' });
  const [cleanupText, setCleanupText] = useState('');
  const [syncing, setSyncing] = useState(false);

  const [period, setPeriod] = useState(currentMonth());
  const [unitFilter, setUnitFilter] = useState('all');
  const [professionalFilter, setProfessionalFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [ruleFilter, setRuleFilter] = useState('all');
  const canManageCommissions = currentUser?.role === 'Admin' || currentUser?.role === 'Manager';
  const canCleanupOperationalData = currentUser?.role === 'Admin';
  const visibleMemberIds = useMemo(() => {
    if (canManageCommissions) return new Set(members.map(member => member.id));
    return new Set([currentUser?.id, currentUser?.teamMemberId].filter(Boolean) as string[]);
  }, [canManageCommissions, currentUser?.id, currentUser?.teamMemberId, members]);
  const scopedMembers = useMemo(
    () => members.filter(member => visibleMemberIds.has(member.id) || (member.teamMemberId && visibleMemberIds.has(member.teamMemberId))),
    [members, visibleMemberIds]
  );
  const unitMembersByMember = useMemo(() => {
    const map = new Map<string, string[]>();
    unitMembers.forEach(item => {
      const list = map.get(item.userId) || [];
      if (item.unitId) list.push(item.unitId);
      map.set(item.userId, list);
    });
    return map;
  }, [unitMembers]);

  const loadConfig = async () => {
    setLoadingConfig(true);
    try {
      const [ruleRows, tierRows, targetRows, goalRows, incentivePlanRows, incentiveRuleRows, incentivePayoutRows, cashSessionRows, cashMovementRows, poolRows, runRows, cleanup] = await Promise.all([
        getCommissionRules(),
        getCommissionRuleTiers(),
        getCommissionRuleTargets(),
        getCommissionGoals(),
        getIncentivePlans(),
        getIncentiveRules(),
        getIncentivePayouts(period),
        getCashSessions(period),
        getCashMovements(period),
        getCommissionPools(),
        getCommissionCalculationRuns(),
        getOperationalCleanupPreview(),
      ]);
      setRules(ruleRows);
      setTiers(tierRows);
      setTargets(targetRows);
      setGoals(goalRows);
      setIncentivePlans(incentivePlanRows);
      setIncentiveRules(incentiveRuleRows);
      setIncentivePayouts(incentivePayoutRows);
      setCashSessions(cashSessionRows);
      setCashMovements(cashMovementRows);
      setPools(poolRows);
      setCalculationRuns(runRows);
      setCleanupPreview(cleanup);
    } finally {
      setLoadingConfig(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, [period]);

  useEffect(() => {
    let alive = true;
    const loadInsights = async () => {
      try {
        const [rows, goalRows] = await Promise.all([
          getCommissionInsights(period, {
            unitId: unitFilter,
            professionalId: professionalFilter,
            sourceType: sourceFilter,
            ruleId: ruleFilter,
          }),
          simulateGoalProgress(period, ruleFilter === 'all' ? undefined : ruleFilter),
        ]);
        if (!alive) return;
        setCommissionInsights(rows);
        setGoalInsights(goalRows);
      } catch (error) {
        console.warn('Commission intelligence unavailable:', error);
        if (!alive) return;
        setCommissionInsights([]);
        setGoalInsights([]);
      }
    };
    loadInsights();
    return () => { alive = false; };
  }, [period, unitFilter, professionalFilter, sourceFilter, ruleFilter]);

  const closedComandas = useMemo(() => comandas.filter(comanda => comanda.status === 'closed'), [comandas]);

  const simulationRows = useMemo(() => buildCommissionPreviewRows({
    comandas: closedComandas,
    members,
    services,
    rules,
    tiers,
    targets,
    filters: {
      period,
      unitId: unitFilter,
      professionalId: professionalFilter,
      sourceType: sourceFilter,
      ruleId: ruleFilter,
    },
  }).filter(row => canManageCommissions || visibleMemberIds.has(row.employeeId)), [closedComandas, members, services, rules, tiers, targets, period, unitFilter, professionalFilter, sourceFilter, ruleFilter, canManageCommissions, visibleMemberIds]);

  const filteredCommissions = useMemo(() => {
    return commissions
      .filter(item => canManageCommissions || visibleMemberIds.has(item.employeeId))
      .filter(item => !period || item.period === period)
      .filter(item => unitFilter === 'all' || item.unitId === unitFilter)
      .filter(item => professionalFilter === 'all' || item.employeeId === professionalFilter)
      .filter(item => sourceFilter === 'all' || item.sourceType === sourceFilter || item.source?.toLowerCase().includes(sourceLabels[sourceFilter as CommissionSourceType]?.toLowerCase() || ''))
      .filter(item => statusFilter === 'all' || item.status === statusFilter)
      .filter(item => ruleFilter === 'all' || item.ruleId === ruleFilter);
  }, [commissions, canManageCommissions, visibleMemberIds, period, unitFilter, professionalFilter, sourceFilter, statusFilter, ruleFilter]);

  const pendingCommissions = useMemo(() => filteredCommissions.filter(item => item.status === 'pending'), [filteredCommissions]);
  const paidCommissions = useMemo(() => filteredCommissions.filter(item => item.status === 'paid'), [filteredCommissions]);

  const memberName = (id?: string) => members.find(member => member.id === id)?.name || 'Profissional';
  const unitName = (id?: string) => units.find(unit => unit.id === id)?.tradeName || units.find(unit => unit.id === id)?.name || 'Todas';

  const kpis = useMemo(() => {
    const pending = pendingCommissions.reduce((sum, item) => sum + item.amount, 0);
    const paid = paidCommissions.reduce((sum, item) => sum + item.amount, 0);
    const projectPayments = filteredCommissions.filter(item => item.sourceType === 'project_payment').length;
    const activeRules = rules.filter(rule => rule.active && rule.calculationMode === 'individual').length;
    return { pending, paid, projectPayments, activeRules };
  }, [filteredCommissions, pendingCommissions, paidCommissions, rules]);

  const incentiveRows = useMemo(() => {
    return incentivePlans
      .filter(plan => plan.status !== 'archived')
      .flatMap(plan => {
        const planRules = incentiveRules.filter(rule => rule.planId === plan.id && rule.active);
        const eligibleMembers = scopedMembers.filter(member => memberMatchesIncentive(plan, member, unitMembersByMember));
        return planRules.flatMap(rule => eligibleMembers.map(member => {
          const metricValue = calculateIncentiveMetric({
            metric: rule.metric,
            member,
            period,
            unitId: plan.unitId || unitFilter,
            simulationRows,
            subscriptions,
            cashSessions,
            cashMovements,
          });
          const progress = rule.metric === 'cash_difference'
            ? (metricValue <= rule.targetValue ? 1 : Math.max(0, rule.targetValue / Math.max(metricValue, 1)))
            : Math.min(1, rule.targetValue > 0 ? metricValue / rule.targetValue : 0);
          const estimatedPayout = calculateIncentivePayout(rule, metricValue);
          const approved = incentivePayouts
            .filter(payout => payout.planId === plan.id && payout.ruleId === rule.id && payout.memberId === member.id && payout.period === period)
            .reduce((sum, payout) => sum + payout.amount, 0);
          return { plan, rule, member, metricValue, progress, estimatedPayout, approved };
        }));
      });
  }, [incentivePlans, incentiveRules, scopedMembers, unitMembersByMember, period, unitFilter, simulationRows, subscriptions, cashSessions, cashMovements, incentivePayouts]);

  const incentiveKpis = useMemo(() => {
    const estimated = incentiveRows.reduce((sum, row) => sum + row.estimatedPayout, 0);
    const approved = incentiveRows.reduce((sum, row) => sum + row.approved, 0);
    const active = incentivePlans.filter(plan => plan.status === 'active').length;
    const cltExposure = incentiveRows
      .filter(row => row.plan.payrollTreatment === 'clt_variable_pay' && row.member.contractType === 'CLT')
      .reduce((sum, row) => sum + row.estimatedPayout, 0);
    return { estimated, approved, active, cltExposure };
  }, [incentiveRows, incentivePlans]);

  const tabItems: { key: ComissoesTab; label: string; icon: React.ElementType }[] = [
    { key: 'resumo', label: 'Resumo', icon: BarChart3 },
    { key: 'regras', label: 'Regras', icon: Layers },
    { key: 'geradas', label: 'Pendentes e pagas', icon: FileText },
  ];

  const unitOptions = [{ value: 'all', label: 'Todas as unidades' }, ...units.map(unit => ({ value: unit.id, label: unit.tradeName || unit.name }))];
  const professionalOptions = [
    { value: 'all', label: canManageCommissions ? 'Todos profissionais' : 'Meus resultados' },
    ...scopedMembers
      .filter(member => ['Technician', 'Attendant', 'Sales Executive', 'Manager'].includes(member.role))
      .map(member => ({ value: member.id, label: member.name })),
  ];
  const ruleOptions = [{ value: 'all', label: 'Todas as regras' }, ...rules.map(rule => ({ value: rule.id, label: `${rule.name} v${rule.ruleVersion}` }))];
  const targetTypeOptions = [
    { value: 'service', label: 'Sessão' },
    { value: 'product', label: 'Produto' },
  ];
  const targetOptions = targetDraft.targetType === 'product'
    ? products.map(product => ({ value: product.id, label: product.name }))
    : services.map(service => ({ value: service.id, label: service.name }));

  const openRuleModal = (rule?: CommissionRule) => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem alterar regras de comissão.');
      return;
    }
    setEditingRule(rule ? {
      ...rule,
      calculationMode: 'individual',
      calculationModel: rule.calculationModel || 'studio_share',
      bookingChannel: normalizeBookingChannel(rule.bookingChannel),
      compensationProfile: rule.compensationProfile || 'commission',
      studioRatePercent: normalizeStudioPercent(rule.studioRatePercent, DEFAULT_STUDIO_RATES[normalizeBookingChannel(rule.bookingChannel)]),
      ratePercent: rule.ratePercent ?? Math.max(0, 100 - normalizeStudioPercent(rule.studioRatePercent, DEFAULT_STUDIO_RATES[normalizeBookingChannel(rule.bookingChannel)])),
      valueMode: 'percent',
      eligibleMemberIds: rule.eligibleMemberIds || [],
    } : defaultRule());
    setTierDraft({ metric: 'revenue', fromValue: '0', toValue: '', ratePercent: '', fixedBonus: '', capAmount: '' });
    setTargetDraft({ targetType: 'service', targetId: '' });
    setIsRuleModalOpen(true);
  };

  const handleSaveRule = async () => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem salvar regras.');
      return;
    }
    if (!editingRule.name.trim()) {
      toast.error('Nome obrigatório', 'Informe um nome para a regra.');
      return;
    }
    const existingRule = rules.find(rule => rule.id === editingRule.id);
    const bookingChannel = normalizeBookingChannel(editingRule.bookingChannel);
    const studioRatePercent = editingRule.compensationProfile === 'guest_rental'
      ? 100
      : normalizeStudioPercent(editingRule.studioRatePercent, DEFAULT_STUDIO_RATES[bookingChannel]);
    const nextRule = {
      ...editingRule,
      sourceType: editingRule.compensationProfile === 'guest_rental' ? 'space_rental' as CommissionSourceType : editingRule.sourceType,
      calculationMode: 'individual' as CommissionCalculationMode,
      calculationModel: 'studio_share' as const,
      bookingChannel,
      compensationProfile: editingRule.compensationProfile || 'commission',
      studioRatePercent,
      ratePercent: Math.max(0, 100 - studioRatePercent),
      valueMode: 'percent' as CommissionValueMode,
      fixedAmount: 0,
      ruleVersion: existingRule ? Number(existingRule.ruleVersion || 1) + 1 : editingRule.ruleVersion || 1,
    };
    const result = await saveCommissionRule(nextRule);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Não foi possível salvar a regra.');
      return;
    }
    setRules(prev => [nextRule, ...prev.filter(rule => rule.id !== nextRule.id)]);
    setIsRuleModalOpen(false);
    toast.success('Regra salva', 'A regra de comissão foi atualizada.');
  };

  const handleAddTier = async () => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem salvar faixas.');
      return;
    }
    const tier: CommissionRuleTier = {
      id: crypto.randomUUID(),
      ruleId: editingRule.id,
      metric: tierDraft.metric as CommissionRuleTier['metric'],
      fromValue: Number(tierDraft.fromValue || 0),
      toValue: tierDraft.toValue ? Number(tierDraft.toValue) : undefined,
      ratePercent: tierDraft.ratePercent ? Number(tierDraft.ratePercent) : undefined,
      fixedBonus: tierDraft.fixedBonus ? Number(tierDraft.fixedBonus) : undefined,
      capAmount: tierDraft.capAmount ? Number(tierDraft.capAmount) : undefined,
    };
    const result = await saveCommissionRuleTier(tier);
    if (!result.success) {
      toast.error('Erro ao salvar faixa', result.error || 'Não foi possível salvar a faixa.');
      return;
    }
    setTiers(prev => [...prev, tier]);
    setTierDraft({ metric: 'revenue', fromValue: '0', toValue: '', ratePercent: '', fixedBonus: '', capAmount: '' });
    toast.success('Faixa adicionada', 'A faixa foi vinculada à regra.');
  };

  const handleAddTarget = async () => {
    if (!canManageCommissions || !targetDraft.targetId) return;
    if (!rules.some(rule => rule.id === editingRule.id)) {
      const savedRule = await saveCommissionRule(editingRule);
      if (!savedRule.success) {
        toast.error('Salve a regra primeiro', savedRule.error || 'Não foi possível criar a regra antes de vincular o alvo.');
        return;
      }
      setRules(prev => [editingRule, ...prev]);
    }
    const target: CommissionRuleTarget = {
      id: crypto.randomUUID(),
      ruleId: editingRule.id,
      targetType: targetDraft.targetType,
      targetId: targetDraft.targetId,
    };
    const result = await saveCommissionRuleTarget(target);
    if (!result.success) {
      toast.error('Erro ao vincular alvo', result.error || 'Não foi possível vincular este item à regra.');
      return;
    }
    setTargets(prev => [target, ...prev.filter(item => !(item.ruleId === target.ruleId && item.targetType === target.targetType && item.targetId === target.targetId))]);
    setTargetDraft(prev => ({ ...prev, targetId: '' }));
    toast.success('Alvo vinculado', 'A regra agora considera este item específico.');
  };

  const handleDeleteTarget = async (target: CommissionRuleTarget) => {
    const result = await deleteCommissionRuleTarget(target.id);
    if (!result.success) {
      toast.error('Erro ao remover alvo', result.error || 'Não foi possível remover o alvo.');
      return;
    }
    setTargets(prev => prev.filter(item => item.id !== target.id));
  };

  const handleSaveGoal = async () => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem salvar metas.');
      return;
    }
    if (!editingGoal.name.trim()) {
      toast.error('Nome obrigatório', 'Informe um nome para a meta.');
      return;
    }
    const result = await saveCommissionGoal(editingGoal);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Não foi possível salvar a meta.');
      return;
    }
    setGoals(prev => [editingGoal, ...prev.filter(goal => goal.id !== editingGoal.id)]);
    setIsGoalModalOpen(false);
    toast.success('Meta salva', 'A meta de comissão foi atualizada.');
  };

  const openIncentiveModal = (plan?: IncentivePlan) => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem alterar incentivos.');
      return;
    }
    const nextPlan = plan ? { ...plan, eligibleMemberIds: plan.eligibleMemberIds || [], eligibleContractTypes: plan.eligibleContractTypes || [] } : defaultIncentivePlan(currentUser);
    const existingRule = incentiveRules.find(rule => rule.planId === nextPlan.id);
    setEditingIncentivePlan(nextPlan);
    setEditingIncentiveRule(existingRule ? { ...existingRule } : defaultIncentiveRule(nextPlan.id));
    setIsIncentiveModalOpen(true);
  };

  const handleSaveIncentive = async () => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem salvar incentivos.');
      return;
    }
    if (!editingIncentivePlan.name.trim()) {
      toast.error('Nome obrigatório', 'Informe um nome para o incentivo.');
      return;
    }
    if (editingIncentiveRule.targetValue <= 0) {
      toast.error('Meta obrigatória', 'Informe uma meta maior que zero para o incentivo.');
      return;
    }
    const planResult = await saveIncentivePlan(editingIncentivePlan);
    if (!planResult.success) {
      toast.error('Erro ao salvar incentivo', planResult.error || 'Aplique a migração de incentivos antes de salvar.');
      return;
    }
    const ruleResult = await saveIncentiveRule({ ...editingIncentiveRule, planId: editingIncentivePlan.id });
    if (!ruleResult.success) {
      toast.error('Erro ao salvar regra', ruleResult.error || 'Não foi possível salvar a regra do incentivo.');
      return;
    }
    setIncentivePlans(prev => [editingIncentivePlan, ...prev.filter(plan => plan.id !== editingIncentivePlan.id)]);
    setIncentiveRules(prev => [{ ...editingIncentiveRule, planId: editingIncentivePlan.id }, ...prev.filter(rule => rule.id !== editingIncentiveRule.id)]);
    setIsIncentiveModalOpen(false);
    toast.success('Incentivo salvo', 'O plano de incentivo foi atualizado.');
  };

  const handleApproveIncentivePayout = async (plan: IncentivePlan, rule: IncentiveRule, member: TeamMember, amount: number) => {
    if (!canManageCommissions || amount <= 0) return;
    const commission: Commission = {
      id: crypto.randomUUID(),
      employeeId: member.id,
      amount,
      source: `${plan.name} · ${incentiveMetricLabels[rule.metric]}`,
      period,
      status: 'pending',
      createdAt: new Date().toISOString(),
      sourceType: rule.metric === 'cash_balance' || rule.metric === 'cash_difference' ? 'cash_balance_bonus' : 'goal_bonus',
      calculationMode: 'individual',
      baseAmount: amount,
      ratePercent: 0,
      quantityWeight: 1,
      unitId: plan.unitId,
      metadata: {
        incentivePlanId: plan.id,
        incentiveRuleId: rule.id,
        payrollTreatment: plan.payrollTreatment,
        contractType: member.contractType || null,
      },
    };
    const commissionResult = await saveCommission(commission);
    if (!commissionResult.success) {
      toast.error('Erro ao gerar comissão', commissionResult.error || 'Não foi possível gravar o incentivo no ledger de comissões.');
      return;
    }
    const payout: IncentivePayout = {
      id: crypto.randomUUID(),
      planId: plan.id,
      ruleId: rule.id,
      memberId: member.id,
      period,
      amount,
      status: 'approved',
      payrollTreatment: plan.payrollTreatment,
      commissionId: commission.id,
      approvedBy: currentUser?.id,
      approvedAt: new Date().toISOString(),
      notes: plan.payrollTreatment === 'clt_variable_pay'
        ? 'Aprovado para conferência como variável em folha CLT.'
        : 'Aprovado como repasse separado para PJ/MEI.',
    };
    const result = await saveIncentivePayout(payout);
    if (!result.success) {
      await deleteCommission(commission.id);
      toast.error('Erro ao aprovar', result.error || 'Não foi possível aprovar o incentivo.');
      return;
    }
    setIncentivePayouts(prev => [payout, ...prev]);
    await refresh(true);
    toast.success('Incentivo aprovado', `${member.name} recebeu ${money.format(amount)} em incentivo aprovado.`);
  };

  const handleSync = async () => {
    if (!canManageCommissions) {
      toast.error('Sem permissão', 'Apenas administradores e gerentes podem reprocessar comissões.');
      return;
    }
    setSyncing(true);
    try {
      const result = await syncAllClosedComandaCommissions();
      if (!result.success) {
        toast.error('Erro ao reprocessar', result.error || 'Não foi possível reprocessar as comissões.');
        return;
      }
      await refresh(true);
      await loadConfig();
      toast.success('Comissões reprocessadas', `${result.processed || 0} comanda(s) fechada(s) revisada(s).`);
      setIsPreviewModalOpen(false);
    } finally {
      setSyncing(false);
    }
  };

  const handleCleanup = async () => {
    if (!canCleanupOperationalData) {
      toast.error('Sem permissão', 'A limpeza operacional é exclusiva para administradores.');
      return;
    }
    setSyncing(true);
    try {
      const result = await cleanupOperationalTestData(cleanupText);
      if (!result.success) {
        toast.error('Limpeza bloqueada', result.error || 'A limpeza não foi executada.');
        return;
      }
      toast.success('Confirmação validada', 'Execute o SQL manual com dry-run revisado para concluir a limpeza.');
    } finally {
      setSyncing(false);
    }
  };

  const renderFilters = () => (
    <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-foreground">Filtros de cálculo</h2>
          <p className="text-xs text-muted-foreground">Use os mesmos filtros para resumo, regras simples, pendências e pagamentos.</p>
        </div>
        <Filter className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="grid gap-3 md:grid-cols-6">
        <div>
          <label className={labelCls}>Período</label>
          <input value={period} onChange={event => setPeriod(event.target.value)} type="month" autoComplete="off" className={inputCls} />
        </div>
        <div className="[&>button]:rounded-full">
          <label className={labelCls}>Unidade</label>
          <CustomDropdown value={unitFilter} onChange={setUnitFilter} options={unitOptions} searchable />
        </div>
        <div className="[&>button]:rounded-full">
          <label className={labelCls}>Profissional</label>
          <CustomDropdown value={professionalFilter} onChange={setProfessionalFilter} options={professionalOptions} searchable />
        </div>
        <div className="[&>button]:rounded-full">
          <label className={labelCls}>Origem</label>
          <CustomDropdown value={sourceFilter} onChange={setSourceFilter} options={sourceOptions} />
        </div>
        <div className="[&>button]:rounded-full">
          <label className={labelCls}>Status</label>
          <CustomDropdown value={statusFilter} onChange={setStatusFilter} options={[{ value: 'all', label: 'Todos status' }, { value: 'pending', label: 'Pendente' }, { value: 'paid', label: 'Pago' }]} />
        </div>
        <div className="[&>button]:rounded-full">
          <label className={labelCls}>Regra</label>
          <CustomDropdown value={ruleFilter} onChange={setRuleFilter} options={ruleOptions} searchable />
        </div>
      </div>
    </div>
  );

  const renderKpis = () => (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        { label: 'Pendente no filtro', value: money.format(kpis.pending), icon: Clock },
        { label: 'Pago no filtro', value: money.format(kpis.paid), icon: CheckCircle2 },
        { label: 'Pagamentos de projeto', value: String(kpis.projectPayments), icon: ReceiptText },
        { label: 'Regras ativas', value: String(kpis.activeRules), icon: Layers },
      ].map(item => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
              <Icon className="h-4 w-4 text-primary" />
            </div>
            <p className="text-2xl font-bold text-foreground">{item.value}</p>
          </div>
        );
      })}
    </div>
  );

  const renderResumo = () => {
    const bySource = simulationRows.reduce<Record<string, number>>((acc, row) => {
      acc[row.sourceType] = (acc[row.sourceType] || 0) + row.amount;
      return acc;
    }, {});

    return (
      <div className="space-y-4">
        {renderKpis()}
        <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-foreground">Mix da prévia</h2>
                <p className="text-xs text-muted-foreground">Baseado em comandas fechadas e itens de comanda.</p>
              </div>
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-3">
              {Object.keys(sourceLabels).map(source => {
                const value = bySource[source] || 0;
                const total = simulationRows.reduce((sum, row) => sum + row.amount, 0) || 1;
                return (
                  <div key={source}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-bold text-foreground">{sourceLabels[source as CommissionSourceType]}</span>
                      <span className="text-muted-foreground">{money.format(value)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted/40">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (value / total) * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-foreground">Pendências estruturais</h2>
                <p className="text-xs text-muted-foreground">Auditoria do banco para ativar o módulo com segurança.</p>
              </div>
              <Database className="h-4 w-4 text-primary" />
            </div>
            <div className="space-y-3 text-sm text-foreground">
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="font-bold">Migração obrigatória</p>
                <p className="mt-1 text-xs text-muted-foreground">Aplicar as novas tabelas, campos em comissões e profissional por item de comanda.</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="font-bold">Chaves comprometidas</p>
                <p className="mt-1 text-xs text-muted-foreground">Rotacionar service role, secrets e revisar senhas em texto no banco.</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="font-bold">Limpeza de teste</p>
                <p className="mt-1 text-xs text-muted-foreground">{cleanupPreview ? `${cleanupPreview.totalRows} linhas operacionais encontradas no dry-run.` : 'Prévia ainda não carregada.'}</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderRules = () => (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-foreground">Regras opcionais e versionadas</h2>
          <p className="text-xs text-muted-foreground">Alterações futuras devem criar nova versão para novos fechamentos.</p>
        </div>
        <button type="button" onClick={() => openRuleModal()} disabled={!canManageCommissions} className={primaryBtn}><Plus className="h-4 w-4" /> Nova regra</button>
      </div>
      {rules.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center">
          <Layers className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <h3 className="text-sm font-bold text-foreground">Nenhuma regra cadastrada</h3>
          <p className="mt-1 text-xs text-muted-foreground">Sem regras, o simulador usa os percentuais dos cadastros de sessões e membros.</p>
          <button type="button" onClick={() => openRuleModal()} className={`${primaryBtn} mt-4`}>Criar primeira regra</button>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {rules.map(rule => (
            <div key={rule.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">{rule.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {sourceLabels[rule.sourceType]} · {rule.bookingChannel ? BOOKING_CHANNEL_LABELS[rule.bookingChannel] : 'Canal padrão'} · {COMPENSATION_PROFILE_LABELS[rule.compensationProfile || 'commission']} · v{rule.ruleVersion}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${rule.active ? 'bg-green-500/10 text-green-600' : 'bg-muted text-muted-foreground'}`}>{rule.active ? 'Ativa' : 'Inativa'}</span>
              </div>
              <div className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                <span>Estúdio: <strong className="text-foreground">{rule.studioRatePercent ?? 0}%</strong></span>
                <span>Tatuador: <strong className="text-foreground">{rule.ratePercent || 0}%</strong></span>
                <span>Unidade: <strong className="text-foreground">{unitName(rule.unitId)}</strong></span>
                {rule.compensationProfile === 'guest_rental' && (
                  <span className="sm:col-span-3">Aluguel: <strong className="text-foreground">{money.format(rule.rentalAmount || 0)} / {GUEST_RENTAL_PERIOD_LABELS[rule.rentalPeriod || 'weekly'].toLowerCase()}</strong></span>
                )}
              </div>
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => openRuleModal(rule)} className={secondaryBtn}>Editar</button>
                <button type="button" disabled={!canManageCommissions} onClick={async () => {
                  const result = await deleteCommissionRule(rule.id);
                  if (!result.success) {
                    toast.error('Erro ao excluir', result.error || 'Não foi possível excluir a regra.');
                    return;
                  }
                  setRules(prev => prev.filter(item => item.id !== rule.id));
                }} className={iconBtn} aria-label="Excluir regra"><Trash2 className="h-4 w-4 text-red-500" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderGoals = () => (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-bold text-foreground">Metas, faixas e tetos</h2>
          <p className="text-xs text-muted-foreground">Metas podem aumentar percentual, teto ou bônus sem serem obrigatórias.</p>
        </div>
          <button type="button" onClick={() => { if (!canManageCommissions) { toast.error('Sem permissão', 'Apenas administradores e gerentes podem criar metas.'); return; } setEditingGoal(defaultGoal()); setIsGoalModalOpen(true); }} disabled={!canManageCommissions} className={primaryBtn}><Target className="h-4 w-4" /> Nova meta</button>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {goals.map(goal => (
          <div key={goal.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">{goal.name}</h3>
                <p className="mt-1 text-xs text-muted-foreground">{goal.targetMetric === 'attendance' ? 'Atendimentos' : 'Receita'} acima de {goal.targetMetric === 'attendance' ? goal.targetValue : money.format(goal.targetValue)}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${goal.active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{goal.active ? 'Ativa' : 'Pausada'}</span>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Recompensa: {goal.rewardType === 'increase_rate' ? 'aumenta percentual' : goal.rewardType === 'increase_cap' ? 'aumenta teto' : 'bônus fixo'} em {goal.rewardValue}{goal.rewardType === 'fixed_bonus' ? '' : '%'}.</p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => { setEditingGoal(goal); setIsGoalModalOpen(true); }} className={secondaryBtn}>Editar</button>
              <button type="button" disabled={!canManageCommissions} onClick={async () => {
                const result = await deleteCommissionGoal(goal.id);
                if (!result.success) {
                  toast.error('Erro ao excluir', result.error || 'Não foi possível excluir a meta.');
                  return;
                }
                setGoals(prev => prev.filter(item => item.id !== goal.id));
              }} className={iconBtn} aria-label="Excluir meta"><Trash2 className="h-4 w-4 text-red-500" /></button>
            </div>
          </div>
        ))}
        {goals.length === 0 && (
          <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center lg:col-span-2">
            <Target className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <h3 className="text-sm font-bold text-foreground">Metas opcionais ainda não configuradas</h3>
            <p className="mt-1 text-xs text-muted-foreground">A comissão continua funcionando sem metas; elas entram apenas para campanhas e tetos progressivos.</p>
          </div>
        )}
      </div>
    </div>
  );

  const renderIncentives = () => (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Planos ativos', value: String(incentiveKpis.active), icon: Award },
          { label: 'Prévia de incentivos', value: money.format(incentiveKpis.estimated), icon: Calculator },
          { label: 'Aprovado no período', value: money.format(incentiveKpis.approved), icon: CheckCircle2 },
          { label: 'Impacto CLT estimado', value: money.format(incentiveKpis.cltExposure), icon: ShieldAlert },
        ].map(item => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
                <Icon className="h-4 w-4 text-primary" />
              </div>
              <p className="text-2xl font-bold text-foreground">{item.value}</p>
            </div>
          );
        })}
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-foreground">Incentivos, campanhas e variável</h2>
            <p className="text-xs text-muted-foreground">Planos por função, contrato e unidade. Caixa é tratado como função operacional de atendente.</p>
          </div>
          <button type="button" onClick={() => openIncentiveModal()} disabled={!canManageCommissions} className={primaryBtn}>
            <Award className="h-4 w-4" /> Novo incentivo
          </button>
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {incentivePlans.map(plan => {
          const planRules = incentiveRules.filter(rule => rule.planId === plan.id);
          const rows = incentiveRows.filter(row => row.plan.id === plan.id);
          const estimated = rows.reduce((sum, row) => sum + row.estimatedPayout, 0);
          const bestProgress = rows.length ? Math.max(...rows.map(row => row.progress)) : 0;
          return (
            <div key={plan.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-foreground">{plan.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {audienceFunctionLabels[plan.audienceFunction]} · {unitName(plan.unitId)} · {payrollTreatmentLabels[plan.payrollTreatment]}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${plan.status === 'active' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
                  {plan.status === 'active' ? 'Ativo' : plan.status === 'paused' ? 'Pausado' : plan.status === 'draft' ? 'Rascunho' : 'Arquivado'}
                </span>
              </div>
              {plan.description && <p className="mt-3 text-xs text-muted-foreground">{plan.description}</p>}
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Regras</p>
                  <p className="mt-1 text-lg font-bold text-foreground">{planRules.length}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Progresso máx.</p>
                  <p className="mt-1 text-lg font-bold text-foreground">{Math.round(bestProgress * 100)}%</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Prévia</p>
                  <p className="mt-1 text-lg font-bold text-foreground">{money.format(estimated)}</p>
                </div>
              </div>
              <div className="mt-4 space-y-2">
                {rows.slice(0, 4).map(row => (
                  <div key={`${row.plan.id}-${row.rule.id}-${row.member.id}`} className="rounded-lg border border-border bg-muted/20 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold text-foreground">{row.member.name}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {incentiveMetricLabels[row.rule.metric]}: {row.rule.metric === 'attendance' || row.rule.metric === 'cash_balance' ? row.metricValue : money.format(row.metricValue)} de {row.rule.metric === 'attendance' || row.rule.metric === 'cash_balance' ? row.rule.targetValue : money.format(row.rule.targetValue)}
                        </p>
                      </div>
                      <strong className="text-xs text-foreground">{money.format(row.estimatedPayout)}</strong>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-background">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, row.progress * 100)}%` }} />
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {row.approved > 0 ? `${money.format(row.approved)} aprovado` : row.member.contractType === 'CLT' ? 'Conferir reflexos na folha' : 'Exigir nota/recibo'}
                      </span>
                      {canManageCommissions && row.estimatedPayout > 0 && row.approved === 0 && (
                        <button type="button" onClick={() => handleApproveIncentivePayout(row.plan, row.rule, row.member, row.estimatedPayout)} className="inline-flex h-8 items-center justify-center rounded-full border border-input bg-card px-3 text-xs font-bold text-foreground hover:bg-muted">
                          Aprovar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {rows.length === 0 && (
                  <p className="rounded-lg border border-dashed border-border bg-muted/20 p-3 text-center text-xs text-muted-foreground">Nenhum colaborador elegível nos filtros atuais.</p>
                )}
              </div>
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => openIncentiveModal(plan)} disabled={!canManageCommissions} className={secondaryBtn}>Editar</button>
                <button type="button" disabled={!canManageCommissions} onClick={async () => {
                  const ruleIds = incentiveRules.filter(rule => rule.planId === plan.id).map(rule => rule.id);
                  await Promise.all(ruleIds.map(deleteIncentiveRule));
                  const result = await deleteIncentivePlan(plan.id);
                  if (!result.success) {
                    toast.error('Erro ao excluir', result.error || 'Não foi possível excluir o incentivo.');
                    return;
                  }
                  setIncentivePlans(prev => prev.filter(item => item.id !== plan.id));
                  setIncentiveRules(prev => prev.filter(rule => rule.planId !== plan.id));
                }} className={iconBtn} aria-label="Excluir incentivo"><Trash2 className="h-4 w-4 text-red-500" /></button>
              </div>
            </div>
          );
        })}
      </div>

      {incentivePlans.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center">
          <Award className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <h3 className="text-sm font-bold text-foreground">Nenhum incentivo configurado</h3>
          <p className="mt-1 text-xs text-muted-foreground">Crie campanhas para projetos, atendimento, caixa ou metas operacionais sem depender da tela antiga de Metas.</p>
          <button type="button" onClick={() => openIncentiveModal()} disabled={!canManageCommissions} className={`${primaryBtn} mt-4`}>Criar incentivo</button>
        </div>
      )}
    </div>
  );

  const renderShared = () => {
    const caseA = sharedExampleRow([20, 10, 0], 1800);
    const caseB = sharedExampleRow([20, 10, 1], 2200);
    return (
      <div className="space-y-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Lógica proporcional compartilhada</h2>
              <p className="text-xs text-muted-foreground">O pool soma produção do grupo e distribui por quantidade individual. Quem tem zero atendimentos recebe zero.</p>
            </div>
            <Users className="h-4 w-4 text-primary" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {[{ title: 'Cenário 20/10/0', rows: caseA }, { title: 'Cenário 20/10/1 com faixa maior', rows: caseB }].map(block => (
              <div key={block.title} className="rounded-lg border border-border bg-muted/20 p-3">
                <h3 className="text-sm font-bold text-foreground">{block.title}</h3>
                <div className="mt-3 space-y-2">
                  {block.rows.map(row => (
                    <div key={row.name} className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-muted-foreground">{row.name} · {row.count} atendimento(s)</span>
                      <strong className="text-foreground">{money.format(row.amount)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">No segundo cenário, um atendimento participa de um pool que alcançou faixa maior. Por isso ele pode render mais do que um atendimento isolado em uma regra individual básica.</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <h2 className="text-sm font-bold text-foreground">Pools registrados</h2>
          <div className="mt-3 space-y-2">
            {pools.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">Nenhum pool gravado. Use o simulador para prévia antes de gravar.</p>
            ) : pools.map(pool => (
              <div key={pool.id} className="flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-foreground">{rules.find(rule => rule.id === pool.ruleId)?.name || 'Regra'}</p>
                  <p className="text-xs text-muted-foreground">{unitName(pool.unitId)} · {pool.period} · {pool.totalQuantity} atendimento(s)</p>
                </div>
                <strong className="text-sm text-foreground">{money.format(pool.totalCommissionAmount)}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const CommissionList = ({ rows }: { rows: Commission[] }) => (
    <div className="space-y-3">
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/20 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Profissional</th>
              <th className="px-4 py-3">Origem</th>
              <th className="px-4 py-3">Base</th>
              <th className="px-4 py-3">Valor</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.id} className="border-b border-border hover:bg-muted/20">
                <td className="px-4 py-3 font-bold text-foreground">{memberName(row.employeeId)}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.sourceType ? sourceLabels[row.sourceType] : row.source}</td>
                <td className="px-4 py-3 text-muted-foreground">{row.baseAmount != null ? money.format(row.baseAmount) : 'Legado'}</td>
                <td className="px-4 py-3 font-bold text-foreground">{money.format(row.amount)}</td>
                <td className="px-4 py-3"><span className="rounded-full bg-muted px-3 py-1 text-xs font-bold text-foreground">{row.status === 'paid' ? 'Pago' : 'Pendente'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-3 lg:hidden">
        {rows.map(row => (
          <div key={row.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">{memberName(row.employeeId)}</p>
                <p className="mt-1 text-xs text-muted-foreground">{row.sourceType ? sourceLabels[row.sourceType] : row.source}</p>
              </div>
              <strong className="text-sm text-foreground">{money.format(row.amount)}</strong>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>{row.period}</span>
              <span>{row.status === 'paid' ? 'Pago' : 'Pendente'}</span>
            </div>
          </div>
        ))}
      </div>
      {rows.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center">
          <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <h3 className="text-sm font-bold text-foreground">Nenhuma comissão no filtro</h3>
          <p className="mt-1 text-xs text-muted-foreground">Na V1, a comissão de projeto nasce quando o pagamento é recebido.</p>
        </div>
      )}
    </div>
  );

  const renderGeneratedCommissions = () => (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-foreground">Pendentes</h2>
            <p className="text-xs text-muted-foreground">Comissões liberadas por pagamento recebido e ainda não pagas.</p>
          </div>
          <strong className="text-sm text-foreground">{money.format(kpis.pending)}</strong>
        </div>
        <CommissionList rows={pendingCommissions} />
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-foreground">Pagas</h2>
            <p className="text-xs text-muted-foreground">Histórico de repasses confirmados no período filtrado.</p>
          </div>
          <strong className="text-sm text-foreground">{money.format(kpis.paid)}</strong>
        </div>
        <CommissionList rows={paidCommissions} />
      </div>
    </div>
  );

  const renderInsightCard = (item: OperationalInsight) => (
    <div key={item.id} className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-wider ${insightTone[item.severity]}`}>
              {item.severity === 'critical' ? 'Crítico' : item.severity === 'warning' ? 'Atenção' : item.severity === 'success' ? 'Oportunidade' : 'Info'}
            </span>
            <span className="rounded-full border border-input bg-muted/20 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {actionLabels[item.suggestedAction]}
            </span>
          </div>
          <h3 className="text-sm font-bold text-foreground">{item.title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{item.reason}</p>
        </div>
        <span className="text-xs font-bold text-muted-foreground">{Math.round(item.confidence * 100)}%</span>
      </div>
      {item.affectedLabel && <p className="mt-3 text-xs text-muted-foreground">Afetado: <strong className="text-foreground">{item.affectedLabel}</strong></p>}
    </div>
  );

  const renderIntelligence = () => {
    const rows = [...commissionInsights, ...goalInsights];
    const critical = rows.filter(item => item.severity === 'critical').length;
    const warning = rows.filter(item => item.severity === 'warning').length;
    const opportunities = rows.filter(item => item.severity === 'success' || item.category === 'goal').length;
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { label: 'Bloqueios potenciais', value: critical, icon: ShieldAlert },
            { label: 'Alertas de revisão', value: warning, icon: Clock },
            { label: 'Metas e oportunidades', value: opportunities, icon: Sparkles },
          ].map(item => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.label}</p>
                  <Icon className="h-4 w-4 text-primary" />
                </div>
                <p className="text-2xl font-bold text-foreground">{item.value}</p>
              </div>
            );
          })}
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Motor de insights auditáveis</h2>
              <p className="text-xs text-muted-foreground">Leitura determinística de comandas, itens, regras, metas e comissões. Nada é alterado automaticamente.</p>
            </div>
            <button type="button" onClick={() => setIsPreviewModalOpen(true)} className={secondaryBtn}><Calculator className="h-4 w-4" /> Abrir prévia</button>
          </div>
        </div>
        <div className="grid gap-3 xl:grid-cols-2">
          {rows.map(renderInsightCard)}
        </div>
        {rows.length === 0 && (
          <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center">
            <Sparkles className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <h3 className="text-sm font-bold text-foreground">Nenhum alerta inteligente nos filtros atuais</h3>
            <p className="mt-1 text-xs text-muted-foreground">Continue usando simulação antes de reprocessar ou pagar comissões.</p>
          </div>
        )}
      </div>
    );
  };

  const renderSimulator = () => (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-foreground">Prévia de reprocessamento</h2>
            <p className="text-xs text-muted-foreground">Nada é gravado antes da confirmação. Comissões pagas são preservadas pela sessão.</p>
          </div>
          <button type="button" onClick={() => setIsPreviewModalOpen(true)} className={primaryBtn}><Wand2 className="h-4 w-4" /> Simular/Reprocessar</button>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {simulationRows.map(row => (
          <div key={row.id} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">{row.employeeName}</p>
                <p className="mt-1 text-xs text-muted-foreground">{sourceLabels[row.sourceType]} · {row.itemName}</p>
              </div>
              <strong className="text-sm text-foreground">{money.format(row.amount)}</strong>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-muted-foreground">
              <span>Base <strong className="block text-foreground">{money.format(row.baseAmount)}</strong></span>
              <span>Taxa <strong className="block text-foreground">{row.ratePercent}%</strong></span>
              <span>Qtd. <strong className="block text-foreground">{row.quantityWeight}</strong></span>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{row.notes}</p>
          </div>
        ))}
      </div>
      {simulationRows.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card p-6 text-center">
          <Calculator className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <h3 className="text-sm font-bold text-foreground">Sem prévia para os filtros atuais</h3>
          <p className="mt-1 text-xs text-muted-foreground">Verifique período, unidade e se existem comandas fechadas com itens.</p>
        </div>
      )}
    </div>
  );

  const renderAudit = () => (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-foreground">Auditoria e limpeza segura</h2>
            <p className="text-xs text-muted-foreground">Dry-run de dados operacionais de teste. Cadastros-base ficam preservados.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={loadConfig} className={secondaryBtn}><RefreshCw className="h-4 w-4" /> Atualizar prévia</button>
          <button type="button" onClick={() => setIsCleanupModalOpen(true)} disabled={!canCleanupOperationalData} className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-red-500/30 bg-red-500/10 px-4 text-sm font-bold text-red-500 transition-colors hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"><Trash2 className="h-4 w-4" /> Limpar teste</button>
          </div>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {(cleanupPreview?.tables || []).map(item => (
          <div key={item.table} className="rounded-lg border border-border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">{item.label}</p>
                <p className="text-xs text-muted-foreground">{item.table}</p>
              </div>
              <strong className="text-2xl font-bold text-foreground">{item.available ? item.count : '-'}</strong>
            </div>
            {!item.available && <p className="mt-2 text-xs text-muted-foreground">Tabela indisponível ou ainda não migrada.</p>}
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Execuções recentes</h3>
            <p className="text-xs text-muted-foreground">Histórico auditável de simulações/reprocessamentos gravados no banco.</p>
          </div>
          <Database className="h-4 w-4 text-primary" />
        </div>
        <div className="space-y-2">
          {calculationRuns.slice(0, 6).map(run => (
            <div key={run.id} className="rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-foreground">
                    {run.status === 'committed' ? 'Reprocessamento gravado' : run.status === 'failed' ? 'Falha no cálculo' : 'Prévia registrada'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {run.period || 'Múltiplos períodos'} · {run.totalRows} linha(s) · {run.createdAt ? new Date(run.createdAt).toLocaleString('pt-BR') : 'sem data'}
                  </p>
                </div>
                <strong className="text-sm text-foreground">{money.format(run.totalCommissionAmount)}</strong>
              </div>
              {run.error && <p className="mt-2 text-xs text-red-500">{run.error}</p>}
            </div>
          ))}
          {calculationRuns.length === 0 && (
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-center">
              <p className="text-sm font-bold text-foreground">Nenhuma execução registrada ainda</p>
              <p className="mt-1 text-xs text-muted-foreground">Ao reprocessar comissões, o total calculado passa a aparecer aqui.</p>
            </div>
          )}
        </div>
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <h3 className="text-sm font-bold text-foreground">Checklist pós-migração</h3>
        <div className="mt-3 grid gap-2 text-xs text-muted-foreground md:grid-cols-2">
          <p>Validar campos novos em `commissions` e `comanda_items.technicianId`.</p>
          <p>Confirmar `subscription_usage_log` no singular.</p>
          <p>Revisar RLS e índices das tabelas de comissão.</p>
          <p>Rotacionar chaves sensíveis expostas e atualizar Vercel/.env.</p>
          <p>Remover senha em texto de `users.password` em uma etapa própria.</p>
          <p>Executar limpeza somente após conferência do dry-run.</p>
        </div>
      </div>
    </div>
  );

  const renderTab = () => {
    if (activeTab === 'resumo') return renderResumo();
    if (activeTab === 'regras') return renderRules();
    if (activeTab === 'metas') return renderGoals();
    if (activeTab === 'incentivos') return renderIncentives();
    if (activeTab === 'compartilhadas') return renderShared();
    if (activeTab === 'geradas') return renderGeneratedCommissions();
    if (activeTab === 'simulador') return renderSimulator();
    if (activeTab === 'inteligencia') return renderIntelligence();
    return renderAudit();
  };

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Comissões</h1>
          <p className="text-sm text-muted-foreground">Regras simples e repasses liberados por pagamento recebido.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => openRuleModal()} disabled={!canManageCommissions} className={secondaryBtn}><Plus className="h-4 w-4" /> Regra</button>
        </div>
      </div>

      <div className="space-y-4">
        {renderFilters()}
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {tabItems.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${activeTab === tab.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <Icon className="h-4 w-4" /> {tab.label}
              </button>
            );
          })}
        </div>
        {loadingConfig && (
          <div className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Carregando configurações de comissão...
          </div>
        )}
        {renderTab()}
      </div>

      <Modal
        open={isRuleModalOpen}
        onClose={() => setIsRuleModalOpen(false)}
        title="Regra de comissão"
        description="Configure origem, percentual ou valor fixo e vigência. Regras novas podem conviver por versão."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><BadgeDollarSign className="h-5 w-5" /></span>}
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setIsRuleModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={handleSaveRule} disabled={!canManageCommissions} className={footerPrimaryBtn}>Salvar regra</button>
          </div>
        }
      >
        <form autoComplete="off" className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className={labelCls}>Nome</label>
              <input value={editingRule.name} onChange={event => setEditingRule(prev => ({ ...prev, name: event.target.value }))} autoComplete="off" className={inputCls} />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Perfil</label>
              <CustomDropdown
                value={editingRule.compensationProfile || 'commission'}
                onChange={value => setEditingRule(prev => ({
                  ...prev,
                  compensationProfile: value as any,
                  sourceType: value === 'guest_rental' ? 'space_rental' : prev.sourceType === 'space_rental' ? 'single_service' : prev.sourceType,
                  studioRatePercent: value === 'guest_rental' ? 100 : prev.studioRatePercent,
                  ratePercent: value === 'guest_rental' ? 0 : prev.ratePercent,
                }))}
                options={compensationProfileOptions}
              />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Origem</label>
              <CustomDropdown
                value={editingRule.sourceType}
                onChange={value => {
                  const sourceType = value as CommissionSourceType;
                  setEditingRule(prev => ({ ...prev, sourceType }));
                  setTargetDraft({
                    targetType: sourceType === 'product_sale' ? 'product' : 'service',
                    targetId: '',
                  });
                }}
                options={sourceOptions.filter(item => (
                  editingRule.compensationProfile === 'guest_rental'
                    ? item.value === 'space_rental'
                    : ['single_service', 'project_payment', 'product_sale'].includes(item.value)
                ))}
              />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Canal</label>
              <CustomDropdown
                value={editingRule.bookingChannel || 'walk_in'}
                onChange={value => {
                  const channel = normalizeBookingChannel(value);
                  const studioRatePercent = DEFAULT_STUDIO_RATES[channel];
                  setEditingRule(prev => ({
                    ...prev,
                    bookingChannel: channel,
                    studioRatePercent,
                    ratePercent: Math.max(0, 100 - studioRatePercent),
                  }));
                }}
                options={bookingChannelOptions}
              />
            </div>
            <div>
              <label className={labelCls}>Taxa do estúdio (%)</label>
              <input
                value={editingRule.studioRatePercent ?? ''}
                onChange={event => {
                  const studioRatePercent = normalizeStudioPercent(event.target.value);
                  setEditingRule(prev => ({ ...prev, studioRatePercent, ratePercent: Math.max(0, 100 - studioRatePercent) }));
                }}
                type="number"
                autoComplete="off"
                className={inputCls}
                disabled={editingRule.compensationProfile === 'guest_rental'}
              />
            </div>
            <div>
              <label className={labelCls}>Parte do tatuador (%)</label>
              <input value={editingRule.ratePercent ?? 0} readOnly type="number" autoComplete="off" className={`${inputCls} bg-muted/40`} />
            </div>
            {editingRule.compensationProfile === 'guest_rental' && (
              <>
                <div className="[&>button]:rounded-full">
                  <label className={labelCls}>Periodicidade do aluguel</label>
                  <CustomDropdown value={editingRule.rentalPeriod || 'weekly'} onChange={value => setEditingRule(prev => ({ ...prev, rentalPeriod: value as any }))} options={rentalPeriodOptions} />
                </div>
                <div>
                  <label className={labelCls}>Valor do aluguel</label>
                  <input value={editingRule.rentalAmount || ''} onChange={event => setEditingRule(prev => ({ ...prev, rentalAmount: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
                </div>
              </>
            )}
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Unidade</label>
              <CustomDropdown value={editingRule.unitId || 'all'} onChange={value => setEditingRule(prev => ({ ...prev, unitId: value === 'all' ? undefined : value }))} options={unitOptions} searchable />
            </div>
            <div>
              <label className={labelCls}>Versão</label>
              <input value={editingRule.ruleVersion} onChange={event => setEditingRule(prev => ({ ...prev, ruleVersion: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Prioridade</label>
              <input value={editingRule.priority} onChange={event => setEditingRule(prev => ({ ...prev, priority: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
            </div>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">Alvos da regra</h3>
                <p className="text-xs text-muted-foreground">Sem alvo, a regra vale para todos os itens da origem. Com alvo, aplica só à sessão ou produto selecionado.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-[140px_minmax(180px,1fr)_auto]">
                <CustomDropdown value={targetDraft.targetType} onChange={value => setTargetDraft({ targetType: value as CommissionRuleTargetType, targetId: '' })} options={targetTypeOptions} />
                <CustomDropdown value={targetDraft.targetId || ''} onChange={value => setTargetDraft(prev => ({ ...prev, targetId: value }))} options={targetOptions.length ? targetOptions : [{ value: '', label: 'Sem opções' }]} searchable />
                <button type="button" onClick={handleAddTarget} disabled={!targetDraft.targetId} className={secondaryBtn}>Vincular</button>
              </div>
            </div>
            <div className="mb-4 flex flex-wrap gap-2">
              {targets.filter(target => target.ruleId === editingRule.id).map(target => {
                const label = target.targetType === 'product'
                  ? products.find(product => product.id === target.targetId)?.name
                  : target.targetType === 'subscription_plan'
                    ? subscriptionPlans.find(plan => plan.id === target.targetId)?.name
                  : services.find(service => service.id === target.targetId)?.name;
                return (
                  <span key={target.id} className="inline-flex items-center gap-2 rounded-full border border-input bg-card px-3 py-1 text-xs font-bold text-foreground">
                    {targetTypeOptions.find(item => item.value === target.targetType)?.label}: {label || target.targetId}
                    <button type="button" onClick={() => handleDeleteTarget(target)} className="text-muted-foreground hover:text-foreground" aria-label="Remover alvo">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                );
              })}
              {targets.filter(target => target.ruleId === editingRule.id).length === 0 && (
                <span className="text-xs text-muted-foreground">Regra ampla, sem alvo específico.</span>
              )}
            </div>
          </div>

        </form>
      </Modal>

      <Modal
        open={isGoalModalOpen}
        onClose={() => setIsGoalModalOpen(false)}
        title="Meta de comissão"
        description="Metas são opcionais e podem elevar percentual, teto ou bônus."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Target className="h-5 w-5" /></span>}
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setIsGoalModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={handleSaveGoal} disabled={!canManageCommissions} className={footerPrimaryBtn}>Salvar meta</button>
          </div>
        }
      >
        <form autoComplete="off" className="grid gap-3 md:grid-cols-2">
          <div>
            <label className={labelCls}>Nome</label>
            <input value={editingGoal.name} onChange={event => setEditingGoal(prev => ({ ...prev, name: event.target.value }))} autoComplete="off" className={inputCls} />
          </div>
          <div className="[&>button]:rounded-full">
            <label className={labelCls}>Regra vinculada</label>
            <CustomDropdown value={editingGoal.ruleId || 'all'} onChange={value => setEditingGoal(prev => ({ ...prev, ruleId: value === 'all' ? undefined : value }))} options={ruleOptions} searchable />
          </div>
          <div className="[&>button]:rounded-full">
            <label className={labelCls}>Métrica</label>
            <CustomDropdown value={editingGoal.targetMetric} onChange={value => setEditingGoal(prev => ({ ...prev, targetMetric: value as CommissionGoal['targetMetric'] }))} options={[{ value: 'revenue', label: 'Receita' }, { value: 'attendance', label: 'Atendimentos' }]} />
          </div>
          <div>
            <label className={labelCls}>Meta</label>
            <input value={editingGoal.targetValue} onChange={event => setEditingGoal(prev => ({ ...prev, targetValue: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
          </div>
          <div className="[&>button]:rounded-full">
            <label className={labelCls}>Recompensa</label>
            <CustomDropdown value={editingGoal.rewardType} onChange={value => setEditingGoal(prev => ({ ...prev, rewardType: value as CommissionGoal['rewardType'] }))} options={[{ value: 'increase_rate', label: 'Aumentar percentual' }, { value: 'increase_cap', label: 'Aumentar teto' }, { value: 'fixed_bonus', label: 'Bônus fixo' }]} />
          </div>
          <div>
            <label className={labelCls}>Valor da recompensa</label>
            <input value={editingGoal.rewardValue} onChange={event => setEditingGoal(prev => ({ ...prev, rewardValue: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
          </div>
        </form>
      </Modal>

      <Modal
        open={isIncentiveModalOpen}
        onClose={() => setIsIncentiveModalOpen(false)}
        title="Plano de incentivo"
        description="Configure campanha, função elegível, métrica e tratamento de pagamento."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Award className="h-5 w-5" /></span>}
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setIsIncentiveModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={handleSaveIncentive} disabled={!canManageCommissions} className={footerPrimaryBtn}>Salvar incentivo</button>
          </div>
        }
      >
        <form autoComplete="off" className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className={labelCls}>Nome</label>
              <input value={editingIncentivePlan.name} onChange={event => setEditingIncentivePlan(prev => ({ ...prev, name: event.target.value }))} autoComplete="off" className={inputCls} />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Status</label>
              <CustomDropdown value={editingIncentivePlan.status} onChange={value => setEditingIncentivePlan(prev => ({ ...prev, status: value as IncentivePlan['status'] }))} options={[{ value: 'draft', label: 'Rascunho' }, { value: 'active', label: 'Ativo' }, { value: 'paused', label: 'Pausado' }, { value: 'archived', label: 'Arquivado' }]} />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Função</label>
              <CustomDropdown value={editingIncentivePlan.audienceFunction} onChange={value => setEditingIncentivePlan(prev => ({ ...prev, audienceFunction: value as IncentiveAudienceFunction }))} options={Object.entries(audienceFunctionLabels).map(([value, label]) => ({ value, label }))} />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Unidade</label>
              <CustomDropdown value={editingIncentivePlan.unitId || 'all'} onChange={value => setEditingIncentivePlan(prev => ({ ...prev, unitId: value === 'all' ? undefined : value }))} options={unitOptions} searchable />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Tratamento</label>
              <CustomDropdown value={editingIncentivePlan.payrollTreatment} onChange={value => setEditingIncentivePlan(prev => ({ ...prev, payrollTreatment: value as IncentivePayrollTreatment }))} options={Object.entries(payrollTreatmentLabels).map(([value, label]) => ({ value, label }))} />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Métrica</label>
              <CustomDropdown value={editingIncentiveRule.metric} onChange={value => setEditingIncentiveRule(prev => ({ ...prev, metric: value as IncentiveMetric }))} options={Object.entries(incentiveMetricLabels).map(([value, label]) => ({ value, label }))} />
            </div>
            <div>
              <label className={labelCls}>Meta</label>
              <input value={editingIncentiveRule.targetValue} onChange={event => setEditingIncentiveRule(prev => ({ ...prev, targetValue: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
            </div>
            <div className="[&>button]:rounded-full">
              <label className={labelCls}>Recompensa</label>
              <CustomDropdown value={editingIncentiveRule.rewardType} onChange={value => setEditingIncentiveRule(prev => ({ ...prev, rewardType: value as IncentiveRule['rewardType'] }))} options={[{ value: 'fixed_bonus', label: 'Bônus fixo' }, { value: 'commission_rate', label: 'Percentual da métrica' }, { value: 'accelerator', label: 'Acelerador acima da meta' }]} />
            </div>
            <div>
              <label className={labelCls}>Valor da recompensa</label>
              <input value={editingIncentiveRule.rewardValue} onChange={event => setEditingIncentiveRule(prev => ({ ...prev, rewardValue: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Teto opcional</label>
              <input value={editingIncentiveRule.capAmount || ''} onChange={event => setEditingIncentiveRule(prev => ({ ...prev, capAmount: Number(event.target.value) }))} type="number" autoComplete="off" className={inputCls} />
            </div>
          </div>

          <div>
            <label className={labelCls}>Contratos elegíveis</label>
            <div className="flex flex-wrap gap-2">
              {(['CLT', 'PJ', 'MEI', 'Estágio', 'Informal'] as NonNullable<TeamMember['contractType']>[]).map(contractType => {
                const active = editingIncentivePlan.eligibleContractTypes?.includes(contractType);
                return (
                  <button
                    key={contractType}
                    type="button"
                    onClick={() => setEditingIncentivePlan(prev => ({
                      ...prev,
                      eligibleContractTypes: active
                        ? (prev.eligibleContractTypes || []).filter(item => item !== contractType)
                        : [...(prev.eligibleContractTypes || []), contractType],
                    }))}
                    className={`inline-flex h-9 items-center justify-center rounded-full border px-3 text-xs font-bold transition-colors ${active ? 'border-primary bg-primary text-white' : 'border-input bg-card text-foreground hover:bg-muted'}`}
                  >
                    {contractType}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className={labelCls}>Descrição interna</label>
            <textarea value={editingIncentivePlan.description || ''} onChange={event => setEditingIncentivePlan(prev => ({ ...prev, description: event.target.value }))} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/40" />
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <h3 className="text-sm font-bold text-foreground">Prévia de comportamento</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              CLT entra como variável para conferência na folha. PJ/MEI fica separado como repasse a pagar com necessidade de documento antes do pagamento.
            </p>
          </div>
        </form>
      </Modal>

      <Modal
        open={isPreviewModalOpen}
        onClose={() => setIsPreviewModalOpen(false)}
        title="Prévia de reprocessamento"
        description="Confira os valores antes de gravar comissões pendentes."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Calculator className="h-5 w-5" /></span>}
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setIsPreviewModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={handleSync} disabled={syncing || simulationRows.length === 0 || !canManageCommissions} className={footerPrimaryBtn}>{syncing && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}Reprocessar pendentes</button>
          </div>
        }
      >
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {simulationRows.slice(0, 20).map(row => (
            <div key={row.id} className="rounded-lg border border-border bg-card p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-foreground">{row.employeeName}</p>
                  <p className="text-xs text-muted-foreground">{row.itemName} · {sourceLabels[row.sourceType]}</p>
                </div>
                <strong className="text-sm text-foreground">{money.format(row.amount)}</strong>
              </div>
            </div>
          ))}
          {simulationRows.length > 20 && <p className="text-center text-xs text-muted-foreground">Mostrando 20 de {simulationRows.length} linhas da prévia.</p>}
        </div>
      </Modal>

      <Modal
        open={isCleanupModalOpen}
        onClose={() => setIsCleanupModalOpen(false)}
        title="Limpeza de teste"
        description="A tela valida o dry-run; a exclusão real deve ser feita pelo SQL manual com rollback revisado."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/10 text-red-500"><ShieldAlert className="h-5 w-5" /></span>}
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setIsCleanupModalOpen(false)} className={footerSecondaryBtn}>Cancelar</button>
            <button type="button" onClick={handleCleanup} disabled={syncing || cleanupText !== 'LIMPAR-DADOS-OPERACIONAIS' || !canCleanupOperationalData} className="h-11 flex-1 rounded-full bg-red-500 px-4 text-sm font-bold text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60">
              {syncing && <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />}Validar limpeza
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <p className="text-sm font-bold text-foreground">Dry-run atual</p>
            <p className="mt-1 text-xs text-muted-foreground">{cleanupPreview ? `${cleanupPreview.totalRows} linha(s) operacional(is) seriam removidas pelo SQL manual.` : 'Atualize a prévia antes de revisar.'}</p>
          </div>
          <div>
            <label className={labelCls}>Digite LIMPAR-DADOS-OPERACIONAIS</label>
            <input value={cleanupText} onChange={event => setCleanupText(event.target.value)} autoComplete="off" className={inputCls} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
