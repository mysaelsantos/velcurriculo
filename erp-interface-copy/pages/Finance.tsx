import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BadgeDollarSign,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Download,
  FileText,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  Receipt,
  ShieldAlert,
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
  Cell,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BillingEvent, Transaction, TransactionType } from '../types';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { getBillingEvents, saveTransaction, deleteTransaction, syncGuestRentalTransactionsForRange } from '../lib/dataService';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { CustomDropdown } from '../components/CustomDropdown';
import { Modal } from '../components/ui/Modal';
import { buildFinanceMetrics, FinancePeriod, FinancialEvent } from '../lib/financeMetrics';
import { MeasuredChartFrame } from '../components/charts/MeasuredChartFrame';

type ViewStatus = 'all' | 'realized' | 'forecast';
type FilterType = 'all' | 'income' | 'expense' | 'commission';
type FinanceTab = 'overview' | 'income' | 'deductions' | 'cashflow' | 'ledger';
type PeriodPreset = 'today' | 'month' | 'next30' | 'quarter' | 'year';

interface FinanceProps {
  transactions?: Transaction[];
  setTransactions?: (valueOrFn: Transaction[] | ((prev: Transaction[]) => Transaction[])) => void;
}

const periodOptions = [
  { value: 'today', label: 'Hoje' },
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
  subscription: 'Projeto',
  transaction: 'Manual',
};

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const formatCurrency = (value: number) => currency.format(value || 0);

const toDateInput = (date = new Date()) => date.toISOString().slice(0, 10);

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

export const Finance: React.FC<FinanceProps> = () => {
  const {
    setTransactions,
    refresh,
    recurringExpenses,
    paymentRecords,
    unitMembers,
    loading,
  } = useAppData();
  const {
    filteredTransactions: transactions,
    filteredClients: clients,
    filteredServices: services,
    filteredCalendarEvents: calendarEvents,
    filteredComandas: comandas,
    filteredProducts: products,
    filteredSubscriptions: subscriptions,
    filteredMembers: members,
    selectedUnitId,
  } = useFilteredData();

  const confirm = useConfirm();
  const toast = useToast();

  const [billingEvents, setBillingEvents] = useState<BillingEvent[]>([]);
  const [billingLoading, setBillingLoading] = useState(true);
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('month');
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');
  const [ledgerType, setLedgerType] = useState<FilterType>('all');
  const [ledgerStatus, setLedgerStatus] = useState<ViewStatus>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    description: '',
    amount: '',
    type: 'income' as TransactionType,
    date: toDateInput(),
    createdAt: toDateInput(),
    status: 'Completed' as 'Completed' | 'Pending' | 'Overdue',
    selectedClientId: '',
    category: '',
  });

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

  useEffect(() => {
    let active = true;
    syncGuestRentalTransactionsForRange(period.start.toISOString(), period.end.toISOString())
      .then(result => {
        if (active && !result.success) {
          toast.error(
            'Aluguel guest não sincronizado',
            result.error || 'Não foi possível confirmar usuários e unidades dos guests.'
          );
          return;
        }
        if (active && result.success && (result.warnings || []).length > 0) {
          toast.warning(
            'Aluguel guest incompleto',
            `${result.skipped || 0} guest(s) ignorado(s): ${(result.warnings || []).join(' ')}`
          );
        }
        if (active && result.success && ((result.created || 0) > 0 || (result.updated || 0) > 0)) {
          refresh();
        }
      })
      .catch(error => {
        console.warn('Guest rental sync skipped:', error);
        if (active) {
          toast.error('Aluguel guest não sincronizado', error?.message || 'Erro inesperado ao sincronizar aluguel guest.');
        }
      });
    return () => {
      active = false;
    };
  }, [period.end, period.start, refresh]);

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
    members,
    unitMembers,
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
    members,
    unitMembers,
    selectedUnitId,
  ]);

  const isLoading = loading || billingLoading;

  const ledgerTransactions = useMemo(() => {
    return transactions
      .filter(transaction => {
        const matchesType = ledgerType === 'all' || transaction.type === ledgerType;
        const matchesStatus = ledgerStatus === 'all'
          ? true
          : ledgerStatus === 'forecast'
            ? transaction.status === 'Pending' || transaction.status === 'Overdue'
            : transaction.status === 'Completed';
        return matchesType && matchesStatus;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [transactions, ledgerType, ledgerStatus]);

  const tabEvents = useMemo(() => {
    if (activeTab === 'income') return metrics.events.filter(event => event.direction === 'inflow');
    if (activeTab === 'deductions') return metrics.events.filter(event => event.direction === 'outflow');
    if (activeTab === 'cashflow') return metrics.events;
    return metrics.events.slice(0, 12);
  }, [activeTab, metrics.events]);

  const isFormValid = useMemo(() => {
    return formData.description.trim() !== '' && Number(formData.amount) > 0;
  }, [formData.amount, formData.description]);

  const openModal = (transaction?: Transaction, defaultType: TransactionType = 'income') => {
    if (transaction) {
      setEditingId(transaction.id);
      setFormData({
        description: transaction.description,
        amount: String(transaction.amount),
        type: transaction.type,
        date: transaction.date,
        createdAt: transaction.createdAt,
        status: transaction.status,
        selectedClientId: transaction.clientId || '',
        category: transaction.category || '',
      });
    } else {
      setEditingId(null);
      setFormData({
        description: '',
        amount: '',
        type: defaultType,
        date: toDateInput(),
        createdAt: toDateInput(),
        status: 'Completed',
        selectedClientId: '',
        category: '',
      });
    }
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    const transaction = transactions.find(item => item.id === id);
    const ok = await confirm({
      title: 'Excluir lançamento',
      message: `Tem certeza que deseja excluir "${transaction?.description || 'este lançamento'}"?`,
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
    });

    if (!ok) return;

    const result = await deleteTransaction(id);
    if (!result.success) {
      toast.error('Erro ao excluir', result.error || 'Erro desconhecido');
      return;
    }

    setTransactions(prev => prev.filter(item => item.id !== id));
    toast.success('Lançamento excluído', `${transaction?.description || 'Lançamento'} foi removido.`);
    refresh();
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(formData.amount);
    if (!isFormValid || Number.isNaN(amount)) return;

    const transaction: Transaction = {
      id: editingId || crypto.randomUUID(),
      description: formData.description.trim(),
      amount,
      type: formData.type,
      date: formData.date,
      createdAt: editingId ? formData.createdAt : toDateInput(),
      category: formData.category.trim() || undefined,
      status: formData.status,
      clientId: formData.selectedClientId || undefined,
      unitId: editingId
        ? transactions.find(item => item.id === editingId)?.unitId || (selectedUnitId !== 'all' ? selectedUnitId : undefined)
        : (selectedUnitId !== 'all' ? selectedUnitId : undefined),
    };

    const result = await saveTransaction(transaction);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Erro desconhecido');
      return;
    }

    refresh();
    toast.success(editingId ? 'Lançamento atualizado' : 'Lançamento adicionado', `${transaction.description} foi salvo.`);
    setIsModalOpen(false);
  };

  const kpis = [
    {
      label: 'Realizado',
      value: metrics.totals.realizedRevenue,
      detail: 'entradas confirmadas',
      icon: CheckCircle2,
      tone: 'text-emerald-400',
    },
    {
      label: 'Previsto',
      value: metrics.totals.forecastRevenue,
      detail: 'receita futura estimada',
      icon: CalendarClock,
      tone: 'text-blue-400',
    },
    {
      label: 'Deduções',
      value: metrics.totals.realizedDeductions + metrics.totals.forecastDeductions,
      detail: 'custos, comissão e benefícios',
      icon: TrendingDown,
      tone: 'text-red-400',
    },
    {
      label: 'Em risco',
      value: metrics.totals.overdue,
      detail: 'atrasos e vencidos',
      icon: ShieldAlert,
      tone: 'text-primary',
    },
  ];

  const renderEventList = (events: FinancialEvent[]) => (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/20 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-bold">Origem</th>
              <th className="px-4 py-3 font-bold">Descrição</th>
              <th className="px-4 py-3 font-bold">Data</th>
              <th className="px-4 py-3 font-bold">Status</th>
              <th className="px-4 py-3 text-right font-bold">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {events.map(event => (
              <tr key={event.id} className="group transition-colors hover:bg-muted/20">
                <td className="px-4 py-3">
                  <Badge tone={event.direction === 'inflow' ? 'green' : 'amber'}>
                    {eventSourceLabels[event.source]}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <div className="font-semibold text-foreground">{event.label}</div>
                  <div className="text-xs text-muted-foreground">{event.detail || event.category}</div>
                </td>
                <td className="px-4 py-3 text-xs font-semibold text-muted-foreground">{formatDate(event.date)}</td>
                <td className="px-4 py-3">
                  <Badge tone={event.status === 'realized' ? 'green' : event.status === 'overdue' ? 'red' : 'blue'}>
                    {event.status === 'realized' ? 'Realizado' : event.status === 'overdue' ? 'Atrasado' : 'Previsto'}
                  </Badge>
                </td>
                <td className={`px-4 py-3 text-right font-bold ${event.direction === 'inflow' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {event.direction === 'inflow' ? '+' : '-'} {formatCurrency(event.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-border md:hidden">
        {events.map(event => (
          <div key={event.id} className="p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-foreground">{event.label}</div>
                <div className="mt-1 text-xs text-muted-foreground">{event.detail || event.category}</div>
              </div>
              <div className={`text-right text-sm font-bold ${event.direction === 'inflow' ? 'text-emerald-400' : 'text-red-400'}`}>
                {event.direction === 'inflow' ? '+' : '-'} {formatCurrency(event.amount)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{eventSourceLabels[event.source]}</Badge>
              <Badge tone={event.status === 'realized' ? 'green' : event.status === 'overdue' ? 'red' : 'blue'}>
                {event.status === 'realized' ? 'Realizado' : event.status === 'overdue' ? 'Atrasado' : 'Previsto'}
              </Badge>
              <span className="text-xs font-semibold text-muted-foreground">{formatDate(event.date)}</span>
            </div>
          </div>
        ))}
      </div>

      {events.length === 0 && (
        <div className="flex min-h-48 flex-col items-center justify-center gap-2 p-6 text-center">
          <FileText className="h-7 w-7 text-muted-foreground/45" />
          <p className="text-sm font-semibold text-foreground">Nenhum evento financeiro encontrado</p>
          <p className="max-w-sm text-xs text-muted-foreground">Comandas, agenda, Asaas e lançamentos manuais alimentam esta visualização.</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="relative space-y-5 pb-10">
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Editar lançamento' : 'Novo lançamento manual'}
        description="Registre ajustes financeiros sem substituir os dados de comandas, agenda ou Asaas."
        icon={<CircleDollarSign size={18} className="text-primary" />}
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
              form="finance-transaction-form"
              disabled={!isFormValid}
              className="h-10 rounded-full bg-primary px-5 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {editingId ? 'Salvar alterações' : 'Adicionar lançamento'}
            </button>
          </>
        )}
      >
        <form id="finance-transaction-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Descrição</label>
              <input
                type="text"
                value={formData.description}
                onChange={event => setFormData(prev => ({ ...prev, description: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Ex: Compra de material, ajuste de caixa..."
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Tipo</label>
              <CustomDropdown
                value={formData.type}
                onChange={value => setFormData(prev => ({ ...prev, type: value as TransactionType }))}
                options={[
                  { value: 'income', label: 'Entrada', dot: 'bg-emerald-500' },
                  { value: 'expense', label: 'Saída', dot: 'bg-red-500' },
                  { value: 'commission', label: 'Comissão', dot: 'bg-primary' },
                ]}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Valor</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={formData.amount}
                onChange={event => setFormData(prev => ({ ...prev, amount: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="0,00"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Data</label>
              <input
                type="date"
                value={formData.date}
                onChange={event => setFormData(prev => ({ ...prev, date: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors focus:border-primary/50"
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Status</label>
              <CustomDropdown
                value={formData.status}
                onChange={value => setFormData(prev => ({ ...prev, status: value as 'Completed' | 'Pending' | 'Overdue' }))}
                options={[
                  { value: 'Completed', label: 'Realizado', dot: 'bg-emerald-500' },
                  { value: 'Pending', label: 'Previsto', dot: 'bg-blue-500' },
                  { value: 'Overdue', label: 'Atrasado', dot: 'bg-red-500' },
                ]}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Cliente opcional</label>
              <CustomDropdown
                value={formData.selectedClientId}
                onChange={value => setFormData(prev => ({ ...prev, selectedClientId: value }))}
                searchable
                options={[
                  { value: '', label: 'Nenhum cliente' },
                  ...clients.map(client => ({ value: client.id, label: client.name })),
                ]}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Categoria opcional</label>
              <input
                type="text"
                value={formData.category}
                onChange={event => setFormData(prev => ({ ...prev, category: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Ex: Aluguel, marketing, ajuste..."
              />
            </div>
          </div>
        </form>
      </Modal>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Financeiro</h1>
          <p className="text-sm text-muted-foreground">Visão de caixa, previsões, deduções e lançamentos do negócio.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <CustomDropdown
            value={periodPreset}
            onChange={value => setPeriodPreset(value as PeriodPreset)}
            options={periodOptions}
            icon={<CalendarClock size={15} />}
            className="w-full sm:w-44 [&>button]:rounded-full"
          />
          <button className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
            <Download size={15} />
            Relatório
          </button>
          <button
            onClick={() => openModal()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90"
          >
            <Plus size={16} />
            Novo lançamento
          </button>
        </div>
      </div>

      <section className="finance-cinematic-card overflow-hidden rounded-lg border border-border bg-card">
        <div className="relative grid gap-5 p-5 lg:grid-cols-[1.1fr_0.9fr] lg:p-6">
          <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_12%_15%,rgba(245,158,11,0.14),transparent_28%),radial-gradient(circle_at_85%_0%,rgba(0,191,98,0.11),transparent_30%)]" />
          <div className="relative">
            <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-primary">
              <Sparkles size={15} />
              Resultado projetado
            </div>
            <AnimatedAmount value={metrics.totals.projectedNet} className="block text-3xl font-bold tracking-normal text-foreground" />
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Combina entradas realizadas, previsões de agenda/Asaas e deduções de comissão, produtos, benefícios e despesas.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Badge tone="green"><ArrowUpRight size={12} /> {formatCurrency(metrics.totals.realizedRevenue + metrics.totals.forecastRevenue)}</Badge>
              <Badge tone="red"><ArrowDownRight size={12} /> {formatCurrency(metrics.totals.realizedDeductions + metrics.totals.forecastDeductions)}</Badge>
              <Badge tone="amber"><BadgeDollarSign size={12} /> {metrics.events.length} eventos</Badge>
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
            Atualizando dados financeiros...
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1.5fr_0.85fr]">
        <div className="rounded-lg border border-border bg-card p-4 finance-reveal">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <BarChart3 size={16} className="text-primary" />
                Fluxo de caixa
              </h2>
              <p className="text-xs text-muted-foreground">Realizado vs previsto por data.</p>
            </div>
            <Badge tone="blue">{period.start.toLocaleDateString('pt-BR')} - {period.end.toLocaleDateString('pt-BR')}</Badge>
          </div>
          <MeasuredChartFrame height={288}>
            {({ width, height }) => (
              <AreaChart width={width} height={height} data={metrics.chartData} margin={{ top: 10, right: 12, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="financeRealized" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="5%" stopColor="#00bf62" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#00bf62" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="financeForecast" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.2} />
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
                <Area type="monotone" dataKey="realizedInflow" name="Entrada realizada" stroke="#00bf62" fill="url(#financeRealized)" strokeWidth={3} animationDuration={900} />
                <Area type="monotone" dataKey="forecastInflow" name="Entrada prevista" stroke="#3b82f6" fill="url(#financeForecast)" strokeWidth={2} strokeDasharray="5 5" animationDuration={900} />
                <Area type="monotone" dataKey="forecastOutflow" name="Dedução prevista" stroke="#ef4444" fill="transparent" strokeWidth={2} animationDuration={900} />
              </AreaChart>
            )}
          </MeasuredChartFrame>
        </div>

        <div className="space-y-5">
          <div className="rounded-lg border border-border bg-card p-4 finance-reveal" style={{ animationDelay: '120ms' }}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <AlertCircle size={16} className="text-primary" />
                Alertas
              </h2>
              <Badge>{metrics.alerts.length}</Badge>
            </div>
            <div className="space-y-2">
              {metrics.alerts.slice(0, 4).map(alert => (
                <div key={alert.title} className="rounded-lg border border-border bg-muted/20 p-3">
                  <p className="text-sm font-bold text-foreground">{alert.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{alert.description}</p>
                </div>
              ))}
              {metrics.alerts.length === 0 && (
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3">
                  <p className="text-sm font-bold text-emerald-400">Tudo sob controle</p>
                  <p className="mt-1 text-xs text-muted-foreground">Nenhum alerta financeiro relevante para o período.</p>
                </div>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-4 finance-reveal" style={{ animationDelay: '180ms' }}>
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
              <Receipt size={16} className="text-primary" />
              Composição
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
              <MixChart title="Receitas" data={metrics.revenueMix} emptyLabel="Sem receitas" />
              <MixChart title="Deduções" data={metrics.deductionMix} emptyLabel="Sem deduções" />
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: 'Manual', value: metrics.totals.manualAdjustments, icon: Landmark },
          { label: 'Benefícios', value: metrics.totals.benefitDiscounts, icon: Sparkles },
          { label: 'Deduções previstas', value: metrics.totals.forecastDeductions, icon: TrendingDown },
          { label: 'Receita prevista', value: metrics.totals.forecastRevenue, icon: TrendingUp },
        ].map((item, index) => (
          <div key={item.label} className="finance-reveal rounded-lg border border-border bg-card p-4" style={{ animationDelay: `${220 + index * 50}ms` }}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground">{item.label}</span>
              <item.icon size={16} className="text-primary" />
            </div>
            <AnimatedAmount value={item.value} className="block text-2xl font-bold text-foreground" />
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
            {[
              { key: 'overview' as FinanceTab, label: 'Visão geral', icon: Wallet },
              { key: 'income' as FinanceTab, label: 'Receitas', icon: TrendingUp },
              { key: 'deductions' as FinanceTab, label: 'Deduções', icon: TrendingDown },
              { key: 'cashflow' as FinanceTab, label: 'Fluxo', icon: BarChart3 },
              { key: 'ledger' as FinanceTab, label: 'Lançamentos', icon: FileText },
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold transition-all ${activeTab === tab.key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <tab.icon size={14} />
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => openModal(undefined, 'income')} className="inline-flex h-10 items-center gap-2 rounded-full border border-input px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
              <Plus size={14} />
              Receita
            </button>
            <button onClick={() => openModal(undefined, 'expense')} className="inline-flex h-10 items-center gap-2 rounded-full border border-input px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted">
              <Plus size={14} />
              Despesa
            </button>
          </div>
        </div>

        <div className="p-3 sm:p-4">
          {activeTab !== 'ledger' ? (
            activeTab === 'cashflow' ? (
              <div className="grid gap-5 lg:grid-cols-[1fr_0.75fr]">
                {renderEventList(tabEvents)}
                <div className="rounded-lg border border-border bg-muted/10 p-4">
                  <h3 className="mb-4 text-sm font-bold text-foreground">Resultado por período</h3>
                  <div className="h-72">
                    <MeasuredChartFrame height={288}>
                      {({ width, height }) => (
                        <BarChart width={width} height={height} data={metrics.chartData}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.35} />
                          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} />
                          <YAxis axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{
                              background: 'hsl(var(--popover))',
                              border: '1px solid hsl(var(--border))',
                              borderRadius: 8,
                            }}
                            formatter={(value: number) => formatCurrency(value)}
                          />
                          <Bar dataKey="net" name="Resultado" radius={[6, 6, 0, 0]} animationDuration={900}>
                            {metrics.chartData.map(item => (
                              <Cell key={item.date} fill={item.net >= 0 ? '#00bf62' : '#ef4444'} />
                            ))}
                          </Bar>
                        </BarChart>
                      )}
                    </MeasuredChartFrame>
                  </div>
                </div>
              </div>
            ) : renderEventList(tabEvents)
          ) : (
            <LedgerTable
              transactions={ledgerTransactions}
              ledgerType={ledgerType}
              ledgerStatus={ledgerStatus}
              setLedgerType={setLedgerType}
              setLedgerStatus={setLedgerStatus}
              onEdit={openModal}
              onDelete={handleDelete}
            />
          )}
        </div>
      </div>
    </div>
  );
};

const MixChart: React.FC<{ title: string; data: Array<{ label: string; amount: number; color: string }>; emptyLabel: string }> = ({ title, data, emptyLabel }) => {
  const total = data.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-muted-foreground">{title}</span>
        <span className="text-xs font-bold text-foreground">{formatCurrency(total)}</span>
      </div>
      <div className="space-y-2">
        {data.length === 0 ? (
          <div className="rounded-md border border-dashed border-border p-3 text-xs text-muted-foreground">{emptyLabel}</div>
        ) : data.map(item => {
          const percentage = total > 0 ? Math.round((item.amount / total) * 100) : 0;
          return (
            <div key={item.label}>
              <div className="mb-1 flex justify-between gap-3 text-xs">
                <span className="truncate font-semibold text-muted-foreground">{item.label}</span>
                <span className="font-bold text-foreground">{percentage}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full finance-bar-fill" style={{ width: `${percentage}%`, backgroundColor: item.color }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface LedgerTableProps {
  transactions: Transaction[];
  ledgerType: FilterType;
  ledgerStatus: ViewStatus;
  setLedgerType: (value: FilterType) => void;
  setLedgerStatus: (value: ViewStatus) => void;
  onEdit: (transaction: Transaction) => void;
  onDelete: (id: number) => void;
}

const LedgerTable: React.FC<LedgerTableProps> = ({
  transactions,
  ledgerType,
  ledgerStatus,
  setLedgerType,
  setLedgerStatus,
  onEdit,
  onDelete,
}) => (
  <div className="space-y-3">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <h3 className="text-sm font-bold text-foreground">Lançamentos manuais</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <CustomDropdown
          value={ledgerType}
          onChange={value => setLedgerType(value as FilterType)}
          options={[
            { value: 'all', label: 'Todos os tipos' },
            { value: 'income', label: 'Entradas' },
            { value: 'expense', label: 'Saídas' },
            { value: 'commission', label: 'Comissões' },
          ]}
          className="[&>button]:rounded-full"
        />
        <CustomDropdown
          value={ledgerStatus}
          onChange={value => setLedgerStatus(value as ViewStatus)}
          options={[
            { value: 'all', label: 'Todos os status' },
            { value: 'realized', label: 'Realizados' },
            { value: 'forecast', label: 'Previstos' },
          ]}
          className="[&>button]:rounded-full"
        />
      </div>
    </div>

    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/20 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-bold">Descrição</th>
              <th className="px-4 py-3 font-bold">Tipo</th>
              <th className="px-4 py-3 font-bold">Data</th>
              <th className="px-4 py-3 font-bold">Status</th>
              <th className="px-4 py-3 text-right font-bold">Valor</th>
              <th className="px-4 py-3 text-right font-bold">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {transactions.map(transaction => (
              <tr key={transaction.id} className="group hover:bg-muted/20">
                <td className="px-4 py-3">
                  <div className="font-semibold text-foreground">{transaction.description}</div>
                  <div className="text-xs text-muted-foreground">{transaction.category || 'Ajuste manual'}</div>
                </td>
                <td className="px-4 py-3">
                  <Badge tone={transaction.type === 'income' ? 'green' : transaction.type === 'expense' ? 'red' : 'amber'}>
                    {transaction.type === 'income' ? 'Entrada' : transaction.type === 'expense' ? 'Saída' : 'Comissão'}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-xs font-semibold text-muted-foreground">{formatDate(transaction.date)}</td>
                <td className="px-4 py-3">
                  <Badge tone={transaction.status === 'Completed' ? 'green' : transaction.status === 'Overdue' ? 'red' : 'blue'}>
                    {transaction.status === 'Completed' ? 'Realizado' : transaction.status === 'Overdue' ? 'Atrasado' : 'Previsto'}
                  </Badge>
                </td>
                <td className={`px-4 py-3 text-right font-bold ${transaction.type === 'income' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {transaction.type === 'income' ? '+' : '-'} {formatCurrency(transaction.amount)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <button onClick={() => onEdit(transaction)} className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" title="Editar">
                      <Pencil size={14} />
                    </button>
                    <button onClick={() => onDelete(transaction.id)} className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-400" title="Excluir">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="divide-y divide-border md:hidden">
        {transactions.map(transaction => (
          <div key={transaction.id} className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-foreground">{transaction.description}</p>
                <p className="mt-1 text-xs text-muted-foreground">{formatDate(transaction.date)}</p>
              </div>
              <p className={`text-right text-sm font-bold ${transaction.type === 'income' ? 'text-emerald-400' : 'text-red-400'}`}>
                {transaction.type === 'income' ? '+' : '-'} {formatCurrency(transaction.amount)}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge>{transaction.type === 'income' ? 'Entrada' : transaction.type === 'expense' ? 'Saída' : 'Comissão'}</Badge>
              <button onClick={() => onEdit(transaction)} className="ml-auto rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
                <Pencil size={14} />
              </button>
              <button onClick={() => onDelete(transaction.id)} className="rounded-md p-2 text-muted-foreground hover:bg-red-500/10 hover:text-red-400">
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {transactions.length === 0 && (
        <div className="flex min-h-44 flex-col items-center justify-center gap-2 p-6 text-center">
          <FileText className="h-7 w-7 text-muted-foreground/45" />
          <p className="text-sm font-semibold text-foreground">Nenhum lançamento manual encontrado</p>
          <p className="max-w-sm text-xs text-muted-foreground">Esta aba mostra apenas ajustes manuais; receitas reais também vêm de comandas, agenda e Asaas.</p>
        </div>
      )}
    </div>
  </div>
);
