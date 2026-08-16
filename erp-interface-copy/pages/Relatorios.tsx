import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  DollarSign,
  Download,
  FileText,
  Filter,
  Package,
  PenTool,
  Printer,
  Search,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { MeasuredChartFrame } from '../components/charts/MeasuredChartFrame';
import { TattooProject, TattooProjectPayment, TattooProjectSession, TeamMember } from '../types';
import { getTattooProjectPayments, getTattooProjects, getTattooProjectSessions } from '../lib/dataService';

type RelatoriosProps = {
  currentUser: TeamMember | null;
} & Record<string, unknown>;

type ReportTab = 'visao' | 'vendas' | 'clientes' | 'equipe' | 'financeiro' | 'estoque' | 'projetos' | 'auditoria';
type PeriodKey = '7d' | '30d' | '90d' | 'month' | 'all';

type InsightTone = 'success' | 'warning' | 'danger' | 'info';

interface Insight {
  title: string;
  description: string;
  tone: InsightTone;
}

const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numberFmt = new Intl.NumberFormat('pt-BR');
const percentFmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted';

const tabs: Array<{ key: ReportTab; label: string; icon: React.ElementType }> = [
  { key: 'visao', label: 'Visão geral', icon: BarChart3 },
  { key: 'vendas', label: 'Vendas', icon: ShoppingBag },
  { key: 'clientes', label: 'Clientes', icon: Users },
  { key: 'equipe', label: 'Equipe', icon: Star },
  { key: 'financeiro', label: 'Financeiro', icon: DollarSign },
  { key: 'estoque', label: 'Estoque', icon: Package },
  { key: 'projetos', label: 'Projetos', icon: PenTool },
  { key: 'auditoria', label: 'Auditoria', icon: ShieldAlert },
];

const periods: Array<{ key: PeriodKey; label: string }> = [
  { key: '7d', label: '7 dias' },
  { key: '30d', label: '30 dias' },
  { key: '90d', label: '90 dias' },
  { key: 'month', label: 'Mês atual' },
  { key: 'all', label: 'Tudo' },
];

const normalize = (value?: string | null) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const toDate = (value?: string | null) => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const sameOrAfter = (date: Date, from: Date | null) => !from || date >= from;

const changePercent = (current: number, previous: number) => {
  if (!previous) return current ? 100 : 0;
  return ((current - previous) / previous) * 100;
};

const memberIds = (member: TeamMember) => [member.id, member.teamMemberId].filter(Boolean) as string[];

const memberMatchesId = (member: TeamMember, id?: string | null) => Boolean(id && memberIds(member).includes(id));

const getMemberByAnyId = (members: TeamMember[], id?: string | null) =>
  members.find(member => memberMatchesId(member, id));

const formatChange = (value: number) => `${value >= 0 ? '+' : ''}${percentFmt.format(value)}%`;

const activeProjectStatuses = new Set(['draft', 'quoted', 'approved', 'in_progress', 'paused']);
const receivedPaymentStatuses = new Set(['received']);

const EmptyState = ({ title, description }: { title: string; description: string }) => (
  <div className="rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center">
    <p className="text-sm font-bold text-foreground">{title}</p>
    <p className="mt-1 text-xs text-muted-foreground">{description}</p>
  </div>
);

const KpiCard = ({
  label,
  value,
  helper,
  icon: Icon,
  trend,
}: {
  key?: React.Key;
  label: string;
  value: string;
  helper: string;
  icon: React.ElementType;
  trend?: number;
}) => (
  <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className="mt-2 truncate text-2xl font-bold text-foreground">{value}</p>
      </div>
      <Icon className="h-5 w-5 shrink-0 text-primary" />
    </div>
    <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
      {typeof trend === 'number' ? (
        <span className={`inline-flex items-center gap-1 font-bold ${trend >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
          {trend >= 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
          {formatChange(trend)}
        </span>
      ) : null}
      <span className="truncate">{helper}</span>
    </div>
  </div>
);

const SectionHeader = ({ title, description }: { title: string; description: string }) => (
  <div>
    <h2 className="text-sm font-bold text-foreground">{title}</h2>
    <p className="text-xs text-muted-foreground">{description}</p>
  </div>
);

const ProgressBar = ({ value }: { value: number }) => (
  <div className="h-2 overflow-hidden rounded-full bg-muted">
    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
  </div>
);

export const Relatorios: React.FC<RelatoriosProps> = ({ currentUser }) => {
  const {
    commissions,
    paymentRecords,
    clientReviews,
    reviews,
    units,
    loading,
  } = useAppData();
  const {
    filteredClients: clients,
    filteredMembers: members,
    filteredProducts: products,
    filteredTransactions: transactions,
    filteredComandas: comandas,
    selectedUnitId,
    isFiltering,
  } = useFilteredData();

  const [activeTab, setActiveTab] = useState<ReportTab>('visao');
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'alertas' | 'ok'>('todos');
  const [tattooProjects, setTattooProjects] = useState<TattooProject[]>([]);
  const [tattooProjectSessions, setTattooProjectSessions] = useState<TattooProjectSession[]>([]);
  const [tattooProjectPayments, setTattooProjectPayments] = useState<TattooProjectPayment[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      getTattooProjects(),
      getTattooProjectSessions(),
      getTattooProjectPayments(),
    ]).then(([projects, sessions, payments]) => {
      if (!alive) return;
      setTattooProjects(projects);
      setTattooProjectSessions(sessions);
      setTattooProjectPayments(payments);
    }).catch(() => {
      if (!alive) return;
      setTattooProjects([]);
      setTattooProjectSessions([]);
      setTattooProjectPayments([]);
    });
    return () => { alive = false; };
  }, []);

  const selectedUnit = units.find(unit => unit.id === selectedUnitId);
  const unitLabel = isFiltering ? selectedUnit?.name || 'Unidade selecionada' : 'Todas as unidades';
  const search = normalize(query);
  const memberIdSet = useMemo(() => new Set(members.flatMap(memberIds)), [members]);

  const dateRange = useMemo(() => {
    const now = new Date();
    if (period === 'all') return { from: null, to: now, label: 'todo o histórico' };
    if (period === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1), to: now, label: 'mês atual' };
    const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
    return { from: new Date(now.getTime() - days * 86400000), to: now, label: `últimos ${days} dias` };
  }, [period]);

  const previousRange = useMemo(() => {
    if (!dateRange.from) return { from: null, to: null };
    const diff = dateRange.to.getTime() - dateRange.from.getTime();
    return { from: new Date(dateRange.from.getTime() - diff), to: dateRange.from };
  }, [dateRange]);

  const inCurrentPeriod = (value?: string | null) => {
    const date = toDate(value);
    return !date ? period === 'all' : sameOrAfter(date, dateRange.from) && date <= dateRange.to;
  };

  const inPreviousPeriod = (value?: string | null) => {
    const date = toDate(value);
    return Boolean(date && previousRange.from && previousRange.to && date >= previousRange.from && date < previousRange.to);
  };

  const matchesSearch = (...values: Array<string | number | undefined | null>) => {
    if (!search) return true;
    return values.some(value => normalize(String(value || '')).includes(search));
  };

  const closedComandas = useMemo(() => comandas.filter(comanda => comanda.status === 'closed'), [comandas]);

  const currentComandas = useMemo(
    () =>
      closedComandas.filter(comanda =>
        inCurrentPeriod(comanda.closedAt || comanda.openedAt) &&
        matchesSearch(comanda.clientName, comanda.technicianName, comanda.items?.map(item => item.name).join(' '))
      ),
    [closedComandas, dateRange, period, search]
  );

  const previousComandas = useMemo(
    () => closedComandas.filter(comanda => inPreviousPeriod(comanda.closedAt || comanda.openedAt)),
    [closedComandas, previousRange]
  );

  const scopedCommissions = useMemo(() => {
    return commissions.filter(commission => {
      if (isFiltering && commission.unitId && commission.unitId !== selectedUnitId) return false;
      if (!memberIdSet.has(commission.employeeId)) return false;
      return inCurrentPeriod(commission.createdAt || commission.period);
    });
  }, [commissions, isFiltering, selectedUnitId, memberIdSet, dateRange, period]);

  const scopedPaymentRecords = useMemo(() => {
    return paymentRecords.filter(record => {
      if (isFiltering) {
        const inScope = record.unitId === selectedUnitId || record.scopeUnitIds?.includes(selectedUnitId);
        if (!inScope) return false;
      }
      const employeeKey = record.teamMemberId || record.employeeId;
      return memberIdSet.has(employeeKey) && inCurrentPeriod(`${record.period}-01`);
    });
  }, [paymentRecords, isFiltering, selectedUnitId, memberIdSet, dateRange, period]);

  const currentTransactions = useMemo(
    () => transactions.filter(transaction => inCurrentPeriod(transaction.date || transaction.createdAt) && matchesSearch(transaction.description, transaction.category, transaction.status)),
    [transactions, dateRange, period, search]
  );

  const previousTransactions = useMemo(
    () => transactions.filter(transaction => inPreviousPeriod(transaction.date || transaction.createdAt)),
    [transactions, previousRange]
  );

  const unitProjects = useMemo(() => {
    return tattooProjects.filter(project => {
      if (isFiltering && project.unitId && project.unitId !== selectedUnitId) return false;
      return true;
    });
  }, [tattooProjects, isFiltering, selectedUnitId]);

  const currentProjects = useMemo(
    () =>
      unitProjects.filter(project =>
        inCurrentPeriod(project.acceptedAt || project.updatedAt || project.createdAt) &&
        matchesSearch(project.title, project.clientName, project.primaryProfessionalName, project.status)
      ),
    [unitProjects, dateRange, period, search]
  );

  const currentClientReviews = useMemo(
    () => clientReviews.filter(review => memberIdSet.has(review.technicianId) && inCurrentPeriod(review.createdAt) && matchesSearch(review.comment, review.tags?.join(' '))),
    [clientReviews, memberIdSet, dateRange, period, search]
  );

  const currentPerformanceReviews = useMemo(
    () => reviews.filter(review => memberIdSet.has(review.employeeId) && inCurrentPeriod(review.createdAt || review.period)),
    [reviews, memberIdSet, dateRange, period]
  );

  const salesMetrics = useMemo(() => {
    const totalRevenue = currentComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || 0), 0);
    const previousRevenue = previousComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || 0), 0);
    const serviceRevenue = currentComandas.reduce((sum, comanda) => sum + (comanda.items || []).filter(item => item.type === 'service').reduce((itemSum, item) => itemSum + Number(item.totalPrice || 0), 0), 0);
    const productRevenue = currentComandas.reduce((sum, comanda) => sum + (comanda.items || []).filter(item => item.type === 'product').reduce((itemSum, item) => itemSum + Number(item.totalPrice || 0), 0), 0);
    const ticket = currentComandas.length ? totalRevenue / currentComandas.length : 0;
    const previousTicket = previousComandas.length ? previousRevenue / previousComandas.length : 0;

    const byDay = new Map<string, { date: string; receita: number; comandas: number }>();
    currentComandas.forEach(comanda => {
      const date = (comanda.closedAt || comanda.openedAt || '').slice(0, 10);
      if (!date) return;
      const entry = byDay.get(date) || { date, receita: 0, comandas: 0 };
      entry.receita += Number(comanda.finalAmount || 0);
      entry.comandas += 1;
      byDay.set(date, entry);
    });

    const byItem = (type: 'service' | 'product') => {
      const map = new Map<string, { name: string; count: number; revenue: number }>();
      currentComandas.forEach(comanda => {
        (comanda.items || []).filter(item => item.type === type).forEach(item => {
          const entry = map.get(item.name) || { name: item.name, count: 0, revenue: 0 };
          entry.count += Number(item.quantity || 0);
          entry.revenue += Number(item.totalPrice || 0);
          map.set(item.name, entry);
        });
      });
      return [...map.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 8);
    };

    return {
      totalRevenue,
      serviceRevenue,
      productRevenue,
      ticket,
      revenueChange: changePercent(totalRevenue, previousRevenue),
      ticketChange: changePercent(ticket, previousTicket),
      countChange: changePercent(currentComandas.length, previousComandas.length),
      chart: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map(row => ({
        ...row,
        label: new Date(`${row.date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      })),
      topServices: byItem('service'),
      topProducts: byItem('product'),
    };
  }, [currentComandas, previousComandas]);

  const clientMetrics = useMemo(() => {
    const atRiskDate = new Date();
    atRiskDate.setDate(atRiskDate.getDate() - 60);
    const active = clients.filter(client => client.status === 'Active');
    const atRisk = active.filter(client => {
      const lastVisit = toDate(client.lastVisit);
      return !lastVisit || lastVisit < atRiskDate;
    });
    const averageRating = currentClientReviews.length
      ? currentClientReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / currentClientReviews.length
      : 0;
    const topClients = clients
      .filter(client => matchesSearch(client.name, client.phone, client.email, client.status))
      .map(client => ({
        client,
        revenue: currentComandas.filter(comanda => comanda.clientId === client.id).reduce((sum, comanda) => sum + Number(comanda.finalAmount || 0), 0),
        visits: currentComandas.filter(comanda => comanda.clientId === client.id).length,
      }))
      .filter(row => row.revenue > 0 || row.visits > 0)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);

    return {
      total: clients.length,
      active: active.length,
      leads: clients.filter(client => client.status === 'Lead').length,
      churned: clients.filter(client => client.status === 'Churned').length,
      atRisk,
      averageRating,
      topClients,
    };
  }, [clients, currentComandas, currentClientReviews, search]);

  const teamMetrics = useMemo(() => {
    const rows = members
      .filter(member => member.status === 'Active' && matchesSearch(member.name, member.role, member.contractType))
      .map(member => {
        const ids = memberIds(member);
        const memberComandas = currentComandas.filter(comanda => {
          if (ids.includes(comanda.technicianId)) return true;
          return (comanda.items || []).some(item => item.technicianId && ids.includes(item.technicianId));
        });
        const itemRevenue = currentComandas.reduce((sum, comanda) => {
          return sum + (comanda.items || []).reduce((itemSum, item) => {
            const ownerId = item.technicianId || comanda.technicianId;
            return ids.includes(ownerId) ? itemSum + Number(item.totalPrice || 0) : itemSum;
          }, 0);
        }, 0);
        const memberCommissions = scopedCommissions.filter(commission => ids.includes(commission.employeeId));
        const memberReviews = currentClientReviews.filter(review => ids.includes(review.technicianId));
        const memberPerformanceReviews = currentPerformanceReviews.filter(review => ids.includes(review.employeeId));
        return {
          member,
          revenue: itemRevenue || memberComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || 0), 0),
          attendances: memberComandas.length,
          commissions: memberCommissions.reduce((sum, commission) => sum + Number(commission.amount || 0), 0),
          rating: memberReviews.length ? memberReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / memberReviews.length : 0,
          performanceScore: memberPerformanceReviews.length ? memberPerformanceReviews.reduce((sum, review) => sum + Number(review.overallScore || 0), 0) / memberPerformanceReviews.length : 0,
        };
      })
      .sort((a, b) => b.revenue - a.revenue);

    return {
      rows,
      activeMembers: members.filter(member => member.status === 'Active').length,
      cltMembers: members.filter(member => member.contractType === 'CLT').length,
      variablePay: scopedCommissions.reduce((sum, commission) => sum + Number(commission.amount || 0), 0),
    };
  }, [members, currentComandas, scopedCommissions, currentClientReviews, currentPerformanceReviews, search]);

  const financeMetrics = useMemo(() => {
    const income = currentTransactions.filter(transaction => transaction.type === 'income').reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
    const expense = currentTransactions.filter(transaction => transaction.type === 'expense').reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
    const previousIncome = previousTransactions.filter(transaction => transaction.type === 'income').reduce((sum, transaction) => sum + Number(transaction.amount || 0), 0);
    const overdue = currentTransactions.filter(transaction => transaction.status === 'Overdue');
    const pending = currentTransactions.filter(transaction => transaction.status === 'Pending');
    const payrollCost = scopedPaymentRecords.reduce((sum, record) => sum + Number(record.netSalary || 0), 0);
    const commissionsPending = scopedCommissions.filter(commission => commission.status === 'pending').reduce((sum, commission) => sum + Number(commission.amount || 0), 0);
    const byCategory = new Map<string, { category: string; entrada: number; saída: number }>();
    currentTransactions.forEach(transaction => {
      const category = transaction.category || 'Sem categoria';
      const entry = byCategory.get(category) || { category, entrada: 0, saída: 0 };
      if (transaction.type === 'income') entry.entrada += Number(transaction.amount || 0);
      if (transaction.type === 'expense') entry.saída += Number(transaction.amount || 0);
      byCategory.set(category, entry);
    });

    return {
      income,
      expense,
      balance: income - expense,
      incomeChange: changePercent(income, previousIncome),
      overdue,
      pending,
      payrollCost,
      commissionsPending,
      byCategory: [...byCategory.values()].sort((a, b) => (b.entrada + b.saída) - (a.entrada + a.saída)).slice(0, 8),
    };
  }, [currentTransactions, previousTransactions, scopedPaymentRecords, scopedCommissions]);

  const inventoryMetrics = useMemo(() => {
    const lowStock = products.filter(product => Number(product.stock || 0) > 0 && Number(product.stock || 0) <= Number(product.minStock || 0));
    const outOfStock = products.filter(product => Number(product.stock || 0) <= 0);
    const inventoryValue = products.reduce((sum, product) => sum + Number(product.stock || 0) * Number(product.sellPrice || 0), 0);
    const marginValue = products.reduce((sum, product) => sum + Number(product.stock || 0) * (Number(product.sellPrice || 0) - Number(product.costPrice || 0)), 0);
    const salesByProduct = salesMetrics.topProducts.map(product => {
      const catalog = products.find(item => normalize(item.name) === normalize(product.name));
      const stock = Number(catalog?.stock || 0);
      const minStock = Number(catalog?.minStock || 0);
      return {
        ...product,
        stock,
        minStock,
        coverage: product.count ? Math.round((stock / product.count) * 100) : 100,
      };
    });

    return {
      lowStock,
      outOfStock,
      inventoryValue,
      marginValue,
      salesByProduct,
    };
  }, [products, salesMetrics.topProducts]);

  const projectMetrics = useMemo(() => {
    const active = unitProjects.filter(project => activeProjectStatuses.has(project.status));
    const completed = unitProjects.filter(project => project.status === 'completed');
    const paused = unitProjects.filter(project => project.status === 'paused');
    const cancelled = unitProjects.filter(project => project.status === 'cancelled');
    const activeProjectIds = new Set(active.map(project => project.id));
    const currentProjectIds = new Set(currentProjects.map(project => project.id));
    const sessionsInScope = tattooProjectSessions.filter(session => currentProjectIds.has(session.projectId));
    const paymentsInScope = tattooProjectPayments.filter(payment => currentProjectIds.has(payment.projectId));
    const received = paymentsInScope
      .filter(payment => receivedPaymentStatuses.has(payment.status))
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
    const balance = active.reduce((sum, project) => sum + Number(project.balanceAmount || 0), 0);
    const approved = active.reduce((sum, project) => sum + Number(project.approvedAmount || 0), 0);
    const remainingSessions = active.reduce((sum, project) => sum + Number(project.remainingSessions || 0), 0);
    const remainingHours = active.reduce((sum, project) => sum + Number(project.remainingHours || 0), 0);
    const completedSessions = sessionsInScope.filter(session => session.status === 'completed').length;
    const completionRate = unitProjects.length ? (completed.length / unitProjects.length) * 100 : 0;
    const byProfessional = new Map<string, { name: string; count: number; balance: number }>();
    active.forEach(project => {
      const member = getMemberByAnyId(members, project.primaryProfessionalId);
      const name = project.primaryProfessionalName || member?.name || 'Sem profissional';
      const entry = byProfessional.get(name) || { name, count: 0, balance: 0 };
      entry.count += 1;
      entry.balance += Number(project.balanceAmount || 0);
      byProfessional.set(name, entry);
    });

    return {
      active,
      completed,
      paused,
      cancelled,
      activeProjectIds,
      approved,
      balance,
      received,
      remainingSessions,
      remainingHours,
      sessionsInScope,
      completedSessions,
      completionRate,
      byProfessional: [...byProfessional.values()].sort((a, b) => b.balance - a.balance).slice(0, 8),
    };
  }, [unitProjects, currentProjects, tattooProjectSessions, tattooProjectPayments, members]);

  const auditChecks = useMemo(() => {
    const rows = [
      {
        label: 'Comandas fechadas sem profissional',
        count: closedComandas.filter(comanda => !comanda.technicianId && !(comanda.items || []).some(item => item.technicianId)).length,
        owner: 'Comanda',
        action: 'Revisar responsável antes de calcular comissão ou ranking.',
      },
      {
        label: 'Comandas fechadas sem data de fechamento',
        count: closedComandas.filter(comanda => !comanda.closedAt).length,
        owner: 'Comanda',
        action: 'Preencher data para relatórios por período.',
      },
      {
        label: 'Vendas de item sem profissional por item',
        count: closedComandas.reduce((sum, comanda) => sum + (comanda.items || []).filter(item => !item.technicianId && !comanda.technicianId).length, 0),
        owner: 'Comissões',
        action: 'Vincular item ao profissional quando houver atendimento dividido.',
      },
      {
        label: 'Transações sem categoria',
        count: transactions.filter(transaction => !transaction.category).length,
        owner: 'Financeiro',
        action: 'Classificar para DRE e análise de despesa.',
      },
      {
        label: 'Produtos sem estoque mínimo',
        count: products.filter(product => Number(product.minStock || 0) <= 0).length,
        owner: 'Produtos',
        action: 'Definir mínimo para alerta de reposição.',
      },
      {
        label: 'Projetos ativos sem profissional principal',
        count: unitProjects.filter(project => activeProjectStatuses.has(project.status) && !project.primaryProfessionalId && !project.primaryProfessionalName).length,
        owner: 'Projetos',
        action: 'Vincular profissional para agenda, comissão e leitura de capacidade.',
      },
      {
        label: 'Avaliações de cliente sem profissional conhecido',
        count: clientReviews.filter(review => !memberIdSet.has(review.technicianId)).length,
        owner: 'Avaliações',
        action: 'Corrigir vínculo para média por colaborador.',
      },
    ];

    if (statusFilter === 'alertas') return rows.filter(row => row.count > 0);
    if (statusFilter === 'ok') return rows.filter(row => row.count === 0);
    return rows;
  }, [closedComandas, transactions, products, unitProjects, clientReviews, memberIdSet, statusFilter]);

  const insights = useMemo<Insight[]>(() => {
    const list: Insight[] = [];
    if (inventoryMetrics.lowStock.length || inventoryMetrics.outOfStock.length) {
      list.push({
        title: 'Estoque pede reposição',
        description: `${inventoryMetrics.lowStock.length + inventoryMetrics.outOfStock.length} produto(s) estão abaixo do ponto seguro.`,
        tone: 'warning',
      });
    }
    if (financeMetrics.overdue.length) {
      list.push({
        title: 'Financeiro com vencidos',
        description: `${financeMetrics.overdue.length} lançamento(s) vencido(s) aparecem no período/unidade.`,
        tone: 'danger',
      });
    }
    if (projectMetrics.paused.length) {
      list.push({
        title: 'Projetos pausados pedem decisão',
        description: `${projectMetrics.paused.length} projeto(s) estão pausados e precisam de follow-up.`,
        tone: 'warning',
      });
    }
    if (clientMetrics.atRisk.length) {
      list.push({
        title: 'Clientes ativos sem retorno',
        description: `${clientMetrics.atRisk.length} cliente(s) ativo(s) não visitam há mais de 60 dias.`,
        tone: 'info',
      });
    }
    if (teamMetrics.rows.some(row => row.attendances === 0 && row.member.role === 'Technician')) {
      list.push({
        title: 'Equipe sem movimento',
        description: 'Há tatuadores ativos sem atendimento no período filtrado.',
        tone: 'warning',
      });
    }
    if (!list.length) {
      list.push({
        title: 'Base operacional consistente',
        description: 'Nenhum alerta crítico foi encontrado para o filtro atual.',
        tone: 'success',
      });
    }
    return list.slice(0, 5);
  }, [inventoryMetrics, financeMetrics, projectMetrics, clientMetrics, teamMetrics]);

  const reportCards = [
    { title: 'Vendas e ticket', description: 'Comandas, sessões, produtos e ticket médio.', icon: ShoppingBag, tab: 'vendas' as ReportTab, status: currentComandas.length ? 'Atualizado' : 'Sem vendas' },
    { title: 'Clientes e retenção', description: 'Base ativa, risco de churn e avaliações.', icon: Users, tab: 'clientes' as ReportTab, status: clientMetrics.atRisk.length ? 'Atenção' : 'Ok' },
    { title: 'Equipe e variáveis', description: 'Ranking por item, comissão e avaliações.', icon: Star, tab: 'equipe' as ReportTab, status: teamMetrics.variablePay ? 'Com variáveis' : 'Sem variáveis' },
    { title: 'Financeiro', description: 'Entradas, saídas, vencidos e folha.', icon: DollarSign, tab: 'financeiro' as ReportTab, status: financeMetrics.overdue.length ? 'Vencidos' : 'Ok' },
    { title: 'Estoque', description: 'Valor em estoque, giro e reposição.', icon: Package, tab: 'estoque' as ReportTab, status: inventoryMetrics.lowStock.length ? 'Reposição' : 'Ok' },
    { title: 'Projetos', description: 'Cotas, saldo, sessões e conclusão.', icon: PenTool, tab: 'projetos' as ReportTab, status: projectMetrics.paused.length ? 'Follow-up' : 'Ok' },
  ];

  const kpis = [
    {
      label: 'Faturamento',
      value: money.format(salesMetrics.totalRevenue),
      helper: `${numberFmt.format(currentComandas.length)} comanda(s) fechadas`,
      icon: DollarSign,
      trend: salesMetrics.revenueChange,
    },
    {
      label: 'Ticket médio',
      value: money.format(salesMetrics.ticket),
      helper: `comparado ao período anterior`,
      icon: TrendingUp,
      trend: salesMetrics.ticketChange,
    },
    {
      label: 'Resultado financeiro',
      value: money.format(financeMetrics.balance),
      helper: `${money.format(financeMetrics.income)} em entradas`,
      icon: financeMetrics.balance >= 0 ? ArrowUpRight : ArrowDownRight,
      trend: financeMetrics.incomeChange,
    },
    {
      label: 'Clientes ativos',
      value: numberFmt.format(clientMetrics.active),
      helper: `${numberFmt.format(clientMetrics.atRisk.length)} em risco de retorno`,
      icon: Users,
    },
    {
      label: 'Comissões pendentes',
      value: money.format(financeMetrics.commissionsPending),
      helper: `${numberFmt.format(scopedCommissions.filter(c => c.status === 'pending').length)} lançamento(s)`,
      icon: Target,
    },
    {
      label: 'Saldo projetos',
      value: money.format(projectMetrics.balance),
      helper: `${numberFmt.format(projectMetrics.active.length)} projeto(s) ativo(s)`,
      icon: PenTool,
    },
  ];

  const exportRows = () => {
    if (activeTab === 'vendas') {
      return currentComandas.map(comanda => ({
        data: comanda.closedAt || comanda.openedAt,
        cliente: comanda.clientName || '',
        profissional: comanda.technicianName || '',
        itens: (comanda.items || []).map(item => item.name).join(', '),
        total: comanda.finalAmount,
      }));
    }
    if (activeTab === 'clientes') {
      return clientMetrics.topClients.map(row => ({ cliente: row.client.name, status: row.client.status, visitas: row.visits, receita: row.revenue, ultimo_atendimento: row.client.lastVisit || '' }));
    }
    if (activeTab === 'equipe') {
      return teamMetrics.rows.map(row => ({ membro: row.member.name, cargo: row.member.role, contrato: row.member.contractType || '', atendimentos: row.attendances, receita: row.revenue, comissoes: row.commissions }));
    }
    if (activeTab === 'financeiro') {
      return currentTransactions.map(transaction => ({ data: transaction.date, descricao: transaction.description, categoria: transaction.category || '', tipo: transaction.type, status: transaction.status, valor: transaction.amount }));
    }
    if (activeTab === 'estoque') {
      return products.map(product => ({ produto: product.name, categoria: product.category, estoque: product.stock, minimo: product.minStock, preco: product.sellPrice, custo: product.costPrice }));
    }
    if (activeTab === 'projetos') {
      return unitProjects.map(project => ({
        cliente: project.clientName || project.clientId,
        projeto: project.title,
        status: project.status,
        profissional: project.primaryProfessionalName || '',
        valor_aprovado: project.approvedAmount,
        saldo: project.balanceAmount,
        sessoes_restantes: project.remainingSessions,
        horas_restantes: project.remainingHours,
      }));
    }
    return auditChecks.map(row => ({ checagem: row.label, origem: row.owner, ocorrencias: row.count, acao: row.action }));
  };

  const handleExport = () => {
    const rows = exportRows();
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const csv = [
      headers.join(';'),
      ...rows.map(row => headers.map(header => `"${String((row as Record<string, unknown>)[header] ?? '').replace(/"/g, '""')}"`).join(';')),
    ].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorios-${activeTab}-${period}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderRankList = (rows: Array<{ name: string; count: number; revenue: number }>, empty: string) => (
    <div className="space-y-3">
      {rows.length ? rows.map((row, index) => (
        <div key={row.name} className="rounded-lg border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-foreground">{index + 1}. {row.name}</p>
              <p className="text-xs text-muted-foreground">{numberFmt.format(row.count)} venda(s)</p>
            </div>
            <p className="shrink-0 text-sm font-bold text-foreground">{money.format(row.revenue)}</p>
          </div>
        </div>
      )) : <EmptyState title="Sem itens no período" description={empty} />}
    </div>
  );

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Relatórios</h1>
          <p className="text-sm text-muted-foreground">
            BI operacional de vendas, clientes, equipe, financeiro, estoque e projetos em {unitLabel}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondaryBtn} onClick={handleExport} disabled={loading}>
            <Download className="h-4 w-4" />
            Exportar CSV
          </button>
          <button type="button" className={primaryBtn} onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Imprimir
          </button>
        </div>
      </div>

      <div className="mb-4 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Buscar por cliente, profissional, item, categoria ou status"
              className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-full border border-input bg-muted/20 p-1">
              {periods.map(option => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setPeriod(option.key)}
                  className={`inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${
                    period === option.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button type="button" className={iconBtn} title="Filtros ativos">
              <Filter className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
          <span className="inline-flex h-7 items-center gap-2 rounded-full border border-border bg-muted/20 px-3 font-bold">
            <CalendarDays className="h-3.5 w-3.5" />
            Período: {dateRange.label}
          </span>
          <span className="inline-flex h-7 items-center gap-2 rounded-full border border-border bg-muted/20 px-3 font-bold">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Fonte: dados filtrados por unidade
          </span>
          <span className="inline-flex h-7 items-center gap-2 rounded-full border border-border bg-muted/20 px-3 font-bold">
            <Users className="h-3.5 w-3.5" />
            Perfil: {currentUser?.role || 'sem usuário'}
          </span>
        </div>
      </div>

      <div className="mb-4 overflow-x-auto pb-1">
        <div className="inline-flex min-w-max rounded-full border border-input bg-muted/20 p-1">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${
                  activeTab === tab.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {kpis.map(kpi => (
          <KpiCard
            key={kpi.label}
            label={kpi.label}
            value={kpi.value}
            helper={kpi.helper}
            icon={kpi.icon}
            trend={kpi.trend}
          />
        ))}
      </div>

      <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-0 md:pr-1">
        {activeTab === 'visao' && (
          <>
            <div className="grid gap-4 xl:grid-cols-[1.4fr_0.8fr]">
              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <SectionHeader title="Receita por dia" description="Comandas fechadas no filtro atual, com comparação de volume." />
                <div className="mt-4">
                  {salesMetrics.chart.length ? (
                    <MeasuredChartFrame height={288}>
                      {({ width, height }) => (
                      <AreaChart width={width} height={height} data={salesMetrics.chart}>
                        <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                        <XAxis dataKey="label" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                        <Tooltip formatter={(value: number, name: string) => [name === 'receita' ? money.format(value) : value, name === 'receita' ? 'Receita' : 'Comandas']} />
                        <Area type="monotone" dataKey="receita" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.16} strokeWidth={2} />
                      </AreaChart>
                      )}
                    </MeasuredChartFrame>
                  ) : (
                    <EmptyState title="Sem vendas no período" description="Feche comandas ou ajuste o período para visualizar a curva de receita." />
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
                <SectionHeader title="Alertas inteligentes" description="Sinais gerados a partir de vendas, clientes, estoque e financeiro." />
                <div className="mt-4 space-y-3">
                  {insights.map(insight => (
                    <div key={insight.title} className="rounded-lg border border-border bg-muted/20 p-3">
                      <div className="flex items-start gap-3">
                        <Sparkles className={`mt-0.5 h-4 w-4 shrink-0 ${
                          insight.tone === 'danger' ? 'text-red-600' : insight.tone === 'warning' ? 'text-amber-600' : insight.tone === 'success' ? 'text-emerald-600' : 'text-primary'
                        }`} />
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-foreground">{insight.title}</p>
                          <p className="text-xs text-muted-foreground">{insight.description}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {reportCards.map(card => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    type="button"
                    onClick={() => setActiveTab(card.tab)}
                    className="rounded-lg border border-border bg-card p-4 text-left transition-colors hover:bg-muted/20"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <Icon className="h-5 w-5 text-primary" />
                      <span className="rounded-full border border-border bg-muted/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {card.status}
                      </span>
                    </div>
                    <p className="mt-3 text-sm font-bold text-foreground">{card.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{card.description}</p>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {activeTab === 'vendas' && (
          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Sessões mais vendidas" description={`${money.format(salesMetrics.serviceRevenue)} em sessões no filtro atual.`} />
              <div className="mt-4">{renderRankList(salesMetrics.topServices, 'Nenhuma sessão vendida para o filtro atual.')}</div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Produtos mais vendidos" description={`${money.format(salesMetrics.productRevenue)} em produtos no filtro atual.`} />
              <div className="mt-4">{renderRankList(salesMetrics.topProducts, 'Nenhum produto vendido para o filtro atual.')}</div>
            </div>
          </div>
        )}

        {activeTab === 'clientes' && (
          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Base de clientes" description="Situação da carteira e sinais de retenção." />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <KpiCard label="Total" value={numberFmt.format(clientMetrics.total)} helper={`${numberFmt.format(clientMetrics.leads)} lead(s)`} icon={Users} />
                <KpiCard label="Nota média" value={clientMetrics.averageRating ? clientMetrics.averageRating.toFixed(1) : '-'} helper={`${numberFmt.format(currentClientReviews.length)} avaliação(ões)`} icon={Star} />
              </div>
              <div className="mt-4 space-y-3">
                {clientMetrics.atRisk.slice(0, 6).map(client => (
                  <div key={client.id} className="rounded-lg border border-border bg-muted/20 p-3">
                    <p className="text-sm font-bold text-foreground">{client.name}</p>
                    <p className="text-xs text-muted-foreground">Última visita: {client.lastVisit ? new Date(`${client.lastVisit}T12:00:00`).toLocaleDateString('pt-BR') : 'sem registro'}</p>
                  </div>
                ))}
                {!clientMetrics.atRisk.length && <EmptyState title="Sem risco aparente" description="Todos os clientes ativos têm visita recente ou não há clientes ativos no filtro." />}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Clientes por receita" description="Ranking de clientes com compras no período." />
              <div className="mt-4 space-y-3">
                {clientMetrics.topClients.length ? clientMetrics.topClients.map(row => (
                  <div key={row.client.id} className="rounded-lg border border-border bg-card p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{row.client.name}</p>
                        <p className="text-xs text-muted-foreground">{numberFmt.format(row.visits)} visita(s) no período</p>
                      </div>
                      <p className="shrink-0 text-sm font-bold text-foreground">{money.format(row.revenue)}</p>
                    </div>
                  </div>
                )) : <EmptyState title="Sem compras de clientes" description="Ajuste os filtros ou feche comandas para montar o ranking." />}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'equipe' && (
          <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <SectionHeader title="Desempenho da equipe" description="Ranking considera profissional da comanda e também profissional do item quando a venda é dividida." />
            <div className="mt-4 hidden overflow-hidden rounded-lg border border-border md:block">
              <div className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_0.8fr] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <span>Membro</span>
                <span>Atendimentos</span>
                <span>Receita</span>
                <span>Comissões</span>
                <span>Avaliação</span>
              </div>
              {teamMetrics.rows.map(row => (
                <div key={row.member.id} className="grid grid-cols-[1.2fr_0.8fr_0.8fr_0.8fr_0.8fr] border-t border-border px-4 py-3 text-sm hover:bg-muted/20">
                  <div className="min-w-0">
                    <p className="truncate font-bold text-foreground">{row.member.name}</p>
                    <p className="text-xs text-muted-foreground">{row.member.role} · {row.member.contractType || 'sem contrato'}</p>
                  </div>
                  <span className="text-foreground">{numberFmt.format(row.attendances)}</span>
                  <span className="font-bold text-foreground">{money.format(row.revenue)}</span>
                  <span className="text-foreground">{money.format(row.commissions)}</span>
                  <span className="text-foreground">{row.rating ? row.rating.toFixed(1) : row.performanceScore ? row.performanceScore.toFixed(1) : '-'}</span>
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-3 md:hidden">
              {teamMetrics.rows.map(row => (
                <div key={row.member.id} className="rounded-lg border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">{row.member.name}</p>
                      <p className="text-xs text-muted-foreground">{row.member.role} · {row.member.contractType || 'sem contrato'}</p>
                    </div>
                    <p className="shrink-0 text-sm font-bold text-foreground">{money.format(row.revenue)}</p>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <span className="rounded-lg border border-border bg-muted/20 p-2 text-muted-foreground">Atend. <strong className="block text-foreground">{row.attendances}</strong></span>
                    <span className="rounded-lg border border-border bg-muted/20 p-2 text-muted-foreground">Comissão <strong className="block text-foreground">{money.format(row.commissions)}</strong></span>
                    <span className="rounded-lg border border-border bg-muted/20 p-2 text-muted-foreground">Nota <strong className="block text-foreground">{row.rating ? row.rating.toFixed(1) : '-'}</strong></span>
                  </div>
                </div>
              ))}
            </div>
            {!teamMetrics.rows.length && <div className="mt-4"><EmptyState title="Sem equipe no filtro" description="Nenhum membro ativo encontrado para a unidade ou busca atual." /></div>}
          </div>
        )}

        {activeTab === 'financeiro' && (
          <div className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Entradas e saídas por categoria" description="Lançamentos financeiros do período atual." />
              <div className="mt-4">
                {financeMetrics.byCategory.length ? (
                  <MeasuredChartFrame height={288}>
                    {({ width, height }) => (
                    <BarChart width={width} height={height} data={financeMetrics.byCategory}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="category" stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} tickLine={false} axisLine={false} />
                      <Tooltip formatter={(value: number) => money.format(value)} />
                      <Bar dataKey="entrada" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="saída" fill="#ef4444" radius={[4, 4, 0, 0]} />
                    </BarChart>
                    )}
                  </MeasuredChartFrame>
                ) : <EmptyState title="Sem financeiro no período" description="Cadastre ou ajuste lançamentos financeiros para gerar o gráfico." />}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Pendências financeiras" description="Contas vencidas, pendentes, folha e comissões a pagar." />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <KpiCard label="Vencidos" value={numberFmt.format(financeMetrics.overdue.length)} helper={money.format(financeMetrics.overdue.reduce((sum, item) => sum + Number(item.amount || 0), 0))} icon={AlertCircle} />
                <KpiCard label="Pendentes" value={numberFmt.format(financeMetrics.pending.length)} helper={money.format(financeMetrics.pending.reduce((sum, item) => sum + Number(item.amount || 0), 0))} icon={FileText} />
                <KpiCard label="Folha gerada" value={money.format(financeMetrics.payrollCost)} helper={`${numberFmt.format(scopedPaymentRecords.length)} registro(s)`} icon={Users} />
                <KpiCard label="Comissões" value={money.format(financeMetrics.commissionsPending)} helper="pendentes de pagamento" icon={Target} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'estoque' && (
          <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Saúde do estoque" description="Reposição, valor parado e margem estimada." />
              <div className="mt-4 grid gap-3">
                <KpiCard label="Valor em estoque" value={money.format(inventoryMetrics.inventoryValue)} helper={`${numberFmt.format(products.length)} produto(s)`} icon={Package} />
                <KpiCard label="Margem potencial" value={money.format(inventoryMetrics.marginValue)} helper="preço de venda menos custo" icon={TrendingUp} />
                <KpiCard label="Reposição" value={numberFmt.format(inventoryMetrics.lowStock.length + inventoryMetrics.outOfStock.length)} helper="baixo estoque ou zerado" icon={AlertCircle} />
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Giro de produtos" description="Produtos vendidos com cobertura aproximada pelo estoque atual." />
              <div className="mt-4 space-y-3">
                {inventoryMetrics.salesByProduct.length ? inventoryMetrics.salesByProduct.map(product => (
                  <div key={product.name} className="rounded-lg border border-border bg-card p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{product.name}</p>
                        <p className="text-xs text-muted-foreground">{numberFmt.format(product.count)} vendido(s) · estoque {numberFmt.format(product.stock)}</p>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-muted-foreground">{product.coverage}%</span>
                    </div>
                    <div className="mt-3"><ProgressBar value={product.coverage} /></div>
                  </div>
                )) : <EmptyState title="Sem venda de produto" description="O giro aparece quando produtos são vendidos em comandas fechadas." />}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'projetos' && (
          <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Carteira de projetos" description="Saldo aberto, cotas restantes e conclusão dos projetos." />
              <div className="mt-4 grid gap-3">
                <KpiCard label="Ativos" value={numberFmt.format(projectMetrics.active.length)} helper={money.format(projectMetrics.balance)} icon={PenTool} />
                <KpiCard label="Cota restante" value={numberFmt.format(projectMetrics.remainingSessions)} helper={`${numberFmt.format(projectMetrics.remainingHours)} hora(s)`} icon={CalendarDays} />
                <KpiCard label="Conclusão" value={`${percentFmt.format(projectMetrics.completionRate)}%`} helper={`${numberFmt.format(projectMetrics.completed.length)} concluído(s)`} icon={CheckCircle2} />
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
              <SectionHeader title="Projetos por profissional" description="Carteira ativa por tatuador principal." />
              <div className="mt-4 space-y-3">
                {projectMetrics.byProfessional.length ? projectMetrics.byProfessional.map(row => (
                  <div key={row.name} className="rounded-lg border border-border bg-card p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">{row.name}</p>
                        <p className="text-xs text-muted-foreground">{numberFmt.format(row.count)} projeto(s) ativo(s)</p>
                      </div>
                      <p className="shrink-0 text-sm font-bold text-foreground">{money.format(row.balance)}</p>
                    </div>
                  </div>
                )) : <EmptyState title="Sem projetos ativos" description="Projetos com profissional principal aparecem neste ranking." />}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-card p-3 sm:p-4 xl:col-span-2">
              <SectionHeader title="Sessoes e pagamentos" description="Leitura operacional dos projetos no periodo filtrado." />
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <KpiCard label="Sessoes concluidas" value={numberFmt.format(projectMetrics.completedSessions)} helper={`${numberFmt.format(projectMetrics.sessionsInScope.length)} sessao(oes) no filtro`} icon={CalendarDays} />
                <KpiCard label="Recebido" value={money.format(projectMetrics.received)} helper="pagamentos de projeto recebidos" icon={DollarSign} />
                <KpiCard label="Valor aprovado ativo" value={money.format(projectMetrics.approved)} helper={`${numberFmt.format(projectMetrics.paused.length)} pausado(s)`} icon={TrendingUp} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'auditoria' && (
          <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <SectionHeader title="Qualidade dos dados" description="Checagens para evitar relatórios incorretos, comissões quebradas e métricas incompletas." />
              <div className="inline-flex rounded-full border border-input bg-muted/20 p-1">
                {[
                  { key: 'todos', label: 'Todos' },
                  { key: 'alertas', label: 'Alertas' },
                  { key: 'ok', label: 'Ok' },
                ].map(option => (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setStatusFilter(option.key as typeof statusFilter)}
                    className={`inline-flex h-10 items-center justify-center rounded-full px-4 text-sm font-bold transition-colors ${
                      statusFilter === option.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-4 grid gap-3">
              {auditChecks.map(check => (
                <div key={check.label} className="rounded-lg border border-border bg-card p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {check.count > 0 ? <AlertCircle className="h-4 w-4 text-amber-600" /> : <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                        <p className="text-sm font-bold text-foreground">{check.label}</p>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{check.owner} · {check.action}</p>
                    </div>
                    <span className={`inline-flex h-8 items-center justify-center rounded-full px-3 text-xs font-bold ${check.count > 0 ? 'bg-amber-500/10 text-amber-700' : 'bg-emerald-500/10 text-emerald-700'}`}>
                      {numberFmt.format(check.count)} ocorrência(s)
                    </span>
                  </div>
                </div>
              ))}
              {!auditChecks.length && <EmptyState title="Nenhum item nesse filtro" description="Troque o filtro de auditoria para ver todas as checagens." />}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
