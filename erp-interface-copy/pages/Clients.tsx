import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { Search, Filter, Mail, Pencil, Plus, X, User, Briefcase, Phone, Calendar, Target, Image as ImageIcon, Upload, Trash2, Loader2, Users, TrendingUp, Gift, CreditCard, ChevronDown, ChevronUp, Crown, AlertTriangle, AlertCircle, BarChart3, Shield, HelpCircle, UserCheck, UserMinus, Clock, Settings, RotateCcw, Info, ToggleRight, Play, Download, MapPin, CheckCircle2, ArrowUpDown, Flame, FileSpreadsheet, Zap, Heart, Star, PenTool } from 'lucide-react';
import { Client, TeamMember, Contract, Subscription, SubscriptionPlan, ClientUnitSettings, ClientReview, TattooProject, TattooProjectPayment, TattooProjectSession } from '../types';
import { getClientUnitSettings, saveClientUnitSettings } from '../hooks/useClientReassignment';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { getTattooProjectPayments, getTattooProjects, getTattooProjectSessions, saveClient, deleteClient, saveSubscription } from '../lib/dataService';
import { uploadBase64Image, isBase64 } from '../lib/storage';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { Modal } from '../components/ui/Modal';

type ClientFilter = 'all' | 'active' | 'subscribers' | 'noPlan' | 'birthday' | 'inactive' | 'noVisit';
type ClientSort = 'name' | 'visits_desc' | 'lastVisit_desc' | 'lastVisit_asc' | 'ltv_desc';
type EngagementLevel = 'loyal' | 'frequent' | 'occasional' | 'at_risk' | 'lost';

const PAGE_SIZE = 30;
const activeProjectStatuses = new Set(['draft', 'quoted', 'approved', 'in_progress', 'paused']);

const projectStatusLabels: Record<string, string> = {
  draft: 'Rascunho',
  quoted: 'Orçado',
  approved: 'Aprovado',
  in_progress: 'Em andamento',
  paused: 'Pausado',
  completed: 'Concluído',
  cancelled: 'Cancelado',
};

const WhatsAppIcon = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 32 32" aria-hidden="true" className={className} fill="currentColor">
    <path d="M16.04 3.2c-7.02 0-12.73 5.7-12.73 12.72 0 2.24.58 4.43 1.69 6.35L3.2 28.8l6.69-1.75a12.7 12.7 0 0 0 6.15 1.57h.01c7.02 0 12.73-5.7 12.73-12.72S23.06 3.2 16.04 3.2Zm0 23.28h-.01c-1.86 0-3.68-.5-5.28-1.44l-.38-.23-3.97 1.04 1.06-3.87-.25-.4a10.52 10.52 0 0 1-1.61-5.66c0-5.76 4.69-10.45 10.45-10.45 2.79 0 5.41 1.09 7.38 3.06a10.37 10.37 0 0 1 3.06 7.38c0 5.76-4.69 10.57-10.45 10.57Zm5.73-7.83c-.31-.16-1.85-.91-2.14-1.02-.29-.1-.5-.16-.71.16-.21.31-.81 1.02-.99 1.23-.18.21-.37.23-.68.08-.31-.16-1.32-.49-2.52-1.55-.93-.83-1.56-1.86-1.75-2.17-.18-.31-.02-.48.14-.64.14-.14.31-.37.47-.55.16-.18.21-.31.31-.52.1-.21.05-.39-.03-.55-.08-.16-.71-1.72-.97-2.35-.26-.62-.52-.53-.71-.54h-.6c-.21 0-.55.08-.84.39-.29.31-1.1 1.08-1.1 2.64s1.13 3.06 1.29 3.27c.16.21 2.23 3.4 5.4 4.77.75.32 1.34.52 1.8.66.76.24 1.45.21 1.99.13.61-.09 1.85-.76 2.11-1.49.26-.73.26-1.36.18-1.49-.08-.13-.29-.21-.6-.37Z" />
  </svg>
);

const ENGAGEMENT_CONFIG: Record<EngagementLevel, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
  loyal: { label: 'Fiel', color: 'text-emerald-500', bg: 'bg-emerald-500/10', icon: <Heart size={10} /> },
  frequent: { label: 'Frequente', color: 'text-blue-500', bg: 'bg-blue-500/10', icon: <Zap size={10} /> },
  occasional: { label: 'Ocasional', color: 'text-muted-foreground', bg: 'bg-muted', icon: <Clock size={10} /> },
  at_risk: { label: 'Em risco', color: 'text-amber-500', bg: 'bg-amber-500/10', icon: <AlertTriangle size={10} /> },
  lost: { label: 'Perdido', color: 'text-red-500', bg: 'bg-red-500/10', icon: <AlertCircle size={10} /> },
};

interface ClientsProps {
  clients: Client[];
  setClients: (valueOrFn: Client[] | ((prev: Client[]) => Client[])) => void;
  members: TeamMember[];
  contracts: Contract[];
  globalSearchTerm?: string;
  currentUser: TeamMember;
}

export const Clients: React.FC<ClientsProps> = ({ clients, setClients, members, contracts, globalSearchTerm, currentUser }) => {


  // Permissions
  const { permissions: contextPermissions, subscriptions, subscriptionPlans, clientReviews } = useAppData();
  const { selectedUnitId, filteredComandas: comandas } = useFilteredData();
  const { canViewAllData, canDelete } = usePermissions(currentUser, contextPermissions);
  const viewAll = canViewAllData('/clients');
  const canDeleteClient = canDelete('/clients');

  // Search & Modal State
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'clients' | 'indicators' | 'settings'>('clients');
  const [unitSettings, setUnitSettings] = useState<ClientUnitSettings>(getClientUnitSettings);
  const [statusInfoOpen, setStatusInfoOpen] = useState(false);
  const [subSectionOpen, setSubSectionOpen] = useState(false);
  const [showAddDropdown, setShowAddDropdown] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importSearch, setImportSearch] = useState('');
  const [importSelected, setImportSelected] = useState<Set<string>>(new Set());
  const [importLoading, setImportLoading] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  // ═══ NEW: Pagination, Filter, Sort state ═══
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeFilter, setActiveFilter] = useState<ClientFilter>('all');
  const [sortBy, setSortBy] = useState<ClientSort>('name');
  const [showSortDropdown, setShowSortDropdown] = useState(false);

  // Unit context
  const { units } = useAppData();
  const isFilteringUnit = selectedUnitId !== 'all';
  const selectedUnit = units.find(u => u.id === selectedUnitId);

  // Unit-filtered subscriptions
  const unitSubscriptions = useMemo(() =>
    isFilteringUnit ? subscriptions.filter(s => s.unitId === selectedUnitId) : subscriptions,
    [subscriptions, selectedUnitId, isFilteringUnit]);

  // ALL clients (unfiltered -- for import modal)
  const { clients: allClients } = useAppData();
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
    }).catch((error) => {
      console.warn('[Clients] Tattoo project data unavailable:', error);
      if (!alive) return;
      setTattooProjects([]);
      setTattooProjectSessions([]);
      setTattooProjectPayments([]);
    });
    return () => { alive = false; };
  }, []);

  const projectsByClient = useMemo(() => {
    const map = new Map<string, TattooProject[]>();
    tattooProjects.forEach(project => {
      const rows = map.get(project.clientId) || [];
      rows.push(project);
      map.set(project.clientId, rows);
    });
    map.forEach(rows => rows.sort((a, b) => new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime()));
    return map;
  }, [tattooProjects]);

  const sessionsByProject = useMemo(() => {
    const map = new Map<string, TattooProjectSession[]>();
    tattooProjectSessions.forEach(session => {
      const rows = map.get(session.projectId) || [];
      rows.push(session);
      map.set(session.projectId, rows);
    });
    map.forEach(rows => rows.sort((a, b) => String(a.scheduledDate || '').localeCompare(String(b.scheduledDate || '')) || String(a.startTime || '').localeCompare(String(b.startTime || ''))));
    return map;
  }, [tattooProjectSessions]);

  const paymentsByProject = useMemo(() => {
    const map = new Map<string, TattooProjectPayment[]>();
    tattooProjectPayments.forEach(payment => {
      const rows = map.get(payment.projectId) || [];
      rows.push(payment);
      map.set(payment.projectId, rows);
    });
    return map;
  }, [tattooProjectPayments]);

  // Theme Helpers (semantic tokens)
  const textMain = 'text-foreground';
  const textSub = 'text-muted-foreground';
  const bgCard = 'bg-card';
  const borderCol = 'border-border';
  const bgInput = 'bg-transparent';
  const shadowClass = '';
  const inputCls = 'bg-transparent border border-input text-foreground rounded-lg p-2.5 text-sm focus:ring-1 focus:ring-primary outline-none';
  const labelCls = 'text-muted-foreground';

  // ═══ Engagement Score Helper ═══
  const getEngagement = useCallback((client: Client): EngagementLevel => {
    const now = Date.now();
    const DAY = 86400000;
    const daysSince = client.lastVisit ? (now - new Date(client.lastVisit).getTime()) / DAY : 999;
    const hasProject = (projectsByClient.get(client.id) || []).some(project => activeProjectStatuses.has(project.status));
    const hasSub = subscriptions.some(s => s.clientId === client.id && s.status === 'active');
    const visits = client.totalVisits || 0;
    if (daysSince > 90) return 'lost';
    if (daysSince > 30) return 'at_risk';
    if ((hasProject || hasSub) && visits >= 4) return 'loyal';
    if (visits >= 2) return 'frequent';
    return 'occasional';
  }, [subscriptions, projectsByClient]);



  // Sync Global Search with Local Search
  useEffect(() => {
    if (globalSearchTerm !== undefined) {
      setSearchQuery(globalSearchTerm);
    }
  }, [globalSearchTerm]);

  // File Input Ref
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: '',
    company: '',
    status: 'Active' as Client['status'],
    origin: '',
    email: '',
    phone: '',
    segment: '',
    image: '',
    salesExecutiveId: '',
    // Field Service fields
    birthday: '',
    gender: '' as string,
    cpfCnpj: '',
    preferredTechnicianId: '',
  });

  // Subscription form state
  const [subFormData, setSubFormData] = useState({
    planId: '',
    status: 'active' as Subscription['status'],
    paymentMethod: '' as string,
    cardBrand: '',
    cardLast4: '',
    billingEmail: '',
    paymentDay: 5,
    autoRenew: true,
    startDate: new Date().toISOString().split('T')[0],
  });

  const editingClient = useMemo(() => {
    if (!editingId) return null;
    return clients.find(client => client.id === editingId) || null;
  }, [editingId, clients]);

  // Client's subscription
  const clientSubscription = useMemo(() => {
    if (!editingId) return null;
    return subscriptions.find(s => s.clientId === editingId) || null;
  }, [editingId, subscriptions]);

  const selectedClientReviews = useMemo(() => {
    if (!editingId) return [] as ClientReview[];
    return clientReviews
      .filter(review => review.clientId === editingId)
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [editingId, clientReviews]);

  const selectedReviewAverage = useMemo(() => {
    if (!selectedClientReviews.length) return 0;
    return selectedClientReviews.reduce((sum, review) => sum + (Number(review.rating) || 0), 0) / selectedClientReviews.length;
  }, [selectedClientReviews]);

  const selectedClientProjects = useMemo(() => {
    if (!editingId) return [] as TattooProject[];
    return projectsByClient.get(editingId) || [];
  }, [editingId, projectsByClient]);

  const selectedProjectTotals = useMemo(() => {
    const activeProjects = selectedClientProjects.filter(project => activeProjectStatuses.has(project.status));
    const balance = selectedClientProjects.reduce((sum, project) => sum + Number(project.balanceAmount || 0), 0);
    const remainingSessions = selectedClientProjects.reduce((sum, project) => sum + Number(project.remainingSessions || 0), 0);
    const remainingHours = selectedClientProjects.reduce((sum, project) => sum + Number(project.remainingHours || 0), 0);
    return { activeProjects, balance, remainingSessions, remainingHours };
  }, [selectedClientProjects]);

  // Filter Logic
  const filteredClients = useMemo(() => {
    let data = clients;
    if (!viewAll) {
      data = data.filter(client => client.salesExecutiveId === currentUser.id);
    }
    // Text search
    const query = searchQuery.toLowerCase();
    if (query) {
      data = data.filter(client =>
        (client.name || '').toLowerCase().includes(query) ||
        (client.company || '').toLowerCase().includes(query) ||
        (client.email || '').toLowerCase().includes(query) ||
        (client.phone || '').includes(query) ||
        (client.cpfCnpj || '').includes(query)
      );
    }
    // Smart filters
    const now = Date.now();
    const DAY = 86400000;
    if (activeFilter === 'active') data = data.filter(c => c.status === 'Active');
    else if (activeFilter === 'subscribers') data = data.filter(c => (projectsByClient.get(c.id) || []).some(project => activeProjectStatuses.has(project.status)));
    else if (activeFilter === 'noPlan') data = data.filter(c => !(projectsByClient.get(c.id) || []).some(project => activeProjectStatuses.has(project.status)));
    else if (activeFilter === 'birthday') {
      const month = new Date().getMonth();
      data = data.filter(c => {
        if (!c.birthday) return false;
        const bMonth = new Date(c.birthday + 'T00:00:00').getMonth();
        return bMonth === new Date().getMonth();
      });
    }
    else if (activeFilter === 'inactive') data = data.filter(c => { const d = c.lastVisit ? (now - new Date(c.lastVisit).getTime()) / DAY : 999; return d > 90; });
    else if (activeFilter === 'noVisit') data = data.filter(c => !c.totalVisits || c.totalVisits === 0);
    // Sorting
    data = [...data].sort((a, b) => {
      switch (sortBy) {
        case 'name': return (a.name || '').localeCompare(b.name || '');
        case 'visits_desc': return (b.totalVisits || 0) - (a.totalVisits || 0);
        case 'lastVisit_desc': return new Date(b.lastVisit || 0).getTime() - new Date(a.lastVisit || 0).getTime();
        case 'lastVisit_asc': return new Date(a.lastVisit || 0).getTime() - new Date(b.lastVisit || 0).getTime();
        case 'ltv_desc': {
          const ltvA = contracts.filter(c => c.clientId === a.id && c.status === 'Active').reduce((acc, c) => acc + c.monthlyValue * c.contractDuration + c.setupValue, 0);
          const ltvB = contracts.filter(c => c.clientId === b.id && c.status === 'Active').reduce((acc, c) => acc + c.monthlyValue * c.contractDuration + c.setupValue, 0);
          return ltvB - ltvA;
        }
        default: return 0;
      }
    });
    return data;
  }, [clients, searchQuery, viewAll, currentUser.id, activeFilter, sortBy, subscriptions, contracts, projectsByClient]);

  // Reset pagination on search/filter/sort change
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [searchQuery, activeFilter, sortBy]);

  // Visible (paginated) clients
  const visibleClients = useMemo(() => filteredClients.slice(0, visibleCount), [filteredClients, visibleCount]);

  // ═══ CSV Export Helper ═══
  const handleExportCSV = useCallback(() => {
    const headers = ['Nome', 'Telefone', 'Email', 'CPF/CNPJ', 'Status', 'Gênero', 'Projetos ativos', 'Saldo projetos', 'Última Visita', 'Total Visitas', 'Engajamento'];
    const rows = filteredClients.map(c => {
      const activeProjects = (projectsByClient.get(c.id) || []).filter(project => activeProjectStatuses.has(project.status));
      const eng = getEngagement(c);
      return [
        c.name || '', c.phone || '', c.email || '', c.cpfCnpj || '',
        c.status || '', c.gender || '', String(activeProjects.length), formatCurrency(activeProjects.reduce((sum, project) => sum + Number(project.balanceAmount || 0), 0)),
        c.lastVisit ? new Date(c.lastVisit).toLocaleDateString('pt-BR') : 'Nunca',
        String(c.totalVisits || 0), ENGAGEMENT_CONFIG[eng].label,
      ];
    });
    const csv = [headers, ...rows].map(r => r.map(v => `"${v}"`).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `clientes_${new Date().toISOString().split('T')[0]}.csv`;
    a.click(); URL.revokeObjectURL(url);
    toast.success('Exportado', `${rows.length} clientes exportados para CSV.`);
  }, [filteredClients, projectsByClient, getEngagement, toast]);

  // Form validation - required fields
  const isFormValid = useMemo(() => {
    return (formData.name ?? '').trim() !== '' && (formData.phone ?? '').trim() !== '';
  }, [formData.name, formData.phone]);

  // KPI calculations
  const kpis = useMemo(() => {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const currentMonth = now.getMonth();

    const activeClients = clients.filter(c => c.status === 'Active').length;
    const newClients30d = clients.filter(c => {
      // Approximate: no createdAt on Client type, so use all
      return c.status === 'Active' || c.status === 'Lead';
    }).length;

    const activeProjects = tattooProjects.filter(project => activeProjectStatuses.has(project.status) && (!isFilteringUnit || project.unitId === selectedUnitId));
    const projectBalance = activeProjects.reduce((acc, project) => acc + Number(project.balanceAmount || 0), 0);

    const birthdaysThisMonth = clients.filter(c => {
      if (!c.birthday) return false;
      const bMonth = new Date(c.birthday + 'T00:00:00').getMonth();
      return bMonth === currentMonth;
    }).length;

    return { total: clients.length, activeClients, activeProjects: activeProjects.length, projectBalance, birthdaysThisMonth };
  }, [clients, tattooProjects, selectedUnitId, isFilteringUnit]);

  // Helpers
  const formatCurrency = (val: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
  const safeText = (value: unknown) => (typeof value === 'string' ? value : '');

  useEffect(() => {
    if (!editingClient) return;
    const currentPreferredBarberId = safeText(editingClient.preferredTechnicianId);
    setFormData(prev => (
      prev.preferredTechnicianId === currentPreferredBarberId
        ? prev
        : { ...prev, preferredTechnicianId: currentPreferredBarberId }
    ));
  }, [editingClient?.preferredTechnicianId]);

  const handleOpenModal = (client?: Client) => {
    if (client) {
      setEditingId(client.id);
      setFormData({
        name: safeText(client.name),
        company: safeText(client.company),
        status: client.status || 'Active',
        origin: safeText(client.origin),
        email: safeText(client.email),
        phone: safeText(client.phone),
        segment: safeText(client.segment),
        image: safeText(client.image),
        salesExecutiveId: safeText(client.salesExecutiveId),
        birthday: safeText(client.birthday),
        gender: safeText(client.gender),
        cpfCnpj: safeText(client.cpfCnpj),
        preferredTechnicianId: safeText(client.preferredTechnicianId),
      });
      // Load subscription data
      const sub = subscriptions.find(s => s.clientId === client.id);
      if (sub) {
        setSubSectionOpen(true);
        setSubFormData({
          planId: sub.planId,
          status: sub.status,
          paymentMethod: sub.paymentMethod || '',
          cardBrand: sub.cardBrand || '',
          cardLast4: sub.cardLast4 || '',
          billingEmail: sub.billingEmail || '',
          paymentDay: sub.paymentDay || 5,
          autoRenew: sub.autoRenew ?? true,
          startDate: sub.startDate ? sub.startDate.split('T')[0] : new Date().toISOString().split('T')[0],
        });
      } else {
        setSubSectionOpen(false);
        setSubFormData({ planId: '', status: 'active', paymentMethod: '', cardBrand: '', cardLast4: '', billingEmail: '', paymentDay: 5, autoRenew: true, startDate: new Date().toISOString().split('T')[0] });
      }
    } else {
      setEditingId(null);
      setFormData({ name: '', company: '', status: 'Active', origin: '', email: '', phone: '', segment: '', image: '', salesExecutiveId: '', birthday: '', gender: '', cpfCnpj: '', preferredTechnicianId: '' });
      setSubSectionOpen(false);
      setSubFormData({ planId: '', status: 'active', paymentMethod: '', cardBrand: '', cardLast4: '', billingEmail: '', paymentDay: 5, autoRenew: true, startDate: new Date().toISOString().split('T')[0] });
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    let imageUrl = formData.image;
    if (formData.image && isBase64(formData.image)) {
      const uploadedUrl = await uploadBase64Image(formData.image, 'clients', `${Date.now()}_${formData.name.replace(/[^a-zA-Z0-9]/g, '_')}`);
      if (uploadedUrl) imageUrl = uploadedUrl;
      else imageUrl = '';
    }

    const existing = editingId ? clients.find(c => c.id === editingId) : null;
    const clientData: Client = {
      id: editingId || Date.now().toString(),
      name: formData.name,
      company: formData.company,
      status: formData.status,
      monthlyValue: existing?.monthlyValue || 0,
      setupValue: existing?.setupValue || 0,
      monthsActive: existing?.monthsActive || 0,
      totalValue: existing?.totalValue || 0,
      revenue: existing?.revenue || 0,
      origin: formData.origin,
      email: formData.email,
      phone: formData.phone,
      segment: formData.segment,
      lastContact: new Date().toISOString(),
      image: imageUrl,
      salesExecutiveId: formData.salesExecutiveId || undefined,
      birthday: formData.birthday || undefined,
      gender: (formData.gender as Client['gender']) || undefined,
      cpfCnpj: formData.cpfCnpj || undefined,
      preferredTechnicianId: formData.preferredTechnicianId || undefined,
      lastVisit: existing?.lastVisit,
      totalVisits: existing?.totalVisits || 0,
      unitId: existing?.unitId || (selectedUnitId !== 'all' ? selectedUnitId : undefined),
    };

    const result = await saveClient(clientData);
    if (!result.success) { toast.error('Erro ao salvar', result.error || 'Erro desconhecido'); return; }

    // Save legacy plan if section is open and planId is selected.
    if (subSectionOpen && subFormData.planId) {
      if (!formData.cpfCnpj?.trim()) {
        toast.error('CPF obrigatório', 'Para ativar um plano legado, o CPF/CNPJ é obrigatório.');
        return;
      }
      // Errata E3: Unit validation
      if (!selectedUnitId || selectedUnitId === 'all') {
        toast.error('Selecione uma unidade', 'É necessário selecionar uma unidade específica para salvar o plano legado.');
        return;
      }
      const existingSub = subscriptions.find(s => s.clientId === clientData.id);
      const subData: Subscription = {
        id: existingSub?.id || crypto.randomUUID(),
        planId: subFormData.planId,
        clientId: clientData.id,
        clientName: clientData.name,
        status: subFormData.status,
        startDate: subFormData.startDate,
        usesThisMonth: existingSub?.usesThisMonth || 0,
        paymentDay: subFormData.paymentDay,
        paymentMethod: (subFormData.paymentMethod as Subscription['paymentMethod']) || undefined,
        cardBrand: subFormData.cardBrand || undefined,
        cardLast4: subFormData.cardLast4 || undefined,
        billingEmail: subFormData.billingEmail || undefined,
        autoRenew: subFormData.autoRenew,
        unitId: selectedUnitId !== 'all' ? selectedUnitId : clientData.unitId,
      };
      await saveSubscription(subData);
      // F15: Warn that manual legacy plans from Clients page do not trigger ASAAS billing.
      if (!existingSub) {
        toast.info('Plano legado manual',
          'Este plano legado foi salvo localmente sem cobrança automática. Para cobrança por projeto, use pagamentos vinculados ao projeto.');
      }
    }

    if (editingId) {
      setClients(prev => prev.map(c => c.id === editingId ? clientData : c));
      toast.success('Cliente atualizado');
    } else {
      setClients(prev => [clientData, ...prev]);
      toast.success('Cliente adicionado');
    }
    setIsModalOpen(false);
  };

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: 'Excluir Cliente',
      message: 'Tem certeza que deseja excluir este cliente? Esta ação não pode ser desfeita.',
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar'
    });
    if (ok) {
      // Persistir no Supabase
      const result = await deleteClient(id);
      if (!result.success) {
        toast.error('Erro ao excluir', result.error || 'Erro desconhecido');
        return;
      }
      setClients(prev => prev.filter(c => c.id !== id));
      toast.success('Cliente excluído');
    }
  };

  const handleWhatsApp = (phone?: string | null) => {
    const cleanPhone = safeText(phone).replace(/\D/g, '');
    if (!cleanPhone) {
      toast.error('Telefone inválido', 'Este cliente não possui WhatsApp cadastrado.');
      return;
    }
    const phoneWithCountry = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`;
    window.open(`https://wa.me/${phoneWithCountry}`, '_blank');
  };

  // Image Upload Handlers
  const handleTriggerFileUpload = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, image: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    setFormData(prev => ({ ...prev, image: '' }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="animate-in slide-in-from-bottom-4 duration-500 relative">

      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Editar cliente' : 'Adicionar cliente'}
        description="Atualize dados de contato, preferências e acompanhe projetos do cliente."
        icon={<User className="w-5 h-5 text-primary" />}
        size="xl"
        footer={
          <>
            <button type="button" onClick={() => setIsModalOpen(false)} className="h-10 px-5 rounded-full text-sm font-medium border border-border text-foreground hover:bg-muted/50 transition-colors">Cancelar</button>
            <button type="submit" form="client-form" disabled={!isFormValid} className="h-10 px-5 rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50">{editingId ? 'Salvar alterações' : 'Cadastrar cliente'}</button>
          </>
        }
      >
            <form onSubmit={handleSave} id="client-form">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-start">
                <div className="min-w-0 space-y-4">
                  {/* Image */}
                  <div className="flex items-center gap-4 p-4 border border-border rounded-lg bg-muted/20">
                    <div className="w-16 h-16 rounded-full border border-border bg-card flex items-center justify-center overflow-hidden shrink-0">
                      {formData.image ? <img src={formData.image} alt="Preview" className="w-full h-full object-cover" /> : <ImageIcon size={28} className="text-muted-foreground" />}
                    </div>
                    <div className="flex-1">
                      <label className={`block text-sm font-bold ${textMain} mb-1`}>Foto de perfil</label>
                      <div className="flex gap-2">
                        <input type="file" accept="image/*" ref={fileInputRef} onChange={handleFileChange} className="hidden" />
                        <button type="button" onClick={handleTriggerFileUpload} className="px-3 py-1.5 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/30 rounded-full text-xs font-bold transition-colors flex items-center gap-1"><Upload size={12} /> Carregar</button>
                        {formData.image && <button type="button" onClick={handleRemoveImage} className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/25 rounded-full text-xs font-bold transition-colors flex items-center gap-1"><Trash2 size={12} /> Remover</button>}
                      </div>
                    </div>
                  </div>

                  {/* Name / CPF */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><User size={12} /> Nome *</label>
                      <input type="text" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="Ex: João Silva" required />
                    </div>
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><Shield size={12} /> CPF / CNPJ</label>
                      <input type="text" value={formData.cpfCnpj} onChange={e => setFormData({ ...formData, cpfCnpj: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="000.000.000-00" />
                    </div>
                  </div>

                  {/* Email / Phone */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><Mail size={12} /> Email</label>
                      <input type="email" value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="email@exemplo.com" />
                    </div>
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><Phone size={12} /> WhatsApp / Telefone *</label>
                      <input type="tel" value={formData.phone} onChange={e => setFormData({ ...formData, phone: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="(11) 99999-9999" required />
                    </div>
                  </div>

                  {/* Birthday / Gender */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><Gift size={12} /> Data de nascimento</label>
                      <input type="date" value={formData.birthday} onChange={e => setFormData({ ...formData, birthday: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} />
                    </div>
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><User size={12} /> Gênero</label>
                      <CustomDropdown
                        value={formData.gender}
                        onChange={v => setFormData({ ...formData, gender: v })}
                        options={[
                          { value: '', label: 'Selecione...' },
                          { value: 'M', label: 'Masculino' },
                          { value: 'F', label: 'Feminino' },
                          { value: 'O', label: 'Outro' },
                        ]}
                        placeholder="Selecione..."
                      />
                    </div>
                  </div>

                  {/* Preferred technician / Status */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><User size={12} /> Profissional preferido</label>
                      <CustomDropdown
                        value={formData.preferredTechnicianId}
                        onChange={v => setFormData({ ...formData, preferredTechnicianId: v })}
                        options={[
                          { value: '', label: 'Nenhum' },
                          ...members.filter(m => m.role === 'Technician' || m.role === 'Admin').map(m => ({ value: m.id, label: m.name, icon: <User size={12} /> }))
                        ]}
                        placeholder="Nenhum"
                      />
                    </div>
                    <div>
                      <label className={`block text-xs font-medium ${textSub} mb-1`}>Status</label>
                      <CustomDropdown
                        value={formData.status}
                        onChange={v => setFormData({ ...formData, status: v as Client['status'] })}
                        options={[
                          { value: 'Active', label: 'Ativo', dot: 'bg-emerald-500' },
                          { value: 'Lead', label: 'Lead (Potencial)', dot: 'bg-blue-500' },
                          { value: 'Inactive', label: 'Inativo', dot: 'bg-slate-400' },
                          { value: 'Churned', label: 'Cancelado (Churn)', dot: 'bg-red-500' },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Origin */}
                  <div>
                    <label className={`block text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}><Target size={12} /> Origem</label>
                    <input type="text" value={formData.origin} onChange={e => setFormData({ ...formData, origin: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="Ex: Google Ads" />
                  </div>

                  {/* LEGACY SUBSCRIPTION SECTION - Collapsible */}
                  <div className="rounded-lg border border-border overflow-hidden">
                    <button type="button" onClick={() => setSubSectionOpen(!subSectionOpen)} className="w-full flex items-center justify-between p-4 hover:bg-muted/50 transition-colors">
                      <span className="text-sm font-bold text-muted-foreground flex items-center gap-2"><CreditCard size={16} /> Plano legado</span>
                      {subSectionOpen ? <ChevronUp size={16} className={textSub} /> : <ChevronDown size={16} className={textSub} />}
                    </button>
                    {subSectionOpen && (
                      <div className="px-4 pb-4 space-y-3 border-t border-border">
                        <div className="pt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className={`block text-xs font-medium ${textSub} mb-1`}>Plano</label>
                            <CustomDropdown
                              value={subFormData.planId}
                              onChange={v => setSubFormData({ ...subFormData, planId: v })}
                              options={[
                                { value: '', label: 'Selecione um plano...' },
                                ...subscriptionPlans.filter(p => p.active).map(p => ({ value: p.id, label: `${p.name} - ${formatCurrency(p.price)}` }))
                              ]}
                              placeholder="Selecione um plano..."
                            />
                          </div>
                          <div>
                            <label className={`block text-xs font-medium ${textSub} mb-1`}>Status</label>
                            <CustomDropdown
                              value={subFormData.status}
                              onChange={v => setSubFormData({ ...subFormData, status: v as Subscription['status'] })}
                              options={[
                                { value: 'active', label: 'Ativo', dot: 'bg-emerald-500' },
                                { value: 'paused', label: 'Pausado', dot: 'bg-amber-500' },
                                { value: 'cancelled', label: 'Cancelado', dot: 'bg-red-500' },
                                { value: 'overdue', label: 'Inadimplente', dot: 'bg-red-400' },
                              ]}
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className={`block text-xs font-medium ${textSub} mb-1`}>Forma de pagamento</label>
                            <CustomDropdown
                              value={subFormData.paymentMethod}
                              onChange={v => setSubFormData({ ...subFormData, paymentMethod: v })}
                              options={[
                                { value: '', label: 'Selecione...' },
                                { value: 'credit', label: 'Cartão de crédito' },
                                { value: 'boleto', label: 'Boleto' },
                                { value: 'pix', label: 'PIX' },
                              ]}
                              placeholder="Selecione..."
                            />
                          </div>
                          {subFormData.paymentMethod === 'credit' && (
                            <>
                              <div>
                                <label className={`block text-xs font-medium ${textSub} mb-1`}>Bandeira</label>
                                <CustomDropdown
                                  value={subFormData.cardBrand}
                                  onChange={v => setSubFormData({ ...subFormData, cardBrand: v })}
                                  options={[
                                    { value: '', label: 'Selecione...' },
                                    { value: 'visa', label: 'Visa' },
                                    { value: 'mastercard', label: 'Mastercard' },
                                    { value: 'elo', label: 'Elo' },
                                    { value: 'amex', label: 'Amex' },
                                  ]}
                                  placeholder="Selecione..."
                                />
                              </div>
                              <div>
                                <label className={`block text-xs font-medium ${textSub} mb-1`}>Últimos 4 dígitos</label>
                                <input type="text" maxLength={4} value={subFormData.cardLast4} onChange={e => setSubFormData({ ...subFormData, cardLast4: e.target.value.replace(/\D/g, '') })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="0000" />
                              </div>
                            </>
                          )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className={`block text-xs font-medium ${textSub} mb-1`}>Email de cobrança</label>
                            <input type="email" value={subFormData.billingEmail} onChange={e => setSubFormData({ ...subFormData, billingEmail: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} placeholder="cobranca@email.com" />
                          </div>
                          <div>
                            <label className={`block text-xs font-medium ${textSub} mb-1`}>Dia de pagamento</label>
                            <input type="number" min={1} max={28} value={subFormData.paymentDay} onChange={e => setSubFormData({ ...subFormData, paymentDay: Number(e.target.value) })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} />
                          </div>
                          <div>
                            <label className={`block text-xs font-medium ${textSub} mb-1`}>Início</label>
                            <input type="date" value={subFormData.startDate} onChange={e => setSubFormData({ ...subFormData, startDate: e.target.value })} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2.5 text-sm ${textMain} focus:ring-1 focus:ring-primary outline-none`} />
                          </div>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer pt-1">
                          <input type="checkbox" checked={subFormData.autoRenew} onChange={e => setSubFormData({ ...subFormData, autoRenew: e.target.checked })} className="w-4 h-4 rounded border-input text-primary focus:ring-primary" />
                          <span className={`text-sm ${textMain}`}>Renovação automática</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-4">
                  {editingId && (
                    <div className="p-4 rounded-lg border border-primary/20 bg-primary/5 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-bold text-primary flex items-center gap-2"><PenTool size={14} /> Projetos de tatuagem</h4>
                        <span className="rounded-full border border-primary/20 bg-card px-2.5 py-1 text-xs font-bold text-primary">
                          {selectedClientProjects.length}
                        </span>
                      </div>

                      {selectedClientProjects.length > 0 ? (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-lg border border-border bg-card p-2">
                              <span className={`block text-[10px] ${textSub}`}>Ativos</span>
                              <span className={`mt-0.5 block text-sm font-bold ${textMain}`}>{selectedProjectTotals.activeProjects.length}</span>
                            </div>
                            <div className="rounded-lg border border-border bg-card p-2">
                              <span className={`block text-[10px] ${textSub}`}>Saldo</span>
                              <span className="mt-0.5 block text-sm font-bold text-primary">{formatCurrency(selectedProjectTotals.balance)}</span>
                            </div>
                            <div className="rounded-lg border border-border bg-card p-2">
                              <span className={`block text-[10px] ${textSub}`}>Sessões restantes</span>
                              <span className={`mt-0.5 block text-sm font-bold ${textMain}`}>{selectedProjectTotals.remainingSessions}</span>
                            </div>
                            <div className="rounded-lg border border-border bg-card p-2">
                              <span className={`block text-[10px] ${textSub}`}>Horas restantes</span>
                              <span className={`mt-0.5 block text-sm font-bold ${textMain}`}>{selectedProjectTotals.remainingHours.toFixed(1)}h</span>
                            </div>
                          </div>

                          <div className="space-y-2">
                            {selectedClientProjects.slice(0, 3).map(project => {
                              const sessions = sessionsByProject.get(project.id) || [];
                              const payments = paymentsByProject.get(project.id) || [];
                              const nextSession = sessions.find(session => ['planned', 'scheduled', 'in_service'].includes(session.status) && session.scheduledDate);
                              const received = payments.filter(payment => payment.status === 'received').reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
                              return (
                                <div key={project.id} className="rounded-lg border border-border bg-card p-3">
                                  <div className="mb-2 flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className={`truncate text-xs font-bold ${textMain}`}>{project.title}</p>
                                      <p className={`mt-0.5 text-[10px] ${textSub}`}>{projectStatusLabels[project.status] || project.status}</p>
                                    </div>
                                    <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                      {project.completedSessions}/{project.plannedSessions}
                                    </span>
                                  </div>
                                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                                    <div
                                      className="h-full rounded-full bg-primary"
                                      style={{ width: `${Math.min(100, Math.round((project.completedSessions / Math.max(project.plannedSessions, 1)) * 100))}%` }}
                                    />
                                  </div>
                                  <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] text-muted-foreground">
                                    <span>Recebido <strong className="block text-foreground">{formatCurrency(received || project.paidAmount)}</strong></span>
                                    <span>Saldo <strong className="block text-foreground">{formatCurrency(project.balanceAmount)}</strong></span>
                                  </div>
                                  {nextSession && (
                                    <p className="mt-2 text-[10px] text-muted-foreground">
                                      Próxima: <strong className="text-foreground">{nextSession.scheduledDate}{nextSession.startTime ? ` às ${nextSession.startTime}` : ''}</strong>
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border bg-card p-4 text-center">
                          <PenTool size={18} className="mx-auto mb-2 text-muted-foreground" />
                          <p className="text-xs text-muted-foreground">Nenhum projeto vinculado a este cliente.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Metrics (edit only) */}
                  {editingId && (() => {
                    const c = editingClient;
                    const sub = subscriptions.find(s => s.clientId === editingId);
                    const plan = sub ? subscriptionPlans.find(p => p.id === sub.planId) : null;
                    return (
                      <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                        <h4 className="text-sm font-bold text-primary flex items-center gap-2"><BarChart3 size={14} /> Resumo do cliente</h4>
                        <div className="space-y-2">
                          <div className="flex justify-between text-sm"><span className={textSub}>Total de visitas</span><span className={`font-semibold ${textMain}`}>{c?.totalVisits || 0}</span></div>
                          <div className="flex justify-between text-sm"><span className={textSub}>Última visita</span><span className={`font-semibold ${textMain}`}>{c?.lastVisit ? new Date(c.lastVisit).toLocaleDateString('pt-BR') : 'Nunca'}</span></div>
                          {sub && plan && (
                            <>
                              <div className="my-2 border-t border-border" />
                              <div className="flex justify-between text-sm"><span className={textSub}>Plano legado</span><span className="font-semibold text-primary">{plan.name}</span></div>
                              <div className="flex justify-between text-sm"><span className={textSub}>Valor</span><span className={`font-semibold ${textMain}`}>{formatCurrency(plan.price)}/mês</span></div>
                              <div className="flex justify-between text-sm"><span className={textSub}>Status</span><span className={`px-2 py-0.5 rounded-full text-xs font-bold uppercase border ${sub.status === 'active' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' : sub.status === 'pending_payment' ? 'bg-blue-500/15 text-blue-400 border-blue-500/25' : sub.status === 'overdue' ? 'bg-red-500/15 text-red-400 border-red-500/25' : sub.status === 'paused' ? 'bg-yellow-500/15 text-yellow-400 border-yellow-500/25' : 'bg-muted text-muted-foreground border-border'}`}>{sub.status === 'active' ? 'Ativo' : sub.status === 'pending_payment' ? 'Aguardando pagamento' : sub.status === 'overdue' ? 'Inadimplente' : sub.status === 'paused' ? 'Pausado' : 'Cancelado'}</span></div>
                              {sub.cardBrand && <div className="flex justify-between text-sm"><span className={textSub}>Cartão</span><span className={`font-semibold ${textMain}`}>{sub.cardBrand.toUpperCase()} *{sub.cardLast4}</span></div>}
                              <div className="flex justify-between text-sm"><span className={textSub}>Usos no mês</span><span className={`font-semibold ${textMain}`}>{Number(sub.usesThisMonth) % 1 === 0 ? sub.usesThisMonth : Number(sub.usesThisMonth).toFixed(1)}{plan.maxUsesPerMonth ? `/${plan.maxUsesPerMonth}` : ''}</span></div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {editingId && (
                    <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-bold text-primary flex items-center gap-2"><Star size={14} /> Avaliações</h4>
                        {selectedClientReviews.length > 0 && (
                          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">
                            {selectedReviewAverage.toFixed(1)}
                          </span>
                        )}
                      </div>

                      {selectedClientReviews.length > 0 ? (
                        <>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-lg border border-border bg-muted/20 p-2">
                              <span className={`block text-[10px] ${textSub}`}>Média</span>
                              <span className={`mt-0.5 flex items-center gap-1 text-sm font-bold ${textMain}`}>
                                <Star size={13} className="text-amber-400" fill="currentColor" />
                                {selectedReviewAverage.toFixed(1)}
                              </span>
                            </div>
                            <div className="rounded-lg border border-border bg-muted/20 p-2">
                              <span className={`block text-[10px] ${textSub}`}>Registros</span>
                              <span className={`mt-0.5 block text-sm font-bold ${textMain}`}>{selectedClientReviews.length}</span>
                            </div>
                          </div>

                          <div className="space-y-2">
                            {selectedClientReviews.slice(0, 3).map(review => {
                              const technician = members.find(member => member.id === review.technicianId);
                              return (
                                <div key={review.id} className="rounded-lg border border-border bg-muted/20 p-3">
                                  <div className="mb-2 flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                      <p className={`truncate text-xs font-bold ${textMain}`}>{technician?.name || 'Profissional'}</p>
                                      <p className={`mt-0.5 text-[10px] ${textSub}`}>{review.createdAt ? new Date(review.createdAt).toLocaleDateString('pt-BR') : 'Sem data'}</p>
                                    </div>
                                    <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-amber-400">
                                      <Star size={12} fill="currentColor" />
                                      {review.rating}
                                    </span>
                                  </div>
                                  {review.comment && <p className={`text-xs leading-5 ${textSub}`}>{review.comment}</p>}
                                  {!!review.tags?.length && (
                                    <div className="mt-2 flex flex-wrap gap-1">
                                      {review.tags.slice(0, 3).map(tag => (
                                        <span key={tag} className="rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">{tag}</span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-center">
                          <Star size={18} className="mx-auto mb-2 text-muted-foreground" />
                          <p className="text-xs text-muted-foreground">Sem avaliações registradas.</p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Client Activity */}
                  <div className="p-4 rounded-lg border border-border bg-card space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-primary flex items-center gap-2"><Clock size={14} /> Relacionamento</h4>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${clientSubscription ? 'border-violet-500/25 bg-violet-500/15 text-violet-400' : 'border-border bg-muted text-muted-foreground'}`}>
                        {selectedProjectTotals.activeProjects.length > 0 ? 'Com projeto' : clientSubscription ? 'Plano legado' : 'Avulso'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className={`text-xs ${textSub} block`}>Visitas</span>
                        <span className={`text-sm font-medium ${textMain}`}>{editingClient?.totalVisits || 0}</span>
                      </div>
                      <div>
                        <span className={`text-xs ${textSub} block`}>Engajamento</span>
                        <span className="text-sm font-medium text-primary">{editingClient ? ENGAGEMENT_CONFIG[getEngagement(editingClient)].label : '-'}</span>
                      </div>
                    </div>
                    <div className="bg-primary/5 p-2 rounded-lg border border-primary/10">
                      <span className={`text-xs ${textSub} block`}>Última visita</span>
                      <span className="text-lg font-bold text-primary">{editingClient?.lastVisit ? new Date(editingClient.lastVisit).toLocaleDateString('pt-BR') : 'Nunca'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </form>
      </Modal>


      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Clientes</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Gerencie relacionamento, projetos, sessões e valor da base.</p>
        </div>
        {activeTab === 'clients' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-auto">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={16} />
              <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Buscar cliente..." className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 sm:w-64" />
            </div>
            <div className="relative">
              <button onClick={() => setShowSortDropdown(!showSortDropdown)} className="h-10 px-4 rounded-full border border-border bg-card text-sm text-foreground hover:bg-muted/50 transition-colors flex items-center gap-2">
                <ArrowUpDown size={15} />
                <span>Ordenar</span>
              </button>
              {showSortDropdown && (
                <div className="absolute right-0 top-full mt-1 w-48 rounded-lg border border-border shadow-xl z-50 overflow-hidden bg-card">
                  {([
                    { value: 'name' as ClientSort, label: 'Nome A-Z' },
                    { value: 'visits_desc' as ClientSort, label: 'Mais visitas' },
                    { value: 'lastVisit_desc' as ClientSort, label: 'Última visita recente' },
                    { value: 'lastVisit_asc' as ClientSort, label: 'Última visita antiga' },
                    { value: 'ltv_desc' as ClientSort, label: 'Maior LTV' },
                  ]).map(opt => (
                    <button key={opt.value} onClick={() => { setSortBy(opt.value); setShowSortDropdown(false); }}
                      className={`w-full px-4 py-2.5 text-left text-sm transition-colors whitespace-nowrap ${sortBy === opt.value ? 'text-primary font-semibold bg-primary/10' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button onClick={handleExportCSV} className="h-10 px-4 rounded-full border border-border bg-card text-sm text-foreground hover:bg-muted/50 transition-colors flex items-center gap-2" title="Exportar para CSV">
              <FileSpreadsheet size={16} />
              <span className="hidden sm:inline">Exportar</span>
            </button>
            <div className="relative">
              <div className="flex">
                <button onClick={() => handleOpenModal()} className="h-10 px-4 bg-primary hover:bg-primary/90 text-white font-semibold rounded-l-full text-sm transition-colors flex items-center gap-2">
                  <Plus size={18} /> Adicionar
                </button>
                <button
                  onClick={() => setShowAddDropdown(!showAddDropdown)}
                  className="h-10 px-2 bg-primary hover:bg-primary/90 text-white rounded-r-full border-l border-white/20 transition-colors"
                  aria-label="Mais opções"
                >
                  <ChevronDown size={16} />
                </button>
              </div>
              {showAddDropdown && (
                <div className="absolute right-0 top-full mt-1 w-full min-w-max rounded-lg border border-border shadow-xl z-50 overflow-hidden bg-card">
                  <button
                    onClick={() => { setShowAddDropdown(false); handleOpenModal(); }}
                    className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 transition-colors whitespace-nowrap text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                  >
                    <Plus size={14} className="text-primary" /> Adicionar cliente
                  </button>
                  {isFilteringUnit && (
                    <button
                      onClick={() => { setShowAddDropdown(false); setIsImportModalOpen(true); setImportSearch(''); setImportSelected(new Set()); }}
                      className="w-full px-4 py-2.5 text-left text-sm flex items-center gap-2.5 transition-colors border-t border-border whitespace-nowrap text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                    >
                      <Download size={14} className="text-blue-400" /> Importar cliente
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {[
          { label: 'Total de clientes', value: kpis.total, sub: `${kpis.activeClients} ativos`, icon: Users, color: 'text-primary', bg: 'bg-primary/10' },
          { label: 'Projetos ativos', value: kpis.activeProjects, sub: 'em andamento', icon: PenTool, color: 'text-violet-400', bg: 'bg-violet-500/15' },
          { label: 'Saldo projetos', value: formatCurrency(kpis.projectBalance), sub: 'em aberto', icon: TrendingUp, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
          { label: 'Aniversariantes', value: kpis.birthdaysThisMonth, sub: 'neste mês', icon: Gift, color: 'text-pink-500', bg: 'bg-pink-500/10' },
        ].map((kpi, i) => (
          <div key={i} className={`${bgCard} border ${borderCol} rounded-lg p-4 flex items-center gap-3 ${shadowClass}`}>
            <div className={`p-2 rounded-lg ${kpi.bg}`}><kpi.icon size={20} className={kpi.color} /></div>
            <div>
              <div className={`text-lg font-bold ${textMain}`}>{kpi.value}</div>
              <div className={`text-[10px] ${textSub} uppercase tracking-wide`}>{kpi.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-border overflow-x-auto">
        {[
          { key: 'clients' as const, label: 'Clientes', icon: Users },
          { key: 'indicators' as const, label: 'Indicadores', icon: BarChart3 },
          { key: 'settings' as const, label: 'Configurações', icon: Settings },
        ].map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)} className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px whitespace-nowrap ${activeTab === tab.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-primary'}`}>
            <tab.icon size={16} /> {tab.label}
          </button>
        ))}
      </div>

      {/* TAB: Clientes */}
      {activeTab === 'clients' && (<>
        {/* Smart Filter Pills */}
        <div className="flex gap-2 mb-5 overflow-x-auto pb-1 scrollbar-hide">
          {([
            { key: 'all' as ClientFilter, label: 'Todos', icon: <Users size={13} />, count: clients.length },
            { key: 'active' as ClientFilter, label: 'Ativos', icon: <UserCheck size={13} />, count: clients.filter(c => c.status === 'Active').length },
            { key: 'subscribers' as ClientFilter, label: 'Com projeto', icon: <PenTool size={13} />, count: tattooProjects.filter(project => activeProjectStatuses.has(project.status)).length },
            { key: 'noPlan' as ClientFilter, label: 'Sem projeto', icon: <UserMinus size={13} /> },
            { key: 'birthday' as ClientFilter, label: 'Aniversariantes', icon: <Gift size={13} />, count: kpis.birthdaysThisMonth },
            { key: 'inactive' as ClientFilter, label: 'Inativos (+90d)', icon: <AlertCircle size={13} /> },
            { key: 'noVisit' as ClientFilter, label: 'Sem visita', icon: <Clock size={13} /> },
          ]).map(f => (
            <button key={f.key} onClick={() => setActiveFilter(f.key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all border ${
                activeFilter === f.key
                  ? 'bg-primary text-white border-primary'
                  : `${bgCard} ${textSub} ${borderCol} hover:border-primary/50 hover:text-primary`
              }`}>
              {f.icon} {f.label} {f.count !== undefined && <span className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] ${activeFilter === f.key ? 'bg-primary-foreground/20' : 'bg-muted'}`}>{f.count}</span>}
            </button>
          ))}
        </div>

        {/* Results count */}
        <div className={`flex items-center justify-between mb-4 ${textSub} text-xs`}>
          <span>Mostrando <strong className={textMain}>{Math.min(visibleCount, filteredClients.length)}</strong> de <strong className={textMain}>{filteredClients.length}</strong> clientes</span>
          {activeFilter !== 'all' && (
            <button onClick={() => setActiveFilter('all')} className="text-primary hover:underline flex items-center gap-1">
              <X size={12} /> Limpar filtro
            </button>
          )}
        </div>

        {/* Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleClients.map((client) => {
            const salesExec = members.find(m => m.id === client.salesExecutiveId);
            const clientSub = subscriptions.find(s => s.clientId === client.id && (s.status === 'active' || s.status === 'pending_payment'));
            const clientPlan = clientSub ? subscriptionPlans.find(p => p.id === clientSub.planId) : null;
            const preferredBarber = client.preferredTechnicianId ? members.find(m => m.id === client.preferredTechnicianId) : null;
            const clientProjects = projectsByClient.get(client.id) || [];
            const activeProjects = clientProjects.filter(project => activeProjectStatuses.has(project.status));
            const projectBalance = clientProjects.reduce((sum, project) => sum + Number(project.balanceAmount || 0), 0);

            const isBirthdayWeek = (() => {
              if (!client.birthday) return false;
              const now = new Date();
              const bd = new Date(client.birthday + 'T00:00:00');
              bd.setFullYear(now.getFullYear());
              const diff = (bd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
              return diff >= -1 && diff <= 7;
            })();

            const engagement = getEngagement(client);
            const engCfg = ENGAGEMENT_CONFIG[engagement];
            const hasActiveSub = !!clientSub;
            const hasActiveProject = activeProjects.length > 0;

            return (
              <div key={client.id} className={`${bgCard} border ${borderCol} ${shadowClass} rounded-lg p-4 hover:border-primary/30 transition-colors group flex flex-col h-full animate-in fade-in duration-300`}>
                <div className="flex justify-between items-start mb-3">
                  <div className="flex items-center gap-3">
                    <div className={`relative ${hasActiveProject ? 'ring-2 ring-primary ring-offset-2 ring-offset-card rounded-full' : hasActiveSub ? 'ring-2 ring-amber-500 ring-offset-2 ring-offset-card rounded-full' : ''}`}>
                      {client.image ? (
                        <img src={client.image} alt={client.name || 'Cliente'} className={`w-11 h-11 rounded-full object-cover border ${borderCol}`} />
                      ) : (
                        <div className={`w-11 h-11 rounded-full bg-gradient-to-br flex items-center justify-center text-primary font-bold border text-base from-muted to-card ${borderCol}`}>
                          {(client.name || '?').charAt(0)}
                        </div>
                      )}
                    </div>
                    <div>
                      <h3 className={`font-bold ${textMain} text-sm leading-tight flex items-center gap-1.5`}>
                        {client.name || 'Sem nome'}
                        {isBirthdayWeek && <Gift size={13} className="text-pink-500" />}
                      </h3>
                      <p className={`text-[11px] ${textSub} flex items-center gap-1 mt-0.5`}>
                        {client.phone && <><Phone size={9} /> {client.phone}</>}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => handleOpenModal(client)} className={`h-8 w-8 rounded-full transition-colors ${textSub} hover:text-primary hover:bg-muted/50 flex items-center justify-center`}><Pencil size={14} /></button>
                    {canDeleteClient && <button onClick={() => handleDelete(client.id)} className={`h-8 w-8 rounded-full transition-colors ${textSub} hover:text-red-500 hover:bg-muted/50 flex items-center justify-center`}><Trash2 size={14} /></button>}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 mb-3">
                  {/* Engagement badge */}
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 border border-border ${engCfg.bg} ${engCfg.color}`}>
                    {engCfg.icon} {engCfg.label}
                  </span>
                  {/* Status */}
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${client.status === 'Active' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' : client.status === 'Lead' ? 'bg-blue-500/15 text-blue-400 border-blue-500/25' : client.status === 'Churned' ? 'bg-red-500/15 text-red-400 border-red-500/25' : 'bg-muted text-muted-foreground border-border'}`}>
                    {client.status === 'Active' ? 'Ativo' : client.status === 'Lead' ? 'Lead' : client.status === 'Churned' ? 'Churned' : 'Inativo'}
                  </span>
                  {(() => {
                    const unit = client.unitId ? units.find(u => u.id === client.unitId) : null;
                    return unit ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 bg-primary/10 text-primary border border-primary/20">
                        <MapPin size={8} /> {unit.tradeName || unit.name}
                      </span>
                    ) : null;
                  })()}
                  {hasActiveProject ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-primary/10 text-primary border border-primary/20 flex items-center gap-1"><PenTool size={9} /> {activeProjects.length} projeto{activeProjects.length === 1 ? '' : 's'}</span>
                  ) : clientPlan ? (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-violet-500/15 text-violet-400 border border-violet-500/25 flex items-center gap-1"><Crown size={9} /> Legado</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted text-muted-foreground border border-border">Sem projeto</span>
                  )}
                  {client.gender && <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-muted text-muted-foreground border border-border">{client.gender === 'M' ? 'Masc' : client.gender === 'F' ? 'Fem' : 'Outro'}</span>}
                </div>

                <div className="space-y-2 flex-1 mb-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="p-2 rounded-lg border border-border bg-muted/30 text-center">
                      <span className={`text-[10px] ${textSub} block`}>Visitas</span>
                      <span className={`text-sm font-bold ${textMain}`}>{client.totalVisits || 0}</span>
                    </div>
                    <div className="p-2 rounded-lg border border-border bg-muted/30 text-center">
                      <span className={`text-[10px] ${textSub} block`}>Saldo projetos</span>
                      <span className="text-sm font-bold text-primary">{formatCurrency(projectBalance)}</span>
                    </div>
                  </div>
                  {preferredBarber && (
                    <div className={`flex items-center gap-1.5 text-[11px] ${textSub} px-1`}>
                      <User size={10} /> Preferido: <span className={textMain}>{(preferredBarber.name || '').split(' ')[0]}</span>
                    </div>
                  )}
                  {salesExec && (
                    <div className={`flex items-center gap-1.5 text-[11px] ${textSub} px-1`}>
                      <Briefcase size={10} /> Vendedor: <span className={textMain}>{(salesExec.name || '').split(' ')[0]}</span>
                    </div>
                  )}
                </div>

                <div className={`flex gap-2 pt-2 border-t ${borderCol}`}>
                  <button onClick={() => window.location.href = `mailto:${client.email}`} className={`flex-1 py-2 rounded-full text-xs transition-colors flex items-center justify-center gap-1.5 border ${borderCol} bg-muted/30 hover:bg-muted/60 ${textSub}`}>
                    <Mail size={13} /> Email
                  </button>
                  <button onClick={() => handleWhatsApp(client.phone)} className="flex-1 py-2 rounded-full bg-[#25D366] text-xs font-bold text-white transition-colors hover:bg-[#1fb457] flex items-center justify-center gap-1.5">
                    <WhatsAppIcon className="h-3.5 w-3.5" /> WhatsApp
                  </button>
                  <button onClick={() => { window.location.hash = `/agenda?clientId=${client.id}`; }} className={`px-3 py-2 rounded-full text-xs transition-colors flex items-center justify-center gap-1.5 border ${borderCol} bg-muted/30 hover:bg-muted/60 ${textSub}`} title="Agendar">
                    <Calendar size={13} />
                  </button>
                </div>
              </div>
            );
          })}

          {filteredClients.length === 0 && (
            <div className={`col-span-full py-16 text-center ${textSub}`}>
              <Users size={48} className="mx-auto mb-4 opacity-30" />
              <p className="text-lg font-semibold mb-1">Nenhum cliente encontrado</p>
              <p className="text-sm mb-4">{activeFilter !== 'all' ? 'Tente outro filtro ou limpe a busca.' : 'Adicione um novo cliente ou importe de outra unidade.'}</p>
              {activeFilter !== 'all' && (
                <button onClick={() => { setActiveFilter('all'); setSearchQuery(''); }} className="px-4 h-10 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm transition-colors inline-flex items-center gap-2">
                  <X size={16} /> Limpar filtros
                </button>
              )}
              {activeFilter === 'all' && isFilteringUnit && (
                <button
                  onClick={() => { setIsImportModalOpen(true); setImportSearch(''); setImportSelected(new Set()); }}
                  className="px-4 h-10 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm transition-colors inline-flex items-center gap-2"
                >
                  <Download size={16} /> Importar clientes
                </button>
              )}
            </div>
          )}
        </div>

        {/* Load More */}
        {visibleCount < filteredClients.length && (
          <div className="flex justify-center mt-6">
            <button
              onClick={() => setVisibleCount(v => v + PAGE_SIZE)}
              className={`px-6 h-10 rounded-full border ${borderCol} ${bgCard} ${textSub} hover:text-primary hover:border-primary/50 font-semibold text-sm transition-all flex items-center gap-2`}
            >
              <ChevronDown size={18} /> Carregar mais ({filteredClients.length - visibleCount} restantes)
            </button>
          </div>
        )}

        {/* Import Client Modal */}
        {isImportModalOpen && (() => {
          // Clients NOT in this unit
          const importableClients = allClients.filter(c => c.unitId !== selectedUnitId);
          const filtered = importableClients.filter(c =>
            (c.name || '').toLowerCase().includes(importSearch.toLowerCase()) ||
            (c.phone && c.phone.includes(importSearch)) ||
            (c.email && c.email.toLowerCase().includes(importSearch.toLowerCase()))
          );

          const handleImport = async () => {
            if (importSelected.size === 0) return;
            setImportLoading(true);
            try {
              const clientsToUpdate = allClients.filter(c => importSelected.has(c.id));
              let successCount = 0;
              for (const c of clientsToUpdate) {
                const result = await saveClient({ ...c, unitId: selectedUnitId });
                if (result.success) successCount++;
              }
              if (successCount > 0) {
                // Update local state
                setClients(prev => prev.map(c => importSelected.has(c.id) ? { ...c, unitId: selectedUnitId } : c));
                toast.success('Clientes importados', `${successCount} cliente(s) movido(s) para ${selectedUnit?.tradeName || selectedUnit?.name || 'esta unidade'}.`);
                setIsImportModalOpen(false);
              }
            } catch {
              toast.error('Erro', 'Falha ao importar clientes.');
            } finally {
              setImportLoading(false);
            }
          };

          const toggleSelect = (id: string) => {
            const next = new Set(importSelected);
            if (next.has(id)) next.delete(id); else next.add(id);
            setImportSelected(next);
          };

          const toggleAll = () => {
            if (importSelected.size === filtered.length) {
              setImportSelected(new Set());
            } else {
              setImportSelected(new Set(filtered.map(c => c.id)));
            }
          };

          return (
            <Modal
              open={isImportModalOpen}
              onClose={() => setIsImportModalOpen(false)}
              title="Importar clientes"
              description={`Mover clientes de outras unidades para ${selectedUnit?.tradeName || selectedUnit?.name || 'esta unidade'}.`}
              icon={<Download className="w-5 h-5 text-primary" />}
              size="md"
              footer={
                <>
                  <button
                    onClick={() => setIsImportModalOpen(false)}
                    className="h-10 px-5 rounded-full text-sm font-medium border border-border text-foreground hover:bg-muted/50 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleImport}
                    disabled={importSelected.size === 0 || importLoading}
                    className="h-10 px-5 rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-semibold transition-colors flex items-center gap-2 disabled:pointer-events-none disabled:opacity-50"
                  >
                    {importLoading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                    Importar {importSelected.size > 0 ? `(${importSelected.size})` : ''}
                  </button>
                </>
              }
            >

                {/* Search */}
                <div className="pb-3 border-b border-border">
                  <div className="relative">
                    <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${textSub}`} />
                    <input
                      type="text"
                      value={importSearch}
                      onChange={e => setImportSearch(e.target.value)}
                      placeholder="Buscar por nome, telefone ou email..."
                      className="w-full h-10 pl-9 pr-4 rounded-full border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    />
                  </div>
                </div>

                {/* Select all */}
                {filtered.length > 0 && (
                  <div className="px-1 py-2 flex items-center justify-between border-b border-border text-xs">
                    <button onClick={toggleAll} className={`font-medium ${textSub} hover:text-primary transition-colors`}>
                      {importSelected.size === filtered.length ? 'Desmarcar todos' : `Selecionar todos (${filtered.length})`}
                    </button>
                    {importSelected.size > 0 && (
                      <span className="text-primary font-semibold">{importSelected.size} selecionado(s)</span>
                    )}
                  </div>
                )}

                {/* List */}
                <div className="max-h-[46vh] overflow-y-auto pr-1">
                  {filtered.length === 0 ? (
                    <div className={`text-center py-10 ${textSub}`}>
                      <Users size={36} className="mx-auto mb-3 opacity-30" />
                      <p className="text-sm">Nenhum cliente disponível para importar.</p>
                    </div>
                  ) : filtered.map(c => {
                    const isSelected = importSelected.has(c.id);
                    const fromUnit = c.unitId ? units.find(u => u.id === c.unitId) : null;
                    return (
                      <button
                        key={c.id}
                        onClick={() => toggleSelect(c.id)}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg mb-1 text-left transition-colors ${isSelected
                          ? 'bg-primary/10 border border-primary/30'
                          : 'hover:bg-muted/50 border border-transparent'
                          }`}
                      >
                        <div className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${isSelected ? 'bg-primary border-primary' : 'border-input'
                          }`}>
                          {isSelected && <CheckCircle2 size={14} className="text-white" />}
                        </div>
                        <div className="w-9 h-9 rounded-full bg-muted border border-border flex items-center justify-center flex-shrink-0">
                          {c.image ? (
                            <img src={c.image} alt={c.name} className="w-full h-full rounded-full object-cover" />
                          ) : (
                            <span className={`text-sm font-bold ${textSub}`}>{(c.name || '?').charAt(0)}</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-semibold ${textMain} truncate`}>{c.name}</p>
                          <div className="flex items-center gap-2">
                            {c.phone && <span className={`text-[10px] ${textSub}`}>{c.phone}</span>}
                            {fromUnit && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                                {fromUnit.name}
                              </span>
                            )}
                            {!fromUnit && !c.unitId && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                                Sem unidade
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

            </Modal>
          );
        })()}
      </>)}

      {/* TAB: Indicadores */}
      {activeTab === 'indicators' && (() => {
        const unitProjects = tattooProjects.filter(project => !isFilteringUnit || project.unitId === selectedUnitId);
        const activeProjectRows = unitProjects.filter(project => activeProjectStatuses.has(project.status));
        const quotedProjectRows = unitProjects.filter(project => project.status === 'quoted' || project.status === 'approved');
        const pausedProjectRows = unitProjects.filter(project => project.status === 'paused');
        const completedProjectRows = unitProjects.filter(project => project.status === 'completed');
        const cancelledProjectRows = unitProjects.filter(project => project.status === 'cancelled');
        const projectClientIds = new Set(activeProjectRows.map(project => project.clientId));
        const projectClients = clients.filter(c => projectClientIds.has(c.id));
        const nonProjectClients = clients.filter(c => !projectClientIds.has(c.id));
        const totalProjects = unitProjects.length;
        const completionRate = totalProjects > 0 ? ((completedProjectRows.length / totalProjects) * 100).toFixed(1) : '0';
        const returnRate = clients.length > 0 ? ((clients.filter(c => (c.totalVisits || 0) > 1).length / clients.length) * 100).toFixed(1) : '0';
        const genderM = clients.filter(c => c.gender === 'M').length;
        const genderF = clients.filter(c => c.gender === 'F').length;
        const genderO = clients.filter(c => c.gender === 'O').length;
        const genderNone = clients.filter(c => !c.gender).length;
        const avgVisitsProject = projectClients.length > 0 ? (projectClients.reduce((a, c) => a + (c.totalVisits || 0), 0) / projectClients.length).toFixed(1) : '0';
        const avgVisitsAvulso = nonProjectClients.length > 0 ? (nonProjectClients.reduce((a, c) => a + (c.totalVisits || 0), 0) / nonProjectClients.length).toFixed(1) : '0';
        const projectPct = clients.length > 0 ? Math.round((projectClients.length / clients.length) * 100) : 0;

        const projectStatusDist = Object.entries(projectStatusLabels)
          .map(([status, name]) => ({ status, name, count: unitProjects.filter(project => project.status === status).length }))
          .filter(item => item.count > 0)
          .sort((a, b) => b.count - a.count);

        const topClients = [...clients].map(c => {
          const cContracts = contracts.filter(ct => ct.clientId === c.id && ct.status === 'Active');
          const ltv = cContracts.reduce((acc, curr) => acc + (curr.monthlyValue * curr.contractDuration) + curr.setupValue, 0);
          return { ...c, ltv };
        }).sort((a, b) => b.ltv - a.ltv).slice(0, 10);
        const maxLTV = topClients.length > 0 ? topClients[0].ltv : 1;

        const birthdaysWeek = clients.filter(c => {
          if (!c.birthday) return false;
          const now = new Date(); const bd = new Date(c.birthday + 'T00:00:00'); bd.setFullYear(now.getFullYear());
          const diff = (bd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24);
          return diff >= -1 && diff <= 7;
        });

        const originDist: Record<string, number> = {};
        clients.forEach(c => { const o = c.origin || 'Não informada'; originDist[o] = (originDist[o] || 0) + 1; });
        const origins = Object.entries(originDist).sort((a, b) => b[1] - a[1]);
        const maxOrigin = origins[0]?.[1] || 1;

        const maxGender = Math.max(genderM, genderF, genderO, genderNone, 1);
        const maxProjectStatus = Math.max(activeProjectRows.length, quotedProjectRows.length, pausedProjectRows.length, completedProjectRows.length, cancelledProjectRows.length, 1);

        // ===== Client Status Classification (based on last closed comanda) =====
        const now = new Date();
        const DAY_MS = 86400000;
        const classifyClient = (c: Client) => {
          // Prefer lastVisit from client, fallback to last closed comanda
          let lastDate: Date | null = null;
          if (c.lastVisit) {
            lastDate = new Date(c.lastVisit);
          } else {
            const clientComandas = comandas
              .filter(cm => cm.clientId === c.id && cm.status === 'closed' && cm.closedAt)
              .sort((a, b) => new Date(b.closedAt!).getTime() - new Date(a.closedAt!).getTime());
            if (clientComandas.length > 0) lastDate = new Date(clientComandas[0].closedAt!);
          }
          if (!lastDate) return 'inactive' as const;
          const diffDays = (now.getTime() - lastDate.getTime()) / DAY_MS;
          if (diffDays <= 30) return 'active' as const;
          if (diffDays <= 90) return 'semi' as const;
          return 'inactive' as const;
        };
        const clientStatuses = clients.map(c => ({ client: c, status: classifyClient(c) }));
        const activeClients = clientStatuses.filter(c => c.status === 'active').length;
        const semiActiveClients = clientStatuses.filter(c => c.status === 'semi').length;
        const inactiveClients = clientStatuses.filter(c => c.status === 'inactive').length;

        return (
          <div className="space-y-6">

            {/* Status Info Modal */}
            {statusInfoOpen && (
              <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setStatusInfoOpen(false)}>
                <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
                <div className="relative bg-card rounded-lg shadow-2xl border border-border w-full max-w-lg mx-4 animate-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
                  <div className="p-5 border-b border-border flex items-center justify-between">
                    <h3 className="text-lg font-bold text-foreground flex items-center gap-2"><HelpCircle size={20} className="text-primary" /> Classificação de status</h3>
                    <button onClick={() => setStatusInfoOpen(false)} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"><X size={18} /></button>
                  </div>
                  <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto custom-scrollbar">
                    <div className="flex gap-3">
                      <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-500 shrink-0 h-fit"><UserCheck size={20} /></div>
                      <div>
                        <h4 className="text-sm font-bold text-emerald-600 mb-1">Cliente ativo</h4>
                        <p className="text-xs text-muted-foreground leading-relaxed">Realizou pelo menos <strong>uma visita nos últimos 30 dias</strong>. Indica base saudável, recorrência e fidelização. Impacta diretamente o faturamento e a ocupação.</p>
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500 shrink-0 h-fit"><Clock size={20} /></div>
                      <div>
                        <h4 className="text-sm font-bold text-amber-600 mb-1">Cliente semi-ativo</h4>
                        <p className="text-xs text-muted-foreground leading-relaxed">Última visita entre <strong>30 e 90 dias atrás</strong>. Zona de atenção — forte indicativo de risco de churn. Ideal para ações de reativação (mensagens, ofertas, lembretes).</p>
                      </div>
                    </div>
                    <div className="flex gap-3">
                      <div className="p-2 rounded-lg bg-red-500/10 text-red-500 shrink-0 h-fit"><UserMinus size={20} /></div>
                      <div>
                        <h4 className="text-sm font-bold text-red-600 mb-1">Cliente inativo</h4>
                        <p className="text-xs text-muted-foreground leading-relaxed">Há <strong>mais de 90 dias sem visitar</strong> o estabelecimento. Não contribui para receita atual. Importante para campanhas de recuperação e base histórica.</p>
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-muted/30 border border-border">
                      <h4 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wide mb-1.5">Regra de Última Visita</h4>
                      <p className="text-xs text-muted-foreground">Considera a data da <strong>última comanda fechada</strong>. Clientes sem comandas fechadas são considerados inativos independentemente do cadastro.</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Client Status Cards — 4 cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Total de Clientes</p>
                    <h3 className="text-2xl font-bold text-foreground mt-2">{clients.length}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">cadastrados no sistema</p>
                  </div>
                  <div className="p-3 rounded-lg bg-primary/10 text-primary"><Users size={24} /></div>
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Ativos</p>
                    <h3 className="text-2xl font-bold text-emerald-600 mt-2">{activeClients}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">visita nos últimos 30 dias</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div className="p-3 rounded-lg bg-emerald-500/10 text-emerald-500"><UserCheck size={24} /></div>
                    <button onClick={() => setStatusInfoOpen(true)} className="text-muted-foreground hover:text-primary transition-colors" title="O que é cliente ativo?"><HelpCircle size={14} /></button>
                  </div>
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Semi-ativos</p>
                    <h3 className={`text-2xl font-bold mt-2 ${semiActiveClients > 0 ? 'text-amber-600 ' : 'text-foreground'}`}>{semiActiveClients}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{semiActiveClients > 0 ? 'em zona de atenção' : 'nenhum em risco'}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div className={`p-3 rounded-lg ${semiActiveClients > 0 ? 'bg-amber-500/10 text-amber-500' : 'bg-muted/30 text-muted-foreground'}`}><Clock size={24} /></div>
                    <button onClick={() => setStatusInfoOpen(true)} className="text-muted-foreground hover:text-primary transition-colors" title="O que é semi-ativo?"><HelpCircle size={14} /></button>
                  </div>
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Inativos</p>
                    <h3 className={`text-2xl font-bold mt-2 ${inactiveClients > 0 ? 'text-red-600 ' : 'text-foreground'}`}>{inactiveClients}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{inactiveClients > 0 ? `+90 dias sem visita` : 'todos ativos'}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div className={`p-3 rounded-lg ${inactiveClients > 0 ? 'bg-red-500/10 text-red-500' : 'bg-muted/30 text-muted-foreground'}`}><UserMinus size={24} /></div>
                    <button onClick={() => setStatusInfoOpen(true)} className="text-muted-foreground hover:text-primary transition-colors" title="O que é inativo?"><HelpCircle size={14} /></button>
                  </div>
                </div>
              </div>
            </div>

            {/* Project KPIs — 4 cards following StatCard style */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Projetos ativos</p>
                    <h3 className="text-2xl font-bold text-foreground mt-2">{activeProjectRows.length}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{projectPct}% da base</p>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-500/10 text-amber-500"><PenTool size={24} /></div>
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Conclusão</p>
                    <h3 className="text-2xl font-bold mt-2 text-emerald-600">{completionRate}%</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{completedProjectRows.length} concluídos</p>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-500/10 text-emerald-500"><TrendingUp size={24} /></div>
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Taxa de Retorno</p>
                    <h3 className="text-2xl font-bold text-primary mt-2">{returnRate}%</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">clientes com +1 visita</p>
                  </div>
                  <div className="p-3 rounded-lg bg-primary/10 text-primary"><Users size={24} /></div>
                </div>
              </div>
              <div className="bg-card border border-border rounded-lg p-4 transition-colors">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground">Pausados</p>
                    <h3 className={`text-2xl font-bold mt-2 ${pausedProjectRows.length > 0 ? 'text-orange-600 ' : 'text-foreground'}`}>{pausedProjectRows.length}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{pausedProjectRows.length > 0 ? 'requer atenção' : 'sem pausas'}</p>
                  </div>
                    <div className={`p-3 rounded-lg ${pausedProjectRows.length > 0 ? 'bg-orange-500/10 text-orange-500' : 'bg-muted/30 text-muted-foreground'}`}><AlertCircle size={24} /></div>
                </div>
              </div>
            </div>

            {/* Detail Sections — 2/3 + 1/3 layout like Dashboard */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">

              {/* Left Column (2/3) */}
              <div className="xl:col-span-2 space-y-6">

                {/* Projetos vs Avulsos — Performance-style */}
                <div className="bg-card border border-border rounded-lg p-4">
                  <h2 className="text-lg font-bold text-foreground flex items-center gap-2 mb-5">
                    <PenTool size={20} className="text-amber-500" /> Projetos vs Avulsos
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Donut */}
                    <div className="flex items-center gap-6">
                      <div className="relative w-28 h-28 shrink-0">
                        <svg viewBox="0 0 36 36" className="w-28 h-28 -rotate-90">
                          <circle cx="18" cy="18" r="14" fill="none" className="stroke-slate-100 dark:stroke-dark" strokeWidth="3.5" />
                          <circle cx="18" cy="18" r="14" fill="none" stroke="#f59e0b" strokeWidth="3.5" strokeDasharray={`${projectPct * 0.88} ${88 - projectPct * 0.88}`} strokeLinecap="round" />
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-2xl font-bold text-foreground">{projectPct}%</span>
                          <span className="text-[9px] text-muted-foreground uppercase font-bold tracking-wide">projetos</span>
                        </div>
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <div className="w-3 h-3 rounded-full bg-amber-500" />
                          <div>
                            <p className="text-sm font-semibold text-foreground">{projectClients.length}</p>
                            <p className="text-[10px] text-muted-foreground">Com projeto</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="w-3 h-3 rounded-full bg-muted-foreground" />
                          <div>
                            <p className="text-sm font-semibold text-foreground">{nonProjectClients.length}</p>
                            <p className="text-[10px] text-muted-foreground">Avulsos</p>
                          </div>
                        </div>
                      </div>
                    </div>
                    {/* Frequency Comparison */}
                    <div className="space-y-4">
                      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Frequência Média</h3>
                      <div>
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="text-sm font-medium text-foreground">Com projeto</span>
                          <span className="text-sm font-bold text-amber-500">{avgVisitsProject} visitas</span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-amber-500 rounded-full transition-all duration-500" style={{ width: `${Math.min(Number(avgVisitsProject) * 10, 100)}%` }} />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="text-sm font-medium text-foreground">Avulsos</span>
                          <span className="text-sm font-bold text-muted-foreground">{avgVisitsAvulso} visitas</span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-muted-foreground rounded-full transition-all duration-500" style={{ width: `${Math.min(Number(avgVisitsAvulso) * 10, 100)}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Top Clients (LTV) — Performance bar style */}
                <div className="bg-card border border-border rounded-lg p-4">
                  <h2 className="text-lg font-bold text-foreground flex items-center gap-2 mb-4">
                    <Target size={20} className="text-primary" /> Top 10 Clientes (LTV)
                  </h2>
                  {topClients.length > 0 ? (
                    <div className="space-y-3">
                      {topClients.map((c, i) => (
                        <div key={c.id} className="flex items-center gap-3">
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold ${i < 3 ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{i + 1}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-sm font-medium text-foreground truncate">{c.name}</span>
                              <span className="text-sm font-bold text-emerald-500 shrink-0 ml-3">{formatCurrency(c.ltv)}</span>
                            </div>
                            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                              <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${(c.ltv / maxLTV) * 100}%` }} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">
                      <Users size={32} className="mx-auto mb-2 opacity-30" />
                      <p className="text-sm">Nenhum cliente com contratos ativos.</p>
                    </div>
                  )}
                </div>

                {/* Distribution Row */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Gênero */}
                  <div className="bg-card border border-border rounded-lg p-4">
                    <h2 className="text-lg font-bold text-foreground mb-4">Distribuição por Gênero</h2>
                    <div className="space-y-3">
                      {([
                        { label: 'Masculino', value: genderM, color: 'bg-blue-500', textColor: 'text-blue-500' },
                        { label: 'Feminino', value: genderF, color: 'bg-pink-500', textColor: 'text-pink-500' },
                        { label: 'Outro', value: genderO, color: 'bg-purple-500', textColor: 'text-purple-500' },
                        { label: 'Não informado', value: genderNone, color: 'bg-muted-foreground', textColor: 'text-muted-foreground' },
                      ] as const).map(g => (
                        <div key={g.label}>
                          <div className="flex justify-between items-center mb-1">
                            <span className="text-sm font-medium text-foreground">{g.label}</span>
                            <span className={`text-sm font-bold ${g.textColor}`}>{g.value}</span>
                          </div>
                          <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                            <div className={`h-full ${g.color} rounded-full transition-all duration-500`} style={{ width: `${(g.value / maxGender) * 100}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  {/* Origem */}
                  <div className="bg-card border border-border rounded-lg p-4">
                    <h2 className="text-lg font-bold text-foreground mb-4">Origem dos Clientes</h2>
                    {origins.length > 0 ? (
                      <div className="space-y-3">
                        {origins.slice(0, 6).map(([origin, count]) => (
                          <div key={origin}>
                            <div className="flex justify-between items-center mb-1">
                              <span className="text-sm font-medium text-foreground truncate">{origin}</span>
                              <span className="text-sm font-bold text-primary shrink-0 ml-2">{count}</span>
                            </div>
                            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                              <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${(count / maxOrigin) * 100}%` }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-6 text-muted-foreground text-sm">Nenhuma origem cadastrada</div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column (1/3) */}
              <div className="space-y-6">

                {/* Status dos Projetos */}
                <div className="bg-card border border-border rounded-lg p-4">
                  <h2 className="text-lg font-bold text-foreground mb-4">Status dos Projetos</h2>
                  <div className="space-y-3">
                    {([
                      { label: 'Ativos', value: activeProjectRows.length, color: 'bg-emerald-500', icon: '●', textColor: 'text-emerald-500' },
                      { label: 'Orçados/aprovados', value: quotedProjectRows.length, color: 'bg-blue-500', icon: '●', textColor: 'text-blue-500' },
                      { label: 'Pausados', value: pausedProjectRows.length, color: 'bg-yellow-500', icon: '●', textColor: 'text-yellow-500' },
                      { label: 'Concluídos', value: completedProjectRows.length, color: 'bg-primary', icon: '●', textColor: 'text-primary' },
                      { label: 'Cancelados', value: cancelledProjectRows.length, color: 'bg-red-500', icon: '●', textColor: 'text-red-500' },
                    ] as const).map(s => (
                      <div key={s.label}>
                        <div className="flex justify-between items-center mb-1">
                          <div className="flex items-center gap-2">
                            <div className={`w-2.5 h-2.5 rounded-full ${s.color}`} />
                            <span className="text-sm font-medium text-foreground">{s.label}</span>
                          </div>
                          <span className={`text-sm font-bold ${s.textColor}`}>{s.value}</span>
                        </div>
                        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className={`h-full ${s.color} rounded-full transition-all duration-500`} style={{ width: `${(s.value / maxProjectStatus) * 100}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Distribuição por status */}
                <div className="bg-card border border-border rounded-lg p-4">
                  <h2 className="text-lg font-bold text-foreground mb-4">Distribuição por status</h2>
                  {projectStatusDist.length > 0 ? (
                    <div className="space-y-3">
                      {projectStatusDist.map((p, i) => (
                        <div key={i} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-foreground truncate">{p.name}</p>
                            <p className="text-[10px] text-muted-foreground">Projetos de tatuagem</p>
                          </div>
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-500">{p.count}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-4 text-muted-foreground text-sm">Nenhum projeto encontrado</div>
                  )}
                </div>

                {/* Aniversariantes — Premium style like Dashboard */}
                <div className="bg-primary p-6 rounded-lg text-white relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-4 opacity-10"><Gift size={100} /></div>
                  <div className="relative z-10">
                    <h2 className="text-lg font-bold mb-4 flex items-center gap-2"><Gift size={20} /> Aniversariantes</h2>
                    <div className="space-y-3">
                      {birthdaysWeek.length > 0 ? birthdaysWeek.slice(0, 5).map(c => (
                        <div key={c.id} className="flex items-center gap-3 bg-white/10 p-2 rounded-lg backdrop-blur-sm border border-white/10">
                          <div className="w-8 h-8 rounded-full bg-white text-primary flex items-center justify-center font-bold text-xs">{(c.name || '?').charAt(0)}</div>
                          <div className="flex-1 min-w-0">
                            <p className="font-semibold text-xs truncate">{c.name}</p>
                            <p className="text-[10px] opacity-80">{c.birthday ? new Date(c.birthday + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' }) : ''}</p>
                          </div>
                        </div>
                      )) : <div className="text-sm opacity-90">Nenhum aniversariante esta semana</div>}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* TAB: Configuracoes */}
      {activeTab === 'settings' && (() => {
        const handleSettingChange = <K extends keyof ClientUnitSettings>(key: K, value: ClientUnitSettings[K]) => {
          const updated = { ...unitSettings, [key]: value };
          setUnitSettings(updated);
          saveClientUnitSettings(updated);
        };

        const SettingToggle = ({ label, description, value, onChange }: { label: string; description: string; value: boolean; onChange: (v: boolean) => void }) => (
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="flex-1">
              <p className={`text-sm font-medium ${textMain}`}>{label}</p>
              <p className={`text-xs ${textSub} mt-0.5`}>{description}</p>
            </div>
            <button type="button" onClick={() => onChange(!value)} className={`relative w-11 h-6 rounded-full transition-colors ${value ? 'bg-primary' : 'bg-muted'}`}>
              <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${value ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </button>
          </div>
        );

        const SettingNumber = ({ label, description, value, onChange, min, max, suffix }: { label: string; description: string; value: number; onChange: (v: number) => void; min: number; max: number; suffix: string }) => (
          <div className="py-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <p className={`text-sm font-medium ${textMain}`}>{label}</p>
                <p className={`text-xs ${textSub} mt-0.5`}>{description}</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={value}
                  onChange={e => onChange(Math.max(min, Math.min(max, parseInt(e.target.value) || min)))}
                  min={min}
                  max={max}
                  className={`w-20 ${bgInput} border ${borderCol} rounded-lg px-3 py-1.5 text-sm ${textMain} text-center focus:ring-1 focus:ring-primary outline-none`}
                />
                <span className={`text-xs ${textSub} min-w-[30px]`}>{suffix}</span>
              </div>
            </div>
          </div>
        );

        return (
          <div className="space-y-6 animate-in fade-in duration-300">
            {/* Info Banner */}
            <div className="flex gap-3 p-4 rounded-lg border border-blue-500/25 bg-blue-500/10">
              <Info size={20} className="text-blue-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-blue-400">Reatribuição inteligente de clientes</p>
                <p className="text-xs text-blue-300 mt-1 leading-relaxed">
                  Cada cliente pertence a uma unidade principal. Se ele frequentar mais outra unidade dentro da janela configurada,
                  o sistema automaticamente transfere o cliente para essa unidade. Isso permite um controle preciso de qual
                  unidade cada cliente pertence, baseado em comportamento real.
                </p>
              </div>
            </div>

            {/* Settings Card */}
            <div className={`${bgCard} border ${borderCol} rounded-lg overflow-hidden ${shadowClass}`}>
              <div className={`px-5 py-4 border-b ${borderCol} flex items-center gap-3 bg-muted/20`}>
                <RotateCcw size={18} className="text-primary" />
                <div>
                  <h3 className={`font-semibold ${textMain}`}>Regras de reatribuição</h3>
                  <p className={`text-xs ${textSub}`}>Configure quando e como clientes devem ser reatribuídos entre unidades</p>
                </div>
              </div>

              <div className="px-5 divide-y divide-border">
                <SettingToggle
                  label="Auto-reatribuição ativa"
                  description="Quando ativado, o sistema analisa periodicamente os agendamentos e reatribui clientes automaticamente"
                  value={unitSettings.autoReassignEnabled}
                  onChange={v => handleSettingChange('autoReassignEnabled', v)}
                />

                {unitSettings.autoReassignEnabled && (
                  <>
                    <SettingNumber
                      label="Janela de avaliação"
                      description="Período em dias para analisar os agendamentos do cliente"
                      value={unitSettings.reassignWindowDays}
                      onChange={v => handleSettingChange('reassignWindowDays', v)}
                      min={7}
                      max={365}
                      suffix="dias"
                    />

                    <SettingNumber
                      label="Mínimo de agendamentos"
                      description="Quantidade mínima de agendamentos na outra unidade para considerar a troca"
                      value={unitSettings.reassignMinAppointments}
                      onChange={v => handleSettingChange('reassignMinAppointments', v)}
                      min={1}
                      max={50}
                      suffix="agend."
                    />

                    <SettingNumber
                      label="Percentual mínimo"
                      description="Percentual de agendamentos na outra unidade em relação ao total para disparar a troca"
                      value={unitSettings.reassignThresholdPercent}
                      onChange={v => handleSettingChange('reassignThresholdPercent', v)}
                      min={10}
                      max={100}
                      suffix="%"
                    />

                    <SettingToggle
                      label="Notificar ao reatribuir"
                      description="Exibe uma notificação cada vez que um cliente for automaticamente transferido de unidade"
                      value={unitSettings.notifyOnReassign}
                      onChange={v => handleSettingChange('notifyOnReassign', v)}
                    />
                  </>
                )}
              </div>
            </div>

            {/* How it works Card */}
            <div className={`${bgCard} border ${borderCol} rounded-lg overflow-hidden ${shadowClass}`}>
              <div className={`px-5 py-4 border-b ${borderCol} flex items-center gap-3 bg-muted/20`}>
                <HelpCircle size={18} className="text-primary" />
                <h3 className={`font-semibold ${textMain}`}>Como funciona</h3>
              </div>
              <div className="px-5 py-4 space-y-3">
                {[
                  { step: '1', title: 'Análise periódica', desc: 'A cada 5 minutos, o sistema analisa os agendamentos dos clientes dentro da janela configurada.' },
                  { step: '2', title: 'Contagem por unidade', desc: 'Para cada cliente, conta quantos agendamentos ele tem em cada unidade.' },
                  { step: '3', title: 'Verificação de thresholds', desc: 'Se outra unidade tem mais agendamentos que a atual, e atinge os limites configurados, o cliente é reatribuído.' },
                  { step: '4', title: 'Atualização automática', desc: 'O campo unitId do cliente é atualizado no banco de dados e a mudança reflete imediatamente no sistema.' },
                ].map(item => (
                  <div key={item.step} className="flex gap-3">
                    <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold flex-shrink-0">
                      {item.step}
                    </div>
                    <div>
                      <p className={`text-sm font-medium ${textMain}`}>{item.title}</p>
                      <p className={`text-xs ${textSub} mt-0.5`}>{item.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Reset to defaults */}
            <div className="flex justify-end">
              <button
                onClick={() => {
                  const defaults: ClientUnitSettings = {
                    autoReassignEnabled: true,
                    reassignWindowDays: 60,
                    reassignMinAppointments: 3,
                    reassignThresholdPercent: 60,
                    notifyOnReassign: true,
                  };
                  setUnitSettings(defaults);
                  saveClientUnitSettings(defaults);
                  toast.success('Configurações restauradas', 'Valores padrão aplicados.');
                }}
                className="px-4 h-9 text-xs font-medium rounded-full border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
              >
                Restaurar padrões
              </button>
            </div>
          </div>
        );
      })()}

    </div>
  );
};
