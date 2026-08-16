import React, { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Clock, FileText, Receipt, Settings, Shield, XCircle } from 'lucide-react';
import { Unit } from '../../types';
import { getEmitters, getFiscalSettings, getInvoices } from '../../lib/dataService';
import { buildFiscalUnitHealth, FiscalUnitHealth, formatFiscalCurrency } from '../../lib/fiscalHealth';

interface Props {
  units: Unit[];
  onNavigateConfig: (unitId: string) => void;
}

const LEVEL_STYLE = {
  ready: { icon: CheckCircle2, badge: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20', bar: 'bg-emerald-500' },
  attention: { icon: AlertTriangle, badge: 'bg-amber-500/10 text-amber-600 border-amber-500/20', bar: 'bg-amber-500' },
  blocked: { icon: XCircle, badge: 'bg-red-500/10 text-red-500 border-red-500/20', bar: 'bg-red-500' },
};

export default function PainelFiscal({ units, onNavigateConfig }: Props) {
  const [health, setHealth] = useState<FiscalUnitHealth[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    async function loadAll() {
      setLoading(true);
      const activeUnits = units.filter(unit => unit.status === 'active');
      const next = await Promise.all(activeUnits.map(async unit => {
        const [invoices, emitters, settings] = await Promise.all([
          getInvoices(unit.id),
          getEmitters(unit.id),
          getFiscalSettings(unit.id),
        ]);
        return buildFiscalUnitHealth({ unit, invoices, emitters, settings });
      }));
      if (alive) {
        setHealth(next);
        setLoading(false);
      }
    }
    loadAll();
    return () => { alive = false; };
  }, [units]);

  const totals = health.reduce((acc, item) => {
    acc.authorized += item.authorizedRevenue;
    acc.forecast += item.forecastRevenue;
    acc.deductions += item.estimatedDeductions;
    acc.blocked += item.level === 'blocked' ? 1 : 0;
    acc.attention += item.level === 'attention' ? 1 : 0;
    return acc;
  }, { authorized: 0, forecast: 0, deductions: 0, blocked: 0, attention: 0 });

  if (loading) {
    return (
      <div className="rounded-lg border border-border bg-card p-12 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <p className="mt-3 text-sm text-muted-foreground">Carregando saúde fiscal das unidades...</p>
      </div>
    );
  }

  if (health.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card p-12 text-center">
        <Building2 size={44} className="mx-auto mb-3 text-muted-foreground opacity-40" />
        <p className="text-sm font-bold text-foreground">Nenhuma unidade ativa</p>
        <p className="mt-1 text-sm text-muted-foreground">Cadastre unidades para configurar emissão fiscal por filial.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5 overflow-hidden relative">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary/10 to-transparent" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-lg font-bold text-foreground">Saúde fiscal por unidade</h2>
            <p className="mt-1 text-sm text-muted-foreground">Status real de emitente, API, certificado e fila fiscal.</p>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Summary label="Faturado" value={formatFiscalCurrency(totals.authorized)} />
            <Summary label="Previsão" value={formatFiscalCurrency(totals.forecast)} />
            <Summary label="Dedução est." value={formatFiscalCurrency(totals.deductions)} />
            <Summary label="Alertas" value={`${totals.blocked + totals.attention}`} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {health.map(item => {
          const style = LEVEL_STYLE[item.level];
          const Icon = style.icon;
          const checklist = [
            { label: 'Emitente', ok: item.hasEmitter },
            { label: 'API Focus', ok: item.hasApi },
            { label: 'Certificado', ok: item.hasCertificate },
            { label: 'NFS-e', ok: item.hasNfse },
            { label: 'NFC-e', ok: item.hasNfce },
          ];

          return (
            <article key={item.unit.id} className="rounded-lg border border-border bg-card p-5 sm:p-6">
              <div className={`mb-5 h-1 rounded-full ${style.bar}`} />
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-base font-bold text-foreground">{item.unit.tradeName || item.unit.name}</h3>
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${style.badge}`}>
                      <Icon size={12} /> {item.label}
                    </span>
                    <span className="rounded-full border border-input bg-muted/20 px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      {item.source === 'own' ? 'Configuração própria' : item.source === 'inherited' ? 'Herdando global' : 'Sem configuração'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{item.unit.cnpj || 'CNPJ não cadastrado'} • {item.unit.city}/{item.unit.state}</p>
                </div>
                <button onClick={() => onNavigateConfig(item.unit.id)} className="h-10 rounded-full border border-input px-4 text-sm font-bold text-foreground hover:bg-muted inline-flex shrink-0 items-center justify-center gap-2">
                  <Settings size={15} /> Configurar
                </button>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Metric icon={<Receipt size={15} />} label="Autorizado" value={formatFiscalCurrency(item.authorizedRevenue)} />
                <Metric icon={<FileText size={15} />} label="Previsão" value={formatFiscalCurrency(item.forecastRevenue)} />
                <Metric icon={<Shield size={15} />} label="Dedução est." value={formatFiscalCurrency(item.estimatedDeductions)} />
                <Metric icon={<Clock size={15} />} label="Processando +2h" value={String(item.stuckProcessingCount)} />
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {checklist.map(check => (
                  <div key={check.label} className="rounded-lg border border-border bg-muted/20 p-2">
                    <div className="flex items-center gap-1.5">
                      {check.ok ? <CheckCircle2 size={13} className="text-emerald-500" /> : <AlertTriangle size={13} className="text-amber-500" />}
                      <span className="text-xs font-bold text-foreground">{check.label}</span>
                    </div>
                  </div>
                ))}
              </div>

              {item.issues.length > 0 && (
                <div className="mt-5 space-y-2">
                  {item.issues.slice(0, 4).map(issue => (
                    <div key={issue.id} className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs font-semibold text-muted-foreground">
                      {issue.label}
                    </div>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 px-3 py-2">
      <p className="text-[10px] font-bold uppercase text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg bg-muted/20 p-3">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
        <span className="text-primary">{icon}</span>
        {label}
      </div>
      <p className="mt-1 text-sm font-bold text-foreground">{value}</p>
    </div>
  );
}
