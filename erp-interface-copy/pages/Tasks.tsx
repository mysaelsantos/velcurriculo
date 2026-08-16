import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus, CheckCircle, Circle, Trash2, Calendar, Layout, CalendarDays,
  User, ShieldAlert, History, ChevronUp, ChevronDown, Search,
  ClipboardList, Users, MessageCircle, AlertTriangle, FileText, Clock, X
} from 'lucide-react';
import { PersonalTask, PersonalTaskHistoryEntry, TeamMember } from '../types';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { savePersonalTask, deletePersonalTask } from '../lib/dataService';
import { HistoryModal, taskToHistoryItem } from '../components/HistoryModal';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { CustomDropdown } from '../components/CustomDropdown';

interface TasksProps {
  tasks: PersonalTask[];
  setTasks: (valueOrFn: PersonalTask[] | ((prev: PersonalTask[]) => PersonalTask[])) => void;
  members: TeamMember[];
  currentUser: TeamMember;
}

export const Tasks: React.FC<TasksProps> = ({ tasks, setTasks, members, currentUser }) => {
  const [inputs, setInputs] = useState({ day: '', week: '', month: '' });
  const confirm = useConfirm();
  const toast = useToast();

  // Guard: prevent crash if currentUser is not loaded yet
  const userId = currentUser?.id || '';

  const textMain = 'text-foreground';

  // Admin State: Who are we creating the task for? (Independent per scope)
  const [assignees, setAssignees] = useState({
    day: userId,
    week: userId,
    month: userId
  });

  // Admin State: Filter view by user
  const [filterMemberId, setFilterMemberId] = useState<string | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [activeScope, setActiveScope] = useState<'day' | 'week' | 'month'>('day');
  const [selectedTask, setSelectedTask] = useState<PersonalTask | null>(null);

  // History toggle
  const [showHistory, setShowHistory] = useState(false);

  // Permissions
  const { permissions: contextPermissions } = useAppData();
  const { isAdmin } = usePermissions(currentUser, contextPermissions);

  // Cleanup logic on mount (Carry over logic)
  useEffect(() => {
    const today = new Date();
    const currentWeekNum = getWeekNumber(today);
    const currentMonthNum = today.getMonth();
    const currentYear = today.getFullYear();

    const cleanedTasks = tasks.filter(task => {
      if (!task.completed) return true; // Always keep incomplete tasks (carry over)

      const taskDate = new Date(task.createdAt);

      // Daily: Keep only if created Today
      if (task.scope === 'day') {
        return taskDate.toDateString() === today.toDateString();
      }

      // Weekly: Keep only if created in current ISO week
      if (task.scope === 'week') {
        return getWeekNumber(taskDate) === currentWeekNum && taskDate.getFullYear() === currentYear;
      }

      // Monthly: Keep only if created in current Month
      if (task.scope === 'month') {
        return taskDate.getMonth() === currentMonthNum && taskDate.getFullYear() === currentYear;
      }

      return true;
    });

    // Only update if there's a difference to avoid infinite loop
    if (cleanedTasks.length !== tasks.length) {
      setTasks(prev => prev.filter(task => cleanedTasks.some(cleaned => cleaned.id === task.id)));
    }
  }, []);

  function getWeekNumber(d: Date) {
    d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    var weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    return weekNo;
  }

  // Filter Tasks based on Permissions
  const visibleTasks = useMemo(() => {
    return tasks
      .filter(t => {
        if (isAdmin) {
          if (filterMemberId !== 'all' && t.assigneeId !== filterMemberId) return false;
        } else if (t.assigneeId !== userId) {
          return false;
        }

        if (statusFilter === 'pending' && t.completed) return false;
        if (statusFilter === 'completed' && !t.completed) return false;

        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          const assignee = members.find(m => m.id === t.assigneeId);
          const haystack = `${t.text} ${t.notes || ''} ${t.pendingReason || ''} ${assignee?.name || ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [tasks, isAdmin, filterMemberId, userId, statusFilter, searchQuery, members]);

  const taskStats = useMemo(() => {
    const scopedBase = isAdmin
      ? (filterMemberId === 'all' ? tasks : tasks.filter(t => t.assigneeId === filterMemberId))
      : tasks.filter(t => t.assigneeId === userId);
    const pending = scopedBase.filter(t => !t.completed).length;
    const completed = scopedBase.filter(t => t.completed).length;
    const withNotes = scopedBase.filter(t => t.notes || t.pendingReason).length;
    const byScope = {
      day: scopedBase.filter(t => t.scope === 'day' && !t.completed).length,
      week: scopedBase.filter(t => t.scope === 'week' && !t.completed).length,
      month: scopedBase.filter(t => t.scope === 'month' && !t.completed).length,
    };
    return { total: scopedBase.length, pending, completed, withNotes, byScope };
  }, [tasks, isAdmin, filterMemberId, userId]);

  const handleAddTask = async (scope: 'day' | 'week' | 'month') => {
    if (!inputs[scope].trim()) return;

    const targetUserId = isAdmin ? assignees[scope] : userId;

    const newTask: PersonalTask = {
      id: Date.now(),
      text: inputs[scope],
      scope,
      completed: false,
      createdAt: new Date().toISOString(),
      assigneeId: targetUserId
    };

    // Persistir no Supabase
    const result = await savePersonalTask(newTask);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Erro desconhecido');
      return;
    }

    setTasks(prev => [...prev, newTask]);
    setInputs(prev => ({ ...prev, [scope]: '' }));
  };

  const toggleTask = async (id: number) => {
    const task = tasks.find(t => t.id === id);
    if (!task) return;

    const updatedTask = {
      ...task,
      completed: !task.completed,
      completedAt: !task.completed ? new Date().toISOString() : undefined
    };

    // Persistir no Supabase
    await savePersonalTask(updatedTask);

    setTasks(prev => prev.map(t => t.id === id ? updatedTask : t));
  };

  const deleteTask = async (id: number) => {
    if (!isAdmin) return;
    const ok = await confirm({
      title: 'Excluir Tarefa',
      message: 'Tem certeza que deseja excluir esta tarefa?',
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar'
    });
    if (ok) {
      // Persistir no Supabase
      const result = await deletePersonalTask(id);
      if (!result.success) {
        toast.error('Erro ao excluir', result.error || 'Erro desconhecido');
        return;
      }
      setTasks(prev => prev.filter(t => t.id !== id));
      toast.success('Tarefa excluída');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent, scope: 'day' | 'week' | 'month') => {
    if (e.key === 'Enter') {
      handleAddTask(scope);
    }
  };

  const scopeMeta: Record<'day' | 'week' | 'month', { title: string; short: string; icon: React.ElementType; tone: string; description: string }> = {
    day: { title: 'Tarefas do Dia', short: 'Dia', icon: Calendar, tone: 'text-primary', description: 'Execucao imediata e pendencias de hoje.' },
    week: { title: 'Tarefas da Semana', short: 'Semana', icon: Layout, tone: 'text-blue-500', description: 'Demandas em andamento para fechar a semana.' },
    month: { title: 'Tarefas do Mes', short: 'Mes', icon: CalendarDays, tone: 'text-muted-foreground', description: 'Acoes maiores que precisam de acompanhamento.' },
  };

  const getMember = (id?: string) => members.find(m => m.id === id);
  const getInitials = (name?: string) => (name || 'U').split(' ').filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase();
  const formatDate = (iso?: string) => iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '--';

  const renderColumn = (scope: 'day' | 'week' | 'month') => {
    const meta = scopeMeta[scope];
    const scopeTasks = visibleTasks.filter(t => t.scope === scope);
    const pendingCount = scopeTasks.filter(t => !t.completed).length;
    const completedCount = scopeTasks.length - pendingCount;
    const Icon = meta.icon;

    return (
      <section className={`${activeScope === scope ? 'flex' : 'hidden'} min-h-[420px] flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card md:flex`}>
        {/* Header */}
        <div className="border-b border-border bg-muted/20 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <Icon size={16} className={`mt-0.5 shrink-0 ${meta.tone}`} />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground">{meta.title}</h3>
                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{meta.description}</p>
              </div>
            </div>
            <span className="inline-flex h-7 shrink-0 items-center rounded-full border border-border bg-card px-2 text-[10px] font-semibold text-muted-foreground">
              {pendingCount} pend.
            </span>
          </div>
        </div>

        <div className="border-b border-border p-3">
          {isAdmin && (
            <div className="flex gap-2 mb-2">
              <CustomDropdown
                value={assignees[scope]}
                onChange={v => setAssignees(prev => ({ ...prev, [scope]: v }))}
                options={[
                  { value: userId, label: 'Para Mim', icon: <User size={12} /> },
                  ...members.filter(m => m.id !== userId).map(m => ({ value: m.id, label: `Para: ${m.name}`, icon: <User size={12} /> }))
                ]}
              />
            </div>
          )}
          <div className="relative">
            <input
              type="text"
              value={inputs[scope]}
              onChange={(e) => setInputs(prev => ({ ...prev, [scope]: e.target.value }))}
              onKeyDown={(e) => handleKeyDown(e, scope)}
              placeholder="Adicionar tarefa..."
              className="h-10 w-full rounded-full border border-input bg-background pl-3 pr-11 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <button
              type="button"
              onClick={() => handleAddTask(scope)}
              disabled={!inputs[scope].trim()}
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-white transition-colors hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
              aria-label="Adicionar tarefa"
            >
              <Plus size={15} />
            </button>
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto custom-scrollbar space-y-1.5 p-2">
          {scopeTasks.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 px-4 py-10 text-center text-muted-foreground">
              <ClipboardList size={32} className="mb-2 opacity-20" />
              <p className="text-sm font-medium">Nenhuma tarefa neste periodo</p>
              <p className="mt-1 text-xs">Use o campo acima para criar uma nova tarefa.</p>
            </div>
          )}
          {scopeTasks.map(task => {
            const assignee = getMember(task.assigneeId);

            return (
              <article
                key={task.id}
                className={`group rounded-lg border p-3 transition-all ${task.completed ? 'border-border bg-muted/20 opacity-75' : 'border-border bg-card hover:border-primary/30 hover:bg-muted/20'}`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleTask(task.id)}
                    className={`mt-0.5 shrink-0 transition-colors ${task.completed ? 'text-emerald-500' : 'text-muted-foreground hover:text-primary'}`}
                    title="Marcar como concluida / pendente"
                  >
                    {task.completed ? <CheckCircle size={19} /> : <Circle size={19} />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className={`break-words text-xs font-medium leading-relaxed ${task.completed ? 'text-muted-foreground line-through' : textMain}`}>
                      {task.text}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {assignee && (
                        <span className="inline-flex h-6 min-w-0 items-center gap-1 rounded-full border border-border bg-muted/20 px-2 text-[10px] font-medium text-muted-foreground">
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[8px] font-bold text-primary">
                            {getInitials(assignee.name)}
                          </span>
                          <span className="truncate">{isAdmin && filterMemberId === 'all' ? assignee.name : 'Responsavel'}</span>
                        </span>
                      )}
                      <span className="inline-flex h-6 items-center gap-1 rounded-full bg-muted px-2 text-[10px] font-medium text-muted-foreground">
                        <Calendar size={10} /> {formatDate(task.createdAt)}
                      </span>
                      {task.completedAt && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-emerald-500/15 px-2 text-[10px] font-medium text-emerald-500">
                          <CheckCircle size={10} /> {formatDate(task.completedAt)}
                        </span>
                      )}
                      {task.pendingReason && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-amber-500/15 px-2 text-[10px] font-medium text-amber-500">
                          <AlertTriangle size={10} /> Motivo
                        </span>
                      )}
                      {task.notes && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-blue-500/15 px-2 text-[10px] font-medium text-blue-500">
                          <MessageCircle size={10} /> Obs.
                        </span>
                      )}
                    </div>

                    {(task.pendingReason || task.notes) && (
                      <div className="mt-3 space-y-2">
                        {task.pendingReason && (
                          <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                            <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-amber-500">
                              <AlertTriangle size={11} /> Motivo pendente
                            </p>
                            <p className="line-clamp-2 text-xs leading-relaxed text-foreground">{task.pendingReason}</p>
                          </div>
                        )}
                        {task.notes && (
                          <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
                            <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                              <MessageCircle size={11} /> Observacao
                            </p>
                            <p className="line-clamp-2 text-xs leading-relaxed text-foreground">{task.notes}</p>
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedTask(task)}
                      className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-[11px] font-bold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      <FileText size={12} /> Ver detalhes
                    </button>
                  </div>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => deleteTask(task.id)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-100 transition-colors hover:bg-red-500/10 hover:text-red-500 md:opacity-0 md:group-hover:opacity-100"
                      title="Excluir"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
        <div className="border-t border-border bg-muted/20 px-4 py-2 text-[10px] font-medium text-muted-foreground">
          {completedCount} concluidas nesta visualizacao
        </div>
      </section>
    );
  };

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Tarefas</h1>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "Gerencie e delegue tarefas para toda a equipe. Tarefas não concluídas acumulam."
              : "Visualize e conclua suas tarefas diárias atribuídas pela gestão."}
          </p>
          {!isAdmin && (
            <span className="mt-2 inline-flex h-7 items-center rounded-full border border-border bg-muted/20 px-3 text-[10px] font-semibold text-muted-foreground">
              Minhas Tarefas
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowHistory(!showHistory)}
          className={`flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors ${showHistory ? 'border-primary bg-primary text-white' : 'border-input bg-card text-foreground hover:bg-muted'}`}
        >
          <History size={16} />
          <span>{showHistory ? 'Ocultar' : 'Histórico'}</span>
          {showHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {!isAdmin && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-500/20 bg-blue-500/10 p-3 text-sm text-blue-500">
          <ShieldAlert size={16} />
          <span>Modo colaborador: você pode criar e concluir suas tarefas. Exclusões ficam restritas à gestão.</span>
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
          <div className="mb-2 flex items-center gap-2 text-muted-foreground">
            <ClipboardList size={16} className="text-primary" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Total</span>
          </div>
          <p className="text-2xl font-bold text-foreground">{taskStats.total}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
          <div className="mb-2 flex items-center gap-2 text-muted-foreground">
            <Circle size={16} className="text-amber-500" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Pendentes</span>
          </div>
          <p className="text-2xl font-bold text-amber-500">{taskStats.pending}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
          <div className="mb-2 flex items-center gap-2 text-muted-foreground">
            <CheckCircle size={16} className="text-emerald-500" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Concluidas</span>
          </div>
          <p className="text-2xl font-bold text-emerald-500">{taskStats.completed}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-3 sm:p-4">
          <div className="mb-2 flex items-center gap-2 text-muted-foreground">
            <MessageCircle size={16} className="text-blue-500" />
            <span className="text-[10px] font-bold uppercase tracking-wider">Com Obs.</span>
          </div>
          <p className="text-2xl font-bold text-foreground">{taskStats.withNotes}</p>
        </div>
      </div>

      <div className="mb-4 rounded-lg border border-border bg-card p-3">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-end">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Buscar</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={15} />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar tarefa ou responsavel..."
                className="h-10 w-full rounded-full border border-input bg-background pl-9 pr-3 text-sm text-foreground outline-none transition-all placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {isAdmin && (
            <div className="min-w-[220px]">
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Responsavel</label>
              <CustomDropdown
                value={filterMemberId}
                onChange={setFilterMemberId}
                options={[
                  { value: 'all', label: 'Todos os Colaboradores', icon: <Users size={12} /> },
                  { value: userId, label: 'Minhas Tarefas (Admin)', icon: <User size={12} /> },
                  ...members.filter(m => m.id !== userId).map(m => ({ value: m.id, label: m.name, icon: <User size={12} /> }))
                ]}
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Status</label>
            <div className="grid h-[38px] grid-cols-3 rounded-xl border border-border bg-card p-0.5">
              {[
                { value: 'all', label: 'Todos' },
                { value: 'pending', label: 'Pend.' },
                { value: 'completed', label: 'Conc.' },
              ].map(option => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setStatusFilter(option.value as typeof statusFilter)}
                  className={`h-8 rounded-lg px-3 text-xs font-bold transition-colors ${statusFilter === option.value ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-3 rounded-lg border border-border bg-muted/20 p-1 md:hidden">
        {(['day', 'week', 'month'] as const).map(scope => (
          <button
            key={scope}
            type="button"
            onClick={() => setActiveScope(scope)}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-bold transition-colors ${activeScope === scope ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'}`}
          >
            {scopeMeta[scope].short}
            {taskStats.byScope[scope] > 0 && <span className={activeScope === scope ? 'text-white/80' : 'text-primary'}>{taskStats.byScope[scope]}</span>}
          </button>
        ))}
      </div>

      {/* History Modal */}
      <HistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        title="Histórico de Tarefas"
        items={tasks.map(taskToHistoryItem)}
        members={members}
        itemType="task"
      />

      {selectedTask && (
        <AdminTaskDetailsModal
          task={selectedTask}
          assignee={getMember(selectedTask.assigneeId)}
          onClose={() => setSelectedTask(null)}
        />
      )}

      <div className="grid flex-1 grid-cols-1 gap-4 overflow-hidden md:grid-cols-3">
        {renderColumn('day')}
        {renderColumn('week')}
        {renderColumn('month')}
      </div>
    </div>
  );
};

function normalizeAdminTaskHistory(task: PersonalTask): PersonalTaskHistoryEntry[] {
  const raw = Array.isArray(task.history) ? task.history : [];
  const custom = raw
    .filter((item: any) => item?.text && item?.createdAt)
    .map((item: any) => ({
      id: String(item.id || `${item.type}-${item.createdAt}`),
      type: item.type || 'note',
      text: String(item.text),
      createdAt: item.createdAt,
    })) as PersonalTaskHistoryEntry[];

  const system: PersonalTaskHistoryEntry[] = [
    { id: `created-${task.id}`, type: 'created', text: 'Tarefa criada.', createdAt: task.createdAt },
    ...(task.completedAt ? [{ id: `completed-${task.id}`, type: 'completed' as const, text: 'Tarefa concluida.', createdAt: task.completedAt }] : []),
  ];

  return [...custom, ...system]
    .filter((entry, index, list) => list.findIndex(item => item.type === entry.type && item.text === entry.text && item.createdAt === entry.createdAt) === index)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function AdminTaskDetailsModal({
  task,
  assignee,
  onClose,
}: {
  task: PersonalTask;
  assignee?: TeamMember;
  onClose: () => void;
}) {
  const panelBg = 'bg-card';
  const subtleBg = 'bg-muted/20';
  const border = 'border-border';
  const textSub = 'text-muted-foreground';
  const history = normalizeAdminTaskHistory(task);

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className={`max-h-[88vh] w-full max-w-2xl overflow-hidden rounded-t-2xl border ${border} ${panelBg} shadow-2xl sm:rounded-2xl`}>
        <div className={`flex items-start justify-between gap-4 border-b ${border} p-5`}>
          <div className="min-w-0">
            <p className={`text-[10px] font-bold uppercase tracking-wider ${textSub}`}>Detalhes da tarefa</p>
            <h2 className="mt-1 text-lg font-bold text-foreground">{task.text}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${task.completed ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
                {task.completed ? 'Concluida' : 'Pendente'}
              </span>
              <span className={`rounded-full border ${border} px-2.5 py-1 text-[10px] font-semibold ${textSub}`}>
                {task.scope === 'day' ? 'Dia' : task.scope === 'week' ? 'Semana' : 'Mes'}
              </span>
              {assignee && (
                <span className={`rounded-full border ${border} px-2.5 py-1 text-[10px] font-semibold ${textSub}`}>
                  {assignee.name}
                </span>
              )}
            </div>
          </div>
          <button type="button" onClick={onClose} className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${border} ${subtleBg} text-muted-foreground hover:text-foreground`}>
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[calc(88vh-104px)] overflow-y-auto custom-scrollbar p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <section className={`rounded-xl border ${border} ${subtleBg} p-4`}>
              <p className={`mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider ${textSub}`}>
                <MessageCircle size={13} /> Observacao
              </p>
              <p className="text-sm leading-relaxed text-foreground">{task.notes || 'Nenhuma observacao registrada.'}</p>
            </section>
            <section className={`rounded-xl border ${task.pendingReason ? 'border-amber-500/25 bg-amber-500/10' : border + ' ' + subtleBg} p-4`}>
              <p className={`mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider ${task.pendingReason ? 'text-amber-500' : textSub}`}>
                <AlertTriangle size={13} /> Motivo pendente
              </p>
              <p className="text-sm leading-relaxed text-foreground">{task.pendingReason || 'Nenhum motivo registrado.'}</p>
            </section>
          </div>

          <section className="mt-5">
            <p className={`mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider ${textSub}`}>
              <Clock size={13} /> Linha do tempo
            </p>
            <div className="space-y-2">
              {history.map(entry => (
                <div key={entry.id} className={`rounded-xl border ${border} ${subtleBg} p-3`}>
                  <p className="text-sm font-semibold text-foreground">{entry.text}</p>
                  <p className={`mt-1 text-[11px] ${textSub}`}>{new Date(entry.createdAt).toLocaleString('pt-BR')}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
