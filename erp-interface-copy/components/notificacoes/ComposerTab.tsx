import React, { useState, useRef } from 'react';
import { Send, Upload, X, Image as ImageIcon, Users, User, Filter, Loader2, Eye, Smartphone, PenTool, UserCheck } from 'lucide-react';
import type { Client, TeamMember } from '../../types';
import { supabase } from '../../lib/supabase';
import { uploadImage, deleteImage } from '../../lib/storage';
import { CustomDropdown } from '../CustomDropdown';
import { apiUrl } from '../../lib/apiUrl';

interface Props {
  textMain: string; textSub: string; bgCard: string;
  borderCol: string; bgInput: string; shadowClass: string; inputCls: string; labelCls: string;
  clients: Client[]; members: TeamMember[]; currentUser: TeamMember;
  toast: { success: (t: string, m: string) => void; error: (t: string, m: string) => void; warning?: (t: string, m: string) => void };
  onReload: () => void;
  [k: string]: unknown;
}

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DAYS_WEEK = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const PUBLIC_SITE_FAVICON_URL = `${import.meta.env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/avatars/public/pwa_icon_192.png`;
type SendMode = 'all' | 'filter' | 'individual' | 'technicians' | 'attendants';

const GENDER_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'M', label: 'Masculino' },
  { value: 'F', label: 'Feminino' },
  { value: 'O', label: 'Outro' },
];

const SEND_MODE_LABELS: Record<SendMode, string> = {
  all: 'Todos',
  filter: 'Filtro avançado',
  individual: 'Cliente específico',
  technicians: 'T�cnicos',
  attendants: 'Atendentes',
};

export const ComposerTab: React.FC<Props> = ({ textMain, textSub, bgCard, borderCol, shadowClass, inputCls, labelCls, clients, members, currentUser, toast, onReload }) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('/#/site');
  const [sendMode, setSendMode] = useState<SendMode>('all');
  const [filterGender, setFilterGender] = useState('');
  const [filterMinVisits, setFilterMinVisits] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [scheduleMode, setScheduleMode] = useState<'now' | 'scheduled' | 'recurring'>('now');
  const [scheduledAt, setScheduledAt] = useState('');
  const [recType, setRecType] = useState<'weekly' | 'monthly'>('weekly');
  const [recDay, setRecDay] = useState('1');
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const filteredClientsList = clientSearch.trim()
    ? clients.filter(c => c.name?.toLowerCase().includes(clientSearch.toLowerCase())).slice(0, 8)
    : [];
  const barbersCount = members.filter(member => member.role === 'Technician' && member.active !== false).length;
  const attendantsCount = members.filter(member => member.role === 'Attendant' && member.active !== false).length;

  const validateFile = (file: File): string | null => {
    if (!ALLOWED_TYPES.includes(file.type)) return 'Formato inválido. Use JPG, PNG ou WebP.';
    if (file.size > MAX_FILE_SIZE) return `Arquivo muito grande (${(file.size / 1024 / 1024).toFixed(1)}MB). Máx 2MB.`;
    return null;
  };

  const handleUpload = async (file: File) => {
    const err = validateFile(file);
    if (err) { toast.error('Upload', err); return; }
    setUploading(true);
    const url = await uploadImage(file, 'push-images');
    if (url) { setImageUrl(url); toast.success('Upload', 'Imagem enviada!'); }
    else { toast.error('Upload', 'Falha no upload'); }
    setUploading(false);
  };

  const removeImage = async () => {
    if (imageUrl) { await deleteImage(imageUrl); setImageUrl(''); }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const file = e.dataTransfer.files[0];
    if (file) handleUpload(file);
  };

  const sendTestNotification = async () => {
    if (!('Notification' in window)) { toast.error('Erro', 'Browser sem suporte a notificações'); return; }
    if (!title.trim()) { toast.error('Erro', 'Preencha o título'); return; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast.error('Permissão', 'Habilite notificações no browser'); return; }
    try {
      const reg = await navigator.serviceWorker?.ready;
      if (reg) {
        // Use SW showNotification — supports image, icon, badge, actions
        await reg.showNotification(title, {
          body: body || '',
          icon: '/pwa_icon_192.png',
          image: imageUrl || undefined,
          tag: 'preview-' + Date.now(),
          data: { url: targetUrl || '/#/site' },
        } as NotificationOptions);
      } else {
        // Fallback: basic Notification (no image support)
        new Notification(title, { body: body || '', icon: '/pwa_icon_192.png' });
      }
      toast.success('Prévia', 'Notificação de teste enviada');
    } catch (e: any) {
      toast.error('Erro', e.message || 'Falha ao enviar prévia');
    }
  };

  const handleSend = async () => {
    if (!title.trim()) { toast.error('Erro', 'Preencha o título'); return; }
    if (sendMode === 'individual' && !selectedClientId) { toast.error('Erro', 'Selecione um cliente'); return; }
    if (scheduleMode === 'scheduled' && !scheduledAt) { toast.error('Erro', 'Selecione data/hora'); return; }
    setSending(true);

    try {
      if (scheduleMode === 'now') {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token;
        if (!token) { toast.error('Sessão', 'Faça login novamente'); setSending(false); return; }

        // Safe JSON parser — prevents crash on empty/HTML responses
        const safeJson = async (r: Response) => {
          const text = await r.text();
          if (!text) return {};
          try { return JSON.parse(text); } catch { return { error: text.substring(0, 200) }; }
        };

        if (sendMode === 'individual') {
          // Send to single client
      const res = await fetch(apiUrl('/api/push?action=send'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ clientId: selectedClientId, title, body, image: imageUrl || undefined, url: targetUrl }),
          });
          const data = await safeJson(res);
          if (res.ok) {
            if (data.sent === 0 && data.message) { toast.warning ? toast.warning('Aviso', data.message) : toast.error('Aviso', data.message); }
            else toast.success('Enviado!', `${data.sent ?? 0} sucesso, ${data.failed || 0} falha(s)`);
          } else toast.error('Erro', data.error || `Falha (HTTP ${res.status})`);
        } else {
          // Broadcast (all or filtered)
          const segment = sendMode === 'filter' ? 'clients' : sendMode;
          const filterCriteria = sendMode === 'filter' ? {
            ...(filterGender ? { gender: filterGender } : {}),
            ...(filterMinVisits ? { minVisits: parseInt(filterMinVisits) } : {}),
          } : undefined;

      const res = await fetch(apiUrl('/api/push?action=broadcast'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ title, body, image: imageUrl || undefined, url: targetUrl, segment, filterCriteria }),
          });
          const data = await safeJson(res);
          if (res.ok) {
            if (data.sent === 0 && data.message) { toast.warning ? toast.warning('Aviso', data.message) : toast.error('Aviso', data.message); }
            else toast.success('Enviado!', `${data.sent ?? 0} sucesso, ${data.failed || 0} falha(s)`);
          }
          else toast.error('Erro', data.error || `Falha (HTTP ${res.status})`);
        }
      } else {
        // Save as campaign
        const status = scheduleMode === 'recurring' ? 'recurring' : 'scheduled';
        const recurrence = scheduleMode === 'recurring' ? `${recType}:${recDay}` : null;
        const { error: insertErr } = await supabase.from('push_campaigns').insert({
          type: 'campaign', title, body,
          imageUrl: imageUrl || null, targetUrl,
          segment: sendMode === 'all' ? 'all' : sendMode,
          filterCriteria: sendMode === 'filter' ? { gender: filterGender || undefined, minVisits: filterMinVisits ? parseInt(filterMinVisits) : undefined } : null,
          targetClientId: sendMode === 'individual' ? selectedClientId : null,
          recurrence, scheduledAt: scheduleMode === 'scheduled' ? scheduledAt : null,
          status, enabled: true, createdBy: currentUser.id,
        });
        if (insertErr) { toast.error('Erro', insertErr.message); setSending(false); return; }
        toast.success('Campanha criada', `${status === 'recurring' ? 'Recorrente' : 'Agendada'} com sucesso!`);
      }

      setTitle(''); setBody(''); setImageUrl(''); setScheduleMode('now'); setSendMode('all');
      setSelectedClientId(''); setClientSearch(''); setFilterGender(''); setFilterMinVisits('');
      onReload();
    } catch (e: any) {
      toast.error('Erro', e.message);
    }
    setSending(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
      {/* Form — 3 cols */}
      <div className="lg:col-span-3 space-y-4">
        <div className={`${bgCard} border ${borderCol} p-5 sm:p-6 rounded-lg ${shadowClass} space-y-4`}>
          <h3 className={`text-sm font-semibold ${textMain} flex items-center gap-2`}><Send size={16} className="text-primary" /> Compor notificação</h3>

          {/* Title */}
          <div>
            <label className={labelCls}>Título *</label>
            <input value={title} onChange={e => setTitle(e.target.value)} className={inputCls} placeholder="Ex: Promoção de verão!" maxLength={100} />
          </div>

          {/* Body */}
          <div>
            <label className={labelCls}>Mensagem</label>
            <textarea value={body} onChange={e => setBody(e.target.value)} rows={3} className={`${inputCls} resize-none`} placeholder="Corpo da notificação..." maxLength={300} />
            <p className={`text-[10px] mt-1 ${textSub}`}>{body.length}/300</p>
          </div>

          {/* Image Upload */}
          <div>
            <label className={labelCls}><ImageIcon size={12} /> Imagem (opcional)</label>
            {imageUrl ? (
              <div className="relative inline-block">
                <img src={imageUrl} alt="Prévia" className={`h-24 rounded-lg border ${borderCol} object-cover`} />
                <button onClick={removeImage} className="absolute -top-2 -right-2 p-1 bg-red-500 text-white rounded-full"><X size={12} /></button>
              </div>
            ) : (
              <div
                onDrop={handleDrop} onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
                onClick={() => fileRef.current?.click()}
                className={`border-2 border-dashed ${borderCol} rounded-lg p-6 text-center cursor-pointer hover:border-primary/50 transition-colors`}>
                {uploading ? <Loader2 size={24} className="animate-spin text-primary mx-auto" /> : (
                  <>
                    <Upload size={24} className={`mx-auto mb-2 ${textSub}`} />
                    <p className={`text-xs ${textSub}`}>Arraste ou clique para enviar</p>
                    <p className={`text-[10px] ${textSub} mt-1`}>JPG, PNG ou WebP • Máx 2MB</p>
                  </>
                )}
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={e => { const f = e.target.files?.[0]; if (f) handleUpload(f); e.target.value = ''; }} />
          </div>

          {/* Target URL */}
          <div>
            <label className={labelCls}>URL de destino</label>
            <input value={targetUrl} onChange={e => setTargetUrl(e.target.value)} className={inputCls} placeholder="/#/site" />
          </div>
        </div>

        {/* Segmentation */}
        <div className={`${bgCard} border ${borderCol} p-5 sm:p-6 rounded-lg ${shadowClass} space-y-4`}>
          <h3 className={`text-sm font-semibold ${textMain} flex items-center gap-2`}><Filter size={16} className="text-primary" /> Segmentação</h3>
          <div className="flex flex-wrap gap-2 rounded-full border border-border bg-muted/20 p-1">
            {([
              ['all', 'Todos', Users],
              ['filter', 'Filtro avançado', Filter],
              ['individual', 'Cliente específico', User],
              ['technicians', 'T�cnicos', PenTool],
              ['attendants', 'Atendentes', UserCheck],
            ] as const).map(([mode, label, Icon]) => (
              <button key={mode} onClick={() => setSendMode(mode)}
                className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
                  sendMode === mode ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}>
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          {sendMode === 'filter' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Gênero</label>
                <CustomDropdown
                  value={filterGender}
                  onChange={setFilterGender}
                  options={GENDER_OPTIONS}
                />
              </div>
              <div>
                <label className={labelCls}>Visitas mínimas</label>
                <input type="number" value={filterMinVisits} onChange={e => setFilterMinVisits(e.target.value)} className={inputCls} placeholder="0" min="0" />
              </div>
            </div>
          )}

          {sendMode === 'individual' && (
            <div className="relative">
              <label className={labelCls}>Buscar cliente</label>
              <input value={clientSearch} onChange={e => { setClientSearch(e.target.value); setSelectedClientId(''); }}
                className={inputCls} placeholder="Digite o nome do cliente..." />
              {filteredClientsList.length > 0 && !selectedClientId && (
                <div className={`absolute z-10 w-full mt-1 ${bgCard} border ${borderCol} rounded-lg shadow-lg max-h-48 overflow-y-auto`}>
                  {filteredClientsList.map(c => (
                    <button key={c.id} onClick={() => { setSelectedClientId(c.id); setClientSearch(c.name || c.id); }}
                      className={`w-full text-left px-3 py-2 text-sm ${textMain} hover:bg-primary/10 transition-colors flex items-center gap-2`}>
                      <User size={14} className={textSub} /> {c.name || c.id}
                    </button>
                  ))}
                </div>
              )}
              {selectedClientId && <p className="text-xs text-emerald-500 mt-1 flex items-center gap-1">✓ Cliente selecionado</p>}
            </div>
          )}

          {(sendMode === 'technicians' || sendMode === 'attendants') && (
            <p className={`rounded-lg border ${borderCol} bg-muted/20 px-3 py-2 text-xs ${textSub}`}>
              {sendMode === 'technicians'
                ? `${barbersCount} tatuador(es) ativo(s) podem receber este envio, desde que tenham ativado notificações no app profissional.`
                : `${attendantsCount} atendente(s) ativo(s) podem receber este envio, desde que tenham ativado notificações no app profissional.`}
            </p>
          )}
        </div>

        {/* Schedule */}
        <div className={`${bgCard} border ${borderCol} p-5 sm:p-6 rounded-lg ${shadowClass} space-y-4`}>
          <h3 className={`text-sm font-semibold ${textMain}`}>Modo de envio</h3>
          <div className="flex flex-wrap gap-2 rounded-full border border-border bg-muted/20 p-1">
            {([['now', 'Enviar agora'], ['scheduled', 'Agendar'], ['recurring', 'Recorrente']] as const).map(([mode, label]) => (
              <button key={mode} onClick={() => setScheduleMode(mode)}
                className={`flex h-8 items-center rounded-full px-3 text-xs font-semibold transition-colors ${
                  scheduleMode === mode ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}>
                {label}
              </button>
            ))}
          </div>

          {scheduleMode === 'scheduled' && (
            <div>
              <label className={labelCls}>Data e hora</label>
              <input type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} className={inputCls} />
            </div>
          )}

          {scheduleMode === 'recurring' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Frequência</label>
                <CustomDropdown
                  value={recType}
                  onChange={value => setRecType(value as 'weekly' | 'monthly')}
                  options={[
                    { value: 'weekly', label: 'Semanal' },
                    { value: 'monthly', label: 'Mensal' },
                  ]}
                />
              </div>
              <div>
                <label className={labelCls}>{recType === 'weekly' ? 'Dia da semana' : 'Dia do mês'}</label>
                <CustomDropdown
                  value={recDay}
                  onChange={setRecDay}
                  options={recType === 'weekly'
                    ? DAYS_WEEK.map((day, index) => ({ value: String(index), label: day }))
                    : Array.from({ length: 28 }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))}
                />
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button onClick={handleSend} disabled={sending || !title.trim()}
              className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-full text-sm font-semibold transition-colors ${
                title.trim() ? 'bg-primary text-white hover:bg-primary/90' : 'bg-muted text-muted-foreground cursor-not-allowed'}`}>
              {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              {scheduleMode === 'now' ? 'Enviar agora' : scheduleMode === 'scheduled' ? 'Agendar' : 'Criar recorrência'}
            </button>
            <button onClick={sendTestNotification} title="Prévia no navegador"
              className={`flex h-10 w-10 items-center justify-center rounded-full border ${borderCol} ${textSub} hover:text-primary hover:border-primary/50 transition-colors`}>
              <Eye size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Preview */}
      <div className="lg:col-span-2">
        <div className="sticky top-4">
          <h3 className={`text-sm font-semibold ${textMain} mb-3 flex items-center gap-2`}><Smartphone size={16} className="text-primary" /> Prévia</h3>
          <div className={`bg-card rounded-lg p-4 border ${borderCol} ${shadowClass} space-y-2`}>
            <div className="flex items-center gap-3">
              <img
                src={PUBLIC_SITE_FAVICON_URL}
                alt=""
                className="h-8 w-8 shrink-0 rounded-md object-cover"
                onError={(event) => {
                  event.currentTarget.src = '/admin-login-logo.svg';
                }}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-3">
                  <p className={`min-w-0 flex-1 truncate text-sm font-bold ${textMain}`}>{title || 'Título da notificação'}</p>
                  <span className={`shrink-0 text-[10px] ${textSub}`}>agora</span>
                </div>
                <p className={`text-xs ${textSub} mt-0.5 line-clamp-3`}>{body || 'Corpo da mensagem aparecerá aqui...'}</p>
              </div>
            </div>
            {imageUrl && (
              <img src={imageUrl} alt="Prévia" className="w-full h-32 object-cover rounded-lg mt-2" />
            )}
          </div>
          {/* Info */}
          <div className={`mt-3 p-3 rounded-lg border ${borderCol} bg-muted/20`}>
            <p className={`text-[10px] ${textSub}`}>
              <strong>Modo:</strong> {SEND_MODE_LABELS[sendMode]} •
              <strong> Envio:</strong> {scheduleMode === 'now' ? 'Imediato' : scheduleMode === 'scheduled' ? 'Agendado' : 'Recorrente'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
