import type {
  BookingCommissionChannel,
  CommissionCalculationMode,
  CommissionCalculationModel,
  CommissionRule,
  CommissionRuleTarget,
  CommissionRuleTargetType,
  CommissionRuleTier,
  CommissionSourceType,
  GuestRentalPeriod,
  ProfessionalCompensationProfile,
  TeamMember,
} from '../types';

export const BOOKING_CHANNEL_LABELS: Record<BookingCommissionChannel, string> = {
  walk_in: 'Walk-in / Página',
  tempo_bar: 'Tempo Bar',
  ab: 'AB',
  special: 'Agendamento Especial',
};

export const DEFAULT_STUDIO_RATES: Record<BookingCommissionChannel, number> = {
  walk_in: 50,
  tempo_bar: 40,
  ab: 30,
  special: 25,
};

export const COMPENSATION_PROFILE_LABELS: Record<ProfessionalCompensationProfile, string> = {
  commission: 'Comissão por agendamento',
  guest_rental: 'Guest / aluguel de maca',
};

export const GUEST_RENTAL_PERIOD_LABELS: Record<GuestRentalPeriod, string> = {
  weekly: 'Semanal',
  monthly: 'Mensal',
};

const COMMISSIONABLE_SOURCE_TYPES = new Set<CommissionSourceType>([
  'single_service',
  'project_service',
  'project_payment',
  'subscription_service',
  'product_sale',
]);

const roundMoney = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function normalizeStudioPercent(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  const selected = Number.isFinite(numeric) ? numeric : fallback;
  const percent = selected > 0 && selected <= 1 ? selected * 100 : selected;
  return Math.min(100, Math.max(0, percent));
}

export function normalizeBookingChannel(value: unknown): BookingCommissionChannel {
  if (value === 'tempo_bar' || value === 'ab' || value === 'special' || value === 'walk_in') {
    return value;
  }
  return 'walk_in';
}

export function normalizeCompensationProfile(value: unknown): ProfessionalCompensationProfile {
  return value === 'guest_rental' ? 'guest_rental' : 'commission';
}

export function isCommissionableSourceType(sourceType?: CommissionSourceType | null) {
  return Boolean(sourceType && COMMISSIONABLE_SOURCE_TYPES.has(sourceType));
}

function sourceTypeMatches(rule: CommissionRule, sourceType: CommissionSourceType) {
  if (rule.sourceType === sourceType) return true;
  if (sourceType === 'project_service' && rule.sourceType === 'project_payment') return true;
  if (sourceType === 'subscription_service' && rule.sourceType === 'single_service') return true;
  return false;
}

function eligibleMemberIds(rule: CommissionRule): string[] {
  return Array.isArray(rule.eligibleMemberIds) ? rule.eligibleMemberIds.map(String) : [];
}

function ruleTargetsMember(rule: CommissionRule, employeeId?: string) {
  const ids = eligibleMemberIds(rule);
  return ids.length === 0 || (employeeId ? ids.includes(employeeId) : false);
}

function ruleMatchesScope(params: {
  rule: CommissionRule;
  sourceType: CommissionSourceType;
  unitId?: string;
  member?: Partial<TeamMember> | null;
  employeeId?: string;
  occurredAt?: string;
  calculationMode?: CommissionCalculationMode;
}) {
  const { rule, sourceType, unitId, member, employeeId, occurredAt } = params;
  if (!rule.active) return false;
  if ((rule.calculationMode || 'individual') !== (params.calculationMode || 'individual')) return false;
  if ((rule.calculationModel || 'studio_share') !== 'studio_share') return false;
  if (!sourceTypeMatches(rule, sourceType)) return false;
  if (rule.unitId && rule.unitId !== unitId) return false;
  if (rule.eligibleRole && rule.eligibleRole !== 'Todos' && member?.role !== rule.eligibleRole) return false;
  if (!ruleTargetsMember(rule, employeeId)) return false;
  const day = (occurredAt || new Date().toISOString()).slice(0, 10);
  if (rule.effectiveFrom && day < rule.effectiveFrom) return false;
  if (rule.effectiveTo && day > rule.effectiveTo) return false;
  return true;
}

export interface CommissionTargetContext {
  targetType?: CommissionRuleTargetType;
  targetId?: string | null;
}

function targetTypeForSource(sourceType: CommissionSourceType): CommissionRuleTargetType | undefined {
  if (sourceType === 'single_service' || sourceType === 'subscription_service' || sourceType === 'project_service') return 'service';
  if (sourceType === 'product_sale') return 'product';
  if (sourceType === 'subscription_sale') return 'subscription_plan';
  return undefined;
}

function ruleTargetsContext(
  rule: CommissionRule,
  sourceType: CommissionSourceType,
  targets: CommissionRuleTarget[] = [],
  targetContext?: CommissionTargetContext
) {
  const ruleTargets = targets.filter(target => target.ruleId === rule.id);
  if (!ruleTargets.length) return true;
  const expectedType = targetContext?.targetType || targetTypeForSource(sourceType);
  const expectedId = targetContext?.targetId;
  if (!expectedType || !expectedId) return false;
  return ruleTargets.some(target => target.targetType === expectedType && target.targetId === expectedId);
}

export function resolveEffectiveBookingChannel(params: {
  bookingChannel?: BookingCommissionChannel | string | null;
  member?: Partial<TeamMember> | null;
  employeeId?: string;
  sourceType?: CommissionSourceType;
  unitId?: string;
  occurredAt?: string;
  rules?: CommissionRule[];
  targets?: CommissionRuleTarget[];
  targetContext?: CommissionTargetContext;
  calculationMode?: CommissionCalculationMode;
}): BookingCommissionChannel {
  const fallback = normalizeBookingChannel(params.bookingChannel);
  if (params.member?.specialCommissionEligible) return 'special';
  if (!params.employeeId || !params.sourceType) return fallback === 'special' ? 'walk_in' : fallback;

  const hasSpecialRule = (params.rules || []).some(rule =>
    rule.bookingChannel === 'special'
    && eligibleMemberIds(rule).length > 0
    && ruleMatchesScope({
      rule,
      sourceType: params.sourceType!,
      unitId: params.unitId,
      member: params.member,
      employeeId: params.employeeId,
      occurredAt: params.occurredAt,
      calculationMode: params.calculationMode,
    })
    && ruleTargetsContext(rule, params.sourceType!, params.targets || [], params.targetContext)
  );
  if (hasSpecialRule) return 'special';
  return fallback === 'special' ? 'walk_in' : fallback;
}

export function selectStudioCommissionRule(params: {
  rules: CommissionRule[];
  sourceType: CommissionSourceType;
  bookingChannel: BookingCommissionChannel;
  unitId?: string;
  member?: Partial<TeamMember> | null;
  employeeId?: string;
  occurredAt?: string;
  targets?: CommissionRuleTarget[];
  targetContext?: CommissionTargetContext;
  calculationMode?: CommissionCalculationMode;
}): CommissionRule | undefined {
  return params.rules
    .filter(rule => rule.bookingChannel === params.bookingChannel)
    .filter(rule => rule.studioRatePercent != null)
    .filter(rule => ruleMatchesScope({
      rule,
      sourceType: params.sourceType,
      unitId: params.unitId,
      member: params.member,
      employeeId: params.employeeId,
      occurredAt: params.occurredAt,
      calculationMode: params.calculationMode,
    }))
    .filter(rule => ruleTargetsContext(rule, params.sourceType, params.targets || [], params.targetContext))
    .sort((a, b) => Number(a.priority || 0) - Number(b.priority || 0))[0];
}

export function calculateStudioCommission(params: {
  baseAmount: number;
  quantity?: number;
  sourceType: CommissionSourceType;
  bookingChannel?: BookingCommissionChannel | string | null;
  unitId?: string;
  member?: Partial<TeamMember> | null;
  employeeId?: string;
  occurredAt?: string;
  rules?: CommissionRule[];
  targets?: CommissionRuleTarget[];
  targetContext?: CommissionTargetContext;
  tiers?: CommissionRuleTier[];
  calculationMode?: CommissionCalculationMode;
}): {
  amount: number;
  artistRatePercent: number;
  ratePercent: number;
  studioRatePercent: number;
  studioAmount: number;
  bookingChannel: BookingCommissionChannel;
  calculationModel: CommissionCalculationModel;
  rule?: CommissionRule;
  skippedReason?: 'guest_rental' | 'not_commissionable' | 'no_base';
} {
  const baseAmount = roundMoney(Math.max(0, Number(params.baseAmount || 0)));
  const rules = params.rules || [];
  const sourceType = params.sourceType;
  const compensationProfile = normalizeCompensationProfile(params.member?.compensationProfile);
  const bookingChannel = resolveEffectiveBookingChannel({
    bookingChannel: params.bookingChannel,
    member: params.member,
    employeeId: params.employeeId,
    sourceType,
    unitId: params.unitId,
    occurredAt: params.occurredAt,
    rules,
    targets: params.targets,
    targetContext: params.targetContext,
    calculationMode: params.calculationMode,
  });

  if (compensationProfile === 'guest_rental') {
    return {
      amount: 0,
      artistRatePercent: 0,
      ratePercent: 0,
      studioRatePercent: 100,
      studioAmount: baseAmount,
      bookingChannel,
      calculationModel: 'studio_share',
      skippedReason: 'guest_rental',
    };
  }

  if (!isCommissionableSourceType(sourceType)) {
    return {
      amount: 0,
      artistRatePercent: 0,
      ratePercent: 0,
      studioRatePercent: 100,
      studioAmount: baseAmount,
      bookingChannel,
      calculationModel: 'studio_share',
      skippedReason: 'not_commissionable',
    };
  }

  if (baseAmount <= 0) {
    return {
      amount: 0,
      artistRatePercent: 0,
      ratePercent: 0,
      studioRatePercent: 0,
      studioAmount: 0,
      bookingChannel,
      calculationModel: 'studio_share',
      skippedReason: 'no_base',
    };
  }

  const rule = selectStudioCommissionRule({
    rules,
    sourceType,
    bookingChannel,
    unitId: params.unitId,
    member: params.member,
    employeeId: params.employeeId,
    occurredAt: params.occurredAt,
    targets: params.targets,
    targetContext: params.targetContext,
    calculationMode: params.calculationMode,
  });
  const studioRatePercent = normalizeStudioPercent(rule?.studioRatePercent, DEFAULT_STUDIO_RATES[bookingChannel]);
  const artistRatePercent = roundMoney(100 - studioRatePercent);
  const studioAmount = roundMoney(baseAmount * studioRatePercent / 100);
  const amount = roundMoney(baseAmount - studioAmount);

  return {
    amount,
    artistRatePercent,
    ratePercent: artistRatePercent,
    studioRatePercent,
    studioAmount,
    bookingChannel,
    calculationModel: 'studio_share',
    rule,
  };
}

export function getGuestRentalAmount(member?: Partial<TeamMember> | null) {
  return roundMoney(Number(member?.guestRentalAmount || 0));
}
