import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit2,
  Key,
  Loader2,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Upload,
  Users,
} from 'lucide-react';
import { ProfessionalFiscalData, TeamMember } from '../../types';
import { saveProfessionalFiscalData } from '../../lib/dataService';
import { uploadCertificate } from '../../lib/fiscalService';
import { CustomDropdown, DropdownOption } from '../CustomDropdown';
import Modal from '../ui/Modal';

interface Props {
  technicians: TeamMember[];
  fiscalData: ProfessionalFiscalData[];
  onRefresh: () => void;
  confirm: any;
  toast: any;
}

const STATUS_FILTER_OPTIONS: DropdownOption[] = [
  { value: 'all', label: 'Todos', dot: 'bg-muted-foreground' },
  { value: 'active', label: 'Ativos', dot: 'bg-emerald-500' },
  { value: 'pending', label: 'Pendentes', dot: 'bg-amber-500' },
  { value: 'irregular', label: 'Irregulares', dot: 'bg-red-500' },
];

const TAX_REGIME_OPTIONS: DropdownOption[] = [
  { value: 'mei', label: 'MEI' },
  { value: 'simples', label: 'Simples Nacional' },
  { value: 'presumido', label: 'Lucro Presumido' },
];

const EMISSION_OPTIONS: DropdownOption[] = [
  { value: 'cnpj_proprio', label: 'CNPJ próprio' },
  { value: 'cnpj_empresa', label: 'CNPJ da empresa' },
];

const FISCAL_STATUS_OPTIONS: DropdownOption[] = [
  { value: 'active', label: 'Ativo', dot: 'bg-emerald-500' },
  { value: 'pending', label: 'Pendente', dot: 'bg-amber-500' },
  { value: 'irregular', label: 'Irregular', dot: 'bg-red-500' },
];

const inputClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:border-primary/40';

const defaultForm: Partial<ProfessionalFiscalData> = {
  cnpj: '',
  razaoSocial: '',
  nomeFantasia: '',
  taxRegime: 'mei',
  emissionVia: 'cnpj_proprio',
  municipalRegistration: '',
  stateRegistration: '',
  cnae: '',
  address: '',
  city: '',
  state: '',
  zip: '',
  certificateStatus: 'missing',
  fiscalStatus: 'pending',
  active: true,
};

export default function TabEquipe({ technicians, fiscalData, onRefresh, confirm, toast }: Props) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [formData, setFormData] = useState<Partial<ProfessionalFiscalData>>(defaultForm);
  const [saving, setSaving] = useState(false);
  const [cnpjLoading, setCnpjLoading] = useState(false);
  const [cnpjStatus, setCnpjStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const initialFormRef = useRef('');
  const lastLookedUpCnpj = useRef('');

  const isDirty = useMemo(() => JSON.stringify(formData) !== initialFormRef.current, [formData]);
  const canSave = !!(formData.cnpj && formData.razaoSocial && formData.city && formData.taxRegime) && isDirty;

  const summary = useMemo(() => {
    const configured = fiscalData.filter(item => item.fiscalStatus === 'active').length;
    const pending = technicians.length - configured;
    const certificates = fiscalData.filter(item => item.certificateStatus === 'valid').length;
    return { configured, pending: Math.max(pending, 0), certificates };
  }, [technicians, fiscalData]);

  const filteredTechnicians = useMemo(() => {
    const query = search.trim().toLowerCase();
    return technicians.filter(technician => {
      const data = fiscalData.find(item => item.memberId === technician.id);
      const status = data?.fiscalStatus || 'pending';
      if (statusFilter !== 'all' && statusFilter !== status) return false;
      if (query && !technician.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [technicians, fiscalData, search, statusFilter]);

  const openModal = (technician: TeamMember) => {
    const existing = fiscalData.find(item => item.memberId === technician.id);
    const next = existing ? { ...existing } : { ...defaultForm, memberId: technician.id };
    setEditingMember(technician);
    setFormData(next);
    initialFormRef.current = JSON.stringify(next);
    lastLookedUpCnpj.current = '';
    setCnpjStatus('idle');
  };

  const closeModal = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: 'Descartar alterações?',
        message: 'Você tem dados preenchidos. Se fechar, perderá o progresso.',
      });
      if (!ok) return;
    }
    setEditingMember(null);
  };

  const formatCnpjInput = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
    if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
    if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  };

  const lookupCnpj = async (cnpjRaw: string) => {
    const cnpjDigits = cnpjRaw.replace(/\D/g, '');
    if (cnpjDigits.length !== 14 || cnpjDigits === lastLookedUpCnpj.current) return;
    lastLookedUpCnpj.current = cnpjDigits;
    setCnpjLoading(true);
    setCnpjStatus('idle');
    try {
      const res = await fetch(`https://open.cnpja.com/office/${cnpjDigits}`);
      if (!res.ok) throw new Error('Erro ao consultar CNPJ');
      const data = await res.json();
      const addr = data.address;
      const street = addr?.street ? `${addr.street}${addr.number ? `, ${addr.number}` : ''}` : '';
      const district = addr?.district || '';
      setFormData(prev => ({
        ...prev,
        razaoSocial: data.company?.name || prev.razaoSocial,
        nomeFantasia: data.alias || data.company?.name || prev.nomeFantasia,
        address: [street, district].filter(Boolean).join(' - ') || prev.address,
        city: addr?.city || prev.city,
        state: addr?.state || prev.state,
        zip: addr?.zip ? addr.zip.replace(/(\d{5})(\d{3})/, '$1-$2') : prev.zip,
      }));
      setCnpjStatus('success');
      toast.success('CNPJ localizado', 'Dados fiscais preenchidos automaticamente.');
    } catch {
      setCnpjStatus('error');
    } finally {
      setCnpjLoading(false);
    }
  };

  const handleCnpjChange = (value: string) => {
    const formatted = formatCnpjInput(value);
    setFormData(prev => ({ ...prev, cnpj: formatted }));
    setCnpjStatus('idle');
    if (formatted.replace(/\D/g, '').length === 14) lookupCnpj(formatted);
  };

  const handleCertUpload = async (file: File) => {
    if (!file.name.endsWith('.pfx') && !file.name.endsWith('.p12')) {
      toast.error('Formato inválido', 'Selecione um arquivo .pfx ou .p12.');
      return;
    }
    const memberId = editingMember?.id || 'new';
    const result = await uploadCertificate(file, memberId);
    if (result.success) {
      setFormData(prev => ({
        ...prev,
        certificateFile: result.path,
        certificateName: file.name,
        certificateStatus: 'valid',
      }));
      toast.success('Certificado enviado', `${file.name} carregado.`);
    } else {
      toast.error('Erro no upload', result.error || 'Não foi possível enviar.');
    }
  };

  const handleSave = async () => {
    if (!editingMember || !canSave) return;
    setSaving(true);
    try {
      const result = await saveProfessionalFiscalData({
        ...formData,
        memberId: editingMember.id,
      } as ProfessionalFiscalData);
      if (result.success) {
        toast.success('Dados fiscais salvos');
        setEditingMember(null);
        onRefresh();
      } else {
        toast.error('Erro', result.error || 'Erro ao salvar dados fiscais.');
      }
    } catch (err: any) {
      toast.error('Erro', err.message || 'Erro ao salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-foreground">Fiscal da equipe</h2>
            <p className="text-sm text-muted-foreground">Configure CNPJ, regime e certificado dos profissionais que emitem nota.</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Summary label="Ativos" value={summary.configured} />
            <Summary label="Pendentes" value={summary.pending} />
            <Summary label="Certificados" value={summary.certificates} />
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Buscar profissional..."
              className="h-10 w-full rounded-md border border-input bg-background pl-9 pr-4 text-sm text-foreground outline-none focus:border-primary/40"
            />
          </div>
          <CustomDropdown
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_FILTER_OPTIONS}
            icon={<Shield size={13} />}
            className="min-w-[170px]"
          />
        </div>
      </div>

      {filteredTechnicians.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-12 text-center">
          <Users size={44} className="mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="text-sm font-bold text-foreground">Nenhum profissional encontrado</p>
          <p className="mt-1 text-sm text-muted-foreground">Ajuste a busca ou o filtro fiscal.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredTechnicians.map(technician => {
            const data = fiscalData.find(item => item.memberId === technician.id);
            return (
              <article key={technician.id} className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar member={technician} />
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-foreground">{technician.name}</h3>
                      <p className="text-xs text-muted-foreground">{technician.role === 'Technician' ? 'T�cnico' : technician.role}</p>
                    </div>
                  </div>
                  <StatusBadge status={data?.fiscalStatus || 'pending'} hasData={!!data} />
                </div>

                {data ? (
                  <div className="mt-4 space-y-2">
                    <InfoRow label="CNPJ" value={data.cnpj} mono />
                    <InfoRow label="Regime" value={data.taxRegime === 'mei' ? 'MEI' : data.taxRegime === 'simples' ? 'Simples' : 'Presumido'} />
                    <InfoRow label="Certificado" value={data.certificateName || 'Não enviado'} tone={data.certificateName ? 'success' : 'muted'} />
                  </div>
                ) : (
                  <div className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/10 p-3">
                    <p className="flex items-center gap-2 text-xs font-semibold text-amber-600">
                      <AlertCircle size={14} /> Dados fiscais não configurados
                    </p>
                  </div>
                )}

                <button
                  onClick={() => openModal(technician)}
                  className={`mt-4 h-10 w-full rounded-full text-sm font-bold transition-colors flex items-center justify-center gap-2 ${
                    data
                      ? 'border border-input text-foreground hover:bg-muted'
                      : 'bg-primary text-white hover:bg-primary/90'
                  }`}
                >
                  {data ? <><Edit2 size={15} /> Editar</> : <><Plus size={15} /> Configurar</>}
                </button>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={!!editingMember}
        onClose={closeModal}
        title={editingMember ? `Dados fiscais - ${editingMember.name}` : 'Dados fiscais'}
        description="Preencha os dados usados na emissão fiscal do profissional."
        icon={<Shield size={20} className="text-primary" />}
        size="xl"
        footer={(
          <>
            <button onClick={closeModal} className="h-10 rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted">
              Cancelar
            </button>
            <button onClick={handleSave} disabled={!canSave || saving} className="h-10 rounded-full bg-primary px-5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50">
              {saving ? 'Salvando...' : 'Salvar dados fiscais'}
            </button>
          </>
        )}
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
          <div className="space-y-4">
            <section className="rounded-lg border border-border bg-muted/20 p-4">
              <h3 className="mb-3 text-sm font-bold text-foreground">Identificação fiscal</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-xs font-semibold text-muted-foreground">CNPJ *</span>
                  <div className="relative">
                    <input
                      value={formData.cnpj || ''}
                      onChange={event => handleCnpjChange(event.target.value)}
                      className={`${inputClass} pr-9 font-mono`}
                      placeholder="00.000.000/0000-00"
                      maxLength={18}
                      autoComplete="off"
                      data-lpignore="true"
                      data-form-type="other"
                    />
                    {cnpjLoading && <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-primary" />}
                    {cnpjStatus === 'success' && !cnpjLoading && <CheckCircle2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-500" />}
                  </div>
                  {cnpjStatus === 'error' && <span className="text-xs text-red-500">CNPJ não encontrado</span>}
                </label>
                <Field label="Razão Social *" value={formData.razaoSocial} onChange={value => setFormData(prev => ({ ...prev, razaoSocial: value }))} span />
                <Field label="Nome Fantasia" value={formData.nomeFantasia} onChange={value => setFormData(prev => ({ ...prev, nomeFantasia: value }))} span />
                <Field label="Inscrição Municipal" value={formData.municipalRegistration} onChange={value => setFormData(prev => ({ ...prev, municipalRegistration: value }))} />
                <Field label="CNAE" value={formData.cnae} onChange={value => setFormData(prev => ({ ...prev, cnae: value }))} />
              </div>
            </section>

            <section className="rounded-lg border border-border bg-muted/20 p-4">
              <h3 className="mb-3 text-sm font-bold text-foreground">Tributação e endereço</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Regime Tributário *</span>
                  <CustomDropdown value={formData.taxRegime || 'mei'} onChange={value => setFormData(prev => ({ ...prev, taxRegime: value as any }))} options={TAX_REGIME_OPTIONS} />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Emissão via</span>
                  <CustomDropdown value={formData.emissionVia || 'cnpj_proprio'} onChange={value => setFormData(prev => ({ ...prev, emissionVia: value as any }))} options={EMISSION_OPTIONS} />
                </label>
                <Field label="Logradouro" value={formData.address} onChange={value => setFormData(prev => ({ ...prev, address: value }))} span />
                <Field label="Cidade *" value={formData.city} onChange={value => setFormData(prev => ({ ...prev, city: value }))} />
                <Field label="UF" value={formData.state} onChange={value => setFormData(prev => ({ ...prev, state: value.toUpperCase().slice(0, 2) }))} />
                <Field label="CEP" value={formData.zip} onChange={value => setFormData(prev => ({ ...prev, zip: value }))} />
                <label className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground">Status fiscal</span>
                  <CustomDropdown value={formData.fiscalStatus || 'pending'} onChange={value => setFormData(prev => ({ ...prev, fiscalStatus: value as any }))} options={FISCAL_STATUS_OPTIONS} />
                </label>
              </div>
            </section>
          </div>

          <aside className="space-y-4">
            <section className="rounded-lg border border-border bg-card p-4">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
                <Key size={16} className="text-primary" /> Certificado A1
              </h3>
              <button
                type="button"
                onClick={() => document.getElementById('cert-upload-prof')?.click()}
                className="w-full rounded-lg border border-dashed border-input bg-muted/20 p-5 text-center hover:border-primary/50 hover:bg-muted"
              >
                <input
                  id="cert-upload-prof"
                  type="file"
                  accept=".pfx,.p12"
                  className="hidden"
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) handleCertUpload(file);
                  }}
                />
                {formData.certificateName ? (
                  <>
                    <CheckCircle2 size={28} className="mx-auto text-emerald-500" />
                    <p className="mt-2 text-sm font-bold text-foreground">{formData.certificateName}</p>
                    <p className="text-xs text-muted-foreground">Clique para substituir</p>
                  </>
                ) : (
                  <>
                    <Upload size={28} className="mx-auto text-muted-foreground" />
                    <p className="mt-2 text-sm font-bold text-foreground">Enviar .pfx ou .p12</p>
                    <p className="text-xs text-muted-foreground">Obrigatório para emissão em produção.</p>
                  </>
                )}
              </button>
              <label className="mt-3 block space-y-1.5">
                <span className="text-xs font-semibold text-muted-foreground">Senha do certificado</span>
                <input
                  type="password"
                  value={formData.certificatePassword || ''}
                  onChange={event => setFormData(prev => ({ ...prev, certificatePassword: event.target.value }))}
                  className={inputClass}
                  placeholder="Senha do arquivo"
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-form-type="other"
                />
              </label>
            </section>

            <section className="rounded-lg border border-border bg-muted/20 p-4">
              <p className="text-xs font-bold uppercase text-muted-foreground">Checklist</p>
              <Checklist label="CNPJ" ok={!!formData.cnpj} />
              <Checklist label="Razão Social" ok={!!formData.razaoSocial} />
              <Checklist label="Cidade" ok={!!formData.city} />
              <Checklist label="Regime" ok={!!formData.taxRegime} />
              <Checklist label="Certificado" ok={formData.certificateStatus === 'valid'} optional />
            </section>
          </aside>
        </div>
      </Modal>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
      <p className="text-[10px] font-bold uppercase text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

function Avatar({ member }: { member: TeamMember }) {
  return (
    <div className="h-10 w-10 flex-shrink-0 overflow-hidden rounded-full bg-primary/10 flex items-center justify-center">
      {member.avatar ? (
        <img src={member.avatar} className="h-10 w-10 object-cover" alt="" />
      ) : (
        <span className="text-sm font-bold text-primary">{member.name?.charAt(0)}</span>
      )}
    </div>
  );
}

function StatusBadge({ status, hasData }: { status: string; hasData: boolean }) {
  const map: Record<string, { label: string; color: string; bg: string; Icon: any }> = {
    active: { label: 'Ativo', color: 'text-emerald-600', bg: 'bg-emerald-500/10', Icon: ShieldCheck },
    irregular: { label: 'Irregular', color: 'text-red-500', bg: 'bg-red-500/10', Icon: ShieldAlert },
    pending: { label: hasData ? 'Pendente' : 'Sem dados', color: 'text-amber-600', bg: 'bg-amber-500/10', Icon: hasData ? ShieldX : Shield },
  };
  const cfg = map[status] || map.pending;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${cfg.color} ${cfg.bg}`}>
      <cfg.Icon size={11} /> {cfg.label}
    </span>
  );
}

function InfoRow({ label, value, mono, tone = 'default' }: { label: string; value: string; mono?: boolean; tone?: 'default' | 'success' | 'muted' }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={`truncate text-xs font-semibold ${mono ? 'font-mono' : ''} ${tone === 'success' ? 'text-emerald-500' : tone === 'muted' ? 'text-muted-foreground' : 'text-foreground'}`}>
        {value}
      </span>
    </div>
  );
}

function Field({ label, value, onChange, span }: { label: string; value?: string; onChange: (value: string) => void; span?: boolean }) {
  return (
    <label className={`space-y-1.5 ${span ? 'sm:col-span-2' : ''}`}>
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <input
        value={value || ''}
        onChange={event => onChange(event.target.value)}
        className={inputClass}
        autoComplete="off"
        data-lpignore="true"
        data-form-type="other"
        spellCheck={false}
      />
    </label>
  );
}

function Checklist({ label, ok, optional }: { label: string; ok: boolean; optional?: boolean }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <span className="text-xs font-semibold text-muted-foreground">{label}{optional ? ' opcional' : ''}</span>
      {ok ? <CheckCircle2 size={15} className="text-emerald-500" /> : <AlertCircle size={15} className="text-amber-500" />}
    </div>
  );
}
