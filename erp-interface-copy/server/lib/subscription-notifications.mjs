const DEFAULT_APP_URL = 'http://localhost:3000';
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function appBaseUrl() {
  if (process.env.VINNX_APP_URL) return process.env.VINNX_APP_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return DEFAULT_APP_URL;
}

function formatCurrency(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(number);
}

function formatDate(value) {
  if (!value) return null;
  const dateOnly = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function paymentMethodLabel(value) {
  const method = String(value || '').toLowerCase();
  if (method.includes('credit') || method.includes('cartao') || method.includes('card')) return 'cartão de crédito';
  if (method.includes('pix')) return 'PIX';
  if (method.includes('boleto') || method.includes('bank')) return 'boleto';
  if (method.includes('cash') || method.includes('dinheiro')) return 'dinheiro';
  return null;
}

function applyTemplate(template, variables) {
  if (!template) return '';
  return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    const value = variables?.[key];
    return value === undefined || value === null || value === '' ? match : String(value);
  });
}

async function fetchAutomationOverride(type) {
  if (!SUPABASE_SERVICE_KEY || !type) return null;
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/push_automation_config?id=eq.${encodeURIComponent(type)}&select=id,enabled,config,messageTemplate,imageUrl&limit=1`, {
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return rows?.[0] || null;
  } catch (error) {
    console.warn('[subscription-notifications] automation override fetch failed:', error.message);
    return null;
  }
}

function getPlanName({ subscription, plan, planName }) {
  return planName || plan?.name || subscription?.plan?.name || subscription?.pendingPlanName || 'seu plano';
}

function getAmount({ payment, plan, amount }) {
  return formatCurrency(amount ?? payment?.value ?? plan?.creditPrice ?? plan?.price);
}

function getDueDate({ payment, subscription, dueDate }) {
  return formatDate(dueDate || payment?.dueDate || subscription?.nextPaymentDate);
}

function withDetails(base, details) {
  const filtered = details.filter(Boolean);
  return filtered.length ? `${base} ${filtered.join(' ')}` : base;
}

export function buildSubscriptionNotification(type, context = {}) {
  const { subscription, plan, payment, scheduledDate, newPlanName } = context;
  const subscriptionId = subscription?.id || context.subscriptionId;
  const planName = getPlanName(context);
  const amount = getAmount(context);
  const dueDate = getDueDate(context);
  const method = paymentMethodLabel(context.paymentMethod || payment?.billingType || subscription?.paymentMethod);
  const variables = {
    plano: planName,
    valor: amount || '',
    vencimento: dueDate || '',
    metodo: method || '',
    assinaturaId: subscriptionId || '',
    novoPlano: newPlanName || planName,
    dataAgendada: scheduledDate ? formatDate(scheduledDate) : '',
  };
  const tag = `${type}-${context.sourceId || payment?.id || subscriptionId || Date.now()}`;
  const regularizeAction = 'regularizar_plano';
  const openAction = 'open_planos';

  const templates = {
    subscription_payment_received: {
      title: 'Pagamento realizado',
      body: withDetails(`Recebemos o pagamento do plano ${planName}. Seus benefícios seguem ativos.`, [
        amount ? `Valor: ${amount}.` : null,
        method ? `Método: ${method}.` : null,
      ]),
      action: openAction,
    },
    subscription_payment_awaiting: {
      title: 'Aguardando pagamento',
      body: withDetails(`Sua assinatura do plano ${planName} foi criada e está aguardando a confirmação do pagamento.`, [
        amount ? `Valor: ${amount}.` : null,
        dueDate ? `Vencimento: ${dueDate}.` : null,
        method ? `Método: ${method}.` : null,
      ]),
      action: openAction,
    },
    subscription_payment_pending: {
      title: 'Pagamento pendente',
      body: withDetails(`Existe uma cobrança pendente no plano ${planName}. Regularize para evitar bloqueios nos benefícios.`, [
        amount ? `Valor: ${amount}.` : null,
        dueDate ? `Vencimento: ${dueDate}.` : null,
      ]),
      action: regularizeAction,
    },
    subscription_overdue: {
      title: 'Plano inadimplente',
      body: withDetails(`O pagamento do plano ${planName} não foi identificado.`, [
        amount ? `Valor em aberto: ${amount}.` : null,
        'Regularize para voltar a usar os benefícios.',
      ]),
      action: regularizeAction,
    },
    subscription_benefits_suspended: {
      title: 'Benefícios suspensos',
      body: withDetails(`Seu plano ${planName} está com pagamento pendente. Seus benefícios ficam suspensos até a regularização.`, [
        amount ? `Valor: ${amount}.` : null,
        dueDate ? `Vencimento: ${dueDate}.` : null,
      ]),
      action: regularizeAction,
    },
    subscription_due_soon: {
      title: 'Cobrança próxima',
      body: withDetails(`A próxima cobrança do plano ${planName} está chegando.`, [
        amount ? `Valor: ${amount}.` : null,
        dueDate ? `Vencimento: ${dueDate}.` : null,
        method ? `Método: ${method}.` : null,
      ]),
      action: openAction,
    },
    subscription_paused: {
      title: 'Plano pausado',
      body: withDetails(`Seu plano ${planName} foi pausado.`, [
        dueDate ? `Benefícios disponíveis até ${dueDate}.` : 'Você pode reativar quando quiser pela área de planos.',
      ]),
      action: openAction,
    },
    subscription_reactivated: {
      title: 'Plano reativado',
      body: `Seu plano ${planName} foi reativado. Seus benefícios estão disponíveis novamente.`,
      action: openAction,
    },
    subscription_cancelled: {
      title: 'Plano cancelado',
      body: withDetails(`Seu plano ${planName} foi cancelado.`, [
        dueDate ? `Benefícios disponíveis até ${dueDate}.` : 'Para voltar a usar os benefícios, assine novamente.',
      ]),
      action: openAction,
    },
    subscription_plan_change_scheduled: {
      title: 'Troca de plano agendada',
      body: withDetails(`A troca para o plano ${newPlanName || planName} foi agendada.`, [
        scheduledDate ? `Aplicação prevista em ${formatDate(scheduledDate)}.` : null,
      ]),
      action: openAction,
    },
    subscription_plan_change_applied: {
      title: 'Troca de plano aplicada',
      body: `A troca para o plano ${newPlanName || planName} foi aplicada. Seus benefícios foram atualizados.`,
      action: openAction,
    },
    subscription_plan_change_cancelled: {
      title: 'Troca de plano cancelada',
      body: `A troca de plano foi cancelada. Seu plano atual permanece sem alteração.`,
      action: openAction,
    },
    subscription_refunded: {
      title: 'Pagamento estornado',
      body: withDetails(`Um pagamento do plano ${planName} foi estornado.`, [
        amount ? `Valor: ${amount}.` : null,
        'Verifique sua assinatura para acompanhar o status dos benefícios.',
      ]),
      action: openAction,
    },
    subscription_chargeback: {
      title: 'Contestação de pagamento',
      body: `Identificamos uma contestação no pagamento do plano ${planName}. Seus benefícios podem ficar suspensos até a regularização.`,
      action: regularizeAction,
    },
  };

  const template = templates[type] || {
    title: 'Atualização do plano',
    body: `Há uma atualização sobre o plano ${planName}.`,
    action: openAction,
  };

  return {
    type,
    title: context.title || template.title,
    body: context.body || template.body,
    tag,
    action: context.action || template.action,
    subscriptionId,
    sourceTable: 'subscriptions',
    sourceId: String(subscriptionId || context.sourceId || tag),
    variables,
  };
}

export async function sendClientSubscriptionNotification(context = {}) {
  const clientId = context.clientId || context.subscription?.clientId;
  if (!clientId) return { skipped: true, reason: 'missing_client_id' };

  let notification = context.notification || buildSubscriptionNotification(context.type, context);
  const override = await fetchAutomationOverride(notification.type);
  if (override && override.enabled === false) {
    return { skipped: true, reason: 'automation_disabled', type: notification.type };
  }
  if (override) {
    const config = override.config || {};
    notification = {
      ...notification,
      title: config.title ? applyTemplate(config.title, notification.variables) : notification.title,
      body: override.messageTemplate ? applyTemplate(override.messageTemplate, notification.variables) : notification.body,
    };
  }
  const action = notification.action || 'open_planos';
  const url = `/#/site?tab=planos&action=${encodeURIComponent(action)}${notification.subscriptionId ? `&subscriptionId=${encodeURIComponent(notification.subscriptionId)}` : ''}`;

  try {
    const response = await fetch(`${appBaseUrl()}/api/push?action=send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.PUSH_API_SECRET ? { 'x-push-secret': process.env.PUSH_API_SECRET } : {}),
      },
      body: JSON.stringify({
        clientId,
        recipientType: 'client',
        recipientId: clientId,
        title: notification.title,
        body: notification.body,
        tag: notification.tag,
        url,
        notificationType: notification.type,
        sourceTable: notification.sourceTable || 'subscriptions',
        sourceId: notification.sourceId || notification.subscriptionId || notification.tag,
        persistInbox: true,
      }),
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      console.warn('[subscription-notifications] push send failed:', response.status, text);
      return { ok: false, status: response.status };
    }
    return await response.json().catch(() => ({ ok: true }));
  } catch (error) {
    console.warn('[subscription-notifications] push send error:', error.message);
    return { ok: false, error: error.message };
  }
}
