import React, { useState, useMemo } from 'react';
import {
    Search, FileText, Download, Mail, XCircle,
    Eye, Filter, Calendar, RefreshCw,
    User, Receipt
} from 'lucide-react';
import { Invoice, InvoiceStatus, InvoiceDocType, TeamMember } from '../../types';
import { deleteInvoice } from '../../lib/dataService';
import { cancelInvoice, checkInvoiceStatus } from '../../lib/fiscalService';
import { CustomDropdown, DropdownOption } from '../CustomDropdown';
import Modal from '../ui/Modal';
import { apiUrl } from '../../lib/apiUrl';
import { supabase } from '../../lib/supabase';

interface Props {
    invoices: Invoice[];
    members: TeamMember[];
    onRefresh: () => void;
    confirm: any;
    toast: any;
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

async function getAuthHeaders(): Promise<Record<string, string>> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
    draft: { label: 'Rascunho', color: 'text-muted-foreground', bg: 'bg-muted/20' },
    queued: { label: 'Na Fila', color: 'text-blue-500', bg: 'bg-blue-50 dark:bg-blue-500/10' },
    processing: { label: 'Processando', color: 'text-amber-500', bg: 'bg-amber-50 dark:bg-amber-500/10' },
    authorized: { label: 'Autorizada', color: 'text-emerald-500', bg: 'bg-emerald-50 dark:bg-emerald-500/10' },
    rejected: { label: 'Rejeitada', color: 'text-red-500', bg: 'bg-red-50 dark:bg-red-500/10' },
    cancelled: { label: 'Cancelada', color: 'text-muted-foreground', bg: 'bg-muted/20' },
};

const DOC_LABELS: Record<string, string> = { nfse: 'NFS-e', nfe: 'NF-e', nfce: 'NFC-e' };

// Dropdown options
const STATUS_OPTIONS: DropdownOption[] = [
    { value: 'all', label: 'Todos Status', dot: 'bg-slate-400' },
    { value: 'authorized', label: 'Autorizada', dot: 'bg-emerald-500' },
    { value: 'draft', label: 'Rascunho', dot: 'bg-slate-400' },
    { value: 'queued', label: 'Na Fila', dot: 'bg-blue-500' },
    { value: 'processing', label: 'Processando', dot: 'bg-amber-500' },
    { value: 'rejected', label: 'Rejeitada', dot: 'bg-red-500' },
    { value: 'cancelled', label: 'Cancelada', dot: 'bg-slate-300' },
];

const DOC_OPTIONS: DropdownOption[] = [
    { value: 'all', label: 'Todos Tipos' },
    { value: 'nfse', label: 'NFS-e (Serviços)' },
    { value: 'nfe', label: 'NF-e' },
    { value: 'nfce', label: 'NFC-e (Produtos)' },
];

const PERIOD_OPTIONS: DropdownOption[] = [
    { value: 'all', label: 'Todo Período' },
    { value: 'today', label: 'Hoje' },
    { value: '7d', label: 'Últimos 7 dias' },
    { value: '30d', label: 'Últimos 30 dias' },
    { value: '3m', label: 'Últimos 3 meses' },
    { value: '12m', label: 'Últimos 12 meses' },
];

const ORIGIN_OPTIONS: DropdownOption[] = [
    { value: 'all', label: 'Todas Origens' },
    { value: 'comanda', label: 'Comanda', dot: 'bg-amber-500' },
    { value: 'project', label: 'Projeto', dot: 'bg-violet-500' },
    { value: 'manual', label: 'Manual', dot: 'bg-slate-400' },
];

export default function TabHistorico({ invoices, members, onRefresh, confirm, toast }: Props) {
    const textMain = 'text-foreground';
    const textSub = 'text-muted-foreground';
    const borderCol = 'border-border';

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [docFilter, setDocFilter] = useState<string>('all');
    const [periodFilter, setPeriodFilter] = useState<string>('all');
    const [originFilter, setOriginFilter] = useState<string>('all');
    const [profFilter, setProfFilter] = useState<string>('all');
    const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
    const [cancelTarget, setCancelTarget] = useState<Invoice | null>(null);
    const [cancelReason, setCancelReason] = useState('');
    const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());

    // Build professional filter options
    const profOptions: DropdownOption[] = useMemo(() => {
        const opts: DropdownOption[] = [{ value: 'all', label: 'Todos Profissionais' }];
        members.forEach(m => opts.push({ value: m.id, label: m.name }));
        return opts;
    }, [members]);

    const filtered = useMemo(() => {
        const now = new Date();
        return invoices.filter(inv => {
            if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
            if (docFilter !== 'all' && inv.docType !== docFilter) return false;
            if (profFilter !== 'all' && inv.professionalId !== profFilter) return false;

            // Origin filter
            if (originFilter !== 'all') {
                const origin = inv.comandaId ? 'comanda' : (inv.projectId || inv.appointmentId) ? 'project' : 'manual';
                if (originFilter !== origin) return false;
            }

            // Period filter
            if (periodFilter !== 'all') {
                const d = new Date(inv.createdAt);
                switch (periodFilter) {
                    case 'today': {
                        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                        if (d < today) return false; break;
                    }
                    case '7d': if (d < new Date(now.getTime() - 7 * 86400000)) return false; break;
                    case '30d': if (d < new Date(now.getTime() - 30 * 86400000)) return false; break;
                    case '3m': if (d < new Date(now.getFullYear(), now.getMonth() - 3, 1)) return false; break;
                    case '12m': if (d < new Date(now.getFullYear() - 1, now.getMonth(), 1)) return false; break;
                }
            }

            // Search
            if (search) {
                const q = search.toLowerCase();
                return inv.clientName?.toLowerCase().includes(q) ||
                    inv.number?.includes(q) ||
                    inv.emitterName?.toLowerCase().includes(q) ||
                    inv.professionalName?.toLowerCase().includes(q);
            }
            return true;
        });
    }, [invoices, search, statusFilter, docFilter, periodFilter, originFilter, profFilter]);

    const handleDeleteOrCancel = async (inv: Invoice) => {
        if (inv.status === 'authorized') {
            setCancelTarget(inv);
            setCancelReason('');
        } else {
            const ok = await confirm({
                title: 'Excluir Nota',
                message: `Excluir ${inv.number || inv.id.slice(0, 8)}?`,
                confirmLabel: 'Excluir',
                variant: 'danger'
            });
            if (!ok) return;
            await deleteInvoice(inv.id);
            toast.success('Nota excluída');
        }
    };

    const confirmCancellation = async () => {
        if (!cancelTarget) return;
        if (cancelReason.trim().length < 15) {
            toast.error('Justificativa curta', 'A SEFAZ exige no mínimo 15 caracteres.');
            return;
        }
        const result = await cancelInvoice(cancelTarget, cancelReason.trim());
        if (result.success) {
            toast.success('Nota cancelada');
            setCancelTarget(null);
            onRefresh();
        } else {
            toast.error('Erro', result.error || 'Não foi possível cancelar.');
        }
    };

    const handleCheckStatus = async (inv: Invoice) => {
        setCheckingIds(prev => new Set(prev).add(inv.id));
        try {
            const result = await checkInvoiceStatus(inv);
            if (result.success) {
                toast.success('Status atualizado', 'A consulta fiscal foi concluída.');
                onRefresh();
            } else {
                toast.error('Erro na consulta', result.error || 'Não foi possível consultar o status.');
            }
        } finally {
            setCheckingIds(prev => { const next = new Set(prev); next.delete(inv.id); return next; });
        }
    };

    const handleResendEmail = async (inv: Invoice) => {
        if (!inv.clientEmail || !(inv.danfeUrl || inv.pdfUrl)) return;
        const authHeaders = await getAuthHeaders();
        const res = await fetch(apiUrl('/api/send-fiscal-email'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
                email: inv.clientEmail,
                name: inv.clientName,
                danfeUrl: inv.danfeUrl || inv.pdfUrl,
                amount: inv.totalAmount,
            }),
        });
        if (res.ok) toast.success('E-mail enviado', `Nota reenviada para ${inv.clientEmail}.`);
        else toast.error('Erro no envio', 'Não foi possível reenviar o e-mail fiscal.');
    };

    const getOriginBadge = (inv: Invoice) => {
        if (inv.comandaId) return { label: 'Comanda', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-50 dark:bg-amber-500/10' };
        if (inv.projectId || inv.appointmentId) return { label: 'Projeto', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-50 dark:bg-violet-500/10' };
        return { label: 'Manual', color: textSub, bg: 'bg-muted/20' };
    };

    return (
        <div className="space-y-4">
            {/* Filters — Row 1 */}
            <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
                <div className="flex flex-col gap-3">
                    <div className="flex flex-col sm:flex-row gap-3">
                        <div className="relative flex-1">
                            <Search size={16} className={`absolute left-3 top-1/2 -translate-y-1/2 ${textSub}`} />
                            <input type="text" value={search} onChange={e => setSearch(e.target.value)}
                                placeholder="Buscar por cliente, número, profissional..."
                                className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-4 text-sm text-foreground outline-none focus:border-primary/40" />
                        </div>
                        <CustomDropdown value={statusFilter} onChange={setStatusFilter} options={STATUS_OPTIONS} icon={<Filter size={13} />} className="min-w-[150px]" />
                        <CustomDropdown value={docFilter} onChange={setDocFilter} options={DOC_OPTIONS} icon={<FileText size={13} />} className="min-w-[150px]" />
                    </div>
                    <div className="flex flex-col sm:flex-row gap-3">
                        <CustomDropdown value={periodFilter} onChange={setPeriodFilter} options={PERIOD_OPTIONS} icon={<Calendar size={13} />} className="min-w-[160px]" />
                        <CustomDropdown value={originFilter} onChange={setOriginFilter} options={ORIGIN_OPTIONS} icon={<Receipt size={13} />} className="min-w-[150px]" />
                        <CustomDropdown value={profFilter} onChange={setProfFilter} options={profOptions} icon={<User size={13} />} className="min-w-[170px]" />
                    </div>
                </div>
            </div>

            {/* Table */}
            <div className="rounded-lg border border-border bg-card shadow-sm overflow-hidden">
                {filtered.length === 0 ? (
                    <div className="flex flex-col items-center py-12">
                        <FileText size={48} className={`${textSub} opacity-20 mb-3`} />
                        <p className={`text-sm ${textSub}`}>Nenhuma nota fiscal encontrada</p>
                    </div>
                ) : (
                    <>
                    <div className="space-y-3 p-3 md:hidden">
                        {filtered.map(inv => {
                            const st = STATUS_CONFIG[inv.status] || STATUS_CONFIG.draft;
                            const origin = getOriginBadge(inv);
                            return (
                                <article key={inv.id} className="rounded-lg border border-border bg-muted/20 p-3">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-bold text-foreground">{inv.number || inv.docType.toUpperCase()} • {inv.clientName}</p>
                                            <p className="text-xs text-muted-foreground">{new Date(inv.createdAt).toLocaleDateString('pt-BR')} • {fmt(inv.totalAmount)}</p>
                                        </div>
                                        <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${st.bg} ${st.color}`}>{st.label}</span>
                                    </div>
                                    <div className="mt-3 flex flex-wrap gap-2">
                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${origin.bg} ${origin.color}`}>{origin.label}</span>
                                        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">{DOC_LABELS[inv.docType]}</span>
                                    </div>
                                    <div className="mt-3 flex flex-wrap gap-3 text-xs font-bold">
                                        <button onClick={() => setSelectedInvoice(inv)} className="text-primary">Ver</button>
                                        {['processing', 'queued'].includes(inv.status) && inv.focusNfeRef && (
                                            <button onClick={() => handleCheckStatus(inv)} className="text-blue-500">Atualizar status</button>
                                        )}
                                        {inv.status === 'authorized' && (inv.danfeUrl || inv.pdfUrl) && (
                                            <button onClick={() => window.open(inv.danfeUrl || inv.pdfUrl, '_blank')} className="text-primary">DANFE</button>
                                        )}
                                        {inv.xmlUrl && <button onClick={() => window.open(inv.xmlUrl, '_blank')} className="text-primary">XML</button>}
                                        {inv.status === 'authorized' && inv.clientEmail && (inv.danfeUrl || inv.pdfUrl) && (
                                            <button onClick={() => handleResendEmail(inv)} className="text-violet-500">E-mail</button>
                                        )}
                                        <button onClick={() => handleDeleteOrCancel(inv)} className={inv.status === 'authorized' ? 'text-amber-500' : 'text-red-500'}>
                                            {inv.status === 'authorized' ? 'Cancelar' : 'Excluir'}
                                        </button>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                    <div className="hidden overflow-x-auto md:block">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-border bg-muted/20">
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Número</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Tipo</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Origem</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Cliente</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Valor</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>ISS</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Status</th>
                                    <th className={`text-left text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Data</th>
                                    <th className={`text-right text-xs font-semibold ${textSub} uppercase px-4 py-3`}>Ações</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtered.map(inv => {
                                    const st = STATUS_CONFIG[inv.status] || STATUS_CONFIG.draft;
                                    const origin = getOriginBadge(inv);
                                    return (
                                        <tr key={inv.id} className="border-b border-border last:border-b-0 hover:bg-muted/20 transition-colors">
                                            <td className={`px-4 py-3 text-sm font-medium ${textMain}`}>
                                                {inv.number || '-'}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${st.bg} ${st.color}`}>
                                                    {DOC_LABELS[inv.docType] || inv.docType}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${origin.bg} ${origin.color}`}>
                                                    {origin.label}
                                                </span>
                                            </td>
                                            <td className={`px-4 py-3 text-sm ${textMain}`}>{inv.clientName}</td>
                                            <td className={`px-4 py-3 text-sm font-semibold ${textMain}`}>{fmt(inv.totalAmount)}</td>
                                            <td className="px-4 py-3">
                                                {inv.issTotal ? (
                                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-violet-500/10 text-violet-500">
                                                        {fmt(inv.issTotal)}
                                                    </span>
                                                ) : (
                                                    <span className={`text-xs ${textSub}`}>-</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${st.bg} ${st.color}`}>
                                                    {st.label}
                                                </span>
                                            </td>
                                            <td className={`px-4 py-3 text-sm ${textSub}`}>
                                                {new Date(inv.createdAt).toLocaleDateString('pt-BR')}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    <button onClick={() => setSelectedInvoice(inv)}
                                                        className="text-primary hover:underline text-xs font-bold">Ver</button>
                                                    {['processing', 'queued'].includes(inv.status) && inv.focusNfeRef && (
                                                        <button onClick={() => handleCheckStatus(inv)}
                                                            className="text-blue-500 hover:underline text-xs font-bold inline-flex items-center gap-1">
                                                            <RefreshCw size={11} className={checkingIds.has(inv.id) ? 'animate-spin' : ''} /> Status
                                                        </button>
                                                    )}
                                                    {inv.status === 'authorized' && (inv.danfeUrl || inv.pdfUrl) && (
                                                        <button onClick={() => window.open(inv.danfeUrl || inv.pdfUrl, '_blank')}
                                                            className="text-primary hover:underline text-xs font-bold">DANFE</button>
                                                    )}
                                                    {inv.xmlUrl && (
                                                        <button onClick={() => window.open(inv.xmlUrl, '_blank')}
                                                            className="text-primary hover:underline text-xs font-bold">XML</button>
                                                    )}
                                                    {inv.status === 'authorized' && inv.clientEmail && (inv.danfeUrl || inv.pdfUrl) && (
                                                        <button onClick={() => handleResendEmail(inv)}
                                                            className="text-violet-500 hover:underline text-xs font-bold">E-mail</button>
                                                    )}
                                                    {inv.status === 'authorized' && (
                                                        <button onClick={() => handleDeleteOrCancel(inv)}
                                                            className="text-amber-500 hover:underline text-xs font-bold">Cancelar</button>
                                                    )}
                                                    {['draft', 'rejected'].includes(inv.status) && (
                                                        <button onClick={() => handleDeleteOrCancel(inv)}
                                                            className="text-red-500 hover:underline text-xs font-bold">Excluir</button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    </>
                )}
            </div>

            <Modal
                open={!!selectedInvoice}
                onClose={() => setSelectedInvoice(null)}
                title={selectedInvoice ? `Nota ${selectedInvoice.number || selectedInvoice.id.slice(0, 8)}` : 'Nota fiscal'}
                description={selectedInvoice ? `${DOC_LABELS[selectedInvoice.docType]} • ${STATUS_CONFIG[selectedInvoice.status]?.label}` : undefined}
                icon={<FileText size={20} className="text-primary" />}
                size="lg"
            >
                {selectedInvoice && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {[
                                ['Tipo', DOC_LABELS[selectedInvoice.docType]],
                                ['Status', STATUS_CONFIG[selectedInvoice.status]?.label],
                                ['Cliente', selectedInvoice.clientName],
                                ['CPF/CNPJ', selectedInvoice.clientCpfCnpj || '-'],
                                ['Emitente', selectedInvoice.emitterName],
                                ['Valor', fmt(selectedInvoice.totalAmount)],
                                ['ISS', selectedInvoice.issTotal ? fmt(selectedInvoice.issTotal) : '-'],
                                ['Origem', selectedInvoice.comandaId ? 'Comanda' : (selectedInvoice.projectId || selectedInvoice.appointmentId) ? 'Projeto' : 'Manual'],
                            ].map(([label, value]) => (
                                <div key={label} className="rounded-lg border border-border bg-muted/20 p-3">
                                    <p className="text-xs text-muted-foreground">{label}</p>
                                    <p className="text-sm font-bold text-foreground">{value}</p>
                                </div>
                            ))}
                        </div>
                        {selectedInvoice.rejectionReason && (
                            <div className="rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-500">
                                {selectedInvoice.rejectionReason}
                            </div>
                        )}
                        {selectedInvoice.items.length > 0 && (
                            <div>
                                <h4 className="mb-2 text-xs font-bold uppercase text-muted-foreground">Itens</h4>
                                <div className="space-y-2">
                                    {selectedInvoice.items.map((item, i) => (
                                        <div key={i} className="flex justify-between gap-3 rounded-lg border border-border bg-card p-3">
                                            <span className="text-sm text-foreground">{item.description}</span>
                                            <span className="text-sm font-bold text-foreground">{fmt(item.totalPrice)}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </Modal>

            <Modal
                open={!!cancelTarget}
                onClose={() => setCancelTarget(null)}
                title="Cancelar nota autorizada"
                description="A justificativa será enviada ao provedor fiscal. Use no mínimo 15 caracteres."
                icon={<XCircle size={20} className="text-amber-500" />}
                size="md"
                footer={(
                    <>
                        <button onClick={() => setCancelTarget(null)} className="h-10 rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted">
                            Voltar
                        </button>
                        <button onClick={confirmCancellation} className="h-10 rounded-full bg-primary px-5 text-sm font-bold text-white hover:bg-primary/90">
                            Confirmar cancelamento
                        </button>
                    </>
                )}
            >
                <textarea
                    value={cancelReason}
                    onChange={event => setCancelReason(event.target.value)}
                    rows={4}
                    placeholder="Informe a justificativa do cancelamento"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary/40"
                />
                <p className="text-xs text-muted-foreground">
                    {cancelReason.trim().length}/15 caracteres mínimos
                </p>
            </Modal>
        </div>
    );
}
