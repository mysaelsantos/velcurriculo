import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Lightbulb,
  Plus,
  Receipt,
  Save,
  Sparkles,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import Modal from '../ui/Modal';
import { Client, FiscalSettings, Invoice, InvoiceDocType, InvoiceEmitter, InvoiceItem, Unit } from '../../types';
import { estimateFiscalDeductions, formatFiscalCurrency } from '../../lib/fiscalHealth';
import { CustomDropdown, DropdownOption } from '../CustomDropdown';

const DOC_TYPE_LABELS: Record<InvoiceDocType, string> = { nfse: 'NFS-e', nfe: 'NF-e', nfce: 'NFC-e' };
const DOC_OPTIONS: DropdownOption[] = [
  { value: 'nfse', label: 'NFS-e' },
  { value: 'nfce', label: 'NFC-e' },
  { value: 'nfe', label: 'NF-e' },
];

type StepId = 'context' | 'customer' | 'items' | 'review';
type ManualItem = { description: string; type: 'service' | 'product'; quantity: number; unitPrice: number };

const STEPS: { id: StepId; label: string; icon: React.ElementType }[] = [
  { id: 'context', label: 'Contexto', icon: Building2 },
  { id: 'customer', label: 'Tomador', icon: User },
  { id: 'items', label: 'Itens', icon: FileText },
  { id: 'review', label: 'Revisão', icon: CheckCircle2 },
];

const emptyItem = (type: 'service' | 'product' = 'service'): ManualItem => ({
  description: '',
  type,
  quantity: 1,
  unitPrice: 0,
});

interface ManualEmissionModalProps {
  isOpen: boolean;
  onClose: () => void;
  units: Unit[];
  emitters: InvoiceEmitter[];
  clients: Client[];
  defaultUnitId?: string;
  settings?: FiscalSettings | null;
  onSave: (invoice: Invoice, emitNow: boolean) => Promise<void>;
}

export const ManualEmissionModal: React.FC<ManualEmissionModalProps> = ({
  isOpen,
  onClose,
  units,
  emitters,
  clients,
  defaultUnitId,
  settings,
  onSave,
}) => {
  const activeUnits = useMemo(() => {
    const availableUnits = units.filter(unit => unit.status === 'active');
    return availableUnits.length ? availableUnits : units;
  }, [units]);
  const [step, setStep] = useState<StepId>('context');
  const [unitId, setUnitId] = useState('');
  const [emitterId, setEmitterId] = useState('');
  const [docType, setDocType] = useState<InvoiceDocType>('nfse');
  const [selectedClientId, setSelectedClientId] = useState('manual');
  const [clientName, setClientName] = useState('');
  const [clientCpfCnpj, setClientCpfCnpj] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<ManualItem[]>([emptyItem()]);

  const unitEmitters = useMemo(
    () => emitters.filter(emitter => emitter.active && (!unitId || emitter.unitId === unitId || !emitter.unitId)),
    [emitters, unitId],
  );
  const selectedUnit = activeUnits.find(unit => unit.id === unitId);
  const selectedEmitter = unitEmitters.find(emitter => emitter.id === emitterId);

  useEffect(() => {
    if (!isOpen) return;
    const nextUnitId = defaultUnitId || activeUnits[0]?.id || '';
    const nextEmitter = emitters.find(emitter => emitter.active && emitter.unitId === nextUnitId)
      || emitters.find(emitter => emitter.active && !emitter.unitId)
      || emitters.find(emitter => emitter.active);

    setStep('context');
    setUnitId(nextUnitId);
    setEmitterId(nextEmitter?.id || '');
    setDocType(settings?.defaultDocType || 'nfse');
    setSelectedClientId('manual');
    setClientName('');
    setClientCpfCnpj('');
    setClientEmail('');
    setClientPhone('');
    setNotes('');
    setItems([emptyItem()]);
    setSaving(false);
  }, [isOpen]);

  const clientOptions = useMemo<DropdownOption[]>(() => {
    const filtered = clients
      .filter(client => !unitId || !client.unitId || client.unitId === unitId)
      .slice(0, 80)
      .map(client => ({
        value: client.id,
        label: `${client.name}${client.cpfCnpj ? ` - ${client.cpfCnpj}` : ''}`,
      }));
    return [{ value: 'manual', label: 'Cliente avulso' }, ...filtered];
  }, [clients, unitId]);

  const totals = useMemo(() => {
    const validItems = items.filter(item => item.description.trim() && item.unitPrice > 0 && item.quantity > 0);
    const totalServices = validItems.filter(item => item.type === 'service').reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const totalProducts = validItems.filter(item => item.type === 'product').reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const totalAmount = totalServices + totalProducts;
    return {
      validItems,
      totalServices,
      totalProducts,
      totalAmount,
      hasServices: validItems.some(item => item.type === 'service'),
      hasProducts: validItems.some(item => item.type === 'product'),
    };
  }, [items]);

  const suggestedDocType = useMemo<InvoiceDocType>(() => {
    if (totals.hasServices && !totals.hasProducts) return 'nfse';
    if (totals.hasProducts && !totals.hasServices) return 'nfce';
    if (totals.hasProducts && totals.hasServices) return totals.totalProducts > totals.totalServices ? 'nfce' : 'nfse';
    return settings?.defaultDocType || 'nfse';
  }, [settings?.defaultDocType, totals.hasProducts, totals.hasServices, totals.totalProducts, totals.totalServices]);

  const estimatedTaxes = estimateFiscalDeductions(totals.totalAmount, settings || null, selectedEmitter);
  const effectiveTaxRate = totals.totalAmount > 0 ? (estimatedTaxes / totals.totalAmount) * 100 : 0;

  const issues = useMemo(() => {
    const list: { label: string; tone: 'error' | 'warning' | 'ok' }[] = [];
    if (!unitId) list.push({ label: 'Selecione uma unidade.', tone: 'error' });
    if (!selectedEmitter) list.push({ label: 'Selecione um emitente fiscal.', tone: 'error' });
    if (selectedEmitter && !selectedEmitter.cnpj) list.push({ label: 'Emitente sem CNPJ cadastrado.', tone: 'error' });
    if (!clientName.trim()) list.push({ label: 'Informe o nome do tomador.', tone: 'error' });
    if (totals.validItems.length === 0) list.push({ label: 'Adicione ao menos um item com descrição e valor.', tone: 'error' });
    if (totals.hasServices && docType === 'nfce') list.push({ label: 'NFC-e não é o documento ideal para atendimentos.', tone: 'warning' });
    if (totals.hasProducts && docType === 'nfse') list.push({ label: 'NFS-e não é o documento ideal para produtos.', tone: 'warning' });
    if (totals.hasProducts && totals.hasServices) {
      list.push({
        label: settings?.splitMixedComanda
          ? 'Nota mista detectada. Em comandas, o sistema separa NFS-e e NFC-e.'
          : 'Nota mista detectada. Confira se o município/provedor aceita este modelo manual.',
        tone: 'warning',
      });
    }
    if (settings?.apiEnvironment === 'production' && selectedEmitter && selectedEmitter.certificateStatus !== 'valid') {
      list.push({ label: 'Produção sem certificado válido no emitente.', tone: 'warning' });
    }
    if (list.length === 0) list.push({ label: 'Pronto para salvar rascunho ou emitir.', tone: 'ok' });
    return list;
  }, [clientName, docType, selectedEmitter, settings?.apiEnvironment, settings?.splitMixedComanda, totals.hasProducts, totals.hasServices, totals.validItems.length, unitId]);

  const canSave = !!selectedEmitter && !!unitId && clientName.trim().length > 1 && totals.validItems.length > 0 && totals.totalAmount > 0;
  const stepIndex = STEPS.findIndex(item => item.id === step);
  const isReview = step === 'review';

  const handleUnitChange = (nextUnitId: string) => {
    setUnitId(nextUnitId);
    const nextEmitter = emitters.find(emitter => emitter.active && emitter.unitId === nextUnitId)
      || emitters.find(emitter => emitter.active && !emitter.unitId)
      || emitters.find(emitter => emitter.active);
    setEmitterId(nextEmitter?.id || '');
    setSelectedClientId('manual');
    setClientName('');
    setClientCpfCnpj('');
    setClientEmail('');
    setClientPhone('');
  };

  const handleClientChange = (clientId: string) => {
    setSelectedClientId(clientId);
    if (clientId === 'manual') return;
    const client = clients.find(item => item.id === clientId);
    if (!client) return;
    setClientName(client.name || '');
    setClientCpfCnpj(client.cpfCnpj || '');
    setClientEmail(client.email || '');
    setClientPhone(client.phone || '');
  };

  const updateItem = (index: number, field: keyof ManualItem, value: string | number) => {
    setItems(prev => prev.map((item, i) => i === index ? { ...item, [field]: value } : item));
  };

  const removeInvalidItems = () => {
    setItems(prev => {
      const valid = prev.filter(item => item.description.trim() || item.unitPrice > 0);
      return valid.length ? valid : [emptyItem()];
    });
  };

  const goNext = () => {
    if (stepIndex < STEPS.length - 1) setStep(STEPS[stepIndex + 1].id);
  };

  const goBack = () => {
    if (stepIndex > 0) setStep(STEPS[stepIndex - 1].id);
  };

  const submit = async (emitNow: boolean) => {
    if (!canSave || !selectedEmitter) return;
    setSaving(true);
    try {
      const invoiceItems: InvoiceItem[] = totals.validItems.map((item, index) => ({
        id: crypto.randomUUID(),
        type: item.type,
        sourceId: `manual-${index}`,
        description: item.description.trim(),
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        totalPrice: item.quantity * item.unitPrice,
        issRate: item.type === 'service' ? selectedEmitter.nfseIssRate || 5 : undefined,
      }));

      await onSave({
        id: crypto.randomUUID(),
        docType,
        status: emitNow ? 'queued' : 'draft',
        emitterId: selectedEmitter.id,
        emitterName: selectedEmitter.tradeName || selectedEmitter.name,
        clientId: selectedClientId !== 'manual' ? selectedClientId : undefined,
        clientName: clientName.trim(),
        clientCpfCnpj: clientCpfCnpj || undefined,
        clientEmail: clientEmail || undefined,
        clientPhone: clientPhone || undefined,
        items: invoiceItems,
        totalServices: totals.totalServices,
        totalProducts: totals.totalProducts,
        totalAmount: totals.totalAmount,
        discountAmount: 0,
        issTotal: invoiceItems.filter(item => item.type === 'service').reduce((sum, item) => sum + item.totalPrice * ((item.issRate || 5) / 100), 0),
        events: [{
          id: crypto.randomUUID(),
          type: emitNow ? 'queued' : 'created',
          description: emitNow ? 'Nota manual enviada para emissão' : 'Rascunho manual criado',
          timestamp: new Date().toISOString(),
        }],
        notes: notes || undefined,
        unitId: unitId || undefined,
        createdBy: 'system',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }, emitNow);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const renderStep = () => {
    if (step === 'context') {
      return (
        <div className="space-y-4">
          <section className="rounded-lg border border-border bg-muted/20 p-4">
            <div className="mb-4 flex items-center gap-2">
              <Building2 size={16} className="text-primary" />
              <h3 className="text-sm font-bold text-foreground">Origem fiscal</h3>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <Labeled label="Unidade">
                <CustomDropdown
                  value={unitId}
                  onChange={handleUnitChange}
                  options={activeUnits.map(unit => ({ value: unit.id, label: unit.tradeName || unit.name }))}
                  placeholder="Selecione a unidade"
                />
              </Labeled>
              <Labeled label="Emitente">
                <CustomDropdown
                  value={selectedEmitter?.id || ''}
                  onChange={setEmitterId}
                  options={unitEmitters.map(emitter => ({ value: emitter.id, label: emitter.tradeName || emitter.name }))}
                  placeholder="Selecione o emitente"
                />
              </Labeled>
              <Labeled label="Documento">
                <CustomDropdown value={docType} onChange={value => setDocType(value as InvoiceDocType)} options={DOC_OPTIONS} />
              </Labeled>
            </div>
          </section>

          <section className="rounded-lg border border-primary/20 bg-primary/5 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <Sparkles size={16} className="text-primary" /> Sugestão inteligente
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Pelos itens atuais, a melhor opção parece ser {DOC_TYPE_LABELS[suggestedDocType]}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDocType(suggestedDocType)}
                className="h-10 rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted"
              >
                Usar sugestão
              </button>
            </div>
          </section>
        </div>
      );
    }

    if (step === 'customer') {
      return (
        <section className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="mb-4 flex items-center gap-2">
            <User size={16} className="text-primary" />
            <h3 className="text-sm font-bold text-foreground">Dados do tomador</h3>
          </div>
          <div className="mb-3">
            <Labeled label="Cliente cadastrado">
              <CustomDropdown value={selectedClientId} onChange={handleClientChange} options={clientOptions} searchable />
            </Labeled>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <input value={clientName} onChange={event => setClientName(event.target.value)} placeholder="Nome do cliente *" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" autoComplete="off" />
            <input value={clientCpfCnpj} onChange={event => setClientCpfCnpj(event.target.value)} placeholder="CPF/CNPJ" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" autoComplete="off" />
            <input value={clientEmail} onChange={event => setClientEmail(event.target.value)} placeholder="E-mail" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" autoComplete="off" />
            <input value={clientPhone} onChange={event => setClientPhone(event.target.value)} placeholder="Telefone" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" autoComplete="off" />
          </div>
        </section>
      );
    }

    if (step === 'items') {
      return (
        <section className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="flex items-center gap-2 text-sm font-bold text-foreground">
                <FileText size={16} className="text-primary" /> Itens da nota
              </p>
              <p className="text-sm text-muted-foreground">Atendimentos ou produtos fiscais.</p>
            </div>
            <div className="flex shrink-0 flex-row gap-2">
              <button type="button" onClick={() => setItems(prev => [...prev, emptyItem('service')])} className="h-10 rounded-full border border-input px-3 text-sm font-bold text-foreground hover:bg-muted flex items-center gap-1.5">
                <Plus size={14} /> Atendimento
              </button>
              <button type="button" onClick={() => setItems(prev => [...prev, emptyItem('product')])} className="h-10 rounded-full border border-input px-3 text-sm font-bold text-foreground hover:bg-muted flex items-center gap-1.5">
                <Plus size={14} /> Produto
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {items.map((item, index) => (
              <div key={index} className="space-y-2 rounded-lg border border-border bg-card p-3">
                <input value={item.description} onChange={event => updateItem(index, 'description', event.target.value)} placeholder="Descrição do item" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground" />
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_88px_minmax(0,1fr)_40px]">
                  <CustomDropdown
                    value={item.type}
                    onChange={value => updateItem(index, 'type', value as 'service' | 'product')}
                    options={[
                      { value: 'service', label: 'Atendimento' },
                      { value: 'product', label: 'Produto' },
                    ]}
                  />
                  <input value={item.quantity} min={1} type="number" onChange={event => updateItem(index, 'quantity', Math.max(1, Number(event.target.value) || 1))} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
                  <input value={item.unitPrice || ''} min={0} step={0.01} type="number" onChange={event => updateItem(index, 'unitPrice', Math.max(0, Number(event.target.value) || 0))} placeholder="Valor" className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
                  <button type="button" onClick={() => setItems(prev => prev.filter((_, i) => i !== index))} disabled={items.length === 1} className="h-10 rounded-full text-muted-foreground hover:bg-muted disabled:opacity-40 flex items-center justify-center">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={removeInvalidItems} className="h-10 rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted">
              Limpar linhas vazias
            </button>
            <p className="text-sm font-bold text-foreground">Total: {formatFiscalCurrency(totals.totalAmount)}</p>
          </div>
        </section>
      );
    }

    return (
      <section className="space-y-4">
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-bold text-foreground">
            <Receipt size={16} className="text-primary" /> Revisão da emissão
          </p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <ReviewRow label="Unidade" value={selectedUnit?.tradeName || selectedUnit?.name || 'Não selecionada'} />
            <ReviewRow label="Emitente" value={selectedEmitter?.tradeName || selectedEmitter?.name || 'Não selecionado'} />
            <ReviewRow label="Documento" value={DOC_TYPE_LABELS[docType]} />
            <ReviewRow label="Tomador" value={clientName || 'Não informado'} />
            <ReviewRow label="Itens válidos" value={String(totals.validItems.length)} />
            <ReviewRow label="Total" value={formatFiscalCurrency(totals.totalAmount)} strong />
          </div>
        </div>
        <textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder="Observações fiscais" rows={4} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" />
      </section>
    );
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Nova nota fiscal"
      description="Emissão manual guiada com validações, sugestão de documento e revisão antes do envio."
      icon={<Receipt size={20} className="text-primary" />}
      size="xl"
      footer={(
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button onClick={onClose} className="h-10 w-full rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted sm:w-auto">
            Cancelar
          </button>
          {stepIndex > 0 && (
            <button onClick={goBack} className="h-10 w-full rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted flex items-center justify-center gap-2 sm:w-auto">
              <ChevronLeft size={15} /> Voltar
            </button>
          )}
          {!isReview ? (
            <button onClick={goNext} className="h-10 w-full rounded-full bg-primary px-5 text-sm font-bold text-white hover:bg-primary/90 flex items-center justify-center gap-2 sm:w-auto">
              Próximo <ChevronRight size={15} />
            </button>
          ) : (
            <>
              <button onClick={() => submit(false)} disabled={!canSave || saving} className="h-10 w-full rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50 flex items-center justify-center gap-2 sm:w-auto">
                <Save size={15} /> Salvar rascunho
              </button>
              <button onClick={() => submit(true)} disabled={!canSave || saving} className="h-10 w-full rounded-full bg-primary px-5 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50 flex items-center justify-center gap-2 sm:w-auto">
                <Zap size={15} /> Emitir agora
              </button>
            </>
          )}
        </div>
      )}
    >
      <div className="space-y-4">
        <div className="flex gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {STEPS.map((item, index) => {
            const StepIcon = item.icon;
            const active = item.id === step;
            const done = index < stepIndex;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStep(item.id)}
                className={`h-9 flex-1 rounded-full px-3 text-xs font-bold transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                  active ? 'bg-primary text-white' : done ? 'text-primary hover:bg-muted' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <StepIcon size={14} /> {item.label}
              </button>
            );
          })}
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0">{renderStep()}</div>

          <aside className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-4">
            <div>
              <p className="text-xs font-bold uppercase text-muted-foreground">Prévia</p>
              <p className="mt-1 text-2xl font-bold text-foreground">{formatFiscalCurrency(totals.totalAmount)}</p>
              <p className="text-xs text-muted-foreground">{DOC_TYPE_LABELS[docType]} - {totals.validItems.length} item(ns)</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <MiniTotal label="Atendimentos" value={totals.totalServices} />
              <MiniTotal label="Produtos" value={totals.totalProducts} />
            </div>

            <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3">
              <p className="flex items-center gap-2 text-xs font-bold text-amber-600">
                <Lightbulb size={14} /> Estimativa fiscal
              </p>
              <p className="mt-1 text-sm font-bold text-foreground">{formatFiscalCurrency(estimatedTaxes)}</p>
              <p className="text-xs text-muted-foreground">{effectiveTaxRate.toFixed(2)}% estimado</p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-muted-foreground">Checklist</p>
              {issues.map((issue, index) => (
                <div key={`${issue.label}-${index}`} className="flex items-start gap-2">
                  {issue.tone === 'ok' ? (
                    <CheckCircle2 size={14} className="mt-0.5 text-emerald-500" />
                  ) : (
                    <AlertCircle size={14} className={`mt-0.5 ${issue.tone === 'error' ? 'text-red-500' : 'text-amber-500'}`} />
                  )}
                  <p className={`text-xs ${issue.tone === 'error' ? 'text-red-500' : issue.tone === 'warning' ? 'text-amber-600' : 'text-muted-foreground'}`}>
                    {issue.label}
                  </p>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </Modal>
  );
};

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function MiniTotal({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-muted/20 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-bold text-foreground">{formatFiscalCurrency(value)}</p>
    </div>
  );
}

function ReviewRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 truncate text-sm ${strong ? 'font-bold text-primary' : 'font-semibold text-foreground'}`}>{value}</p>
    </div>
  );
}
