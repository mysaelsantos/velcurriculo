import React, { useState, useEffect, useMemo } from 'react';
import {
    Receipt, History, Users, Settings, Plus,
    BarChart3, RefreshCw, Building2
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useAppData } from '../hooks/useAppData';
import { useFilteredData } from '../hooks/useFilteredData';
import { useSelectedUnit } from '../context/UnitContext';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import {
    Invoice, InvoiceEmitter, ProfessionalFiscalData,
    FiscalSettings, TeamMember
} from '../types';
import {
    getInvoices, getEmitters, getProfessionalFiscalData,
    getFiscalSettings
} from '../lib/dataService';

// Tab components
import TabDashboard from '../components/nota-fiscal/TabDashboard';
import TabEmissao from '../components/nota-fiscal/TabEmissao';
import TabHistorico from '../components/nota-fiscal/TabHistorico';
import TabEquipe from '../components/nota-fiscal/TabEquipe';
import TabConfiguracoes from '../components/nota-fiscal/TabConfiguracoes';
import PainelFiscal from '../components/nota-fiscal/PainelFiscal';
import { estimateFiscalDeductions } from '../lib/fiscalHealth';

const TABS = [
    { id: 'dashboard', label: 'Visão geral', icon: BarChart3 },
    { id: 'painel', label: 'Painel', icon: Building2 },
    { id: 'emissao', label: 'Emissão', icon: Receipt },
    { id: 'historico', label: 'Histórico', icon: History },
    { id: 'equipe', label: 'Equipe', icon: Users },
    { id: 'config', label: 'Configurações', icon: Settings },
] as const;

type TabId = typeof TABS[number]['id'];

interface NotaFiscalProps {
    currentUser: TeamMember;
}

export default function NotaFiscal({ currentUser }: NotaFiscalProps) {
    const { clients } = useAppData();
    const { filteredMembers: members, filteredComandas: comandas, filteredServices: services } = useFilteredData();
    const confirm = useConfirm();
    const toast = useToast();

    const [searchParams, setSearchParams] = useSearchParams();

    // State
    const initialTab = TABS.some(tab => tab.id === searchParams.get('tab'))
        ? searchParams.get('tab') as TabId
        : 'dashboard';
    const [activeTab, setActiveTab] = useState<TabId>(initialTab);
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [emitters, setEmitters] = useState<InvoiceEmitter[]>([]);
    const [fiscalData, setFiscalData] = useState<ProfessionalFiscalData[]>([]);
    const [settings, setSettings] = useState<FiscalSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const { selectedUnitId, units, setSelectedUnitId } = useSelectedUnit();
    const unitFilter = selectedUnitId !== 'all' ? selectedUnitId : undefined;

    const updateTab = (tab: TabId, unitId?: string) => {
        setActiveTab(tab);
        const next = new URLSearchParams(searchParams);
        next.set('tab', tab);
        if (unitId) next.set('unitId', unitId);
        else if (tab !== 'config') next.delete('unitId');
        setSearchParams(next, { replace: true });
    };

    // Load data
    const loadData = async () => {
        setLoading(true);
        try {
            const [inv, emt, fd, fs] = await Promise.all([
                getInvoices(unitFilter),
                getEmitters(unitFilter),
                getProfessionalFiscalData(),
                getFiscalSettings(unitFilter),
            ]);
            setInvoices(inv);
            setEmitters(emt);
            setFiscalData(fd);
            setSettings(fs);
        } catch (err) {
            console.error('Error loading fiscal data:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const tab = searchParams.get('tab');
        const unitId = searchParams.get('unitId');
        if (TABS.some(t => t.id === tab) && tab !== activeTab) {
            setActiveTab(tab as TabId);
        }
        if (unitId && unitId !== selectedUnitId) {
            setSelectedUnitId(unitId);
        }
    }, [searchParams]);

    useEffect(() => { loadData(); }, [selectedUnitId]);

    // ===================== KPIs =====================
    const kpis = useMemo(() => {
        const authorized = invoices.filter(i => i.status === 'authorized');
        const pending = invoices.filter(i => ['draft', 'queued', 'processing'].includes(i.status));
        const rejected = invoices.filter(i => i.status === 'rejected');
        const totalFaturado = authorized.reduce((s, i) => s + i.totalAmount, 0);
        const thisMonth = new Date().getMonth();
        const thisYear = new Date().getFullYear();
        const monthInvoices = authorized.filter(i => {
            const d = new Date(i.createdAt);
            return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
        });
        const monthTotal = monthInvoices.reduce((s, i) => s + i.totalAmount, 0);
        return { authorized: authorized.length, pending: pending.length, rejected: rejected.length, totalFaturado, monthTotal, monthInvoices: monthInvoices.length };
    }, [invoices]);

    // ===================== TAX KPIs =====================
    const taxKpis = useMemo(() => {
        const authorized = invoices.filter(i => i.status === 'authorized');
        const totalISS = authorized.reduce((s, i) => s + (i.issTotal || 0), 0);
        const totalPIS = authorized.reduce((s, i) => s + (i.pisTotal || 0), 0);
        const totalCOFINS = authorized.reduce((s, i) => s + (i.cofinsTotal || 0), 0);
        const totalTaxes = totalISS + totalPIS + totalCOFINS;
        const totalRevenue = authorized.reduce((s, i) => s + i.totalAmount, 0);
        const effectiveRate = totalRevenue > 0 ? (totalTaxes / totalRevenue) * 100 : 0;

        // Tax per service — aggregate by item description
        const serviceMap = new Map<string, { name: string; revenue: number; tax: number }>();
        authorized.forEach(inv => {
            inv.items.filter(it => it.type === 'service').forEach(item => {
                const key = item.description;
                const existing = serviceMap.get(key) || { name: key, revenue: 0, tax: 0 };
                existing.revenue += item.totalPrice;
                existing.tax += item.totalPrice * ((item.issRate || 5) / 100);
                serviceMap.set(key, existing);
            });
        });
        const taxPerService = Array.from(serviceMap.values())
            .sort((a, b) => b.tax - a.tax)
            .slice(0, 5);

        return { totalISS, totalPIS, totalCOFINS, totalTaxes, effectiveRate, taxPerService };
    }, [invoices]);

    // Closed comandas without NF
    const pendingComandas = useMemo(() => {
        const invoicedComandaIds = new Set(invoices.map(i => i.comandaId).filter(Boolean));
        return (comandas || []).filter(c =>
            c.status === 'closed' && !invoicedComandaIds.has(c.id)
        );
    }, [comandas, invoices]);

    const pendingForecastAmount = useMemo(() => {
        return pendingComandas.reduce((sum, comanda) => sum + (comanda.finalAmount || comanda.totalAmount || 0), 0);
    }, [pendingComandas]);

    const estimatedPendingDeductions = useMemo(() => {
        const emitter = emitters.find(e => e.type === 'company' && e.unitId === unitFilter)
            || emitters.find(e => e.type === 'company' && !e.unitId)
            || emitters.find(e => e.type === 'company');
        return estimateFiscalDeductions(pendingForecastAmount, settings, emitter);
    }, [pendingForecastAmount, settings, emitters, unitFilter]);

    // technicians only
    const technicians = useMemo(() =>
        (members || []).filter(m => m.role === 'Technician' && m.status === 'Active'),
        [members]);

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-foreground">Nota Fiscal</h1>
                    <p className="mt-1 text-sm text-muted-foreground">Centro fiscal com emissão, saúde por unidade e configurações</p>
                </div>
                <div className="flex items-center gap-3">
                    <button onClick={loadData}
                        className="h-10 w-10 rounded-full border border-input text-foreground hover:bg-muted transition-all flex items-center justify-center"
                        title="Atualizar dados fiscais">
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button onClick={() => updateTab('emissao')}
                        className="h-10 rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-bold px-5 flex items-center gap-2 transition-all">
                        <Plus size={16} /> Nova nota
                    </button>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-1 rounded-full border border-input bg-muted/20 p-1 overflow-x-auto">
                {TABS.map(tab => (
                    <button key={tab.id} onClick={() => updateTab(tab.id)}
                        className={`h-9 flex items-center gap-2 px-4 rounded-full text-sm font-bold transition-all flex-1 justify-center whitespace-nowrap ${activeTab === tab.id
                            ? 'bg-primary text-white shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                            }`}>
                        <tab.icon size={16} />
                        <span className="hidden sm:inline">{tab.label}</span>
                    </button>
                ))}
            </div>

            {/* Tab Content */}
            {activeTab === 'dashboard' && (
                <TabDashboard
                    invoices={invoices} kpis={kpis} taxKpis={taxKpis}
                    pendingComandas={pendingComandas.length}
                    pendingForecastAmount={pendingForecastAmount}
                    estimatedPendingDeductions={estimatedPendingDeductions}
                    settings={settings}
                />
            )}
            {activeTab === 'painel' && (
                <PainelFiscal
                    units={units}
                    onNavigateConfig={(unitId) => {
                        setSelectedUnitId(unitId);
                        updateTab('config', unitId);
                    }}
                />
            )}
            {activeTab === 'emissao' && (
                <TabEmissao
                    invoices={invoices} emitters={emitters}
                    pendingComandas={pendingComandas} members={technicians}
                    clients={clients || []}
                    units={units}
                    selectedUnitId={unitFilter}
                    settings={settings} onRefresh={loadData}
                    confirm={confirm} toast={toast}
                />
            )}
            {activeTab === 'historico' && (
                <TabHistorico
                    invoices={invoices}
                    members={technicians}
                    onRefresh={loadData} confirm={confirm} toast={toast}
                />
            )}
            {activeTab === 'equipe' && (
                <TabEquipe
                    technicians={technicians} fiscalData={fiscalData} onRefresh={loadData}
                    confirm={confirm} toast={toast}
                />
            )}
            {activeTab === 'config' && (
                <TabConfiguracoes
                    emitters={emitters} settings={settings} onRefresh={loadData} toast={toast}
                    selectedUnitId={unitFilter}
                />
            )}
        </div>
    );
}
