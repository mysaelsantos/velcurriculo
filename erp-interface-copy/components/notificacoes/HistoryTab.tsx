import React, { useState, useMemo } from 'react';
import { Clock, AlertTriangle, ChevronDown, ChevronUp, Filter } from 'lucide-react';
import type { PushLogEntry, Client, TeamMember } from '../../types';
import { CustomDropdown } from '../CustomDropdown';

interface Props {
  textMain: string; textSub: string; bgCard: string;
  borderCol: string; bgInput: string; shadowClass: string; inputCls: string;
  logs: PushLogEntry[]; clients: Client[]; members?: TeamMember[];
  [k: string]: unknown;
}

const TYPE_BADGES: Record<string, { label: string; cls: string }> = {
  broadcast: { label: 'Broadcast', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/25' },
  transactional: { label: 'Transacional', cls: 'bg-violet-500/15 text-violet-400 border-violet-500/25' },
  birthday: { label: 'Aniversário', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
  inactive: { label: 'Inativo', cls: 'bg-orange-500/15 text-orange-400 border-orange-500/25' },
  manual: { label: 'Manual', cls: 'bg-muted text-muted-foreground border-border' },
  reminder: { label: 'Lembrete', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
  review: { label: 'Avaliação', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25' },
  campaign: { label: 'Campanha', cls: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/25' },
  barber: { label: 'Técnico', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
  attendant: { label: 'Atendente', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25' },
  subscription_payment_received: { label: 'Pagamento realizado', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
  subscription_payment_awaiting: { label: 'Aguardando pagamento', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25' },
  subscription_payment_pending: { label: 'Pagamento pendente', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
  subscription_overdue: { label: 'Projeto com pagamento atrasado', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
  subscription_benefits_suspended: { label: 'Sessões pausadas', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
  subscription_due_soon: { label: 'Cobrança próxima', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25' },
  subscription_paused: { label: 'Projeto pausado', cls: 'bg-blue-500/15 text-blue-400 border-blue-500/25' },
  subscription_reactivated: { label: 'Projeto retomado', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
  subscription_cancelled: { label: 'Projeto cancelado', cls: 'bg-muted text-muted-foreground border-border' },
  subscription_plan_change_scheduled: { label: 'Aditivo agendado', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25' },
  subscription_plan_change_applied: { label: 'Aditivo aplicado', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' },
  subscription_plan_change_cancelled: { label: 'Aditivo cancelado', cls: 'bg-muted text-muted-foreground border-border' },
  subscription_refunded: { label: 'Pagamento estornado', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
  subscription_chargeback: { label: 'Contestação', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/25' },
};

const STATUS_OPTIONS = [
  { value: 'all', label: 'Todos os status' },
  { value: 'sent', label: 'Enviado' },
  { value: 'failed', label: 'Falhou' },
];

const PERIOD_OPTIONS = [
  { value: '7', label: 'Últimos 7 dias' },
  { value: '30', label: 'Últimos 30 dias' },
  { value: '90', label: 'Últimos 90 dias' },
  { value: 'all', label: 'Todos' },
];

export const HistoryTab: React.FC<Props> = ({ textMain, textSub, bgCard, borderCol, shadowClass, inputCls, logs, clients, members = [] }) => {
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('7');
  const [expandedLog, setExpandedLog] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const cutoff = periodFilter === 'all' ? '' : new Date(Date.now() - parseInt(periodFilter) * 24 * 60 * 60 * 1000).toISOString();
    return logs.filter(l => {
      if (typeFilter !== 'all' && l.type !== typeFilter) return false;
      if (statusFilter !== 'all' && l.status !== statusFilter) return false;
      if (cutoff && (l.createdAt || '') < cutoff) return false;
      return true;
    });
  }, [logs, typeFilter, statusFilter, periodFilter]);

  const getRecipientName = (log: PushLogEntry) => {
    const recipientType = log.recipientType || 'client';
    const id = log.recipientId || log.clientId;
    if (!id) return '—';
    if (recipientType === 'technician') {
      const member = members.find(m => m.id === id || m.teamMemberId === id);
      return member?.name || `Técnico ${id.slice(0, 8)}`;
    }
    const client = clients.find(c => c.id === id);
    return client?.name || id.slice(0, 8);
  };

  const getRecipientTypeLabel = (log: PushLogEntry) => {
    const recipientType = log.recipientType || 'client';
    const id = log.recipientId || log.clientId;
    if (recipientType === 'technician') {
      const member = members.find(m => m.id === id || m.teamMemberId === id);
      return member?.role === 'Attendant' ? 'Atendente' : 'Técnico';
    }
    return 'Cliente';
  };

  const parseErrorDetail = (detail?: string): string => {
    if (!detail) return '';
    try { return JSON.stringify(JSON.parse(detail), null, 2); }
    catch { return detail; }
  };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className={`${bgCard} border ${borderCol} p-4 rounded-lg ${shadowClass}`}>
        <div className="flex items-center gap-2 mb-3"><Filter size={14} className="text-primary" /><span className={`text-xs font-semibold ${textMain}`}>Filtros</span></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <CustomDropdown
            value={typeFilter}
            onChange={setTypeFilter}
            options={[{ value: 'all', label: 'Todos os tipos' }, ...Object.entries(TYPE_BADGES).map(([value, badge]) => ({ value, label: badge.label }))]}
          />
          <CustomDropdown value={statusFilter} onChange={setStatusFilter} options={STATUS_OPTIONS} />
          <CustomDropdown value={periodFilter} onChange={setPeriodFilter} options={PERIOD_OPTIONS} />
        </div>
      </div>

      {/* Results count */}
      <p className={`text-xs ${textSub}`}>{filtered.length} registro(s)</p>

      {filtered.length === 0 ? (
        <div className={`p-12 text-center ${textSub}`}>
          <Clock size={48} className="mx-auto mb-3 opacity-20" />
          <p>Nenhum log encontrado com os filtros selecionados.</p>
        </div>
      ) : (
        <div className={`${bgCard} border ${borderCol} ${shadowClass} rounded-lg overflow-hidden`}>
          {/* Mobile */}
          <div className="md:hidden divide-y divide-border">
            {filtered.slice(0, 50).map(l => {
              const badge = TYPE_BADGES[l.type] || TYPE_BADGES.manual;
              const statusCls = l.status === 'sent' ? 'text-emerald-500' : 'text-red-500';
              return (
                <div key={l.id} className="p-4">
                  <div className="flex items-start justify-between mb-1">
                    <p className={`text-sm font-medium ${textMain} truncate flex-1`}>{l.title}</p>
                    <span className={`text-xs font-bold ${statusCls} ml-2`}>{l.status === 'sent' ? '✓' : '✗'}</span>
                  </div>
                  <div className={`flex items-center gap-2 text-[10px] ${textSub} flex-wrap`}>
                    <span className={`px-1.5 py-0.5 rounded border ${badge.cls}`}>{badge.label}</span>
                    <span>{getRecipientTypeLabel(l)}: {getRecipientName(l)}</span>
                    <span>{l.createdAt ? new Date(l.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                  </div>
                  {l.errorDetail && (
                    <button onClick={() => setExpandedLog(expandedLog === l.id ? null : l.id)}
                      className="text-[10px] text-red-500 mt-1 flex items-center gap-1">
                      <AlertTriangle size={10} /> Ver detalhes {expandedLog === l.id ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                    </button>
                  )}
                  {expandedLog === l.id && l.errorDetail && (
                    <pre className="mt-1 overflow-x-auto rounded bg-red-500/10 p-2 text-[10px] text-red-400">
                      {parseErrorDetail(l.errorDetail)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop */}
          <table className="hidden md:table w-full text-left text-sm">
            <thead className="bg-muted/30 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-5 py-3">Título</th>
                <th className="px-5 py-3">Tipo</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Destinatário</th>
                <th className="px-5 py-3">Data</th>
                <th className="px-5 py-3">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.slice(0, 100).map(l => {
                const badge = TYPE_BADGES[l.type] || TYPE_BADGES.manual;
                return (
                  <React.Fragment key={l.id}>
                    <tr className="hover:bg-muted/30">
                      <td className={`px-5 py-3 ${textMain}`}>
                        <p className="truncate max-w-[250px] font-medium">{l.title}</p>
                        {l.body && <p className={`text-[10px] ${textSub} truncate max-w-[250px]`}>{l.body}</p>}
                      </td>
                      <td className="px-5 py-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>{badge.label}</span></td>
                      <td className="px-5 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          l.status === 'sent' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' : 'bg-red-500/15 text-red-400 border-red-500/25'
                        }`}>{l.status === 'sent' ? 'Enviado' : 'Falhou'}</span>
                      </td>
                      <td className={`px-5 py-3 text-xs ${textSub}`}>
                        <span className="font-medium">{getRecipientTypeLabel(l)}</span>
                        <span className="block">{getRecipientName(l)}</span>
                      </td>
                      <td className={`px-5 py-3 text-xs ${textSub}`}>{l.createdAt ? new Date(l.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td className="px-5 py-3">
                        {l.errorDetail && (
                          <button onClick={() => setExpandedLog(expandedLog === l.id ? null : l.id)}
                            className="text-xs text-red-500 flex items-center gap-1 hover:underline">
                            <AlertTriangle size={12} /> {expandedLog === l.id ? 'Fechar' : 'Detalhes'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {expandedLog === l.id && l.errorDetail && (
                      <tr><td colSpan={6} className="px-5 py-2">
                        <pre className="overflow-x-auto rounded-lg bg-red-500/10 p-3 text-xs text-red-400">
                          {parseErrorDetail(l.errorDetail)}
                        </pre>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
