import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DollarSign, Users, User, AlertCircle, Clock, Cake, Calendar,
  ChevronRight, TrendingDown, TrendingUp, BarChart3,
  Zap, UserPlus, Receipt, PenTool, ShoppingBag,
  Package, ClipboardList, CalendarCheck,
  AlertTriangle, Wallet, Target, ArrowUpRight, ArrowDownRight,
  Cloud, Sun, MapPin, Thermometer, ChevronLeft
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { StatCard } from '../components/StatCard';
import { formatCurrency } from '../utils';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { useSelectedUnit } from '../context/UnitContext';
import { getTattooProjects } from '../lib/dataService';
import { TattooProject, TeamMember } from '../types';
import { CustomDropdown } from '../components/CustomDropdown';
import { getWeatherData } from '../lib/weatherService';

interface DashboardProps {
  currentUser?: TeamMember | null;
}

type PeriodFilter = 'today' | '7d' | 'month' | '30d';

const PERIOD_OPTIONS: { key: PeriodFilter; label: string }[] = [
  { key: 'today', label: 'Hoje' },
  { key: '7d', label: '7 dias' },
  { key: 'month', label: 'Este mês' },
  { key: '30d', label: '30 dias' },
];

const activeProjectStatuses = new Set(['draft', 'quoted', 'approved', 'in_progress', 'paused']);

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const updateSize = () => {
      const rect = element.getBoundingClientRect();
      setSize({
        width: Math.max(0, Math.floor(rect.width)),
        height: Math.max(0, Math.floor(rect.height)),
      });
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, size] as const;
}

export const Dashboard: React.FC<DashboardProps> = ({ currentUser: userProp }) => {
  const navigate = useNavigate();
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const currentMonthName = now.toLocaleDateString('pt-BR', { month: 'long' });
  const todayStr = now.toISOString().split('T')[0];

  // ===== DATA FROM CENTRALIZED CONTEXT =====
  const {
    bankAccounts, permissions, loading,
    recurringExpenses, refresh,
  } = useAppData();

  // Unit-filtered data
  const {
    filteredClients: clients, filteredTransactions: transactions,
    filteredCalendarEvents: events, filteredMembers: members,
    filteredComandas: comandas, filteredProducts: products,
    selectedUnitId,
  } = useFilteredData();

  const isUnitFiltering = selectedUnitId !== 'all';

  // Refresh data on Dashboard mount
  useEffect(() => { refresh(true); }, []);

  // ===== Tattoo projects =====
  const [tattooProjects, setTattooProjects] = useState<TattooProject[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const projects = await getTattooProjects();
        if (alive) setTattooProjects(projects);
      } catch { /* silent */ }
    })();
    return () => { alive = false; };
  }, []);

  // ===== LIVE CLOCK =====
  const [clockTime, setClockTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setClockTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // ===== WEATHER =====
  const [weather, setWeather] = useState<{ temperature: number; description: string; icon: string; cityName: string } | null>(null);
  useEffect(() => {
    getWeatherData().then(w => { if (w) setWeather(w); }).catch(() => { });
  }, []);

  // Current User
  const currentUser = useMemo(() => {
    if (userProp) return userProp;
    const userData = localStorage.getItem('erp_current_user');
    if (userData) {
      try { return JSON.parse(userData) as TeamMember; } catch { return null; }
    }
    return null;
  }, [userProp]);

  const { isAdminOrManager } = usePermissions(currentUser, permissions);
  const [cashFlowChartRef, cashFlowChartSize] = useElementSize<HTMLDivElement>();

  // ===== FILTERS =====
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [insightsTab, setInsightsTab] = useState<'projetos' | 'avulsos'>('projetos');

  // Active professionals for performance (exclude Admin/Manager — they don't perform services)
  const activeProfessionals = useMemo(() =>
    members.filter(m => m.status === 'Active' && m.role !== 'Admin' && m.role !== 'Manager'),
    [members]);

  // Date range helper — month-based, with optional day filter
  const dateRange = useMemo(() => {
    const n = new Date();
    let from: Date;
    let to: Date;
    if (selectedDay !== null) {
      from = new Date(selectedYear, selectedMonth, selectedDay);
      to = new Date(selectedYear, selectedMonth, selectedDay, 23, 59, 59, 999);
    } else {
      from = new Date(selectedYear, selectedMonth, 1);
      to = new Date(selectedYear, selectedMonth + 1, 0, 23, 59, 59, 999);
    }
    return { from, to, now: n };
  }, [selectedMonth, selectedYear, selectedDay]);

  const inPeriod = (dateStr?: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    return d >= dateRange.from && d <= dateRange.to;
  };

  // Previous period for % comparison (previous month)
  const prevRange = useMemo(() => {
    const prevMonth = selectedMonth === 0 ? 11 : selectedMonth - 1;
    const prevYear = selectedMonth === 0 ? selectedYear - 1 : selectedYear;
    const from = new Date(prevYear, prevMonth, 1);
    const to = new Date(prevYear, prevMonth + 1, 0, 23, 59, 59, 999);
    return { from, to };
  }, [selectedMonth, selectedYear]);

  const inPrevPeriod = (dateStr?: string) => {
    if (!dateStr) return false;
    const d = new Date(dateStr);
    return d >= prevRange.from && d <= prevRange.to;
  };

  // comandas already filtered by unit via useFilteredData()

  // ===== 🏆 CAMADA 1: HERO KPIs =====

  // Faturamento (período)
  const periodRevenue = useMemo(() => {
    return comandas
      .filter(c => c.status === 'closed' && inPeriod(c.closedAt || c.openedAt))
      .reduce((acc, c) => acc + c.finalAmount, 0);
  }, [comandas, dateRange]);

  const prevPeriodRevenue = useMemo(() => {
    return comandas
      .filter(c => c.status === 'closed' && inPrevPeriod(c.closedAt || c.openedAt))
      .reduce((acc, c) => acc + c.finalAmount, 0);
  }, [comandas, prevRange]);

  const revenueChange = prevPeriodRevenue > 0
    ? ((periodRevenue - prevPeriodRevenue) / prevPeriodRevenue) * 100 : 0;

  // Atendimentos (período)
  const periodAtendimentos = useMemo(() => {
    return comandas
      .filter(c => ['closed', 'in_progress', 'open'].includes(c.status) && inPeriod(c.openedAt))
      .length;
  }, [comandas, dateRange]);

  const prevAtendimentos = useMemo(() => {
    return comandas
      .filter(c => ['closed', 'in_progress', 'open'].includes(c.status) && inPrevPeriod(c.openedAt))
      .length;
  }, [comandas, prevRange]);

  const atendimentosChange = prevAtendimentos > 0
    ? ((periodAtendimentos - prevAtendimentos) / prevAtendimentos) * 100 : 0;

  // Ticket Médio
  const periodClosedComandas = useMemo(() =>
    comandas.filter(c => c.status === 'closed' && inPeriod(c.closedAt || c.openedAt)),
    [comandas, dateRange]);

  const ticketMedio = periodClosedComandas.length > 0
    ? periodRevenue / periodClosedComandas.length : 0;

  const prevClosedComandas = useMemo(() =>
    comandas.filter(c => c.status === 'closed' && inPrevPeriod(c.closedAt || c.openedAt)),
    [comandas, prevRange]);

  const prevTicket = prevClosedComandas.length > 0
    ? prevPeriodRevenue / prevClosedComandas.length : 0;

  const ticketChange = prevTicket > 0 ? ((ticketMedio - prevTicket) / prevTicket) * 100 : 0;

  // Comandas Abertas (tempo real, sem filtro de período)
  const openComandas = useMemo(() =>
    comandas.filter(c => c.status === 'open' || c.status === 'in_progress').length,
    [comandas]);

  // ===== 📊 CAMADA 2: OPERACIONAIS =====

  // Novos Clientes
  const newClientsCount = useMemo(() =>
    clients.filter(c => {
      const dateField = c.lastVisit || (c as any).createdAt;
      return dateField && inPeriod(dateField);
    }).length,
    [clients, dateRange]);

  // Clientes em risco (ativos sem comanda no período)
  const atRiskClients = useMemo(() => {
    const clientsWithComanda = new Set(
      periodClosedComandas.map(c => c.clientId).filter(Boolean)
    );
    return clients.filter(c => c.status === 'Active' && !clientsWithComanda.has(c.id)).length;
  }, [clients, periodClosedComandas]);

  const unitProjects = useMemo(() =>
    isUnitFiltering ? tattooProjects.filter(project => project.unitId === selectedUnitId) : tattooProjects,
    [tattooProjects, selectedUnitId, isUnitFiltering]);

  const activeProjects = useMemo(() =>
    unitProjects.filter(project => activeProjectStatuses.has(project.status)),
    [unitProjects]);

  // Produtos com Estoque Baixo
  const lowStockProducts = useMemo(() =>
    products.filter(p => p.active && (p.stock ?? 0) <= (p.minStock ?? 5)),
    [products]);

  // ===== 💰 CAMADA 3: FINANCEIRO =====

  // Faturamento do Mês (comandas + transactions)
  const monthRevenue = useMemo(() => {
    const comandaRev = comandas
      .filter(c => c.status === 'closed' && c.closedAt && new Date(c.closedAt).getMonth() === currentMonth && new Date(c.closedAt).getFullYear() === currentYear)
      .reduce((acc, c) => acc + c.finalAmount, 0);
    const txRev = transactions
      .filter(t => {
        if (t.type !== 'income') return false;
        const d = new Date(t.date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
      })
      .reduce((acc, t) => acc + t.amount, 0);
    return comandaRev + txRev;
  }, [comandas, transactions, currentMonth, currentYear]);

  // Despesas do Mês
  const monthExpenses = useMemo(() =>
    transactions
      .filter(t => {
        if (t.type !== 'expense') return false;
        const d = new Date(t.date);
        return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
      })
      .reduce((acc, t) => acc + Math.abs(t.amount), 0),
    [transactions, currentMonth, currentYear]);

  const projectBalance = useMemo(() =>
    activeProjects.reduce((acc, project) => acc + Number(project.balanceAmount || 0), 0),
    [activeProjects]);

  // Contas Pendentes + Atrasadas
  const pendingAmount = useMemo(() =>
    transactions
      .filter(t => t.status === 'Pending' || t.status === 'Overdue')
      .reduce((acc, t) => acc + Math.abs(t.amount), 0),
    [transactions]);

  const overdueCount = useMemo(() =>
    transactions.filter(t => t.status === 'Overdue').length,
    [transactions]);

  // ===== 🔍 CAMADA 4: DETALHES =====

  // Cash Flow Chart (12 months)
  const chartData = useMemo(() => {
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    return months.map((name, index) => {
      const monthTx = transactions.filter(t => {
        const d = new Date(t.date);
        return d.getMonth() === index && d.getFullYear() === currentYear;
      });
      const receita = monthTx.filter(t => t.type === 'income').reduce((acc, t) => acc + t.amount, 0);
      const despesa = monthTx.filter(t => t.type === 'expense').reduce((acc, t) => acc + Math.abs(t.amount), 0);
      // Add comanda revenue for each month
      const monthComandaRev = comandas
        .filter(c => c.status === 'closed' && c.closedAt && new Date(c.closedAt).getMonth() === index && new Date(c.closedAt).getFullYear() === currentYear)
        .reduce((acc, c) => acc + c.finalAmount, 0);
      return { name, receita: (receita + monthComandaRev) / 1000, despesa: despesa / 1000 };
    });
  }, [transactions, comandas, currentYear]);

  // Próximos Agendamentos (strictly filtered by unit)
  const upcomingAppointments = useMemo(() => {
    // When filtering by unit, only show events that belong to this unit
    // For events without unitId, fall back to barberId matching unit members
    const memberIds = isUnitFiltering ? new Set(members.map(m => m.id)) : null;
    return events
      .filter(event => {
        const eventDate = new Date(event.year, event.month, event.date);
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (eventDate < today) return false;
        // Unit filter: if filtering, only show events for this unit
        if (isUnitFiltering && memberIds) {
          if (event.unitId) return event.unitId === selectedUnitId;
          // Fallback: match by technician belonging to this unit
          if (event.technicianId) return memberIds.has(event.technicianId);
          return false; // No unitId AND no barberId → skip
        }
        return true;
      })
      .sort((a, b) => {
        const dateA = new Date(a.year, a.month, a.date);
        const dateB = new Date(b.year, b.month, b.date);
        if (dateA.getTime() !== dateB.getTime()) return dateA.getTime() - dateB.getTime();
        return (a.startTime || '').localeCompare(b.startTime || '');
      })
      .slice(0, 5);
  }, [events, members, isUnitFiltering, selectedUnitId, now]);

  // Performance por profissional
  const professionalPerformance = useMemo(() => {
    const closed = periodClosedComandas;
    const perf = activeProfessionals.map(m => {
      const mc = closed.filter(c => c.technicianId === m.id);
      const revenue = mc.reduce((s, c) => s + c.finalAmount, 0);
      return { id: m.id, name: m.name, count: mc.length, revenue };
    }).sort((a, b) => b.revenue - a.revenue).slice(0, 5);
    return perf;
  }, [periodClosedComandas, activeProfessionals]);

  const maxProfessionalRevenue = professionalPerformance.length > 0 ? professionalPerformance[0].revenue : 1;

  // Upcoming Recurring Expenses
  const upcomingExpenses = useMemo(() => {
    const todayDate = now.getDate();
    return recurringExpenses
      .filter(e => {
        if (e.status !== 'active') return false;
        if (e.lastPaidAt) {
          const paid = new Date(e.lastPaidAt);
          if (paid.getMonth() === currentMonth && paid.getFullYear() === currentYear) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aOverdue = a.dueDay < todayDate ? 0 : 1;
        const bOverdue = b.dueDay < todayDate ? 0 : 1;
        if (aOverdue !== bOverdue) return aOverdue - bOverdue;
        return a.dueDay - b.dueDay;
      })
      .slice(0, 5);
  }, [recurringExpenses, currentMonth, currentYear, now]);

  // Birthdays
  const birthdays = useMemo(() => {
    const teamBirthdays = members
      .filter(m => m.birthday && new Date(m.birthday).getMonth() === currentMonth)
      .map(m => ({ id: m.id, name: m.name, company: 'Equipe', birthday: m.birthday!, isTeamMember: true }));
    const clientBirthdays = clients
      .filter(c => c.birthday && new Date(c.birthday).getMonth() === currentMonth)
      .map(c => ({ id: c.id, name: c.name, company: c.company || 'Cliente', birthday: c.birthday!, isTeamMember: false }));
    return [...teamBirthdays, ...clientBirthdays].sort((a, b) =>
      new Date(a.birthday).getDate() - new Date(b.birthday).getDate()
    );
  }, [members, clients, currentMonth]);

  // Total Bank Balance
  const totalBankBalance = useMemo(() =>
    bankAccounts.filter(a => !a.archived).reduce((acc, a) => acc + (a.balance || 0), 0),
    [bankAccounts]);

  // Quick Actions
  const quickActions = [
    { label: 'Nova Comanda', icon: ClipboardList, path: '/comanda', color: 'text-emerald-500 bg-emerald-500/10' },
    { label: 'Novo Cliente', icon: UserPlus, path: '/clients', color: 'text-blue-500 bg-blue-500/10' },
    { label: 'Agendar', icon: CalendarCheck, path: '/agenda', color: 'text-violet-500 bg-violet-500/10' },
    { label: 'Financeiro', icon: DollarSign, path: '/finance', color: 'text-amber-500 bg-amber-500/10', adminOnly: true },
  ].filter(a => !a.adminOnly || isAdminOrManager);

  // ===== RENDER =====
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  // Period label for headers
  const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const periodLabel = selectedDay !== null
    ? `${selectedDay}/${selectedMonth + 1}`
    : monthNames[selectedMonth];

  const handlePrevMonth = () => {
    setSelectedDay(null);
    if (selectedMonth === 0) { setSelectedMonth(11); setSelectedYear(y => y - 1); }
    else setSelectedMonth(m => m - 1);
  };
  const handleNextMonth = () => {
    setSelectedDay(null);
    if (selectedMonth === 11) { setSelectedMonth(0); setSelectedYear(y => y + 1); }
    else setSelectedMonth(m => m + 1);
  };

  return (
    <div className="pb-16 md:pb-0 animate-in fade-in duration-300">

      {/* Page Title + Month Selector */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Visão geral do seu negócio.</p>
        </div>
        <div className="flex h-10 w-full items-center justify-between gap-1 rounded-full border border-input bg-card px-1.5 sm:w-auto">
          <button onClick={handlePrevMonth} className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <ChevronLeft size={16} />
          </button>
          <span className="min-w-[132px] text-center text-sm font-semibold text-foreground">
            {monthNames[selectedMonth]} {selectedYear}
          </span>
          <button onClick={handleNextMonth} className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">

        <div className="xl:col-span-8 space-y-5">

          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
              <div className="min-w-0 p-4">
                <h2 className="text-base font-semibold text-foreground">
                  {currentUser
                    ? `Que bom ver você, ${currentUser.name.split(' ')[0]}!`
                    : 'Dashboard'}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pronto pra mais um dia produtivo?
                </p>
                <p className="mt-2 text-sm font-bold tabular-nums text-foreground">
                  Agora {clockTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
              {weather ? (
                <div className="dashboard-weather-panel flex min-h-[112px] flex-col items-end justify-center px-5 py-4 text-right">
                  <div className="relative z-10 flex items-center justify-end gap-3">
                    <span className="text-3xl">{weather.icon}</span>
                    <span className="text-4xl font-bold leading-none text-foreground">{weather.temperature}°C</span>
                  </div>
                  <p className="relative z-10 mt-1 text-sm capitalize text-muted-foreground">{weather.description}</p>
                  <p className="relative z-10 mt-1 flex items-center justify-end gap-1 text-xs text-muted-foreground">
                    <MapPin size={12} /> {weather.cityName}
                  </p>
                  <p className="relative z-10 mt-1 text-xs capitalize text-muted-foreground">
                    {clockTime.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                  </p>
                </div>
              ) : (
                <div className="dashboard-weather-panel flex min-h-[112px] items-center justify-end px-5 py-4 text-right text-sm capitalize text-muted-foreground">
                  {clockTime.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
              )}
            </div>
          </div>

          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard
              label="Faturamento"
              value={formatCurrency(periodRevenue)}
              trend={Math.abs(Math.round(revenueChange))}
              trendDirection={revenueChange >= 0 ? 'up' : 'down'}
              Icon={DollarSign}
              subtitle={prevPeriodRevenue > 0 ? `vs. ${formatCurrency(prevPeriodRevenue)} anterior` : undefined}
              variant="dashboard"
            />
            <StatCard
              label="Atendimentos"
              value={periodAtendimentos.toString()}
              trend={Math.abs(Math.round(atendimentosChange))}
              trendDirection={atendimentosChange >= 0 ? 'up' : 'down'}
              Icon={PenTool}
              color="text-violet-500"
              bgIconColor="bg-violet-500/10"
              subtitle={periodClosedComandas.length > 0 ? `${periodClosedComandas.length} finalizado${periodClosedComandas.length > 1 ? 's' : ''}` : undefined}
              variant="dashboard"
            />
            <StatCard
              label="Ticket Médio"
              value={formatCurrency(ticketMedio)}
              trend={Math.abs(Math.round(ticketChange))}
              trendDirection={ticketChange >= 0 ? 'up' : 'down'}
              Icon={TrendingUp}
              color="text-amber-500"
              bgIconColor="bg-amber-500/10"
              variant="dashboard"
            />
            <div className="dash-card flex min-h-[108px] h-full flex-col bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-muted-foreground">Comandas abertas</p>
                  <h3 className="mt-1 text-xl font-semibold leading-tight tracking-normal text-foreground">{openComandas}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">em atendimento agora</p>
                </div>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <ClipboardList size={19} className={openComandas > 0 ? 'text-emerald-500' : 'text-muted-foreground'} />
                </div>
              </div>
              {openComandas > 0 && (
                <button onClick={() => navigate('/comanda')} className="mt-auto flex items-center gap-1 pt-2.5 text-xs font-medium text-primary hover:underline">
                  Ver comandas <ChevronRight size={12} />
                </button>
              )}
            </div>
          </div>

          {/* ===== QUICK TASKS + MINI CALENDAR (Aniq style) ===== */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Quick Tasks */}
            <div className="dash-card min-h-[256px] bg-card p-4">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
                <Zap size={18} className="text-primary" /> Ações Rápidas
              </h2>
              <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {quickActions.map(action => (
                  <button key={action.label} onClick={() => navigate(action.path)}
                    className="group flex h-12 items-center gap-3 rounded-lg border border-border bg-muted/20 px-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5">
                    <action.icon size={17} className="shrink-0 text-primary" />
                    <span className="truncate text-sm font-semibold text-foreground transition-colors group-hover:text-primary">{action.label}</span>
                  </button>
                ))}
              </div>
              {/* Inline mini KPIs */}
              <div className="grid grid-cols-1 gap-2 border-t border-border pt-3 sm:grid-cols-2">
                <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/10 px-2.5">
                  <UserPlus size={14} className="text-blue-500" />
                  <span className="text-xs text-muted-foreground">Novos clientes</span>
                  <span className="ml-auto text-xs font-bold text-foreground">{newClientsCount}</span>
                </div>
                <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/10 px-2.5">
                  <AlertTriangle size={14} className={atRiskClients > 0 ? 'text-red-500' : 'text-muted-foreground'} />
                  <span className="text-xs text-muted-foreground">Em risco</span>
                  <span className={`ml-auto text-xs font-bold ${atRiskClients > 0 ? 'text-red-500' : 'text-foreground'}`}>{atRiskClients}</span>
                </div>
                <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/10 px-2.5">
                  <PenTool size={14} className="text-violet-500" />
                  <span className="text-xs text-muted-foreground">Projetos ativos</span>
                  <span className="ml-auto text-xs font-bold text-foreground">{activeProjects.length}</span>
                </div>
                <div className="flex h-9 items-center gap-2 rounded-md border border-border bg-muted/10 px-2.5">
                  <Package size={14} className={lowStockProducts.length > 0 ? 'text-amber-500' : 'text-muted-foreground'} />
                  <span className="text-xs text-muted-foreground">Estoque baixo</span>
                  <span className={`ml-auto text-xs font-bold ${lowStockProducts.length > 0 ? 'text-amber-500' : 'text-foreground'}`}>{lowStockProducts.length}</span>
                </div>
              </div>
            </div>

            {/* Mini Calendar — day filter synced with month selector */}
            <div className="dash-card bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Calendar size={16} className="text-primary" /> {monthNames[selectedMonth]}
                </h2>
                {selectedDay !== null && (
                  <button onClick={() => setSelectedDay(null)}
                    className="rounded-full border border-input px-2.5 py-1 text-[10px] font-semibold text-primary transition-colors hover:bg-primary/10">
                    Ver mês todo
                  </button>
                )}
              </div>
              {(() => {
                const calYear = selectedYear;
                const calMonth = selectedMonth;
                const firstDay = new Date(calYear, calMonth, 1).getDay();
                const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
                const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
                const todayDate = now.getDate();
                const isCurrentMonth = calMonth === now.getMonth() && calYear === now.getFullYear();
                const eventDays = new Set(
                  events
                    .filter(e => e.month === calMonth && e.year === calYear)
                    .map(e => e.date)
                );
                return (
                  <div>
                    <div className="mb-2 grid grid-cols-7 gap-1">
                      {dayNames.map(d => (
                        <div key={d} className="py-1 text-center text-[10px] font-semibold text-muted-foreground">{d}</div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {Array.from({ length: firstDay }).map((_, i) => <div key={`e${i}`} />)}
                      {Array.from({ length: daysInMonth }).map((_, i) => {
                        const day = i + 1;
                        const isSelected = selectedDay === day;
                        const isToday = isCurrentMonth && day === todayDate;
                        const hasEvent = eventDays.has(day);
                        const isWeekend = new Date(calYear, calMonth, day).getDay() === 0 || new Date(calYear, calMonth, day).getDay() === 6;
                        return (
                          <button key={day}
                            onClick={() => setSelectedDay(isSelected ? null : day)}
                            className={`relative rounded-lg py-1.5 text-center text-xs font-semibold transition-all ${isSelected
                              ? 'bg-primary text-white shadow-sm'
                              : isToday
                                ? 'bg-primary/10 text-primary ring-1 ring-primary/50 hover:bg-primary/15'
                                : isWeekend
                                  ? 'text-primary/70 hover:bg-muted/40'
                                  : 'text-foreground hover:bg-muted/40'
                              }`}>
                            {day}
                            {hasEvent && !isSelected && (
                              <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-primary" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* Cash Flow Chart */}
          {isAdminOrManager && (
            <div className="dash-card bg-card p-4 transition-colors sm:p-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-foreground">Fluxo de caixa - {currentYear}</h2>
                <button onClick={() => navigate('/relatorios')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  Relatórios <ChevronRight size={14} />
                </button>
              </div>
              <div ref={cashFlowChartRef} className="h-72 min-w-0 w-full">
                {cashFlowChartSize.width > 0 && cashFlowChartSize.height > 0 && (
                  <AreaChart width={cashFlowChartSize.width} height={cashFlowChartSize.height} data={chartData}>
                    <defs>
                      <linearGradient id="colorReceita" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#00bf62" stopOpacity={0.15} />
                        <stop offset="95%" stopColor="#00bf62" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="colorDespesa" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ef4444" stopOpacity={0.15} />
                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" opacity={0.6} />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} tickFormatter={v => `${v}k`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'hsl(var(--card))', borderRadius: '8px', border: '1px solid hsl(var(--border))', color: 'hsl(var(--foreground))' }}
                      itemStyle={{ color: 'hsl(var(--foreground))' }}
                      formatter={(value: number) => [`R$ ${(value * 1000).toLocaleString('pt-BR')}`, '']}
                    />
                    <Area type="monotone" dataKey="receita" stroke="#00bf62" strokeWidth={2} fillOpacity={1} fill="url(#colorReceita)" name="Receita" />
                    <Area type="monotone" dataKey="despesa" stroke="#ef4444" strokeWidth={2} fillOpacity={1} fill="url(#colorDespesa)" name="Despesa" />
                  </AreaChart>
                )}
              </div>
            </div>
          )}

          {/* Performance por profissional */}
          <div className="dash-card bg-card p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Target size={20} className="text-primary" /> Performance ({periodLabel})
              </h2>
              <button onClick={() => navigate('/relatorios')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Ver detalhado <ChevronRight size={14} />
              </button>
            </div>
            {professionalPerformance.length > 0 ? (
              <div className="space-y-3">
                {professionalPerformance.map((b, i) => (
                  <div key={b.id} className="flex items-center gap-3">
                    <div className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${i < 3 ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
                      {i + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-center mb-1">
                        <span className="truncate text-sm font-medium text-foreground">{b.name}</span>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-[10px] text-muted-foreground">{b.count} atend.</span>
                          <span className="text-sm font-bold text-emerald-500">{formatCurrency(b.revenue)}</span>
                        </div>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${(b.revenue / maxProfessionalRevenue) * 100}%` }} />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border bg-muted/10 py-8 text-center text-muted-foreground">
                <PenTool size={32} className="mx-auto mb-2 opacity-50" />
                <p className="text-sm">Nenhum atendimento finalizado no período.</p>
              </div>
            )}
          </div>
        </div>  {/* end left column xl:col-span-8 */}

        {/* ===== RIGHT COLUMN (4/12) ===== */}
        <div className="xl:col-span-4 space-y-6">

          {/* Insights Card (Aniq style — 3 concentric rings + toggle) */}
          {isAdminOrManager && (() => {
            const projectClientIds = new Set(
              activeProjects.map(project => project.clientId)
            );
            const closedInPeriod = comandas.filter(c => c.status === 'closed' && inPeriod(c.closedAt || c.openedAt));
            const projectComandas = closedInPeriod.filter(c => c.clientId && projectClientIds.has(c.clientId));
            const avulsoComandas = closedInPeriod.filter(c => !c.clientId || !projectClientIds.has(c.clientId));
            const totalRevenue = closedInPeriod.reduce((a, c) => a + c.finalAmount, 0);
            const totalCount = closedInPeriod.length;
            const totalTicket = totalCount > 0 ? totalRevenue / totalCount : 0;
            const isProjetos = insightsTab === 'projetos';
            const groupComandas = isProjetos ? projectComandas : avulsoComandas;
            const groupRevenue = groupComandas.reduce((a, c) => a + c.finalAmount, 0);
            const groupCount = groupComandas.length;
            const groupTicket = groupCount > 0 ? groupRevenue / groupCount : 0;
            const receitaPct = totalRevenue > 0 ? Math.round((groupRevenue / totalRevenue) * 100) : 0;
            const atendPct = totalCount > 0 ? Math.round((groupCount / totalCount) * 100) : 0;
            const ticketPct = totalTicket > 0 ? Math.min(Math.round((groupTicket / totalTicket) * 100), 100) : 0;
            const insightsAnimationKey = `${insightsTab}-${selectedMonth}-${selectedYear}-${selectedDay ?? 'month'}`;
            const RingEl = ({ pct, radius, gradientId, sw = 6 }: { pct: number; radius: number; gradientId: string; sw?: number }) => {
              const circ = 2 * Math.PI * radius;
              const off = circ - (pct / 100) * circ;
              return (
                <>
                  <circle cx="75" cy="75" r={radius} fill="none" stroke="currentColor" strokeWidth={sw}
                    className="text-muted/70" />
                  <circle key={`${gradientId}-${insightsAnimationKey}`} cx="75" cy="75" r={radius} fill="none" stroke={`url(#${gradientId})`} strokeWidth={sw}
                    strokeDasharray={circ} strokeDashoffset={off} strokeLinecap="round"
                    transform="rotate(-90 75 75)">
                    <animate
                      attributeName="stroke-dashoffset"
                      from={circ}
                      to={off}
                      dur="900ms"
                      begin="0s"
                      fill="freeze"
                      calcMode="spline"
                      keySplines="0.22 1 0.36 1"
                    />
                  </circle>
                </>
              );
            };
            return (
              <div className="dash-card flex min-h-[256px] flex-col bg-card p-4">
                <h2 className="mb-0.5 text-sm font-semibold text-foreground">Insights</h2>
                <p className="mb-3 text-[11px] text-muted-foreground">Análise de performance</p>
                {/* Toggle with sliding indicator */}
                <div className="relative mb-4 flex rounded-lg border border-input bg-muted/30 p-1">
                  <div className={`absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-md bg-primary transition-transform duration-300 ease-out ${insightsTab === 'avulsos' ? 'translate-x-[calc(100%+8px)]' : 'translate-x-0'}`} />
                  <button onClick={() => setInsightsTab('projetos')}
                    className={`relative z-10 flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors duration-200 ${insightsTab === 'projetos' ? 'text-white' : 'text-muted-foreground'}`}>
                    <PenTool size={12} /> Projetos
                  </button>
                  <button onClick={() => setInsightsTab('avulsos')}
                    className={`relative z-10 flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors duration-200 ${insightsTab === 'avulsos' ? 'text-white' : 'text-muted-foreground'}`}>
                    <Users size={12} /> Avulsos
                  </button>
                </div>
                {/* Rings + Metrics — rings animate via stroke transition */}
                <div className="flex items-center gap-3">
                  <div className="relative shrink-0">
                    <svg width="150" height="150" viewBox="0 0 150 150">
                      <defs>
                        <linearGradient id="insightsReceita" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#064e3b" />
                          <stop offset="48%" stopColor="#059669" />
                          <stop offset="100%" stopColor="#34d399" />
                        </linearGradient>
                        <linearGradient id="insightsAtendimentos" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#1e3a8a" />
                          <stop offset="50%" stopColor="#2563eb" />
                          <stop offset="100%" stopColor="#60a5fa" />
                        </linearGradient>
                        <linearGradient id="insightsTicket" x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0%" stopColor="#111827" />
                          <stop offset="52%" stopColor="#4b5563" />
                          <stop offset="100%" stopColor="#9ca3af" />
                        </linearGradient>
                      </defs>
                      <RingEl pct={receitaPct} radius={64} gradientId="insightsReceita" sw={7} />
                      <RingEl pct={atendPct} radius={49} gradientId="insightsAtendimentos" sw={6} />
                      <RingEl pct={ticketPct} radius={35} gradientId="insightsTicket" sw={5} />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-extrabold text-foreground">{receitaPct}%</span>
                      <span className="text-[8px] font-medium uppercase tracking-wider text-muted-foreground">receita</span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-3.5 min-w-0">
                    <div className="flex items-start gap-2">
                      <div className="p-1 bg-emerald-500/10 rounded shrink-0"><TrendingUp size={13} className="text-emerald-500" /></div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[11px] font-bold text-foreground">Receita</span>
                          <span className="text-[11px] font-extrabold text-emerald-500">{receitaPct}%</span>
                        </div>
                        <p className="truncate text-[9px] text-muted-foreground">do faturamento total</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <div className="p-1 bg-blue-500/10 rounded shrink-0"><CalendarCheck size={13} className="text-blue-500" /></div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[11px] font-bold text-foreground">Atendimentos</span>
                          <span className="text-[11px] font-extrabold text-blue-500">{atendPct}%</span>
                        </div>
                        <p className="truncate text-[9px] text-muted-foreground">das comandas no período</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <div className="shrink-0 rounded bg-muted p-1"><Target size={13} className="text-muted-foreground" /></div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[11px] font-bold text-foreground">Ticket médio</span>
                          <span className="text-[11px] font-extrabold text-muted-foreground">{ticketPct}%</span>
                        </div>
                        <p className="truncate text-[9px] text-muted-foreground">vs ticket geral</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Revenue Analytics (Aniq style) */}
          {isAdminOrManager && (() => {
            const serviceRev = comandas
              .filter(c => c.status === 'closed' && inPeriod(c.closedAt || c.openedAt))
              .reduce((acc, c) => {
                const sItems = (c.items || []).filter(i => i.type === 'service');
                return acc + sItems.reduce((s, i) => s + i.totalPrice, 0);
              }, 0);
            const productRev = comandas
              .filter(c => c.status === 'closed' && inPeriod(c.closedAt || c.openedAt))
              .reduce((acc, c) => {
                const pItems = (c.items || []).filter(i => i.type === 'product');
                return acc + pItems.reduce((s, i) => s + i.totalPrice, 0);
              }, 0);
            const projectRev = projectBalance;
            const maxRev = Math.max(serviceRev, productRev, projectRev, 1);
            const categories = [
              { label: 'Sessões', value: serviceRev, color: 'bg-primary' },
              { label: 'Produtos', value: productRev, color: 'bg-amber-500' },
              { label: 'Saldo projetos', value: projectRev, color: 'bg-violet-500' },
            ];
            const totalRev = serviceRev + productRev + projectRev;
            return (
              <div className="dash-card bg-card p-4">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Receita por categoria</h2>
                    <p className="text-xs text-muted-foreground">Distribuição no período</p>
                  </div>
                </div>
                <div className="mb-4 space-y-3">
                  {categories.map(cat => (
                    <div key={cat.label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-muted-foreground">{cat.label}</span>
                        <span className="font-bold text-foreground">{formatCurrency(cat.value)}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div className={`h-full ${cat.color} rounded-full transition-all duration-500`}
                          style={{ width: `${(cat.value / maxRev) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-auto grid grid-cols-3 gap-2 border-t border-border pt-3">
                  <div className="text-center">
                    <p className="text-sm font-bold text-foreground">{formatCurrency(totalRev)}</p>
                    <p className="text-[10px] text-muted-foreground">Receita total</p>
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-bold text-primary">{totalRev > 0 ? `${Math.round((serviceRev / totalRev) * 100)}%` : '0%'}</p>
                    <p className="text-[10px] text-muted-foreground">Sessões</p>
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-bold text-foreground">{activeProjects.length}</p>
                    <p className="text-[10px] text-muted-foreground">Projetos</p>
                  </div>
                </div>
              </div>
            );
          })()}
          <div className="dash-card bg-card p-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-foreground">Próximos agendamentos</h2>
              <button onClick={() => navigate('/agenda')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                Agenda <ChevronRight size={14} />
              </button>
            </div>
            <div className="space-y-3">
              {upcomingAppointments.length > 0 ? upcomingAppointments.map(event => {
                const eventDate = new Date(event.year, event.month, event.date);
                const isToday = eventDate.toDateString() === now.toDateString();
                return (
                  <div key={event.id} onClick={() => navigate('/agenda')}
                    className="flex cursor-pointer gap-3 rounded-lg border border-border bg-muted/10 p-3 transition-colors hover:border-primary/50 hover:bg-primary/5">
                    <div className={`flex min-w-[44px] flex-col items-center rounded-lg p-1.5 ${isToday ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
                      <span className="text-[9px] font-bold uppercase">{eventDate.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</span>
                      <span className="text-lg font-bold leading-none">{event.date}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="truncate text-sm font-semibold text-foreground">{event.title}</h4>
                      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                        <Clock size={12} />
                        {event.startTime} — {event.endTime}
                      </div>
                      {event.client && (
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Users size={10} /> {event.client}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }) : (
                <div className="rounded-lg border border-dashed border-border bg-muted/10 py-6 text-center">
                  <Calendar size={28} className="mx-auto mb-2 text-muted-foreground/60" />
                  <p className="text-xs text-muted-foreground">Nenhum agendamento futuro.</p>
                  <button onClick={() => navigate('/agenda')} className="mt-2 text-xs font-medium text-primary hover:underline">Agendar agora</button>
                </div>
              )}
            </div>
          </div>

          {/* Upcoming Bills */}
          {isAdminOrManager && (
            <div className="dash-card bg-card p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-foreground">Próximas contas</h2>
                <button onClick={() => navigate('/contas-pagar')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  Ver todas <ChevronRight size={14} />
                </button>
              </div>
              <div className="space-y-2">
                {upcomingExpenses.length > 0 ? upcomingExpenses.map(expense => {
                  const isOverdue = expense.dueDay < now.getDate();
                  return (
                    <div key={expense.id} className={`flex items-center justify-between rounded-lg border p-3 ${isOverdue ? 'border-red-500/25 bg-red-500/10' : 'border-border bg-muted/10'}`}>
                      <div className="flex-1 min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{expense.name}</p>
                        <p className="text-[10px] text-muted-foreground">Dia {expense.dueDay}{isOverdue ? ' • Atrasada' : ''}</p>
                      </div>
                      <span className={`text-sm font-bold ${isOverdue ? 'text-red-500' : 'text-foreground'}`}>-{formatCurrency(expense.amount)}</span>
                    </div>
                  );
                }) : (
                  <div className="rounded-lg border border-dashed border-border bg-muted/10 py-4 text-center text-sm text-muted-foreground">Nenhuma conta pendente</div>
                )}
              </div>
            </div>
          )}

          {/* Low Stock Alert */}
          {lowStockProducts.length > 0 && (
            <div className="dash-card bg-card p-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <AlertTriangle size={18} className="text-amber-500" /> Estoque baixo
                </h2>
                <button onClick={() => navigate('/products')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  Estoque <ChevronRight size={14} />
                </button>
              </div>
              <div className="space-y-2">
                {lowStockProducts.slice(0, 5).map(p => (
                  <div key={p.id} className="flex items-center justify-between border-b border-border py-2 last:border-0">
                    <span className="truncate text-sm text-foreground">{p.name}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${(p.stock ?? 0) <= 0 ? 'border-red-500/25 bg-red-500/10 text-red-500' : 'border-amber-500/25 bg-amber-500/10 text-amber-500'}`}>
                      {(p.stock ?? 0) <= 0 ? 'Esgotado' : `${p.stock} un.`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Birthdays */}
          <div className="relative overflow-hidden rounded-lg border border-primary/30 bg-primary p-4 text-white">
            <div className="relative z-10">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold"><Cake size={18} /> Aniversariantes</h2>
              <div className="space-y-3">
                {birthdays.length > 0 ? birthdays.slice(0, 3).map(person => (
                  <div key={person.id} className="flex items-center gap-3 rounded-lg border border-white/15 bg-white/10 p-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-xs font-bold text-primary">{person.name.charAt(0)}</div>
                    <div className="flex-1 min-w-0"><p className="font-semibold text-xs truncate">{person.name}</p></div>
                    <div className="text-xs font-bold">{new Date(person.birthday).getDate()}/{currentMonth + 1}</div>
                  </div>
                )) : <div className="text-sm opacity-90">Ninguém este mês</div>}
              </div>
            </div>
          </div>

          {/* Bank Balance Summary (Admin) */}
          {isAdminOrManager && (
            <div className="dash-card bg-card p-4">
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-blue-500/10 p-3 text-blue-500"><Wallet size={20} /></div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Saldo bancário total</p>
                  <p className="text-lg font-bold text-foreground">{formatCurrency(totalBankBalance)}</p>
                  <p className="text-[10px] text-muted-foreground">{bankAccounts.filter(a => !a.archived).length} conta{bankAccounts.filter(a => !a.archived).length !== 1 ? 's' : ''}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
