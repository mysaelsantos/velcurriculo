import { FiscalSettings, Invoice, InvoiceEmitter, Unit } from '../types';

export type FiscalHealthLevel = 'ready' | 'attention' | 'blocked';
export type FiscalConfigSource = 'own' | 'inherited' | 'missing';

export interface FiscalHealthIssue {
  id: string;
  label: string;
  severity: FiscalHealthLevel;
}

export interface FiscalUnitHealth {
  unit: Unit;
  level: FiscalHealthLevel;
  label: string;
  source: FiscalConfigSource;
  emitter?: InvoiceEmitter;
  settings?: FiscalSettings | null;
  hasEmitter: boolean;
  hasApi: boolean;
  hasCertificate: boolean;
  hasNfse: boolean;
  hasNfce: boolean;
  certificateDays?: number;
  issues: FiscalHealthIssue[];
  authorizedRevenue: number;
  forecastRevenue: number;
  estimatedDeductions: number;
  rejectedCount: number;
  stuckProcessingCount: number;
  pendingCount: number;
}

const MS_PER_DAY = 86400000;

export function formatFiscalCurrency(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function getInvoiceUnitId(invoice: Invoice) {
  return invoice.unitId || '__global__';
}

export function getFiscalSettingsSource(unitId: string | undefined, settings: FiscalSettings | null | undefined): FiscalConfigSource {
  if (!settings) return 'missing';
  if (unitId && settings.unitId === unitId) return 'own';
  return 'inherited';
}

export function getCertificateDays(emitter?: InvoiceEmitter) {
  if (!emitter?.certificateExpiry) return undefined;
  const expiry = new Date(emitter.certificateExpiry);
  if (Number.isNaN(expiry.getTime())) return undefined;
  return Math.ceil((expiry.getTime() - Date.now()) / MS_PER_DAY);
}

export function estimateFiscalDeductions(total: number, settings?: FiscalSettings | null, emitter?: InvoiceEmitter) {
  const issRate = Number(emitter?.nfseIssRate ?? 5) / 100;
  const pisRate = Number(settings?.pisRate ?? 0.0065);
  const cofinsRate = Number(settings?.cofinsRate ?? 0.03);
  return total * (issRate + pisRate + cofinsRate);
}

export function buildFiscalUnitHealth(params: {
  unit: Unit;
  invoices: Invoice[];
  emitters: InvoiceEmitter[];
  settings: FiscalSettings | null;
  forecastRevenue?: number;
}): FiscalUnitHealth {
  const { unit, invoices, emitters, settings } = params;
  const source = getFiscalSettingsSource(unit.id, settings);
  const unitEmitter = emitters.find(e => e.type === 'company' && e.active && e.unitId === unit.id);
  const inheritedEmitter = emitters.find(e => e.type === 'company' && e.active && !e.unitId);
  const emitter = unitEmitter || inheritedEmitter;

  const hasEmitter = !!emitter?.cnpj;
  const hasApi = !!settings?.apiProvider && settings.apiProvider !== 'none' && !!(settings.apiKey || emitter?.focusNfeToken);
  const certificateDays = getCertificateDays(emitter);
  const hasCertificate = !!emitter?.certificateFile || emitter?.certificateStatus === 'valid';
  const hasNfse = hasEmitter && !!emitter?.municipalRegistration && !!emitter?.ibgeMunicipio;
  const hasNfce = hasEmitter && !!emitter?.stateRegistration;

  const authorized = invoices.filter(inv => inv.status === 'authorized');
  const pending = invoices.filter(inv => ['draft', 'queued', 'processing'].includes(inv.status));
  const rejected = invoices.filter(inv => inv.status === 'rejected');
  const stuckProcessing = invoices.filter(inv => {
    if (inv.status !== 'processing') return false;
    const updated = new Date(inv.updatedAt || inv.createdAt);
    return !Number.isNaN(updated.getTime()) && Date.now() - updated.getTime() > 2 * 60 * 60 * 1000;
  });

  const issues: FiscalHealthIssue[] = [];
  if (!hasEmitter) issues.push({ id: 'emitter', label: 'Emitente não configurado', severity: 'blocked' });
  if (!hasApi) issues.push({ id: 'api', label: 'API fiscal sem provedor ou chave', severity: 'blocked' });
  if (!hasCertificate) issues.push({ id: 'certificate', label: 'Certificado digital ausente', severity: 'attention' });
  if (certificateDays !== undefined && certificateDays < 0) {
    issues.push({ id: 'certificate-expired', label: 'Certificado digital vencido', severity: 'blocked' });
  } else if (certificateDays !== undefined && certificateDays <= 30) {
    issues.push({ id: 'certificate-expiring', label: `Certificado vence em ${certificateDays} dia(s)`, severity: 'attention' });
  }
  if (!hasNfse) issues.push({ id: 'nfse', label: 'NFS-e incompleta: inscrição municipal ou IBGE ausente', severity: 'attention' });
  if (settings?.apiEnvironment === 'production' && !hasCertificate) {
    issues.push({ id: 'production-cert', label: 'Produção exige certificado válido', severity: 'blocked' });
  }
  if (rejected.length > 0) issues.push({ id: 'rejected', label: `${rejected.length} nota(s) rejeitada(s)`, severity: 'attention' });
  if (stuckProcessing.length > 0) issues.push({ id: 'stuck', label: `${stuckProcessing.length} nota(s) processando há mais de 2h`, severity: 'attention' });

  const hasBlocked = issues.some(issue => issue.severity === 'blocked');
  const level: FiscalHealthLevel = hasBlocked ? 'blocked' : issues.length > 0 ? 'attention' : 'ready';
  const forecastRevenue = params.forecastRevenue ?? pending.reduce((sum, inv) => sum + inv.totalAmount, 0);
  const authorizedRevenue = authorized.reduce((sum, inv) => sum + inv.totalAmount, 0);

  return {
    unit,
    level,
    label: level === 'ready' ? 'Pronta' : level === 'attention' ? 'Atenção' : 'Bloqueada',
    source,
    emitter,
    settings,
    hasEmitter,
    hasApi,
    hasCertificate,
    hasNfse,
    hasNfce,
    certificateDays,
    issues,
    authorizedRevenue,
    forecastRevenue,
    estimatedDeductions: estimateFiscalDeductions(forecastRevenue, settings, emitter),
    rejectedCount: rejected.length,
    stuckProcessingCount: stuckProcessing.length,
    pendingCount: pending.length,
  };
}
