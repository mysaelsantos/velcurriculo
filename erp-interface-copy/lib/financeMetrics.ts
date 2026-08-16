import {
  BillingEvent,
  CalendarEvent,
  Comanda,
  PaymentRecord,
  Product,
  RecurringExpense,
  Service,
  Subscription,
  TeamMember,
  Transaction,
  UnitMember,
} from '../types';
import {
  getBillingFeeAmount,
  getBillingGrossAmount,
  getBillingNetAmount,
  getSubscriptionEstimatedFeeAmount,
  getSubscriptionEstimatedNetAmount,
  getSubscriptionGrossAmount,
} from './financialCalculations';
import { calculateStudioCommission } from './studioCommissionEngine';

export type FinanceDirection = 'inflow' | 'outflow';
export type FinanceEventStatus = 'realized' | 'forecast' | 'overdue' | 'cancelled';
export type FinanceConfidence = 'confirmed' | 'estimated' | 'manual';

export interface FinancePeriod {
  start: Date;
  end: Date;
}

export interface FinancialEvent {
  id: string;
  source:
    | 'comanda'
    | 'billing'
    | 'subscription'
    | 'transaction'
    | 'recurring_expense'
    | 'payroll'
    | 'product_cogs'
    | 'commission'
    | 'discount'
    | 'space_rental'
    | 'appointment';
  label: string;
  detail?: string;
  amount: number;
  date: string;
  direction: FinanceDirection;
  status: FinanceEventStatus;
  confidence: FinanceConfidence;
  unitId?: string;
  category: string;
}

export interface FinanceMetrics {
  events: FinancialEvent[];
  chartData: Array<{
    label: string;
    date: string;
    realizedInflow: number;
    forecastInflow: number;
    realizedOutflow: number;
    forecastOutflow: number;
    net: number;
  }>;
  totals: {
    realizedRevenue: number;
    forecastRevenue: number;
    realizedDeductions: number;
    forecastDeductions: number;
    projectedNet: number;
    overdue: number;
    manualAdjustments: number;
    benefitDiscounts: number;
  };
  revenueMix: Array<{ label: string; amount: number; color: string }>;
  deductionMix: Array<{ label: string; amount: number; color: string }>;
  alerts: Array<{ title: string; description: string; tone: 'good' | 'warn' | 'danger' | 'info' }>;
}

interface BuildFinanceMetricsParams {
  period: FinancePeriod;
  transactions: Transaction[];
  comandas: Comanda[];
  billingEvents: BillingEvent[];
  subscriptions: Subscription[];
  services: Service[];
  products: Product[];
  calendarEvents: CalendarEvent[];
  recurringExpenses: RecurringExpense[];
  paymentRecords: PaymentRecord[];
  members?: TeamMember[];
  unitMembers?: UnitMember[];
  selectedUnitId?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const toNumber = (value: unknown): number => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
};

const toDateKey = (value?: string | Date | null): string => {
  const date = value instanceof Date ? value : value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
};

const isInsidePeriod = (dateKey: string, period: FinancePeriod): boolean => {
  const date = new Date(`${dateKey}T12:00:00`);
  return date >= startOfDay(period.start) && date <= endOfDay(period.end);
};

const startOfDay = (date: Date): Date => {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
};

const endOfDay = (date: Date): Date => {
  const copy = new Date(date);
  copy.setHours(23, 59, 59, 999);
  return copy;
};

const addDays = (date: Date, days: number): Date => {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
};

const addMonths = (date: Date, months: number): Date => {
  const copy = new Date(date);
  copy.setMonth(copy.getMonth() + months);
  return copy;
};

const isUnitMatch = (unitId: string | undefined, selectedUnitId?: string): boolean => {
  return !selectedUnitId || selectedUnitId === 'all' || unitId === selectedUnitId;
};

const normalizeText = (value?: string | null): string =>
  (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const isSameMoney = (left: unknown, right: unknown): boolean =>
  Math.abs(toNumber(left) - toNumber(right)) < 0.01;

const isGuestRentalTransaction = (transaction: Transaction): boolean => {
  const category = normalizeText(transaction.category);
  const description = normalizeText(transaction.description);
  return transaction.type === 'income'
    && (
      category === 'aluguel guest'
      || category.includes('aluguel guest')
      || description.includes('aluguel guest')
      || description.includes('aluguel de maca')
    );
};

const hasMatchingGuestRentalTransaction = (
  transactions: Transaction[] = [],
  member: TeamMember,
  dateKey: string,
  amount: number,
  unitId: string | undefined,
  similarGuestCount: number
): boolean => {
  const memberName = normalizeText(member.name);
  return transactions.some(transaction => {
    if (!isGuestRentalTransaction(transaction)) return false;
    if (toDateKey(transaction.date) !== dateKey) return false;
    if (!isSameMoney(transaction.amount, amount)) return false;
    if (unitId && transaction.unitId && transaction.unitId !== unitId) return false;

    const description = normalizeText(transaction.description);
    if (memberName && description.includes(memberName)) return true;

    return similarGuestCount === 1;
  });
};

const isScopedUnitMatch = (
  unitId: string | undefined,
  scopeUnitIds: string[] | undefined,
  selectedUnitId?: string
): boolean => {
  if (!selectedUnitId || selectedUnitId === 'all') return true;
  return unitId === selectedUnitId || Boolean(scopeUnitIds?.includes(selectedUnitId));
};

const pushEvent = (events: FinancialEvent[], event: FinancialEvent, period: FinancePeriod) => {
  if (event.amount <= 0) return;
  if (!isInsidePeriod(event.date, period)) return;
  events.push(event);
};

const eventDateKey = (event: CalendarEvent): string => {
  const date = new Date(event.year, event.month, event.date);
  return toDateKey(date);
};

const getServicePrice = (serviceIds: string[], services: Service[]): number => {
  const serviceMap = new Map(services.map(service => [service.id, service]));
  return serviceIds.reduce((sum, serviceId) => sum + toNumber(serviceMap.get(serviceId)?.price), 0);
};

const getSubscriptionPrice = (subscription: Subscription): number => {
  return getSubscriptionEstimatedNetAmount(subscription);
};

const nextSubscriptionDate = (subscription: Subscription, period: FinancePeriod): string | null => {
  if (subscription.nextPaymentDate) return toDateKey(subscription.nextPaymentDate);
  const day = Math.min(Math.max(subscription.paymentDay || 1, 1), 28);
  let next = new Date(period.start.getFullYear(), period.start.getMonth(), day);
  if (next < startOfDay(period.start)) next = addMonths(next, 1);
  return toDateKey(next);
};

const normalizeBillingStatus = (event: BillingEvent): FinanceEventStatus | null => {
  const eventName = (event.event || '').toUpperCase();
  const status = (event.status || '').toUpperCase();
  if (eventName.includes('DELETED') || eventName.includes('CANCEL') || status.includes('DELETED') || status.includes('CANCEL')) {
    return 'cancelled';
  }
  if (eventName.includes('CONFIRMED') || eventName.includes('RECEIVED') || status === 'CONFIRMED' || status === 'RECEIVED') {
    return 'realized';
  }
  if (status === 'OVERDUE' || eventName.includes('OVERDUE')) return 'overdue';
  if (eventName.includes('CREATED') || eventName.includes('UPDATED') || status === 'PENDING') return 'forecast';
  return null;
};

const buildBillingEvents = (
  billingEvents: BillingEvent[],
  subscriptions: Subscription[],
  period: FinancePeriod,
  selectedUnitId?: string
): FinancialEvent[] => {
  const subscriptionMap = new Map(subscriptions.map(subscription => [subscription.id, subscription]));
  const byPaymentId = new Map<string, BillingEvent[]>();

  billingEvents.forEach(event => {
    const key = event.asaasPaymentId || event.id;
    byPaymentId.set(key, [...(byPaymentId.get(key) || []), event]);
  });

  const events: FinancialEvent[] = [];

  byPaymentId.forEach(group => {
    const hasDeleted = group.some(event => normalizeBillingStatus(event) === 'cancelled');
    if (hasDeleted) return;

    const selected =
      group.find(event => normalizeBillingStatus(event) === 'realized') ||
      group.find(event => normalizeBillingStatus(event) === 'overdue') ||
      group.find(event => normalizeBillingStatus(event) === 'forecast');

    if (!selected) return;

    const subscription = selected.subscriptionId ? subscriptionMap.get(selected.subscriptionId) : undefined;
    if (!isUnitMatch(subscription?.unitId, selectedUnitId)) return;

    const status = normalizeBillingStatus(selected);
    if (!status || status === 'cancelled') return;

    const grossAmount = getBillingGrossAmount(selected);
    const netAmount = getBillingNetAmount(selected);
    const feeAmount = getBillingFeeAmount(selected);

    pushEvent(events, {
      id: `billing-${selected.asaasPaymentId || selected.id}`,
      source: 'billing',
      label: subscription?.clientName ? `Projeto - ${subscription.clientName}` : 'Cobrança Asaas',
      detail: feeAmount > 0
        ? `${selected.billingType || selected.event} · bruto ${grossAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
        : selected.billingType || selected.event,
      amount: netAmount,
      date: toDateKey(selected.paymentDate || selected.dueDate || selected.createdAt),
      direction: 'inflow',
      status,
      confidence: status === 'realized' ? 'confirmed' : 'estimated',
      unitId: subscription?.unitId,
      category: 'Projetos líquidos',
    }, period);
  });

  return events;
};

const getSubscriptionsWithBillingInPeriod = (
  billingEvents: BillingEvent[],
  period: FinancePeriod
): Set<string> => {
  const byPaymentId = new Map<string, BillingEvent[]>();

  billingEvents.forEach(event => {
    const key = event.asaasPaymentId || event.id;
    byPaymentId.set(key, [...(byPaymentId.get(key) || []), event]);
  });

  const subscriptionIds = new Set<string>();

  byPaymentId.forEach(group => {
    if (group.some(event => normalizeBillingStatus(event) === 'cancelled')) return;
    const selected =
      group.find(event => normalizeBillingStatus(event) === 'realized') ||
      group.find(event => normalizeBillingStatus(event) === 'overdue') ||
      group.find(event => normalizeBillingStatus(event) === 'forecast');

    if (!selected?.subscriptionId) return;
    const date = toDateKey(selected.paymentDate || selected.dueDate || selected.createdAt);
    if (isInsidePeriod(date, period)) subscriptionIds.add(selected.subscriptionId);
  });

  return subscriptionIds;
};

const buildSubscriptionEvents = (
  subscriptions: Subscription[],
  billingEvents: BillingEvent[],
  period: FinancePeriod,
  selectedUnitId?: string
): FinancialEvent[] => {
  const events: FinancialEvent[] = [];
  const subscriptionsWithBilling = getSubscriptionsWithBillingInPeriod(billingEvents, period);

  subscriptions
    .filter(subscription => isUnitMatch(subscription.unitId, selectedUnitId))
    .filter(subscription => !subscriptionsWithBilling.has(subscription.id))
    .filter(subscription => ['active', 'overdue', 'pending_payment'].includes(subscription.status))
    .forEach(subscription => {
      const date = nextSubscriptionDate(subscription, period);
      if (!date) return;

      const grossAmount = getSubscriptionGrossAmount(subscription);
      const feeAmount = getSubscriptionEstimatedFeeAmount(subscription);

      pushEvent(events, {
        id: `subscription-${subscription.id}-${date}`,
        source: 'subscription',
        label: subscription.clientName ? `Projeto previsto - ${subscription.clientName}` : 'Projeto previsto',
        detail: feeAmount > 0
          ? `${subscription.plan?.name || subscription.paymentMethod || 'Projeto'} · bruto ${grossAmount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
          : subscription.plan?.name || subscription.paymentMethod || undefined,
        amount: getSubscriptionPrice(subscription),
        date,
        direction: 'inflow',
        status: subscription.status === 'overdue' ? 'overdue' : 'forecast',
        confidence: 'estimated',
        unitId: subscription.unitId,
        category: 'Projetos líquidos',
      }, period);
    });

  return events;
};

const buildComandaEvents = (
  comandas: Comanda[],
  products: Product[],
  services: Service[],
  period: FinancePeriod,
  selectedUnitId?: string
): FinancialEvent[] => {
  const events: FinancialEvent[] = [];
  const productMap = new Map(products.map(product => [product.id, product]));
  const serviceMap = new Map(services.map(service => [service.id, service]));

  comandas
    .filter(comanda => isUnitMatch(comanda.unitId, selectedUnitId))
    .filter(comanda => comanda.status !== 'cancelled')
    .forEach(comanda => {
      const realized = comanda.status === 'closed';
      const status: FinanceEventStatus = realized ? 'realized' : 'forecast';
      const date = toDateKey(realized ? comanda.closedAt || comanda.openedAt : comanda.openedAt);

      pushEvent(events, {
        id: `comanda-${comanda.id}`,
        source: 'comanda',
        label: comanda.clientName ? `Comanda - ${comanda.clientName}` : 'Comanda',
        detail: comanda.origin || comanda.paymentMethod || undefined,
        amount: toNumber(comanda.finalAmount),
        date,
        direction: 'inflow',
        status,
        confidence: realized ? 'confirmed' : 'estimated',
        unitId: comanda.unitId,
        category: 'Comandas',
      }, period);

      (comanda.items || []).forEach(item => {
        if (item.type === 'product') {
          const product = productMap.get(item.itemId);
          const cost = toNumber(product?.costPrice) * toNumber(item.quantity || 1);
          pushEvent(events, {
            id: `product-cogs-${item.id}`,
            source: 'product_cogs',
            label: `Custo - ${item.name}`,
            detail: comanda.clientName,
            amount: cost,
            date,
            direction: 'outflow',
            status,
            confidence: product?.costPrice ? 'estimated' : 'estimated',
            unitId: comanda.unitId,
            category: 'Custo de produtos',
          }, period);
        }

        if (item.type === 'service') {
          const sourceType = Number(item.subscriptionDiscount || 0) > 0 ? 'subscription_service' : 'single_service';
          const calculation = calculateStudioCommission({
            baseAmount: toNumber(item.totalPrice),
            sourceType,
            bookingChannel: comanda.bookingChannel || 'walk_in',
            unitId: comanda.unitId,
          });
          pushEvent(events, {
            id: `commission-${item.id}`,
            source: 'commission',
            label: `Comissão - ${item.name}`,
            detail: comanda.technicianName,
            amount: calculation.amount,
            date,
            direction: 'outflow',
            status,
            confidence: 'estimated',
            unitId: comanda.unitId,
            category: 'Comissões',
          }, period);
        }

        const original = toNumber(item.originalPrice) * toNumber(item.quantity || 1);
        const discount = Math.max(0, original - toNumber(item.totalPrice));
        pushEvent(events, {
          id: `discount-${item.id}`,
          source: 'discount',
          label: `Benefício aplicado - ${item.name}`,
          detail: comanda.clientName,
          amount: discount,
          date,
          direction: 'outflow',
          status,
          confidence: 'confirmed',
          unitId: comanda.unitId,
          category: 'Benefícios',
        }, period);
      });
    });

  return events;
};

const buildAppointmentEvents = (
  calendarEvents: CalendarEvent[],
  services: Service[],
  period: FinancePeriod,
  selectedUnitId?: string,
  comandas: Comanda[] = []
): FinancialEvent[] => {
  const now = startOfDay(new Date());
  const events: FinancialEvent[] = [];
  const appointmentIdsWithComanda = new Set(
    comandas
      .filter(comanda => comanda.status !== 'cancelled')
      .map(comanda => comanda.appointmentId)
      .filter(Boolean)
  );

  calendarEvents
    .filter(event => isUnitMatch(event.unitId, selectedUnitId))
    .filter(event => event.type === 'appointment')
    .filter(event => !event.comandaId)
    .filter(event => !appointmentIdsWithComanda.has(event.id))
    .filter(event => !['cancelled', 'completed', 'no_show'].includes(event.status || ''))
    .forEach(event => {
      const dateKey = eventDateKey(event);
      const date = new Date(`${dateKey}T12:00:00`);
      if (date < now) return;

      const serviceIds = event.serviceSlots?.length
        ? event.serviceSlots.map(slot => slot.serviceId)
        : event.serviceIds?.length
          ? event.serviceIds
          : event.serviceId
            ? [event.serviceId]
            : [];

      const amount = toNumber(event.finalPrice) || getServicePrice(serviceIds, services);

      pushEvent(events, {
        id: `appointment-${event.id}`,
        source: 'appointment',
        label: event.clientName || event.client || event.title || 'Agendamento previsto',
        detail: event.serviceName || event.serviceSlots?.map(slot => slot.serviceName).join(', '),
        amount,
        date: dateKey,
        direction: 'inflow',
        status: 'forecast',
        confidence: event.finalPrice ? 'confirmed' : 'estimated',
        unitId: event.unitId,
        category: 'Agenda',
      }, period);
    });

  return events;
};

const buildTransactionEvents = (
  transactions: Transaction[],
  period: FinancePeriod,
  selectedUnitId?: string
): FinancialEvent[] => {
  const events: FinancialEvent[] = [];

  transactions
    .filter(transaction => isUnitMatch(transaction.unitId, selectedUnitId))
    .forEach(transaction => {
      const status: FinanceEventStatus =
        transaction.status === 'Completed' ? 'realized' :
          transaction.status === 'Overdue' ? 'overdue' :
            'forecast';
      const isGuestRental = isGuestRentalTransaction(transaction);

      pushEvent(events, {
        id: `transaction-${transaction.id}`,
        source: isGuestRental ? 'space_rental' : 'transaction',
        label: transaction.description,
        detail: transaction.category || undefined,
        amount: toNumber(transaction.amount),
        date: toDateKey(transaction.date),
        direction: transaction.type === 'income' ? 'inflow' : 'outflow',
        status,
        confidence: 'manual',
        unitId: transaction.unitId,
        category: isGuestRental
          ? 'Aluguel guest'
          : transaction.type === 'income'
            ? 'Ajustes de receita'
            : transaction.type === 'commission'
              ? 'Comissões manuais'
              : 'Despesas manuais',
      }, period);
    });

  return events;
};

const buildRecurringExpenseEvents = (
  recurringExpenses: RecurringExpense[],
  period: FinancePeriod,
  selectedUnitId?: string
): FinancialEvent[] => {
  const events: FinancialEvent[] = [];

  recurringExpenses
    .filter(expense => isUnitMatch((expense as RecurringExpense & { unitId?: string }).unitId, selectedUnitId))
    .filter(expense => !['inactive', 'cancelled', 'paused'].includes(expense.status))
    .forEach(expense => {
      const unitId = (expense as RecurringExpense & { unitId?: string }).unitId;
      const day = Math.min(Math.max(expense.dueDay || 1, 1), 28);
      const anchor = expense.createdAt ? new Date(expense.createdAt) : period.start;
      let cursor = new Date(period.start.getFullYear(), period.start.getMonth(), day);

      while (cursor <= endOfDay(period.end)) {
        const monthDiff = (cursor.getFullYear() - anchor.getFullYear()) * 12 + (cursor.getMonth() - anchor.getMonth());
        const shouldInclude =
          expense.recurrence === 'monthly' ||
          (expense.recurrence === 'quarterly' && monthDiff % 3 === 0) ||
          (expense.recurrence === 'annual' && cursor.getMonth() === anchor.getMonth()) ||
          !['monthly', 'quarterly', 'annual'].includes(expense.recurrence);

        if (shouldInclude) {
          pushEvent(events, {
            id: `recurring-expense-${expense.id}-${toDateKey(cursor)}`,
            source: 'recurring_expense',
            label: expense.name,
            detail: expense.category,
            amount: toNumber(expense.amount),
            date: toDateKey(cursor),
            direction: 'outflow',
            status: 'forecast',
            confidence: 'estimated',
            unitId,
            category: 'Despesas recorrentes',
          }, period);
        }

        cursor = addMonths(cursor, 1);
      }
    });

  return events;
};

const buildGuestRentalEvents = (
  members: TeamMember[] = [],
  period: FinancePeriod,
  transactionIds: Set<string> = new Set(),
  transactions: Transaction[] = [],
  unitMembers: UnitMember[] = [],
  selectedUnitId?: string
): FinancialEvent[] => {
  const events: FinancialEvent[] = [];
  const unitsByUserId = new Map<string, UnitMember[]>();
  unitMembers.forEach(unitMember => {
    if (!unitMember.userId || !unitMember.unitId) return;
    const rows = unitsByUserId.get(unitMember.userId) || [];
    rows.push(unitMember);
    unitsByUserId.set(unitMember.userId, rows);
  });
  const selectedUnit = selectedUnitId && selectedUnitId !== 'all' ? selectedUnitId : undefined;
  const confirmedUnitsForMember = (member: TeamMember) => {
    const rows = unitsByUserId.get(member.id) || [];
    const ordered = [...rows].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
    return selectedUnit ? ordered.filter(row => row.unitId === selectedUnit) : ordered;
  };
  const guests = members.filter(member =>
    member.compensationProfile === 'guest_rental'
    && toNumber(member.guestRentalAmount) > 0
    && member.status !== 'Inactive'
    && confirmedUnitsForMember(member).length > 0
  );
  const eventUnitIdForMember = (member: TeamMember) => selectedUnit || confirmedUnitsForMember(member)[0]?.unitId;
  const similarRentalGuestCount = (member: TeamMember, amount: number, unitId?: string) =>
    guests.filter(candidate =>
      isSameMoney(candidate.guestRentalAmount, amount)
      && eventUnitIdForMember(candidate) === unitId
      && (candidate.guestRentalPeriod || 'weekly') === (member.guestRentalPeriod || 'weekly')
    ).length;
  const hasRealGuestRentalForDate = (member: TeamMember, dateKey: string, amount: number, unitId: string | undefined, id: string) =>
    transactionIds.has(id)
    || hasMatchingGuestRentalTransaction(
      transactions,
      member,
      dateKey,
      amount,
      unitId,
      similarRentalGuestCount(member, amount, unitId)
    );

  guests.forEach(member => {
    const eventUnitId = eventUnitIdForMember(member);
    const amount = toNumber(member.guestRentalAmount);
    const rentalPeriod = member.guestRentalPeriod || 'weekly';
    if (rentalPeriod === 'monthly') {
      for (
        let cursor = new Date(period.start.getFullYear(), period.start.getMonth(), 1, 12);
        cursor <= period.end;
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1, 12)
      ) {
        const date = toDateKey(cursor);
        const id = `space-rental-${member.id}-${date}`;
        if (hasRealGuestRentalForDate(member, date, amount, eventUnitId, id)) continue;
        pushEvent(events, {
          id,
          source: 'space_rental',
          label: `Aluguel de maca - ${member.name}`,
          detail: 'Mensal',
          amount,
          date,
          direction: 'inflow',
          status: 'forecast',
          confidence: 'estimated',
          unitId: eventUnitId,
          category: 'Aluguel guest',
        }, period);
      }
      return;
    }

    const first = new Date(period.start);
    first.setHours(12, 0, 0, 0);
    for (let date = first; date <= period.end; date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7, 12)) {
      const dateKey = toDateKey(date);
      const id = `space-rental-${member.id}-${dateKey}`;
      if (hasRealGuestRentalForDate(member, dateKey, amount, eventUnitId, id)) continue;
      pushEvent(events, {
        id,
        source: 'space_rental',
        label: `Aluguel de maca - ${member.name}`,
        detail: 'Semanal',
        amount,
        date: dateKey,
        direction: 'inflow',
        status: 'forecast',
        confidence: 'estimated',
        unitId: eventUnitId,
        category: 'Aluguel guest',
      }, period);
    }
  });

  return events;
};

const buildPayrollEvents = (
  paymentRecords: PaymentRecord[],
  period: FinancePeriod,
  selectedUnitId?: string
): FinancialEvent[] => {
  const events: FinancialEvent[] = [];

  paymentRecords
    .filter(record => isScopedUnitMatch(record.unitId, record.scopeUnitIds, selectedUnitId))
    .forEach(record => {
    const date = record.paidAt || `${record.period}-28`;
    const status: FinanceEventStatus = record.status === 'paid' ? 'realized' : 'forecast';
    pushEvent(events, {
      id: `payroll-${record.id}`,
      source: 'payroll',
      label: 'Folha de pagamento',
      detail: record.period,
      amount: toNumber(record.netSalary),
      date: toDateKey(date),
      direction: 'outflow',
      status,
      confidence: record.status === 'paid' ? 'confirmed' : 'estimated',
      unitId: record.unitId,
      category: 'Folha',
    }, period);
  });

  return events;
};

const groupMix = (events: FinancialEvent[], direction: FinanceDirection, colors: string[]) => {
  const groups = new Map<string, number>();
  events
    .filter(event => event.direction === direction && event.status !== 'cancelled')
    .forEach(event => groups.set(event.category, (groups.get(event.category) || 0) + event.amount));

  return Array.from(groups.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, amount], index) => ({
      label,
      amount,
      color: colors[index % colors.length],
    }));
};

const buildChartData = (events: FinancialEvent[], period: FinancePeriod): FinanceMetrics['chartData'] => {
  const days = Math.max(1, Math.ceil((endOfDay(period.end).getTime() - startOfDay(period.start).getTime()) / DAY_MS) + 1);
  const useWeekly = days > 45;
  const buckets = new Map<string, FinanceMetrics['chartData'][number]>();

  const getBucketKey = (dateKey: string): string => {
    if (!useWeekly) return dateKey;
    const date = new Date(`${dateKey}T12:00:00`);
    const weekStart = addDays(date, -date.getDay());
    return toDateKey(weekStart);
  };

  for (let offset = 0; offset < days; offset += useWeekly ? 7 : 1) {
    const date = addDays(period.start, offset);
    const key = getBucketKey(toDateKey(date));
    if (!buckets.has(key)) {
      buckets.set(key, {
        label: useWeekly
          ? `${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`
          : `${date.getDate()}/${date.getMonth() + 1}`,
        date: key,
        realizedInflow: 0,
        forecastInflow: 0,
        realizedOutflow: 0,
        forecastOutflow: 0,
        net: 0,
      });
    }
  }

  events
    .filter(event => event.status !== 'cancelled')
    .forEach(event => {
      const key = getBucketKey(event.date);
      const bucket = buckets.get(key);
      if (!bucket) return;
      if (event.direction === 'inflow' && event.status === 'realized') bucket.realizedInflow += event.amount;
      if (event.direction === 'inflow' && event.status !== 'realized') bucket.forecastInflow += event.amount;
      if (event.direction === 'outflow' && event.status === 'realized') bucket.realizedOutflow += event.amount;
      if (event.direction === 'outflow' && event.status !== 'realized') bucket.forecastOutflow += event.amount;
      bucket.net += event.direction === 'inflow' ? event.amount : -event.amount;
    });

  return Array.from(buckets.values()).sort((a, b) => a.date.localeCompare(b.date));
};

export function buildFinanceMetrics({
  period,
  transactions,
  comandas,
  billingEvents,
  subscriptions,
  services,
  products,
  calendarEvents,
  recurringExpenses,
  paymentRecords,
  members,
  unitMembers,
  selectedUnitId,
}: BuildFinanceMetricsParams): FinanceMetrics {
  const transactionIds = new Set((transactions || []).map(transaction => String(transaction.id)));
  const events = [
    ...buildComandaEvents(comandas, products, services, period, selectedUnitId),
    ...buildBillingEvents(billingEvents, subscriptions, period, selectedUnitId),
    ...buildSubscriptionEvents(subscriptions, billingEvents, period, selectedUnitId),
    ...buildAppointmentEvents(calendarEvents, services, period, selectedUnitId, comandas),
    ...buildTransactionEvents(transactions, period, selectedUnitId),
    ...buildRecurringExpenseEvents(recurringExpenses, period, selectedUnitId),
    ...buildGuestRentalEvents(members || [], period, transactionIds, transactions || [], unitMembers || [], selectedUnitId),
    ...buildPayrollEvents(paymentRecords, period, selectedUnitId),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const activeEvents = events.filter(event => event.status !== 'cancelled');
  const sum = (predicate: (event: FinancialEvent) => boolean) =>
    activeEvents.filter(predicate).reduce((total, event) => total + event.amount, 0);

  const totals = {
    realizedRevenue: sum(event => event.direction === 'inflow' && event.status === 'realized'),
    forecastRevenue: sum(event => event.direction === 'inflow' && event.status !== 'realized'),
    realizedDeductions: sum(event => event.direction === 'outflow' && event.status === 'realized'),
    forecastDeductions: sum(event => event.direction === 'outflow' && event.status !== 'realized'),
    projectedNet: 0,
    overdue: sum(event => event.status === 'overdue'),
    manualAdjustments: sum(event => event.source === 'transaction'),
    benefitDiscounts: sum(event => event.source === 'discount'),
  };
  totals.projectedNet = totals.realizedRevenue + totals.forecastRevenue - totals.realizedDeductions - totals.forecastDeductions;

  const alerts: FinanceMetrics['alerts'] = [];
  if (totals.projectedNet < 0) {
    alerts.push({
      title: 'Resultado projetado negativo',
      description: 'As deduções previstas superam as entradas do período.',
      tone: 'danger',
    });
  }
  if (totals.overdue > 0) {
    alerts.push({
      title: 'Valores em atraso',
      description: 'Há cobranças ou lançamentos vencidos no período.',
      tone: 'warn',
    });
  }
  if (events.length === 0) {
    alerts.push({
      title: 'Sem eventos financeiros no período',
      description: 'Use comandas, projetos, agenda ou lançamentos manuais para alimentar o painel.',
      tone: 'info',
    });
  }
  if (totals.forecastRevenue > 0 && totals.realizedRevenue === 0) {
    alerts.push({
      title: 'Receita ainda não realizada',
      description: 'Existem entradas previstas, mas nenhuma confirmada neste período.',
      tone: 'info',
    });
  }

  return {
    events,
    chartData: buildChartData(activeEvents, period),
    totals,
    revenueMix: groupMix(activeEvents, 'inflow', ['#00bf62', '#f59e0b', '#3b82f6', '#8b5cf6', '#14b8a6']),
    deductionMix: groupMix(activeEvents, 'outflow', ['#ef4444', '#f97316', '#a855f7', '#64748b', '#eab308']),
    alerts,
  };
}
