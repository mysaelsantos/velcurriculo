/* eslint-disable no-console */
import path from 'node:path';
import dotenv from 'dotenv';
import {
  calculateStudioCommission,
  normalizeBookingChannel,
} from '../lib/studioCommissionEngine.ts';
import type {
  BookingCommissionChannel,
  Comanda,
  ComandaItem,
  CommissionRule,
  CommissionRuleTarget,
  CommissionSourceType,
  TeamMember,
} from '../types';

dotenv.config({ path: path.join(process.cwd(), '.env.local') });
dotenv.config();

const SEED = Number(process.env.COMMISSION_STRESS_SEED || 20260525);
const ENGINE_CASES = Number(process.env.COMMISSION_STRESS_ENGINE_CASES || 50000);
const PREVIEW_COMANDAS = Number(process.env.COMMISSION_STRESS_PREVIEW_COMANDAS || 1200);
const ITEMS_PER_COMANDA = Number(process.env.COMMISSION_STRESS_ITEMS_PER_COMANDA || 4);
const { buildCommissionPreviewRows } = await import('../lib/dataService.ts');

function makeRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const rng = makeRng(SEED);

function pick<T>(items: T[]): T {
  return items[Math.floor(rng() * items.length)]!;
}

function int(min: number, max: number) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function money(value: number) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertMoneyEqual(actual: number, expected: number, message: string) {
  assert(Math.abs(money(actual) - money(expected)) <= 0.01, `${message}: actual=${actual}, expected=${expected}`);
}

const channels: BookingCommissionChannel[] = ['walk_in', 'tempo_bar', 'ab', 'special'];
const sources: CommissionSourceType[] = [
  'single_service',
  'project_payment',
  'subscription_service',
  'product_sale',
  'manual_adjustment',
  'space_rental',
];
const commissionable = new Set<CommissionSourceType>([
  'single_service',
  'project_service',
  'project_payment',
  'subscription_service',
  'product_sale',
]);

function member(id: string, overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    id,
    name: `Profissional ${id}`,
    email: `${id}@artefact.local`,
    role: 'Technician',
    status: 'Active',
    joinDate: '2026-01-01',
    commissionRate: 0.2,
    compensationProfile: 'commission',
    ...overrides,
  } as TeamMember;
}

function rule(overrides: Partial<CommissionRule>): CommissionRule {
  return {
    id: `rule-${int(1, 1_000_000_000)}`,
    name: 'Regra stress',
    sourceType: 'single_service',
    calculationMode: 'individual',
    calculationModel: 'studio_share',
    valueMode: 'percent',
    bookingChannel: 'walk_in',
    studioRatePercent: 50,
    ratePercent: 50,
    periodScope: 'month',
    priority: 1,
    ruleVersion: 1,
    active: true,
    ...overrides,
  };
}

function stressEngine() {
  const professionals = [
    member('artist-1'),
    member('artist-2', { specialCommissionEligible: true }),
    member('guest-1', { compensationProfile: 'guest_rental', guestRentalAmount: 300, guestRentalPeriod: 'weekly' }),
  ];

  for (let index = 0; index < ENGINE_CASES; index += 1) {
    const sourceType = pick(sources);
    const bookingChannel = pick(channels);
    const selectedMember = pick(professionals);
    const effectiveRuleChannel = selectedMember.specialCommissionEligible ? 'special' : normalizeBookingChannel(bookingChannel);
    const baseAmount = money(rng() < 0.02 ? 0 : rng() * 25000);
    const studioRatePercent = int(0, 100);
    const targetId = sourceType === 'product_sale' ? `product-${int(1, 10)}` : `service-${int(1, 10)}`;
    const targetType = sourceType === 'product_sale' ? 'product' : 'service';
    const individualRule = rule({
      id: `individual-${index}`,
      sourceType,
      calculationMode: 'individual',
      bookingChannel: effectiveRuleChannel,
      studioRatePercent,
      ratePercent: 100 - studioRatePercent,
      eligibleMemberIds: [selectedMember.id],
      priority: -10,
    });
    const sharedRule = rule({
      id: `shared-${index}`,
      sourceType,
      calculationMode: 'shared_pool',
      bookingChannel: effectiveRuleChannel,
      studioRatePercent: 20,
      ratePercent: 80,
      eligibleMemberIds: [selectedMember.id],
      priority: -100,
    });
    const targets: CommissionRuleTarget[] = [{
      id: `target-${index}`,
      ruleId: individualRule.id,
      targetType,
      targetId,
    }];

    const result = calculateStudioCommission({
      baseAmount,
      sourceType,
      bookingChannel,
      employeeId: selectedMember.id,
      member: selectedMember,
      rules: [sharedRule, individualRule],
      targets,
      targetContext: { targetType, targetId },
      calculationMode: 'individual',
    });

    assert(Number.isFinite(result.amount), `amount NaN at case ${index}`);
    assert(Number.isFinite(result.studioAmount), `studioAmount NaN at case ${index}`);
    assert(result.amount >= 0 && result.studioAmount >= 0, `negative amount at case ${index}`);
    assert(result.rule?.calculationMode !== 'shared_pool', `shared rule leaked into individual result at case ${index}`);

    if (selectedMember.compensationProfile === 'guest_rental') {
      assert(result.skippedReason === 'guest_rental', `guest not skipped at case ${index}`);
      assertMoneyEqual(result.amount, 0, `guest artist amount at case ${index}`);
      assertMoneyEqual(result.studioAmount, baseAmount, `guest studio amount at case ${index}`);
      continue;
    }

    if (!commissionable.has(sourceType)) {
      assert(result.skippedReason === 'not_commissionable', `non commissionable not skipped at case ${index}`);
      assertMoneyEqual(result.amount, 0, `non commissionable artist amount at case ${index}`);
      assertMoneyEqual(result.studioAmount, baseAmount, `non commissionable studio amount at case ${index}`);
      continue;
    }

    if (baseAmount <= 0) {
      assert(result.skippedReason === 'no_base', `zero base not skipped at case ${index}`);
      continue;
    }

    assert(result.rule?.id === individualRule.id, `individual rule not selected at case ${index}`);
    assertMoneyEqual(result.amount + result.studioAmount, baseAmount, `artist+studio balance at case ${index}`);
    assert(result.artistRatePercent >= 0 && result.artistRatePercent <= 100, `artist percent out of bounds at case ${index}`);
    assert(result.studioRatePercent >= 0 && result.studioRatePercent <= 100, `studio percent out of bounds at case ${index}`);

    const sharedResult = calculateStudioCommission({
      baseAmount,
      sourceType,
      bookingChannel,
      employeeId: selectedMember.id,
      member: selectedMember,
      rules: [sharedRule, individualRule],
      calculationMode: 'shared_pool',
    });
    assert(sharedResult.rule?.id === sharedRule.id, `shared rule not selected in shared mode at case ${index}`);
  }
}

function stressPreview() {
  const members = Array.from({ length: 18 }, (_, index) => member(`artist-${index + 1}`));
  const services = Array.from({ length: 40 }, (_, index) => ({
    id: `service-${index + 1}`,
    name: `Servico stress ${index + 1}`,
    price: int(80, 1800),
  }));
  const products = Array.from({ length: 25 }, (_, index) => ({
    id: `product-${index + 1}`,
    name: `Produto stress ${index + 1}`,
    sellPrice: int(20, 600),
  }));
  const rules: CommissionRule[] = [
    rule({ id: 'individual-service', sourceType: 'single_service', calculationMode: 'individual', bookingChannel: 'walk_in', studioRatePercent: 50, priority: 1 }),
    rule({ id: 'individual-product', sourceType: 'product_sale', calculationMode: 'individual', bookingChannel: 'walk_in', studioRatePercent: 35, priority: 1 }),
    rule({ id: 'individual-subscription', sourceType: 'subscription_service', calculationMode: 'individual', bookingChannel: 'walk_in', studioRatePercent: 55, priority: 1 }),
    rule({ id: 'shared-service', sourceType: 'single_service', calculationMode: 'shared_pool', bookingChannel: 'walk_in', studioRatePercent: 40, periodScope: 'month', priority: -5 }),
    rule({ id: 'shared-product', sourceType: 'product_sale', calculationMode: 'shared_pool', bookingChannel: 'walk_in', studioRatePercent: 45, periodScope: 'month', priority: -5 }),
  ];

  const comandas: Comanda[] = Array.from({ length: PREVIEW_COMANDAS }, (_, comandaIndex) => {
    const technician = pick(members);
    const items: ComandaItem[] = Array.from({ length: ITEMS_PER_COMANDA }, (_, itemIndex) => {
      const isProduct = rng() < 0.35;
      const product = isProduct ? pick(products) : null;
      const service = isProduct ? null : pick(services);
      const catalog = product || service!;
      const quantity = isProduct ? int(1, 4) : 1;
      const unitPrice = product ? product.sellPrice : service!.price;
      return {
        id: `cmd-${comandaIndex + 1}-item-${itemIndex + 1}`,
        comandaId: `cmd-${comandaIndex + 1}`,
        type: isProduct ? 'product' : 'service',
        itemId: catalog.id,
        name: catalog.name,
        quantity,
        unitPrice,
        totalPrice: money(unitPrice * quantity),
        technicianId: pick(members).id,
        isSubscription: !isProduct && rng() < 0.12,
      } as ComandaItem;
    });
    const total = items.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0);
    return {
      id: `cmd-${comandaIndex + 1}`,
      clientId: `client-${comandaIndex + 1}`,
      clientName: `Cliente ${comandaIndex + 1}`,
      technicianId: technician.id,
      technicianName: technician.name,
      status: 'closed',
      totalAmount: money(total),
      discountAmount: money(rng() < 0.25 ? total * rng() * 0.2 : 0),
      finalAmount: money(total),
      openedAt: '2026-05-01T12:00:00.000Z',
      closedAt: `2026-05-${String((comandaIndex % 28) + 1).padStart(2, '0')}T12:00:00.000Z`,
      bookingChannel: 'walk_in',
      unitId: `unit-${(comandaIndex % 3) + 1}`,
      items,
    } as Comanda;
  });

  const startedAt = performance.now();
  const rows = buildCommissionPreviewRows({
    comandas,
    members,
    services,
    rules,
    tiers: [],
    targets: [],
    filters: { period: '2026-05', ruleId: 'all' },
  });
  const elapsedMs = Math.round(performance.now() - startedAt);
  const individualRows = rows.filter(row => row.calculationMode === 'individual');
  const sharedRows = rows.filter(row => row.calculationMode === 'shared_pool');
  const ids = new Set<string>();

  rows.forEach((row) => {
    assert(row.id, 'row without id');
    assert(!ids.has(row.id), `duplicate row id ${row.id}`);
    ids.add(row.id);
    assert(Number.isFinite(row.amount), `row amount NaN ${row.id}`);
    assert(Number.isFinite(row.baseAmount), `row base NaN ${row.id}`);
    assert(row.amount >= 0, `row amount negative ${row.id}`);
    assert(row.baseAmount >= 0, `row base negative ${row.id}`);
    assert(row.period === '2026-05', `unexpected period ${row.period}`);
    if (row.calculationMode === 'individual') {
      assert(row.artistRatePercent != null && row.studioRatePercent != null, `individual row missing split ${row.id}`);
      assertMoneyEqual((row.studioAmount || 0) + row.amount, row.baseAmount, `individual row split ${row.id}`);
    }
  });

  assert(individualRows.length > 0, 'preview did not generate individual rows');
  assert(sharedRows.length > 0, 'preview did not generate shared pool rows');
  assert(elapsedMs < 5000, `preview stress too slow: ${elapsedMs}ms`);

  return {
    rows: rows.length,
    individualRows: individualRows.length,
    sharedRows: sharedRows.length,
    elapsedMs,
    totalAmount: money(rows.reduce((sum, row) => sum + row.amount, 0)),
  };
}

stressEngine();
const previewSummary = stressPreview();

console.log(JSON.stringify({
  ok: true,
  seed: SEED,
  engineCases: ENGINE_CASES,
  previewComandas: PREVIEW_COMANDAS,
  itemsPerComanda: ITEMS_PER_COMANDA,
  preview: previewSummary,
}, null, 2));
