interface CreatePixPaymentInput {
  amount: number;
  description: string;
  email: string;
  firstName?: string;
  lastName?: string;
  externalReference: string;
  notificationUrl: string;
  idempotencyKey: string;
  expiresAt?: string;
  product?: 'pdf_only' | 'pdf_plus_site';
  resumeHash?: string;
}

const API_BASE = 'https://api.mercadopago.com/v1';

function accessToken() {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN;
  if (!token) throw new Error('MERCADO_PAGO_ACCESS_TOKEN missing.');
  return token;
}

async function mercadoPagoFetch(path: string, init: RequestInit = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken()}`,
      ...(init.headers || {})
    }
  });

  const body: any = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body?.message || body?.error || `Mercado Pago HTTP ${response.status}`;
    throw new Error(String(message));
  }

  return body;
}

export async function createPixPayment(input: CreatePixPaymentInput): Promise<any> {
  return mercadoPagoFetch('/payments', {
    method: 'POST',
    headers: {
      'X-Idempotency-Key': input.idempotencyKey
    },
    body: JSON.stringify({
      transaction_amount: input.amount,
      description: input.description,
      payment_method_id: 'pix',
      date_of_expiration: input.expiresAt || new Date(Date.now() + 600000).toISOString(),
      external_reference: input.externalReference,
      metadata: { product: input.product, resume_hash: input.resumeHash },
      notification_url: input.notificationUrl,
      payer: {
        email: input.email,
        first_name: input.firstName || 'Cliente',
        last_name: input.lastName || 'VelCurriculo'
      }
    })
  });
}

export async function getPayment(paymentId: string | number): Promise<any> {
  return mercadoPagoFetch(`/payments/${encodeURIComponent(String(paymentId))}`, {
    method: 'GET'
  });
}
