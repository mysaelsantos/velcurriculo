import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Building,
  CalendarClock,
  Check,
  CreditCard,
  Landmark,
  Loader2,
  Pencil,
  PiggyBank,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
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
import { AccountType, BankAccount, BillingEvent } from '../types';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { Modal } from '../components/ui/Modal';
import { deleteBankAccount, getBillingEvents, saveBankAccount } from '../lib/dataService';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { buildFinanceMetrics, FinancePeriod, FinancialEvent } from '../lib/financeMetrics';
import { MeasuredChartFrame } from '../components/charts/MeasuredChartFrame';

interface ContasBancariasProps {}

type PeriodPreset = 'month' | 'next30' | 'quarter' | 'year';
type AccountFilter = 'all' | AccountType;

const ACCOUNT_TYPES: { value: AccountType; label: string; icon: React.ElementType }[] = [
  { value: 'Checking', label: 'Conta corrente', icon: Landmark },
  { value: 'Savings', label: 'Poupança', icon: PiggyBank },
  { value: 'Investment', label: 'Investimentos', icon: TrendingUp },
  { value: 'CreditCard', label: 'Cartão de crédito', icon: CreditCard },
  { value: 'Cash', label: 'Dinheiro', icon: Wallet },
];

const COLORS = ['#00bf62', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6'];

const periodOptions = [
  { value: 'month', label: 'Mês atual' },
  { value: 'next30', label: 'Próx. 30 dias' },
  { value: 'quarter', label: 'Trimestre' },
  { value: 'year', label: 'Ano' },
];

const eventSourceLabels: Record<FinancialEvent['source'], string> = {
  appointment: 'Agenda',
  billing: 'Asaas',
  comanda: 'Comanda',
  commission: 'Comissão',
  discount: 'Benefício',
  payroll: 'Folha',
  product_cogs: 'Produto',
  recurring_expense: 'Recorrente',
  space_rental: 'Aluguel guest',
  subscription: 'Projeto legado',
  transaction: 'Manual',
};

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const formatCurrency = (value: number) => currency.format(value || 0);

const formatDate = (dateString: string) => {
  const date = new Date(`${dateString}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const getPeriod = (preset: PeriodPreset): FinancePeriod => {
  const now = new Date();
  const start = new Date(now);
  const end = new Date(now);
  start.setHours(0, 0, 0, 0);
  end.setHours(23, 59, 59, 999);

  if (preset === 'month') {
    start.setDate(1);
    end.setMonth(end.getMonth() + 1, 0);
  }

  if (preset === 'next30') {
    end.setDate(end.getDate() + 30);
  }

  if (preset === 'quarter') {
    end.setMonth(end.getMonth() + 3);
  }

  if (preset === 'year') {
    start.setMonth(0, 1);
    end.setMonth(11, 31);
  }

  return { start, end };
};

const typeLabel = (type: AccountType) => ACCOUNT_TYPES.find(item => item.value === type)?.label || type;

const typeIcon = (type: AccountType) => ACCOUNT_TYPES.find(item => item.value === type)?.icon || Landmark;

const clampPercent = (value: number) => Math.max(0, Math.min(100, value));

const AnimatedAmount: React.FC<{ value: number; className?: string }> = ({ value, className = '' }) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      setDisplay(value);
      return;
    }

    const from = display;
    const diff = value - from;
    const start = performance.now();
    const duration = 650;
    let frame = 0;

    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + diff * eased);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return <span className={className}>{formatCurrency(display)}</span>;
};

const Badge: React.FC<{ children: React.ReactNode; tone?: 'green' | 'amber' | 'red' | 'blue' | 'muted' }> = ({ children, tone = 'muted' }) => {
  const tones = {
    amber: 'border-primary/35 bg-primary/10 text-primary',
    blue: 'border-blue-500/30 bg-blue-500/10 text-blue-400',
    green: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    muted: 'border-border bg-muted/20 text-muted-foreground',
    red: 'border-red-500/30 bg-red-500/10 text-red-400',
  };

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${tones[tone]}`}>
      {children}
    </span>
  );
};

export const ContasBancarias: React.FC<ContasBancariasProps> = () => {
  const {
    bankAccounts: accounts,
    recurringExpenses,
    paymentRecords,
    loading,
    refresh,
  } = useAppData();
  const {
    filteredTransactions: transactions,
    filteredServices: services,
    filteredCalendarEvents: calendarEvents,
    filteredComandas: comandas,
    filteredProducts: products,
    filteredSubscriptions: subscriptions,
    selectedUnitId,
  } = useFilteredData();

  const [billingEvents, setBillingEvents] = useState<BillingEvent[]>([]);
  const [billingLoading, setBillingLoading] = useState(true);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('next30');
  const [accountFilter, setAccountFilter] = useState<AccountFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    institution: '',
    type: 'Checking' as AccountType,
    balance: '',
    color: COLORS[0],
  });

  const confirm = useConfirm();
  const toast = useToast();

  useEffect(() => {
    let active = true;
    setBillingLoading(true);
    getBillingEvents()
      .then(events => {
        if (active) setBillingEvents(events);
      })
      .finally(() => {
        if (active) setBillingLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const period = useMemo(() => getPeriod(periodPreset), [periodPreset]);

  const metrics = useMemo(() => buildFinanceMetrics({
    period,
    transactions,
    comandas,
    billingEvents,
    subscriptions,
    services,
    products,
    calendarEvents,
    recurringExpenses,
    paymentRecords,
    selectedUnitId,
  }), [
    period,
    transactions,
    comandas,
    billingEvents,
    subscriptions,
    services,
    products,
    calendarEvents,
    recurringExpenses,
    paymentRecords,
    selectedUnitId,
  ]);

  const activeAccounts = useMemo(() => accounts.filter(account => !account.archived), [accounts]);
  const liquidAccounts = activeAccounts.filter(account => account.type !== 'CreditCard');
  const creditAccounts = activeAccounts.filter(account => account.type === 'CreditCard');

  const totalLiquidBalance = liquidAccounts.reduce((sum, account) => sum + account.balance, 0);
  const creditCardDebt = creditAccounts.reduce((sum, account) => sum + Math.max(0, account.balance), 0);
  const totalCreditLimit = creditAccounts.reduce((sum, account) => sum + (account.limit || 0), 0);
  const projectedInflow = metrics.totals.realizedRevenue + metrics.totals.forecastRevenue;
  const projectedOutflow = metrics.totals.realizedDeductions + metrics.totals.forecastDeductions + creditCardDebt;
  const projectedCash = totalLiquidBalance + projectedInflow - projectedOutflow;
  const netPosition = totalLiquidBalance - creditCardDebt;
  const periodDays = Math.max(1, Math.ceil((period.end.getTime() - period.start.getTime()) / (24 * 60 * 60 * 1000)));
  const dailyBurn = projectedOutflow / periodDays;
  const runwayDays = dailyBurn > 0 ? Math.floor(totalLiquidBalance / dailyBurn) : 999;
  const coverage = projectedOutflow > 0 ? (totalLiquidBalance / projectedOutflow) * 100 : 100;
  const creditUsage = totalCreditLimit > 0 ? (creditCardDebt / totalCreditLimit) * 100 : 0;
  const isLoading = loading || billingLoading;

  const accountTypeData = useMemo(() => {
    const grouped = new Map<AccountType, number>();
    activeAccounts.forEach(account => {
      const amount = account.type === 'CreditCard' ? -Math.max(0, account.balance) : account.balance;
      grouped.set(account.type, (grouped.get(account.type) || 0) + amount);
    });
    return Array.from(grouped.entries()).map(([type, amount]) => ({
      label: typeLabel(type),
      amount,
    }));
  }, [activeAccounts]);

  const upcomingEvents = useMemo(() => {
    return metrics.events
      .filter(event => event.status !== 'cancelled')
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);
  }, [metrics.events]);

  const filteredAccounts = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return activeAccounts.filter(account => {
      const matchesType = accountFilter === 'all' || account.type === accountFilter;
      const matchesSearch = !normalizedSearch ||
        account.name.toLowerCase().includes(normalizedSearch) ||
        account.institution.toLowerCase().includes(normalizedSearch);
      return matchesType && matchesSearch;
    });
  }, [activeAccounts, accountFilter, searchTerm]);

  const aiInsights = useMemo(() => {
    const insights: Array<{ title: string; description: string; tone: 'green' | 'amber' | 'red' | 'blue'; icon: React.ElementType }> = [];

    if (projectedCash < 0) {
      insights.push({
        title: 'Risco de caixa no período',
        description: `A projeção fecha em ${formatCurrency(projectedCash)}. Priorize recebíveis previstos e revise deduções recorrentes.`,
        tone: 'red',
        icon: AlertTriangle,
      });
    } else {
      insights.push({
        title: 'Caixa projetado positivo',
        description: `Depois de entradas, deduções e faturas, a tela projeta ${formatCurrency(projectedCash)} de caixa operacional.`,
        tone: 'green',
        icon: ShieldCheck,
      });
    }

    if (coverage < 100) {
      insights.push({
        title: 'Cobertura abaixo do ideal',
        description: `O saldo cobre ${coverage.toFixed(0)}% das saídas previstas. Uma reserva maior reduziria risco de atraso.`,
        tone: 'amber',
        icon: Wallet,
      });
    }

    if (creditUsage > 75) {
      insights.push({
        title: 'Uso alto de cartão',
        description: `Os cartões estão em ${creditUsage.toFixed(0)}% do limite informado. Evite concentrar despesas novas nessa fonte.`,
        tone: 'red',
        icon: CreditCard,
      });
    }

    if (metrics.totals.forecastRevenue > metrics.totals.realizedRevenue && metrics.totals.forecastRevenue > 0) {
      insights.push({
        title: 'Receita depende de realização',
        description: `${formatCurrency(metrics.totals.forecastRevenue)} ainda está previsto. Acompanhe agenda, Asaas e projetos para converter em caixa.`,
        tone: 'blue',
        icon: Sparkles,
      });
    }

    if (insights.length < 4 && runwayDays !== 999) {
      insights.push({
        title: 'Autonomia estimada',
        description: `No ritmo de saídas deste período, o caixa atual sustenta cerca de ${runwayDays} dias.`,
        tone: runwayDays < 15 ? 'amber' : 'green',
        icon: CalendarClock,
      });
    }

    return insights.slice(0, 4);
  }, [coverage, creditUsage, metrics.totals.forecastRevenue, metrics.totals.realizedRevenue, projectedCash, runwayDays]);

  const isFormValid = useMemo(() => {
    return formData.name.trim() !== '' && formData.institution.trim() !== '';
  }, [formData.name, formData.institution]);

  const handleOpenModal = (account?: BankAccount) => {
    if (account) {
      setEditingAccount(account);
      setFormData({
        name: account.name,
        institution: account.institution,
        type: account.type,
        balance: String(account.balance),
        color: account.color || COLORS[0],
      });
    } else {
      setEditingAccount(null);
      setFormData({
        name: '',
        institution: '',
        type: 'Checking',
        balance: '',
        color: COLORS[0],
      });
    }
    setIsModalOpen(true);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isFormValid) return;

    const accountData: BankAccount = {
      id: editingAccount?.id || Date.now().toString(),
      name: formData.name.trim(),
      institution: formData.institution.trim(),
      type: formData.type,
      balance: Number(formData.balance) || 0,
      color: formData.color,
      archived: editingAccount?.archived || false,
      limit: editingAccount?.limit,
      dueDate: editingAccount?.dueDate,
      isDefault: editingAccount?.isDefault,
    };

    const result = await saveBankAccount(accountData);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Erro desconhecido');
      return;
    }

    refresh();
    toast.success(editingAccount ? 'Conta atualizada' : 'Conta criada');
    setIsModalOpen(false);
  };

  const handleDelete = async (id: string) => {
    const account = activeAccounts.find(item => item.id === id);
    const ok = await confirm({
      title: 'Excluir conta bancária',
      message: `Tem certeza que deseja excluir "${account?.name || 'esta conta'}"?`,
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
    });

    if (!ok) return;

    const result = await deleteBankAccount(id);
    if (!result.success) {
      toast.error('Erro ao excluir', result.error || 'Erro desconhecido');
      return;
    }

    refresh();
    toast.success('Conta excluída');
  };

  const kpis = [
    {
      label: 'Saldo em contas',
      value: totalLiquidBalance,
      detail: `${liquidAccounts.length} contas ativas`,
      icon: Wallet,
      tone: totalLiquidBalance >= 0 ? 'text-emerald-400' : 'text-red-400',
    },
    {
      label: 'Receita prevista',
      value: projectedInflow,
      detail: 'realizado + previsão',
      icon: ArrowUpRight,
      tone: 'text-emerald-400',
    },
    {
      label: 'Deduções previstas',
      value: projectedOutflow,
      detail: 'custos, folha, recorrentes e faturas',
      icon: ArrowDownRight,
      tone: 'text-red-400',
    },
    {
      label: 'Posição líquida',
      value: netPosition,
      detail: 'saldo menos faturas',
      icon: ShieldCheck,
      tone: netPosition >= 0 ? 'text-blue-400' : 'text-red-400',
    },
  ];

  return (
    <div className="relative space-y-5 pb-10">
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAccount ? 'Editar conta' : 'Nova conta bancária'}
        description="Cadastre a fonte de caixa usada para acompanhar liquidez, faturas e previsões."
        icon={<Landmark size={18} className="text-primary" />}
        size="md"
        footer={(
          <>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="h-10 rounded-full border border-input px-5 text-sm font-bold text-foreground transition-colors hover:bg-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="bank-account-form"
              disabled={!isFormValid}
              className="h-10 rounded-full bg-primary px-5 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {editingAccount ? 'Salvar alterações' : 'Criar conta'}
            </button>
          </>
        )}
      >
        <form id="bank-account-form" onSubmit={handleSave} className="space-y-5">
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">{formData.name || 'Conta operacional'}</p>
                <p className="text-xs text-muted-foreground">{formData.institution || 'Instituição financeira'}</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-card" style={{ color: formData.color }}>
                {React.createElement(typeIcon(formData.type), { size: 18 })}
              </div>
            </div>
            <p className="text-xs font-semibold text-muted-foreground">{formData.type === 'CreditCard' ? 'Fatura atual' : 'Saldo atual'}</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{formatCurrency(Number(formData.balance) || 0)}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Nome da conta</label>
              <input
                type="text"
                value={formData.name}
                onChange={event => setFormData(prev => ({ ...prev, name: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Ex: Conta principal, Caixa loja, Nubank..."
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Banco/Instituição</label>
              <input
                type="text"
                value={formData.institution}
                onChange={event => setFormData(prev => ({ ...prev, institution: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Ex: Itau, Nubank"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Tipo</label>
              <CustomDropdown
                value={formData.type}
                onChange={value => setFormData(prev => ({ ...prev, type: value as AccountType }))}
                options={ACCOUNT_TYPES.map(item => ({ value: item.value, label: item.label }))}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                {formData.type === 'CreditCard' ? 'Fatura atual' : 'Saldo atual'}
              </label>
              <input
                type="number"
                step="0.01"
                value={formData.balance}
                onChange={event => setFormData(prev => ({ ...prev, balance: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="0,00"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Cor</label>
              <div className="flex h-10 items-center gap-2 rounded-md border border-input bg-background px-2">
                {COLORS.map(color => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setFormData(prev => ({ ...prev, color }))}
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-105 ${formData.color === color ? 'ring-2 ring-ring ring-offset-2 ring-offset-background' : ''}`}
                    style={{ backgroundColor: color }}
                    title={color}
                  >
                    {formData.color === color && <Check size={13} className="text-white" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </form>
      </Modal>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contas Bancárias</h1>
          <p className="text-sm text-muted-foreground">Caixa, cartões, liquidez e previsões conectadas ao financeiro real.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <CustomDropdown
            value={periodPreset}
            onChange={value => setPeriodPreset(value as PeriodPreset)}
            options={periodOptions}
            icon={<CalendarClock size={15} />}
            className="w-full sm:w-44 [&>button]:rounded-full"
          />
          <button
            onClick={() => handleOpenModal()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90"
          >
            <Plus size={16} />
            Nova conta
          </button>
        </div>
      </div>

      <section className="finance-cinematic-card overflow-hidden rounded-lg border border-border bg-card">
        <div className="relative grid gap-5 p-5 lg:grid-cols-[1.1fr_0.9fr] lg:p-6">
          <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_15%_15%,rgba(0,191,98,0.14),transparent_28%),radial-gradient(circle_at_85%_0%,rgba(59,130,246,0.12),transparent_30%)]" />
          <div className="relative">
            <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-primary">
              <Sparkles size={15} />
              Assistente IA de liquidez
            </div>
            <AnimatedAmount value={projectedCash} className="block text-3xl font-bold tracking-normal text-foreground" />
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Caixa projetado considerando saldo em contas, receitas previstas, deduções, folha, despesas recorrentes e faturas cadastradas.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Badge tone={coverage >= 100 ? 'green' : 'amber'}><ShieldCheck size={12} /> Cobertura {coverage.toFixed(0)}%</Badge>
              <Badge tone={creditUsage > 75 ? 'red' : 'blue'}><CreditCard size={12} /> Cartões {creditUsage.toFixed(0)}%</Badge>
              <Badge tone={runwayDays < 15 ? 'amber' : 'green'}><CalendarClock size={12} /> {runwayDays === 999 ? 'Sem queima' : `${runwayDays} dias`}</Badge>
            </div>
          </div>

          <div className="relative grid gap-3 sm:grid-cols-2">
            {kpis.map((kpi, index) => (
              <div
                key={kpi.label}
                className="finance-reveal rounded-lg border border-border bg-muted/20 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-muted/30"
                style={{ animationDelay: `${index * 70}ms` }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">{kpi.label}</span>
                  <kpi.icon size={17} className={kpi.tone} />
                </div>
                <AnimatedAmount value={kpi.value} className="block text-2xl font-bold text-foreground" />
                <p className="mt-1 text-xs text-muted-foreground">{kpi.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {isLoading && (
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <Loader2 size={16} className="animate-spin text-primary" />
            Atualizando contas e previsões financeiras...
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1.45fr_0.9fr]">
        <div className="rounded-lg border border-border bg-card p-4 finance-reveal">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <BarChart3 size={16} className="text-primary" />
                Previsão de caixa
              </h2>
              <p className="text-xs text-muted-foreground">Entradas e deduções do período selecionado.</p>
            </div>
            <Badge tone="blue">{formatDate(period.start.toISOString().slice(0, 10))} - {formatDate(period.end.toISOString().slice(0, 10))}</Badge>
          </div>
          <MeasuredChartFrame height={288}>
            {({ width, height }) => (
              <AreaChart width={width} height={height} data={metrics.chartData} margin={{ top: 10, right: 12, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="bankInflow" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="5%" stopColor="#00bf62" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#00bf62" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="bankForecast" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.35} />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} tickFormatter={value => `${Number(value) / 1000}k`} />
                <Tooltip
                  cursor={{ stroke: 'hsl(var(--border))' }}
                  contentStyle={{
                    background: 'hsl(var(--popover))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 8,
                    color: 'hsl(var(--popover-foreground))',
                  }}
                  formatter={(value: number, name: string) => [formatCurrency(value), name]}
                />
                <Area type="monotone" dataKey="realizedInflow" name="Entrada realizada" stroke="#00bf62" fill="url(#bankInflow)" strokeWidth={3} animationDuration={900} />
                <Area type="monotone" dataKey="forecastInflow" name="Entrada prevista" stroke="#3b82f6" fill="url(#bankForecast)" strokeWidth={2} strokeDasharray="5 5" animationDuration={900} />
                <Area type="monotone" dataKey="forecastOutflow" name="Dedução prevista" stroke="#ef4444" fill="transparent" strokeWidth={2} animationDuration={900} />
              </AreaChart>
            )}
          </MeasuredChartFrame>
        </div>

        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-card p-4 finance-reveal" style={{ animationDelay: '120ms' }}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <Sparkles size={16} className="text-primary" />
                Leitura inteligente
              </h2>
              <Badge>{aiInsights.length}</Badge>
            </div>
            <div className="space-y-2">
              {aiInsights.map(insight => (
                <div key={insight.title} className="rounded-lg border border-border bg-muted/20 p-3">
                  <div className="flex items-start gap-3">
                    <insight.icon
                      size={16}
                      className={
                        insight.tone === 'green' ? 'mt-0.5 text-emerald-400' :
                          insight.tone === 'red' ? 'mt-0.5 text-red-400' :
                            insight.tone === 'blue' ? 'mt-0.5 text-blue-400' :
                              'mt-0.5 text-primary'
                      }
                    />
                    <div>
                      <p className="text-sm font-bold text-foreground">{insight.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{insight.description}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-4 finance-reveal" style={{ animationDelay: '180ms' }}>
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
              <Landmark size={16} className="text-primary" />
              Composição das contas
            </h2>
            <MeasuredChartFrame height={208}>
              {({ width, height }) => (
                <BarChart width={width} height={height} data={accountTypeData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.35} />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} tickFormatter={value => `${Number(value) / 1000}k`} />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--muted) / 0.22)' }}
                    contentStyle={{
                      background: 'hsl(var(--popover))',
                      border: '1px solid hsl(var(--border))',
                      borderRadius: 8,
                      color: 'hsl(var(--popover-foreground))',
                    }}
                    formatter={(value: number) => [formatCurrency(value), 'Valor']}
                  />
                  <Bar dataKey="amount" fill="#00bf62" radius={[8, 8, 0, 0]} animationDuration={800} />
                </BarChart>
              )}
            </MeasuredChartFrame>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Faturas abertas', value: creditCardDebt, icon: CreditCard, tone: 'text-red-400' },
          { label: 'Limite informado', value: totalCreditLimit, icon: ShieldCheck, tone: 'text-blue-400' },
          { label: 'Atrasos no período', value: metrics.totals.overdue, icon: AlertTriangle, tone: 'text-primary' },
          { label: 'Deduções futuras', value: metrics.totals.forecastDeductions, icon: TrendingDown, tone: 'text-red-400' },
        ].map((item, index) => (
          <div key={item.label} className="finance-reveal rounded-lg border border-border bg-card p-4" style={{ animationDelay: `${220 + index * 50}ms` }}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">{item.label}</span>
              <item.icon size={16} className={item.tone} />
            </div>
            <AnimatedAmount value={item.value} className="block text-2xl font-bold text-foreground" />
          </div>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-lg border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border p-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Contas e cartões</h2>
              <p className="text-xs text-muted-foreground">{filteredAccounts.length} de {activeAccounts.length} contas exibidas</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={event => setSearchTerm(event.target.value)}
                  className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50 sm:w-56"
                  placeholder="Buscar conta..."
                />
              </div>
              <CustomDropdown
                value={accountFilter}
                onChange={value => setAccountFilter(value as AccountFilter)}
                options={[
                  { value: 'all', label: 'Todos os tipos' },
                  ...ACCOUNT_TYPES.map(item => ({ value: item.value, label: item.label })),
                ]}
                className="w-full sm:w-48 [&>button]:rounded-full"
              />
            </div>
          </div>

          <div className="grid gap-3 p-3 md:grid-cols-2">
            {filteredAccounts.map((account, index) => {
              const Icon = typeIcon(account.type);
              const isCard = account.type === 'CreditCard';
              const limitUsage = isCard && account.limit ? clampPercent((Math.max(0, account.balance) / account.limit) * 100) : 0;
              return (
                <article
                  key={account.id}
                  className="finance-reveal rounded-lg border border-border bg-muted/20 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-muted/30"
                  style={{ animationDelay: `${index * 45}ms` }}
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: account.color }} />
                        <h3 className="truncate text-sm font-bold text-foreground">{account.name}</h3>
                      </div>
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <Building size={12} />
                        {account.institution}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenModal(account)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label={`Editar ${account.name}`}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        onClick={() => handleDelete(account.id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-400"
                        aria-label={`Excluir ${account.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="mb-4 flex items-end justify-between gap-3">
                    <div>
                      <Badge tone={isCard ? 'amber' : 'muted'}>{typeLabel(account.type)}</Badge>
                      <p className={`mt-3 text-2xl font-bold ${isCard ? 'text-red-400' : account.balance >= 0 ? 'text-foreground' : 'text-red-400'}`}>
                        {formatCurrency(account.balance)}
                      </p>
                      <p className="text-xs text-muted-foreground">{isCard ? 'Fatura atual' : 'Saldo disponível'}</p>
                    </div>
                    <Icon size={28} className={isCard ? 'text-primary' : 'text-emerald-400'} />
                  </div>

                  {isCard && account.limit ? (
                    <div>
                      <div className="mb-1 flex justify-between text-[11px] font-semibold text-muted-foreground">
                        <span>Limite usado</span>
                        <span>{limitUsage.toFixed(0)}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={`finance-bar-fill h-full rounded-full ${limitUsage > 80 ? 'bg-red-500' : 'bg-primary'}`}
                          style={{ width: `${limitUsage}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                      Impacto na posição líquida: <span className="font-bold text-foreground">{formatCurrency(isCard ? -Math.max(0, account.balance) : account.balance)}</span>
                    </div>
                  )}
                </article>
              );
            })}

            {filteredAccounts.length === 0 && (
              <div className="col-span-full flex min-h-56 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-muted/20 p-6 text-center">
                <CreditCard className="h-9 w-9 text-muted-foreground/50" />
                <div>
                  <p className="text-sm font-bold text-foreground">Nenhuma conta encontrada</p>
                  <p className="mt-1 text-xs text-muted-foreground">Ajuste os filtros ou cadastre uma nova conta bancária.</p>
                </div>
                <button
                  onClick={() => handleOpenModal()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90"
                >
                  <Plus size={16} />
                  Nova conta
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card">
          <div className="border-b border-border p-4">
            <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <CalendarClock size={16} className="text-primary" />
              Próximos impactos
            </h2>
            <p className="text-xs text-muted-foreground">Eventos financeiros ordenados por vencimento/realização.</p>
          </div>
          <div className="divide-y divide-border">
            {upcomingEvents.map(event => (
              <div key={event.id} className="p-4 transition-colors hover:bg-muted/20">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-foreground">{event.label}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{event.detail || event.category}</p>
                  </div>
                  <p className={`shrink-0 text-right text-sm font-bold ${event.direction === 'inflow' ? 'text-emerald-400' : 'text-red-400'}`}>
                    {event.direction === 'inflow' ? '+' : '-'} {formatCurrency(event.amount)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={event.direction === 'inflow' ? 'green' : 'amber'}>{eventSourceLabels[event.source]}</Badge>
                  <Badge tone={event.status === 'realized' ? 'green' : event.status === 'overdue' ? 'red' : 'blue'}>
                    {event.status === 'realized' ? 'Realizado' : event.status === 'overdue' ? 'Atrasado' : 'Previsto'}
                  </Badge>
                  <span className="text-xs font-semibold text-muted-foreground">{formatDate(event.date)}</span>
                </div>
              </div>
            ))}

            {upcomingEvents.length === 0 && (
              <div className="flex min-h-56 flex-col items-center justify-center gap-2 p-6 text-center">
                <CalendarClock className="h-8 w-8 text-muted-foreground/45" />
                <p className="text-sm font-bold text-foreground">Sem impactos no período</p>
                <p className="text-xs text-muted-foreground">Comandas, agenda, Asaas e lançamentos manuais alimentam esta lista.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
