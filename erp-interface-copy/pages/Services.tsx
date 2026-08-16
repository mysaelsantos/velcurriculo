import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  Layers, Plus, Pencil, Trash2, Search, DollarSign,
  Clock, Percent, Globe, PenTool, Sparkles, Eye,
  Palette, Baby, MoreHorizontal, Upload, Tag,
  Image as ImageIcon, CalendarClock, ToggleRight,
  Store, Building, LayoutGrid, List, AlertCircle
} from 'lucide-react';
import { OperationalInsight, Service, TeamMember } from '../types';
import { CustomDropdown } from '../components/CustomDropdown';
import { useConfirm } from '../components/ConfirmModal';
import { useToast } from '../components/Toast';
import { saveService, deleteService, getServiceCommissionInsights } from '../lib/dataService';
import { uploadBase64Image, isBase64 } from '../lib/storage';
import { usePermissions } from '../hooks/usePermissions';
import { useAppData } from '../context/AppDataContext';
import { useFilteredData } from '../hooks/useFilteredData';
import { Modal } from '../components/ui/Modal';
import { Toggle } from '../components/ui/Toggle';

interface ServicesProps {
  services: Service[];
  setServices: (valueOrFn: Service[] | ((prev: Service[]) => Service[])) => void;
  currentUser: TeamMember;
}

const SERVICE_CATEGORIES: { value: string; label: string; icon: React.ElementType }[] = [
  { value: 'corte', label: 'Tattoo', icon: PenTool },
  { value: 'barba', label: 'Flash', icon: Sparkles },
  { value: 'combo', label: 'Combo', icon: Layers },
  { value: 'tratamento', label: 'Retoque', icon: Sparkles },
  { value: 'sobrancelha', label: 'Fine line', icon: Eye },
  { value: 'coloracao', label: 'Colorida', icon: Palette },
  { value: 'infantil', label: 'Autoral', icon: Baby },
  { value: 'outro', label: 'Outro', icon: MoreHorizontal },
];

const DURATION_OPTIONS = [15, 20, 30, 40, 45, 60, 75, 90, 120];

const RETURN_FORECAST_OPTIONS = [
  { value: 7, label: '7 dias' },
  { value: 15, label: '15 dias' },
  { value: 21, label: '21 dias' },
  { value: 30, label: '30 dias' },
  { value: 45, label: '45 dias' },
  { value: 60, label: '60 dias' },
  { value: 90, label: '90 dias' },
];

export const Services: React.FC<ServicesProps> = ({ services, setServices, currentUser }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const confirm = useConfirm();
  const toast = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [serviceModalSection, setServiceModalSection] = useState(0);
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const SERVICE_SECTIONS = ['Informações', 'Financeiro', 'Configurações', 'Unidades'];

  const fileInputRef = useRef<HTMLInputElement>(null);

  const { permissions: contextPermissions, units } = useAppData();
  const { selectedUnitId } = useFilteredData();
  const { canCreate, canEdit, canDelete } = usePermissions(currentUser, contextPermissions);
  const canCreateService = canCreate('/services');
  const canEditService = canEdit('/services');
  const canDeleteService = canDelete('/services');

  type ServiceForm = Omit<Service, 'id'>;
  const defaultForm: ServiceForm = {
    name: '', description: '', price: 0, cost: 0,
    type: 'One-Time', active: true, duration: 30,
    category: 'corte', commission: 0, assistantCommission: 0,
    priceVaries: false, returnForecast: 30,
    allowsOnlineBooking: true, registerAllProfessionals: true,
    bookingMode: 'direct',
    quoteSettings: {
      requireBodyPlacement: true,
      requireSizeCm: true,
      requireDescription: true,
      requireColorMode: true,
      requireReferenceImages: true,
      allowNotes: true,
    },
    image: undefined,
    unitScope: 'all' as const, allowedUnitIds: [],
  };

  const [formData, setFormData] = useState<ServiceForm>(defaultForm);
  const [serviceInsights, setServiceInsights] = useState<OperationalInsight[]>([]);

  useEffect(() => {
    let mounted = true;
    if (!isModalOpen || !editingId) {
      setServiceInsights([]);
      return;
    }
    getServiceCommissionInsights(editingId).then((rows) => {
      if (mounted) setServiceInsights(rows);
    });
    return () => {
      mounted = false;
    };
  }, [editingId, isModalOpen]);

  const filteredServices = useMemo(() =>
    services.filter(s => {
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
      }
      return true;
    }),
    [services, searchQuery, categoryFilter]
  );

  const stats = useMemo(() => ({
    total: services.length,
    active: services.filter(s => s.active).length,
    avgPrice: services.length > 0 ? services.reduce((sum, s) => sum + s.price, 0) / services.length : 0,
    onlineBookable: services.filter(s => s.allowsOnlineBooking).length,
  }), [services]);

  const isFormValid = useMemo(() =>
    formData.name.trim() !== '' && (formData.bookingMode === 'quote' || formData.price > 0),
    [formData.name, formData.price, formData.bookingMode]
  );

  const commissionImpact = useMemo(() => {
    const effectiveMetadata = serviceInsights.find(item => item.metadata?.effectiveRuleId || item.metadata?.repasse)?.metadata;
    const rate = Number(effectiveMetadata?.rate ?? formData.commission ?? 0);
    const repasse = Number(effectiveMetadata?.repasse ?? (formData.price * (rate / 100)));
    const marginAfterCommission = Number(effectiveMetadata?.marginAfterCommission ?? (formData.price - formData.cost - repasse));
    const marginPercent = formData.price > 0 ? (marginAfterCommission / formData.price) * 100 : 0;
    const alerts: Array<{ severity: 'critical' | 'warning' | 'info'; text: string }> = [];
    if (formData.price > 0 && marginAfterCommission < 0) {
      alerts.push({ severity: 'critical', text: 'A margem fica negativa depois de custo e comissão.' });
    }
    if (rate === 0) {
      alerts.push({ severity: 'info', text: 'Percentual legado zerado. O cálculo vigente vem das regras em Comissões.' });
    }
    if (rate > 60) {
      alerts.push({ severity: 'warning', text: 'Percentual legado alto. Prefira revisar as regras por canal em Comissões.' });
    }
    if (Number(formData.assistantCommission || 0) > 0) {
      alerts.push({ severity: 'warning', text: 'Comissão Assistente ainda não gera pagamento automático na folha.' });
    }
    return {
      rate,
      repasse,
      marginAfterCommission,
      marginPercent,
      alerts,
      effectiveRuleName: effectiveMetadata?.effectiveRuleName as string | undefined,
      effectiveValueMode: effectiveMetadata?.effectiveValueMode as string | undefined,
    };
  }, [formData.price, formData.cost, formData.commission, formData.assistantCommission, serviceInsights]);

  const toggleUnit = (unitId: string) => setFormData(p => ({
    ...p, allowedUnitIds: p.allowedUnitIds.includes(unitId)
      ? p.allowedUnitIds.filter(id => id !== unitId)
      : [...p.allowedUnitIds, unitId]
  }));

  const openModal = (service?: Service) => {
    if (service) {
      setEditingId(service.id);
      setFormData({
        name: service.name, description: service.description,
        price: service.price, cost: service.cost, type: service.type,
        active: service.active, duration: service.duration ?? 30,
        category: service.category || 'corte',
        commission: service.commission ?? 0,
        assistantCommission: service.assistantCommission ?? 0,
        priceVaries: service.priceVaries ?? false,
        returnForecast: service.returnForecast ?? 30,
        allowsOnlineBooking: service.allowsOnlineBooking ?? true,
        registerAllProfessionals: service.registerAllProfessionals ?? true,
        bookingMode: service.bookingMode || (service.priceVaries ? 'quote' : 'direct'),
        quoteSettings: service.quoteSettings || defaultForm.quoteSettings,
        image: service.image,
        unitScope: service.unitScope || 'all',
        allowedUnitIds: service.allowedUnitIds || [],
      });
    } else {
      setEditingId(null);
      setFormData({ ...defaultForm });
      setServiceModalSection(0);
    }
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    let imageUrl = formData.image;
    if (formData.image && isBase64(formData.image)) {
      const uploadedUrl = await uploadBase64Image(
        formData.image,
        'services',
        `${Date.now()}_${formData.name.replace(/[^a-zA-Z0-9]/g, '_')}`
      );
      if (uploadedUrl) {
        imageUrl = uploadedUrl;
      } else {
        imageUrl = undefined;
      }
    }

    const existing = editingId ? services.find(s => s.id === editingId) : null;
    const newService: Service = {
      id: editingId || crypto.randomUUID(),
      ...formData,
      image: imageUrl,
      unitId: formData.unitScope === 'all' ? undefined : (existing?.unitId || (selectedUnitId !== 'all' ? selectedUnitId : undefined)),
      unitScope: formData.unitScope,
      allowedUnitIds: formData.allowedUnitIds,
    };

    const result = await saveService(newService);
    if (!result.success) {
      toast.error('Erro ao salvar', result.error || 'Erro desconhecido');
      return;
    }

    if (editingId) {
      setServices(prev => prev.map(s => s.id === editingId ? newService : s));
      toast.success('Sessão atualizada');
    } else {
      setServices(prev => [newService, ...prev]);
      toast.success('Sessão criada');
    }
    setIsModalOpen(false);
  };

  const handleDelete = async (id: string) => {
    const ok = await confirm({
      title: 'Excluir Sessão',
      message: 'Tem certeza que deseja excluir esta sessão? Esta ação não pode ser desfeita.',
      variant: 'danger',
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar'
    });
    if (ok) {
      const result = await deleteService(id);
      if (!result.success) {
        toast.error('Erro ao excluir', result.error || 'Erro desconhecido');
        return;
      }
      setServices(prev => prev.filter(s => s.id !== id));
      toast.success('Sessão excluída');
    }
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

  const handleTriggerFileUpload = () => { fileInputRef.current?.click(); };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setFormData(prev => ({ ...prev, image: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    setFormData(prev => ({ ...prev, image: undefined }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const getCategoryInfo = (cat?: string) => SERVICE_CATEGORIES.find(c => c.value === cat) || SERVICE_CATEGORIES[7];

  const kpiCards = [
    { label: 'Total', value: stats.total.toString(), icon: Layers, color: 'text-primary', bg: 'bg-primary/15' },
    { label: 'Ativos', value: stats.active.toString(), icon: Sparkles, color: 'text-emerald-500', bg: 'bg-emerald-500/15' },
    { label: 'Preço Médio', value: formatCurrency(stats.avgPrice), icon: DollarSign, color: 'text-blue-500', bg: 'bg-blue-500/15' },
    { label: 'Agendável Online', value: stats.onlineBookable.toString(), icon: Globe, color: 'text-amber-500', bg: 'bg-amber-500/15' },
  ];

  const tabClass = (i: number) =>
    `px-3 sm:px-4 py-2 sm:py-2.5 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all border-b-2 ${
      serviceModalSection === i
        ? 'border-primary text-primary'
        : 'border-transparent text-muted-foreground hover:text-foreground'
    }`;

  // ── Footer for the modal ──
  const isLast = serviceModalSection === SERVICE_SECTIONS.length - 1;
  const sectionHeader = (icon: React.ReactNode, label: string) => (
    <div className="sm:hidden flex items-center gap-2 mb-3 pt-2 first:pt-0">
      <span className="text-primary">{icon}</span>
      <h3 className="text-sm font-semibold text-foreground">{label}</h3>
    </div>
  );

  const modalFooter = (
    <div className="w-full flex justify-between items-center">
      {/* Previous — desktop only */}
      <div className="hidden sm:block">
        {serviceModalSection > 0 && (
          <button type="button" onClick={() => setServiceModalSection(s => s - 1)}
            className="px-6 h-10 rounded-full border border-border text-sm font-medium text-foreground hover:bg-muted transition-colors">
            Anterior
          </button>
        )}
      </div>
      {/* Save button — always visible on mobile, on last tab on desktop */}
      {isLast ? (
        <button
          type="submit"
          form="service-form"
          disabled={!isFormValid}
          className={`px-8 h-10 rounded-full font-bold text-sm transition-all ${
            isFormValid
              ? 'bg-primary hover:bg-primary/90 text-white'
              : 'bg-muted-foreground/30 text-muted-foreground cursor-not-allowed shadow-none'
          }`}
        >
          {editingId ? 'Salvar Sessão' : 'Cadastrar Sessão'}
        </button>
      ) : (
        <>
          {/* Mobile: save always visible since all sections are shown */}
          <button
            type="submit"
            form="service-form"
            disabled={!isFormValid}
            className={`sm:hidden px-8 h-10 rounded-full font-bold text-sm transition-all ${
              isFormValid
                ? 'bg-primary hover:bg-primary/90 text-white'
                : 'bg-muted-foreground/30 text-muted-foreground cursor-not-allowed shadow-none'
            }`}
          >
            {editingId ? 'Salvar Sessão' : 'Cadastrar Sessão'}
          </button>
          {/* Desktop: next button */}
          <button type="button" onClick={() => setServiceModalSection(s => s + 1)}
            className="hidden sm:block px-8 h-10 rounded-full bg-primary hover:bg-primary/90 text-white font-bold text-sm transition-colors">
            Próximo
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="animate-in slide-in-from-bottom-4 duration-500 relative pb-16 md:pb-0">

      {/* ═══════════ MODAL ═══════════ */}
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingId ? 'Editar Sessão' : 'Nova Sessão'}
        icon={<PenTool className="w-5 h-5 text-primary" />}
        size="lg"
        footer={modalFooter}
      >
        {/* Section tabs — desktop only */}
        <div className="hidden sm:flex border-b border-border overflow-x-auto -mx-4 sm:-mx-6 -mt-3 sm:-mt-4 px-4 sm:px-6">
          {SERVICE_SECTIONS.map((s, i) => (
            <button key={i} type="button" onClick={() => setServiceModalSection(i)}
              className={tabClass(i)}>{s}</button>
          ))}
        </div>

        <form id="service-form" onSubmit={handleSave} autoComplete="off" className="space-y-4">

          {/* Section 0: Informações */}
          <div className={serviceModalSection === 0 ? '' : 'sm:hidden'}>
            {sectionHeader(<PenTool size={14} />, 'Informações')}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 p-3 sm:p-4 rounded-lg border bg-muted/30 border-border">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg border border-border flex items-center justify-center overflow-hidden shrink-0 bg-background">
                {formData.image ? (
                  <img src={formData.image} alt="Preview" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={32} className="text-muted-foreground" />
                )}
              </div>
              <div className="flex-1">
                <label className="block text-sm font-medium text-foreground mb-2">Imagem da Sessão</label>
                <div className="flex gap-2">
                  <input type="file" accept="image/*" ref={fileInputRef} onChange={handleFileChange} className="hidden" />
                  <button type="button" onClick={handleTriggerFileUpload}
                    className="px-3 py-2 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/50 rounded-lg text-xs font-bold transition-colors flex items-center gap-2">
                    <Upload size={14} /> Carregar Imagem
                  </button>
                  {formData.image && (
                    <button type="button" onClick={handleRemoveImage}
                      className="px-3 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 border border-red-500/50 rounded-lg text-xs font-bold transition-colors flex items-center gap-2">
                      <Trash2 size={14} /> Remover
                    </button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-2">Formatos suportados: JPG, PNG.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Nome da Sessão</label>
                <input type="text" value={formData.name}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                  placeholder="Ex: Consulta de tattoo" required />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Categoria</label>
                <CustomDropdown
                  value={formData.category}
                  onChange={v => setFormData({ ...formData, category: v })}
                  options={SERVICE_CATEGORIES.map(c => ({ value: c.value, label: c.label }))}
                />
              </div>
            </div>

            <div className="mt-4">
              <label className="text-xs text-muted-foreground mb-1 block">Descrição</label>
              <textarea value={formData.description}
                onChange={e => setFormData({ ...formData, description: e.target.value })}
                placeholder="Descreva o que está incluso, diferenciais e regras da sessão..."
                rows={3}
                className="w-full bg-background border border-input rounded-lg p-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none resize-none" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Tempo de Sessão</label>
                <CustomDropdown
                  value={String(formData.duration)}
                  onChange={v => setFormData({ ...formData, duration: parseInt(v) })}
                  options={DURATION_OPTIONS.map(d => ({ value: String(d), label: `${d} min` }))}
                  icon={<Clock size={12} />}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground mb-1 block">Previsão de Retorno</label>
                <CustomDropdown
                  value={String(formData.returnForecast ?? 30)}
                  onChange={v => setFormData({ ...formData, returnForecast: parseInt(v) })}
                  options={RETURN_FORECAST_OPTIONS.map(r => ({ value: String(r.value), label: r.label }))}
                  icon={<CalendarClock size={12} />}
                />
                <p className="text-[10px] text-muted-foreground mt-1 italic">Intervalo estimado para o cliente retornar.</p>
              </div>
            </div>
          </div>

          {/* Section 1: Financeiro */}
          <div className={serviceModalSection === 1 ? '' : 'sm:hidden'}>
            {sectionHeader(<DollarSign size={14} />, 'Financeiro')}
            <div className="p-4 rounded-lg border border-border space-y-3">
              <p className="text-xs font-semibold text-foreground uppercase flex items-center gap-1"><DollarSign size={12} /> Preço e Custo</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Preço (R$)</label>
                  <input type="number" value={formData.price}
                    onChange={e => setFormData({ ...formData, price: parseFloat(e.target.value) || 0 })}
                    className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                    required min="0" step="0.01" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Custo Operacional (R$)</label>
                  <input type="number" value={formData.cost}
                    onChange={e => setFormData({ ...formData, cost: parseFloat(e.target.value) || 0 })}
                    className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                    min="0" step="0.01" />
                </div>
              </div>
              <Toggle value={formData.priceVaries ?? false}
                onChange={v => setFormData({ ...formData, priceVaries: v })}
                label="Preço variável (depende de tamanho, técnica ou personalização)" />
            </div>

            <div className="p-4 rounded-lg border border-border space-y-3 mt-4">
              <p className="text-xs font-semibold text-foreground uppercase flex items-center gap-1"><Percent size={12} /> Comissões legadas</p>
              <p className="text-[11px] text-muted-foreground">Estes campos não entram no novo cálculo. O repasse atual é configurado em Comissões por canal do agendamento.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Comissão fallback (%) · legado</label>
                  <input type="number" value={formData.commission ?? 0}
                    onChange={e => setFormData({ ...formData, commission: parseFloat(e.target.value) || 0 })}
                    className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                    min="0" max="100" step="0.5" />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Comissão Assistente (%) · legado</label>
                  <input type="number" value={formData.assistantCommission ?? 0}
                    onChange={e => setFormData({ ...formData, assistantCommission: parseFloat(e.target.value) || 0 })}
                    className="w-full h-9 bg-background border border-input rounded-lg px-2.5 text-sm text-foreground focus:ring-1 focus:ring-primary outline-none"
                    min="0" max="100" step="0.5" />
                </div>
              </div>
            </div>

            <div className="p-5 rounded-lg border bg-muted/20 border-border space-y-3 mt-4">
              <h4 className="text-sm font-bold text-primary flex items-center gap-2">
                <DollarSign size={16} /> Prévia Financeira
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Margem</label>
                  <div className={`w-full border border-border rounded-lg py-2.5 px-3 text-sm font-bold bg-muted/30 cursor-default ${(formData.price > 0 && ((formData.price - formData.cost) / formData.price) < 0.2) ? 'text-red-500' : 'text-emerald-500'}`}>
                    {formData.price > 0 ? (((formData.price - formData.cost) / formData.price) * 100).toFixed(1) : 0}%
                  </div>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Repasse Artista</label>
                  <div className="w-full border border-border rounded-lg py-2.5 px-3 text-sm font-medium text-blue-500 bg-muted/30 cursor-default">
                    {formatCurrency(commissionImpact.repasse)}
                  </div>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Lucro Líq.</label>
                  <div className={`w-full border rounded-lg py-2.5 px-3 text-sm font-bold bg-muted/30 cursor-default ${commissionImpact.marginAfterCommission < 0 ? 'border-red-500/30 text-red-500' : 'border-primary/20 text-primary'}`}>
                    {formatCurrency(commissionImpact.marginAfterCommission)}
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background p-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-foreground flex items-center gap-2"><Sparkles size={15} /> Impacto inteligente da comissão</h4>
                    <p className="mt-1 text-xs text-muted-foreground">Prévia legada do cadastro do serviço. O cálculo vigente usa as regras por canal em Comissões.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setIsModalOpen(false); window.location.hash = '/comissoes'; }}
                    className="inline-flex h-9 items-center justify-center rounded-full border border-input bg-card px-3 text-xs font-bold text-foreground hover:bg-muted"
                  >
                    Abrir comissões
                  </button>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border border-border bg-muted/20 p-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Regra efetiva</p>
                    <p className="mt-1 text-xs font-bold text-foreground">
                      {commissionImpact.effectiveRuleName || `Fallback ${commissionImpact.rate}%`}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Repasse estimado</p>
                    <p className="mt-1 text-xs font-bold text-foreground">{formatCurrency(commissionImpact.repasse)}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/20 p-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Margem final</p>
                    <p className={`mt-1 text-xs font-bold ${commissionImpact.marginAfterCommission < 0 ? 'text-red-500' : 'text-foreground'}`}>{commissionImpact.marginPercent.toFixed(1)}%</p>
                  </div>
                </div>
                {commissionImpact.alerts.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {commissionImpact.alerts.map((alert, index) => (
                      <div key={`${alert.severity}-${index}`} className={`flex items-start gap-2 rounded-lg border p-2 text-xs ${alert.severity === 'critical' ? 'border-red-500/30 bg-red-500/10 text-red-600' : alert.severity === 'warning' ? 'border-amber-500/30 bg-amber-500/10 text-amber-600' : 'border-border bg-muted/20 text-muted-foreground'}`}>
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{alert.text}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <p className="text-[10px] text-muted-foreground italic text-center pt-1">
                Valores calculados automaticamente com base no preço, custo e comissão.
              </p>
            </div>
          </div>

          {/* Section 2: Configurações */}
          <div className={serviceModalSection === 2 ? '' : 'sm:hidden'}>
            {sectionHeader(<ToggleRight size={14} />, 'Configurações')}
            <div className="p-4 rounded-lg border border-border space-y-3">
              <Toggle value={formData.allowsOnlineBooking ?? true}
                onChange={v => setFormData({ ...formData, allowsOnlineBooking: v })}
                label="Permite agendamento online (visível para clientes)" />
              <div className="rounded-lg border border-border bg-muted/20 p-3">
                <p className="mb-2 text-xs font-semibold uppercase text-foreground">Tipo de agendamento público</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'direct' as const, label: 'Direto', desc: 'Cliente confirma horário na hora.' },
                    { key: 'quote' as const, label: 'Orçamento primeiro', desc: 'Cliente envia briefing para resposta do artista.' },
                  ].map(option => (
                    <button
                      key={option.key}
                      type="button"
                      onClick={() => setFormData(prev => ({
                        ...prev,
                        bookingMode: option.key,
                        priceVaries: option.key === 'quote' ? true : prev.priceVaries,
                      }))}
                      className={`rounded-lg border p-3 text-left transition-colors ${formData.bookingMode === option.key ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/40'}`}
                    >
                      <span className="block text-xs font-bold">{option.label}</span>
                      <span className="mt-1 block text-[10px] leading-snug">{option.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
              {formData.bookingMode === 'quote' && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3">
                  <p className="mb-2 text-xs font-semibold uppercase text-amber-600">Dados pedidos no orçamento</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[
                      ['requireBodyPlacement', 'Parte do corpo'],
                      ['requireSizeCm', 'Tamanho em cm'],
                      ['requireDescription', 'Descrição da ideia'],
                      ['requireColorMode', 'Colorida ou preto/cinza'],
                      ['requireReferenceImages', 'Imagens de referência'],
                      ['allowNotes', 'Observações adicionais'],
                    ].map(([key, label]) => (
                      <Toggle
                        key={key}
                        value={!!(formData.quoteSettings as any)?.[key]}
                        onChange={v => setFormData(prev => ({
                          ...prev,
                          quoteSettings: { ...(prev.quoteSettings || {}), [key]: v },
                        }))}
                        label={label}
                      />
                    ))}
                  </div>
                </div>
              )}
              <Toggle value={formData.registerAllProfessionals ?? true}
                onChange={v => setFormData({ ...formData, registerAllProfessionals: v })}
                label="Cadastrar para todos os profissionais automaticamente" />
              <Toggle value={formData.active}
                onChange={v => setFormData({ ...formData, active: v })}
                label="Sessão ativa (visível no catálogo e na comanda)" />
            </div>
          </div>

          {/* Section 3: Unidades */}
          <div className={serviceModalSection === 3 ? '' : 'sm:hidden'}>
            {sectionHeader(<Store size={14} />, 'Unidades')}
            <div className="p-4 rounded-lg border border-border space-y-3">
              <p className="text-xs font-semibold text-foreground uppercase flex items-center gap-1"><Store size={12} /> Escopo de Unidades</p>
              <p className="text-[11px] text-muted-foreground">Defina em quais unidades esta sessão estará disponível.</p>
              <div className="flex gap-2">
                {[
                  { key: 'all' as const, label: 'Todas as unidades' },
                  { key: 'specific' as const, label: 'Unidades específicas' },
                ].map(o => (
                  <button key={o.key} type="button" onClick={() => setFormData(p => ({ ...p, unitScope: o.key }))}
                    className={`flex-1 py-2.5 rounded-lg text-xs font-semibold transition-all border ${formData.unitScope === o.key
                      ? 'bg-primary/10 text-primary border-primary/30 ring-1 ring-primary/20'
                      : 'border-border text-muted-foreground hover:border-primary'
                    }`}>{o.label}</button>
                ))}
              </div>
            </div>
            {formData.unitScope === 'specific' && (
              <div className="p-4 rounded-lg border border-border space-y-3 mt-4">
                <p className="text-xs font-semibold text-foreground uppercase flex items-center gap-1"><Building size={12} /> Unidades Permitidas</p>
                <p className="text-[11px] text-muted-foreground">Selecione as unidades onde esta sessão pode ser oferecida.</p>
                <div className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                  {(units || []).filter((u: any) => u.status === 'active').map((u: any) => (
                    <label key={u.id} className={`flex items-center gap-3 p-2.5 rounded-lg cursor-pointer transition-all ${formData.allowedUnitIds.includes(u.id) ? 'bg-primary/5 border border-primary/20' : 'border border-border hover:border-primary/30'}`}>
                      <input type="checkbox" checked={formData.allowedUnitIds.includes(u.id)} onChange={() => toggleUnit(u.id)} className="accent-primary w-4 h-4" />
                      <span className={`text-sm ${formData.allowedUnitIds.includes(u.id) ? 'text-primary font-medium' : 'text-foreground'}`}>{u.tradeName || u.name}</span>
                      <span className="text-[10px] ml-auto text-muted-foreground">{u.city}{u.state ? ` - ${u.state}` : ''}</span>
                    </label>
                  ))}
                </div>
                {formData.allowedUnitIds.length === 0 && (
                  <p className="text-[11px] text-amber-500">Nenhuma unidade selecionada. A sessão não aparecerá para nenhuma unidade.</p>
                )}
              </div>
            )}
          </div>
        </form>
      </Modal>

      {/* ═══════════ HEADER ═══════════ */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Sessões & Projetos</h1>
          <p className="text-sm text-muted-foreground">Gerencie o catálogo de sessões oferecidas.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 md:flex-none">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
            <input type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              placeholder="Buscar sessão..."
              className="pl-10 pr-4 h-10 rounded-full border border-input bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary w-full md:w-64 text-sm" />
          </div>
          <div className="grid h-10 grid-cols-2 rounded-full border border-border bg-muted/20 p-1 w-[172px]">
            <button type="button" onClick={() => setViewMode('list')} className={`flex items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all ${viewMode === 'list' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              <List size={14} /> Lista
            </button>
            <button type="button" onClick={() => setViewMode('grid')} className={`flex items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition-all ${viewMode === 'grid' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
              <LayoutGrid size={14} /> Grade
            </button>
          </div>
          {canCreateService && (
            <button onClick={() => openModal()}
              className="px-4 h-10 bg-primary hover:bg-primary/90 text-white font-semibold rounded-full text-sm transition-colors flex items-center gap-2 whitespace-nowrap">
              <Plus size={18} /> <span className="hidden md:inline">Nova Sessão</span>
              <span className="md:hidden">Novo</span>
            </button>
          )}
        </div>
      </div>

      {/* ═══════════ KPI CARDS ═══════════ */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {kpiCards.map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={i} className="bg-card border border-border rounded-lg p-4 flex items-center gap-3">
              <div className={`p-2 rounded-lg ${s.bg} ${s.color}`}><Icon size={18} /></div>
              <div>
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="font-bold text-foreground text-sm">{s.value}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* ═══════════ CATEGORY FILTER PILLS ═══════════ */}
      <div className="mb-6">
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button onClick={() => setCategoryFilter('all')}
            className={`px-4 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors ${categoryFilter === 'all' ? 'bg-primary text-white border-primary' : 'border-border text-muted-foreground hover:border-primary/50'}`}>
            Todos
          </button>
          {SERVICE_CATEGORIES.map(c => {
            const CatIcon = c.icon;
            return (
              <button key={c.value} onClick={() => setCategoryFilter(c.value)}
                className={`px-4 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-colors flex items-center gap-1.5 ${categoryFilter === c.value ? 'bg-primary text-white border-primary' : 'border-border text-muted-foreground hover:border-primary/50'}`}>
                <CatIcon size={12} /> {c.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ═══════════ SERVICE LIST ═══════════ */}
      <div className="space-y-4">
        {viewMode === 'grid' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredServices.map(s => {
              const margin = s.price > 0 ? ((s.price - s.cost) / s.price) * 100 : 0;
              const cat = getCategoryInfo(s.category);
              const CatIcon = cat.icon;
              return (
                <article key={s.id} className="group overflow-hidden rounded-lg border border-border bg-card transition-colors hover:border-primary/40">
                  <div className="relative aspect-[4/3] overflow-hidden border-b border-border bg-muted/20">
                    {s.image ? (
                      <img src={s.image} alt={s.name} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-primary">
                        <CatIcon size={42} />
                      </div>
                    )}
                    <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card/90 px-2 py-1 text-[10px] font-bold text-foreground backdrop-blur">
                        <CatIcon size={11} /> {cat.label}
                      </span>
                      {!s.active && <span className="rounded-full border border-red-500/25 bg-red-500/15 px-2 py-1 text-[10px] font-bold text-red-500 backdrop-blur">Inativo</span>}
                    </div>
                  </div>
                  <div className="space-y-3 p-4">
                    <div>
                      <h3 className="line-clamp-1 text-sm font-bold text-foreground">{s.name}</h3>
                      <p className="mt-1 line-clamp-2 min-h-[32px] text-xs text-muted-foreground">{s.description || 'Sem descrição cadastrada.'}</p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/20 p-2">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Preço</p>
                        <p className="text-sm font-bold text-foreground">{formatCurrency(s.price)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Tempo</p>
                        <p className="text-sm font-bold text-foreground">{s.duration || 30}min</p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Margem</p>
                        <p className={`text-sm font-bold ${margin >= 50 ? 'text-emerald-500' : margin >= 20 ? 'text-amber-500' : 'text-red-500'}`}>{margin.toFixed(0)}%</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {s.allowsOnlineBooking && <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-500"><Globe size={10} /> Online</span>}
                      {s.priceVaries && <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-500">Preço variável</span>}
                    </div>
                    <div className="flex gap-2 pt-1">
                      {canEditService && (
                        <button onClick={() => openModal(s)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full border border-input text-xs font-bold text-foreground transition-colors hover:bg-muted">
                          <Pencil size={12} /> Editar
                        </button>
                      )}
                      {canDeleteService && (
                        <button onClick={() => handleDelete(s.id)} className="flex h-9 w-9 items-center justify-center rounded-full border border-red-500/25 text-red-500 transition-colors hover:bg-red-500/10">
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Mobile Cards */}
        {viewMode === 'list' && <div className="md:hidden grid grid-cols-1 gap-4">
          {filteredServices.map(s => {
            const margin = s.price > 0 ? ((s.price - s.cost) / s.price) * 100 : 0;
            const cat = getCategoryInfo(s.category);
            const CatIcon = cat.icon;
            return (
              <div key={s.id} className="bg-card border border-border p-4 rounded-lg animate-in fade-in duration-300">
                <div className="flex justify-between items-start gap-2 mb-3">
                  <div className="flex items-center gap-3">
                    {s.image ? (
                      <img src={s.image} alt={s.name} className="w-12 h-12 rounded-lg object-cover border border-border" />
                    ) : (
                      <div className="w-12 h-12 rounded-lg flex items-center justify-center border border-border bg-muted/30 text-primary">
                        <CatIcon size={20} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold text-foreground truncate">{s.name}</h3>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded text-[10px] border uppercase font-medium bg-muted/50 text-muted-foreground border-border">
                          {cat.label}
                        </span>
                        <span className="text-xs text-muted-foreground flex items-center gap-1"><Clock size={10} /> {s.duration || 30}min</span>
                      </div>
                    </div>
                  </div>
                  {!s.active && (
                    <span className="px-2 py-0.5 rounded text-[10px] bg-red-500/10 text-red-400 border border-red-500/20">Inativo</span>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-2 py-3 border-t border-b border-border">
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground block mb-1">Preço</span>
                    <span className="font-bold text-foreground text-sm">{formatCurrency(s.price)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground block mb-1">Margem</span>
                    <span className={`text-sm font-bold ${margin >= 50 ? 'text-emerald-500' : margin >= 20 ? 'text-yellow-500' : 'text-red-500'}`}>
                      {margin.toFixed(0)}%
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground block mb-1">Comissão legado</span>
                    <span className="text-sm font-medium text-blue-500">{s.commission ?? 0}%</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-muted-foreground block mb-1">Retorno</span>
                    <span className="text-sm text-muted-foreground">{s.returnForecast ?? 30}d</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-2">
                  {s.allowsOnlineBooking && (
                    <span className="text-[10px] px-2 py-0.5 rounded border flex items-center gap-1 bg-emerald-500/10 text-emerald-400 border-emerald-500/20">
                      <Globe size={10} /> Online
                    </span>
                  )}
                  {s.priceVaries && (
                    <span className="text-[10px] px-2 py-0.5 rounded border bg-amber-500/10 text-amber-400 border-amber-500/20">
                      Preço variável
                    </span>
                  )}
                </div>

                <div className="flex gap-2 pt-3">
                  {canEditService && (
                    <button onClick={() => openModal(s)}
                      className="flex-1 py-2.5 rounded-full text-xs font-bold uppercase tracking-wide border border-border text-muted-foreground hover:bg-muted hover:text-foreground transition-colors flex items-center justify-center gap-1">
                      <Pencil size={12} /> Editar
                    </button>
                  )}
                  {canDeleteService && (
                    <button onClick={() => handleDelete(s.id)}
                      className="py-2.5 px-4 rounded-full text-xs font-bold uppercase tracking-wide border border-red-500/20 text-red-500 hover:bg-red-500/10 transition-colors flex items-center justify-center gap-1">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>}

        {/* Desktop Table */}
        {viewMode === 'list' && <div className="hidden md:block bg-card border border-border rounded-lg overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-foreground uppercase font-medium text-xs">
              <tr>
                <th className="px-6 py-4">Sessão</th>
                <th className="px-6 py-4">Tempo</th>
                <th className="px-6 py-4">Preço</th>
                <th className="px-6 py-4">Margem</th>
                <th className="px-6 py-4">Comissão legado</th>
                <th className="px-6 py-4">Retorno</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredServices.map(s => {
                const margin = s.price > 0 ? ((s.price - s.cost) / s.price) * 100 : 0;
                const cat = getCategoryInfo(s.category);
                const CatIcon = cat.icon;
                return (
                  <tr key={s.id} className="hover:bg-muted/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        {s.image ? (
                          <img src={s.image} alt="" className="w-10 h-10 rounded-lg object-cover border border-border" />
                        ) : (
                          <div className="w-10 h-10 rounded-lg flex items-center justify-center border border-border bg-muted/30 text-primary">
                            <CatIcon size={18} />
                          </div>
                        )}
                        <div>
                          <span className="font-medium text-foreground">{s.name}</span>
                          <span className="text-xs text-muted-foreground block">{cat.label}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-muted-foreground">
                      <span className="flex items-center gap-1"><Clock size={12} /> {s.duration || 30}min</span>
                    </td>
                    <td className="px-6 py-4 font-medium text-foreground">
                      {formatCurrency(s.price)}
                      {s.priceVaries && <span className="text-amber-500 text-xs ml-1">~</span>}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${margin >= 50 ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' : margin >= 20 ? 'bg-yellow-500/10 text-yellow-500 border border-yellow-500/20' : 'bg-red-500/10 text-red-500 border border-red-500/20'}`}>
                        {margin.toFixed(0)}%
                      </span>
                    </td>
                    <td className="px-6 py-4 text-blue-500 font-medium">{s.commission ?? 0}%</td>
                    <td className="px-6 py-4 text-muted-foreground">{s.returnForecast ?? 30}d</td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-1.5">
                        {s.allowsOnlineBooking && (
                          <span title="Agendável Online" className="p-1 rounded bg-emerald-500/10 text-emerald-400">
                            <Globe size={12} />
                          </span>
                        )}
                        <span className={`w-2 h-2 rounded-full ${s.active ? 'bg-emerald-500' : 'bg-red-500'}`} />
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex justify-end gap-3">
                        {canEditService && (
                          <button onClick={() => openModal(s)} className="text-primary hover:text-primary/80 font-medium text-xs transition-colors">
                            Editar
                          </button>
                        )}
                        {canDeleteService && (
                          <button onClick={() => handleDelete(s.id)} className="text-red-500 hover:text-red-400 font-medium text-xs transition-colors">
                            Excluir
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
      </div>

      {/* ═══════════ EMPTY STATE ═══════════ */}
      {filteredServices.length === 0 && (
        <div className="p-8 text-center text-muted-foreground">
          <PenTool size={48} className="mx-auto mb-3 opacity-20" />
          <p>Nenhuma sessão encontrada{searchQuery ? ` para "${searchQuery}"` : ''}.</p>
        </div>
      )}
    </div>
  );
};
