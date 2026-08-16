import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  Calculator,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FileText,
  Filter,
  Landmark,
  Minus,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { CustomDropdown } from '../components/CustomDropdown';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../components/Toast';
import { useAppData } from '../hooks/useAppData';
import { usePermissions } from '../hooks/usePermissions';
import { useSelectedUnit } from '../context/UnitContext';
import { formatCurrency } from '../utils';
import { getPayrollPreCloseAudit, saveCommission, savePaymentRecord, saveWithdrawal } from '../lib/dataService';
import type { Commission, PaymentRecord, PayrollPreCloseAudit, TeamMember, Unit, Withdrawal } from '../types';

type PageTab = 'dashboard' | 'employees' | 'history' | 'audit';
type ContractType = NonNullable<TeamMember['contractType']>;
type ContractFilter = 'all' | ContractType;
type StatusFilter = 'all' | 'paid' | 'pending' | 'blocked';
type PaymentMethod = 'pix' | 'transfer' | 'cash';

interface FolhaPagamentoProps {
  members: TeamMember[];
  currentUser: TeamMember | null;
  [key: string]: unknown;
}

interface PayrollBreakdown {
  member: TeamMember;
  contractType: ContractType;
  baseSalary: number;
  commissions: number;
  pendingCommissions: number;
  grossSalary: number;
  inss: number;
  irrf: number;
  fgts: number;
  employerInss: number;
  rat: number;
  terceiros: number;
  deductions: number;
  netSalary: number;
  totalCost: number;
  payment?: PaymentRecord;
  paid: boolean;
  blocked: boolean;
  alerts: string[];
}

const INSS_2026 = [
  { max: 1621.00, rate: 0.075 },
  { max: 2902.84, rate: 0.09 },
  { max: 4354.27, rate: 0.12 },
  { max: 8475.55, rate: 0.14 },
];

const IRRF_2026 = [
  { min: 0, max: 2428.80, rate: 0, deduction: 0 },
  { min: 2428.81, max: 2826.65, rate: 0.075, deduction: 182.16 },
  { min: 2826.66, max: 3751.05, rate: 0.15, deduction: 394.16 },
  { min: 3751.06, max: 4664.68, rate: 0.225, deduction: 675.49 },
  { min: 4664.69, max: Infinity, rate: 0.275, deduction: 908.73 },
];

const IRRF_SIMPLIFIED_DEDUCTION_2026 = 607.20;
const FGTS_CLT_RATE = 0.08;

const inputCls = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50';
const labelCls = 'mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground';
const primaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const secondaryBtn = 'inline-flex h-10 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const iconBtn = 'inline-flex h-10 w-10 items-center justify-center rounded-full border border-input bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60';
const footerPrimaryBtn = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60';
const footerSecondaryBtn = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-input bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted';

const getMemberKeys = (member?: TeamMember | null) =>
  [member?.id, member?.teamMemberId].filter(Boolean).map(String);

const recordBelongsToMember = (record: { employeeId?: string; teamMemberId?: string }, member?: TeamMember | null) =>
  [record.employeeId, record.teamMemberId].filter(Boolean).some(key => getMemberKeys(member).includes(String(key)));

const monthKey = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const formatPeriod = (period: string) => {
  const [year, month] = period.split('-').map(Number);
  if (!year || !month) return period;
  return new Date(year, month - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};

const formatShortDate = (value?: string) => {
  if (!value) return '-';
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString('pt-BR');
};

const roleLabels: Record<TeamMember['role'], string> = {
  Admin: 'Administrador',
  Manager: 'Gerente',
  'Sales Executive': 'Vendas',
  Support: 'Suporte',
  Technician: 'T\u00e9cnico',
  Attendant: 'Atendente',
};

const contractLabels: Record<ContractType, string> = {
  CLT: 'CLT',
  PJ: 'PJ',
  MEI: 'MEI',
  Estágio: 'Estágio',
  Informal: 'Informal',
};

const calculateINSS = (salary: number) => {
  let total = 0;
  let previousMax = 0;
  for (const bracket of INSS_2026) {
    if (salary <= previousMax) break;
    const taxable = Math.min(salary, bracket.max) - previousMax;
    total += taxable * bracket.rate;
    previousMax = bracket.max;
  }
  return Math.round(total * 100) / 100;
};

const calculateIRRF = (base: number) => {
  const adjusted = Math.max(0, base - IRRF_SIMPLIFIED_DEDUCTION_2026);
  const bracket = IRRF_2026.find(item => adjusted >= item.min && adjusted <= item.max) || IRRF_2026[IRRF_2026.length - 1];
  return Math.max(0, Math.round((adjusted * bracket.rate - bracket.deduction) * 100) / 100);
};

const isCLT = (member: TeamMember) => (member.contractType || 'CLT') === 'CLT';
const isContractor = (member: TeamMember) => ['PJ', 'MEI', 'Informal'].includes(member.contractType || '');

export const FolhaPagamento: React.FC<FolhaPagamentoProps> = ({ members, currentUser }) => {
  const {
    commissions,
    withdrawals,
    paymentRecords,
    settings,
    units,
    unitMembers,
    permissions: contextPermissions,
    refresh,
    loading,
  } = useAppData();
  const { selectedUnitId, selectedUnit, isFiltering } = useSelectedUnit();
  const { can, isAdminOrManager } = usePermissions(currentUser, contextPermissions);
  const toast = useToast();

  const canManagePayroll = can('edit', 'payroll') || isAdminOrManager;
  const activeUnitId = isFiltering ? selectedUnitId : undefined;

  const [activeTab, setActiveTab] = useState<PageTab>('dashboard');
  const [selectedPeriod, setSelectedPeriod] = useState(monthKey());
  const [searchQuery, setSearchQuery] = useState('');
  const [contractFilter, setContractFilter] = useState<ContractFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [isCommissionModalOpen, setIsCommissionModalOpen] = useState(false);
  const [isDeductionModalOpen, setIsDeductionModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isPayslipModalOpen, setIsPayslipModalOpen] = useState(false);
  const [formAmount, setFormAmount] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [deductionReason, setDeductionReason] = useState<Withdrawal['reason']>('deduction');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [saving, setSaving] = useState(false);
  const [payrollAudit, setPayrollAudit] = useState<PayrollPreCloseAudit | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const currentMember = useMemo(() => {
    if (!currentUser) return null;
    return members.find(member => member.id === currentUser.id)
      || members.find(member => currentUser.email && member.email === currentUser.email)
      || null;
  }, [currentUser, members]);

  const visibleMembers = useMemo(() => {
    if (canManagePayroll) return members;
    if (currentMember) return members.filter(member => member.id === currentMember.id);
    return members.filter(member => member.id === currentUser?.id);
  }, [canManagePayroll, currentMember, currentUser?.id, members]);

  useEffect(() => {
    let alive = true;
    setAuditLoading(true);
    getPayrollPreCloseAudit(selectedPeriod, activeUnitId)
      .then(result => {
        if (alive) setPayrollAudit(result);
      })
      .finally(() => {
        if (alive) setAuditLoading(false);
      });
    return () => { alive = false; };
  }, [activeUnitId, commissions, paymentRecords, selectedPeriod, withdrawals]);

  const paymentDay = settings?.financial?.paymentDay || 5;
  const employerTaxes = settings?.financial?.taxes || { inssEmployer: 0.20, fgts: FGTS_CLT_RATE, rat: 0.02, terceiros: 0.058 };

  const paymentMatchesUnit = (record: PaymentRecord) => {
    if (!activeUnitId) return true;
    return record.unitId === activeUnitId || Boolean(record.scopeUnitIds?.includes(activeUnitId));
  };

  const periodPayments = useMemo(() =>
    paymentRecords.filter(record =>
      record.period === selectedPeriod
      && paymentMatchesUnit(record)
    ),
  [activeUnitId, paymentRecords, selectedPeriod]);

  const getPayroll = (member: TeamMember): PayrollBreakdown => {
    const memberCommissions = commissions.filter(item =>
      recordBelongsToMember(item as Commission & { teamMemberId?: string }, member)
      && item.period === selectedPeriod
      && (!activeUnitId || item.unitId === activeUnitId)
    );
    const memberWithdrawals = withdrawals.filter(item =>
      recordBelongsToMember(item as Withdrawal & { teamMemberId?: string }, member)
      && item.date?.startsWith(selectedPeriod)
      && (!activeUnitId || item.unitId === activeUnitId)
    );
    const payableCommissions = memberCommissions.filter(item => (item.status || 'pending') === 'pending');
    const payableWithdrawals = memberWithdrawals.filter(item => item.status === 'approved' && !item.compensatedAt);
    const payment = periodPayments.find(record => recordBelongsToMember(record as PaymentRecord & { teamMemberId?: string }, member));
    const baseSalary = Number(member.salary ?? member.baseSalary ?? 0);
    const commissionsTotal = payableCommissions.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const pendingCommissions = commissionsTotal;
    const deductions = payableWithdrawals.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const grossSalary = baseSalary + commissionsTotal;
    const statutory = isCLT(member);
    const inss = statutory ? calculateINSS(grossSalary) : 0;
    const irrf = statutory ? calculateIRRF(grossSalary - inss) : 0;
    const fgts = statutory ? grossSalary * (employerTaxes.fgts ?? FGTS_CLT_RATE) : 0;
    const employerInss = statutory ? grossSalary * (employerTaxes.inssEmployer ?? 0.20) : 0;
    const rat = statutory ? grossSalary * (employerTaxes.rat ?? 0.02) : 0;
    const terceiros = statutory ? grossSalary * (employerTaxes.terceiros ?? 0.058) : 0;
    const netSalary = grossSalary - inss - irrf - deductions;
    const totalCost = grossSalary + fgts + employerInss + rat + terceiros;
    const auditBlockers = payrollAudit?.insights.filter(item =>
      item.severity === 'critical'
      && (!item.affectedIds?.length || item.affectedIds.includes(member.id) || getMemberKeys(member).some(key => item.affectedIds?.includes(key)))
    ) || [];
    const alerts = [
      isCLT(member) && baseSalary <= 0 ? 'Salário base CLT não configurado' : '',
      grossSalary <= 0 ? 'Sem valor bruto a pagar no período' : '',
      pendingCommissions > 0 ? 'Há comissões pendentes no período' : '',
      payment ? 'Pagamento já registrado para este período' : '',
      netSalary < 0 ? 'Líquido negativo após descontos' : '',
      statutory && grossSalary > 0 ? 'Conferir rubricas no eSocial/FGTS Digital' : '',
      isContractor(member) ? 'Exigir nota fiscal ou recibo antes do pagamento' : '',
      member.contractType === 'MEI' ? 'Conferir limite e atividade permitida do MEI' : '',
      auditBlockers[0]?.reason || '',
    ].filter(Boolean);
    return {
      member,
      contractType: member.contractType || 'CLT',
      baseSalary,
      commissions: commissionsTotal,
      pendingCommissions,
      grossSalary,
      inss,
      irrf,
      fgts,
      employerInss,
      rat,
      terceiros,
      deductions,
      netSalary,
      totalCost,
      payment,
      paid: payment?.status === 'paid',
      blocked: auditBlockers.length > 0 || netSalary < 0 || grossSalary <= 0,
      alerts,
    };
  };

  const payrollRows = useMemo(() => visibleMembers.map(getPayroll), [
    activeUnitId,
    commissions,
    employerTaxes.fgts,
    employerTaxes.inssEmployer,
    employerTaxes.rat,
    employerTaxes.terceiros,
    payrollAudit,
    periodPayments,
    selectedPeriod,
    visibleMembers,
    withdrawals,
  ]);

  const filteredRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return payrollRows.filter(row => {
      if (contractFilter !== 'all' && row.contractType !== contractFilter) return false;
      if (statusFilter === 'paid' && !row.paid) return false;
      if (statusFilter === 'pending' && row.paid) return false;
      if (statusFilter === 'blocked' && !row.blocked) return false;
      if (query && ![row.member.name, row.member.email, row.member.role, row.contractType, row.alerts.join(' ')]
        .some(value => String(value || '').toLowerCase().includes(query))) return false;
      return true;
    });
  }, [contractFilter, payrollRows, searchQuery, statusFilter]);

  const stats = useMemo(() => ({
    gross: payrollRows.reduce((sum, row) => sum + row.grossSalary, 0),
    net: payrollRows.reduce((sum, row) => sum + row.netSalary, 0),
    cost: payrollRows.reduce((sum, row) => sum + row.totalCost, 0),
    commissions: payrollRows.reduce((sum, row) => sum + row.commissions, 0),
    taxes: payrollRows.reduce((sum, row) => sum + row.inss + row.irrf + row.fgts + row.employerInss + row.rat + row.terceiros, 0),
    paid: payrollRows.filter(row => row.paid).length,
    blocked: payrollRows.filter(row => row.blocked).length,
    clt: payrollRows.filter(row => row.contractType === 'CLT').length,
    contractors: payrollRows.filter(row => isContractor(row.member)).length,
  }), [payrollRows]);

  const selectedRow = payrollRows.find(row => row.member.id === selectedEmployeeId) || null;
  const hasActiveFilters = Boolean(searchQuery || contractFilter !== 'all' || statusFilter !== 'all');
  const dueDate = new Date(Number(selectedPeriod.slice(0, 4)), Number(selectedPeriod.slice(5, 7)) - 1, paymentDay);
  const daysUntilPayment = Math.ceil((dueDate.getTime() - new Date().getTime()) / 86400000);
  const company = settings?.company;
  const formatUnitAddress = (unit?: Unit) => {
    if (!unit) return '';
    const cityState = [unit.city, unit.state].filter(Boolean).join('/');
    return [unit.address, cityState, unit.zip].filter(Boolean).join(' - ');
  };
  const findUnit = (unitId?: string) => unitId ? units.find(unit => unit.id === unitId) : undefined;
  const getPayslipUnit = (row: PayrollBreakdown) => {
    if (activeUnitId) return selectedUnit || findUnit(activeUnitId);
    const paymentUnit = findUnit(row.payment?.unitId);
    if (paymentUnit) return paymentUnit;
    const scopedIds = (row.payment?.scopeUnitIds || []).filter(Boolean);
    if (scopedIds.length === 1) return findUnit(scopedIds[0]);
    const memberKeys = getMemberKeys(row.member);
    const links = unitMembers.filter(link => memberKeys.includes(link.userId));
    const primaryLink = links.find(link => link.isPrimary) || (links.length === 1 ? links[0] : undefined);
    return findUnit(primaryLink?.unitId);
  };
  const getPayslipEmployer = (row: PayrollBreakdown) => {
    const unit = getPayslipUnit(row);
    return {
      name: unit?.tradeName || unit?.name || company?.tradeName || company?.name || 'Artefact Ink',
      cnpj: unit?.cnpj || company?.cnpj,
      address: formatUnitAddress(unit) || company?.address,
      unitName: unit ? (unit.tradeName || unit.name) : '',
    };
  };

  const memberOptions = useMemo(() =>
    visibleMembers.map(member => ({ value: member.id, label: member.name, icon: <User className="h-3 w-3" /> })),
  [visibleMembers]);

  const openCommissionModal = (memberId?: string) => {
    setSelectedEmployeeId(memberId || visibleMembers[0]?.id || '');
    setFormAmount('');
    setFormDescription('');
    setIsCommissionModalOpen(true);
  };

  const openDeductionModal = (memberId?: string, reason: Withdrawal['reason'] = 'deduction') => {
    setSelectedEmployeeId(memberId || visibleMembers[0]?.id || '');
    setFormAmount('');
    setFormDescription('');
    setDeductionReason(reason);
    setIsDeductionModalOpen(true);
  };

  const openPaymentModal = (memberId: string) => {
    setSelectedEmployeeId(memberId);
    setPaymentMethod('pix');
    setPaymentNotes('');
    setTransactionId('');
    setIsPaymentModalOpen(true);
  };

  const closeForms = () => {
    setIsCommissionModalOpen(false);
    setIsDeductionModalOpen(false);
    setIsPaymentModalOpen(false);
    setSaving(false);
  };

  const handleAddCommission = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedEmployeeId || Number(formAmount) <= 0) return;
    setSaving(true);
    const commission: Commission = {
      id: `comm-${crypto.randomUUID()}`,
      employeeId: selectedEmployeeId,
      amount: Number(formAmount),
      source: formDescription || 'Ajuste manual da folha',
      period: selectedPeriod,
      status: 'pending',
      unitId: activeUnitId,
      sourceType: 'manual_adjustment',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = await saveCommission(commission);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar comissão', result.error || 'Não foi possível lançar a comissão.');
      return;
    }
    await refresh();
    closeForms();
    toast.success('Comissão adicionada');
  };

  const handleAddDeduction = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedEmployeeId || Number(formAmount) <= 0) return;
    setSaving(true);
    const withdrawal: Withdrawal = {
      id: `with-${crypto.randomUUID()}`,
      employeeId: selectedEmployeeId,
      amount: Number(formAmount),
      reason: deductionReason,
      description: formDescription || 'Desconto manual da folha',
      date: `${selectedPeriod}-${String(new Date().getDate()).padStart(2, '0')}`,
      status: 'approved',
      unitId: activeUnitId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = await saveWithdrawal(withdrawal);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao salvar desconto', result.error || 'Não foi possível lançar o desconto.');
      return;
    }
    await refresh();
    closeForms();
    toast.success('Desconto adicionado');
  };

  const handleAdvance = async (row: PayrollBreakdown) => {
    const amount = Math.max(0, row.baseSalary * 0.5);
    if (amount <= 0) return;
    setSelectedEmployeeId(row.member.id);
    setSaving(true);
    const result = await saveWithdrawal({
      id: `with-${crypto.randomUUID()}`,
      employeeId: row.member.id,
      amount,
      reason: 'advance',
      description: `Adiantamento quinzenal - ${selectedPeriod}`,
      date: `${selectedPeriod}-15`,
      status: 'approved',
      unitId: activeUnitId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao registrar adiantamento', result.error || 'Não foi possível lançar o adiantamento.');
      return;
    }
    await refresh();
    toast.success('Adiantamento registrado');
  };

  const handleConfirmPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedRow || selectedRow.blocked || selectedRow.paid) return;
    setSaving(true);
    const includedCommissions = commissions.filter(item =>
      recordBelongsToMember(item as Commission & { teamMemberId?: string }, selectedRow.member)
      && item.period === selectedPeriod
      && (!activeUnitId || item.unitId === activeUnitId)
      && (item.status || 'pending') === 'pending'
    );
    const includedWithdrawals = withdrawals.filter(item =>
      recordBelongsToMember(item as Withdrawal & { teamMemberId?: string }, selectedRow.member)
      && item.date?.startsWith(selectedPeriod)
      && (!activeUnitId || item.unitId === activeUnitId)
      && item.status === 'approved'
      && !item.compensatedAt
    );
    const scopeUnitIds = activeUnitId
      ? [activeUnitId]
      : Array.from(new Set([
          ...includedCommissions.map(item => item.unitId).filter(Boolean),
          ...includedWithdrawals.map(item => item.unitId).filter(Boolean),
        ])) as string[];
    const record: PaymentRecord = {
      id: `pay-${selectedRow.member.id}-${selectedPeriod}-${activeUnitId || 'global'}`,
      employeeId: selectedRow.member.id,
      teamMemberId: selectedRow.member.teamMemberId,
      unitId: activeUnitId,
      scopeUnitIds,
      commissionIds: includedCommissions.map(item => item.id),
      withdrawalIds: includedWithdrawals.map(item => item.id),
      period: selectedPeriod,
      grossSalary: selectedRow.grossSalary,
      netSalary: selectedRow.netSalary,
      inss: selectedRow.inss,
      irrf: selectedRow.irrf,
      fgts: selectedRow.fgts,
      commissions: selectedRow.commissions,
      deductions: selectedRow.deductions,
      status: 'paid',
      paymentMethod,
      paidAt: new Date().toISOString(),
      paidBy: currentUser?.id || 'admin',
      transactionId: transactionId || undefined,
      notes: paymentNotes || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = await savePaymentRecord(record);
    setSaving(false);
    if (!result.success) {
      toast.error('Erro ao registrar pagamento', result.error || 'Não foi possível registrar o pagamento.');
      return;
    }
    await refresh();
    closeForms();
    toast.success('Pagamento registrado');
  };

  const clearFilters = () => {
    setSearchQuery('');
    setContractFilter('all');
    setStatusFilter('all');
  };

  const buildPayslipRows = (row: PayrollBreakdown) => {
    const earnings = [
      { code: '001', description: row.contractType === 'CLT' ? 'Salário contratual' : 'Remuneração contratada', reference: row.contractType === 'CLT' ? '30 dias' : contractLabels[row.contractType], amount: row.baseSalary },
      { code: '120', description: 'Comissões e variáveis', reference: formatPeriod(selectedPeriod), amount: row.commissions },
    ].filter(item => item.amount > 0 || item.code === '001');

    const deductions = [
      { code: '501', description: 'INSS empregado', reference: row.inss > 0 ? 'Tabela progressiva' : '-', amount: row.inss },
      { code: '502', description: 'IRRF', reference: row.irrf > 0 ? 'Tabela mensal' : '-', amount: row.irrf },
      { code: '510', description: 'Adiantamentos e descontos', reference: 'Ajustes aprovados', amount: row.deductions },
    ].filter(item => item.amount > 0);

    return { earnings, deductions };
  };

  const renderStatus = (row: PayrollBreakdown) => {
    if (row.paid) return <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-xs font-bold text-emerald-400"><CheckCircle2 className="h-3 w-3" /> Pago</span>;
    if (row.blocked) return <span className="inline-flex items-center gap-1 rounded-full border border-red-500/25 bg-red-500/10 px-2 py-1 text-xs font-bold text-red-400"><AlertCircle className="h-3 w-3" /> Bloqueado</span>;
    return <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-400"><Clock className="h-3 w-3" /> Pendente</span>;
  };

  const renderEmptyState = (title: string, description: string) => (
    <div className="rounded-lg border border-border bg-card p-8 text-center">
      <Wallet className="mx-auto h-10 w-10 text-muted-foreground" />
      <p className="mt-3 text-sm font-bold text-foreground">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
    </div>
  );

  const renderEmployeeCard = (row: PayrollBreakdown) => (
    <div key={row.member.id} className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-foreground">{row.member.name}</p>
          <p className="text-xs text-muted-foreground">{roleLabels[row.member.role]} · {contractLabels[row.contractType]}</p>
        </div>
        {renderStatus(row)}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-border bg-muted/20 p-2">
          <p className="text-sm font-bold text-foreground">{formatCurrency(row.grossSalary)}</p>
          <p className="text-xs text-muted-foreground">Bruto</p>
        </div>
        <div className="rounded-lg border border-border bg-muted/20 p-2">
          <p className="text-sm font-bold text-emerald-400">{formatCurrency(row.netSalary)}</p>
          <p className="text-xs text-muted-foreground">Líquido</p>
        </div>
      </div>
      {row.alerts[0] && <p className="mt-3 text-xs text-muted-foreground">{row.alerts[0]}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => { setSelectedEmployeeId(row.member.id); setIsPayslipModalOpen(true); }} className={secondaryBtn}>
          <FileText className="h-4 w-4" /> Resumo
        </button>
        {canManagePayroll && !row.paid && (
          <button type="button" onClick={() => openPaymentModal(row.member.id)} disabled={row.blocked} className={primaryBtn}>
            <CreditCard className="h-4 w-4" /> Pagar
          </button>
        )}
      </div>
    </div>
  );

  const renderDashboard = () => (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-foreground">Fechamento operacional</p>
              <p className="text-xs text-muted-foreground">Simulação de folha por regime, comissões, descontos, encargos e bloqueios antes do pagamento.</p>
            </div>
            <Calculator className="h-5 w-5 text-primary" />
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Pagamento</p>
              <p className="text-lg font-bold text-foreground">Dia {paymentDay}</p>
              <p className="text-xs text-muted-foreground">{daysUntilPayment >= 0 ? `${daysUntilPayment} dia(s) até o vencimento` : 'Competência vencida'}</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Regimes</p>
              <p className="text-lg font-bold text-foreground">{stats.clt} CLT · {stats.contractors} PJ/MEI</p>
              <p className="text-xs text-muted-foreground">Cálculo muda por contrato</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/20 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Auditoria</p>
              <p className="text-lg font-bold text-foreground">{payrollAudit?.blockingCount || 0} bloqueio(s)</p>
              <p className="text-xs text-muted-foreground">{payrollAudit?.warningCount || 0} alerta(s)</p>
            </div>
          </div>
          <div className="mt-4 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3">
            <p className="text-sm font-bold text-foreground">Premissas de cálculo</p>
            <p className="mt-1 text-xs text-muted-foreground">CLT usa INSS progressivo 2026, IRRF 2026 com desconto simplificado mensal e FGTS patronal. PJ/MEI/Informal entram como pagamento por prestação, sem encargos trabalhistas automáticos nesta simulação.</p>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Composição</p>
          <div className="mt-3 space-y-3">
            {[
              ['Bruto', stats.gross],
              ['Comissões', stats.commissions],
              ['Encargos e retenções', stats.taxes],
              ['Líquido a pagar', stats.net],
              ['Custo empresa', stats.cost],
            ].map(([label, value]) => (
              <div key={String(label)} className="flex items-center justify-between gap-3 border-b border-border pb-2 last:border-0 last:pb-0">
                <span className="text-xs text-muted-foreground">{String(label)}</span>
                <span className="text-sm font-bold text-foreground">{formatCurrency(Number(value))}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Alertas inteligentes</p>
          <div className="mt-3 space-y-2">
            {payrollRows.filter(row => row.alerts.length > 0).slice(0, 5).map(row => (
              <div key={row.member.id} className="rounded-lg border border-border bg-muted/20 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-foreground">{row.member.name}</p>
                    <p className="text-xs text-muted-foreground">{row.alerts[0]}</p>
                  </div>
                  {renderStatus(row)}
                </div>
              </div>
            ))}
            {payrollRows.filter(row => row.alerts.length > 0).length === 0 && renderEmptyState('Sem alertas de folha', 'Nenhum bloqueio ou pendência encontrado para esta competência.')}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="text-sm font-bold text-foreground">Obrigações e documentos</p>
          <div className="mt-3 space-y-2">
            {[
              { title: 'CLT', desc: 'Conferir eSocial, rubricas, INSS, IRRF e FGTS Digital antes de quitar.', icon: ShieldCheck },
              { title: 'PJ', desc: 'Anexar nota fiscal ou recibo e validar contrato/prestação antes do pagamento.', icon: ReceiptText },
              { title: 'MEI', desc: 'Conferir DAS, limite anual e atividade permitida para evitar risco de enquadramento.', icon: Landmark },
            ].map(item => (
              <div key={item.title} className="flex gap-3 rounded-lg border border-border bg-muted/20 p-3">
                <item.icon className="mt-0.5 h-4 w-4 text-primary" />
                <div>
                  <p className="text-sm font-bold text-foreground">{item.title}</p>
                  <p className="text-xs text-muted-foreground">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  const renderEmployees = () => (
    <div className="space-y-3">
      <div className="hidden overflow-hidden rounded-lg border border-border bg-card lg:block">
        <div className="grid grid-cols-[1.4fr_0.7fr_0.9fr_0.9fr_0.9fr_0.9fr_0.8fr] bg-muted/20 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          <span>Funcionário</span>
          <span>Regime</span>
          <span>Bruto</span>
          <span>Comissão</span>
          <span>Descontos</span>
          <span>Líquido</span>
          <span className="text-right">Ações</span>
        </div>
        {filteredRows.map(row => (
          <div key={row.member.id} className="grid grid-cols-[1.4fr_0.7fr_0.9fr_0.9fr_0.9fr_0.9fr_0.8fr] items-center border-t border-border px-4 py-3 text-sm hover:bg-muted/20">
            <div>
              <p className="font-bold text-foreground">{row.member.name}</p>
              <p className="text-xs text-muted-foreground">{row.member.email}</p>
            </div>
            <span className="text-muted-foreground">{contractLabels[row.contractType]}</span>
            <span className="font-bold text-foreground">{formatCurrency(row.grossSalary)}</span>
            <span className={row.commissions > 0 ? 'font-bold text-emerald-400' : 'text-muted-foreground'}>{row.commissions > 0 ? formatCurrency(row.commissions) : '-'}</span>
            <span className={row.deductions + row.inss + row.irrf > 0 ? 'font-bold text-red-400' : 'text-muted-foreground'}>{row.deductions + row.inss + row.irrf > 0 ? formatCurrency(row.deductions + row.inss + row.irrf) : '-'}</span>
            <span className="font-bold text-emerald-400">{formatCurrency(row.netSalary)}</span>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setSelectedEmployeeId(row.member.id); setIsPayslipModalOpen(true); }} className={iconBtn} aria-label="Ver resumo"><FileText className="h-4 w-4" /></button>
              {canManagePayroll && !row.paid && <button type="button" onClick={() => openPaymentModal(row.member.id)} disabled={row.blocked} className={iconBtn} aria-label="Pagar"><CreditCard className="h-4 w-4" /></button>}
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-3 lg:hidden">{filteredRows.map(renderEmployeeCard)}</div>
      {filteredRows.length === 0 && renderEmptyState(hasActiveFilters ? 'Nenhum resultado para os filtros' : 'Nenhum funcionário na folha', hasActiveFilters ? 'Ajuste a busca, regime ou status para continuar.' : 'Cadastre funcionários ou selecione outra unidade.')}
    </div>
  );

  const renderHistory = () => {
    const records = paymentRecords
      .filter(paymentMatchesUnit)
      .sort((a, b) => new Date(b.paidAt || b.createdAt).getTime() - new Date(a.paidAt || a.createdAt).getTime());
    return (
      <div className="space-y-3">
        {records.map(record => {
          const member = members.find(item => recordBelongsToMember(record as PaymentRecord & { teamMemberId?: string }, item));
          return (
            <div key={record.id} className="rounded-lg border border-border bg-card p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold text-foreground">{member?.name || 'Funcionário não vinculado'}</p>
                  <p className="text-xs text-muted-foreground">{formatPeriod(record.period)} · {record.paymentMethod || 'sem método'}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Líquido</p>
                    <p className="text-sm font-bold text-emerald-400">{formatCurrency(record.netSalary)}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-xs font-bold text-emerald-400"><CheckCircle2 className="h-3 w-3" /> Pago</span>
                </div>
              </div>
              {record.notes && <p className="mt-3 text-xs text-muted-foreground">{record.notes}</p>}
            </div>
          );
        })}
        {records.length === 0 && renderEmptyState('Nenhum pagamento registrado', 'Os pagamentos realizados aparecerão neste histórico.')}
      </div>
    );
  };

  const renderAudit = () => (
    <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="text-sm font-bold text-foreground">Checklist de pré-fechamento</p>
        <div className="mt-3 space-y-2">
          {(payrollAudit?.checklist || []).map(item => (
            <div key={item.id} className={`rounded-lg border p-3 text-sm ${item.passed ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400' : item.severity === 'critical' ? 'border-red-500/25 bg-red-500/10 text-red-400' : 'border-amber-500/25 bg-amber-500/10 text-amber-400'}`}>
              <p className="font-bold">{item.label}</p>
            </div>
          ))}
          {auditLoading && <p className="text-sm text-muted-foreground">Verificando auditoria...</p>}
          {!auditLoading && (!payrollAudit?.checklist?.length) && renderEmptyState('Sem checklist disponível', 'A auditoria não retornou itens para esta competência.')}
        </div>
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="text-sm font-bold text-foreground">Insights encontrados</p>
        <div className="mt-3 space-y-2">
          {(payrollAudit?.insights || []).map(item => (
            <div key={item.id} className={`rounded-lg border p-3 ${item.severity === 'critical' ? 'border-red-500/25 bg-red-500/10' : item.severity === 'warning' ? 'border-amber-500/25 bg-amber-500/10' : 'border-border bg-muted/20'}`}>
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-bold text-foreground">{item.title}</p>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{item.severity}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{item.reason}</p>
            </div>
          ))}
          {!auditLoading && (!payrollAudit?.insights?.length) && renderEmptyState('Sem alertas da auditoria', 'Nenhuma inconsistência foi encontrada para o período.')}
        </div>
      </div>
    </div>
  );

  if (!currentUser || loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
      </div>
    );
  }

  return (
    <div className="animate-in fade-in duration-500 flex h-full min-h-0 flex-col pb-16 md:pb-0">
      <style>{`
        @media print {
          @page { size: A4; margin: 10mm; }
          body * { visibility: hidden !important; }
          .payslip-print-area, .payslip-print-area * { visibility: visible !important; }
          .payslip-print-area {
            position: absolute !important;
            inset: 0 auto auto 0 !important;
            width: 190mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #111827 !important;
            box-shadow: none !important;
          }
          .payslip-no-print { display: none !important; }
        }
      `}</style>
      <Modal
        open={isCommissionModalOpen}
        onClose={closeForms}
        title="Adicionar comissão"
        description="Lançamento manual que entra na composição da competência."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Plus className="h-5 w-5" /></span>}
        footer={<div className="flex w-full gap-2"><button type="button" onClick={closeForms} className={footerSecondaryBtn}>Cancelar</button><button type="submit" form="commission-form" disabled={saving || !selectedEmployeeId || Number(formAmount) <= 0} className={footerPrimaryBtn}>{saving ? 'Salvando...' : 'Adicionar'}</button></div>}
      >
        <form id="commission-form" onSubmit={handleAddCommission} className="space-y-4">
          <div><label className={labelCls}>Funcionário</label><CustomDropdown value={selectedEmployeeId} onChange={setSelectedEmployeeId} options={memberOptions} searchable /></div>
          <div><label className={labelCls}>Valor</label><input type="number" step="0.01" min="0" value={formAmount} onChange={event => setFormAmount(event.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Origem</label><textarea value={formDescription} onChange={event => setFormDescription(event.target.value)} className={`${inputCls} min-h-24 resize-none`} placeholder="Ex: ajuste comercial, bônus, correção de comissão..." /></div>
        </form>
      </Modal>

      <Modal
        open={isDeductionModalOpen}
        onClose={closeForms}
        title="Adicionar desconto"
        description="Adiantamentos, descontos e ajustes aprovados para a competência."
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Minus className="h-5 w-5" /></span>}
        footer={<div className="flex w-full gap-2"><button type="button" onClick={closeForms} className={footerSecondaryBtn}>Cancelar</button><button type="submit" form="deduction-form" disabled={saving || !selectedEmployeeId || Number(formAmount) <= 0} className={footerPrimaryBtn}>{saving ? 'Salvando...' : 'Adicionar'}</button></div>}
      >
        <form id="deduction-form" onSubmit={handleAddDeduction} className="space-y-4">
          <div><label className={labelCls}>Funcionário</label><CustomDropdown value={selectedEmployeeId} onChange={setSelectedEmployeeId} options={memberOptions} searchable /></div>
          <div><label className={labelCls}>Motivo</label><CustomDropdown value={deductionReason} onChange={value => setDeductionReason(value as Withdrawal['reason'])} options={[{ value: 'advance', label: 'Adiantamento' }, { value: 'loan', label: 'Empréstimo' }, { value: 'deduction', label: 'Desconto' }, { value: 'other', label: 'Outro' }]} /></div>
          <div><label className={labelCls}>Valor</label><input type="number" step="0.01" min="0" value={formAmount} onChange={event => setFormAmount(event.target.value)} className={inputCls} /></div>
          <div><label className={labelCls}>Descrição</label><textarea value={formDescription} onChange={event => setFormDescription(event.target.value)} className={`${inputCls} min-h-24 resize-none`} placeholder="Detalhe o motivo e autorização do desconto..." /></div>
        </form>
      </Modal>

      <Modal
        open={isPaymentModalOpen}
        onClose={closeForms}
        title="Registrar pagamento"
        description={selectedRow ? `${selectedRow.member.name} · ${formatPeriod(selectedPeriod)}` : undefined}
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><CreditCard className="h-5 w-5" /></span>}
        footer={<div className="flex w-full gap-2"><button type="button" onClick={closeForms} className={footerSecondaryBtn}>Cancelar</button><button type="submit" form="payment-form" disabled={saving || !selectedRow || selectedRow.blocked || selectedRow.paid} className={footerPrimaryBtn}>{saving ? 'Registrando...' : 'Confirmar pagamento'}</button></div>}
      >
        {selectedRow && (
          <form id="payment-form" onSubmit={handleConfirmPayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">Bruto</p><p className="text-lg font-bold text-foreground">{formatCurrency(selectedRow.grossSalary)}</p></div>
              <div className="rounded-lg border border-border bg-muted/20 p-3"><p className="text-xs text-muted-foreground">Líquido</p><p className="text-lg font-bold text-emerald-400">{formatCurrency(selectedRow.netSalary)}</p></div>
            </div>
            {selectedRow.alerts.length > 0 && <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-muted-foreground">{selectedRow.alerts[0]}</div>}
            <div><label className={labelCls}>Método</label><CustomDropdown value={paymentMethod} onChange={value => setPaymentMethod(value as PaymentMethod)} options={[{ value: 'pix', label: 'PIX' }, { value: 'transfer', label: 'Transferência' }, { value: 'cash', label: 'Dinheiro' }]} /></div>
            <div><label className={labelCls}>ID da transação</label><input value={transactionId} onChange={event => setTransactionId(event.target.value)} className={inputCls} placeholder="Opcional" /></div>
            <div><label className={labelCls}>Observações</label><textarea value={paymentNotes} onChange={event => setPaymentNotes(event.target.value)} className={`${inputCls} min-h-24 resize-none`} placeholder="Comprovante, nota fiscal, recibo ou observações do pagamento..." /></div>
          </form>
        )}
      </Modal>

      <Modal
        open={isPayslipModalOpen}
        onClose={() => setIsPayslipModalOpen(false)}
        title="Holerite"
        description={selectedRow ? `Demonstrativo de pagamento · ${formatPeriod(selectedPeriod)}` : undefined}
        icon={<span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span>}
        footer={<div className="payslip-no-print flex w-full gap-2"><button type="button" onClick={() => window.print()} className={footerSecondaryBtn}><Download className="h-4 w-4" /> Imprimir holerite</button><button type="button" onClick={() => setIsPayslipModalOpen(false)} className={footerPrimaryBtn}>Fechar</button></div>}
      >
        {selectedRow && (
          <div className="payslip-print-area rounded-lg border border-border bg-white p-4 text-[#111827] print:border-0">
            {(() => {
              const { earnings, deductions } = buildPayslipRows(selectedRow);
              const totalEarnings = earnings.reduce((sum, item) => sum + item.amount, 0);
              const totalDeductions = deductions.reduce((sum, item) => sum + item.amount, 0);
              const inssBase = isCLT(selectedRow.member) ? selectedRow.grossSalary : 0;
              const fgtsBase = isCLT(selectedRow.member) ? selectedRow.grossSalary : 0;
              const irrfBase = isCLT(selectedRow.member) ? Math.max(0, selectedRow.grossSalary - selectedRow.inss) : 0;
              const registration = selectedRow.member.teamMemberId || selectedRow.member.id;
              const employer = getPayslipEmployer(selectedRow);

              return (
                <div className="space-y-3 font-sans text-[11px] leading-tight text-[#111827]">
                  <div className="border border-[#111827]">
                    <div className="grid grid-cols-[1fr_auto] border-b border-[#111827]">
                      <div className="p-2">
                        <p className="text-[10px] font-bold uppercase">Empregador / Tomador</p>
                        <p className="text-sm font-bold uppercase">{employer.name}</p>
                        <p>{employer.cnpj ? `CNPJ: ${employer.cnpj}` : 'CNPJ: não informado'}</p>
                        <p>{employer.address || 'Endereço não informado'}</p>
                        {employer.unitName && <p>Unidade: {employer.unitName}</p>}
                      </div>
                      <div className="min-w-44 border-l border-[#111827] p-2 text-right">
                        <p className="text-[10px] font-bold uppercase">Demonstrativo de pagamento</p>
                        <p className="text-sm font-bold capitalize">{formatPeriod(selectedPeriod)}</p>
                        <p>Emitido em {new Date().toLocaleDateString('pt-BR')}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 border-b border-[#111827] sm:grid-cols-4">
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Funcionário</p>
                        <p className="font-bold">{selectedRow.member.name}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Matrícula</p>
                        <p>{String(registration).slice(0, 12)}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">CPF</p>
                        <p>{selectedRow.member.cpf || '-'}</p>
                      </div>
                      <div className="p-2">
                        <p className="text-[10px] font-bold uppercase">Admissão</p>
                        <p>{formatShortDate(selectedRow.member.admissionDate || selectedRow.member.joinDate)}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 border-b border-[#111827] sm:grid-cols-4">
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Cargo</p>
                        <p>{roleLabels[selectedRow.member.role]}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Regime</p>
                        <p>{contractLabels[selectedRow.contractType]}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Forma</p>
                        <p>{selectedRow.member.paymentPreference || 'Mensal'}</p>
                      </div>
                      <div className="p-2">
                        <p className="text-[10px] font-bold uppercase">Chave PIX / Banco</p>
                        <p>{selectedRow.member.pixKey || selectedRow.member.bankInfo?.bank || '-'}</p>
                      </div>
                    </div>

                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-[#111827] bg-[#f3f4f6]">
                          <th className="w-16 border-r border-[#111827] p-1.5 text-left font-bold uppercase">Código</th>
                          <th className="border-r border-[#111827] p-1.5 text-left font-bold uppercase">Descrição</th>
                          <th className="w-28 border-r border-[#111827] p-1.5 text-left font-bold uppercase">Referência</th>
                          <th className="w-28 border-r border-[#111827] p-1.5 text-right font-bold uppercase">Vencimentos</th>
                          <th className="w-28 p-1.5 text-right font-bold uppercase">Descontos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {earnings.map(item => (
                          <tr key={item.code} className="border-b border-[#d1d5db]">
                            <td className="border-r border-[#111827] p-1.5">{item.code}</td>
                            <td className="border-r border-[#111827] p-1.5">{item.description}</td>
                            <td className="border-r border-[#111827] p-1.5">{item.reference}</td>
                            <td className="border-r border-[#111827] p-1.5 text-right">{formatCurrency(item.amount)}</td>
                            <td className="p-1.5 text-right">-</td>
                          </tr>
                        ))}
                        {deductions.map(item => (
                          <tr key={item.code} className="border-b border-[#d1d5db]">
                            <td className="border-r border-[#111827] p-1.5">{item.code}</td>
                            <td className="border-r border-[#111827] p-1.5">{item.description}</td>
                            <td className="border-r border-[#111827] p-1.5">{item.reference}</td>
                            <td className="border-r border-[#111827] p-1.5 text-right">-</td>
                            <td className="p-1.5 text-right">{formatCurrency(item.amount)}</td>
                          </tr>
                        ))}
                        {Array.from({ length: Math.max(0, 8 - earnings.length - deductions.length) }).map((_, index) => (
                          <tr key={`blank-${index}`} className="border-b border-[#d1d5db]">
                            <td className="border-r border-[#111827] p-1.5">&nbsp;</td>
                            <td className="border-r border-[#111827] p-1.5">&nbsp;</td>
                            <td className="border-r border-[#111827] p-1.5">&nbsp;</td>
                            <td className="border-r border-[#111827] p-1.5">&nbsp;</td>
                            <td className="p-1.5">&nbsp;</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="grid grid-cols-2 border-t border-[#111827]">
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Mensagem</p>
                        <p>Recebi a importância líquida discriminada neste demonstrativo referente à competência indicada.</p>
                      </div>
                      <div className="grid grid-cols-2">
                        <div className="border-r border-[#111827] p-2 text-right">
                          <p className="text-[10px] font-bold uppercase">Total vencimentos</p>
                          <p className="text-sm font-bold">{formatCurrency(totalEarnings)}</p>
                        </div>
                        <div className="p-2 text-right">
                          <p className="text-[10px] font-bold uppercase">Total descontos</p>
                          <p className="text-sm font-bold">{formatCurrency(totalDeductions)}</p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 border-t border-[#111827] sm:grid-cols-5">
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Base INSS</p>
                        <p className="font-bold">{formatCurrency(inssBase)}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Base FGTS</p>
                        <p className="font-bold">{formatCurrency(fgtsBase)}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">FGTS mês</p>
                        <p className="font-bold">{formatCurrency(selectedRow.fgts)}</p>
                      </div>
                      <div className="border-r border-[#111827] p-2">
                        <p className="text-[10px] font-bold uppercase">Base IRRF</p>
                        <p className="font-bold">{formatCurrency(irrfBase)}</p>
                      </div>
                      <div className="p-2 text-right">
                        <p className="text-[10px] font-bold uppercase">Líquido a receber</p>
                        <p className="text-base font-bold">{formatCurrency(selectedRow.netSalary)}</p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-6 pt-8 sm:grid-cols-2">
                    <div className="border-t border-[#111827] pt-2 text-center">Assinatura do funcionário</div>
                    <div className="border-t border-[#111827] pt-2 text-center">Responsável pela empresa</div>
                  </div>

                  <p className="text-[10px] text-[#4b5563]">
                    Documento gerado pelo ERP VINNX. FGTS é informação patronal e não compõe desconto do trabalhador. Para CLT, confira rubricas e bases no fechamento oficial da folha/eSocial.
                  </p>
                </div>
              );
            })()}
          </div>
        )}
      </Modal>

      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Folha de Pagamento</h1>
          <p className="text-sm text-muted-foreground">Fechamento de salários, comissões, descontos, encargos e pagamentos.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input type="month" value={selectedPeriod} onChange={event => setSelectedPeriod(event.target.value)} className={`${inputCls} sm:w-44`} />
          {canManagePayroll && (
            <>
              <button type="button" onClick={() => openDeductionModal()} className={secondaryBtn}><Minus className="h-4 w-4" /> Desconto</button>
              <button type="button" onClick={() => openCommissionModal()} className={primaryBtn}><Plus className="h-4 w-4" /> Comissão</button>
            </>
          )}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[
          { label: 'Bruto', value: formatCurrency(stats.gross), icon: Wallet },
          { label: 'Líquido', value: formatCurrency(stats.net), icon: BadgeDollarSign },
          { label: 'Custo empresa', value: formatCurrency(stats.cost), icon: BarChart3 },
          { label: 'Encargos', value: formatCurrency(stats.taxes), icon: Landmark },
          { label: 'Pagos', value: `${stats.paid}/${payrollRows.length}`, icon: CheckCircle2 },
          { label: 'Bloqueios', value: stats.blocked, icon: AlertCircle },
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
            <input value={searchQuery} onChange={event => setSearchQuery(event.target.value)} className={`${inputCls} pl-9`} placeholder="Buscar por funcionário, regime, cargo ou alerta..." />
          </div>
          <div className="flex max-w-full gap-2 overflow-x-auto">
            <CustomDropdown value={contractFilter || 'all'} onChange={value => setContractFilter(value as ContractFilter)} className="min-w-40 [&>button]:rounded-full" options={[{ value: 'all', label: 'Todos regimes' }, { value: 'CLT', label: 'CLT' }, { value: 'PJ', label: 'PJ' }, { value: 'MEI', label: 'MEI' }, { value: 'Estágio', label: 'Estágio' }, { value: 'Informal', label: 'Informal' }]} />
            <CustomDropdown value={statusFilter} onChange={value => setStatusFilter(value as StatusFilter)} className="min-w-40 [&>button]:rounded-full" options={[{ value: 'all', label: 'Todos status' }, { value: 'paid', label: 'Pagos' }, { value: 'pending', label: 'Pendentes' }, { value: 'blocked', label: 'Bloqueados' }]} />
            {hasActiveFilters && <button type="button" onClick={clearFilters} className={iconBtn} aria-label="Limpar filtros"><X className="h-4 w-4" /></button>}
          </div>
        </div>
        <div className="mt-3 flex max-w-full gap-1 overflow-x-auto rounded-full border border-input bg-muted/20 p-1">
          {[
            ['dashboard', 'Dashboard', BarChart3],
            ['employees', 'Funcionários', Users],
            ['history', 'Histórico', ReceiptText],
            ['audit', 'Auditoria', Filter],
          ].map(([key, label, Icon]) => (
            <button key={String(key)} type="button" onClick={() => setActiveTab(key as PageTab)} className={`inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${activeTab === key ? 'bg-primary text-white' : 'text-muted-foreground hover:text-foreground'}`}>
              {React.createElement(Icon as React.ElementType, { className: 'h-4 w-4' })} {String(label)}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'dashboard' && renderDashboard()}
      {activeTab === 'employees' && renderEmployees()}
      {activeTab === 'history' && renderHistory()}
      {activeTab === 'audit' && renderAudit()}
    </div>
  );
};
