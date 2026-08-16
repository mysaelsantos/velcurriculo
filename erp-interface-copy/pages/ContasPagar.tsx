import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  BarChart3,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Loader2,
  Pause,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingDown,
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
import { BillingEvent, RecurringExpense } from '../types';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { CustomDropdown } from '../components/CustomDropdown';
import { Modal } from '../components/ui/Modal';
import { supabase } from '../lib/supabase';
import { getBillingEvents } from '../lib/dataService';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { buildFinanceMetrics, FinancePeriod, FinancialEvent } from '../lib/financeMetrics';

interface ContasPagarProps {}

type PeriodPreset = 'month' | 'next30' | 'quarter' | 'year';
type StatusFilter = 'all' | 'overdue' | 'due_soon' | 'paid' | 'paused';

interface PayableOccurrence {
  id: string;
  expense: RecurringExpense;
  dueDate: string;
  amount: number;
  state: 'paid' | 'overdue' | 'due_soon' | 'upcoming' | 'paused';
  daysFromToday: number;
}

const CATEGORIES = [
  { value: 'rent', label: 'Aluguel', tone: 'blue' },
  { value: 'utilities', label: 'Água/Energia', tone: 'amber' },
  { value: 'subscriptions', label: 'Assinaturas/Sessões', tone: 'violet' },
  { value: 'taxes', label: 'Impostos', tone: 'red' },
  { value: 'insurance', label: 'Seguros', tone: 'teal' },
  { value: 'salaries', label: 'Salários', tone: 'green' },
  { value: 'other', label: 'Outros', tone: 'muted' },
];

const recurrenceOptions = [
  { value: 'monthly', label: 'Mensal' },
  { value: 'quarterly', label: 'Trimestral' },
  { value: 'annual', label: 'Anual' },
];

const periodOptions = [
  { value: 'month', label: 'Mês atual' },
  { value: 'next30', label: 'Próx. 30 dias' },
  { value: 'quarter', label: 'Trimestre' },
  { value: 'year', label: 'Ano' },
];

const statusOptions = [
  { value: 'all', label: 'Todos' },
  { value: 'overdue', label: 'Vencidos' },
  { value: 'due_soon', label: 'Próximos' },
  { value: 'paid', label: 'Pagos' },
  { value: 'paused', label: 'Pausados' },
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
  subscription: 'Assinatura',
  transaction: 'Manual',
};

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const formatCurrency = (value: number) => currency.format(value || 0);

const toDateKey = (date: Date) => date.toISOString().slice(0, 10);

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

const addMonths = (date: Date, months: number) => {
  const copy = new Date(date);
  copy.setMonth(copy.getMonth() + months);
  return copy;
};

const daysBetween = (from: Date, to: Date) => {
  const fromDay = new Date(from);
  const toDay = new Date(to);
  fromDay.setHours(0, 0, 0, 0);
  toDay.setHours(0, 0, 0, 0);
  return Math.ceil((toDay.getTime() - fromDay.getTime()) / (24 * 60 * 60 * 1000));
};

const categoryInfo = (category: string) => CATEGORIES.find(item => item.value === category) || CATEGORIES[CATEGORIES.length - 1];

const recurrenceLabel = (recurrence: string) => recurrenceOptions.find(item => item.value === recurrence)?.label || recurrence;

const recurrenceMatches = (expense: RecurringExpense, date: Date) => {
  const anchor = expense.createdAt ? new Date(expense.createdAt) : date;
  const monthDiff = (date.getFullYear() - anchor.getFullYear()) * 12 + (date.getMonth() - anchor.getMonth());
  if (expense.recurrence === 'monthly') return true;
  if (expense.recurrence === 'quarterly') return monthDiff % 3 === 0;
  if (expense.recurrence === 'annual') return date.getMonth() === anchor.getMonth();
  return true;
};

const isPaidInMonth = (expense: RecurringExpense, date: Date) => {
  if (!expense.lastPaidAt) return false;
  const paid = new Date(expense.lastPaidAt);
  return paid.getMonth() === date.getMonth() && paid.getFullYear() === date.getFullYear();
};

const buildOccurrences = (expenses: RecurringExpense[], period: FinancePeriod): PayableOccurrence[] => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const occurrences: PayableOccurrence[] = [];

  expenses.forEach(expense => {
    if (expense.status === 'cancelled' || expense.status === 'inactive') return;
    const dueDay = Math.min(Math.max(expense.dueDay || 1, 1), 28);
    let cursor = new Date(period.start.getFullYear(), period.start.getMonth(), dueDay);

    while (cursor <= period.end) {
      if (recurrenceMatches(expense, cursor)) {
        const paid = isPaidInMonth(expense, cursor);
        const daysFromToday = daysBetween(today, cursor);
        const state: PayableOccurrence['state'] =
          expense.status === 'paused' ? 'paused' :
            paid ? 'paid' :
              daysFromToday < 0 ? 'overdue' :
                daysFromToday <= 7 ? 'due_soon' : 'upcoming';

        occurrences.push({
          id: `${expense.id}-${toDateKey(cursor)}`,
          expense,
          dueDate: toDateKey(cursor),
          amount: expense.amount,
          state,
          daysFromToday,
        });
      }

      cursor = addMonths(cursor, 1);
    }
  });

  return occurrences.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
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

const Badge: React.FC<{ children: React.ReactNode; tone?: 'green' | 'amber' | 'red' | 'blue' | 'violet' | 'teal' | 'muted' }> = ({ children, tone = 'muted' }) => {
  const tones = {
    amber: 'border-primary/35 bg-primary/10 text-primary',
    blue: 'border-blue-500/30 bg-blue-500/10 text-blue-400',
    green: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    muted: 'border-border bg-muted/20 text-muted-foreground',
    red: 'border-red-500/30 bg-red-500/10 text-red-400',
    teal: 'border-teal-500/30 bg-teal-500/10 text-teal-400',
    violet: 'border-violet-500/30 bg-violet-500/10 text-violet-400',
  };

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${tones[tone]}`}>
      {children}
    </span>
  );
};

const MeasuredChartFrame: React.FC<{
  height: number;
  children: (size: { width: number; height: number }) => React.ReactNode;
}> = ({ height, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      if (!ref.current) return;
      setWidth(Math.max(0, Math.floor(ref.current.getBoundingClientRect().width)));
    };
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    scheduleUpdate();
    const observer = new ResizeObserver(scheduleUpdate);
    if (ref.current) observer.observe(ref.current);
    window.addEventListener('resize', scheduleUpdate);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, []);

  return (
    <div ref={ref} className="w-full min-w-[1px]" style={{ height }}>
      {width > 0 ? children({ width, height }) : null}
    </div>
  );
};

export const ContasPagar: React.FC<ContasPagarProps> = () => {
  const {
    recurringExpenses,
    bankAccounts,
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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<RecurringExpense | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    amount: '',
    category: 'other',
    dueDay: '1',
    recurrence: 'monthly',
    notes: '',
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

  const occurrences = useMemo(() => buildOccurrences(recurringExpenses, period), [recurringExpenses, period]);
  const activeExpenses = recurringExpenses.filter(expense => expense.status !== 'paused' && expense.status !== 'inactive' && expense.status !== 'cancelled');
  const liquidBalance = bankAccounts
    .filter(account => !account.archived && account.type !== 'CreditCard')
    .reduce((sum, account) => sum + account.balance, 0);

  const totalObligations = occurrences
    .filter(item => item.state !== 'paused')
    .reduce((sum, item) => sum + item.amount, 0);
  const paidAmount = occurrences
    .filter(item => item.state === 'paid')
    .reduce((sum, item) => sum + item.amount, 0);
  const overdueAmount = occurrences
    .filter(item => item.state === 'overdue')
    .reduce((sum, item) => sum + item.amount, 0);
  const dueSoonAmount = occurrences
    .filter(item => item.state === 'due_soon')
    .reduce((sum, item) => sum + item.amount, 0);
  const openAmount = occurrences
    .filter(item => !['paid', 'paused'].includes(item.state))
    .reduce((sum, item) => sum + item.amount, 0);
  const coverage = openAmount > 0 ? (liquidBalance / openAmount) * 100 : 100;
  const forecastOutflow = metrics.totals.realizedDeductions + metrics.totals.forecastDeductions;
  const projectedNetAfterPayables = metrics.totals.realizedRevenue + metrics.totals.forecastRevenue - forecastOutflow;
  const isLoading = loading || billingLoading;

  const categoryData = useMemo(() => {
    const groups = new Map<string, number>();
    occurrences
      .filter(item => item.state !== 'paused')
      .forEach(item => groups.set(item.expense.category, (groups.get(item.expense.category) || 0) + item.amount));

    return Array.from(groups.entries())
      .map(([category, amount]) => ({
        category,
        label: categoryInfo(category).label,
        tone: categoryInfo(category).tone,
        amount,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [occurrences]);

  const agingData = useMemo(() => [
    { label: 'Vencido', amount: overdueAmount },
    { label: '7 dias', amount: dueSoonAmount },
    { label: 'Aberto', amount: occurrences.filter(item => item.state === 'upcoming').reduce((sum, item) => sum + item.amount, 0) },
    { label: 'Pago', amount: paidAmount },
  ], [dueSoonAmount, occurrences, overdueAmount, paidAmount]);

  const payableEvents = useMemo(() => {
    return metrics.events
      .filter(event => event.direction === 'outflow')
      .filter(event => event.status !== 'cancelled')
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);
  }, [metrics.events]);

  const filteredOccurrences = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return occurrences.filter(item => {
      const matchesStatus = statusFilter === 'all' || item.state === statusFilter;
      const matchesCategory = categoryFilter === 'all' || item.expense.category === categoryFilter;
      const matchesSearch = !normalizedSearch ||
        item.expense.name.toLowerCase().includes(normalizedSearch) ||
        (item.expense.description || '').toLowerCase().includes(normalizedSearch) ||
        categoryInfo(item.expense.category).label.toLowerCase().includes(normalizedSearch);
      return matchesStatus && matchesCategory && matchesSearch;
    });
  }, [categoryFilter, occurrences, searchTerm, statusFilter]);

  const aiInsights = useMemo(() => {
    const insights: Array<{ title: string; description: string; tone: 'green' | 'amber' | 'red' | 'blue'; icon: React.ElementType }> = [];

    if (overdueAmount > 0) {
      insights.push({
        title: 'Prioridade em vencidos',
        description: `${formatCurrency(overdueAmount)} já passou do vencimento. Trate antes de novas despesas para reduzir risco operacional.`,
        tone: 'red',
        icon: ShieldAlert,
      });
    }

    if (dueSoonAmount > 0) {
      insights.push({
        title: 'Janela crítica de 7 dias',
        description: `${formatCurrency(dueSoonAmount)} vence nos próximos 7 dias. Antecipe caixa ou reagende pagamentos não críticos.`,
        tone: 'amber',
        icon: CalendarClock,
      });
    }

    if (coverage < 100) {
      insights.push({
        title: 'Cobertura insuficiente',
        description: `O caixa cobre ${coverage.toFixed(0)}% das contas abertas do período. A tela de Contas Bancárias pode indicar de onde virá o reforço.`,
        tone: 'red',
        icon: Wallet,
      });
    } else {
      insights.push({
        title: 'Cobertura saudável',
        description: `O caixa cobre ${coverage.toFixed(0)}% das contas abertas. Mantenha atenção nos vencimentos próximos para preservar a previsibilidade.`,
        tone: 'green',
        icon: CheckCircle2,
      });
    }

    if (categoryData[0]?.amount > totalObligations * 0.45 && totalObligations > 0) {
      insights.push({
        title: 'Concentração de categoria',
        description: `${categoryData[0].label} concentra ${((categoryData[0].amount / totalObligations) * 100).toFixed(0)}% das obrigações do período.`,
        tone: 'blue',
        icon: BarChart3,
      });
    }

    if (insights.length < 4 && activeExpenses.length === 0) {
      insights.push({
        title: 'Sem contas ativas',
        description: 'Cadastre despesas recorrentes para projetar obrigações, alertas e necessidade de caixa.',
        tone: 'blue',
        icon: Sparkles,
      });
    }

    return insights.slice(0, 4);
  }, [activeExpenses.length, categoryData, coverage, dueSoonAmount, overdueAmount, totalObligations]);

  const isFormValid = useMemo(() => {
    return formData.name.trim() !== '' && Number(formData.amount) > 0;
  }, [formData.amount, formData.name]);

  const openModal = (expense?: RecurringExpense) => {
    if (expense) {
      setEditingExpense(expense);
      setFormData({
        name: expense.name,
        description: expense.description || '',
        amount: String(expense.amount),
        category: expense.category || 'other',
        dueDay: String(expense.dueDay || 1),
        recurrence: expense.recurrence || 'monthly',
        notes: expense.notes || '',
      });
    } else {
      setEditingExpense(null);
      setFormData({
        name: '',
        description: '',
        amount: '',
        category: 'other',
        dueDay: '1',
        recurrence: 'monthly',
        notes: '',
      });
    }
    setIsModalOpen(true);
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isFormValid) return;

    const now = new Date().toISOString();
    const dbData = {
      name: formData.name.trim(),
      description: formData.description.trim() || null,
      amount: Number(formData.amount) || 0,
      category: formData.category,
      dueDay: Math.min(Math.max(Number(formData.dueDay) || 1, 1), 31),
      recurrence: formData.recurrence,
      status: editingExpense?.status || 'active',
      notes: formData.notes.trim() || null,
      updatedAt: now,
    };

    try {
      if (editingExpense) {
        const { error } = await supabase.from('recurring_expenses').update(dbData).eq('id', editingExpense.id);
        if (error) throw error;
        toast.success('Conta atualizada');
      } else {
        const { error } = await supabase.from('recurring_expenses').insert({ ...dbData, createdAt: now });
        if (error) throw error;
        toast.success('Conta criada');
      }
      setIsModalOpen(false);
      refresh();
    } catch (error: any) {
      toast.error('Erro ao salvar', error.message || 'Erro desconhecido');
    }
  };

  const handleDelete = async (expense: RecurringExpense) => {
    const ok = await confirm({
      title: 'Excluir conta a pagar',
      message: `Tem certeza que deseja excluir "${expense.name}"?`,
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
    });

    if (!ok) return;

    const { error } = await supabase.from('recurring_expenses').delete().eq('id', expense.id);
    if (error) {
      toast.error('Erro ao excluir', error.message);
      return;
    }
    toast.success('Conta excluída');
    refresh();
  };

  const handleMarkPaid = async (expense: RecurringExpense) => {
    const now = new Date().toISOString();
    const { error } = await supabase.from('recurring_expenses').update({
      lastPaidAt: now,
      lastPaidAmount: expense.amount,
      updatedAt: now,
    }).eq('id', expense.id);

    if (error) {
      toast.error('Erro ao marcar como paga', error.message);
      return;
    }

    toast.success('Conta marcada como paga', expense.name);
    refresh();
  };

  const handleToggleStatus = async (expense: RecurringExpense) => {
    const newStatus = expense.status === 'paused' ? 'active' : 'paused';
    const { error } = await supabase.from('recurring_expenses').update({
      status: newStatus,
      updatedAt: new Date().toISOString(),
    }).eq('id', expense.id);

    if (error) {
      toast.error('Erro ao alterar status', error.message);
      return;
    }

    toast.success(newStatus === 'paused' ? 'Conta pausada' : 'Conta reativada');
    refresh();
  };

  const kpis = [
    {
      label: 'A pagar',
      value: openAmount,
      detail: `${filteredOccurrences.filter(item => !['paid', 'paused'].includes(item.state)).length} obrigações abertas`,
      icon: ReceiptText,
      tone: 'text-red-400',
    },
    {
      label: 'Vencido',
      value: overdueAmount,
      detail: 'exige ação imediata',
      icon: ShieldAlert,
      tone: overdueAmount > 0 ? 'text-red-400' : 'text-emerald-400',
    },
    {
      label: 'Próximos 7 dias',
      value: dueSoonAmount,
      detail: 'janela crítica de caixa',
      icon: CalendarClock,
      tone: 'text-primary',
    },
    {
      label: 'Pago no período',
      value: paidAmount,
      detail: 'registrado por baixa manual',
      icon: CheckCircle2,
      tone: 'text-emerald-400',
    },
  ];

  return (
    <div className="relative space-y-5 pb-10">
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingExpense ? 'Editar conta a pagar' : 'Nova conta a pagar'}
        description="Cadastre uma obrigação recorrente para alimentar vencimentos, previsões e alertas de caixa."
        icon={<ReceiptText size={18} className="text-primary" />}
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
              form="payable-form"
              disabled={!isFormValid}
              className="h-10 rounded-full bg-primary px-5 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {editingExpense ? 'Salvar alterações' : 'Criar conta'}
            </button>
          </>
        )}
      >
        <form id="payable-form" onSubmit={handleSave} className="space-y-5">
          <div className="rounded-lg border border-border bg-muted/20 p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-foreground">{formData.name || 'Conta recorrente'}</p>
                <p className="text-xs text-muted-foreground">{categoryInfo(formData.category).label} • {recurrenceLabel(formData.recurrence)}</p>
              </div>
              <Badge tone={categoryInfo(formData.category).tone as any}>{categoryInfo(formData.category).label}</Badge>
            </div>
            <p className="text-xs font-semibold text-muted-foreground">Valor previsto</p>
            <p className="mt-1 text-2xl font-bold text-foreground">{formatCurrency(Number(formData.amount) || 0)}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Nome da conta</label>
              <input
                type="text"
                value={formData.name}
                onChange={event => setFormData(prev => ({ ...prev, name: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Ex: Aluguel, energia, sistema de gestão..."
                required
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Descrição</label>
              <input
                type="text"
                value={formData.description}
                onChange={event => setFormData(prev => ({ ...prev, description: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Contrato, fornecedor ou observação curta"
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
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Dia do vencimento</label>
              <input
                type="number"
                min="1"
                max="31"
                value={formData.dueDay}
                onChange={event => setFormData(prev => ({ ...prev, dueDay: event.target.value }))}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Categoria</label>
              <CustomDropdown
                value={formData.category}
                onChange={value => setFormData(prev => ({ ...prev, category: value }))}
                options={CATEGORIES.map(category => ({ value: category.value, label: category.label }))}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Recorrência</label>
              <CustomDropdown
                value={formData.recurrence}
                onChange={value => setFormData(prev => ({ ...prev, recurrence: value }))}
                options={recurrenceOptions}
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">Observações</label>
              <textarea
                rows={3}
                value={formData.notes}
                onChange={event => setFormData(prev => ({ ...prev, notes: event.target.value }))}
                className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50"
                placeholder="Condições, contrato, responsável, instruções de pagamento..."
              />
            </div>
          </div>
        </form>
      </Modal>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contas a Pagar</h1>
          <p className="text-sm text-muted-foreground">Obrigações, vencimentos, risco e previsão de caixa das despesas.</p>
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
            onClick={() => openModal()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90"
          >
            <Plus size={16} />
            Nova conta
          </button>
        </div>
      </div>

      <section className="finance-cinematic-card overflow-hidden rounded-lg border border-border bg-card">
        <div className="relative grid gap-5 p-5 lg:grid-cols-[1.1fr_0.9fr] lg:p-6">
          <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_15%_15%,rgba(239,68,68,0.13),transparent_28%),radial-gradient(circle_at_85%_0%,rgba(245,158,11,0.12),transparent_30%)]" />
          <div className="relative">
            <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-primary">
              <Sparkles size={15} />
              Assistente IA de obrigações
            </div>
            <AnimatedAmount value={openAmount} className="block text-3xl font-bold tracking-normal text-foreground" />
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Total aberto no período, cruzando recorrências, baixas manuais, caixa disponível e impacto projetado no Financeiro.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Badge tone={overdueAmount > 0 ? 'red' : 'green'}><ShieldAlert size={12} /> Vencido {formatCurrency(overdueAmount)}</Badge>
              <Badge tone={dueSoonAmount > 0 ? 'amber' : 'green'}><CalendarClock size={12} /> 7 dias {formatCurrency(dueSoonAmount)}</Badge>
              <Badge tone={coverage >= 100 ? 'green' : 'red'}><Wallet size={12} /> Cobertura {coverage.toFixed(0)}%</Badge>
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
            Atualizando contas a pagar e previsões financeiras...
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1.45fr_0.9fr]">
        <div className="rounded-lg border border-border bg-card p-4 finance-reveal">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <BarChart3 size={16} className="text-primary" />
                Saídas previstas
              </h2>
              <p className="text-xs text-muted-foreground">Deduções realizadas e previstas por data.</p>
            </div>
            <Badge tone={projectedNetAfterPayables >= 0 ? 'green' : 'red'}>Resultado {formatCurrency(projectedNetAfterPayables)}</Badge>
          </div>
          <MeasuredChartFrame height={288}>
            {({ width, height }) => (
              <AreaChart width={width} height={height} data={metrics.chartData} margin={{ top: 10, right: 12, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="payablesOutflow" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.26} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="payablesRealized" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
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
                <Area type="monotone" dataKey="forecastOutflow" name="Saída prevista" stroke="#ef4444" fill="url(#payablesOutflow)" strokeWidth={3} animationDuration={900} />
                <Area type="monotone" dataKey="realizedOutflow" name="Saída realizada" stroke="#f59e0b" fill="url(#payablesRealized)" strokeWidth={2} animationDuration={900} />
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
              <AlertTriangle size={16} className="text-primary" />
              Aging de contas
            </h2>
            <MeasuredChartFrame height={208}>
              {({ width, height }) => (
                <BarChart width={width} height={height} data={agingData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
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
                  <Bar dataKey="amount" fill="#ef4444" radius={[8, 8, 0, 0]} animationDuration={800} />
                </BarChart>
              )}
            </MeasuredChartFrame>
          </div>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <section className="rounded-lg border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border p-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Agenda de pagamentos</h2>
              <p className="text-xs text-muted-foreground">{filteredOccurrences.length} de {occurrences.length} vencimentos exibidos</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={event => setSearchTerm(event.target.value)}
                  className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm font-semibold text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/50 sm:w-52"
                  placeholder="Buscar conta..."
                />
              </div>
              <CustomDropdown
                value={statusFilter}
                onChange={value => setStatusFilter(value as StatusFilter)}
                options={statusOptions}
                className="w-full sm:w-40 [&>button]:rounded-full"
              />
              <CustomDropdown
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[
                  { value: 'all', label: 'Categorias' },
                  ...CATEGORIES.map(category => ({ value: category.value, label: category.label })),
                ]}
                className="w-full sm:w-44 [&>button]:rounded-full"
              />
            </div>
          </div>

          <div className="divide-y divide-border">
            {filteredOccurrences.map(item => {
              const expense = item.expense;
              const category = categoryInfo(expense.category);
              const stateTone =
                item.state === 'paid' ? 'green' :
                  item.state === 'overdue' ? 'red' :
                    item.state === 'due_soon' ? 'amber' :
                      item.state === 'paused' ? 'muted' : 'blue';
              const stateLabel =
                item.state === 'paid' ? 'Paga' :
                  item.state === 'overdue' ? 'Vencida' :
                    item.state === 'due_soon' ? 'Próxima' :
                      item.state === 'paused' ? 'Pausada' : 'Prevista';

              return (
                <article key={item.id} className="p-4 transition-colors hover:bg-muted/20">
                  <div className="flex flex-col gap-4 md:flex-row md:items-center">
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-foreground">{expense.name}</h3>
                        <Badge tone={category.tone as any}>{category.label}</Badge>
                        <Badge tone={stateTone as any}>{stateLabel}</Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                        <span>Vence em {formatDate(item.dueDate)}</span>
                        <span>•</span>
                        <span>{recurrenceLabel(expense.recurrence)}</span>
                        {expense.description && (
                          <>
                            <span>•</span>
                            <span className="truncate">{expense.description}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 md:justify-end">
                      <div className="text-left md:text-right">
                        <p className="text-base font-bold text-foreground">{formatCurrency(item.amount)}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.daysFromToday < 0 ? `${Math.abs(item.daysFromToday)} dias em atraso` : item.daysFromToday === 0 ? 'vence hoje' : `${item.daysFromToday} dias`}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {item.state !== 'paid' && expense.status !== 'paused' && (
                          <button
                            onClick={() => handleMarkPaid(expense)}
                            title="Marcar como paga"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-emerald-400 transition-colors hover:bg-emerald-500/10"
                          >
                            <Check size={14} />
                          </button>
                        )}
                        <button
                          onClick={() => handleToggleStatus(expense)}
                          title={expense.status === 'paused' ? 'Reativar' : 'Pausar'}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {expense.status === 'paused' ? <Clock size={14} /> : <Pause size={14} />}
                        </button>
                        <button
                          onClick={() => openModal(expense)}
                          title="Editar"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => handleDelete(expense)}
                          title="Excluir"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-400"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}

            {filteredOccurrences.length === 0 && (
              <div className="flex min-h-56 flex-col items-center justify-center gap-3 p-6 text-center">
                <FileSpreadsheet className="h-9 w-9 text-muted-foreground/45" />
                <div>
                  <p className="text-sm font-bold text-foreground">Nenhuma conta encontrada</p>
                  <p className="mt-1 text-xs text-muted-foreground">Ajuste os filtros ou cadastre uma nova conta a pagar.</p>
                </div>
                <button
                  onClick={() => openModal()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90"
                >
                  <Plus size={16} />
                  Nova conta
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="space-y-5">
          <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-foreground">
              <TrendingDown size={16} className="text-primary" />
              Concentração por categoria
            </h2>
            <div className="space-y-3">
              {categoryData.slice(0, 6).map(category => {
                const percent = totalObligations > 0 ? (category.amount / totalObligations) * 100 : 0;
                return (
                  <div key={category.category}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-xs font-semibold">
                      <span className="text-foreground">{category.label}</span>
                      <span className="text-muted-foreground">{formatCurrency(category.amount)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="finance-bar-fill h-full rounded-full bg-primary" style={{ width: `${Math.min(percent, 100)}%` }} />
                    </div>
                  </div>
                );
              })}
              {categoryData.length === 0 && (
                <p className="rounded-lg border border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">Sem categorias no período.</p>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card">
            <div className="border-b border-border p-4">
              <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                <ArrowDownRight size={16} className="text-primary" />
                Próximas saídas
              </h2>
              <p className="text-xs text-muted-foreground">Eventos de saída do motor financeiro unificado.</p>
            </div>
            <div className="divide-y divide-border">
              {payableEvents.map(event => (
                <div key={event.id} className="p-4 transition-colors hover:bg-muted/20">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-foreground">{event.label}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{event.detail || event.category}</p>
                    </div>
                    <p className="shrink-0 text-right text-sm font-bold text-red-400">- {formatCurrency(event.amount)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="amber">{eventSourceLabels[event.source]}</Badge>
                    <Badge tone={event.status === 'realized' ? 'green' : event.status === 'overdue' ? 'red' : 'blue'}>
                      {event.status === 'realized' ? 'Realizado' : event.status === 'overdue' ? 'Atrasado' : 'Previsto'}
                    </Badge>
                    <span className="text-xs font-semibold text-muted-foreground">{formatDate(event.date)}</span>
                  </div>
                </div>
              ))}

              {payableEvents.length === 0 && (
                <div className="flex min-h-40 flex-col items-center justify-center gap-2 p-6 text-center">
                  <ReceiptText className="h-8 w-8 text-muted-foreground/45" />
                  <p className="text-sm font-bold text-foreground">Sem saídas no período</p>
                  <p className="text-xs text-muted-foreground">Despesas recorrentes, folha e lançamentos alimentam esta lista.</p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
