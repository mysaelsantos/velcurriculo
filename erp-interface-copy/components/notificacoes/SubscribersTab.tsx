import React, { useState, useEffect } from 'react';
import { Users, Trash2, Smartphone, AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import type { Client, TeamMember } from '../../types';
import { supabase } from '../../lib/supabase';

interface Props {
  textMain: string; textSub: string; bgCard: string;
  borderCol: string; shadowClass: string;
  clients: Client[];
  members?: TeamMember[];
  toast: { success: (t: string, m: string) => void; error: (t: string, m: string) => void };
  confirm: (opts: { title: string; message: string; confirmText?: string; danger?: boolean }) => Promise<boolean>;
  onReload: () => void;
  [k: string]: unknown;
}

interface PushSub {
  id: string; clientId?: string; recipientType?: 'client' | 'Technician'; recipientId?: string; userAgent?: string; createdAt?: string;
}

const parseUA = (ua?: string): string => {
  if (!ua) return 'Desconhecido';
  if (ua.includes('Android')) return 'Android';
  if (ua.includes('iPhone') || ua.includes('iPad')) return 'iOS';
  if (ua.includes('Chrome')) return 'Chrome/Desktop';
  if (ua.includes('Firefox')) return 'Firefox';
  if (ua.includes('Safari')) return 'Safari';
  return 'Outro';
};

export const SubscribersTab: React.FC<Props> = ({ textMain, textSub, bgCard, borderCol, shadowClass, clients, members = [], toast, confirm, onReload }) => {
  const [subs, setSubs] = useState<PushSub[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);

  const loadSubs = async () => {
    setLoading(true);
    const { data } = await supabase.from('push_subscriptions').select('*').order('createdAt', { ascending: false });
    setSubs(data || []);
    setLoading(false);
  };

  useEffect(() => { loadSubs(); }, []);

  const getRecipient = (sub: PushSub) => {
    const legacyClientId = String(sub.clientId || '');
    const isProfessional = legacyClientId.startsWith('barber:');
    return {
      type: sub.recipientType || (isProfessional ? 'Technician' : 'client'),
      id: sub.recipientId || (isProfessional ? legacyClientId.replace(/^barber:/, '') : legacyClientId),
    };
  };

  const getRecipientName = (sub: PushSub) => {
    const { type: recipientType, id } = getRecipient(sub);
    if (!id) return 'Anônimo';
    if (recipientType === 'Technician') {
      const member = members.find(m => m.id === id || m.teamMemberId === id);
      return member?.name || `Profissional ${id.slice(0, 8)}`;
    }
    const client = clients.find(c => c.id === id);
    return client?.name || id.slice(0, 8);
  };

  const getRecipientTypeLabel = (sub: PushSub) => {
    const { type: recipientType, id } = getRecipient(sub);
    if (recipientType === 'Technician') {
      const member = members.find(m => m.id === id || m.teamMemberId === id);
      return member?.role === 'Attendant' ? 'Atendente' : 'T�cnico';
    }
    return 'Cliente';
  };

  const handleDelete = async (sub: PushSub) => {
    const ok = await confirm({ title: 'Remover inscrição', message: 'O dispositivo não receberá mais notificações push.', confirmText: 'Remover', danger: true });
    if (!ok) return;
    setDeleting(sub.id);
    const { error } = await supabase.from('push_subscriptions').delete().eq('id', sub.id);
    if (error) {
      toast.error('Erro', 'Não foi possível remover. Verifique permissões RLS.');
      setDeleting(null);
      return;
    }
    setSubs(prev => prev.filter(s => s.id !== sub.id));
    toast.success('Removido', 'Inscrição excluída');
    onReload();
    setDeleting(null);
  };

  const isOld = (date?: string) => {
    if (!date) return false;
    return Date.now() - new Date(date).getTime() > 60 * 24 * 60 * 60 * 1000; // >60 days
  };

  const sendTestLocal = () => {
    if (!('Notification' in window)) { toast.error('Erro', 'Navegador sem suporte'); return; }
    Notification.requestPermission().then(perm => {
      if (perm === 'granted') {
        new Notification('${import.meta.env.VITE_APP_DISPLAY_NAME || "Artefact"} — Teste', { body: 'Se você viu isso, as notificações estão funcionando.', icon: '/pwa_icon_192.png' });
        toast.success('Teste', 'Notificação enviada');
      } else { toast.error('Permissão', 'Habilite notificações no navegador'); }
    });
  };

  if (loading) {
    return <div className="flex justify-center py-12"><Loader2 size={24} className="animate-spin text-primary" /></div>;
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <p className={`text-sm ${textSub}`}>{subs.length} dispositivo(s) inscrito(s)</p>
        <div className="flex gap-2">
          <button onClick={sendTestLocal}
            className={`flex h-9 items-center gap-1.5 rounded-full border ${borderCol} px-3 text-xs font-semibold ${textSub} hover:text-primary hover:border-primary/50 transition-colors`}>
            <Smartphone size={14} /> Testar no meu dispositivo
          </button>
          <button onClick={loadSubs} className={`flex h-9 w-9 items-center justify-center rounded-full border ${borderCol} ${textSub} hover:text-primary transition-colors`}>
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {subs.length === 0 ? (
        <div className={`p-12 text-center ${textSub}`}>
          <Users size={48} className="mx-auto mb-3 opacity-20" />
          <p>Nenhum dispositivo inscrito.</p>
          <p className="mt-2 text-xs text-amber-400">
            Se você esperava ver inscritos, verifique se a RLS policy foi executada.
          </p>
        </div>
      ) : (
        <div className={`${bgCard} border ${borderCol} ${shadowClass} rounded-lg overflow-hidden`}>
          {/* Mobile */}
          <div className="md:hidden divide-y divide-border">
            {subs.map(s => (
              <div key={s.id} className="p-4 flex items-center gap-3">
                <Smartphone className="h-4 w-4 shrink-0 text-primary" />
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium ${textMain} truncate`}>{getRecipientName(s)}</p>
                  <div className={`flex items-center gap-2 text-[10px] ${textSub}`}>
                    <span>{getRecipientTypeLabel(s)}</span>
                    <span>{parseUA(s.userAgent)}</span>
                    <span>{s.createdAt ? new Date(s.createdAt).toLocaleDateString('pt-BR') : ''}</span>
                    {isOld(s.createdAt) && <AlertTriangle size={10} className="text-amber-500" />}
                  </div>
                </div>
                <button onClick={() => handleDelete(s)} disabled={deleting === s.id}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-red-500 hover:bg-red-500/10">
                  {deleting === s.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                </button>
              </div>
            ))}
          </div>

          {/* Desktop */}
          <table className="hidden md:table w-full text-left text-sm">
            <thead className="bg-muted/30 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-5 py-3">Destinatário</th>
                <th className="px-5 py-3">Dispositivo</th>
                <th className="px-5 py-3">Inscrito em</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {subs.map(s => (
                <tr key={s.id} className="hover:bg-muted/30">
                  <td className={`px-5 py-3 ${textMain}`}>
                    <span className="font-medium">{getRecipientName(s)}</span>
                    <span className={`block text-[10px] uppercase tracking-wide ${textSub}`}>{getRecipientTypeLabel(s)}</span>
                  </td>
                  <td className={`px-5 py-3 text-xs ${textSub}`}>{parseUA(s.userAgent)}</td>
                  <td className={`px-5 py-3 text-xs ${textSub}`}>{s.createdAt ? new Date(s.createdAt).toLocaleDateString('pt-BR') : '—'}</td>
                  <td className="px-5 py-3">
                    {isOld(s.createdAt) ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-400"><AlertTriangle size={12} /> Antigo</span>
                    ) : (
                      <span className="inline-flex rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-400">Ativo</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button onClick={() => handleDelete(s)} disabled={deleting === s.id}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-red-500 hover:bg-red-500/10 hover:text-red-400">
                      {deleting === s.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
