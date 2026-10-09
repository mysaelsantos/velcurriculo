import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Bell,
  Bug,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Download,
  ExternalLink,
  FileText,
  Globe2,
  Home,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Percent,
  Search,
  ShieldCheck,
  Smartphone,
  Star,
  TicketPercent,
  TrendingUp,
  Users,
  X
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { hasSupabaseBrowserConfig, supabaseBrowser } from '../services/supabaseClient';
import { WhatsAppPanel } from './admin/WhatsAppPanel';

type AdminSession = {
  email: string;
  role: 'owner' | 'admin' | 'viewer';
};

type DashboardSummary = {
  range: { start: string; end: string };
  kpis: {
    revenue: number;
    salesCount: number;
    avgTicket: number;
    visitors: number;
    leads: number;
    resumes: number;
    conversionRate: number;
  };
  dailyChart: Array<Record<string, number | string>>;
  funnel: Array<{ name: string; value: number; fill: string }>;
  rankings: {
    templates: Array<{ name: string; value: number }>;
    cities: Array<{ name: string; value: number }>;
    jobs: Array<{ name: string; value: number }>;
  };
  recentActivity: AdminActivity[];
  lastUpdated: string;
};

type AdminActivity = {
  id: string;
  event_name: string;
  entity: string;
  entity_id?: string;
  title: string;
  body?: string;
  is_read?: boolean;
  created_at: string;
};

type LeadItem = {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  age?: string;
  city?: string;
  jobTitle?: string;
  template?: string;
  generatedAt: string;
};

type TransactionItem = {
  id: string;
  amount: number;
  customerName?: string;
  customerEmail?: string;
  paymentId?: string;
  couponCode?: string;
  status: string;
  product?: string;
  createdAt: string;
  approvedAt?: string;
};

type PdfItem = {
  id: string;
  storagePath?: string;
  fileName: string;
  byteLength: number;
  pageCount: number;
  template?: string;
  source?: string;
  customerEmail?: string;
  customerName?: string;
  createdAt: string;
  signedUrl?: string | null;
};

type ReviewItem = {
  id: string;
  author?: string;
  email?: string;
  rating: number;
  text?: string;
  approved: boolean;
  createdAt: string;
};

type BugItem = {
  id: string;
  description: string;
  userName?: string;
  userEmail?: string;
  userAgent?: string;
  url?: string;
  status: 'pending' | 'in_progress' | 'resolved' | string;
  createdAt: string;
  imageCount: number;
  images?: string[];
};

type CouponItem = {
  code: string;
  type: string;
  value: number;
  maxUses: number;
  usageCount: number;
  maxUsesPerUser: number;
  isActive: boolean;
  commissionPerUse: number;
  totalWithdrawn: number;
  createdAt: string;
};

type CouponDraft = {
  code: string;
  type: 'fixed' | 'percentage';
  value: string;
  maxUses: string;
  maxUsesPerUser: string;
  commissionPerUse: string;
  pin: string;
  isActive: boolean;
};

type SiteItem = {
  id: string;
  slug?: string;
  isPublished: boolean;
  title?: string;
  linkedinUrl?: string;
  whatsappUrl?: string;
  createdAt: string;
  updatedAt: string;
};

type AdminTab = 'overview' | 'leads' | 'pdfs' | 'transactions' | 'reviews' | 'bugs' | 'coupons' | 'sites' | 'activity' | 'whatsapp';

const CACHE_KEY = '@velcurriculo:admin-dashboard-v3';
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numberFmt = new Intl.NumberFormat('pt-BR');

const inputClass = 'flex h-10 w-full rounded-full border border-zinc-200 bg-white px-3 py-2 text-base placeholder:text-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm';
const iconButtonClass = 'inline-flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-500 transition-colors hover:bg-zinc-100 active:bg-zinc-200/70';
const primaryButtonClass = 'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-zinc-950 px-4 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:pointer-events-none disabled:opacity-50';
const outlineButtonClass = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-900 transition-colors hover:bg-zinc-100 disabled:pointer-events-none disabled:opacity-50';
const surfaceClass = 'rounded-lg border border-zinc-200 bg-white shadow-sm';
const subtleSurfaceClass = 'rounded-lg border border-zinc-100 bg-zinc-50';
const adminShellStyle: React.CSSProperties = {
  width: 'var(--admin-viewport-width, 100vw)',
  maxWidth: 'var(--admin-viewport-width, 100vw)',
  minWidth: 'var(--admin-viewport-width, 100vw)',
  overflowX: 'clip'
};
const kpiToneClasses: Record<string, { bg: string; icon: string }> = {
  emerald: { bg: 'bg-emerald-500/10', icon: 'text-emerald-600' },
  blue: { bg: 'bg-blue-500/10', icon: 'text-blue-600' },
  violet: { bg: 'bg-violet-500/10', icon: 'text-violet-600' },
  orange: { bg: 'bg-orange-500/10', icon: 'text-orange-600' },
  cyan: { bg: 'bg-cyan-500/10', icon: 'text-cyan-600' }
};

function formatDateInput(date: Date) {
  return date.toISOString().slice(0, 10);
}

function defaultRange() {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 30);
  return { start: formatDateInput(start), end: formatDateInput(end) };
}

function fmtDate(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtDateTime(value?: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function bytes(value = 0) {
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function initials(name?: string) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || '?';
}

function statusBadge(status: string) {
  if (status === 'approved' || status === 'resolved') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'pending') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (status === 'in_progress') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (status === 'rejected' || status === 'cancelled' || status === 'failed') return 'bg-red-50 text-red-700 border-red-200';
  return 'bg-zinc-100 text-zinc-600 border-zinc-200';
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    approved: 'Pago',
    pending: 'Pendente',
    in_progress: 'Em análise',
    resolved: 'Resolvido',
    rejected: 'Rejeitado',
    cancelled: 'Cancelado',
    failed: 'Erro'
  };
  return labels[status] || status || 'Sem status';
}

function activityText(item: AdminActivity) {
  const entityLabels: Record<string, string> = {
    leads_light: 'Lead',
    transactions: 'Pagamento',
    stats_daily: 'Metrica diaria',
    reviews: 'Avaliacao',
    bug_reports: 'Bug',
    coupons: 'Cupom',
    pdf_renders: 'PDF',
    public_resume_sites: 'Site curriculo'
  };
  const operationLabels: Record<string, string> = {
    insert: 'criado',
    update: 'atualizado',
    delete: 'removido'
  };
  const operation = String(item.title || '').split(/\s+/).pop()?.toLowerCase() || '';
  const entity = entityLabels[item.entity] || item.entity || 'Evento';
  return {
    title: `${entity} ${operationLabels[operation] || 'alterado'}`,
    detail: item.entity_id ? `Registro ${item.entity_id}` : (item.body || item.entity)
  };
}

function compactActivities(items: AdminActivity[]) {
  const groups: Array<AdminActivity & { count: number }> = [];
  const seen = new Map<string, AdminActivity & { count: number }>();
  for (const item of items) {
    const key = [item.event_name, item.entity, item.entity_id || '', item.title].join(':');
    const current = seen.get(key);
    if (current) {
      current.count += 1;
      continue;
    }
    const group = { ...item, count: 1 };
    groups.push(group);
    seen.set(key, group);
  }
  return groups;
}

async function authHeader() {
  if (!supabaseBrowser) throw new Error('Sessão indisponível.');
  const { data } = await supabaseBrowser.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  return { Authorization: `Bearer ${token}` };
}

async function adminFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(await authHeader()),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {})
    }
  });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('API admin indisponivel neste servidor. Use npm run dev:vercel ou acesse o deploy com as rotas /api ativas.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Falha ao carregar dados.');
  return data;
}

const tabs: Array<{ key: AdminTab; label: string; short: string; icon: React.ElementType }> = [
  { key: 'overview', label: 'Visão geral', short: 'Início', icon: Home },
  { key: 'leads', label: 'Leads', short: 'Leads', icon: Users },
  { key: 'pdfs', label: 'PDFs gerados', short: 'PDFs', icon: FileText },
  { key: 'transactions', label: 'Pagamentos', short: 'Pagos', icon: CircleDollarSign },
  { key: 'reviews', label: 'Avaliações', short: 'Reviews', icon: Star },
  { key: 'bugs', label: 'Bugs', short: 'Bugs', icon: Bug },
  { key: 'coupons', label: 'Cupons', short: 'Cupons', icon: TicketPercent },
  { key: 'sites', label: 'Sites currículo', short: 'Sites', icon: Globe2 },
  { key: 'activity', label: 'Atividade', short: 'Feed', icon: Bell },
  { key: 'whatsapp', label: 'WhatsApp do bot', short: 'WhatsApp', icon: Smartphone }
];

const mobileTabs: AdminTab[] = ['overview', 'leads', 'pdfs', 'reviews', 'bugs'];

const AdminDashboardV2: React.FC = () => {
  const [sessionReady, setSessionReady] = useState(false);
  const [admin, setAdmin] = useState<AdminSession | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(() => {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY);
      return cached ? JSON.parse(cached).summary : null;
    } catch {
      return null;
    }
  });
  const [range, setRange] = useState(defaultRange);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [search, setSearch] = useState<Record<string, string>>({});
  const [sectionLoading, setSectionLoading] = useState(false);
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [pdfs, setPdfs] = useState<PdfItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [bugs, setBugs] = useState<BugItem[]>([]);
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [sites, setSites] = useState<SiteItem[]>([]);
  const [activity, setActivity] = useState<AdminActivity[]>([]);
  const [couponDraft, setCouponDraft] = useState<CouponDraft>({
    code: '',
    type: 'fixed',
    value: '5',
    maxUses: '100',
    maxUsesPerUser: '1',
    commissionPerUse: '1',
    pin: '',
    isActive: true
  });
  const [couponFormOpen, setCouponFormOpen] = useState(false);
  const [couponSaving, setCouponSaving] = useState(false);
  const refreshTimer = useRef<number | null>(null);

  useEffect(() => {
    const previousHtmlOverflow = document.documentElement.style.overflowX;
    const previousBodyOverflow = document.body.style.overflowX;
    const previousBodyWidth = document.body.style.width;
    const previousAdminViewportWidth = document.documentElement.style.getPropertyValue('--admin-viewport-width');
    const setAdminViewportWidth = () => {
      const width = window.visualViewport?.width || window.innerWidth || document.documentElement.clientWidth;
      document.documentElement.style.setProperty('--admin-viewport-width', `${Math.ceil(width)}px`);
    };
    setAdminViewportWidth();
    document.documentElement.style.overflowX = 'clip';
    document.body.style.overflowX = 'clip';
    document.body.style.width = 'var(--admin-viewport-width, 100vw)';
    window.addEventListener('resize', setAdminViewportWidth);
    window.visualViewport?.addEventListener('resize', setAdminViewportWidth);
    window.visualViewport?.addEventListener('scroll', setAdminViewportWidth);
    return () => {
      window.removeEventListener('resize', setAdminViewportWidth);
      window.visualViewport?.removeEventListener('resize', setAdminViewportWidth);
      window.visualViewport?.removeEventListener('scroll', setAdminViewportWidth);
      document.documentElement.style.overflowX = previousHtmlOverflow;
      document.body.style.overflowX = previousBodyOverflow;
      document.body.style.width = previousBodyWidth;
      if (previousAdminViewportWidth) {
        document.documentElement.style.setProperty('--admin-viewport-width', previousAdminViewportWidth);
      } else {
        document.documentElement.style.removeProperty('--admin-viewport-width');
      }
    };
  }, []);

  const loadDashboard = useCallback(async (reason: 'initial' | 'manual' | 'realtime' = 'manual') => {
    if (!supabaseBrowser) return;
    if (reason !== 'realtime') setIsLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ start: range.start, end: range.end });
      const data = await adminFetch<{ admin: AdminSession; summary: DashboardSummary }>(`/api/admin/dashboard?${params.toString()}`);
      if (!data.summary) {
        throw new Error('Resumo do painel indisponivel. Verifique a configuracao do backend admin.');
      }
      setAdmin(data.admin);
      setSummary(data.summary);
      setActivity(data.summary.recentActivity || []);
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ summary: data.summary, savedAt: Date.now() }));
    } catch (err: any) {
      setError(err.message || 'Não foi possível carregar o dashboard.');
    } finally {
      setIsLoading(false);
    }
  }, [range.end, range.start]);

  const loadTabData = useCallback(async (target: AdminTab = tab) => {
    if (!admin) return;
    const params = new URLSearchParams({ limit: '50' });
    const query = search[target]?.trim();
    if (query) params.set('search', query);

    setSectionLoading(true);
    setError('');
    try {
      if (target === 'leads') {
        const data = await adminFetch<{ items: LeadItem[] }>(`/api/admin/leads?${params.toString()}`);
        setLeads(data.items || []);
      }
      if (target === 'transactions') {
        const data = await adminFetch<{ items: TransactionItem[] }>(`/api/admin/transactions?${params.toString()}`);
        setTransactions(data.items || []);
      }
      if (target === 'pdfs') {
        const data = await adminFetch<{ items: PdfItem[] }>(`/api/admin/pdfs?${params.toString()}`);
        setPdfs(data.items || []);
      }
      if (target === 'reviews') {
        const data = await adminFetch<{ items: ReviewItem[] }>(`/api/admin/reviews?${params.toString()}`);
        setReviews(data.items || []);
      }
      if (target === 'bugs') {
        const data = await adminFetch<{ items: BugItem[] }>(`/api/admin/bugs?${params.toString()}`);
        setBugs(data.items || []);
      }
      if (target === 'coupons') {
        const data = await adminFetch<{ items: CouponItem[] }>(`/api/admin/coupons?${params.toString()}`);
        setCoupons(data.items || []);
      }
      if (target === 'sites') {
        const data = await adminFetch<{ items: SiteItem[] }>(`/api/admin/sites?${params.toString()}`);
        setSites(data.items || []);
      }
      if (target === 'activity') {
        const data = await adminFetch<{ activity: AdminActivity[] }>(`/api/admin/activity?limit=80`);
        setActivity(data.activity || []);
      }
    } catch (err: any) {
      setError(err.message || 'Não foi possível carregar esta área.');
    } finally {
      setSectionLoading(false);
    }
  }, [admin, search, tab]);

  const scheduleRealtimeRefresh = useCallback(() => {
    if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    refreshTimer.current = window.setTimeout(() => {
      loadDashboard('realtime');
      if (tab !== 'overview') loadTabData(tab);
    }, 500);
  }, [loadDashboard, loadTabData, tab]);

  const refreshVisibleData = useCallback(() => {
    loadDashboard('realtime');
    if (tab !== 'overview') loadTabData(tab);
  }, [loadDashboard, loadTabData, tab]);

  useEffect(() => {
    if (!supabaseBrowser) {
      setSessionReady(true);
      return;
    }

    supabaseBrowser.auth.getSession().then(({ data }) => {
      setSessionReady(true);
      if (data.session) loadDashboard('initial');
    });

    const { data: listener } = supabaseBrowser.auth.onAuthStateChange((_event, session) => {
      setSessionReady(true);
      if (!session) {
        setAdmin(null);
        setSummary(null);
        sessionStorage.removeItem(CACHE_KEY);
      } else {
        window.setTimeout(() => loadDashboard('initial'), 0);
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [loadDashboard]);

  useEffect(() => {
    if (!admin || !supabaseBrowser) return;
    const client = supabaseBrowser;
    const channel = client
      .channel('admin:dashboard', { config: { private: true } })
      .on('broadcast', { event: 'dashboard_changed' }, scheduleRealtimeRefresh)
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[admin] realtime channel unavailable, using scheduled refresh.');
        }
      });

    const fallback = window.setInterval(refreshVisibleData, 60000);
    return () => {
      client.removeChannel(channel);
      window.clearInterval(fallback);
      if (refreshTimer.current) window.clearTimeout(refreshTimer.current);
    };
  }, [admin, refreshVisibleData, scheduleRealtimeRefresh]);

  useEffect(() => {
    if (admin) loadDashboard('manual');
  }, [range.start, range.end]);

  useEffect(() => {
    if (!admin) return;
    if (tab !== 'overview') loadTabData(tab);
  }, [admin, tab]);

  useEffect(() => {
    if (!admin || tab === 'overview') return;
    const timer = window.setTimeout(() => loadTabData(tab), 450);
    return () => window.clearTimeout(timer);
  }, [admin, loadTabData, search, tab]);

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabaseBrowser) return;
    setError('');
    setIsLoading(true);
    const { error: loginError } = await supabaseBrowser.auth.signInWithPassword({ email, password });
    setIsLoading(false);
    if (loginError) setError('E-mail ou senha inválidos.');
  };

  const logout = async () => {
    await supabaseBrowser?.auth.signOut();
  };

  const patchReview = async (review: ReviewItem, approved: boolean) => {
    await adminFetch('/api/admin/reviews', {
      method: 'PATCH',
      body: JSON.stringify({ id: review.id, approved })
    });
    setReviews(prev => prev.map(item => item.id === review.id ? { ...item, approved } : item));
  };

  const deleteReview = async (review: ReviewItem) => {
    if (!window.confirm('Remover esta avaliação?')) return;
    await adminFetch('/api/admin/reviews', {
      method: 'PATCH',
      body: JSON.stringify({ id: review.id, delete: true })
    });
    setReviews(prev => prev.filter(item => item.id !== review.id));
  };

  const patchBug = async (bug: BugItem, status: BugItem['status']) => {
    await adminFetch('/api/admin/bugs', {
      method: 'PATCH',
      body: JSON.stringify({ id: bug.id, status })
    });
    setBugs(prev => prev.map(item => item.id === bug.id ? { ...item, status } : item));
  };

  const resetCouponPin = async (code: string) => {
    const pin = window.prompt('Novo PIN do afiliado (6 a 8 números):');
    if (pin === null) return;
    try {
      await adminFetch('/api/admin/coupons', { method: 'PATCH', body: JSON.stringify({ code, pin }) });
      setError('');
    } catch (error: any) { setError(error.message || 'Não foi possível redefinir o PIN.'); }
  };
  const createCoupon = async (event: React.FormEvent) => {
    event.preventDefault();
    setCouponSaving(true);
    setError('');
    try {
      const result = await adminFetch<{ ok: boolean; coupon?: CouponItem; message?: string }>('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          ...couponDraft,
          value: Number(couponDraft.value),
          maxUses: Number(couponDraft.maxUses),
          maxUsesPerUser: Number(couponDraft.maxUsesPerUser),
          commissionPerUse: Number(couponDraft.commissionPerUse)
        })
      });
      if (!result.ok || !result.coupon) throw new Error(result.message || 'Nao foi possivel criar o cupom.');
      setCoupons(prev => [result.coupon!, ...prev.filter(item => item.code !== result.coupon!.code)]);
      setCouponDraft({
        code: '',
        type: 'fixed',
        value: '5',
        maxUses: '100',
        maxUsesPerUser: '1',
        commissionPerUse: '1',
        pin: '',
        isActive: true
      });
      setCouponFormOpen(false);
    } catch (err: any) {
      setError(err.message || 'Nao foi possivel criar o cupom.');
    } finally {
      setCouponSaving(false);
    }
  };

  const kpis = summary?.kpis || {
    revenue: 0,
    salesCount: 0,
    avgTicket: 0,
    visitors: 0,
    leads: 0,
    resumes: 0,
    conversionRate: 0
  };

  const kpiCards = useMemo(() => [
    { label: 'Faturamento', value: money.format(Number(kpis.revenue || 0)), icon: CircleDollarSign, tone: 'emerald', delta: Number(kpis.salesCount || 0) > 0 ? `${numberFmt.format(kpis.salesCount)} vendas` : 'sem vendas' },
    { label: 'Vendas', value: numberFmt.format(Number(kpis.salesCount || 0)), icon: CheckCircle2, tone: 'blue', delta: `${Number(kpis.conversionRate || 0).toFixed(1)}% conversão` },
    { label: 'Ticket médio', value: money.format(Number(kpis.avgTicket || 0)), icon: Activity, tone: 'violet', delta: 'por cliente' },
    { label: 'Leads', value: numberFmt.format(Number(kpis.leads || 0)), icon: Users, tone: 'orange', delta: `${numberFmt.format(kpis.visitors || 0)} visitantes` },
    { label: 'Currículos', value: numberFmt.format(Number(kpis.resumes || 0)), icon: FileText, tone: 'cyan', delta: 'gerados no período' }
  ], [kpis]);

  const reviewStats = useMemo(() => {
    const total = reviews.length;
    const avg = total ? reviews.reduce((sum, item) => sum + Number(item.rating || 0), 0) / total : 0;
    const pending = reviews.filter(item => !item.approved).length;
    return { total, avg, pending };
  }, [reviews]);

  const bugStats = useMemo(() => ({
    pending: bugs.filter(item => item.status === 'pending').length,
    progress: bugs.filter(item => item.status === 'in_progress').length,
    resolved: bugs.filter(item => item.status === 'resolved').length
  }), [bugs]);

  if (!hasSupabaseBrowserConfig || !supabaseBrowser) {
    return (
      <div style={adminShellStyle} className="min-h-screen bg-[#f7f7f8] flex items-center justify-center p-6 font-poppins text-zinc-950">
        <div className="max-w-md rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
          <AlertCircle className="h-10 w-10 text-red-500" />
          <h1 className="mt-4 text-2xl font-bold">Admin indisponível</h1>
          <p className="mt-2 text-sm text-zinc-500">Configure as variáveis públicas de conexão para abrir o painel.</p>
        </div>
      </div>
    );
  }

  if (!admin && sessionReady) {
    return (
      <div style={adminShellStyle} className="min-h-screen bg-[#f7f7f8] flex items-center justify-center p-4 font-poppins text-zinc-950">
        <form onSubmit={login} className="w-full max-w-[380px] rounded-lg border border-zinc-200 bg-white p-7 shadow-sm">
          <div>
            <img src="/logo-azul.png" alt="Vel Curriculo" className="mx-auto mb-8 h-9" />
            <h1 className="text-center text-2xl font-semibold tracking-tight">Entrar no Admin</h1>
            <p className="mx-auto mt-2 max-w-xs text-center text-sm leading-relaxed text-zinc-500">Operacao, vendas, qualidade e suporte em uma mesa limpa.</p>
            {error && <AlertCard className="mt-5" tone="red" text={error} />}
            <div className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-500">E-mail</label>
                <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" className={`${inputClass} border-zinc-200 bg-zinc-50 focus-visible:ring-zinc-300`} />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-500">Senha</label>
                <input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" className={`${inputClass} border-zinc-200 bg-zinc-50 focus-visible:ring-zinc-300`} />
              </div>
              <button disabled={isLoading} className={`${primaryButtonClass} w-full`}>
                {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Continuar
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div style={adminShellStyle} className="admin-compact-brand min-h-screen bg-[#f7f7f8] pb-20 font-poppins text-zinc-950 lg:pb-0">
      {sidebarOpen && <button className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setSidebarOpen(false)} aria-label="Fechar menu" />}
      <aside className={`fixed inset-y-0 left-0 z-50 w-72 border-r border-zinc-200 bg-white p-4 transition-transform lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/logo-azul.png" alt="Vel Currículo" className="h-9" />
          </div>
          <button className="rounded-full p-2 hover:bg-zinc-100 lg:hidden" onClick={() => setSidebarOpen(false)} aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="custom-scrollbar mt-8 max-h-[calc(100vh-210px)] space-y-1 overflow-y-auto pr-1">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button key={key} onClick={() => { setTab(key); setSidebarOpen(false); setMobileMenuOpen(false); }} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${tab === key ? 'border border-zinc-200 bg-zinc-100 text-zinc-950' : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950'}`}>
              <Icon className="h-4 w-4" />
              <span>{label}</span>
              {key === 'reviews' && reviewStats.pending > 0 && <Badge tone="yellow">{reviewStats.pending}</Badge>}
              {key === 'bugs' && bugStats.pending > 0 && <Badge tone="red">{bugStats.pending}</Badge>}
            </button>
          ))}
          <button onClick={() => { window.location.hash = '/admin/portal'; }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-950">
            <Smartphone className="h-4 w-4" />
            <span>Portal do usuario</span>
          </button>
        </nav>

        <div className="absolute bottom-4 left-4 right-4 space-y-3">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <ShieldCheck className="h-4 w-4 text-zinc-600" />
              Acesso protegido
            </div>
            <p className="mt-1 truncate text-xs text-zinc-500">{admin?.email}</p>
          </div>
          <button onClick={logout} className={`${outlineButtonClass} w-full rounded-full`}>
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      </aside>

      <main className="min-w-0 max-w-full lg:pl-72">
        <header className="sticky top-0 z-30 border-b border-zinc-200 bg-[#f7f7f8]/90 backdrop-blur">
          <div className="flex flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between gap-4">
              <div className="relative flex min-h-10 flex-1 items-center justify-center">
                <button onClick={() => setSidebarOpen(true)} className={`${iconButtonClass} absolute left-0 lg:hidden`} aria-label="Abrir menu">
                  <Menu className="h-4 w-4" />
                </button>
                <div>
                  <img src="/logo-azul.png" alt="Vel Curriculo" className="h-8 w-auto" />
                </div>
              </div>
            </div>

            <div className="hidden items-center justify-between gap-3 sm:flex">
              <div className="flex items-center gap-2">
                <DateInput label="Início" value={range.start} onChange={(value) => setRange(prev => ({ ...prev, start: value }))} />
                <DateInput label="Fim" value={range.end} onChange={(value) => setRange(prev => ({ ...prev, end: value }))} />
              </div>
            </div>
          </div>
        </header>

        <section className="space-y-5 p-4 sm:p-6 lg:p-8">
          {error && <AlertCard tone="red" text={error} />}
          {tab === 'overview' && <Overview summary={summary} cards={kpiCards} isLoading={isLoading} onOpenTab={setTab} />}
          {tab === 'leads' && (
            <DataSection title="Leads" subtitle="Dados leves dos currículos criados" icon={Users} search={search.leads || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, leads: value }))} loading={sectionLoading}>
              <LeadsTable leads={leads} />
            </DataSection>
          )}
          {tab === 'pdfs' && (
            <DataSection title="PDFs gerados" subtitle="Arquivos persistidos no storage privado" icon={FileText} search={search.pdfs || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, pdfs: value }))} loading={sectionLoading}>
              <PdfsTable items={pdfs} />
            </DataSection>
          )}
          {tab === 'transactions' && (
            <DataSection title="Pagamentos" subtitle="Pix, produtos, cupons e status" icon={CircleDollarSign} search={search.transactions || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, transactions: value }))} loading={sectionLoading}>
              <TransactionsTable items={transactions} />
            </DataSection>
          )}
          {tab === 'reviews' && (
            <DataSection title="Avaliações" subtitle={`${reviewStats.total} avaliações, ${reviewStats.pending} pendentes`} icon={MessageSquare} search={search.reviews || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, reviews: value }))} loading={sectionLoading}>
              <ReviewsPanel items={reviews} stats={reviewStats} onApprove={patchReview} onDelete={deleteReview} />
            </DataSection>
          )}
          {tab === 'bugs' && (
            <DataSection title="Bugs reportados" subtitle={`${bugStats.pending} pendentes, ${bugStats.progress} em análise, ${bugStats.resolved} resolvidos`} icon={Bug} search={search.bugs || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, bugs: value }))} loading={sectionLoading}>
              <BugsPanel items={bugs} onStatus={patchBug} />
            </DataSection>
          )}
          {tab === 'coupons' && (
            <DataSection title="Cupons" subtitle="Uso, limite e comissão" icon={TicketPercent} search={search.coupons || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, coupons: value }))} loading={sectionLoading}>
              <CouponCreator
                draft={couponDraft}
                isOpen={couponFormOpen}
                isSaving={couponSaving}
                onToggle={() => setCouponFormOpen(prev => !prev)}
                onChange={(patch) => setCouponDraft(prev => ({ ...prev, ...patch }))}
                onSubmit={createCoupon}
              />
              <CouponsTable items={coupons} onResetPin={admin?.role === 'viewer' ? undefined : resetCouponPin} />
            </DataSection>
          )}
          {tab === 'sites' && (
            <DataSection title="Sites currículo" subtitle="Subdomínios publicados pelos usuários" icon={Globe2} search={search.sites || ''} onSearchChange={(value) => setSearch(prev => ({ ...prev, sites: value }))} loading={sectionLoading}>
              <SitesTable items={sites} />
            </DataSection>
          )}
          {tab === 'whatsapp' && <WhatsAppPanel authHeader={authHeader} />}
          {tab === 'activity' && <ActivityPanel items={activity.length ? activity : (summary?.recentActivity || [])} />}
        </section>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200 bg-white px-2 py-2 shadow-sm lg:hidden">
        <div className="grid grid-cols-6 gap-1">
          {mobileTabs.map((key) => {
            const item = tabs.find(tabItem => tabItem.key === key)!;
            const Icon = item.icon;
            return (
              <button key={key} onClick={() => setTab(key)} className={`flex min-h-12 flex-col items-center justify-center rounded-lg text-[10px] font-semibold transition-colors active:bg-zinc-100 ${tab === key ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-500'}`}>
                <Icon className="mb-0.5 h-4 w-4" />
                {item.short}
              </button>
            );
          })}
          <button onClick={() => setMobileMenuOpen(true)} className="flex min-h-12 flex-col items-center justify-center rounded-lg text-[10px] font-semibold text-zinc-500 transition-colors active:bg-zinc-100">
            <MoreHorizontal className="mb-0.5 h-4 w-4" />
            Mais
          </button>
        </div>
      </nav>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 bg-black/30 lg:hidden" onClick={() => setMobileMenuOpen(false)}>
          <div className="absolute inset-x-0 bottom-0 rounded-t-lg border border-zinc-200 bg-white p-4" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Navegação</h3>
              <button className="rounded-full p-2 hover:bg-zinc-100" onClick={() => setMobileMenuOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {tabs.map(({ key, label, icon: Icon }) => (
                <button key={key} onClick={() => { setTab(key); setMobileMenuOpen(false); }} className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm font-medium active:bg-zinc-100 ${tab === key ? 'border-zinc-300 bg-zinc-100 text-zinc-950' : 'border-zinc-200 bg-white text-zinc-700'}`}>
                  <Icon className="h-4 w-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function DateInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white px-3 py-2 shadow-sm">
      <CalendarDays className="h-4 w-4 text-zinc-500" />
      <span className="text-xs text-zinc-500">{label}</span>
      <input type="date" value={value} onChange={(event) => onChange(event.target.value)} className="bg-transparent text-sm font-medium text-zinc-950 outline-none" />
    </label>
  );
}

function AlertCard({ text, tone = 'amber', className = '' }: { text: string; tone?: 'red' | 'amber'; className?: string }) {
  const color = tone === 'red' ? 'bg-red-500/15 border-red-500/25 text-red-500' : 'bg-amber-500/15 border-amber-500/25 text-amber-500';
  return (
    <div className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${color} ${className}`}>
      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
      {text}
    </div>
  );
}

function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'yellow' | 'red' | 'green' | 'blue' | 'muted' }) {
  const toneClass = {
    yellow: 'bg-amber-50 text-amber-700 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    muted: 'bg-zinc-100 text-zinc-600 border-zinc-200'
  }[tone];
  return <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${toneClass}`}>{children}</span>;
}

function Overview({
  summary,
  cards,
  isLoading,
  onOpenTab
}: {
  summary: DashboardSummary | null;
  cards: Array<any>;
  isLoading: boolean;
  onOpenTab: (tab: AdminTab) => void;
}) {
  return (
    <div className="animate-in fade-in duration-300 space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(({ label, value, icon: Icon, tone, delta }) => (
          <div key={label} className="rounded-lg border border-zinc-200 bg-white shadow-sm">
            <div className="px-5 pb-4 pt-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-zinc-500">{label}</p>
                  <p className="mt-0.5 text-2xl font-semibold text-zinc-950">{isLoading && !summary ? '...' : value}</p>
                </div>
                <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${kpiToneClasses[tone]?.bg || kpiToneClasses.blue.bg}`}>
                  <Icon className={`h-5 w-5 ${kpiToneClasses[tone]?.icon || kpiToneClasses.blue.icon}`} />
                </div>
              </div>
              <div className="mt-2 flex items-center gap-1 text-xs font-medium text-emerald-600">
                <TrendingUp className="h-3 w-3" />
                {delta}
              </div>
            </div>
          </div>
        ))}
      </div>

      <SmartBriefing summary={summary} onOpenTab={onOpenTab} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
          <SectionTitle icon={BarChart3} title="Tráfego e vendas" subtitle="Visitantes, leads, currículos e receita por dia" />
          <div className="mt-4 h-80">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={summary?.dailyChart || []}>
                <defs>
                  <linearGradient id="visitors" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="date" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} fontSize={12} />
                <Tooltip />
                <Area type="monotone" dataKey="visitantes" stroke="#2563eb" fill="url(#visitors)" strokeWidth={2} />
                <Area type="monotone" dataKey="leads" stroke="#8b5cf6" fill="transparent" strokeWidth={2} />
                <Area type="monotone" dataKey="vendas" stroke="#10b981" fill="transparent" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
            <SectionTitle icon={Percent} title="Funil" subtitle="Conversão no período" />
            <div className="mt-3 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={summary?.funnel || []} dataKey="value" nameKey="name" innerRadius={55} outerRadius={84} paddingAngle={4}>
                    {(summary?.funnel || []).map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
          <Ranking title="Cidades" data={summary?.rankings?.cities || []} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Ranking title="Cargos" data={summary?.rankings?.jobs || []} />
        <Ranking title="Templates" data={summary?.rankings?.templates || []} />
      </div>
    </div>
  );
}

function SmartBriefing({ summary, onOpenTab }: { summary: DashboardSummary | null; onOpenTab: (tab: AdminTab) => void }) {
  const kpis = summary?.kpis;
  const leads = Number(kpis?.leads || 0);
  const revenue = Number(kpis?.revenue || 0);
  const resumes = Number(kpis?.resumes || 0);
  const sales = Number(kpis?.salesCount || 0);
  const visitors = Number(kpis?.visitors || 0);
  const revenuePerLead = leads > 0 ? revenue / leads : 0;
  const resumeRate = leads > 0 ? (resumes / leads) * 100 : 0;
  const conversion = visitors > 0 ? (sales / visitors) * 100 : 0;
  const bestCity = summary?.rankings?.cities?.[0]?.name || 'sem cidade forte';
  const bestJob = summary?.rankings?.jobs?.[0]?.name || 'cargo indefinido';
  const bestDay = (summary?.dailyChart || []).reduce<Record<string, number | string> | null>((best, day) => {
    const score = Number(day.receita || 0) + Number(day.vendas || 0) * 10 + Number(day.leads || 0);
    const bestScore = best ? Number(best.receita || 0) + Number(best.vendas || 0) * 10 + Number(best.leads || 0) : -1;
    return score > bestScore ? day : best;
  }, null);
  const insights = [
    {
      title: 'Prioridade comercial',
      body: revenuePerLead > 0
        ? `Cada lead esta valendo ${money.format(revenuePerLead)}. Vale revisar origem, cupom e follow-up dos melhores leads.`
        : 'Ainda nao ha receita por lead no periodo. O foco agora e aumentar conversao e reduzir atrito no checkout.'
    },
    {
      title: 'Leitura de demanda',
      body: `O publico mais claro agora vem de ${bestCity}; o cargo que mais aparece e ${bestJob}. Use isso para ajustar textos e anuncios.`
    },
    {
      title: 'Qualidade do funil',
      body: `${resumeRate.toFixed(1)}% dos leads viraram curriculo e ${conversion.toFixed(1)}% dos visitantes compraram. ${bestDay ? `Dia mais forte: ${bestDay.date}.` : ''}`
    }
  ];

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <SectionTitle icon={MessageSquare} title="Central inteligente" subtitle="Sinais automaticos do periodo selecionado" />
        <div className="flex flex-wrap gap-2">
          <button className={outlineButtonClass} onClick={() => onOpenTab('leads')}>Ver leads</button>
          <button className={outlineButtonClass} onClick={() => onOpenTab('transactions')}>Ver pagamentos</button>
          <button className={outlineButtonClass} onClick={() => onOpenTab('bugs')}>Ver bugs</button>
        </div>
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        {insights.map(item => (
          <div key={item.title} className="rounded-lg border border-zinc-100 bg-zinc-50 p-4">
            <p className="text-sm font-semibold text-zinc-950">{item.title}</p>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600">{item.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionTitle({ icon: Icon, title, subtitle }: { icon: React.ElementType; title: string; subtitle?: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-zinc-500" />
          <h3 className="text-sm font-semibold text-zinc-950">{title}</h3>
        </div>
        {subtitle && <p className="mt-1 text-xs text-zinc-500">{subtitle}</p>}
      </div>
    </div>
  );
}

function Ranking({ title, data }: { title: string; data: Array<{ name: string; value: number }> }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <SectionTitle icon={BarChart3} title={title} />
      <div className="mt-4 h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ left: 10, right: 10 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
            <XAxis type="number" hide />
            <YAxis dataKey="name" type="category" width={120} tickLine={false} axisLine={false} fontSize={12} />
            <Tooltip />
            <Bar dataKey="value" fill="#0056d6" radius={[0, 6, 6, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function DataSection({
  title,
  subtitle,
  icon,
  search,
  onSearchChange,
  loading,
  children
}: {
  title: string;
  subtitle: string;
  icon: React.ElementType;
  search: string;
  onSearchChange: (value: string) => void;
  loading: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="animate-in fade-in duration-300 rounded-lg border border-zinc-200 bg-white shadow-sm">
      <div className="border-b border-zinc-200 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <SectionTitle icon={icon} title={title} subtitle={subtitle} />
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1 sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder="Buscar..." className={`${inputClass} border-zinc-200 bg-zinc-50 pl-9 pr-9 focus-visible:ring-zinc-300`} />
              {loading && <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-zinc-500" />}
            </div>
          </div>
        </div>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function EmptyState({ title }: { title: string }) {
  return (
    <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-8 text-center text-sm text-zinc-500">
      {title}
    </div>
  );
}

function DesktopTable({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return (
    <div className="hidden overflow-hidden rounded-lg border border-zinc-200 bg-white sm:block">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-200 bg-zinc-50 text-left">
            {headers.map(header => <th key={header} className="p-3 font-medium text-zinc-500">{header}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function MobileCard({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-zinc-200 bg-white p-4 transition-colors active:bg-zinc-100 sm:hidden">{children}</div>;
}

function LeadsTable({ leads }: { leads: LeadItem[] }) {
  if (leads.length === 0) return <EmptyState title="Nenhum lead encontrado." />;
  return (
    <>
      <DesktopTable headers={['Pessoa', 'Contato', 'Cargo', 'Cidade', 'Template', 'Data']}>
        {leads.map((lead) => (
          <tr key={lead.id} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50">
            <td className="p-3"><Person name={lead.name} detail={lead.age ? `${lead.age} anos` : undefined} /></td>
            <td className="p-3 text-zinc-500"><p>{lead.email || '-'}</p><p className="text-xs">{lead.phone || ''}</p></td>
            <td className="p-3">{lead.jobTitle || '-'}</td>
            <td className="p-3 text-zinc-500">{lead.city || '-'}</td>
            <td className="p-3"><Badge>{lead.template || 'template'}</Badge></td>
            <td className="p-3 text-zinc-500">{fmtDate(lead.generatedAt)}</td>
          </tr>
        ))}
      </DesktopTable>
      <div className="space-y-3 sm:hidden">
        {leads.map(lead => (
          <MobileCard key={lead.id}>
            <div className="flex items-start justify-between gap-2">
              <Person name={lead.name} detail={lead.jobTitle || lead.city} />
              <span className="text-xs text-zinc-500">{fmtDate(lead.generatedAt)}</span>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 text-xs text-zinc-500">
              <span className="truncate">{lead.email || lead.phone || '-'}</span>
              <Badge>{lead.template || 'template'}</Badge>
            </div>
          </MobileCard>
        ))}
      </div>
    </>
  );
}

function PdfsTable({ items }: { items: PdfItem[] }) {
  if (items.length === 0) return <EmptyState title="Nenhum PDF gerado encontrado." />;
  return (
    <>
      <DesktopTable headers={['Currículo', 'Arquivo', 'Páginas', 'Tamanho', 'Data', 'Ação']}>
        {items.map(item => (
          <tr key={item.id} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50">
            <td className="p-3"><Person name={item.customerName} detail={item.customerEmail} /></td>
            <td className="p-3"><p className="font-medium">{item.fileName}</p><p className="text-xs text-zinc-500">{item.template || item.source || '-'}</p></td>
            <td className="p-3">{item.pageCount}</td>
            <td className="p-3 text-zinc-500">{bytes(item.byteLength)}</td>
            <td className="p-3 text-zinc-500">{fmtDateTime(item.createdAt)}</td>
            <td className="p-3"><PdfAction item={item} /></td>
          </tr>
        ))}
      </DesktopTable>
      <div className="space-y-3 sm:hidden">
        {items.map(item => (
          <MobileCard key={item.id}>
            <div className="flex items-start justify-between gap-3">
              <Person name={item.customerName || item.fileName} detail={item.customerEmail || `${item.pageCount} páginas`} />
              <PdfAction item={item} />
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-zinc-500">
              <span>{item.pageCount} pág. · {bytes(item.byteLength)}</span>
              <span>{fmtDateTime(item.createdAt)}</span>
            </div>
          </MobileCard>
        ))}
      </div>
    </>
  );
}

function PdfAction({ item }: { item: PdfItem }) {
  if (!item.signedUrl) return <Badge tone="yellow">sem arquivo</Badge>;
  return (
    <a href={item.signedUrl} target="_blank" rel="noopener noreferrer" className={outlineButtonClass}>
      <Download className="h-4 w-4" />
      <span className="hidden md:inline">Abrir</span>
    </a>
  );
}

function TransactionsTable({ items }: { items: TransactionItem[] }) {
  if (items.length === 0) return <EmptyState title="Nenhum pagamento encontrado." />;
  return (
    <>
      <DesktopTable headers={['Cliente', 'Status', 'Valor', 'Produto', 'Cupom', 'Data']}>
        {items.map(item => (
          <tr key={item.id} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50">
            <td className="p-3"><Person name={item.customerName} detail={item.customerEmail || item.paymentId} /></td>
            <td className="p-3"><span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${statusBadge(item.status)}`}>{statusLabel(item.status)}</span></td>
            <td className="p-3 font-bold">{money.format(Number(item.amount || 0))}</td>
            <td className="p-3 text-zinc-500">{item.product || '-'}</td>
            <td className="p-3">{item.couponCode ? <Badge tone="blue">{item.couponCode}</Badge> : '-'}</td>
            <td className="p-3 text-zinc-500">{fmtDateTime(item.createdAt)}</td>
          </tr>
        ))}
      </DesktopTable>
      <div className="space-y-3 sm:hidden">
        {items.map(item => (
          <MobileCard key={item.id}>
            <div className="flex items-start justify-between gap-3">
              <Person name={item.customerName} detail={item.customerEmail || item.paymentId} />
              <span className="font-bold">{money.format(Number(item.amount || 0))}</span>
            </div>
            <div className="mt-3 flex items-center justify-between">
              <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${statusBadge(item.status)}`}>{statusLabel(item.status)}</span>
              <span className="text-xs text-zinc-500">{fmtDateTime(item.createdAt)}</span>
            </div>
          </MobileCard>
        ))}
      </div>
    </>
  );
}

function ReviewsPanel({ items, stats, onApprove, onDelete }: { items: ReviewItem[]; stats: { total: number; avg: number; pending: number }; onApprove: (item: ReviewItem, approved: boolean) => void; onDelete: (item: ReviewItem) => void }) {
  if (items.length === 0) return <EmptyState title="Nenhuma avaliação encontrada." />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <MiniStat icon={Star} label="Média" value={stats.avg.toFixed(1)} />
        <MiniStat icon={MessageSquare} label="Total" value={String(stats.total)} />
        <MiniStat icon={Bell} label="Pendentes" value={String(stats.pending)} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {items.map(item => (
          <div key={item.id} className={`${subtleSurfaceClass} p-4`}>
            <div className="flex items-start justify-between gap-3">
              <Person name={item.author} detail={item.email} />
              <Badge tone={item.approved ? 'green' : 'yellow'}>{item.approved ? 'Aprovada' : 'Pendente'}</Badge>
            </div>
            <div className="mt-3 flex gap-0.5 text-yellow-500">
              {[1, 2, 3, 4, 5].map(star => <Star key={star} className={`h-4 w-4 ${star <= Number(item.rating || 0) ? 'fill-current' : 'opacity-25'}`} />)}
            </div>
            <p className="mt-3 text-sm leading-relaxed text-zinc-600">{item.text || 'Sem texto.'}</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-zinc-500">{fmtDateTime(item.createdAt)}</span>
              <div className="flex gap-2">
                <button className={outlineButtonClass} onClick={() => onApprove(item, !item.approved)}>{item.approved ? 'Ocultar' : 'Aprovar'}</button>
                <button className={outlineButtonClass} onClick={() => onDelete(item)}>Remover</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function BugsPanel({ items, onStatus }: { items: BugItem[]; onStatus: (item: BugItem, status: BugItem['status']) => void }) {
  if (items.length === 0) return <EmptyState title="Nenhum bug reportado." />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map(item => (
        <div key={item.id} className={`${subtleSurfaceClass} p-4`}>
          <div className="flex items-start justify-between gap-3">
            <Person name={item.userName || 'Usuário'} detail={item.userEmail || 'Sem e-mail'} />
            <span className={`rounded-full border px-2 py-1 text-[10px] font-medium ${statusBadge(item.status)}`}>{statusLabel(item.status)}</span>
          </div>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-800">{item.description}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-zinc-500">
            <span className="truncate">URL: {item.url || '-'}</span>
            <span>{item.imageCount} anexos</span>
          </div>
          {item.userAgent && <p className="mt-2 truncate text-xs text-zinc-400">{item.userAgent}</p>}
          {item.images && item.images.length > 0 && (
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {item.images.map((image, index) => (
                <a key={`${item.id}-${index}`} href={image} target="_blank" rel="noopener noreferrer" className="block h-16 w-24 shrink-0 overflow-hidden rounded-md border border-zinc-200 bg-white">
                  <img src={image} alt="Anexo do bug" className="h-full w-full object-cover" />
                </a>
              ))}
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">{fmtDateTime(item.createdAt)}</span>
            <div className="flex gap-2">
              {item.url && (
                <a href={item.url} target="_blank" rel="noopener noreferrer" className={outlineButtonClass}>
                  <ExternalLink className="h-4 w-4" />
                  Abrir
                </a>
              )}
              <button className={outlineButtonClass} onClick={() => onStatus(item, 'pending')}>Pendente</button>
              <button className={outlineButtonClass} onClick={() => onStatus(item, 'in_progress')}>Analisar</button>
              <button className={outlineButtonClass} onClick={() => onStatus(item, 'resolved')}>Resolver</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function CouponCreator({
  draft,
  isOpen,
  isSaving,
  onToggle,
  onChange,
  onSubmit
}: {
  draft: CouponDraft;
  isOpen: boolean;
  isSaving: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<CouponDraft>) => void;
  onSubmit: (event: React.FormEvent) => void;
}) {
  return (
    <div className="mb-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-zinc-950">Criar cupom</p>
          <p className="text-xs text-zinc-500">Disponibilize desconto e controle limites de uso.</p>
        </div>
        <button type="button" className={outlineButtonClass} onClick={onToggle}>
          {isOpen ? 'Fechar' : 'Novo cupom'}
        </button>
      </div>

      {isOpen && (
        <form onSubmit={onSubmit} className="mt-4 grid gap-3 lg:grid-cols-6">
          <label className="lg:col-span-2">
            <span className="mb-1 block text-xs font-medium text-zinc-500">Codigo</span>
            <input
              value={draft.code}
              onChange={(event) => onChange({ code: event.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
              placeholder="PROMO10"
              className={`${inputClass} bg-white`}
              required
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-zinc-500">Tipo</span>
            <select value={draft.type} onChange={(event) => onChange({ type: event.target.value as CouponDraft['type'] })} className={`${inputClass} bg-white`}>
              <option value="fixed">Valor fixo</option>
              <option value="percentage">Percentual</option>
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-zinc-500">Desconto</span>
            <input value={draft.value} onChange={(event) => onChange({ value: event.target.value })} type="number" min="0.01" step="0.01" className={`${inputClass} bg-white`} required />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-zinc-500">Limite</span>
            <input value={draft.maxUses} onChange={(event) => onChange({ maxUses: event.target.value })} type="number" min="1" step="1" className={`${inputClass} bg-white`} required />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-zinc-500">Por usuario</span>
            <input value={draft.maxUsesPerUser} onChange={(event) => onChange({ maxUsesPerUser: event.target.value })} type="number" min="1" step="1" className={`${inputClass} bg-white`} required />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-zinc-500">Comissao</span>
            <input value={draft.commissionPerUse} onChange={(event) => onChange({ commissionPerUse: event.target.value })} type="number" min="0" step="0.01" className={`${inputClass} bg-white`} />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-zinc-500">PIN afiliado</span>
            <input value={draft.pin} onChange={(event) => onChange({ pin: event.target.value.replace(/\D/g, '').slice(0, 8) })} inputMode="numeric" placeholder="opcional" className={`${inputClass} bg-white`} />
          </label>
          <label className="flex h-10 items-center gap-2 self-end rounded-full border border-zinc-200 bg-white px-3 text-sm text-zinc-700">
            <input type="checkbox" checked={draft.isActive} onChange={(event) => onChange({ isActive: event.target.checked })} className="h-4 w-4" />
            Ativo
          </label>
          <div className="flex items-end lg:col-span-2">
            <button disabled={isSaving} className={`${primaryButtonClass} w-full`}>
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              Criar cupom
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function CouponsTable({ items, onResetPin }: { items: CouponItem[]; onResetPin?: (code: string) => void }) {
  if (items.length === 0) return <EmptyState title="Nenhum cupom encontrado." />;
  return (
    <>
      <DesktopTable headers={['Cupom', 'Tipo', 'Uso', 'Comissão', 'Status', 'Criado em']}>
        {items.map(item => (
          <tr key={item.code} className="border-b border-zinc-100 last:border-0 hover:bg-zinc-50">
            <td className="p-3 font-mono text-xs font-bold">{item.code}{onResetPin && <button type="button" className="ml-2 text-blue-700" onClick={() => onResetPin(item.code)}>Redefinir PIN</button>}</td>
            <td className="p-3">{item.type === 'percentage' ? `${item.value}%` : money.format(Number(item.value || 0))}</td>
            <td className="p-3 text-zinc-500">{item.usageCount}/{item.maxUses}</td>
            <td className="p-3">{money.format(Number(item.commissionPerUse || 0))}</td>
            <td className="p-3"><Badge tone={item.isActive ? 'green' : 'red'}>{item.isActive ? 'Ativo' : 'Inativo'}</Badge></td>
            <td className="p-3 text-zinc-500">{fmtDate(item.createdAt)}</td>
          </tr>
        ))}
      </DesktopTable>
      <div className="space-y-3 sm:hidden">
        {items.map(item => (
          <MobileCard key={item.code}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-bold">{item.code}</p>{onResetPin && <button type="button" className="mt-2 text-xs text-blue-700" onClick={() => onResetPin(item.code)}>Redefinir PIN</button>}
                <p className="mt-1 text-xs text-zinc-500">{item.usageCount}/{item.maxUses} usos</p>
              </div>
              <Badge tone={item.isActive ? 'green' : 'red'}>{item.isActive ? 'Ativo' : 'Inativo'}</Badge>
            </div>
            <div className="mt-3 flex items-center justify-between text-sm">
              <span>{item.type === 'percentage' ? `${item.value}%` : money.format(Number(item.value || 0))}</span>
              <span className="text-zinc-500">{money.format(Number(item.commissionPerUse || 0))} comissão</span>
            </div>
          </MobileCard>
        ))}
      </div>
    </>
  );
}

function SitesTable({ items }: { items: SiteItem[] }) {
  if (items.length === 0) return <EmptyState title="Nenhum site currículo publicado." />;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map(item => (
        <div key={item.id} className={`${subtleSurfaceClass} p-4`}>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-semibold">{item.slug || 'sem-slug'}.velcurriculo.com.br</p>
              <p className="mt-1 text-sm text-zinc-500">{item.title || 'Sem título público'}</p>
            </div>
            <Badge tone={item.isPublished ? 'green' : 'yellow'}>{item.isPublished ? 'Publicado' : 'Privado'}</Badge>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-xs text-zinc-500">Atualizado {fmtDate(item.updatedAt)}</span>
            {item.slug && (
              <a href={`https://${item.slug}.velcurriculo.com.br`} target="_blank" rel="noopener noreferrer" className={outlineButtonClass}>
                <ExternalLink className="h-4 w-4" /> Abrir
              </a>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function ActivityPanel({ items }: { items: AdminActivity[] }) {
  if (items.length === 0) return <EmptyState title="Nenhuma atividade recente." />;
  const compacted = compactActivities(items);
  const entities = new Set(items.map(item => item.entity)).size;
  const unread = items.filter(item => !item.is_read).length;
  return (
    <div className={`${surfaceClass} p-4`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <SectionTitle icon={Bell} title="Atividade recente" subtitle="Eventos administrativos compactados por origem" />
        <div className="grid grid-cols-3 gap-2 lg:min-w-[360px]">
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Eventos</p>
            <p className="mt-1 text-lg font-semibold">{items.length}</p>
          </div>
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Origens</p>
            <p className="mt-1 text-lg font-semibold">{entities}</p>
          </div>
          <div className="rounded-lg border border-zinc-100 bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Novos</p>
            <p className="mt-1 text-lg font-semibold">{unread}</p>
          </div>
        </div>
      </div>
      <div className="mt-4 space-y-3">
        {compacted.map(item => {
          const copy = activityText(item);
          return (
          <div key={item.id} className="flex gap-3 rounded-lg border border-zinc-100 bg-zinc-50 p-4">
            <Bell className="mt-1 h-4 w-4 shrink-0 text-zinc-500" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{copy.title}</p>
                {item.count > 1 && <Badge tone="blue">{item.count}x</Badge>}
              </div>
              <p className="truncate text-sm text-zinc-600">{copy.detail}</p>
              <p className="mt-1 text-xs text-zinc-500">{fmtDateTime(item.created_at)}</p>
            </div>
            <ChevronRight className="h-4 w-4 text-zinc-400" />
          </div>
          );
        })}
      </div>
    </div>
  );
}

function MiniStat({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-zinc-500">{label}</p>
          <p className="mt-0.5 text-2xl font-semibold text-zinc-950">{value}</p>
        </div>
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100">
          <Icon className="h-5 w-5 text-zinc-600" />
        </div>
      </div>
    </div>
  );
}

function Person({ name, detail }: { name?: string; detail?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs font-semibold text-zinc-500">
        {initials(name)}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{name || 'Sem nome'}</p>
        {detail && <p className="truncate text-xs text-zinc-500">{detail}</p>}
      </div>
    </div>
  );
}

export default AdminDashboardV2;
