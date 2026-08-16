import React, { useState, useMemo, useEffect } from 'react';
import {
    ClipboardList, Plus, Trash2, Search, User, DollarSign,
    PenTool, Package, ShoppingCart, CheckCircle, Receipt,
    CreditCard, Banknote, QrCode, XCircle, Timer, RotateCcw,
    CalendarDays, Store, Crown, Percent, TrendingUp,
    Filter, AlertTriangle, Star, History, BarChart3, CalendarRange,
    Settings, ToggleLeft, Clock, Zap, ShieldCheck, FileSpreadsheet,
    MessageSquare, Award, ArrowUpRight, ArrowDownRight, Save, BadgePercent,
    ChevronDown, ChevronUp
} from 'lucide-react';
import { Comanda, ComandaItem, Service, Product, TeamMember, CalendarEvent, Client } from '../types';
import { useConfirm } from '../components/ConfirmModal';
import { usePasswordConfirm } from '../components/PasswordConfirmModal';
import { authService } from '../lib/auth';
import { useToast } from '../components/Toast';
import { saveComanda, deleteComanda, saveComandaItem, deleteComandaItem, closeComanda, reopenComanda, saveCalendarEvent, createComandaFromAppointment, saveSubscriptionUsageLog, deleteSubscriptionUsageLogByItem, getServiceUsageCount, incrementSubscriptionUses } from '../lib/dataService';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { CustomDropdown } from '../components/CustomDropdown';
import { StatCard } from '../components/StatCard';
import { Modal } from '../components/ui/Modal';
import { formatCurrency as formatCurrencyUtil } from '../utils';
import { safeParseJsonArray } from '../lib/utils';
import { BOOKING_CHANNEL_LABELS, normalizeBookingChannel } from '../lib/studioCommissionEngine';

interface ComandaPageProps {
    currentUser: TeamMember;
}

const STATUS_MAP: Record<string, { label: string; color: string; darkColor: string; icon: React.ElementType }> = {
    open: { label: 'Aberta', color: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25', darkColor: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25', icon: ClipboardList },
    in_progress: { label: 'Em Atendimento', color: 'bg-blue-500/15 text-blue-500 border-blue-500/25', darkColor: 'bg-blue-500/15 text-blue-500 border-blue-500/25', icon: Timer },
    closed: { label: 'Finalizada', color: 'bg-muted text-muted-foreground border-border', darkColor: 'bg-muted text-muted-foreground border-border', icon: CheckCircle },
    cancelled: { label: 'Cancelada', color: 'bg-red-500/15 text-red-500 border-red-500/25', darkColor: 'bg-red-500/15 text-red-500 border-red-500/25', icon: XCircle },
};

const PAYMENT_METHODS = [
    { value: 'pix', label: 'PIX', icon: QrCode },
    { value: 'dinheiro', label: 'Dinheiro', icon: Banknote },
    { value: 'credito', label: 'Crédito', icon: CreditCard },
    { value: 'debito', label: 'Débito', icon: CreditCard },
];

const ORIGIN_CONFIG: Record<string, { label: string; icon: React.ElementType }> = {
    agenda: { label: 'Agenda', icon: CalendarDays },
    balcao: { label: 'Balcão', icon: Store },
    clube: { label: 'Clube', icon: Crown },
    manual: { label: 'Manual', icon: ClipboardList },
};

const SERVICE_CATEGORIES = [
    { value: 'all', label: 'Todos' },
    { value: 'corte', label: 'Tattoo' },
    { value: 'barba', label: 'Flash' },
    { value: 'combo', label: 'Combos' },
    { value: 'tratamento', label: 'Retoques' },
    { value: 'sobrancelha', label: 'Fine line' },
];

export const ComandaPage: React.FC<ComandaPageProps> = ({ currentUser }) => {
    const {
        setComandas, setCalendarEvents, subscriptions,
        permissions: contextPermissions
    } = useAppData();
    const {
        filteredServices: services, filteredClients: clients, filteredMembers: members,
        filteredComandas: comandas, filteredProducts: products,
        filteredCalendarEvents: calendarEvents, selectedUnitId
    } = useFilteredData();
    const { canCreate, canEdit, canDelete } = usePermissions(currentUser, contextPermissions);
    const confirm = useConfirm();
    const toast = useToast();
    const passwordConfirm = usePasswordConfirm();

    // â”€â”€ Theme Tokens â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const textMain = 'text-foreground';
    const textSub = 'text-muted-foreground';
    const bgCard = 'bg-card';
    const borderCol = 'border-border';
    const bgInput = 'bg-background';
    const bgMuted = 'bg-muted/20';
    const bgToggleOff = 'bg-muted';


    // â”€â”€ State â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const [activeTab, setActiveTab] = useState<'atendimentos' | 'historico' | 'configuracoes'>('atendimentos');
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('open');
    const [barberFilter, setBarberFilter] = useState<string>('all');
    const [selectedComandaId, setSelectedComandaId] = useState<string | null>(null);



    // â”€â”€ Comanda Settings (localStorage) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    const SETTINGS_KEY = 'comanda_settings_v1';

    const defaultSettings = {

        autoStatusEnabled: true,

        autoCreateComanda: true,

        autoCompleteEnabled: true,

        noShowToleranceMin: 15,

        defaultPaymentMethod: 'pix',

        autoCloseTimerMin: 0,

        requireClientForComanda: false,

        allowReopenClosed: true,

        showProductSuggestions: true,

    };

    type ComandaSettings = typeof defaultSettings;

    const [comandaSettings, setComandaSettings] = useState<ComandaSettings>(() => {

        try {

            const saved = localStorage.getItem(SETTINGS_KEY);

            return saved ? { ...defaultSettings, ...JSON.parse(saved) } : defaultSettings;

        } catch { return defaultSettings; }

    });

    const updateSetting = <K extends keyof ComandaSettings>(key: K, value: ComandaSettings[K]) => {

        setComandaSettings(prev => {

            const next = { ...prev, [key]: value };

            localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));

            return next;

        });

    };



    // â”€â”€ Auto-Status Engine (runs every 60s) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

    useEffect(() => {

        if (!comandaSettings.autoStatusEnabled) return;

        const tick = () => {

            const now = new Date();

            const todayEvents = calendarEvents.filter(e => {

                const evDate = new Date(e.year, e.month, e.date);

                return evDate.toDateString() === now.toDateString();

            });

            todayEvents.forEach(ev => {

                if (!ev.startTime || ev.status === 'completed' || ev.status === 'cancelled' || ev.status === 'no_show') return;

                const [sh, sm] = ev.startTime.split(':').map(Number);

                const startMin = sh * 60 + sm;

                const nowMin = now.getHours() * 60 + now.getMinutes();

                const duration = ev.duration || 30;

                const endMin = startMin + duration;



                // Rule 1: Auto "in_service" + create comanda

                if ((ev.status === 'confirmed' || ev.status === 'arrived') && nowMin >= startMin && nowMin < endMin) {

                    const updated = { ...ev, status: 'in_service' as const };

                    saveCalendarEvent(updated);

                    setCalendarEvents((prev: CalendarEvent[]) => prev.map(e => e.id === ev.id ? updated : e));

                    // Auto-create comanda

                    if (comandaSettings.autoCreateComanda && !ev.comandaId) {

                        const clientSub = ev.clientId ? getClientSubscription(ev.clientId) : null;
                        createComandaFromAppointment(ev, services, clients, currentUser.id, clientSub || undefined, clientSub?.plan || undefined).then(res => {

                            if (res.success && res.comanda) {

                                setComandas((prev: Comanda[]) => [...prev, res.comanda!]);

                                setCalendarEvents((prev: CalendarEvent[]) => prev.map(e => e.id === ev.id ? { ...e, status: 'in_service' as const, comandaId: res.comanda!.id } : e));

                            }

                        });

                    }

                }



                // Rule 2: Auto "completed"

                if (comandaSettings.autoCompleteEnabled && ev.status === 'in_service' && nowMin >= endMin) {

                    const updated = { ...ev, status: 'completed' as const };

                    saveCalendarEvent(updated);

                    setCalendarEvents((prev: CalendarEvent[]) => prev.map(e => e.id === ev.id ? updated : e));

                }



                // Rule 3: Auto "no_show"

                if (ev.status === 'confirmed' && nowMin >= startMin + comandaSettings.noShowToleranceMin && nowMin < endMin) {

                    const updated = { ...ev, status: 'no_show' as const };

                    saveCalendarEvent(updated);

                    setCalendarEvents((prev: CalendarEvent[]) => prev.map(e => e.id === ev.id ? updated : e));

                }

            });

        };

        tick(); // run once immediately

        const interval = setInterval(tick, 60000);

        return () => clearInterval(interval);

    }, [comandaSettings.autoStatusEnabled, comandaSettings.autoCompleteEnabled, comandaSettings.autoCreateComanda, comandaSettings.noShowToleranceMin, calendarEvents, services, clients, currentUser.id]);
    // Historico filters
    const [histDateFrom, setHistDateFrom] = useState(() => {
        const d = new Date(); d.setDate(1); return d.toISOString().split('T')[0];
    });
    const [histDateTo, setHistDateTo] = useState(() => new Date().toISOString().split('T')[0]);
    const [histBarber, setHistBarber] = useState('all');
    const [histService, setHistService] = useState('all');
    const [histSearchQuery, setHistSearchQuery] = useState('');
    const [histPayment, setHistPayment] = useState('all');
    const [histProduct, setHistProduct] = useState('all');
    const [detailComanda, setDetailComanda] = useState<Comanda | null>(null);
    const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

    // New Comanda Modal
    const [isNewComandaOpen, setIsNewComandaOpen] = useState(false);
    const [selectedTechnicianId, setselectedTechnicianId] = useState(currentUser.id);
    const [selectedClientId, setSelectedClientId] = useState('');
    const [walkInName, setWalkInName] = useState('');
    const [selectedBookingChannel, setSelectedBookingChannel] = useState('walk_in');

    // Quick-Add Panel
    const [quickAddTab, setQuickAddTab] = useState<'service' | 'product'>('service');
    const [quickAddSearch, setQuickAddSearch] = useState('');
    const [quickAddCategory, setQuickAddCategory] = useState('all');

    // Checkout Modal
    const [showCheckout, setShowCheckout] = useState(false);
    const [closePaymentMethod, setClosePaymentMethod] = useState('pix');
    const [closeDiscount, setCloseDiscount] = useState(0);
    const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
    const [tipAmount, setTipAmount] = useState(0);

    // Live timer
    const [now, setNow] = useState(new Date());
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(timer);
    }, []);

    // History pagination
    const HIST_PAGE_SIZE = 50;
    const [histVisibleCount, setHistVisibleCount] = useState(HIST_PAGE_SIZE);

    // Notes editing
    const [editingNotes, setEditingNotes] = useState<string | null>(null);
    const [notesValue, setNotesValue] = useState('');

    // â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const formatCurrency = (val: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0);

    const formatElapsed = (openedAt: string) => {
        const diff = Math.floor((now.getTime() - new Date(openedAt).getTime()) / 60000);
        if (diff < 1) return 'agora';
        if (diff < 60) return `${diff}min`;
        const h = Math.floor(diff / 60);
        const m = diff % 60;
        return m > 0 ? `${h}h ${m}min` : `${h}h`;
    };

    const getTimerColor = (openedAt: string) => {
        const min = Math.floor((now.getTime() - new Date(openedAt).getTime()) / 60000);
        if (min < 30) return 'text-emerald-500';
        if (min < 60) return 'text-amber-500';
        return 'text-red-500';
    };

    const handleExportCSV = () => {
        if (historyComandas.length === 0) return;
        const header = 'Cliente,Profissional,Data,Itens,Pagamento,Origem,Valor\n';
        const rows = historyComandas.map(c =>
            `"${c.clientName || 'Avulso'}","${c.technicianName}","${new Date(c.closedAt || c.openedAt).toLocaleDateString('pt-BR')}","${c.items?.length || 0}","${c.paymentMethod || '--'}","${c.origin || 'manual'}","${c.finalAmount.toFixed(2)}"`
        ).join('\n');
        const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `comandas_${new Date().toISOString().split('T')[0]}.csv`;
        a.click(); URL.revokeObjectURL(url);
        toast.success('CSV exportado!');
    };

    const handleSaveNotes = async (comandaId: string, notes: string) => {
        const comanda = comandas.find(c => c.id === comandaId);
        if (!comanda) return;
        const updated = { ...comanda, notes };
        const result = await saveComanda(updated);
        if (!result.success) { toast.error('Erro ao salvar notas'); return; }
        setComandas((prev: Comanda[]) => prev.map(c => c.id === comandaId ? { ...c, notes } : c));
        setDetailComanda(prev => prev?.id === comandaId ? { ...prev, notes } : prev);
        setEditingNotes(null);
        toast.success('Notas salvas!');
    };

    const technicians = useMemo(() =>
        members.filter(m => ['Admin', 'Manager', 'Technician', 'Sales Executive'].includes(m.role) && m.status === 'Active'),
        [members]
    );
    const clientsById = useMemo(() => new Map(clients.map(client => [client.id, client])), [clients]);
    const membersById = useMemo(() => new Map(members.map(member => [member.id, member])), [members]);

    const filteredComandas = useMemo(() => {
        return comandas
            .filter(c => {
                if (statusFilter !== 'all' && c.status !== statusFilter) return false;
                if (barberFilter !== 'all' && c.technicianId !== barberFilter) return false;
                if (searchQuery) {
                    const q = searchQuery.toLowerCase();
                    return (c.clientName?.toLowerCase().includes(q) ||
                        c.technicianName?.toLowerCase().includes(q) ||
                        c.id.toLowerCase().includes(q));
                }
                return true;
            })
            .sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime());
    }, [comandas, statusFilter, barberFilter, searchQuery]);

    const stats = useMemo(() => {
        const today = new Date().toDateString();
        const yesterday = new Date(Date.now() - 86400000).toDateString();
        const todayComandas = comandas.filter(c => new Date(c.openedAt).toDateString() === today);
        const yesterdayComandas = comandas.filter(c => new Date(c.openedAt).toDateString() === yesterday);
        const openCount = comandas.filter(c => c.status === 'open' || c.status === 'in_progress').length;
        const todayClosed = todayComandas.filter(c => c.status === 'closed');
        const yesterdayClosed = yesterdayComandas.filter(c => c.status === 'closed');
        const todayRevenue = todayClosed.reduce((sum, c) => sum + c.finalAmount, 0);
        const yesterdayRevenue = yesterdayClosed.reduce((sum, c) => sum + c.finalAmount, 0);
        const avgTicket = todayClosed.length > 0 ? todayRevenue / todayClosed.length : 0;
        const openComandas = comandas.filter(c => c.status === 'open' || c.status === 'in_progress');
        const avgTime = openComandas.length > 0
            ? Math.floor(openComandas.reduce((sum, c) => sum + (now.getTime() - new Date(c.openedAt).getTime()), 0) / openComandas.length / 60000)
            : 0;
        // Payment breakdown
        const paymentBreakdown: Record<string, number> = {};
        todayClosed.forEach(c => {
            const method = c.paymentMethod || 'outro';
            paymentBreakdown[method] = (paymentBreakdown[method] || 0) + c.finalAmount;
        });
        // technician ranking
        const barberStats: Record<string, { name: string; revenue: number; count: number }> = {};
        todayClosed.forEach(c => {
            if (!barberStats[c.technicianId]) barberStats[c.technicianId] = { name: c.technicianName || '?', revenue: 0, count: 0 };
            barberStats[c.technicianId].revenue += c.finalAmount;
            barberStats[c.technicianId].count++;
        });
        const barberRanking = Object.entries(barberStats)
            .map(([id, d]) => ({ id, ...d, avgTicket: d.count > 0 ? d.revenue / d.count : 0 }))
            .sort((a, b) => b.revenue - a.revenue);
        const revenueChange = yesterdayRevenue > 0 ? ((todayRevenue - yesterdayRevenue) / yesterdayRevenue * 100) : 0;
        return { openCount, todayRevenue, todayClosed: todayClosed.length, avgTicket, avgTime, paymentBreakdown, barberRanking, revenueChange };
    }, [comandas, now]);

    // History filtered comandas
    const historyComandas = useMemo(() => {
        const from = new Date(histDateFrom + 'T00:00:00');
        const to = new Date(histDateTo + 'T23:59:59');
        return comandas
            .filter(c => {
                if (c.status !== 'closed' && c.status !== 'cancelled') return false;
                const d = new Date(c.closedAt || c.openedAt);
                if (d < from || d > to) return false;
                if (histBarber !== 'all' && c.technicianId !== histBarber) return false;
                if (histService !== 'all') {
                    const hasService = c.items?.some(i => i.type === 'service' && i.itemId === histService);
                    if (!hasService) return false;
                }
                if (histPayment !== 'all' && c.paymentMethod !== histPayment) return false;
                if (histProduct !== 'all') {
                    const hasProduct = c.items?.some(i => i.type === 'product' && i.itemId === histProduct);
                    if (!hasProduct) return false;
                }
                if (histSearchQuery) {
                    const q = histSearchQuery.toLowerCase();
                    if (!c.clientName?.toLowerCase().includes(q) && !c.technicianName?.toLowerCase().includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => new Date(b.closedAt || b.openedAt).getTime() - new Date(a.closedAt || a.openedAt).getTime());
    }, [comandas, histDateFrom, histDateTo, histBarber, histService, histPayment, histProduct, histSearchQuery]);

    const historyStats = useMemo(() => {
        const total = historyComandas.reduce((sum, c) => sum + c.finalAmount, 0);
        const avg = historyComandas.length > 0 ? total / historyComandas.length : 0;
        return { count: historyComandas.length, total, avg };
    }, [historyComandas]);

    const visibleHistoryComandas = useMemo(() => historyComandas.slice(0, histVisibleCount), [historyComandas, histVisibleCount]);
    const hasMoreHistory = histVisibleCount < historyComandas.length;

    useEffect(() => {
        setHistVisibleCount(HIST_PAGE_SIZE);
        setExpandedHistoryId(null);
    }, [histDateFrom, histDateTo, histBarber, histService, histPayment, histProduct, histSearchQuery]);

    const selectedComanda = selectedComandaId ? comandas.find(c => c.id === selectedComandaId) : null;

    useEffect(() => {
        if (!comandas.length || selectedComandaId) return;
        const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
        const requestedId = new URLSearchParams(hashQuery).get('comandaId') || localStorage.getItem('barber_open_comanda_id');
        if (!requestedId || !comandas.some(c => c.id === requestedId)) return;
        setSelectedComandaId(requestedId);
        localStorage.removeItem('barber_open_comanda_id');
    }, [comandas, selectedComandaId]);

    // Quick-Add filtered items
    const quickAddItems = useMemo(() => {
        const q = quickAddSearch.toLowerCase();
        if (quickAddTab === 'service') {
            return services.filter(s => {
                if (!s.active) return false;
                if (q && !s.name.toLowerCase().includes(q)) return false;
                if (quickAddCategory !== 'all' && s.category !== quickAddCategory) return false;
                return true;
            });
        }
        return products.filter(p => {
            if (!p.active) return false;
            if (q && !p.name.toLowerCase().includes(q)) return false;
            return true;
        });
    }, [quickAddTab, quickAddSearch, quickAddCategory, services, products]);

    // Smart suggestions: client's most frequent service
    const clientSuggestions = useMemo(() => {
        if (!selectedComanda?.clientId) return { topService: null, lastVisit: null, totalSpent: 0, visitCount: 0 };
        const clientComandas = comandas.filter(c => c.clientId === selectedComanda.clientId && c.status === 'closed');
        const totalSpent = clientComandas.reduce((sum, c) => sum + c.finalAmount, 0);
        const visitCount = clientComandas.length;
        const lastVisit = clientComandas.length > 0
            ? new Date(clientComandas.sort((a, b) => new Date(b.closedAt || b.openedAt).getTime() - new Date(a.closedAt || a.openedAt).getTime())[0].closedAt || clientComandas[0].openedAt)
            : null;
        // Count service frequency
        const svcCount: Record<string, { name: string; count: number; id: string }> = {};
        clientComandas.forEach(c => {
            c.items?.forEach(item => {
                if (item.type === 'service') {
                    if (!svcCount[item.itemId]) svcCount[item.itemId] = { name: item.name, count: 0, id: item.itemId };
                    svcCount[item.itemId].count++;
                }
            });
        });
        const topService = Object.values(svcCount).sort((a, b) => b.count - a.count)[0] || null;
        return { topService, lastVisit, totalSpent, visitCount };
    }, [selectedComanda?.clientId, comandas]);

    const getClientSubscription = (clientId?: string, unitId?: string) => {
        if (!clientId) return null;
        if (!unitId) return null;
        const now = new Date();
        // Active subs first, then soft-cancelled (paid period still active)
        return subscriptions.find(s =>
            s.clientId === clientId &&
            s.status === 'active' &&
            s.unitId === unitId
        ) || subscriptions.find(s =>
            s.clientId === clientId &&
            (s.status === 'cancelled' || s.status === 'paused') &&
            s.endDate && new Date(s.endDate) > now &&
            s.unitId === unitId
        ) || null;
    };

    // Discount calculation
    const computedDiscount = useMemo(() => {
        if (!selectedComanda) return 0;
        if (discountType === 'percent') return (selectedComanda.totalAmount * closeDiscount) / 100;
        return closeDiscount;
    }, [selectedComanda, closeDiscount, discountType]);

    const computedFinal = useMemo(() => {
        if (!selectedComanda) return 0;
        return Math.max(0, selectedComanda.totalAmount - computedDiscount + tipAmount);
    }, [selectedComanda, computedDiscount, tipAmount]);

    const openCheckout = (comandaId?: string) => {
        if (comandaId) setSelectedComandaId(comandaId);
        setClosePaymentMethod(comandaSettings.defaultPaymentMethod || 'pix');
        setCloseDiscount(0);
        setDiscountType('fixed');
        setTipAmount(0);
        setShowCheckout(true);
    };

    // â”€â”€ Actions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const handleCreateComanda = async () => {
        if (!selectedTechnicianId) { toast.error('Selecione um profissional'); return; }
        if (selectedUnitId === 'all') { toast.error('Selecione uma unidade para abrir a comanda'); return; }
        const client = selectedClientId ? clients.find(c => c.id === selectedClientId) : null;
        const technician = members.find(m => m.id === selectedTechnicianId);
        const newComanda: Comanda = {
            id: crypto.randomUUID(),
            clientId: selectedClientId || undefined,
            clientName: client?.name || walkInName || 'Cliente Avulso',
            technicianId: selectedTechnicianId,
            technicianName: technician?.name || currentUser.name,
            status: 'open',
            totalAmount: 0, discountAmount: 0, finalAmount: 0,
            openedAt: new Date().toISOString(),
            items: [], origin: 'balcao', openedBy: currentUser.id,
            unitId: selectedUnitId,
            bookingChannel: normalizeBookingChannel(selectedBookingChannel),
        };
        const result = await saveComanda(newComanda);
        if (!result.success) { toast.error('Erro ao abrir comanda', result.error || 'Erro desconhecido'); return; }
        setComandas((prev: Comanda[]) => [newComanda, ...prev]);
        toast.success('Comanda aberta!');
        setIsNewComandaOpen(false);
        setSelectedClientId(''); setWalkInName(''); setSelectedBookingChannel('walk_in');
        setSelectedComandaId(newComanda.id);
    };

    const handleAddItem = async (comanda: Comanda, itemType: 'service' | 'product', item: Service | Product) => {
        try {
            // Low stock warning
            if (itemType === 'product' && (item as Product).stock <= (item as Product).minStock) {
                toast.warning('Estoque baixo', `${item.name}: apenas ${(item as Product).stock} unidades restantes`);
            }
            const newItem: ComandaItem = {
                id: crypto.randomUUID(), comandaId: comanda.id, type: itemType, itemId: item.id, name: item.name, quantity: 1,
                unitPrice: itemType === 'service' ? (item as Service).price : (item as Product).sellPrice,
                totalPrice: itemType === 'service' ? (item as Service).price : (item as Product).sellPrice,
                technicianId: comanda.technicianId,
                technicianName: comanda.technicianName,
            };

            // ═══ SUBSCRIPTION DISCOUNT LOGIC (Decisões #1, #5, #6, #8) ═══
            if (!comanda.unitId) {
                toast.error('Comanda sem unidade', 'Selecione uma unidade concreta antes de aplicar projeto ou adicionar itens.');
                return;
            }
            const sub = getClientSubscription(comanda.clientId, comanda.unitId);
            // getClientSubscription already validates: active OR soft-cancelled with future endDate
            if (sub?.plan) {
                const planAllowed = sub.plan.unitScope === 'all' ||
                    safeParseJsonArray(sub.plan.allowedUnitIds).includes(comanda.unitId);

                if (planAllowed) {
                    const rules = safeParseJsonArray(itemType === 'service' ? sub.plan.planServices : sub.plan.planProducts);
                    const rule = rules.find((r: any) =>
                        itemType === 'service' ? r.serviceId === item.id : r.productId === item.id
                    );

                    if (rule && Number(rule.discount) >= 0) {
                        let shouldApplyDiscount = false;
                        if (!rule.monthlyLimit) {
                            shouldApplyDiscount = true;
                        } else {
                            const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
                            const usageCount = await getServiceUsageCount(sub.id, item.id, monthStart);
                            if (usageCount < rule.monthlyLimit) {
                                shouldApplyDiscount = true;
                            } else {
                                toast.info('Limite atingido', `Uso ${usageCount}/${rule.monthlyLimit} neste mês. Cobrado preço integral.`);
                            }
                        }
                        if (shouldApplyDiscount) {
                            newItem.originalPrice = newItem.unitPrice;
                            newItem.unitPrice = +(newItem.unitPrice * (1 - rule.discount / 100)).toFixed(2);
                            newItem.totalPrice = newItem.unitPrice * newItem.quantity;
                            newItem.subscriptionDiscount = rule.discount;
                        }
                    }
                }
            }

            const result = await saveComandaItem(newItem);
            if (!result.success) { toast.error('Erro ao adicionar item', result.error || 'Erro desconhecido'); return; }

            // Register usage log + increment cache (Decisões #1, #6)
            if (newItem.subscriptionDiscount !== undefined && newItem.subscriptionDiscount !== null && sub) {
                await saveSubscriptionUsageLog({
                    id: crypto.randomUUID(),
                    subscriptionId: sub.id,
                    comandaId: comanda.id,
                    comandaItemId: newItem.id,
                    itemId: item.id,
                    type: itemType,
                    discountApplied: newItem.subscriptionDiscount,
                    originalPrice: newItem.originalPrice,
                    finalPrice: newItem.unitPrice,
                });
                await incrementSubscriptionUses(sub.id, 1);
            }

            setComandas(prev => prev.map(c => {
                if (c.id === comanda.id) {
                    const items = [...(c.items || []), newItem];
                    const total = items.reduce((sum, i) => sum + i.totalPrice, 0);
                    return { ...c, items, totalAmount: total, finalAmount: total - (c.discountAmount || 0) };
                }
                return c;
            }));
            toast.success(`${item.name} adicionado!${newItem.subscriptionDiscount !== undefined && newItem.subscriptionDiscount !== null ? ` (${newItem.subscriptionDiscount}% desc. projeto)` : ''}`);
        } catch (err: any) {
            console.error('[handleAddItem] Error:', err);
            toast.error('Erro ao adicionar item', err?.message || 'Erro inesperado');
        }
    };

    const handleRemoveItem = async (comanda: Comanda, itemId: string) => {
        const removedItem = (comanda.items || []).find(i => i.id === itemId);
        const itemName = removedItem?.name || 'este item';
        const ok = await confirm({ title: 'Remover Item', message: `Deseja remover "${itemName}" da comanda?`, variant: 'danger', confirmLabel: 'Remover', cancelLabel: 'Cancelar' });
        if (!ok) return;
        const result = await deleteComandaItem(itemId);
        if (!result.success) { toast.error('Erro ao remover item', result.error || ''); return; }

        // Decisão #2: Reverter usage log ao remover item de plano, mesmo com desconto 0%.
        if (removedItem?.subscriptionDiscount !== undefined && removedItem.subscriptionDiscount !== null) {
            await deleteSubscriptionUsageLogByItem(removedItem.id);
            const sub = getClientSubscription(comanda.clientId, comanda.unitId);
            if (sub) await incrementSubscriptionUses(sub.id, -1);
        }

        setComandas(prev => prev.map(c => {
            if (c.id === comanda.id) {
                const items = (c.items || []).filter(i => i.id !== itemId);
                const total = items.reduce((sum, i) => sum + i.totalPrice, 0);
                return { ...c, items, totalAmount: total, finalAmount: total - (c.discountAmount || 0) };
            }
            return c;
        }));
        toast.success('Item removido');
    };

    const handleCloseComanda = async () => {
        if (!selectedComandaId) return;
        const result = await closeComanda(selectedComandaId, closePaymentMethod, computedDiscount, currentUser.id, tipAmount);
        if (!result.success) { toast.error('Erro ao finalizar', result.error || ''); return; }
        const closedNow = new Date().toISOString();
        setComandas(prev => prev.map(c => {
            if (c.id === selectedComandaId) {
                const finalAmount = Math.max(0, c.totalAmount - computedDiscount + tipAmount);
                return { ...c, status: 'closed' as const, paymentMethod: closePaymentMethod, discountAmount: computedDiscount, finalAmount, closedAt: closedNow, closedBy: currentUser.id };
            }
            return c;
        }));
        toast.success('Comanda finalizada!');
        setShowCheckout(false); setCloseDiscount(0); setTipAmount(0);
        setSelectedComandaId(null);
    };

    const handleDeleteComanda = async (id: string) => {
        const ok = await confirm({ title: 'Excluir Comanda', message: 'Tem certeza? Todos os itens serao excluidos.', variant: 'danger', confirmLabel: 'Excluir', cancelLabel: 'Cancelar' });
        if (!ok) return;
        const result = await deleteComanda(id);
        if (!result.success) { toast.error('Erro ao excluir', result.error || ''); return; }
        setComandas((prev: Comanda[]) => prev.filter(c => c.id !== id));
        toast.success('Comanda excluida');
        if (selectedComandaId === id) setSelectedComandaId(null);
    };

    const handleReopenComanda = async (id: string) => {
        const ok = await confirm({ title: 'Reabrir Comanda', message: 'Deseja reabrir esta comanda? O status voltara para "Aberta" e os campos de pagamento serao limpos.', variant: 'danger', confirmLabel: 'Reabrir', cancelLabel: 'Cancelar' });
        if (!ok) return;
        const result = await reopenComanda(id);
        if (!result.success) { toast.error('Erro ao reabrir', result.error || ''); return; }
        setComandas(prev => prev.map(c => {
            if (c.id === id) return { ...c, status: 'open' as const, closedAt: undefined, closedBy: undefined, paymentMethod: undefined, discountAmount: 0, finalAmount: c.totalAmount };
            return c;
        }));
        setDetailComanda(null);
        toast.success('Comanda reaberta!');
    };
    // â”€â”€ Suggest top service for client â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const handleSuggestService = () => {
        if (!selectedComanda || !clientSuggestions.topService) return;
        const svc = services.find(s => s.id === clientSuggestions.topService!.id);
        if (svc) handleAddItem(selectedComanda, 'service', svc);
    };

    // â”€â”€ Origin Badge â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    const OriginBadge: React.FC<{ origin?: string; size?: 'sm' | 'md' }> = ({ origin, size = 'sm' }) => {
        const o = origin || 'manual';
        const cfg = ORIGIN_CONFIG[o] || ORIGIN_CONFIG.manual;
        const Icon = cfg.icon;
        const colorMap: Record<string, string> = {
            agenda: 'bg-blue-500/15 text-blue-500 border-blue-500/25',
            balcao: 'bg-amber-500/15 text-amber-500 border-amber-500/25',
            clube: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/25',
            manual: 'bg-muted text-muted-foreground border-border',
        };
        const cls = colorMap[o] || colorMap.manual;
        if (size === 'md') return <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${cls}`}><Icon size={12} />{cfg.label}</span>;
        return <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${cls}`}><Icon size={9} />{cfg.label}</span>;
    };

    const isComandaActive = (c: Comanda) => c.status === 'open' || c.status === 'in_progress';

    const SettingsCard: React.FC<{
        icon: React.ElementType;
        title: string;
        description: string;
        tone: string;
        children: React.ReactNode;
    }> = ({ icon: Icon, title, description, tone, children }) => (
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="mb-4 flex items-start gap-3">
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>
                    <Icon size={18} />
                </div>
                <div className="min-w-0">
                    <h3 className="text-sm font-bold text-foreground">{title}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
                </div>
            </div>
            <div className="space-y-2">{children}</div>
        </section>
    );

    const ToggleSetting: React.FC<{
        icon?: React.ElementType;
        title: string;
        description: string;
        checked: boolean;
        onChange: () => void;
    }> = ({ icon: Icon = ToggleLeft, title, description, checked, onChange }) => (
        <div className="flex flex-col gap-3 rounded-lg bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
                <Icon size={16} className={checked ? 'mt-0.5 shrink-0 text-emerald-500' : 'mt-0.5 shrink-0 text-muted-foreground'} />
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{description}</p>
                </div>
            </div>
            <button
                type="button"
                onClick={onChange}
                className={`relative h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors ${checked ? 'bg-emerald-500' : 'bg-muted'}`}
                aria-pressed={checked}
            >
                <span className={`block h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : 'translate-x-0'}`} />
            </button>
        </div>
    );

    const NumberSetting: React.FC<{
        icon: React.ElementType;
        title: string;
        description: string;
        value: number;
        min: number;
        max: number;
        suffix: string;
        onChange: (value: number) => void;
    }> = ({ icon: Icon, title, description, value, min, max, suffix, onChange }) => (
        <div className="flex flex-col gap-3 rounded-lg bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
                <Icon size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{description}</p>
                </div>
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
                <input
                    type="number"
                    min={min}
                    max={max}
                    value={value}
                    onChange={e => onChange(Number(e.target.value) || 0)}
                    className="h-9 w-20 rounded-lg border border-input bg-background px-2 text-center text-xs text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <span className="text-[10px] text-muted-foreground">{suffix}</span>
            </div>
        </div>
    );

    const getAvatarUrl = (person?: { image?: string; avatar?: string; profilePic?: string }) =>
        person?.profilePic || person?.image || person?.avatar || '';

    const getComandaClient = (comanda: Comanda) => comanda.clientId ? clientsById.get(comanda.clientId) : undefined;
    const getComandaBarber = (comanda: Comanda) => membersById.get(comanda.technicianId);
    const getComandaAvatarUrl = (comanda: Comanda) => getAvatarUrl(getComandaClient(comanda));

    const PersonAvatar: React.FC<{ name?: string; src?: string; size?: 'sm' | 'md' | 'lg' }> = ({ name, src, size = 'md' }) => {
        const sizeClass = size === 'lg' ? 'h-11 w-11 text-sm' : size === 'sm' ? 'h-7 w-7 text-[10px]' : 'h-9 w-9 text-xs';
        return (
            <span className={`${sizeClass} flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-bold text-primary ring-1 ring-primary/15`}>
                {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : (name || 'A')[0].toUpperCase()}
            </span>
        );
    };

    // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
    // â–ˆâ–ˆ  RENDER  â–ˆâ–ˆ
    // â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
    return (
        <div className="animate-in fade-in duration-500 h-full flex flex-col pb-16 md:pb-0">

            {/* ===================== NEW COMANDA MODAL ===================== */}
            {isNewComandaOpen && (
                <Modal
                    open={isNewComandaOpen}
                    onClose={() => setIsNewComandaOpen(false)}
                    title="Nova Comanda"
                    description="Atendimento de balcão"
                    icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Store size={20} /></span>}
                    size="sm"
                    footer={(
                        <button
                            type="button"
                            onClick={handleCreateComanda}
                            disabled={!selectedTechnicianId}
                            className={`h-11 w-full rounded-full text-sm font-bold transition-all flex items-center justify-center gap-2 ${selectedTechnicianId ? 'bg-primary hover:bg-primary/90 text-white' : 'bg-muted text-muted-foreground cursor-not-allowed border border-border'}`}
                        >
                            <Plus size={18} /> Abrir Comanda
                        </button>
                    )}
                >
                    <div>
                        <div className="mb-2 flex items-center justify-between">
                            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                                Profissional
                            </label>
                            <span className="text-[11px] font-medium text-muted-foreground">{technicians.length} disponíveis</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            {technicians.slice(0, 6).map(b => {
                                const isSelected = selectedTechnicianId === b.id;
                                return (
                                    <button
                                        key={b.id}
                                        type="button"
                                        onClick={() => setselectedTechnicianId(b.id)}
                                        className={`min-h-[104px] rounded-lg border p-3 text-center transition-all ${isSelected ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary/20' : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/30'}`}
                                    >
                                        <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-bold text-primary">
                                            {getAvatarUrl(b) ? <img src={getAvatarUrl(b)} alt="" className="h-full w-full object-cover" /> : b.name[0]}
                                        </span>
                                        <span className={`block w-full truncate text-xs font-bold ${isSelected ? 'text-primary' : 'text-foreground'}`}>
                                            {b.name.split(' ')[0]}
                                        </span>
                                        {isSelected && <span className="mt-1 block text-[10px] font-semibold text-primary">Selecionado</span>}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div>
                        <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Cliente <span className="font-normal normal-case">(opcional)</span>
                        </label>
                        <CustomDropdown
                            value={selectedClientId}
                            onChange={setSelectedClientId}
                            options={[{ value: '', label: 'Sem cliente vinculado' }, ...clients.map(c => ({ value: c.id, label: c.name }))]}
                            placeholder="Buscar cliente..."
                        />
                    </div>

                    {!selectedClientId && (
                        <div>
                            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                                Identificação
                            </label>
                            <input
                                type="text"
                                value={walkInName}
                                onChange={e => setWalkInName(e.target.value)}
                                placeholder="Ex: João (cadeira 2)"
                                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
                            />
                        </div>
                    )}

                    <div>
                        <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            Canal da comissão
                        </label>
                        <CustomDropdown
                            value={selectedBookingChannel}
                            onChange={value => setSelectedBookingChannel(normalizeBookingChannel(value))}
                            options={Object.entries(BOOKING_CHANNEL_LABELS).map(([value, label]) => ({ value, label }))}
                        />
                    </div>
                </Modal>
            )}

            {/* ===================== CHECKOUT MODAL ===================== */}
            {showCheckout && selectedComanda && (
                <Modal
                    open={showCheckout}
                    onClose={() => setShowCheckout(false)}
                    title="Finalizar Pagamento"
                    description={`${selectedComanda.clientName || 'Cliente Avulso'} • ${selectedComanda.technicianName || 'Profissional'}`}
                    icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500"><Receipt size={20} /></span>}
                    size="md"
                    footer={(
                        <>
                            <button
                                type="button"
                                onClick={() => setShowCheckout(false)}
                                className="h-11 flex-1 rounded-full border border-input px-4 text-sm font-semibold text-foreground hover:bg-muted transition-colors"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleCloseComanda}
                                className="h-11 flex-1 rounded-full bg-emerald-500 px-4 text-sm font-bold text-white hover:bg-emerald-600 transition-colors flex items-center justify-center gap-2"
                            >
                                <CheckCircle size={17} /> Finalizar {formatCurrency(computedFinal)}
                            </button>
                        </>
                    )}
                >
                            <div className="rounded-lg border border-border bg-muted/20 p-4">
                                <div className="mb-3 flex items-center justify-between">
                                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Resumo</p>
                                    <span className="text-xs font-semibold text-muted-foreground">{selectedComanda.items?.length || 0} itens</span>
                                </div>
                                <div className="space-y-2">
                                {selectedComanda.items?.map(item => (
                                    <div key={item.id} className="flex items-start justify-between gap-3 text-sm">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-muted-foreground">{item.quantity}x</span>
                                                <span className="font-medium text-foreground truncate">{item.name}</span>
                                            </div>
                                            {item.subscriptionDiscount && (
                                                <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                                                    -{item.subscriptionDiscount}%
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {item.subscriptionDiscount && item.originalPrice && (
                                                <span className="text-xs text-muted-foreground line-through opacity-50">{formatCurrency(item.originalPrice * item.quantity)}</span>
                                            )}
                                            <span className={`font-semibold ${item.subscriptionDiscount ? 'text-emerald-500' : 'text-foreground'}`}>{formatCurrency(item.totalPrice)}</span>
                                        </div>
                                    </div>
                                ))}
                                </div>
                                {/* Plan savings line */}
                                {(() => {
                                    const savings = (selectedComanda.items || []).reduce((sum, i) =>
                                        sum + (i.subscriptionDiscount && i.originalPrice ? (i.originalPrice - i.unitPrice) * i.quantity : 0), 0);
                                    return savings > 0 ? (
                                        <div className="mt-3 flex justify-between border-t border-border pt-3 text-xs">
                                            <span className="flex items-center gap-1 font-medium text-emerald-500">
                                                <Crown size={10} /> Economia do projeto
                                            </span>
                                            <span className="font-bold text-emerald-500">
                                                - {formatCurrency(savings)}
                                            </span>
                                        </div>
                                    ) : null;
                                })()}
                                <div className="mt-3 flex justify-between border-t border-border pt-3">
                                    <span className="text-sm font-bold text-foreground">Subtotal</span>
                                    <span className="font-bold text-foreground">{formatCurrency(selectedComanda.totalAmount)}</span>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-2">Desconto</label>
                                <div className="flex gap-2">
                                    <div className="flex-1 relative">
                                        <input type="number" value={closeDiscount} onChange={e => setCloseDiscount(Math.max(0, parseFloat(e.target.value) || 0))} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20" min="0" step="0.01" />
                                    </div>
                                    <div className="flex h-10 shrink-0 overflow-hidden rounded-full border border-input bg-background">
                                        <button type="button" onClick={() => setDiscountType('fixed')} className={`px-4 text-xs font-bold transition-colors ${discountType === 'fixed' ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted'}`}>R$</button>
                                        <button type="button" onClick={() => setDiscountType('percent')} className={`px-4 text-xs font-bold transition-colors ${discountType === 'percent' ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted'}`}><Percent size={12} /></button>
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-muted-foreground mb-2">Gorjeta</label>
                                <div className="grid grid-cols-4 gap-2">
                                    {[0, 5, 10, 15].map(v => (
                                        <button key={v} type="button" onClick={() => setTipAmount(v === 0 ? 0 : (selectedComanda.totalAmount * v / 100))} className={`h-10 rounded-full border text-xs font-bold transition-all ${tipAmount > 0 && selectedComanda.totalAmount > 0 && Math.round(tipAmount / selectedComanda.totalAmount * 100) === v ? 'border-primary bg-primary/10 text-primary' : 'border-input text-muted-foreground hover:bg-muted'}`}>
                                            {v === 0 ? 'Sem' : `${v}%`}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div>
                                <label className="mb-2 block text-xs font-semibold text-muted-foreground">Forma de Pagamento</label>
                                <div className="grid grid-cols-2 gap-2">
                                    {PAYMENT_METHODS.map(m => {
                                        const Icon = m.icon;
                                        return (
                                            <button key={m.value} type="button" onClick={() => setClosePaymentMethod(m.value)} className={`flex h-12 items-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-all ${closePaymentMethod === m.value ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary/20' : 'border-input text-muted-foreground hover:border-primary/50 hover:bg-muted/30'}`}>
                                                <Icon size={16} />{m.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4">
                                {computedDiscount > 0 && <div className="mb-1 flex justify-between"><span className="text-xs text-muted-foreground">Desconto</span><span className="text-sm font-medium text-red-500">-{formatCurrency(computedDiscount)}</span></div>}
                                {tipAmount > 0 && <div className="mb-1 flex justify-between"><span className="text-xs text-muted-foreground">Gorjeta</span><span className="text-sm font-medium text-foreground">+{formatCurrency(tipAmount)}</span></div>}
                                <div className="flex items-end justify-between gap-3">
                                    <span className="font-bold text-foreground">Total</span>
                                    <span className="text-2xl font-black text-emerald-500">{formatCurrency(computedFinal)}</span>
                                </div>
                            </div>
                </Modal>
            )}

            {/* ===================== PAGE HEADER ===================== */}
            <div className="flex flex-col gap-4 mb-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-foreground">Frente de Caixa</h1>
                    <p className="text-sm text-muted-foreground">Comandas, atendimento e fechamento de caixa.</p>
                </div>
                {canCreate('/comanda') && (
                    <button onClick={() => setIsNewComandaOpen(true)} className="h-10 px-4 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap">
                        <Plus size={18} /> Nova Comanda
                    </button>
                )}
            </div>

            {/* ===================== KPI CARDS (Dashboard pattern) ===================== */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                <StatCard label="Comandas Abertas" value={String(stats.openCount)} Icon={ClipboardList} color="text-emerald-500" bgIconColor="bg-emerald-500/15" subtitle="em atendimento agora" />
                <StatCard label="Faturado Hoje" value={formatCurrency(stats.todayRevenue)} Icon={DollarSign} subtitle={`${stats.todayClosed} atendimentos`} />
                <StatCard label="Ticket médio" value={formatCurrency(stats.avgTicket)} Icon={Receipt} color="text-amber-500" bgIconColor="bg-amber-500/15" />
                <StatCard label="Tempo médio" value={stats.avgTime > 0 ? `${stats.avgTime} min` : '--'} Icon={Timer} color="text-blue-500" bgIconColor="bg-blue-500/15" subtitle="das comandas abertas" />
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 mb-5">
                <div className="rounded-lg border border-border bg-card p-4">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <Award size={16} className="text-amber-500" />
                            <h2 className={`text-sm font-bold ${textMain}`}>Ranking de Profissionales hoje</h2>
                        </div>
                        {stats.revenueChange !== 0 && (
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${stats.revenueChange > 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                                {stats.revenueChange > 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                                {Math.abs(stats.revenueChange).toFixed(0)}% vs ontem
                            </span>
                        )}
                    </div>
                    {stats.barberRanking.length === 0 ? (
                        <p className={`text-xs ${textSub}`}>Nenhuma comanda finalizada hoje.</p>
                    ) : (
                        <div className="space-y-2">
                            {stats.barberRanking.slice(0, 4).map((technician, index) => (
                                <div key={technician.id} className={`flex items-center justify-between rounded-lg ${bgMuted} px-3 py-2`}>
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-[10px] font-black flex items-center justify-center shrink-0">{index + 1}</span>
                                        <div className="min-w-0">
                                            <p className={`text-xs font-bold ${textMain} truncate`}>{technician.name}</p>
                                            <p className={`text-[10px] ${textSub}`}>{technician.count} atend. • ticket {formatCurrency(technician.avgTicket)}</p>
                                        </div>
                                    </div>
                                    <span className="text-xs font-black text-emerald-500">{formatCurrency(technician.revenue)}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="rounded-lg border border-border bg-card p-4">
                    <div className="flex items-center gap-2 mb-3">
                        <Banknote size={16} className="text-emerald-500" />
                        <h2 className={`text-sm font-bold ${textMain}`}>Resumo de caixa hoje</h2>
                    </div>
                    {Object.keys(stats.paymentBreakdown).length === 0 ? (
                        <p className={`text-xs ${textSub}`}>Nenhum pagamento registrado hoje.</p>
                    ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {PAYMENT_METHODS.map(method => {
                                const amount = stats.paymentBreakdown[method.value] || 0;
                                const Icon = method.icon;
                                return (
                                    <div key={method.value} className={`rounded-lg ${bgMuted} px-3 py-2`}>
                                        <div className={`flex items-center gap-1.5 text-[10px] ${textSub} mb-1`}>
                                            <Icon size={11} /> {method.label}
                                        </div>
                                        <p className={`text-sm font-black ${amount > 0 ? 'text-emerald-500' : textMain}`}>{formatCurrency(amount)}</p>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>

            {/* ===================== TAB SWITCHER ===================== */}
            <div className="mb-4 flex w-full items-center gap-2 overflow-x-auto border-b border-border">
                <button onClick={() => setActiveTab('atendimentos')} className={`flex min-w-fit items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab === 'atendimentos' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <ClipboardList size={16} /> Atendimentos
                </button>
                <button onClick={() => setActiveTab('historico')} className={`flex min-w-fit items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab === 'historico' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <History size={16} /> Histórico
                </button>
                <button onClick={() => setActiveTab('configuracoes')} className={`flex min-w-fit items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${activeTab === 'configuracoes' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    <Settings size={16} /> Configurações
                </button>
            </div>

            {/* ===================== TAB: ATENDIMENTOS ===================== */}
            {activeTab === 'atendimentos' && (<>

                {/* technician FILTER PILLS */}
                <div className="flex items-center gap-2 mb-4 overflow-x-auto pb-1">
                    <button onClick={() => setBarberFilter('all')} className={`flex h-9 items-center gap-1.5 px-3 rounded-full text-xs font-semibold border whitespace-nowrap transition-all ${barberFilter === 'all' ? 'bg-primary text-white border-primary shadow-sm' : 'border-input text-muted-foreground hover:border-primary/40 hover:bg-muted/30'}`}>
                        <Filter size={11} /> Todos
                    </button>
                    {technicians.map(b => (
                        <button key={b.id} onClick={() => setBarberFilter(barberFilter === b.id ? 'all' : b.id)} className={`flex h-9 items-center gap-1.5 px-3 rounded-full text-xs font-semibold border whitespace-nowrap transition-all ${barberFilter === b.id ? 'bg-primary text-white border-primary shadow-sm' : 'border-input text-muted-foreground hover:border-primary/40 hover:bg-muted/30'}`}>
                            {getAvatarUrl(b) ? <img src={getAvatarUrl(b)} alt="" className="w-4 h-4 rounded-full object-cover" /> : <User size={11} />}
                            {b.name.split(' ')[0]}
                        </button>
                    ))}
                </div>

                {/* ===================== 2-COLUMN LAYOUT ===================== */}
                <div className="grid flex-1 grid-cols-1 gap-4 lg:min-h-0 lg:grid-cols-[360px_minmax(0,1fr)] lg:overflow-hidden xl:grid-cols-[380px_minmax(0,1fr)]">

                    {/* LEFT: Comanda List */}
                    <div className="flex min-h-[320px] max-h-[46dvh] flex-col overflow-hidden rounded-lg border border-border bg-card lg:max-h-none lg:min-h-0">
                        <div className="p-3 border-b border-border space-y-3">
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} />
                                <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Buscar cliente, Profissional..." className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20" />
                            </div>
                            <div className="flex gap-1.5 overflow-x-auto">
                                {[{ value: 'all', label: 'Todas' }, { value: 'open', label: 'Abertas' }, { value: 'in_progress', label: 'Atend.' }, { value: 'closed', label: 'Fechadas' }].map(f => (
                                    <button key={f.value} onClick={() => setStatusFilter(f.value)} className={`h-7 px-3 rounded-full text-[10px] font-semibold border whitespace-nowrap transition-all ${statusFilter === f.value ? 'bg-primary text-white border-primary shadow-sm' : 'border-input text-muted-foreground hover:border-primary/40 hover:bg-muted/30'}`}>{f.label}</button>
                                ))}
                            </div>
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                            {filteredComandas.length === 0 ? (
                                <div className={`text-center py-12 ${textSub}`}>
                                    <ClipboardList size={36} className="mx-auto mb-2 opacity-20" />
                                    <p className="text-xs">Nenhuma comanda</p>
                                </div>
                            ) : (
                                <div className="p-2 space-y-1.5">
                                    {filteredComandas.map(c => {
                                        const s = STATUS_MAP[c.status] || STATUS_MAP.open;
                                        const isSelected = selectedComandaId === c.id;
                                        const elapsed = isComandaActive(c) ? formatElapsed(c.openedAt) : undefined;
                                        const technician = getComandaBarber(c);
                                        return (
                                            <button key={c.id} onClick={() => { setSelectedComandaId(c.id); setShowCheckout(false); }} className={`group w-full rounded-lg border p-3 text-left transition-all ${isSelected ? 'border-primary bg-primary/10 shadow-sm shadow-primary/10' : 'border-border bg-card hover:border-primary/30 hover:bg-muted/25'}`}>
                                                <div className="mb-2 flex items-start justify-between gap-3">
                                                    <div className="flex min-w-0 items-center gap-2.5">
                                                        <PersonAvatar name={c.clientName || c.technicianName} src={getComandaAvatarUrl(c)} size="md" />
                                                        <div className="min-w-0">
                                                            <p className="truncate text-sm font-bold text-foreground">{c.clientName || 'Cliente Avulso'}</p>
                                                            <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-muted-foreground">
                                                                {getAvatarUrl(technician) && <img src={getAvatarUrl(technician)} alt="" className="h-3.5 w-3.5 rounded-full object-cover" />}
                                                                <span className="truncate">{c.technicianName}</span>
                                                            </p>
                                                        </div>
                                                    </div>
                                                    <div className="flex shrink-0 flex-col items-end gap-1">
                                                        <span className={`text-sm font-black ${c.status === 'closed' ? 'text-emerald-500' : 'text-foreground'}`}>{formatCurrency(c.finalAmount || c.totalAmount)}</span>
                                                        {elapsed && (
                                                            <span className={`inline-flex items-center gap-0.5 text-[9px] font-bold tabular-nums ${getTimerColor(c.openedAt)}`}>
                                                                <Timer size={9} /> {elapsed}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2">
                                                        <OriginBadge origin={c.origin} />
                                                        {c.items && c.items.length > 0 && <span className={`text-[10px] ${textSub}`}>{c.items.length} {c.items.length === 1 ? 'item' : 'itens'}</span>}
                                                    </div>
                                                    <div className="flex items-center gap-1.5">
                                                        {isComandaActive(c) && c.items && c.items.length > 0 && (
                                                            <span onClick={(e) => { e.stopPropagation(); openCheckout(c.id); }} className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500 text-white cursor-pointer hover:bg-emerald-600 transition-colors">
                                                                <Receipt size={8} /> Finalizar
                                                            </span>
                                                        )}
                                                        <div className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${s.color}`}>{s.label}</div>
                                                    </div>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* â”€â”€â”€ RIGHT: Detail + Quick-Add â”€â”€â”€ */}
                    <div className="flex min-h-0 flex-col overflow-hidden">
                        {!selectedComanda ? (
                            <div className="flex min-h-[220px] items-center justify-center rounded-lg border border-border bg-card lg:min-h-0 lg:flex-1">
                                <div className={`text-center ${textSub}`}>
                                    <Receipt size={48} className="mx-auto mb-3 opacity-15" />
                                    <p className="text-sm font-medium mb-1">Selecione uma comanda</p>
                                    <p className="text-xs opacity-60">Clique em uma comanda na listagem ao lado</p>
                                </div>
                            </div>
                        ) : (
                            <div className="flex min-h-[520px] max-h-[calc(100dvh-9rem)] flex-col overflow-hidden rounded-lg border border-border bg-card lg:min-h-0 lg:max-h-none lg:flex-1">
                                {/* Detail Header */}
                                <div className="flex shrink-0 flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <PersonAvatar name={selectedComanda.clientName || selectedComanda.technicianName} src={getComandaAvatarUrl(selectedComanda)} size="lg" />
                                        <div className="min-w-0">
                                            <h3 className={`font-bold text-sm ${textMain}`}>{selectedComanda.clientName || 'Cliente Avulso'}</h3>
                                            <p className={`text-xs ${textSub} mt-0.5`}>
                                                <span className="font-mono text-[10px] opacity-50">#{selectedComanda.id.slice(0, 8)}</span>
                                                {' • '}{selectedComanda.technicianName}
                                            </p>
                                            <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                                                <OriginBadge origin={selectedComanda.origin} size="sm" />
                                                {selectedComanda.projectId || selectedComanda.projectSessionId ? (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/25 bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-violet-500">
                                                        <PenTool size={9} />Projeto
                                                    </span>
                                                ) : (() => { const unitId = selectedComanda.unitId; const sub = unitId ? subscriptions.find(s => s.clientId === selectedComanda.clientId && s.status !== 'cancelled' && s.unitId === unitId) : undefined; if (!sub) return null; const isOverdue = sub.status === 'overdue'; const isPending = sub.status === 'pending_payment'; return <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${isOverdue ? 'bg-red-500/15 text-red-500 border-red-500/25' : isPending ? 'bg-blue-500/15 text-blue-500 border-blue-500/25' : 'bg-muted text-muted-foreground border-border'}`}><Crown size={9} />{isOverdue ? 'Legado atrasado' : isPending ? 'Legado pendente' : 'Legado'}</span>; })()}
                                                {isComandaActive(selectedComanda) && (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/25 bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-500">
                                                        <Timer size={9} />{formatElapsed(selectedComanda.openedAt)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-2">
                                        <div className="hidden rounded-lg bg-muted/20 px-3 py-1.5 text-right sm:block">
                                            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Total</p>
                                            <p className="text-sm font-black text-emerald-500">{formatCurrency(selectedComanda.finalAmount)}</p>
                                        </div>
                                        {(() => { const s = STATUS_MAP[selectedComanda.status] || STATUS_MAP.open; const StatusIcon = s.icon; return <div className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${s.color}`}><StatusIcon size={12} />{s.label}</div>; })()}
                                    </div>
                                </div>

                                {/* Smart Client Info Banner */}
                                {selectedComanda.clientId && clientSuggestions.visitCount > 0 && (
                                    <div className="flex flex-col gap-2 border-b border-border bg-muted/20 px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
                                        <div className="flex items-center gap-1.5">
                                            <History size={11} className={textSub} />
                                            <span className={`text-[10px] ${textSub}`}>{clientSuggestions.visitCount} visitas</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <TrendingUp size={11} className={textSub} />
                                            <span className={`text-[10px] ${textSub}`}>Total: {formatCurrency(clientSuggestions.totalSpent)}</span>
                                        </div>
                                        {clientSuggestions.lastVisit && (
                                            <div className="flex items-center gap-1.5">
                                                <CalendarDays size={11} className={textSub} />
                                                <span className={`text-[10px] ${textSub}`}>Última: {clientSuggestions.lastVisit.toLocaleDateString('pt-BR')}</span>
                                            </div>
                                        )}
                                        {clientSuggestions.topService && isComandaActive(selectedComanda) && (!selectedComanda.items || selectedComanda.items.length === 0) && (
                                            <button onClick={handleSuggestService} className="flex h-8 items-center justify-center gap-1 rounded-full border border-primary/30 px-3 text-[10px] font-bold text-primary transition-colors hover:bg-primary/10 sm:ml-auto">
                                                <Star size={10} /> Sugerir: {clientSuggestions.topService.name}
                                            </button>
                                        )}
                                    </div>
                                )}

                                {/* Items List */}
                                <div className="flex-1 overflow-y-auto custom-scrollbar">
                                    <div className="p-4">
                                        <h4 className={`text-xs font-semibold ${textSub} uppercase tracking-wider mb-3`}>Itens da Comanda</h4>
                                        {(!selectedComanda.items || selectedComanda.items.length === 0) ? (
                                            <div className={`text-center py-8 ${textSub}`}>
                                                <ShoppingCart size={32} className="mx-auto mb-2 opacity-15" />
                                                <p className="text-xs">Nenhum item adicionado</p>
                                                {isComandaActive(selectedComanda) && <p className="text-[10px] opacity-60 mt-1">Use o painel abaixo para adicionar</p>}
                                            </div>
                                        ) : (
                                            <div className="space-y-2">
                                                {selectedComanda.items.map(item => (
                                                    <div key={item.id} className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors hover:border-primary/20 sm:flex-row sm:items-center sm:justify-between ${item.subscriptionDiscount ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-border'}`}>
                                                        <div className="flex min-w-0 items-center gap-3">
                                                            <div className={`rounded-lg p-2 ${item.subscriptionDiscount ? 'bg-emerald-500/15 text-emerald-500' : item.type === 'service' ? 'bg-primary/10 text-primary' : 'bg-amber-500/15 text-amber-500'}`}>
                                                                {item.subscriptionDiscount ? <Crown size={14} /> : item.type === 'service' ? <PenTool size={14} /> : <Package size={14} />}
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-1.5">
                                                                    <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
                                                                    {item.subscriptionDiscount && (
                                                                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-500">
                                                                            <BadgePercent size={8} /> -{item.subscriptionDiscount}%
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="flex items-center gap-1.5">
                                                                    {item.subscriptionDiscount && item.originalPrice ? (
                                                                        <>
                                                                            <p className={`text-xs ${textSub} line-through opacity-50`}>{item.quantity}x {formatCurrency(item.originalPrice)}</p>
                                                                            <p className="text-xs font-medium text-emerald-500">{item.quantity}x {formatCurrency(item.unitPrice)}</p>
                                                                        </>
                                                                    ) : (
                                                                        <p className={`text-xs ${textSub}`}>{item.quantity}x {formatCurrency(item.unitPrice)}</p>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center justify-between gap-3 sm:justify-end">
                                                            <span className={`text-sm font-bold ${item.subscriptionDiscount ? 'text-emerald-500' : 'text-foreground'}`}>{formatCurrency(item.totalPrice)}</span>
                                                            {isComandaActive(selectedComanda) && (
                                                                <button onClick={() => handleRemoveItem(selectedComanda, item.id)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 transition-colors"><Trash2 size={13} /></button>
                                                            )}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Quick-Add Panel (inline) */}
                                    {isComandaActive(selectedComanda) && (
                                        <div className="mx-4 mb-4 overflow-hidden rounded-lg border border-border bg-card">
                                            <div className="border-b border-border p-2">
                                                <div className="mb-2 flex items-center justify-between px-1">
                                                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Adicionar rápido</p>
                                                    <p className="text-[10px] font-medium text-muted-foreground">{quickAddItems.length} disponíveis</p>
                                                </div>
                                                <div className="grid grid-cols-2 rounded-lg border border-border bg-muted/20 p-1">
                                                <button type="button" onClick={() => { setQuickAddTab('service'); setQuickAddCategory('all'); }} className={`flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-bold transition-all ${quickAddTab === 'service' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}>
                                                    <PenTool size={12} /> Sessões
                                                </button>
                                                <button type="button" onClick={() => setQuickAddTab('product')} className={`flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-bold transition-all ${quickAddTab === 'product' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}>
                                                    <Package size={12} /> Produtos
                                                </button>
                                                </div>
                                            </div>
                                            <div className="p-3">
                                                <div className="flex gap-2 mb-3">
                                                    <div className="relative flex-1">
                                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={13} />
                                                        <input type="text" value={quickAddSearch} onChange={e => setQuickAddSearch(e.target.value)} placeholder={`Buscar ${quickAddTab === 'service' ? 'sessão' : 'produto'}...`} className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20" />
                                                    </div>
                                                </div>
                                                {quickAddTab === 'service' && (
                                                    <div className="flex gap-1 mb-3 overflow-x-auto">
                                                        {SERVICE_CATEGORIES.map(cat => (
                                                            <button key={cat.value} type="button" onClick={() => setQuickAddCategory(cat.value)} className={`h-7 rounded-full border px-3 text-[10px] font-semibold whitespace-nowrap transition-all ${quickAddCategory === cat.value ? 'bg-primary text-white border-primary' : 'border-input text-muted-foreground hover:bg-muted/30'}`}>{cat.label}</button>
                                                        ))}
                                                    </div>
                                                )}
                                                <div className="grid max-h-[46dvh] grid-cols-1 gap-2 overflow-y-auto custom-scrollbar sm:max-h-72 sm:grid-cols-2 2xl:grid-cols-3">
                                                    {quickAddItems.length === 0 && (
                                                        <div className="col-span-full rounded-lg border border-dashed border-border bg-muted/20 py-6 text-center text-xs text-muted-foreground">
                                                            Nenhum item encontrado
                                                        </div>
                                                    )}
                                                    {quickAddItems.map((item: any) => {
                                                        const isService = quickAddTab === 'service';
                                                        const price = isService ? (item as Service).price : (item as Product).sellPrice;
                                                        const lowStock = !isService && (item as Product).stock <= (item as Product).minStock;
                                                        const outOfStock = !isService && (item as Product).stock <= 0;

                                                        // Compute plan discount preview
                                                        const sub = getClientSubscription(selectedComanda?.clientId);
                                                        let discPct = 0;
                                                        let discountedPrice = price;
                                                        if (sub?.plan && isService) {
                                                            const rules = safeParseJsonArray(sub.plan.planServices);
                                                            const rule = rules.find((r: any) => r.serviceId === item.id);
                                                            if (rule && Number(rule.discount) > 0) {
                                                                discPct = Number(rule.discount);
                                                                discountedPrice = +(price * (1 - discPct / 100)).toFixed(2);
                                                            }
                                                        }
                                                        const hasDisc = discPct > 0;

                                                        return (
                                                            <button
                                                                key={item.id}
                                                                type="button"
                                                                onClick={() => handleAddItem(selectedComanda, quickAddTab, item)}
                                                                disabled={outOfStock}
                                                                className={`group relative flex min-h-[96px] flex-col rounded-lg border p-3 text-left transition-all ${outOfStock ? 'cursor-not-allowed border-border bg-muted/20 opacity-60' : hasDisc ? 'border-emerald-500/25 bg-emerald-500/10 hover:border-emerald-500/40' : lowStock ? 'border-amber-500/30 bg-amber-500/10 hover:border-amber-500/50' : 'border-border bg-card hover:border-primary/50 hover:bg-muted/20'}`}
                                                            >
                                                                <div className="mb-2 flex items-center gap-1.5">
                                                                    {hasDisc ? <Crown size={13} className="text-emerald-500" /> : isService ? <PenTool size={13} className="text-primary" /> : <Package size={13} className={lowStock ? 'text-amber-500' : 'text-muted-foreground'} />}
                                                                    {lowStock && <AlertTriangle size={11} className="text-amber-500" />}
                                                                    {hasDisc && (
                                                                        <span className="ml-auto rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[8px] font-bold text-emerald-500">
                                                                            {discPct === 100 ? 'GRÁTIS' : `-${discPct}%`}
                                                                        </span>
                                                                    )}
                                                                    {!isService && lowStock && !hasDisc && (
                                                                        <span className="ml-auto rounded-full border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 text-[8px] font-bold text-amber-500">
                                                                            Estoque baixo
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <p className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">{item.name}</p>
                                                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                                                    {isService && (item as Service).category && (
                                                                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground">
                                                                            {(item as Service).category}
                                                                        </span>
                                                                    )}
                                                                    {!isService && (item as Product).brand && (
                                                                        <span className="max-w-full truncate rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-semibold text-muted-foreground">
                                                                            {(item as Product).brand}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="mt-auto pt-2">
                                                                    {hasDisc ? (
                                                                        <div className="flex flex-col">
                                                                            <span className="text-[10px] text-muted-foreground line-through opacity-60">{formatCurrency(price)}</span>
                                                                            <span className="text-xs font-bold text-emerald-500">
                                                                                {discPct === 100 ? 'Grátis' : formatCurrency(discountedPrice)}
                                                                            </span>
                                                                        </div>
                                                                    ) : (
                                                                        <span className="text-xs font-bold text-primary">{formatCurrency(price)}</span>
                                                                    )}
                                                                    <div className="mt-1 flex items-center justify-between gap-2">
                                                                        {isService && (item as Service).duration && <span className="text-[9px] text-muted-foreground">{(item as Service).duration}min</span>}
                                                                        {!isService && (
                                                                            <span className={`text-[9px] font-semibold ${outOfStock ? 'text-red-500' : lowStock ? 'text-amber-500' : 'text-muted-foreground'}`}>
                                                                                {outOfStock ? 'Sem estoque' : `Est. ${(item as Product).stock}`}
                                                                            </span>
                                                                        )}
                                                                        <Plus size={12} className={outOfStock ? 'text-muted-foreground' : 'text-primary opacity-70 transition-opacity group-hover:opacity-100'} />
                                                                    </div>
                                                                </div>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Bottom: Totals + Actions */}
                                <div className="sticky bottom-0 z-10 shrink-0 border-t border-border bg-card/95 p-3 backdrop-blur sm:p-4">
                                    <div className="mb-3 rounded-lg bg-muted/20 p-3">
                                        <div className="flex justify-between mb-1">
                                            <span className={`text-xs ${textSub}`}>Subtotal</span>
                                            <span className={`text-sm font-medium ${textMain}`}>{formatCurrency(selectedComanda.totalAmount)}</span>
                                        </div>
                                        {/* Plan savings indicator */}
                                        {(() => {
                                            const planSavings = (selectedComanda.items || []).reduce((sum, i) =>
                                                sum + (i.subscriptionDiscount && i.originalPrice ? (i.originalPrice - i.unitPrice) * i.quantity : 0), 0);
                                            return planSavings > 0 ? (
                                                <div className="flex justify-between mb-1">
                                                    <span className="flex items-center gap-1 text-xs text-emerald-500">
                                                        <Crown size={10} /> Economia do projeto
                                                    </span>
                                                    <span className="text-sm font-bold text-emerald-500">
                                                        - {formatCurrency(planSavings)}
                                                    </span>
                                                </div>
                                            ) : null;
                                        })()}
                                        {selectedComanda.discountAmount > 0 && (
                                            <div className="flex justify-between mb-1">
                                                <span className={`text-xs ${textSub}`}>Desconto</span>
                                                <span className="text-sm font-medium text-red-500">-{formatCurrency(selectedComanda.discountAmount)}</span>
                                            </div>
                                        )}
                                        <div className="flex justify-between border-t border-border pt-2">
                                            <span className={`text-sm font-bold ${textMain}`}>Total</span>
                                            <span className="text-lg font-black text-emerald-500">{formatCurrency(selectedComanda.finalAmount)}</span>
                                        </div>
                                    </div>
                                    <div className="flex gap-2">
                                        {isComandaActive(selectedComanda) && selectedComanda.items && selectedComanda.items.length > 0 && (
                                            <button onClick={() => openCheckout()} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-emerald-500 px-4 text-sm font-bold text-white transition-all hover:bg-emerald-600">
                                                <Receipt size={16} /> Finalizar Pagamento
                                            </button>
                                        )}
                                        {selectedComanda.status === 'open' && canDelete('/comanda') && (
                                            <button onClick={() => handleDeleteComanda(selectedComanda.id)} className="flex h-11 w-11 items-center justify-center rounded-full border border-red-500/25 text-red-500 transition-colors hover:bg-red-500/10">
                                                <Trash2 size={16} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </>)}

            {/* ===================== TAB: HISTÓRICO ===================== */}
            {activeTab === 'historico' && (
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                    <div className="mb-4 rounded-lg border border-border bg-card p-3 sm:p-4">
                        <div className="grid grid-cols-2 gap-3 lg:flex lg:flex-wrap lg:items-end">
                            <div>
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>De</label>
                                <input type="date" value={histDateFrom} onChange={e => setHistDateFrom(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-xs text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20" />
                            </div>
                            <div>
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>Até</label>
                                <input type="date" value={histDateTo} onChange={e => setHistDateTo(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-3 text-xs text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20" />
                            </div>
                            <div className="col-span-2 min-w-[150px] sm:col-span-1">
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>Profissional</label>
                                <CustomDropdown value={histBarber} onChange={setHistBarber} options={[{ value: 'all', label: 'Todos' }, ...technicians.map(b => ({ value: b.id, label: b.name }))]} />
                            </div>
                            <div className="col-span-2 min-w-[150px] sm:col-span-1">
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>Sessão</label>
                                <CustomDropdown value={histService} onChange={setHistService} options={[{ value: 'all', label: 'Todos' }, ...services.filter(s => s.active).map(s => ({ value: s.id, label: s.name }))]} />
                            </div>
                            <div className="col-span-2 min-w-[140px] sm:col-span-1">
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>Pagamento</label>
                                <CustomDropdown value={histPayment} onChange={setHistPayment} options={[{ value: 'all', label: 'Todos' }, { value: 'pix', label: 'PIX' }, { value: 'credito', label: 'Crédito' }, { value: 'debito', label: 'Débito' }, { value: 'dinheiro', label: 'Dinheiro' }]} />
                            </div>
                            <div className="col-span-2 min-w-[150px] sm:col-span-1">
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>Produto</label>
                                <CustomDropdown value={histProduct} onChange={setHistProduct} options={[{ value: 'all', label: 'Todos' }, ...products.filter(p => p.active).map(p => ({ value: p.id, label: p.name }))]} />
                            </div>
                            <div className="col-span-2 min-w-[180px] flex-1">
                                <label className={`block text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-1`}>Buscar</label>
                                <div className="relative">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={13} />
                                    <input type="text" value={histSearchQuery} onChange={e => setHistSearchQuery(e.target.value)} placeholder="Cliente ou Profissional..." className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/20" />
                                </div>
                            </div>
                        </div>
                        <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-3 pt-3 border-t ${borderCol}`}>
                            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                                <div className="flex items-center gap-2">
                                    <BarChart3 size={13} className="text-primary" />
                                    <span className={`text-xs ${textSub}`}>Resultados:</span>
                                    <span className={`text-xs font-bold ${textMain}`}>{historyStats.count} comandas</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <DollarSign size={13} className="text-emerald-500" />
                                    <span className={`text-xs ${textSub}`}>Total:</span>
                                    <span className="text-xs font-bold text-emerald-500">{formatCurrency(historyStats.total)}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Receipt size={13} className="text-amber-500" />
                                    <span className={`text-xs ${textSub}`}>Ticket médio:</span>
                                    <span className={`text-xs font-bold ${textMain}`}>{formatCurrency(historyStats.avg)}</span>
                                </div>
                            </div>
                            <button type="button" onClick={handleExportCSV} disabled={historyComandas.length === 0} className={`inline-flex h-10 items-center justify-center gap-2 rounded-full border px-4 text-xs font-bold transition-colors ${historyComandas.length === 0 ? `${borderCol} ${textSub} opacity-50 cursor-not-allowed` : `border-primary/30 text-primary hover:bg-primary/5`}`}>
                                <FileSpreadsheet size={14} /> Exportar CSV
                            </button>
                        </div>
                    </div>
                    <div className="flex flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card">
                        <div className="flex-1 overflow-y-auto custom-scrollbar md:hidden">
                            {historyComandas.length === 0 ? (
                                <div className="px-4 py-12 text-center text-muted-foreground">
                                    <CalendarRange size={32} className="mx-auto mb-2 opacity-15" />
                                    <p className="text-xs">Nenhuma comanda encontrada neste período</p>
                                </div>
                            ) : (
                                <div className="space-y-2 p-2">
                                    {visibleHistoryComandas.map(c => {
                                        const isExpanded = expandedHistoryId === c.id;
                                        const closedDate = new Date(c.closedAt || c.openedAt);
                                        const status = STATUS_MAP[c.status] || STATUS_MAP.closed;
                                        const StatusIcon = status.icon;
                                        const payment = PAYMENT_METHODS.find(m => m.value === c.paymentMethod);
                                        const PaymentIcon = payment?.icon || CreditCard;
                                        const visibleItems = (c.items || []).slice(0, 4);
                                        const hiddenItemCount = Math.max(0, (c.items?.length || 0) - visibleItems.length);

                                        return (
                                            <article key={c.id} className="overflow-hidden rounded-lg border border-border bg-card">
                                                <button
                                                    type="button"
                                                    onClick={() => setExpandedHistoryId(isExpanded ? null : c.id)}
                                                    className="w-full p-3 text-left transition-colors active:bg-muted/40"
                                                    aria-expanded={isExpanded}
                                                >
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="flex min-w-0 items-center gap-2.5">
                                                            <PersonAvatar name={c.clientName || c.technicianName} src={getComandaAvatarUrl(c)} size="md" />
                                                            <div className="min-w-0">
                                                                <p className="truncate text-sm font-bold text-foreground">{c.clientName || 'Cliente Avulso'}</p>
                                                                <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{c.technicianName}</p>
                                                            </div>
                                                        </div>
                                                        <div className="flex shrink-0 items-start gap-2">
                                                            <div className="text-right">
                                                                <p className={`text-sm font-black ${c.status === 'cancelled' ? 'text-red-500 line-through' : 'text-emerald-500'}`}>{formatCurrency(c.finalAmount)}</p>
                                                                <p className="mt-0.5 text-[10px] text-muted-foreground">{closedDate.toLocaleDateString('pt-BR')}</p>
                                                            </div>
                                                            {isExpanded ? <ChevronUp size={16} className="mt-0.5 text-muted-foreground" /> : <ChevronDown size={16} className="mt-0.5 text-muted-foreground" />}
                                                        </div>
                                                    </div>
                                                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-semibold ${status.color}`}>
                                                            <StatusIcon size={11} /> {status.label}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-semibold text-muted-foreground">
                                                            <PaymentIcon size={11} /> {payment?.label || c.paymentMethod || 'Sem pagamento'}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-semibold text-muted-foreground">
                                                            <ShoppingCart size={11} /> {c.items?.length || 0} itens
                                                        </span>
                                                        <OriginBadge origin={c.origin} size="md" />
                                                    </div>
                                                </button>

                                                {isExpanded && (
                                                    <div className="border-t border-border bg-muted/20 p-3">
                                                        {visibleItems.length === 0 ? (
                                                            <p className="text-xs text-muted-foreground">Sem itens registrados.</p>
                                                        ) : (
                                                            <div className="space-y-2">
                                                                {visibleItems.map(item => (
                                                                    <div key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2">
                                                                        <div className="min-w-0">
                                                                            <p className="truncate text-xs font-semibold text-foreground">{item.name}</p>
                                                                            <p className="text-[10px] text-muted-foreground">{item.quantity}x {formatCurrency(item.unitPrice)}</p>
                                                                        </div>
                                                                        <span className={`shrink-0 text-xs font-bold ${item.subscriptionDiscount ? 'text-emerald-500' : 'text-foreground'}`}>{formatCurrency(item.totalPrice)}</span>
                                                                    </div>
                                                                ))}
                                                                {hiddenItemCount > 0 && (
                                                                    <p className="text-center text-[10px] font-semibold text-muted-foreground">+{hiddenItemCount} itens no detalhe</p>
                                                                )}
                                                            </div>
                                                        )}
                                                        <div className="mt-3 grid grid-cols-2 gap-2">
                                                            <div className="rounded-lg bg-card p-2">
                                                                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Aberta</p>
                                                                <p className="mt-0.5 text-xs font-semibold text-foreground">{new Date(c.openedAt).toLocaleString('pt-BR')}</p>
                                                            </div>
                                                            <div className="rounded-lg bg-card p-2">
                                                                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Fechada</p>
                                                                <p className="mt-0.5 text-xs font-semibold text-foreground">{c.closedAt ? new Date(c.closedAt).toLocaleString('pt-BR') : '--'}</p>
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => setDetailComanda(c)}
                                                            className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-full border border-input bg-card text-xs font-bold text-foreground transition-colors hover:bg-muted"
                                                        >
                                                            <Receipt size={14} /> Ver detalhes completos
                                                        </button>
                                                    </div>
                                                )}
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                        <div className="hidden flex-1 overflow-x-auto overflow-y-auto custom-scrollbar md:block">
                            <table className="w-full text-left">
                                <thead className={`sticky top-0 z-10 ${bgMuted}`}>
                                    <tr className={`border-b ${borderCol}`}>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider`}>Cliente</th>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider`}>Profissional</th>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider`}>Data</th>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider`}>Itens</th>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider`}>Pagamento</th>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider`}>Origem</th>
                                        <th className={`px-4 py-3 text-[10px] font-bold ${textSub} uppercase tracking-wider text-right`}>Valor</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {historyComandas.length === 0 ? (
                                        <tr><td colSpan={7} className={`text-center py-12 ${textSub}`}>
                                            <CalendarRange size={32} className="mx-auto mb-2 opacity-15" />
                                            <p className="text-xs">Nenhuma comanda encontrada neste período</p>
                                        </td></tr>
                                    ) : visibleHistoryComandas.map(c => (
                                        <tr key={c.id} onClick={() => setDetailComanda(c)} className={`border-b ${borderCol} hover:bg-muted/50 transition-colors cursor-pointer`}>
                                            <td className="px-4 py-3">
                                                <div className="flex items-center gap-2">
                                                    <PersonAvatar name={c.clientName || c.technicianName} src={getComandaAvatarUrl(c)} size="sm" />
                                                    <span className={`text-xs font-medium ${textMain} truncate max-w-[140px]`}>{c.clientName || 'Avulso'}</span>
                                                </div>
                                            </td>
                                            <td className={`px-4 py-3 text-xs ${textSub}`}>{c.technicianName}</td>
                                            <td className={`px-4 py-3 text-xs ${textSub}`}>{new Date(c.closedAt || c.openedAt).toLocaleDateString('pt-BR')}</td>
                                            <td className={`px-4 py-3 text-xs ${textSub}`}>{c.items?.length || 0} itens</td>
                                            <td className="px-4 py-3 text-xs">
                                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium capitalize ${bgMuted} ${textSub}`}>
                                                    {c.paymentMethod || '--'}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3"><OriginBadge origin={c.origin} /></td>
                                            <td className="px-4 py-3 text-right">
                                                <span className={`text-xs font-bold ${c.status === 'cancelled' ? 'text-red-500 line-through' : 'text-emerald-500'}`}>{formatCurrency(c.finalAmount)}</span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {hasMoreHistory && (
                            <div className={`p-3 border-t ${borderCol} flex justify-center`}>
                                <button type="button" onClick={() => setHistVisibleCount(count => count + HIST_PAGE_SIZE)} className={`h-10 rounded-full border px-4 ${borderCol} ${textSub} hover:text-primary hover:border-primary/40 text-xs font-bold transition-colors`}>
                                    Carregar mais ({historyComandas.length - histVisibleCount} restantes)
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}



            {/* ===================== TAB: CONFIGURAÇÕES ===================== */}
            {activeTab === 'configuracoes' && (
                <div className="flex-1 overflow-y-auto custom-scrollbar pb-4">
                    <div className="grid gap-4 xl:grid-cols-3">
                        <SettingsCard
                            icon={Zap}
                            title="Automação de status"
                            description="Transições automáticas com base nos agendamentos."
                            tone="bg-blue-500/15 text-blue-500"
                        >
                            <ToggleSetting
                                title="Transição automática de status"
                                description="Muda o status automaticamente com base no horário."
                                checked={comandaSettings.autoStatusEnabled}
                                onChange={() => updateSetting('autoStatusEnabled', !comandaSettings.autoStatusEnabled)}
                            />
                            <ToggleSetting
                                title="Conclusão automática"
                                description="Muda para Concluído ao fim da duração da sessão."
                                checked={comandaSettings.autoCompleteEnabled}
                                onChange={() => updateSetting('autoCompleteEnabled', !comandaSettings.autoCompleteEnabled)}
                            />
                            <NumberSetting
                                icon={Clock}
                                title="Tolerância para não compareceu"
                                description="Minutos após o horário agendado para marcar no-show."
                                value={comandaSettings.noShowToleranceMin}
                                min={5}
                                max={60}
                                suffix="min"
                                onChange={value => updateSetting('noShowToleranceMin', value || 15)}
                            />
                        </SettingsCard>

                        <SettingsCard
                            icon={ClipboardList}
                            title="Comandas"
                            description="Regras de criação, checkout e gerenciamento."
                            tone="bg-emerald-500/15 text-emerald-500"
                        >
                            <ToggleSetting
                                title="Criar comanda automaticamente"
                                description="Gera comanda ao mudar para Em Atendimento."
                                checked={comandaSettings.autoCreateComanda}
                                onChange={() => updateSetting('autoCreateComanda', !comandaSettings.autoCreateComanda)}
                            />
                            <ToggleSetting
                                title="Exigir cliente para abrir comanda"
                                description="Bloqueia criação de comanda sem cliente vinculado."
                                checked={comandaSettings.requireClientForComanda}
                                onChange={() => updateSetting('requireClientForComanda', !comandaSettings.requireClientForComanda)}
                            />
                            <div className="flex flex-col gap-3 rounded-lg bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between">
                                <div className="flex min-w-0 items-start gap-3">
                                    <CreditCard size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-foreground">Método de pagamento padrão</p>
                                        <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">Pré-seleciona no checkout de comanda.</p>
                                    </div>
                                </div>
                                <div className="min-w-full sm:min-w-[150px]">
                                    <CustomDropdown value={comandaSettings.defaultPaymentMethod} onChange={v => updateSetting('defaultPaymentMethod', v)} options={[{ value: 'pix', label: 'PIX' }, { value: 'credito', label: 'Crédito' }, { value: 'debito', label: 'Débito' }, { value: 'dinheiro', label: 'Dinheiro' }]} />
                                </div>
                            </div>
                            <NumberSetting
                                icon={Clock}
                                title="Auto-fechar comanda"
                                description="Fecha automaticamente após a conclusão. Use 0 para desativar."
                                value={comandaSettings.autoCloseTimerMin}
                                min={0}
                                max={120}
                                suffix="min"
                                onChange={value => updateSetting('autoCloseTimerMin', value || 0)}
                            />
                        </SettingsCard>

                        <SettingsCard
                            icon={ShieldCheck}
                            title="Permissões e experiência"
                            description="Controle operacional e sugestões inteligentes."
                            tone="bg-amber-500/15 text-amber-500"
                        >
                            <ToggleSetting
                                title="Permitir reabrir comandas finalizadas"
                                description="Exibe o botão Reabrir no histórico da comanda."
                                checked={comandaSettings.allowReopenClosed}
                                onChange={() => updateSetting('allowReopenClosed', !comandaSettings.allowReopenClosed)}
                            />
                            <ToggleSetting
                                title="Sugestões de produtos"
                                description="Sugere produtos com base no histórico do cliente."
                                checked={comandaSettings.showProductSuggestions}
                                onChange={() => updateSetting('showProductSuggestions', !comandaSettings.showProductSuggestions)}
                            />
                            <div className="rounded-lg border border-blue-500/20 bg-blue-500/10 p-3">
                                <div className="flex items-start gap-3">
                                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-blue-500" />
                                    <div>
                                        <p className="mb-1 text-xs font-semibold text-foreground">Como funciona a automação?</p>
                                        <p className="text-[10px] leading-relaxed text-muted-foreground">
                                            O sistema verifica os agendamentos do dia a cada 60 segundos e aplica as transições configuradas. As regras podem ser ativadas ou pausadas individualmente.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </SettingsCard>
                    </div>
                </div>
            )}
            {/* ===================== DETAIL MODAL ===================== */}
            {detailComanda && (
                <Modal
                    open={!!detailComanda}
                    onClose={() => setDetailComanda(null)}
                    title="Detalhes da Comanda"
                    description={`#${detailComanda.id.slice(0, 8)}`}
                    icon={<Receipt className="h-5 w-5 text-primary" />}
                    size="md"
                    footer={(comandaSettings.allowReopenClosed && (detailComanda.status === 'closed' || detailComanda.status === 'cancelled')) ? (
                        <button
                            type="button"
                            onClick={() => handleReopenComanda(detailComanda.id)}
                            className="h-11 w-full rounded-full border border-amber-500/30 bg-amber-500/10 px-4 text-sm font-bold text-amber-500 transition-colors hover:bg-amber-500/15 flex items-center justify-center gap-2"
                        >
                            <RotateCcw size={16} />
                            Reabrir Comanda
                        </button>
                    ) : undefined}
                >
                        <div className="space-y-4">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="rounded-lg bg-muted/20 p-3">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-0.5`}>Cliente</p>
                                    <p className={`text-sm font-bold ${textMain}`}>{detailComanda.clientName || 'Avulso'}</p>
                                </div>
                                <div className="rounded-lg bg-muted/20 p-3">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-0.5`}>Profissional</p>
                                    <p className={`text-sm font-bold ${textMain}`}>{detailComanda.technicianName}</p>
                                </div>
                                <div className="rounded-lg bg-muted/20 p-3">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-0.5`}>Abertura</p>
                                    <p className={`text-sm font-bold ${textMain}`}>{new Date(detailComanda.openedAt).toLocaleString('pt-BR')}</p>
                                </div>
                                <div className="rounded-lg bg-muted/20 p-3">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-0.5`}>Fechamento</p>
                                    <p className={`text-sm font-bold ${textMain}`}>{detailComanda.closedAt ? new Date(detailComanda.closedAt).toLocaleString('pt-BR') : '--'}</p>
                                </div>
                                <div className="rounded-lg bg-muted/20 p-3">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-0.5`}>Pagamento</p>
                                    <p className={`text-sm font-bold ${textMain} capitalize`}>{detailComanda.paymentMethod || '--'}</p>
                                </div>
                                <div className="rounded-lg bg-muted/20 p-3">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-0.5`}>Origem</p>
                                    <div className="mt-0.5"><OriginBadge origin={detailComanda.origin} /></div>
                                </div>
                            </div>

                            {/* Items Table */}
                            <div>
                                <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider mb-2`}>Itens ({detailComanda.items?.length || 0})</p>
                                <div className="space-y-2 sm:hidden">
                                    {(detailComanda.items || []).length === 0 ? (
                                        <div className="rounded-lg border border-dashed border-border bg-muted/20 py-6 text-center text-xs text-muted-foreground">
                                            Sem itens registrados.
                                        </div>
                                    ) : (detailComanda.items || []).map(item => (
                                        <div key={item.id} className={`rounded-lg border p-3 ${item.subscriptionDiscount ? 'border-emerald-500/25 bg-emerald-500/10' : 'border-border bg-card'}`}>
                                            <div className="mb-2 flex items-start justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="truncate text-sm font-semibold text-foreground">{item.name}</p>
                                                    <p className="mt-0.5 text-[10px] text-muted-foreground">{item.quantity}x {formatCurrency(item.unitPrice)}</p>
                                                </div>
                                                <span className={`shrink-0 text-sm font-bold ${item.subscriptionDiscount ? 'text-emerald-500' : 'text-foreground'}`}>{formatCurrency(item.totalPrice)}</span>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${item.subscriptionDiscount ? 'bg-emerald-500/15 text-emerald-500' : item.type === 'service' ? 'bg-primary/10 text-primary' : 'bg-amber-500/15 text-amber-500'}`}>
                                                    {item.subscriptionDiscount ? <Crown size={10} /> : item.type === 'service' ? <PenTool size={10} /> : <Package size={10} />}
                                                    {item.subscriptionDiscount ? `Projeto -${item.subscriptionDiscount}%` : item.type === 'service' ? 'Sessão' : 'Produto'}
                                                </span>
                                                {item.subscriptionDiscount && item.originalPrice && (
                                                    <span className="text-[10px] text-muted-foreground line-through opacity-60">{formatCurrency(item.originalPrice)}</span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="hidden overflow-hidden rounded-lg border border-border sm:block">
                                    <table className="w-full text-left">
                                        <thead className={bgMuted}>
                                            <tr className={`border-b ${borderCol}`}>
                                                <th className={`px-3 py-2 text-[10px] font-bold ${textSub} uppercase`}>Tipo</th>
                                                <th className={`px-3 py-2 text-[10px] font-bold ${textSub} uppercase`}>Nome</th>
                                                <th className={`px-3 py-2 text-[10px] font-bold ${textSub} uppercase text-center`}>Qtd</th>
                                                <th className={`px-3 py-2 text-[10px] font-bold ${textSub} uppercase text-right`}>Unit.</th>
                                                <th className={`px-3 py-2 text-[10px] font-bold ${textSub} uppercase text-right`}>Total</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(detailComanda.items || []).map(item => (
                                                <tr key={item.id} className={`border-b border-border last:border-b-0 ${item.subscriptionDiscount ? 'bg-emerald-500/10' : ''}`}>
                                                    <td className="px-3 py-2">
                                                        <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${item.subscriptionDiscount ? 'bg-emerald-500/15 text-emerald-500' : item.type === 'service' ? 'bg-primary/10 text-primary' : 'bg-amber-500/15 text-amber-500'}`}>
                                                            {item.subscriptionDiscount ? <Crown size={10} /> : item.type === 'service' ? <PenTool size={10} /> : <Package size={10} />}
                                                            {item.subscriptionDiscount ? `Projeto -${item.subscriptionDiscount}%` : item.type === 'service' ? 'Sessão' : 'Produto'}
                                                        </span>
                                                    </td>
                                                    <td className={`px-3 py-2 text-xs font-medium ${textMain}`}>{item.name}</td>
                                                    <td className={`px-3 py-2 text-xs ${textSub} text-center`}>{item.quantity}</td>
                                                    <td className="px-3 py-2 text-right">
                                                        {item.subscriptionDiscount && item.originalPrice ? (
                                                            <div className="flex flex-col items-end">
                                                                <span className={`text-[10px] ${textSub} line-through opacity-40`}>{formatCurrency(item.originalPrice)}</span>
                                                                <span className="text-xs text-emerald-500">{formatCurrency(item.unitPrice)}</span>
                                                            </div>
                                                        ) : (
                                                            <span className={`text-xs ${textSub}`}>{formatCurrency(item.unitPrice)}</span>
                                                        )}
                                                    </td>
                                                    <td className={`px-3 py-2 text-xs font-bold text-right ${item.subscriptionDiscount ? 'text-emerald-500' : textMain}`}>{formatCurrency(item.totalPrice)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Totals */}
                            <div className="space-y-2 rounded-lg border border-border p-4">
                                <div className="flex justify-between items-center">
                                    <span className={`text-xs ${textSub}`}>Subtotal</span>
                                    <span className={`text-xs font-medium ${textMain}`}>{formatCurrency(detailComanda.totalAmount)}</span>
                                </div>
                                {/* Plan savings */}
                                {(() => {
                                    const savings = (detailComanda.items || []).reduce((sum, i) =>
                                        sum + (i.subscriptionDiscount && i.originalPrice ? (i.originalPrice - i.unitPrice) * i.quantity : 0), 0);
                                    return savings > 0 ? (
                                        <div className="flex justify-between items-center">
                                            <span className="flex items-center gap-1 text-xs text-emerald-500">
                                                <Crown size={10} /> Economia do projeto
                                            </span>
                                            <span className="text-xs font-bold text-emerald-500">
                                                - {formatCurrency(savings)}
                                            </span>
                                        </div>
                                    ) : null;
                                })()}
                                {detailComanda.discountAmount > 0 && (
                                    <div className="flex justify-between items-center">
                                        <span className={`text-xs ${textSub}`}>Desconto</span>
                                        <span className="text-xs font-medium text-red-500">-{formatCurrency(detailComanda.discountAmount)}</span>
                                    </div>
                                )}
                                <div className="flex items-center justify-between border-t border-border pt-2">
                                    <span className={`text-sm font-bold ${textMain}`}>Total Final</span>
                                    <span className={`text-sm font-bold ${detailComanda.status === 'cancelled' ? 'text-red-500 line-through' : 'text-emerald-500'}`}>{formatCurrency(detailComanda.finalAmount)}</span>
                                </div>
                            </div>

                            <div className="rounded-lg bg-muted/20 p-3">
                                <div className="flex items-center justify-between gap-2 mb-2">
                                    <p className={`text-[10px] font-semibold ${textSub} uppercase tracking-wider flex items-center gap-1`}>
                                        <MessageSquare size={11} /> Observações
                                    </p>
                                    {editingNotes !== detailComanda.id && (
                                        <button type="button" onClick={() => { setEditingNotes(detailComanda.id); setNotesValue(detailComanda.notes || ''); }} className="text-[10px] font-bold text-primary hover:text-primary-600">
                                            Editar
                                        </button>
                                    )}
                                </div>
                                {editingNotes === detailComanda.id ? (
                                    <div className="space-y-2">
                                        <textarea value={notesValue} onChange={e => setNotesValue(e.target.value)} rows={3} className={`w-full ${bgInput} border ${borderCol} rounded-lg p-2 text-xs ${textMain} focus:ring-1 focus:ring-primary outline-none resize-none`} placeholder="Anote preferências, ajustes ou observações internas..." />
                                        <div className="flex justify-end gap-2">
                                            <button type="button" onClick={() => setEditingNotes(null)} className={`px-3 py-1.5 rounded-lg border ${borderCol} ${textSub} text-[10px] font-bold`}>Cancelar</button>
                                            <button type="button" onClick={() => handleSaveNotes(detailComanda.id, notesValue)} className="px-3 py-1.5 rounded-lg bg-primary text-white text-[10px] font-bold flex items-center gap-1">
                                                <Save size={11} /> Salvar
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <p className={`text-xs ${detailComanda.notes ? textMain : textSub}`}>{detailComanda.notes || 'Sem observações registradas.'}</p>
                                )}
                            </div>

                        </div>
                </Modal>
            )}
        </div>
    );
};
