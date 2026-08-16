import React, { useState } from 'react';
import {
    Receipt, FileText, AlertCircle, ChevronRight,
    Zap, Clock, Plus, SplitSquareVertical
} from 'lucide-react';
import { Invoice, InvoiceEmitter, Comanda, TeamMember, FiscalSettings, Unit, Client } from '../../types';
import { getFiscalSettings, saveInvoice } from '../../lib/dataService';
import { createInvoiceFromComanda, emitInvoice } from '../../lib/fiscalService';
import { ManualEmissionModal } from './ManualEmissionModal';

interface Props {
    invoices: Invoice[];
    emitters: InvoiceEmitter[];
    pendingComandas: Comanda[];
    members: TeamMember[];
    clients: Client[];
    units: Unit[];
    selectedUnitId?: string;
    settings: FiscalSettings | null;
    onRefresh: () => void;
    confirm: any;
    toast: any;
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function TabEmissao({ invoices, emitters, pendingComandas, members, clients, units, selectedUnitId, settings, onRefresh, confirm, toast }: Props) {
    const [emittingIds, setEmittingIds] = useState<Set<string>>(new Set());
    const [manualOpen, setManualOpen] = useState(false);
    const textMain = 'text-foreground';
    const textSub = 'text-muted-foreground';
    const bgCard = 'bg-card';
    const selectedConcreteUnitId = selectedUnitId && selectedUnitId !== 'all' ? selectedUnitId : undefined;

    const resolveCompanyEmitter = (unitId?: string) => {
        if (unitId) return emitters.find(e => e.type === 'company' && e.unitId === unitId);
        return emitters.find(e => e.type === 'company' && !e.unitId) || emitters.find(e => e.type === 'company') || emitters[0];
    };

    const resolveFiscalContext = async (unitId?: string) => {
        const mainEmitter = resolveCompanyEmitter(unitId);
        const fiscalSettings = await getFiscalSettings(unitId);
        if (unitId && !mainEmitter) {
            throw new Error('Configure um emitente fiscal para esta unidade antes de emitir.');
        }
        if (unitId && !fiscalSettings) {
            throw new Error('Configure a integração fiscal desta unidade antes de emitir.');
        }
        if (!mainEmitter) {
            throw new Error('Configure um emitente fiscal antes de emitir.');
        }
        return { mainEmitter, fiscalSettings };
    };

    // ===================== COMANDA EMISSION =====================
    const handleEmitComanda = async (comanda: Comanda) => {
        if (emitters.length === 0) {
            toast.error('Sem emitente', 'Configure um emitente na aba Configurações antes de emitir.');
            return;
        }
        const ok = await confirm({
            title: 'Emitir Nota Fiscal',
            message: `Deseja gerar NF para a comanda de ${comanda.clientName || 'Cliente'}? Valor: ${fmt(comanda.finalAmount || comanda.totalAmount || 0)}`,
            confirmLabel: 'Emitir NF',
            variant: 'info'
        });
        if (!ok) return;

        setEmittingIds(prev => new Set(prev).add(comanda.id));
        try {
            const sourceUnitId = comanda.unitId || selectedConcreteUnitId;
            const { mainEmitter, fiscalSettings } = await resolveFiscalContext(sourceUnitId);
            const hasServices = (comanda.items || []).some((item: any) => item.type === 'service');
            const hasProducts = (comanda.items || []).some((item: any) => item.type === 'product');
            if (hasServices && hasProducts) {
                toast.info('Comanda mista', 'Serão geradas uma NFS-e para serviços e uma NFC-e para produtos.');
            }
            const invoiceList = await createInvoiceFromComanda(comanda, mainEmitter, fiscalSettings);
            for (const invoice of invoiceList) {
                await saveInvoice(invoice);
                const result = await emitInvoice(invoice);
                if (result.success) {
                    toast.success('NF Emitida', `${invoice.docType.toUpperCase()} — ${result.status === 'processing' ? 'Em processamento' : 'Autorizada'}`);
                } else {
                    toast.error('Erro na emissão', result.error || 'Erro desconhecido ao emitir NF.');
                }
            }
        } catch (err: any) {
            toast.error('Erro', err.message || 'Erro ao processar nota fiscal.');
        }
        setEmittingIds(prev => { const n = new Set(prev); n.delete(comanda.id); return n; });
        onRefresh();
    };

    const handleManualSave = async (invoice: Invoice, emitNow: boolean) => {
        try {
            await saveInvoice(invoice);
            if (emitNow) {
                const result = await emitInvoice(invoice);
                if (result.success) {
                    toast.success('Nota enviada', result.status === 'processing' ? 'Em processamento fiscal.' : 'Nota autorizada.');
                } else {
                    toast.error('Erro na emissão', result.error || 'Não foi possível emitir a nota.');
                }
            } else {
                toast.success('Rascunho salvo', 'A nota manual foi salva no histórico fiscal.');
            }
            onRefresh();
        } catch (err: any) {
            toast.error('Erro', err.message || 'Não foi possível salvar a nota.');
        }
    };

    return (
        <div className="space-y-6">
            <ManualEmissionModal
                isOpen={manualOpen}
                onClose={() => setManualOpen(false)}
                units={units}
                emitters={emitters}
                clients={clients}
                defaultUnitId={selectedUnitId}
                settings={settings}
                onSave={handleManualSave}
            />

            <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h2 className="text-lg font-bold text-foreground">Central de emissão</h2>
                        <p className="text-sm text-muted-foreground">Gere notas de comandas, vendas avulsas ou uma emissão manual guiada.</p>
                    </div>
                    <button onClick={() => setManualOpen(true)} className="h-10 rounded-full bg-primary px-5 text-sm font-bold text-white hover:bg-primary/90 flex items-center justify-center gap-2">
                        <Plus size={16} /> Nova nota
                    </button>
                </div>
            </div>

            <div className="rounded-lg border border-border bg-card shadow-sm">
                    <div className="p-4 border-b border-border">
                        <div className="flex items-center justify-between">
                            <h3 className={`font-semibold ${textMain} flex items-center gap-2`}>
                                <Clock size={18} className="text-amber-500" /> Comandas fechadas sem NF
                            </h3>
                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${pendingComandas.length > 0 ? 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600'}`}>
                                {pendingComandas.length}
                            </span>
                        </div>
                    </div>
                    <div className="p-4">
                        {pendingComandas.length === 0 ? (
                            <div className="flex flex-col items-center py-8">
                                <Receipt size={48} className={`${textSub} opacity-20 mb-3`} />
                                <p className={`text-sm ${textSub}`}>Todas as comandas já possuem nota fiscal</p>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {pendingComandas.slice(0, 20).map(cmd => {
                                    const technician = members.find(m => m.id === cmd.technicianId);
                                    const isEmitting = emittingIds.has(cmd.id);
                                    const hasServices = (cmd.items || []).some((item: any) => item.type === 'service');
                                    const hasProducts = (cmd.items || []).some((item: any) => item.type === 'product');
                                    return (
                                        <div key={cmd.id} className="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3 transition-all sm:flex-row sm:items-center sm:justify-between">
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                                <Receipt size={18} className="text-amber-500" />
                                                <div className="min-w-0">
                                                    <p className="text-sm font-bold text-foreground truncate">
                                                        {cmd.clientName || 'Cliente não identificado'}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {technician?.name || 'Profissional'} • {new Date(cmd.closedAt || cmd.createdAt || '').toLocaleDateString('pt-BR')}
                                                    </p>
                                                    {hasServices && hasProducts && (
                                                        <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-violet-500/10 px-2 py-0.5 text-[10px] font-bold text-violet-500">
                                                            <SplitSquareVertical size={11} /> Prévia: pode gerar NFS-e + NFC-e
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="flex items-center justify-between gap-3 sm:justify-end">
                                                <span className="text-sm font-bold text-foreground">
                                                    {fmt(cmd.finalAmount || cmd.totalAmount || 0)}
                                                </span>
                                                <button onClick={() => handleEmitComanda(cmd)} disabled={isEmitting}
                                                    className="h-9 rounded-full bg-primary px-3 text-xs font-bold text-white hover:bg-primary/90 transition-all disabled:opacity-50 flex items-center gap-1">
                                                    <Zap size={12} /> {isEmitting ? '...' : 'Gerar NF'}
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
            </div>

            {/* Quick Info */}
            {emitters.length === 0 && (
                <div className={`${bgCard} border border-red-500/20 rounded-lg p-4 flex items-center gap-3`}>
                    <div className="p-2 rounded-lg bg-red-50 dark:bg-red-500/10">
                        <AlertCircle size={18} className="text-red-500" />
                    </div>
                    <div>
                        <p className={`text-sm font-semibold text-red-500`}>Nenhum emitente configurado</p>
                        <p className={`text-xs ${textSub}`}>Vá para Configurações → Dados do Emitente para cadastrar</p>
                    </div>
                </div>
            )}
        </div>
    );
}
