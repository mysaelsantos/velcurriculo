import React, { useState, useEffect, useRef } from 'react';
import {
    Settings, Building2, FileText, Zap, Shield,
    CreditCard, MapPin, Mail, Phone, Award,
    Server, Key, ToggleLeft, ToggleRight,
    Save, Globe, Hash, Percent, Lock, Upload,
    CheckCircle2, AlertTriangle, XCircle, Loader2, Search
} from 'lucide-react';
import { InvoiceEmitter, FiscalSettings } from '../../types';
import { saveEmitter, saveFiscalSettings } from '../../lib/dataService';
import { uploadCertificate } from '../../lib/fiscalService';
import { useSelectedUnit } from '../../context/UnitContext';
import { CustomDropdown } from '../CustomDropdown';

interface Props {
    emitters: InvoiceEmitter[];
    settings: FiscalSettings | null;
    onRefresh: () => void;
    toast: any;
    selectedUnitId?: string;
}

export default function TabConfiguracoes({ emitters, settings, onRefresh, toast, selectedUnitId }: Props) {
    const { units } = useSelectedUnit();
    const textMain = 'text-foreground';
    const textSub = 'text-muted-foreground';
    const bgCard = 'bg-card';
    const borderCol = 'border-border';
    const bgInput = 'bg-background';

    // Section state
    const [section, setSection] = useState<'emitter' | 'nfse_nfce' | 'rules' | 'api'>('emitter');

    // Local unit selection (when global filter = "Todas" and multiple units)
    const [configUnitId, setConfigUnitId] = useState<string | undefined>(undefined);
    const effectiveUnitId = selectedUnitId || configUnitId;

    // Emitter form — filter by effective unit
    const unitEmitter = effectiveUnitId ? emitters.find(e => e.type === 'company' && e.unitId === effectiveUnitId) : null;
    const inheritedEmitter = emitters.find(e => e.type === 'company' && !e.unitId) || null;
    const mainEmitter = unitEmitter || inheritedEmitter || (!effectiveUnitId ? emitters.find(e => e.type === 'company') || null : null);
    const isInheritedEmitter = !!effectiveUnitId && !unitEmitter && !!inheritedEmitter;
    const isInheritedSettings = !!effectiveUnitId && !!settings && settings.unitId !== effectiveUnitId;
    const [emitterForm, setEmitterForm] = useState<Partial<InvoiceEmitter>>({});

    // Ponto 3 — CNPJ lookup states
    const [cnpjLoading, setCnpjLoading] = useState(false);
    const [cnpjStatus, setCnpjStatus] = useState<'idle' | 'success' | 'error'>('idle');
    const [autoFillSource, setAutoFillSource] = useState<'unit' | 'cnpj' | null>(null);

    useEffect(() => {
        if (mainEmitter) {
            setEmitterForm(mainEmitter);
            setAutoFillSource(null);
        } else {
            // Ponto 3A — Auto-fill from Unit data when creating new emitter
            const unitData = effectiveUnitId ? units.find(u => u.id === effectiveUnitId) : null;
            if (unitData) {
                setEmitterForm({
                    type: 'company', active: true,
                    cnpj: unitData.cnpj || '',
                    name: unitData.name || '',
                    tradeName: unitData.tradeName || '',
                    address: unitData.address || '',
                    city: unitData.city || '',
                    state: unitData.state || '',
                    zip: unitData.zip || '',
                    phone: unitData.phone || '',
                    email: unitData.email || '',
                });
                setAutoFillSource('unit');
            } else {
                setEmitterForm({ type: 'company', active: true, cnpj: '', name: '', address: '', city: '', state: '', email: '' });
                setAutoFillSource(null);
            }
        }
        setCnpjStatus('idle');
    }, [emitters, effectiveUnitId]);

    // Ponto 3B — CNPJ auto-lookup (same logic as Unidades.tsx)
    const handleCnpjLookup = async (cnpj: string) => {
        const digits = cnpj.replace(/\D/g, '');
        if (digits.length !== 14) return;
        setCnpjLoading(true);
        setCnpjStatus('idle');
        try {
            const res = await fetch(`https://open.cnpja.com/office/${digits}`);
            if (!res.ok) throw new Error('API error');
            const data = await res.json();
            setEmitterForm(prev => ({
                ...prev,
                cnpj: digits,
                name: data.company?.name || prev.name,
                tradeName: data.alias || data.company?.name || prev.tradeName,
                address: data.address ? `${data.address.street}, ${data.address.number}${data.address.details ? ' ' + data.address.details : ''}` : prev.address,
                city: data.address?.city || prev.city,
                state: data.address?.state || prev.state,
                zip: data.address?.zip || prev.zip,
                phone: data.phones?.[0]?.number || prev.phone,
                email: data.emails?.[0]?.address || prev.email,
            }));
            setCnpjStatus('success');
            setAutoFillSource('cnpj');
        } catch {
            setCnpjStatus('error');
        } finally {
            setCnpjLoading(false);
        }
    };

    // Settings form
    const [settingsForm, setSettingsForm] = useState<Partial<FiscalSettings>>({});
    useEffect(() => {
        setSettingsForm(settings || {
            autoEmitOnClose: false, autoSendEmail: false,
            defaultDocType: 'nfse', splitMixedComanda: true,
            apiProvider: 'none', apiEnvironment: 'sandbox',
            cancellationWindowHours: 24,
        });
    }, [settings]);

    const handleSaveEmitter = async () => {
        if (!emitterForm.cnpj || !emitterForm.name) {
            toast.error('Campos obrigatórios', 'CNPJ e Razão Social são obrigatórios.');
            return;
        }
        const data = {
            ...emitterForm,
            id: isInheritedEmitter ? crypto.randomUUID() : (mainEmitter?.id || crypto.randomUUID()),
            type: 'company' as const,
            active: true,
            unitId: effectiveUnitId || emitterForm.unitId || undefined,
        } as InvoiceEmitter;
        const result = await saveEmitter(data);
        if (result.success) {
            toast.success('Emitente salvo', 'Dados do emitente atualizados.');
            onRefresh();
        } else toast.error('Erro', result.error);
    };

    const handleSaveSettings = async () => {
        const result = await saveFiscalSettings({
            ...settingsForm,
            splitMixedComanda: true,
            unitId: effectiveUnitId || settingsForm.unitId || undefined,
        } as FiscalSettings);
        if (result.success) {
            toast.success('Configurações salvas');
            onRefresh();
        } else toast.error('Erro', result.error);
    };

    const handleCreateOwnConfig = async () => {
        if (isInheritedEmitter && (section === 'emitter' || section === 'nfse_nfce')) {
            await handleSaveEmitter();
            return;
        }
        await handleSaveSettings();
    };

    // Ponto 4 — Certificate upload with unitId isolation
    const handleCertUpload = async (file: File) => {
        if (!file.name.endsWith('.pfx') && !file.name.endsWith('.p12')) {
            toast.error('Formato inválido', 'Selecione um arquivo .pfx ou .p12');
            return;
        }
        // Use unitId for path isolation, fallback to emitterId
        const pathId = effectiveUnitId || mainEmitter?.id || 'new';
        const result = await uploadCertificate(file, pathId);
        if (result.success) {
            setEmitterForm({
                ...emitterForm,
                certificateFile: result.path,
                certificateName: file.name,
                certificateStatus: 'valid',
            });
            toast.success('Certificado enviado', `${file.name} carregado com sucesso.`);
        } else {
            toast.error('Erro no upload', result.error || 'Não foi possível enviar o certificado.');
        }
    };

    const SECTIONS = [
        { id: 'emitter', label: 'Dados do Emitente', icon: Building2 },
        { id: 'nfse_nfce', label: 'NFS-e / NFC-e', icon: FileText },
        { id: 'rules', label: 'Regras de Emissão', icon: Zap },
        { id: 'api', label: 'Integração API', icon: Server },
    ] as const;

    const TAX_REGIME_OPTIONS = [
        { value: 'mei', label: 'MEI' },
        { value: 'simples', label: 'Simples Nacional' },
        { value: 'presumido', label: 'Lucro Presumido' },
    ];
    const FISCAL_ENVIRONMENT_OPTIONS = [
        { value: 'homologacao', label: 'Homologação (Testes)' },
        { value: 'producao', label: 'Produção' },
    ];
    const DEFAULT_DOC_OPTIONS = [
        { value: 'nfse', label: 'NFS-e (Serviços)' },
        { value: 'nfce', label: 'NFC-e (Produtos)' },
    ];
    const API_PROVIDER_OPTIONS = [
        { value: 'none', label: 'Nenhum (Manual)' },
        { value: 'focus_nfe', label: 'Focus NFe' },
        { value: 'nfe_io', label: 'NFE.io' },
        { value: 'plugnotas', label: 'PlugNotas' },
    ];
    const API_ENVIRONMENT_OPTIONS = [
        { value: 'sandbox', label: 'Sandbox (Testes)' },
        { value: 'production', label: 'Produção' },
    ];

    const Toggle = ({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) => (
        <div className="flex items-center justify-between">
            <span className={`text-sm ${textMain}`}>{label}</span>
            <button onClick={() => onChange(!value)}
                className={`relative w-11 h-6 rounded-full transition-colors ${value ? 'bg-primary' : 'bg-muted'}`}>
                <span className={`absolute top-0.5 ${value ? 'left-5.5' : 'left-0.5'} w-5 h-5 rounded-full bg-white shadow transition-all`} />
            </button>
        </div>
    );

    const InputField = ({ label, icon: Icon, value, onChange, placeholder, type = 'text' }: any) => (
        <div>
            <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                {Icon && <Icon size={12} />} {label}
            </label>
            <input type={type} value={value || ''} onChange={e => onChange(e.target.value)}
                placeholder={placeholder}
                className={`h-10 w-full ${bgInput} border border-input rounded-md px-3 text-sm ${textMain} focus:border-primary/40 outline-none`} />
        </div>
    );

    // Should we show unit selector cards?
    const showUnitCards = !selectedUnitId && units.length > 1;
    const isFormDisabled = showUnitCards && !configUnitId;

    return (
        <div className="space-y-4">
            {/* Section Tabs */}
            <div className="flex gap-1 rounded-full border border-input bg-muted/20 p-1 overflow-x-auto">
                {SECTIONS.map(s => (
                    <button key={s.id} onClick={() => setSection(s.id)}
                        className={`h-9 flex items-center gap-2 px-4 rounded-full text-xs font-bold flex-1 justify-center transition-all whitespace-nowrap ${section === s.id ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
                            }`}>
                        <s.icon size={14} />
                        <span className="hidden sm:inline">{s.label}</span>
                    </button>
                ))}
            </div>

            {(isInheritedEmitter || isInheritedSettings) && effectiveUnitId && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="text-sm font-bold text-foreground">Esta unidade está herdando configuração global</p>
                            <p className="text-sm text-muted-foreground">
                                Ao salvar, será criada uma configuração própria para a unidade selecionada sem alterar o global.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={handleCreateOwnConfig}
                            className="h-10 rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted"
                        >
                            Criar configuração própria
                        </button>
                    </div>
                </div>
            )}

            {/* Unit Context — Cards or Banner */}
            {(() => {
                // Case 1: Global filter selected a specific unit → compact banner
                const currentUnit = selectedUnitId ? units.find(u => u.id === selectedUnitId) : null;
                if (currentUnit) {
                    return (
                        <div className={`${bgCard} border ${borderCol} rounded-lg p-3 shadow-sm flex items-center gap-3`}>
                            <Building2 size={18} className="text-primary flex-shrink-0" />
                            <div className="flex-1 min-w-0">
                                <p className={`text-sm font-semibold ${textMain} truncate`}>Configurando: {currentUnit.tradeName || currentUnit.name}</p>
                                <p className={`text-[11px] ${textSub}`}>{currentUnit.cnpj || 'CNPJ não cadastrado'} • {currentUnit.city}/{currentUnit.state}</p>
                            </div>
                            <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex-shrink-0">UNIDADE</span>
                        </div>
                    );
                }

                // Case 2: configUnitId selected via cards → compact banner with deselect
                const configUnit = configUnitId ? units.find(u => u.id === configUnitId) : null;
                if (configUnit) {
                    return (
                        <div className={`${bgCard} border border-primary/30 rounded-lg p-3 shadow-sm flex items-center gap-3`}>
                            <Building2 size={18} className="text-primary flex-shrink-0" />
                            <div className="flex-1 min-w-0">
                                <p className={`text-sm font-semibold ${textMain} truncate`}>Configurando: {configUnit.tradeName || configUnit.name}</p>
                                <p className={`text-[11px] ${textSub}`}>{configUnit.cnpj || 'CNPJ não cadastrado'} • {configUnit.city}/{configUnit.state}</p>
                            </div>
                            <button onClick={() => setConfigUnitId(undefined)}
                                className="h-8 rounded-full border border-input px-3 text-[10px] font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
                                Trocar
                            </button>
                        </div>
                    );
                }

                // Case 3: Filter = "Todas" and multiple units → show cards grid
                if (!selectedUnitId && units.length > 1) {
                    return (
                        <div className={`${bgCard} border ${borderCol} rounded-lg shadow-sm overflow-hidden`}>
                            <div className={`p-3 border-b ${borderCol}`}>
                                <p className={`text-xs font-bold ${textMain} flex items-center gap-1.5`}>
                                    <Building2 size={12} className="text-primary" />
                                    Selecione uma unidade para configurar
                                </p>
                            </div>
                            <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {units.filter(u => u.status === 'active').map(unit => {
                                    const hasEmitter = emitters.some(e => e.type === 'company' && e.unitId === unit.id && e.cnpj);
                                    return (
                                        <button key={unit.id} onClick={() => setConfigUnitId(unit.id)}
                                            className={`p-3 rounded-lg border ${borderCol} text-left transition-all hover:border-primary/40 hover:shadow-sm group`}>
                                            <div className="flex items-center gap-2.5">
                                                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-primary/15 to-primary/5 flex items-center justify-center flex-shrink-0">
                                                    <Building2 size={14} className="text-primary" />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className={`text-xs font-bold ${textMain} truncate`}>{unit.tradeName || unit.name}</p>
                                                    <p className={`text-[10px] ${textSub} truncate`}>{unit.cnpj || 'CNPJ pendente'}</p>
                                                </div>
                                                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${hasEmitter ? 'bg-emerald-500' : 'bg-red-400'}`} />
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    );
                }

                return null;
            })()}

            {/* EMITTER DATA */}
            {section === 'emitter' && (
                <div className={`${bgCard} border ${borderCol} rounded-lg shadow-sm`}>
                    <div className={`p-4 border-b ${borderCol}`}>
                        <h3 className={`font-semibold ${textMain} flex items-center gap-2`}>
                            <Building2 size={18} className="text-primary" /> Dados do Emitente Principal
                        </h3>
                        <p className={`text-xs ${textSub} mt-1`}>Informações fiscais da empresa para emissão de NF</p>
                    </div>
                    <div className="p-5 space-y-4">
                        {/* Ponto 3 — Auto-fill badge */}
                        {autoFillSource && (
                            <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${autoFillSource === 'unit' ? 'bg-blue-500/10 text-blue-500' : 'bg-emerald-500/10 text-emerald-500'} text-[11px] font-medium`}>
                                <CheckCircle2 size={14} />
                                {autoFillSource === 'unit' ? 'Dados preenchidos da unidade' : 'Dados preenchidos via CNPJ'}
                            </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {/* Ponto 3B — CNPJ with auto-lookup */}
                            <div>
                                <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                    <CreditCard size={12} /> CNPJ *
                                </label>
                                <div className="relative">
                                    <input type="text" value={emitterForm.cnpj || ''}
                                        onChange={e => {
                                            const v = e.target.value;
                                            setEmitterForm({ ...emitterForm, cnpj: v });
                                            const digits = v.replace(/\D/g, '');
                                            if (digits.length === 14) handleCnpjLookup(v);
                                        }}
                                        placeholder="00.000.000/0001-00"
                                        className={`h-10 w-full ${bgInput} border border-input rounded-md px-3 pr-9 text-sm ${textMain} focus:border-primary/40 outline-none`} />
                                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2">
                                        {cnpjLoading ? <Loader2 size={16} className="animate-spin text-primary" /> :
                                         cnpjStatus === 'success' ? <CheckCircle2 size={16} className="text-emerald-500" /> :
                                         cnpjStatus === 'error' ? <XCircle size={16} className="text-red-400" /> :
                                         <Search size={14} className={textSub} />}
                                    </span>
                                </div>
                            </div>
                            <InputField label="Razão Social *" icon={Building2} value={emitterForm.name}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, name: v })} />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField label="Nome Fantasia" icon={Award} value={emitterForm.tradeName}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, tradeName: v })} />
                            <InputField label="CNAE" icon={Hash} value={emitterForm.cnae}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, cnae: v })} placeholder="9602-5/01" />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField label="Inscrição Municipal" icon={FileText} value={emitterForm.municipalRegistration}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, municipalRegistration: v })} />
                            <InputField label="Inscrição Estadual" icon={FileText} value={emitterForm.stateRegistration}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, stateRegistration: v })} />
                        </div>
                        <div>
                            <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                <Shield size={12} /> Regime Tributário
                            </label>
                            <CustomDropdown
                                value={emitterForm.taxRegime || 'simples'}
                                onChange={value => setEmitterForm({ ...emitterForm, taxRegime: value as any })}
                                options={TAX_REGIME_OPTIONS}
                            />
                        </div>

                        {/* Address */}
                        <div className={`p-4 rounded-lg border ${borderCol} space-y-3`}>
                            <p className={`text-sm font-bold text-primary flex items-center gap-1`}>
                                <MapPin size={14} /> Endereço
                            </p>
                            <InputField label="Logradouro" value={emitterForm.address}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, address: v })} />
                            <div className="grid grid-cols-3 gap-3">
                                <InputField label="Cidade" value={emitterForm.city}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, city: v })} />
                                <InputField label="UF" value={emitterForm.state}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, state: v })} placeholder="SP" />
                                <InputField label="CEP" value={emitterForm.zip}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, zip: v })} placeholder="00000-000" />
                            </div>
                            <InputField label="Código IBGE do Município (7 dígitos)" icon={Hash} value={emitterForm.ibgeMunicipio}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, ibgeMunicipio: v })} placeholder="3550308" />
                        </div>

                        {/* Contact */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField label="Email" icon={Mail} value={emitterForm.email}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, email: v })} type="email" />
                            <InputField label="Telefone" icon={Phone} value={emitterForm.phone}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, phone: v })} />
                        </div>

                        {/* Certificate Upload — Ponto 4 */}
                        <div className={`p-4 rounded-lg border ${borderCol} space-y-3`}>
                            <div className="flex items-center justify-between">
                                <p className={`text-sm font-bold text-primary flex items-center gap-1`}>
                                    <Lock size={14} /> Certificado Digital (A1)
                                </p>
                                {/* Ponto 4.2 — Badge showing which unit the cert belongs to */}
                                {effectiveUnitId && (() => {
                                    const certUnit = units.find(u => u.id === effectiveUnitId);
                                    return certUnit ? (
                                        <span className={`px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-bold`}>
                                            {certUnit.tradeName || certUnit.name}
                                        </span>
                                    ) : null;
                                })()}
                            </div>
                            <p className={`text-xs ${textSub}`}>
                                Arquivo .pfx ou .p12 — necessário para emissão de NF-e/NFS-e/NFC-e
                            </p>
                            {/* Ponto 4.3 — Warning when production env without certificate */}
                            {!emitterForm.certificateFile && (emitterForm.nfseEnvironment === 'producao' || emitterForm.nfceEnvironment === 'producao') && (
                                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 text-amber-500 text-[11px] font-medium">
                                    <AlertTriangle size={14} />
                                    Esta unidade não possui certificado digital. A emissão em produção não funcionará.
                                </div>
                            )}

                            {/* Upload Area */}
                            <div
                                className={`relative border-2 border-dashed rounded-lg p-6 text-center transition-all cursor-pointer ${emitterForm.certificateStatus === 'valid'
                                    ? 'border-emerald-300 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-500/5'
                                    : `${borderCol} hover:border-primary/50 hover:bg-primary/5`
                                    }`}
                                onClick={() => {
                                    const input = document.getElementById('cert-upload') as HTMLInputElement;
                                    if (input) input.click();
                                }}
                                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                                onDrop={async (e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    const file = e.dataTransfer.files?.[0];
                                    if (file) await handleCertUpload(file);
                                }}
                            >
                                <input
                                    id="cert-upload"
                                    type="file"
                                    accept=".pfx,.p12"
                                    className="hidden"
                                    onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        if (file) await handleCertUpload(file);
                                    }}
                                />
                                {emitterForm.certificateName ? (
                                    <div className="flex flex-col items-center gap-2">
                                        {emitterForm.certificateStatus === 'valid' ? (
                                            <CheckCircle2 size={28} className="text-emerald-500" />
                                        ) : emitterForm.certificateStatus === 'expiring' ? (
                                            <AlertTriangle size={28} className="text-amber-500" />
                                        ) : emitterForm.certificateStatus === 'expired' ? (
                                            <XCircle size={28} className="text-red-500" />
                                        ) : (
                                            <Upload size={28} className={textSub} />
                                        )}
                                        <p className={`text-sm font-semibold ${textMain}`}>
                                            {emitterForm.certificateName}
                                        </p>
                                        <p className={`text-xs ${emitterForm.certificateStatus === 'valid' ? 'text-emerald-500' :
                                            emitterForm.certificateStatus === 'expiring' ? 'text-amber-500' :
                                                emitterForm.certificateStatus === 'expired' ? 'text-red-500' : textSub
                                            }`}>
                                            {emitterForm.certificateStatus === 'valid' ? '✓ Certificado válido' :
                                                emitterForm.certificateStatus === 'expiring' ? '⚠ Certificado expirando' :
                                                    emitterForm.certificateStatus === 'expired' ? '✕ Certificado expirado' :
                                                        'Status desconhecido'}
                                            {emitterForm.certificateExpiry && ` — Validade: ${new Date(emitterForm.certificateExpiry).toLocaleDateString('pt-BR')}`}
                                        </p>
                                        <p className={`text-[10px] ${textSub}`}>Clique para substituir</p>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-2">
                                        <Upload size={28} className={`${textSub} opacity-50`} />
                                        <p className={`text-sm font-medium ${textMain}`}>Arraste o certificado .pfx aqui</p>
                                        <p className={`text-xs ${textSub}`}>ou clique para selecionar o arquivo</p>
                                    </div>
                                )}
                            </div>

                            {/* Password */}
                            <InputField label="Senha do Certificado" icon={Key} type="password"
                                value={emitterForm.certificatePassword}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, certificatePassword: v })}
                                placeholder="Senha do arquivo .pfx" />

                            {/* Expiry */}
                            <InputField label="Data de Validade" type="date"
                                value={emitterForm.certificateExpiry?.split('T')[0]}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, certificateExpiry: v })} />
                        </div>
                    </div>
                    <div className={`p-5 border-t ${borderCol}`}>
                        <button onClick={handleSaveEmitter}
                            className="h-10 w-full rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-bold flex items-center justify-center gap-2">
                            <Save size={16} /> Salvar Emitente
                        </button>
                    </div>
                </div>
            )}

            {/* NFS-e / NFC-e CONFIG */}
            {section === 'nfse_nfce' && (
                <div className="space-y-4">
                    {/* NFS-e */}
                    <div className={`${bgCard} border ${borderCol} rounded-lg shadow-sm`}>
                        <div className={`p-4 border-b ${borderCol}`}>
                            <h3 className={`font-semibold ${textMain} flex items-center gap-2`}>
                                <FileText size={18} className="text-blue-500" /> Configuração NFS-e (Serviços)
                            </h3>
                        </div>
                        <div className="p-5 space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                        <Globe size={12} /> Ambiente
                                    </label>
                                    <CustomDropdown
                                        value={emitterForm.nfseEnvironment || 'homologacao'}
                                        onChange={value => setEmitterForm({ ...emitterForm, nfseEnvironment: value as any })}
                                        options={FISCAL_ENVIRONMENT_OPTIONS}
                                    />
                                </div>
                                <InputField label="Série" icon={Hash} value={emitterForm.nfseSeries}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, nfseSeries: v })} placeholder="1" />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <InputField label="Próximo Número" icon={Hash} value={emitterForm.nfseNextNumber}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, nfseNextNumber: Number(v) })} type="number" />
                                <InputField label="Alíquota ISS (%)" icon={Percent} value={emitterForm.nfseIssRate}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, nfseIssRate: Number(v) })} type="number" />
                            </div>
                            <InputField label="Código de Serviço Municipal" value={emitterForm.defaultServiceCode}
                                onChange={(v: string) => setEmitterForm({ ...emitterForm, defaultServiceCode: v })} placeholder="14.01" />
                        </div>
                    </div>

                    {/* NFC-e */}
                    <div className={`${bgCard} border ${borderCol} rounded-lg shadow-sm`}>
                        <div className={`p-4 border-b ${borderCol}`}>
                            <h3 className={`font-semibold ${textMain} flex items-center gap-2`}>
                                <FileText size={18} className="text-emerald-500" /> Configuração NFC-e (Produtos)
                            </h3>
                        </div>
                        <div className="p-5 space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                        <Globe size={12} /> Ambiente
                                    </label>
                                    <CustomDropdown
                                        value={emitterForm.nfceEnvironment || 'homologacao'}
                                        onChange={value => setEmitterForm({ ...emitterForm, nfceEnvironment: value as any })}
                                        options={FISCAL_ENVIRONMENT_OPTIONS}
                                    />
                                </div>
                                <InputField label="Série" icon={Hash} value={emitterForm.nfceSeries}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, nfceSeries: v })} placeholder="1" />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <InputField label="CSC (Código de Segurança)" icon={Key} value={emitterForm.nfceCsc}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, nfceCsc: v })} />
                                <InputField label="Token ID" icon={Key} value={emitterForm.nfceTokenId}
                                    onChange={(v: string) => setEmitterForm({ ...emitterForm, nfceTokenId: v })} />
                            </div>
                        </div>
                    </div>

                    <button onClick={handleSaveEmitter}
                        className="h-10 w-full rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-bold flex items-center justify-center gap-2">
                        <Save size={16} /> Salvar Configurações de Emissão
                    </button>
                </div>
            )}

            {/* EMISSION RULES */}
            {section === 'rules' && (
                <div className={`${bgCard} border ${borderCol} rounded-lg shadow-sm`}>
                    <div className={`p-4 border-b ${borderCol}`}>
                        <h3 className={`font-semibold ${textMain} flex items-center gap-2`}>
                            <Zap size={18} className="text-amber-500" /> Regras de Emissão Automática
                        </h3>
                        <p className={`text-xs ${textSub} mt-1`}>Configure quando e como as notas são emitidas automaticamente</p>
                    </div>
                    <div className="p-5 space-y-5">
                        <Toggle label="Emitir NF automaticamente ao concluir atendimento"
                            value={settingsForm.autoEmitOnClose ?? false}
                            onChange={v => setSettingsForm({ ...settingsForm, autoEmitOnClose: v })} />
                        <Toggle label="Enviar NF por email ao cliente automaticamente"
                            value={settingsForm.autoSendEmail ?? false}
                            onChange={v => setSettingsForm({ ...settingsForm, autoSendEmail: v })} />
                        <Toggle label="Separar comanda mista (serviços + produtos = 2 notas)"
                            value={true}
                            onChange={() => setSettingsForm({ ...settingsForm, splitMixedComanda: true })} />

                        <div className={`border-t ${borderCol} pt-4`}>
                            <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                <FileText size={12} /> Tipo de emissão padrão
                            </label>
                            <CustomDropdown
                                value={settingsForm.defaultDocType || 'nfse'}
                                onChange={value => setSettingsForm({ ...settingsForm, defaultDocType: value as any })}
                                options={DEFAULT_DOC_OPTIONS}
                            />
                        </div>

                        <InputField label="Prazo para cancelamento (horas)" type="number"
                            value={settingsForm.cancellationWindowHours}
                            onChange={(v: string) => setSettingsForm({ ...settingsForm, cancellationWindowHours: Number(v) })} />

                        {/* Project Rules */}
                        <div className={`border-t ${borderCol} pt-4 space-y-5`}>
                            <p className={`text-sm font-bold text-primary flex items-center gap-1`}>
                                <CreditCard size={14} /> Projetos
                            </p>
                            <Toggle label="Emitir NF de projeto conforme regra fiscal aprovada"
                                value={settingsForm.autoEmitOnSubscription ?? false}
                                onChange={v => setSettingsForm({ ...settingsForm, autoEmitOnSubscription: v })} />
                            <Toggle label="Incluir sessoes do projeto na descrição da NF consolidada"
                                value={settingsForm.includePlanDetails ?? true}
                                onChange={v => setSettingsForm({ ...settingsForm, includePlanDetails: v })} />
                        </div>

                        {/* Tax Rates */}
                        <div className={`border-t ${borderCol} pt-4 space-y-3`}>
                            <p className={`text-sm font-bold text-primary flex items-center gap-1`}>
                                <Percent size={14} /> Alíquotas para Indicadores
                            </p>
                            <p className={`text-xs ${textSub}`}>Usadas para calcular tributos no dashboard de indicadores fiscais</p>
                            <div className="grid grid-cols-2 gap-3">
                                <InputField label="Alíquota PIS (%)" icon={Percent} type="number"
                                    value={settingsForm.pisRate}
                                    onChange={(v: string) => setSettingsForm({ ...settingsForm, pisRate: Number(v) })}
                                    placeholder="0.65" />
                                <InputField label="Alíquota COFINS (%)" icon={Percent} type="number"
                                    value={settingsForm.cofinsRate}
                                    onChange={(v: string) => setSettingsForm({ ...settingsForm, cofinsRate: Number(v) })}
                                    placeholder="3.00" />
                            </div>
                        </div>
                    </div>
                    <div className={`p-5 border-t ${borderCol}`}>
                        <button onClick={handleSaveSettings}
                            className="h-10 w-full rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-bold flex items-center justify-center gap-2">
                            <Save size={16} /> Salvar Regras
                        </button>
                    </div>
                </div>
            )}

            {/* API INTEGRATION */}
            {section === 'api' && (
                <div className={`${bgCard} border ${borderCol} rounded-lg shadow-sm`}>
                    <div className={`p-4 border-b ${borderCol}`}>
                        <h3 className={`font-semibold ${textMain} flex items-center gap-2`}>
                            <Server size={18} className="text-purple-500" /> Integração com Provedor Fiscal
                        </h3>
                        <p className={`text-xs ${textSub} mt-1`}>Configure a conexão com o provedor de emissão de NF</p>
                    </div>
                    <div className="p-5 space-y-4">
                        <div>
                            <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                <Server size={12} /> Provedor
                            </label>
                            <CustomDropdown
                                value={settingsForm.apiProvider || 'none'}
                                onChange={value => setSettingsForm({ ...settingsForm, apiProvider: value as any })}
                                options={API_PROVIDER_OPTIONS}
                            />
                        </div>

                        {settingsForm.apiProvider && settingsForm.apiProvider !== 'none' && (
                            <>
                                <InputField label="Chave de API" icon={Key}
                                    value={settingsForm.apiKey}
                                    onChange={(v: string) => setSettingsForm({ ...settingsForm, apiKey: v })}
                                    placeholder="Sua chave de API" />
                                <div>
                                    <label className={`text-xs font-medium ${textSub} mb-1 flex items-center gap-1`}>
                                        <Globe size={12} /> Ambiente da API
                                    </label>
                                    <CustomDropdown
                                        value={settingsForm.apiEnvironment || 'sandbox'}
                                        onChange={value => setSettingsForm({ ...settingsForm, apiEnvironment: value as any })}
                                        options={API_ENVIRONMENT_OPTIONS}
                                    />
                                </div>
                            </>
                        )}
                    </div>
                    <div className={`p-5 border-t ${borderCol}`}>
                        <button onClick={handleSaveSettings}
                            className="h-10 w-full rounded-full bg-primary hover:bg-primary/90 text-white text-sm font-bold flex items-center justify-center gap-2">
                            <Save size={16} /> Salvar Integração
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
