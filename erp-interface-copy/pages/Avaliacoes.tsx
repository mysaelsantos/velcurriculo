import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Eye,
  Filter,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Search,
  Shield,
  Sparkles,
  Star,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/Toast';
import { ReviewsTab } from '../components/team/ReviewsTab';
import { IndicatorsTab } from '../components/team/IndicatorsTab';
import { useAppData } from '../hooks/useAppData';
import { useFilteredData } from '../hooks/useFilteredData';
import { usePermissions } from '../hooks/usePermissions';
import { deletePerformanceReview, savePerformanceReview } from '../lib/dataService';
import type { PerformanceCriterion, PerformanceReview, TeamMember } from '../types';

type ReviewDirection = PerformanceReview['direction'];
type ReviewType = PerformanceReview['type'];
type PageTab = 'dashboard' | 'members' | 'history';
type PeriodFilter = 'all' | 'current' | 'previous' | 'quarter';
type MemberModalTab = 'overview' | 'indicators' | 'reviews' | 'feedback360';

interface AvaliacoesProps {
  members: TeamMember[];
  currentUser: TeamMember | null;
  [key: string]: unknown;
}

type WeightedCriterion = PerformanceCriterion & { weight: number };

const directions: ReviewDirection[] = ['self', 'manager', 'peer', 'upward'];

const roleLabels: Record<TeamMember['role'], string> = {
  Admin: 'Administrador',
  Manager: 'Gerente',
  'Sales Executive': 'Vendas',
  Support: 'Suporte',
  Technician: 'T\u00e9cnico',
  Attendant: 'Atendente',
};

const CRITERIA_BY_ROLE: Record<string, { id: string; name: string; weight: number }[]> = {
  default: [
    { id: 'quality', name: 'Qualidade do trabalho', weight: 1.2 },
    { id: 'punctuality', name: 'Pontualidade', weight: 1 },
    { id: 'communication', name: 'Comunicação', weight: 1 },
    { id: 'teamwork', name: 'Trabalho em equipe', weight: 1.1 },
    { id: 'initiative', name: 'Proatividade', weight: 1 },
  ],
  Technician: [
    { id: 'service_quality', name: 'Qualidade do atendimento', weight: 1.4 },
    { id: 'schedule', name: 'Pontualidade e agenda', weight: 1.2 },
    { id: 'client_experience', name: 'Experiência do cliente', weight: 1.3 },
    { id: 'sales', name: 'Venda consultiva', weight: 1 },
    { id: 'teamwork', name: 'Colaboração com a equipe', weight: 1 },
  ],
  Attendant: [
    { id: 'reception', name: 'Recepção e acolhimento', weight: 1.4 },
    { id: 'organization', name: 'Organização da operação', weight: 1.2 },
    { id: 'communication', name: 'Comunicação com clientes', weight: 1.2 },
    { id: 'follow_up', name: 'Acompanhamento de agenda', weight: 1 },
    { id: 'teamwork', name: 'Trabalho em equipe', weight: 1 },
  ],
  'Sales Executive': [
    { id: 'goals', name: 'Cumprimento de metas', weight: 1.5 },
    { id: 'relationship', name: 'Relacionamento com cliente', weight: 1.3 },
    { id: 'negotiation', name: 'Negociação', weight: 1.2 },
    { id: 'prospecting', name: 'Prospecção', weight: 1 },
    { id: 'product_knowledge', name: 'Conhecimento do produto', weight: 1 },
  ],
  Manager: [
    { id: 'leadership', name: 'Liderança', weight: 1.5 },
    { id: 'decision', name: 'Tomada de decisão', weight: 1.3 },
    { id: 'team_development', name: 'Desenvolvimento da equipe', weight: 1.2 },
    { id: 'conflict', name: 'Gestão de conflitos', weight: 1.1 },
    { id: 'planning', name: 'Planejamento operacional', weight: 1 },
  ],
};

const DIRECTION_CONFIG: Record<ReviewDirection, { label: string; shortLabel: string; icon: React.ElementType; className: string }> = {
  self: { label: 'Autoavaliação', shortLabel: 'Auto', icon: UserCheck, className: 'text-violet-400' },
  manager: { label: 'Avaliação do gestor', shortLabel: 'Gestor', icon: TrendingUp, className: 'text-blue-400' },
  peer: { label: 'Avaliação por pares', shortLabel: 'Pares', icon: Users, className: 'text-emerald-400' },
  upward: { label: 'Avaliação ascendente', shortLabel: 'Ascendente', icon: ArrowUpRight, className: 'text-amber-400' },
};

const REVIEW_TYPE_LABELS: Record<ReviewType, string> = {
  monthly: 'Mensal',
  quarterly: 'Trimestral',
  annual: 'Anual',
};

const inputCls = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
const labelCls = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const footerPrimaryBtn = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const footerSecondaryBtn = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted';

const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

const currentMonth = () => monthKey(new Date());

const previousMonth = () => {
  const date = new Date();
  date.setMonth(date.getMonth() - 1);
  return monthKey(date);
};

const compactCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', compactDisplay: 'short', style: 'currency', currency: 'BRL' }).format(value || 0);

const formatDate = (value?: string) => {
  if (!value) return 'Sem data';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Sem data' : date.toLocaleDateString('pt-BR');
};

const formatPeriod = (period?: string) => {
  if (!period) return 'Sem período';
  const [year, month] = period.split('-');
  if (!year || !month) return period;
  return new Date(Number(year), Number(month) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};

const getInitials = (name?: string) =>
  String(name || '?').split(' ').filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';

const getMemberKeys = (member?: TeamMember | null) =>
  [member?.id, member?.teamMemberId].filter(Boolean) as string[];

const reviewBelongsToMember = (review: PerformanceReview, member?: TeamMember | null) =>
  [review.employeeId, (review as PerformanceReview & { teamMemberId?: string }).teamMemberId]
    .filter(Boolean)
    .some(key => getMemberKeys(member).includes(String(key)));

const scoreTone = (score: number) => {
  if (score >= 4.5) return 'border-emerald-500/25 bg-emerald-500/15 text-emerald-400';
  if (score >= 3.5) return 'border-lime-500/25 bg-lime-500/15 text-lime-400';
  if (score >= 2.5) return 'border-amber-500/25 bg-amber-500/15 text-amber-400';
  return 'border-red-500/25 bg-red-500/15 text-red-400';
};

const scoreLabel = (score: number) => {
  if (score >= 4.5) return 'Excepcional';
  if (score >= 3.5) return 'Acima do esperado';
  if (score >= 2.5) return 'Em acompanhamento';
  return 'Atenção imediata';
};

const calculateWeightedScore = (criteria: WeightedCriterion[]) => {
  const totalWeight = criteria.reduce((sum, item) => sum + item.weight, 0);
  const weightedSum = criteria.reduce((sum, item) => sum + item.score * item.weight, 0);
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
};

const createCriteriaForMember = (member?: TeamMember | null): WeightedCriterion[] => {
  const base = CRITERIA_BY_ROLE[member?.role || ''] || CRITERIA_BY_ROLE.default;
  return base.map(item => ({ ...item, score: 3 as const }));
};

const isReviewInPeriod = (review: PerformanceReview, periodFilter: PeriodFilter) => {
  if (periodFilter === 'all') return true;
  if (periodFilter === 'current') return review.period === currentMonth();
  if (periodFilter === 'previous') return review.period === previousMonth();
  const date = new Date(`${review.period || '2000-01'}-01T00:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  const limit = new Date();
  limit.setMonth(limit.getMonth() - 3);
  return date >= new Date(limit.getFullYear(), limit.getMonth(), 1);
};

export const Avaliacoes: React.FC<AvaliacoesProps> = ({ currentUser }) => {
  const {
    reviews,
    refresh,
    loading,
    permissions: contextPermissions,
    clientReviews,
    subscriptions,
  } = useAppData();
  const {
    filteredMembers: members,
    filteredClients: clients,
    filteredComandas: comandas,
  } = useFilteredData();
  const confirm = useConfirm();
  const toast = useToast();
  const { canCreate, canDelete, isAdminOrManager } = usePermissions(currentUser, contextPermissions);

  const [activeTab, setActiveTab] = useState<PageTab>('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState('all');
  const [directionFilter, setDirectionFilter] = useState<ReviewDirection | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<ReviewType | 'all'>('all');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('current');
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [reviewDirection, setReviewDirection] = useState<ReviewDirection>('manager');
  const [reviewType, setReviewType] = useState<ReviewType>('monthly');
  const [period, setPeriod] = useState(currentMonth());
  const [criteria, setCriteria] = useState<WeightedCriterion[]>([]);
  const [positives, setPositives] = useState('');
  const [improvements, setImprovements] = useState('');
  const [goals, setGoals] = useState('');
  const [saving, setSaving] = useState(false);
  const [detailReview, setDetailReview] = useState<PerformanceReview | null>(null);
  const [memberDetails, setMemberDetails] = useState<TeamMember | null>(null);
  const [memberModalTab, setMemberModalTab] = useState<MemberModalTab>('overview');

  const canCreateReview = canCreate('/avaliacoes');
  const canDeleteReview = canDelete('/avaliacoes');
  const viewAllData = isAdminOrManager;
  const currentUserId = currentUser?.id || '';
  const currentUserEmail = currentUser?.email || '';

  const currentMember = useMemo(() => {
    if (!currentUser) return null;
    return members.find(member => member.id === currentUserId)
      || members.find(member => currentUserEmail && member.email === currentUserEmail)
      || null;
  }, [currentUser, currentUserEmail, currentUserId, members]);

  const visibleMembers = useMemo(() => {
    if (viewAllData) return members;
    if (currentMember) return members.filter(member => member.id === currentMember.id);
    return members.filter(member => member.id === currentUserId);
  }, [currentMember, currentUserId, members, viewAllData]);

  const scopedReviews = useMemo(() => {
    if (viewAllData) return reviews;
    return reviews.filter(review => reviewBelongsToMember(review, currentMember || currentUser));
  }, [currentMember, currentUser, reviews, viewAllData]);

  const memberOptions = useMemo(() => [
    { value: 'all', label: 'Todos os membros' },
    ...visibleMembers.map(member => ({
      value: member.id,
      label: member.name,
      icon: <User className="h-3 w-3" />,
    })),
  ], [visibleMembers]);

  const filteredReviews = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return scopedReviews
      .filter(review => {
        const member = members.find(item => reviewBelongsToMember(review, item));
        const reviewer = members.find(item => item.id === review.reviewerId);
        if (memberFilter !== 'all') {
          const selected = members.find(item => item.id === memberFilter);
          if (!reviewBelongsToMember(review, selected)) return false;
        }
        if (directionFilter !== 'all' && review.direction !== directionFilter) return false;
        if (typeFilter !== 'all' && review.type !== typeFilter) return false;
        if (!isReviewInPeriod(review, periodFilter)) return false;
        if (query && ![member?.name, member?.email, reviewer?.name, review.period, DIRECTION_CONFIG[review.direction]?.label, REVIEW_TYPE_LABELS[review.type]]
          .some(value => String(value || '').toLowerCase().includes(query))) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [directionFilter, memberFilter, members, periodFilter, scopedReviews, searchQuery, typeFilter]);

  const getMemberReviews = (member: TeamMember) =>
    scopedReviews.filter(review => reviewBelongsToMember(review, member));

  const getMemberSummary = (member: TeamMember) => {
    const memberReviews = getMemberReviews(member);
    const summary = directions.map(direction => {
      const directionReviews = memberReviews.filter(review => review.direction === direction);
      const average = directionReviews.length
        ? directionReviews.reduce((sum, review) => sum + Number(review.overallScore || 0), 0) / directionReviews.length
        : null;
      return { direction, average, count: directionReviews.length };
    });
    const validScores = summary.filter(item => item.average !== null);
    const overall = validScores.length
      ? validScores.reduce((sum, item) => sum + Number(item.average || 0), 0) / validScores.length
      : null;
    const lastReview = [...memberReviews].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    return {
      reviews: memberReviews,
      summary,
      overall,
      lastReview,
      coverage: directions.filter(direction => memberReviews.some(review => review.direction === direction)).length,
    };
  };

  const memberRows = useMemo(() => visibleMembers.map(member => {
    const summary = getMemberSummary(member);
    const memberClientReviews = clientReviews.filter(review => review.technicianId === member.id);
    const clientAverage = memberClientReviews.length
      ? memberClientReviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / memberClientReviews.length
      : 0;
    const closedComandas = comandas.filter(comanda => comanda.technicianId === member.id && comanda.status === 'closed');
    const revenue = closedComandas.reduce((sum, comanda) => sum + Number(comanda.finalAmount || comanda.totalAmount || 0), 0);
    const activePlans = subscriptions.filter(subscription => subscription.soldBy === member.id && ['active', 'pending_payment'].includes(String(subscription.status).toLowerCase())).length;
    const alerts = [
      summary.overall !== null && summary.overall < 3 ? 'Nota 360 abaixo de 3,0' : '',
      summary.coverage < 2 ? 'Cobertura 360 incompleta' : '',
      memberClientReviews.length === 0 && member.role === 'Technician' ? 'Sem avaliações de clientes' : '',
    ].filter(Boolean);
    return { member, ...summary, clientAverage, clientReviews: memberClientReviews.length, revenue, activePlans, alerts };
  }), [clientReviews, comandas, scopedReviews, subscriptions, visibleMembers]);

  const stats = useMemo(() => {
    const currentPeriodReviews = scopedReviews.filter(review => review.period === currentMonth());
    const average = scopedReviews.length
      ? scopedReviews.reduce((sum, review) => sum + Number(review.overallScore || 0), 0) / scopedReviews.length
      : 0;
    const membersWithoutCurrentReview = visibleMembers.filter(member =>
      !currentPeriodReviews.some(review => reviewBelongsToMember(review, member))
    ).length;
    const lowScoreAlerts = scopedReviews.filter(review => Number(review.overallScore || 0) < 3).length;
    return {
      total: scopedReviews.length,
      average,
      currentPeriod: currentPeriodReviews.length,
      membersWithoutCurrentReview,
      lowScoreAlerts,
    };
  }, [scopedReviews, visibleMembers]);

  const selectedMember = useMemo(() =>
    visibleMembers.find(member => member.id === selectedMemberId) || null,
  [selectedMemberId, visibleMembers]);

  const selectedMemberSummary = memberDetails ? getMemberSummary(memberDetails) : null;

  const hasActiveFilters = Boolean(searchQuery || memberFilter !== 'all' || directionFilter !== 'all' || typeFilter !== 'all' || periodFilter !== 'current');
  const formScore = calculateWeightedScore(criteria);
  const isFormValid = Boolean(selectedMemberId && criteria.length > 0 && period);

  useEffect(() => {
    setCriteria(selectedMember ? createCriteriaForMember(selectedMember) : []);
  }, [selectedMember]);

  const openReviewModal = (member?: TeamMember) => {
    setSelectedMemberId(member?.id || '');
    setReviewDirection(isAdminOrManager ? 'manager' : 'self');
    setReviewType('monthly');
    setPeriod(currentMonth());
    setPositives('');
    setImprovements('');
    setGoals('');
    setIsReviewModalOpen(true);
  };

  const closeReviewModal = () => {
    setIsReviewModalOpen(false);
    setSelectedMemberId('');
    setCriteria([]);
    setPositives('');
    setImprovements('');
    setGoals('');
  };

  const handleScoreChange = (criterionId: string, score: 1 | 2 | 3 | 4 | 5) => {
    setCriteria(prev => prev.map(item => item.id === criterionId ? { ...item, score } : item));
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser || !selectedMember || criteria.length === 0) return;
    setSaving(true);
    const newReview: PerformanceReview & { teamMemberId?: string } = {
      id: crypto.randomUUID(),
      employeeId: selectedMember.id,
      teamMemberId: selectedMember.teamMemberId,
      reviewerId: currentUser.id,
      direction: reviewDirection,
      type: reviewType,
      period,
      criteria: criteria.map(({ id, name, score }) => ({ id, name, score })),
      overallScore: formScore,
      positives: positives.trim() || undefined,
      improvements: improvements.trim() || undefined,
      goals: goals.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    const result = await savePerformanceReview(newReview);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Não foi possível registrar a avaliação.');
      return;
    }
    await refresh();
    closeReviewModal();
    toast.success('Avaliação registrada');
  };

  const handleDelete = async (reviewId: string) => {
    const ok = await confirm({
      title: 'Excluir avaliação',
      message: 'Esta avaliação será removida do histórico do membro.',
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
    });
    if (!ok) return;
    const result = await deletePerformanceReview(reviewId);
    if (!result.success) {
      toast.error('Erro ao excluir', result.error || 'Não foi possível excluir a avaliação.');
      return;
    }
    await refresh();
    setDetailReview(null);
    toast.success('Avaliação excluída');
  };

  const clearFilters = () => {
    setSearchQuery('');
    setMemberFilter('all');
    setDirectionFilter('all');
    setTypeFilter('all');
    setPeriodFilter('current');
  };

  const renderScoreBadge = (score?: number | null, compact = false) => {
    if (score === null || score === undefined || Number.isNaN(score)) {
      return <span className="inline-flex items-center rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sem nota</span>;
    }
    return (
      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-bold ${scoreTone(score)}`}>
        <Star className="h-3 w-3 fill-current" />
        {score.toFixed(1)}
        {!compact && <span className="hidden sm:inline">{scoreLabel(score)}</span>}
      </span>
    );
  };

  const renderEmptyState = (title: string, description: string) => (
    <div className="rounded-lg border border-border bg-card p-8 text-center">
      <Star className="mx-auto h-10 w-10 text-muted-foreground" />
      <p className="mt-3 text-sm font-bold text-foreground">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      {hasActiveFilters && (
        <button type="button" onClick={clearFilters} className={`${secondaryBtn} mt-4`}>
          <X className="h-4 w-4" /> Limpar filtros
        </button>
      )}
    </div>
  );

  const renderMemberCard = (row: (typeof memberRows)[number]) => (
    <article key={row.member.id} className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <button type="button" onClick={() => { setMemberDetails(row.member); setMemberModalTab('overview'); }} className="flex min-w-0 items-center gap-3 text-left">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted/20 text-xs font-bold text-foreground">
            {row.member.image || row.member.avatar ? <img src={row.member.image || row.member.avatar} alt="" className="h-full w-full object-cover" /> : getInitials(row.member.name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-foreground">{row.member.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{roleLabels[row.member.role]} · {row.coverage}/4 perspectivas</span>
          </span>
        </button>
        {renderScoreBadge(row.overall, true)}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-border bg-muted/20 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Cliente</p>
          <p className="mt-1 text-sm font-bold text-foreground">{row.clientAverage ? row.clientAverage.toFixed(1) : 'Sem dados'}</p>
        </div>
        <div className="rounded-lg border border-border bg-muted/20 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Receita</p>
          <p className="mt-1 text-sm font-bold text-foreground">{compactCurrency(row.revenue)}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-4 gap-1">
        {row.summary.map(item => {
          const config = DIRECTION_CONFIG[item.direction];
          const Icon = config.icon;
          return (
            <div key={item.direction} className="rounded-lg border border-border bg-muted/20 p-2 text-center">
              <Icon className={`mx-auto h-3.5 w-3.5 ${config.className}`} />
              <p className="mt-1 text-[10px] font-bold text-foreground">{item.average ? item.average.toFixed(1) : '-'}</p>
            </div>
          );
        })}
      </div>
      {row.alerts.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs font-bold text-amber-400">
          {row.alerts[0]}
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={() => { setMemberDetails(row.member); setMemberModalTab('overview'); }} className={secondaryBtn}>
          <Eye className="h-4 w-4" /> Detalhes
        </button>
        {canCreateReview && (
          <button type="button" onClick={() => openReviewModal(row.member)} className={primaryBtn}>
            <Plus className="h-4 w-4" /> Avaliar
          </button>
        )}
      </div>
    </article>
  );

  const renderReviewCard = (review: PerformanceReview) => {
    const member = members.find(item => reviewBelongsToMember(review, item));
    const reviewer = members.find(item => item.id === review.reviewerId);
    const config = DIRECTION_CONFIG[review.direction] || DIRECTION_CONFIG.manager;
    const Icon = config.icon;
    return (
      <article key={review.id} className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Icon className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-foreground">{member?.name || 'Membro não encontrado'}</p>
              <p className="text-xs text-muted-foreground">Por {reviewer?.name || 'Sistema'} · {formatDate(review.createdAt)}</p>
            </div>
          </div>
          {renderScoreBadge(review.overallScore, true)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className={`rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${config.className}`}>{config.label}</span>
          <span className="rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{REVIEW_TYPE_LABELS[review.type]}</span>
          <span className="rounded-full border border-border bg-muted/20 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{formatPeriod(review.period)}</span>
        </div>
        {(review.positives || review.improvements || review.goals) && (
          <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">{review.positives || review.improvements || review.goals}</p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setDetailReview(review)} className={secondaryBtn}>
            <Eye className="h-4 w-4" /> Revisar
          </button>
          {canDeleteReview && (
            <button type="button" onClick={() => handleDelete(review.id)} className={iconBtn} aria-label="Excluir avaliação">
              <Trash2 className="h-4 w-4 text-red-500" />
            </button>
          )}
        </div>
      </article>
    );
  };

  const renderDashboard = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1.25fr_0.75fr]">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground">Cobertura 360</p>
              <p className="text-xs text-muted-foreground">Mapa das perspectivas registradas por membro.</p>
            </div>
            <BarChart3 className="h-5 w-5 text-primary" />
          </div>
          <div className="mt-4 space-y-3">
            {memberRows.slice(0, 6).map(row => (
              <button key={row.member.id} type="button" onClick={() => { setMemberDetails(row.member); setMemberModalTab('feedback360'); }} className="grid w-full gap-3 rounded-lg border border-border bg-muted/20 p-3 text-left sm:grid-cols-[minmax(180px,1fr)_1fr_110px] sm:items-center">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-foreground">{row.member.name}</span>
                  <span className="text-xs text-muted-foreground">{roleLabels[row.member.role]}</span>
                </span>
                <span className="grid grid-cols-4 gap-1">
                  {row.summary.map(item => (
                    <span key={item.direction} className={`h-2 rounded-full ${item.count ? 'bg-primary' : 'bg-muted'}`} title={DIRECTION_CONFIG[item.direction].label} />
                  ))}
                </span>
                <span className="flex justify-start sm:justify-end">{renderScoreBadge(row.overall, true)}</span>
              </button>
            ))}
            {memberRows.length === 0 && <p className="text-sm text-muted-foreground">Nenhum membro disponível para avaliação.</p>}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-foreground">Alertas inteligentes</p>
              <p className="text-xs text-muted-foreground">Prioridades para revisão da equipe.</p>
            </div>
            <Sparkles className="h-5 w-5 text-primary" />
          </div>
          <div className="mt-4 space-y-2">
            {memberRows.filter(row => row.alerts.length > 0).slice(0, 4).map(row => (
              <button key={row.member.id} type="button" onClick={() => { setMemberDetails(row.member); setMemberModalTab('overview'); }} className="w-full rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-left">
                <p className="text-xs font-bold text-foreground">{row.member.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">{row.alerts.join(' · ')}</p>
              </button>
            ))}
            {memberRows.every(row => row.alerts.length === 0) && (
              <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm text-muted-foreground">
                Nenhuma recomendação crítica para os filtros atuais.
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-foreground">Histórico recente</p>
            <p className="text-xs text-muted-foreground">Últimas avaliações registradas na unidade selecionada.</p>
          </div>
          <button type="button" onClick={() => setActiveTab('history')} className={secondaryBtn}>
            Ver histórico <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredReviews.slice(0, 4).map(renderReviewCard)}
          {filteredReviews.length === 0 && renderEmptyState('Nenhuma avaliação no período', 'Registre avaliações ou ajuste os filtros para visualizar o histórico.')}
        </div>
      </div>
    </div>
  );

  const renderMembers = () => (
    memberRows.length === 0
      ? renderEmptyState('Nenhum membro encontrado', 'Ajuste os filtros para encontrar membros avaliáveis.')
      : (
        <>
          <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
            <div className="grid grid-cols-[minmax(220px,1.4fr)_90px_repeat(4,90px)_110px_120px] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>Membro</span>
              <span>Cobertura</span>
              {directions.map(direction => <span key={direction} className="text-center">{DIRECTION_CONFIG[direction].shortLabel}</span>)}
              <span className="text-center">Média 360</span>
              <span className="text-right">Ações</span>
            </div>
            {memberRows.map(row => (
              <div key={row.member.id} className="grid grid-cols-[minmax(220px,1.4fr)_90px_repeat(4,90px)_110px_120px] items-center border-b border-border px-4 py-3 last:border-0 hover:bg-muted/20">
                <button type="button" onClick={() => { setMemberDetails(row.member); setMemberModalTab('overview'); }} className="flex min-w-0 items-center gap-3 text-left">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted/20 text-xs font-bold text-foreground">
                    {row.member.image || row.member.avatar ? <img src={row.member.image || row.member.avatar} alt="" className="h-full w-full object-cover" /> : getInitials(row.member.name)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-foreground">{row.member.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{roleLabels[row.member.role]}</span>
                  </span>
                </button>
                <span className="text-xs font-bold text-foreground">{row.coverage}/4</span>
                {row.summary.map(item => (
                  <span key={item.direction} className="flex justify-center">{renderScoreBadge(item.average, true)}</span>
                ))}
                <span className="flex justify-center">{renderScoreBadge(row.overall, true)}</span>
                <span className="flex justify-end gap-2">
                  <button type="button" onClick={() => { setMemberDetails(row.member); setMemberModalTab('overview'); }} className={iconBtn} aria-label={`Detalhes de ${row.member.name}`}>
                    <Eye className="h-4 w-4" />
                  </button>
                  {canCreateReview && (
                    <button type="button" onClick={() => openReviewModal(row.member)} className={iconBtn} aria-label={`Avaliar ${row.member.name}`}>
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 lg:hidden">{memberRows.map(renderMemberCard)}</div>
        </>
      )
  );

  const renderHistory = () => (
    filteredReviews.length === 0
      ? renderEmptyState(hasActiveFilters ? 'Nenhum resultado para os filtros' : 'Nenhuma avaliação registrada', hasActiveFilters ? 'Ajuste a busca, membro, tipo ou período para continuar.' : 'Crie a primeira avaliação para começar o ciclo 360.')
      : (
        <>
          <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
            <div className="grid grid-cols-[minmax(220px,1.4fr)_160px_120px_110px_120px] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>Membro</span>
              <span>Tipo</span>
              <span>Período</span>
              <span>Nota</span>
              <span className="text-right">Ações</span>
            </div>
            {filteredReviews.map(review => {
              const member = members.find(item => reviewBelongsToMember(review, item));
              const reviewer = members.find(item => item.id === review.reviewerId);
              const config = DIRECTION_CONFIG[review.direction] || DIRECTION_CONFIG.manager;
              const Icon = config.icon;
              return (
                <div key={review.id} className="grid grid-cols-[minmax(220px,1.4fr)_160px_120px_110px_120px] items-center border-b border-border px-4 py-3 last:border-0 hover:bg-muted/20">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-foreground">{member?.name || 'Membro não encontrado'}</span>
                      <span className="block truncate text-xs text-muted-foreground">Por {reviewer?.name || 'Sistema'} · {formatDate(review.createdAt)}</span>
                    </span>
                  </div>
                  <span className={`text-xs font-bold ${config.className}`}>{config.label}</span>
                  <span className="text-xs text-muted-foreground">{formatPeriod(review.period)}</span>
                  <span>{renderScoreBadge(review.overallScore, true)}</span>
                  <span className="flex justify-end gap-2">
                    <button type="button" onClick={() => setDetailReview(review)} className={iconBtn} aria-label="Revisar avaliação">
                      <Eye className="h-4 w-4" />
                    </button>
                    {canDeleteReview && (
                      <button type="button" onClick={() => handleDelete(review.id)} className={iconBtn} aria-label="Excluir avaliação">
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-1 gap-3 lg:hidden">{filteredReviews.map(renderReviewCard)}</div>
        </>
      )
  );

  if (!currentUser || loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-b-primary" />
      </div>
    );
  }

  const detailMember = detailReview ? members.find(item => reviewBelongsToMember(detailReview, item)) : null;
  const detailReviewer = detailReview ? members.find(item => item.id === detailReview.reviewerId) : null;

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <Modal
        open={isReviewModalOpen}
        onClose={closeReviewModal}
        title="Nova avaliação"
        description="Registre feedback 360 com critérios ponderados e plano de evolução."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Star className="h-5 w-5" /></span>}
        size="lg"
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={closeReviewModal} className={footerSecondaryBtn}>Cancelar</button>
            <button type="submit" form="review-form" disabled={!isFormValid || saving} className={footerPrimaryBtn}>
              {saving ? 'Salvando...' : 'Salvar avaliação'}
            </button>
          </div>
        }
      >
        <form id="review-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Membro avaliado</label>
              <CustomDropdown
                value={selectedMemberId}
                onChange={setSelectedMemberId}
                options={[
                  { value: '', label: 'Selecione um membro' },
                  ...(isAdminOrManager ? visibleMembers : visibleMembers.filter(member => member.id === currentMember?.id || member.id === currentUserId)).map(member => ({
                    value: member.id,
                    label: member.name,
                    icon: <User className="h-3 w-3" />,
                  })),
                ]}
                searchable
                placeholder="Selecione um membro"
              />
            </div>
            <div>
              <label className={labelCls}>Tipo de avaliação</label>
              <CustomDropdown
                value={reviewDirection}
                onChange={value => setReviewDirection(value as ReviewDirection)}
                options={Object.entries(DIRECTION_CONFIG)
                  .filter(([key]) => isAdminOrManager || key === 'self')
                  .map(([key, config]) => ({ value: key, label: config.label }))}
              />
            </div>
            <div>
              <label className={labelCls}>Período</label>
              <CustomDropdown
                value={reviewType}
                onChange={value => setReviewType(value as ReviewType)}
                options={[
                  { value: 'monthly', label: 'Mensal' },
                  { value: 'quarterly', label: 'Trimestral' },
                  { value: 'annual', label: 'Anual' },
                ]}
              />
            </div>
            <div>
              <label className={labelCls}>Mês e ano</label>
              <input type="month" value={period} onChange={event => setPeriod(event.target.value)} className={inputCls} />
            </div>
          </div>

          {selectedMember && (
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-foreground">{selectedMember.name}</p>
                  <p className="text-xs text-muted-foreground">{roleLabels[selectedMember.role]} · critérios ajustados ao cargo</p>
                </div>
                {renderScoreBadge(formScore, true)}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <p className="text-sm font-bold text-foreground">Critérios de avaliação</p>
              <p className="text-xs text-muted-foreground">Use notas de 1 a 5 para gerar a nota ponderada.</p>
            </div>
            {criteria.map(item => (
              <div key={item.id} className="rounded-lg border border-border bg-card p-3">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-foreground">{item.name}</p>
                    <p className="text-xs text-muted-foreground">Peso {item.weight.toFixed(1)}x</p>
                  </div>
                  <span className="text-sm font-bold text-primary">{item.score}</span>
                </div>
                <div className="grid grid-cols-5 gap-1 rounded-full border border-input bg-muted/20 p-1">
                  {([1, 2, 3, 4, 5] as const).map(score => (
                    <button
                      key={score}
                      type="button"
                      onClick={() => handleScoreChange(item.id, score)}
                      className={`h-9 rounded-full text-sm font-bold transition-colors ${item.score === score ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}
                      aria-label={`Nota ${score} em ${item.name}`}
                    >
                      {score}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className={labelCls}>Pontos positivos</label>
              <textarea value={positives} onChange={event => setPositives(event.target.value)} rows={3} className={`${inputCls} min-h-24 resize-none`} placeholder="O que deve ser reconhecido nesta avaliação..." />
            </div>
            <div>
              <label className={labelCls}>Pontos de melhoria</label>
              <textarea value={improvements} onChange={event => setImprovements(event.target.value)} rows={3} className={`${inputCls} min-h-24 resize-none`} placeholder="O que precisa evoluir no próximo ciclo..." />
            </div>
            <div>
              <label className={labelCls}>Metas para o próximo período</label>
              <textarea value={goals} onChange={event => setGoals(event.target.value)} rows={3} className={`${inputCls} min-h-24 resize-none`} placeholder="Metas objetivas, combinados e próximos passos..." />
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(detailReview)}
        onClose={() => setDetailReview(null)}
        title="Revisar avaliação"
        description={detailReview ? `${DIRECTION_CONFIG[detailReview.direction]?.label || 'Avaliação'} · ${formatPeriod(detailReview.period)}` : undefined}
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><ClipboardCheck className="h-5 w-5" /></span>}
        size="md"
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setDetailReview(null)} className={footerSecondaryBtn}>Fechar</button>
            {detailReview && canDeleteReview && (
              <button type="button" onClick={() => handleDelete(detailReview.id)} className="h-11 flex-1 rounded-full bg-red-500 px-4 text-sm font-bold text-white transition-colors hover:bg-red-600">
                Excluir
              </button>
            )}
          </div>
        }
      >
        {detailReview && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/20 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-foreground">{detailMember?.name || 'Membro não encontrado'}</p>
                  <p className="text-xs text-muted-foreground">Por {detailReviewer?.name || 'Sistema'} · {formatDate(detailReview.createdAt)}</p>
                </div>
                {renderScoreBadge(detailReview.overallScore)}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {detailReview.criteria.map(item => (
                <div key={item.id} className="rounded-lg border border-border bg-card p-3">
                  <p className="text-sm font-bold text-foreground">{item.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Nota {item.score}/5</p>
                </div>
              ))}
            </div>
            {[
              ['Pontos positivos', detailReview.positives, CheckCircle2],
              ['Pontos de melhoria', detailReview.improvements, TrendingDown],
              ['Metas do próximo período', detailReview.goals, Target],
            ].map(([title, content, Icon]) => (
              <div key={String(title)} className="rounded-lg border border-border bg-card p-4">
                <h4 className="flex items-center gap-2 text-sm font-bold text-foreground">{React.createElement(Icon as React.ElementType, { className: 'h-4 w-4 text-primary' })} {String(title)}</h4>
                <p className="mt-2 text-sm text-muted-foreground">{String(content || 'Não informado.')}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(memberDetails)}
        onClose={() => setMemberDetails(null)}
        title="Detalhes do membro"
        description={memberDetails ? `${memberDetails.name} · ${roleLabels[memberDetails.role]}` : undefined}
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><User className="h-5 w-5" /></span>}
        size="xl"
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row">
            <a href="#/team" className={footerSecondaryBtn}>Gerenciar em Membros</a>
            {memberDetails && canCreateReview && (
              <button type="button" onClick={() => { const member = memberDetails; setMemberDetails(null); openReviewModal(member); }} className={footerPrimaryBtn}>
                Nova avaliação
              </button>
            )}
          </div>
        }
      >
        {memberDetails && selectedMemberSummary && (
          <div className="space-y-4">
            <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
              {[
                ['overview', 'Resumo', LayoutDashboard],
                ['indicators', 'Indicadores', BarChart3],
                ['reviews', 'Clientes', MessageSquare],
                ['feedback360', '360', Star],
              ].map(([key, label, Icon]) => (
                <button key={String(key)} type="button" onClick={() => setMemberModalTab(key as MemberModalTab)} className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${memberModalTab === key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
                  {React.createElement(Icon as React.ElementType, { className: 'h-4 w-4' })} {String(label)}
                </button>
              ))}
            </div>

            {memberModalTab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: 'Média 360', value: selectedMemberSummary.overall ? selectedMemberSummary.overall.toFixed(1) : 'Sem dados', icon: Star },
                    { label: 'Cobertura', value: `${selectedMemberSummary.coverage}/4`, icon: Shield },
                    { label: 'Avaliações', value: selectedMemberSummary.reviews.length, icon: ClipboardCheck },
                    { label: 'Clientes', value: clientReviews.filter(review => review.technicianId === memberDetails.id).length, icon: MessageSquare },
                  ].map(card => (
                    <div key={card.label} className="rounded-lg border border-border bg-card p-3">
                      <card.icon className="h-4 w-4 text-primary" />
                      <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
                      <p className="text-xl font-bold text-foreground">{card.value}</p>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg border border-border bg-card p-4">
                  <p className="text-sm font-bold text-foreground">Sinais inteligentes</p>
                  <div className="mt-3 space-y-2">
                    {memberRows.find(row => row.member.id === memberDetails.id)?.alerts.length ? (
                      memberRows.find(row => row.member.id === memberDetails.id)?.alerts.map(alert => (
                        <div key={alert} className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-sm text-muted-foreground">{alert}</div>
                      ))
                    ) : (
                      <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">Nenhum alerta crítico para este membro.</div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {memberModalTab === 'indicators' && <IndicatorsTab memberId={memberDetails.id} />}
            {memberModalTab === 'reviews' && <ReviewsTab memberId={memberDetails.id} />}
            {memberModalTab === 'feedback360' && (
              <div className="space-y-3">
                {selectedMemberSummary.reviews.length === 0 ? (
                  renderEmptyState('Sem avaliação 360', 'Crie uma avaliação para iniciar o acompanhamento deste membro.')
                ) : selectedMemberSummary.reviews.map(renderReviewCard)}
              </div>
            )}
          </div>
        )}
      </Modal>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Avaliações</h1>
          <p className="text-sm text-muted-foreground">Feedback 360, indicadores e evolução da equipe.</p>
        </div>
        {canCreateReview && (
          <button type="button" onClick={() => openReviewModal()} className={primaryBtn}>
            <Plus className="h-4 w-4" /> Nova avaliação
          </button>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: 'Avaliações', value: stats.total, icon: ClipboardCheck },
          { label: 'Média geral', value: stats.average ? stats.average.toFixed(1) : 'Sem dados', icon: Star },
          { label: 'No período', value: stats.currentPeriod, icon: BarChart3 },
          { label: 'Sem avaliação', value: stats.membersWithoutCurrentReview, icon: Users },
          { label: 'Alertas', value: stats.lowScoreAlerts, icon: AlertTriangle },
        ].map(card => (
          <div key={card.label} className="rounded-lg border border-border bg-card p-3 sm:p-4">
            <card.icon className="h-4 w-4 text-primary" />
            <p className="mt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{card.label}</p>
            <p className="text-2xl font-bold text-foreground">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 rounded-lg border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className={`${inputCls} pl-9`} placeholder="Buscar por membro, avaliador, período ou tipo..." />
          </div>
          <div className="flex max-w-full gap-2 overflow-x-auto">
            <CustomDropdown value={memberFilter} onChange={setMemberFilter} options={memberOptions} className="min-w-44 [&>button]:rounded-full" searchable />
            <CustomDropdown value={directionFilter} onChange={value => setDirectionFilter(value as ReviewDirection | 'all')} className="min-w-44 [&>button]:rounded-full" options={[{ value: 'all', label: 'Todas as direções' }, ...Object.entries(DIRECTION_CONFIG).map(([key, config]) => ({ value: key, label: config.label }))]} />
            <CustomDropdown value={typeFilter} onChange={value => setTypeFilter(value as ReviewType | 'all')} className="min-w-40 [&>button]:rounded-full" options={[{ value: 'all', label: 'Todos os ciclos' }, { value: 'monthly', label: 'Mensal' }, { value: 'quarterly', label: 'Trimestral' }, { value: 'annual', label: 'Anual' }]} />
            <CustomDropdown value={periodFilter} onChange={value => setPeriodFilter(value as PeriodFilter)} className="min-w-40 [&>button]:rounded-full" options={[{ value: 'current', label: 'Mês atual' }, { value: 'previous', label: 'Mês anterior' }, { value: 'quarter', label: 'Últimos 3 meses' }, { value: 'all', label: 'Todo o histórico' }]} />
            {hasActiveFilters && (
              <button type="button" onClick={clearFilters} className={iconBtn} aria-label="Limpar filtros">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <div className="mt-3 flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {[
            ['dashboard', 'Dashboard', LayoutDashboard],
            ['members', 'Membros', Users],
            ['history', 'Histórico', Filter],
          ].map(([key, label, Icon]) => (
            <button key={String(key)} type="button" onClick={() => setActiveTab(key as PageTab)} className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${activeTab === key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
              {React.createElement(Icon as React.ElementType, { className: 'h-4 w-4' })} {String(label)}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'dashboard' && renderDashboard()}
      {activeTab === 'members' && renderMembers()}
      {activeTab === 'history' && renderHistory()}
    </div>
  );
};
