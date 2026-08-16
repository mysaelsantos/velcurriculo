import { BillingEvent, Subscription } from '../types';

type PaymentMethod = Subscription['paymentMethod'] | string | undefined | null;

const ASAAS_FEE_DEFAULTS = {
  creditPercent: 2.99,
  creditFixed: 0.49,
  boletoFixed: 1.99,
  pixFixed: 1.99,
};

const toNumber = (value: unknown): number => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
};

const roundMoney = (value: number): number => Math.max(0, Math.round(value * 100) / 100);

const normalizeMethod = (method: PaymentMethod): string => String(method || '').toLowerCase();

export const getSubscriptionGrossAmount = (subscription: Subscription): number => {
  if (!subscription.plan) return 0;
  if (subscription.paymentMethod === 'credit' && subscription.plan.creditPrice) return toNumber(subscription.plan.creditPrice);
  if (subscription.paymentMethod === 'boleto' && subscription.plan.boletoPrice) return toNumber(subscription.plan.boletoPrice);
  return toNumber(subscription.plan.price);
};

export const getSubscriptionRecurrenceDivisor = (subscription: Subscription): number => {
  const recurrence = String(subscription.plan?.recurrence || 'monthly').toLowerCase();
  if (recurrence === 'quarterly') return 3;
  if (recurrence === 'semiannual') return 6;
  if (recurrence === 'annual') return 12;
  return 1;
};

export const estimateAsaasFee = (amount: number, paymentMethod?: PaymentMethod): number => {
  const method = normalizeMethod(paymentMethod);
  if (amount <= 0) return 0;

  if (method.includes('credit') || method.includes('credit_card') || method.includes('cartao') || method.includes('cartão')) {
    return roundMoney(amount * (ASAAS_FEE_DEFAULTS.creditPercent / 100) + ASAAS_FEE_DEFAULTS.creditFixed);
  }

  if (method.includes('boleto') || method.includes('bank_slip')) {
    return roundMoney(ASAAS_FEE_DEFAULTS.boletoFixed);
  }

  if (method.includes('pix')) {
    return roundMoney(ASAAS_FEE_DEFAULTS.pixFixed);
  }

  return 0;
};

export const estimateAsaasNetAmount = (amount: number, paymentMethod?: PaymentMethod): number => {
  return roundMoney(amount - estimateAsaasFee(amount, paymentMethod));
};

export const getBillingGrossAmount = (event: BillingEvent): number => toNumber(event.amount);

export const getBillingNetAmount = (event: BillingEvent): number => {
  const netValue = toNumber(event.netValue);
  if (netValue > 0) return netValue;
  return estimateAsaasNetAmount(getBillingGrossAmount(event), event.billingType);
};

export const getBillingFeeAmount = (event: BillingEvent): number => {
  const gross = getBillingGrossAmount(event);
  if (gross <= 0) return 0;
  return roundMoney(gross - getBillingNetAmount(event));
};

export const getSubscriptionEstimatedNetAmount = (subscription: Subscription): number => {
  return estimateAsaasNetAmount(getSubscriptionGrossAmount(subscription), subscription.paymentMethod);
};

export const getSubscriptionEstimatedFeeAmount = (subscription: Subscription): number => {
  return estimateAsaasFee(getSubscriptionGrossAmount(subscription), subscription.paymentMethod);
};

export const getSubscriptionMonthlyGrossAmount = (subscription: Subscription): number => {
  return roundMoney(getSubscriptionGrossAmount(subscription) / getSubscriptionRecurrenceDivisor(subscription));
};

export const getSubscriptionMonthlyEstimatedNetAmount = (subscription: Subscription): number => {
  return roundMoney(getSubscriptionEstimatedNetAmount(subscription) / getSubscriptionRecurrenceDivisor(subscription));
};

export const getSubscriptionMonthlyEstimatedFeeAmount = (subscription: Subscription): number => {
  return roundMoney(getSubscriptionEstimatedFeeAmount(subscription) / getSubscriptionRecurrenceDivisor(subscription));
};
