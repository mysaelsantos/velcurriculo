import React, { useEffect, useMemo, useState } from 'react';
import { Briefcase, CalendarClock, CheckCircle2, Clock3, DollarSign, Plus, Receipt, Save, SlidersHorizontal, UserRound, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../components/Toast';
import {
  completeTattooProjectSession,
  getTattooProjectPayments,
  getTattooProjects,
  getTattooProjectSessions,
  saveTattooProject,
  saveTattooProjectAdjustment,
  saveTattooProjectPayment,
  saveTattooProjectSession,
} from '../lib/dataService';
import { TeamMember, TattooProject, TattooProjectPayment, TattooProjectSession } from '../types';
import { BOOKING_CHANNEL_LABELS, normalizeBookingChannel } from '../lib/studioCommissionEngine';

interface ProjetosProps {
  currentUser: TeamMember;
}

type ModalMode = 'project' | 'session' | 'payment' | 'adjustment' | null;

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

const statusLabel: Record<string, string> = {
  draft: 'Rascunho',
  quoted: 'Orcado',
  approved: 'Aprovado',
  in_progress: 'Em andamento',
  paused: 'Pausado',
  completed: 'Concluido',
  cancelled: 'Cancelado',
};

const statusClass: Record<string, string> = {
  approved: 'bg-blue-500/10 text-blue-500 border-blue-500/20',
  in_progress: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
  completed: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
  paused: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20',
  cancelled: 'bg-red-500/10 text-red-500 border-red-500/20',
  draft: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20',
  quoted: 'bg-purple-500/10 text-purple-500 border-purple-500/20',
};

const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const Projetos: React.FC<ProjetosProps> = ({ currentUser }) => {
  const { clients, members, units, selectedUnitId, isUnitFiltering } = useAppData();
  const toast = useToast();
  const [projects, setProjects] = useState<TattooProject[]>([]);
  const [sessions, setSessions] = useState<TattooProjectSession[]>([]);
  const [payments, setPayments] = useState<TattooProjectPayment[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<ModalMode>(null);
  const [saving, setSaving] = useState(false);

  const [projectForm, setProjectForm] = useState({
    clientId: '',
    title: '',
    approvedAmount: '',
    signalAmount: '',
    plannedSessions: '1',
    plannedHours: '',
    primaryProfessionalId: '',
    bookingChannel: 'walk_in',
    notes: '',
  });
  const [sessionForm, setSessionForm] = useState({ professionalId: '', scheduledDate: '', startTime: '', endTime: '', plannedMinutes: '180', quotaHours: '3' });
  const [paymentForm, setPaymentForm] = useState({ amount: '', method: 'pix', status: 'received' as TattooProjectPayment['status'] });
  const [adjustmentForm, setAdjustmentForm] = useState({ deltaSessions: '0', deltaHours: '0', deltaAmount: '0', reason: '' });

  const visibleProjects = useMemo(() => {
    return isUnitFiltering && selectedUnitId ? projects.filter(project => project.unitId === selectedUnitId) : projects;
  }, [isUnitFiltering, projects, selectedUnitId]);

  const selectedProject = useMemo(() => visibleProjects.find(project => project.id === selectedId) || visibleProjects[0], [selectedId, visibleProjects]);
  const projectSessions = useMemo(() => sessions.filter(session => session.projectId === selectedProject?.id), [selectedProject?.id, sessions]);
  const projectPayments = useMemo(() => payments.filter(payment => payment.projectId === selectedProject?.id), [payments, selectedProject?.id]);

  const metrics = useMemo(() => ({
    active: visibleProjects.filter(project => !['completed', 'cancelled'].includes(project.status)).length,
    remainingSessions: visibleProjects.reduce((sum, project) => sum + Number(project.remainingSessions || 0), 0),
    remainingHours: visibleProjects.reduce((sum, project) => sum + Number(project.remainingHours || 0), 0),
    openBalance: visibleProjects.reduce((sum, project) => sum + Number(project.balanceAmount || 0), 0),
  }), [visibleProjects]);

  const loadData = async () => {
    setLoading(true);
    const [projectRows, sessionRows, paymentRows] = await Promise.all([
      getTattooProjects(),
      getTattooProjectSessions(),
      getTattooProjectPayments(),
    ]);
    setProjects(projectRows);
    setSessions(sessionRows);
    setPayments(paymentRows);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!selectedId && visibleProjects[0]) setSelectedId(visibleProjects[0].id);
  }, [selectedId, visibleProjects]);

  const resetForms = () => {
    setProjectForm({ clientId: '', title: '', approvedAmount: '', signalAmount: '', plannedSessions: '1', plannedHours: '', primaryProfessionalId: '', bookingChannel: 'walk_in', notes: '' });
    setSessionForm({ professionalId: selectedProject?.primaryProfessionalId || '', scheduledDate: '', startTime: '', endTime: '', plannedMinutes: '180', quotaHours: '3' });
    setPaymentForm({ amount: '', method: 'pix', status: 'received' });
    setAdjustmentForm({ deltaSessions: '0', deltaHours: '0', deltaAmount: '0', reason: '' });
  };

  const closeModal = () => {
    setModal(null);
    resetForms();
  };

  const saveProjectFromForm = async () => {
    const client = clients.find(item => item.id === projectForm.clientId);
    if (!client) {
      toast.error('Cliente obrigatorio', 'Selecione o cliente do projeto.');
      return;
    }
    setSaving(true);
    const professional = members.find(member => member.id === projectForm.primaryProfessionalId);
    const project: TattooProject = {
      id: newId(),
      clientId: client.id,
      clientName: client.name,
      title: projectForm.title.trim() || `Projeto de ${client.name}`,
      status: 'approved',
      unitId: selectedUnitId && selectedUnitId !== 'all' ? selectedUnitId : client.unitId,
      primaryProfessionalId: professional?.id,
      primaryProfessionalName: professional?.name,
      bookingChannel: normalizeBookingChannel(projectForm.bookingChannel),
      approvedAmount: Number(projectForm.approvedAmount) || 0,
      signalAmount: Number(projectForm.signalAmount) || 0,
      paidAmount: Number(projectForm.signalAmount) || 0,
      balanceAmount: 0,
      plannedSessions: Number(projectForm.plannedSessions) || 1,
      completedSessions: 0,
      remainingSessions: Number(projectForm.plannedSessions) || 1,
      plannedHours: Number(projectForm.plannedHours) || 0,
      completedHours: 0,
      remainingHours: Number(projectForm.plannedHours) || 0,
      notes: projectForm.notes || undefined,
      acceptedAt: new Date().toISOString(),
    };
    const result = await saveTattooProject(project);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar projeto', result.error || 'Tente novamente.');
      return;
    }
    toast.success('Projeto criado', 'A cota inicial de sessoes e horas foi registrada.');
    setSelectedId(project.id);
    closeModal();
    await loadData();
  };

  const saveSessionFromForm = async () => {
    if (!selectedProject) return;
    const professional = members.find(member => member.id === sessionForm.professionalId) || members.find(member => member.id === selectedProject.primaryProfessionalId);
    setSaving(true);
    const result = await saveTattooProjectSession({
      id: newId(),
      projectId: selectedProject.id,
      professionalId: professional?.id,
      professionalName: professional?.name,
      title: `Sessao ${projectSessions.length + 1}`,
      status: sessionForm.scheduledDate ? 'scheduled' : 'planned',
      scheduledDate: sessionForm.scheduledDate || undefined,
      startTime: sessionForm.startTime || undefined,
      endTime: sessionForm.endTime || undefined,
      plannedMinutes: Number(sessionForm.plannedMinutes) || 0,
      actualMinutes: 0,
      quotaSessions: 1,
      quotaHours: Number(sessionForm.quotaHours) || 0,
    });
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar sessao', result.error || 'Tente novamente.');
      return;
    }
    toast.success('Sessao adicionada', 'Ela ja conta para o acompanhamento do projeto.');
    closeModal();
    await loadData();
  };

  const savePaymentFromForm = async () => {
    if (!selectedProject) return;
    const amount = Number(paymentForm.amount) || 0;
    if (amount <= 0) {
      toast.error('Valor obrigatorio', 'Informe o valor recebido.');
      return;
    }
    const fiscalTrigger = selectedProject.plannedSessions <= 1 ? 'single_session_payment' : 'multi_session_completion';
    setSaving(true);
    const result = await saveTattooProjectPayment({
      id: newId(),
      projectId: selectedProject.id,
      amount,
      method: paymentForm.method,
      status: paymentForm.status,
      receivedAt: paymentForm.status === 'received' ? new Date().toISOString() : undefined,
      fiscalTrigger,
      commissionStatus: 'pending',
      bookingChannel: normalizeBookingChannel(selectedProject.bookingChannel),
    });
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao registrar pagamento', result.error || 'Tente novamente.');
      return;
    }
    toast.success('Pagamento registrado', 'Comissao de projeto sera gerada quando o pagamento estiver recebido.');
    closeModal();
    await loadData();
  };

  const saveAdjustmentFromForm = async () => {
    if (!selectedProject) return;
    setSaving(true);
    const result = await saveTattooProjectAdjustment({
      id: newId(),
      projectId: selectedProject.id,
      type: 'sessions',
      deltaSessions: Number(adjustmentForm.deltaSessions) || 0,
      deltaHours: Number(adjustmentForm.deltaHours) || 0,
      deltaAmount: Number(adjustmentForm.deltaAmount) || 0,
      reason: adjustmentForm.reason || 'Aditivo manual',
      createdBy: currentUser.id,
    });
    setSaving(false);
    if (!result.success) {
      toast.error('Erro no aditivo', result.error || 'Tente novamente.');
      return;
    }
    toast.success('Aditivo aplicado', 'A cota do projeto foi atualizada.');
    closeModal();
    await loadData();
  };

  const markSessionCompleted = async (session: TattooProjectSession) => {
    const result = await completeTattooProjectSession(session.id, session.plannedMinutes);
    if (!result.success) {
      toast.error('Erro ao concluir sessao', result.error || 'Tente novamente.');
      return;
    }
    toast.success('Sessao concluida', 'A cota de sessoes e horas foi consumida.');
    await loadData();
  };

  const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary';
  const buttonClass = 'inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors';

  return (
    <div className="space-y-5 p-4 md:p-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Projetos</h1>
          <p className="text-sm text-muted-foreground">Cotas de sessoes, horas, saldo e pagamentos dos projetos de tatuagem.</p>
        </div>
        <button onClick={() => setModal('project')} className={`${buttonClass} bg-primary text-primary-foreground hover:bg-primary/90`}>
          <Plus size={16} /> Novo projeto
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Briefcase} label="Projetos ativos" value={String(metrics.active)} />
        <Metric icon={CalendarClock} label="Sessoes restantes" value={metrics.remainingSessions.toFixed(1)} />
        <Metric icon={Clock3} label="Horas restantes" value={metrics.remainingHours.toFixed(1)} />
        <Metric icon={DollarSign} label="Saldo em aberto" value={currency.format(metrics.openBalance)} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <aside className="rounded-lg border border-border bg-card">
          <div className="border-b border-border p-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">Fila de projetos</p>
          </div>
          <div className="max-h-[620px] overflow-y-auto p-2">
            {loading && <p className="p-4 text-sm text-muted-foreground">Carregando projetos...</p>}
            {!loading && visibleProjects.length === 0 && (
              <div className="p-4 text-sm text-muted-foreground">Nenhum projeto criado nesta unidade.</div>
            )}
            {visibleProjects.map(project => (
              <button
                key={project.id}
                onClick={() => setSelectedId(project.id)}
                className={`mb-2 w-full rounded-lg border p-3 text-left transition-colors ${selectedProject?.id === project.id ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40'}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground">{project.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{project.clientName || 'Cliente'}</p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClass[project.status] || statusClass.draft}`}>
                    {statusLabel[project.status] || project.status}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <span><strong className="text-foreground">{project.remainingSessions.toFixed(1)}</strong><br />sessoes</span>
                  <span><strong className="text-foreground">{project.remainingHours.toFixed(1)}</strong><br />horas</span>
                  <span><strong className="text-foreground">{currency.format(project.balanceAmount)}</strong><br />saldo</span>
                </div>
              </button>
            ))}
          </div>
        </aside>

        <main className="min-h-[620px] rounded-lg border border-border bg-card">
          {!selectedProject ? (
            <div className="flex h-full min-h-[420px] items-center justify-center p-8 text-center text-sm text-muted-foreground">
              Crie um projeto para acompanhar sessoes, horas, pagamentos e comissao.
            </div>
          ) : (
            <div className="space-y-5 p-4">
              <div className="flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold text-foreground">{selectedProject.title}</h2>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusClass[selectedProject.status] || statusClass.draft}`}>
                      {statusLabel[selectedProject.status] || selectedProject.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
                    <span className="inline-flex items-center gap-1"><UserRound size={14} /> {selectedProject.clientName}</span>
                    <span>{selectedProject.primaryProfessionalName || 'Sem profissional principal'}</span>
                    <span>{units.find(unit => unit.id === selectedProject.unitId)?.tradeName || units.find(unit => unit.id === selectedProject.unitId)?.name || 'Unidade nao definida'}</span>
                    <span>{BOOKING_CHANNEL_LABELS[normalizeBookingChannel(selectedProject.bookingChannel)]}</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setModal('session')} className={`${buttonClass} border border-border bg-background text-foreground hover:border-primary/50`}><CalendarClock size={15} /> Sessao</button>
                  <button onClick={() => setModal('payment')} className={`${buttonClass} border border-border bg-background text-foreground hover:border-primary/50`}><Receipt size={15} /> Pagamento</button>
                  <button onClick={() => setModal('adjustment')} className={`${buttonClass} border border-border bg-background text-foreground hover:border-primary/50`}><SlidersHorizontal size={15} /> Aditivo</button>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-4">
                <Detail label="Valor aprovado" value={currency.format(selectedProject.approvedAmount)} />
                <Detail label="Sinal" value={currency.format(selectedProject.signalAmount)} />
                <Detail label="Recebido" value={currency.format(selectedProject.paidAmount)} />
                <Detail label="Saldo" value={currency.format(selectedProject.balanceAmount)} strong />
              </div>

              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="font-semibold text-foreground">Cota e sessoes</h3>
                  <span className="text-xs text-muted-foreground">{selectedProject.completedSessions.toFixed(1)} de {selectedProject.plannedSessions.toFixed(1)} sessoes</span>
                </div>
                <div className="mb-3 h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary" style={{ width: `${Math.min(100, (selectedProject.completedSessions / Math.max(1, selectedProject.plannedSessions)) * 100)}%` }} />
                </div>
                <div className="overflow-hidden rounded-lg border border-border">
                  <table className="w-full min-w-[620px] text-left text-sm">
                    <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Sessao</th>
                        <th className="px-3 py-2">Profissional</th>
                        <th className="px-3 py-2">Data</th>
                        <th className="px-3 py-2">Cota</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Acao</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projectSessions.length === 0 && (
                        <tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">Nenhuma sessao planejada.</td></tr>
                      )}
                      {projectSessions.map(session => (
                        <tr key={session.id} className="border-t border-border">
                          <td className="px-3 py-2 font-medium text-foreground">{session.title || 'Sessao'}</td>
                          <td className="px-3 py-2 text-muted-foreground">{session.professionalName || '-'}</td>
                          <td className="px-3 py-2 text-muted-foreground">{session.scheduledDate ? new Date(`${session.scheduledDate}T00:00:00`).toLocaleDateString('pt-BR') : '-'}</td>
                          <td className="px-3 py-2 text-muted-foreground">{session.quotaSessions} sessao / {session.quotaHours || (session.plannedMinutes / 60)}h</td>
                          <td className="px-3 py-2 text-muted-foreground">{session.status}</td>
                          <td className="px-3 py-2 text-right">
                            {session.status !== 'completed' && (
                              <button onClick={() => markSessionCompleted(session)} className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-primary/50">
                                <CheckCircle2 size={13} /> Concluir
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section>
                <h3 className="mb-3 font-semibold text-foreground">Pagamentos</h3>
                <div className="grid gap-2">
                  {projectPayments.length === 0 && <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground">Nenhum pagamento registrado.</p>}
                  {projectPayments.map(payment => (
                    <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
                      <span className="font-semibold text-foreground">{currency.format(payment.amount)}</span>
                      <span className="text-muted-foreground">{payment.method || 'metodo nao informado'}</span>
                      <span className="text-muted-foreground">{payment.status}</span>
                      <span className="text-muted-foreground">{payment.fiscalTrigger === 'single_session_payment' ? 'NF no pagamento' : 'NF ao concluir projeto'}</span>
                      <span className="text-muted-foreground">Comissao: {payment.commissionStatus}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-lg border border-border bg-card shadow-xl">
            <div className="flex items-center justify-between border-b border-border p-4">
              <h2 className="font-bold text-foreground">{modalTitle(modal)}</h2>
              <button onClick={closeModal} className="rounded-lg p-1 text-muted-foreground hover:bg-muted"><X size={18} /></button>
            </div>
            <div className="space-y-3 p-4">
              {modal === 'project' && (
                <>
                  <Field label="Cliente">
                    <select value={projectForm.clientId} onChange={event => setProjectForm({ ...projectForm, clientId: event.target.value })} className={inputClass}>
                      <option value="">Selecione</option>
                      {clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Titulo"><input value={projectForm.title} onChange={event => setProjectForm({ ...projectForm, title: event.target.value })} className={inputClass} placeholder="Ex: Fechamento de braco" /></Field>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Valor aprovado"><input type="number" value={projectForm.approvedAmount} onChange={event => setProjectForm({ ...projectForm, approvedAmount: event.target.value })} className={inputClass} /></Field>
                    <Field label="Sinal"><input type="number" value={projectForm.signalAmount} onChange={event => setProjectForm({ ...projectForm, signalAmount: event.target.value })} className={inputClass} /></Field>
                    <Field label="Sessoes previstas"><input type="number" value={projectForm.plannedSessions} onChange={event => setProjectForm({ ...projectForm, plannedSessions: event.target.value })} className={inputClass} /></Field>
                    <Field label="Horas previstas"><input type="number" value={projectForm.plannedHours} onChange={event => setProjectForm({ ...projectForm, plannedHours: event.target.value })} className={inputClass} /></Field>
                  </div>
                  <Field label="Profissional principal">
                    <select value={projectForm.primaryProfessionalId} onChange={event => setProjectForm({ ...projectForm, primaryProfessionalId: event.target.value })} className={inputClass}>
                      <option value="">Selecione</option>
                      {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Canal da comissão">
                    <select value={projectForm.bookingChannel} onChange={event => setProjectForm({ ...projectForm, bookingChannel: normalizeBookingChannel(event.target.value) })} className={inputClass}>
                      {Object.entries(BOOKING_CHANNEL_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </Field>
                  <Field label="Notas"><textarea value={projectForm.notes} onChange={event => setProjectForm({ ...projectForm, notes: event.target.value })} className={`${inputClass} min-h-20`} /></Field>
                </>
              )}
              {modal === 'session' && (
                <>
                  <Field label="Profissional">
                    <select value={sessionForm.professionalId} onChange={event => setSessionForm({ ...sessionForm, professionalId: event.target.value })} className={inputClass}>
                      <option value="">Usar profissional principal</option>
                      {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select>
                  </Field>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Data"><input type="date" value={sessionForm.scheduledDate} onChange={event => setSessionForm({ ...sessionForm, scheduledDate: event.target.value })} className={inputClass} /></Field>
                    <Field label="Minutos previstos"><input type="number" value={sessionForm.plannedMinutes} onChange={event => setSessionForm({ ...sessionForm, plannedMinutes: event.target.value })} className={inputClass} /></Field>
                    <Field label="Inicio"><input type="time" value={sessionForm.startTime} onChange={event => setSessionForm({ ...sessionForm, startTime: event.target.value })} className={inputClass} /></Field>
                    <Field label="Fim"><input type="time" value={sessionForm.endTime} onChange={event => setSessionForm({ ...sessionForm, endTime: event.target.value })} className={inputClass} /></Field>
                  </div>
                  <Field label="Horas que esta sessao consome"><input type="number" value={sessionForm.quotaHours} onChange={event => setSessionForm({ ...sessionForm, quotaHours: event.target.value })} className={inputClass} /></Field>
                </>
              )}
              {modal === 'payment' && (
                <>
                  <Field label="Valor recebido"><input type="number" value={paymentForm.amount} onChange={event => setPaymentForm({ ...paymentForm, amount: event.target.value })} className={inputClass} /></Field>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Metodo"><input value={paymentForm.method} onChange={event => setPaymentForm({ ...paymentForm, method: event.target.value })} className={inputClass} /></Field>
                    <Field label="Status">
                      <select value={paymentForm.status} onChange={event => setPaymentForm({ ...paymentForm, status: event.target.value as TattooProjectPayment['status'] })} className={inputClass}>
                        <option value="received">Recebido</option>
                        <option value="pending">Pendente</option>
                      </select>
                    </Field>
                  </div>
                </>
              )}
              {modal === 'adjustment' && (
                <>
                  <div className="grid gap-3 md:grid-cols-3">
                    <Field label="Sessoes extras"><input type="number" value={adjustmentForm.deltaSessions} onChange={event => setAdjustmentForm({ ...adjustmentForm, deltaSessions: event.target.value })} className={inputClass} /></Field>
                    <Field label="Horas extras"><input type="number" value={adjustmentForm.deltaHours} onChange={event => setAdjustmentForm({ ...adjustmentForm, deltaHours: event.target.value })} className={inputClass} /></Field>
                    <Field label="Valor extra"><input type="number" value={adjustmentForm.deltaAmount} onChange={event => setAdjustmentForm({ ...adjustmentForm, deltaAmount: event.target.value })} className={inputClass} /></Field>
                  </div>
                  <Field label="Motivo"><textarea value={adjustmentForm.reason} onChange={event => setAdjustmentForm({ ...adjustmentForm, reason: event.target.value })} className={`${inputClass} min-h-20`} /></Field>
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-border p-4">
              <button onClick={closeModal} className={`${buttonClass} border border-border bg-background text-foreground`}>Cancelar</button>
              <button onClick={modal === 'project' ? saveProjectFromForm : modal === 'session' ? saveSessionFromForm : modal === 'payment' ? savePaymentFromForm : saveAdjustmentFromForm} disabled={saving} className={`${buttonClass} bg-primary text-primary-foreground disabled:opacity-60`}>
                <Save size={15} /> Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function Metric({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="mb-3 inline-flex rounded-lg bg-primary/10 p-2 text-primary"><Icon size={18} /></div>
      <p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-bold text-foreground">{value}</p>
    </div>
  );
}

function Detail({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 text-sm ${strong ? 'font-bold text-primary' : 'font-semibold text-foreground'}`}>{value}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function modalTitle(mode: ModalMode) {
  if (mode === 'project') return 'Novo projeto';
  if (mode === 'session') return 'Adicionar sessao';
  if (mode === 'payment') return 'Registrar pagamento';
  if (mode === 'adjustment') return 'Aditivo de cota';
  return '';
}
