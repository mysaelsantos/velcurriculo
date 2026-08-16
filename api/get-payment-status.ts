import type { VercelRequest, VercelResponse } from '../server/http/vercelTypes.js';
import { getPayment } from '../server/mercadopago/client.js';
import { createRenderToken } from '../server/supabase/renderTokens.js';
import {
  findAuthorizedStatusTransaction,
  syncTransactionFromPayment
} from '../server/supabase/transactions.js';
import { createProfileSetupToken, provisionProfileFromTransaction } from '../server/supabase/profiles.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') return res.status(405).json({ message: 'Metodo nao permitido.' });

  const body = req.body || {};
  const paymentId = body.paymentId;
  const externalReference = body.externalReference;
  const statusSecret = body.statusSecret;

  if (!paymentId || Number.isNaN(Number(paymentId))) {
    return res.status(400).json({ message: 'ID do pagamento invalido.' });
  }

  if (!externalReference || !statusSecret) {
    return res.status(401).json({ message: 'Autorizacao de status ausente.' });
  }

  try {
    let transaction = await findAuthorizedStatusTransaction({
      paymentId: String(paymentId),
      externalReference: String(externalReference),
      statusSecret: String(statusSecret)
    });

    if (!transaction) {
      return res.status(403).json({ message: 'Pagamento nao pertence a esta sessao.' });
    }

    if (transaction.status === 'pending') {
      const payment = await getPayment(String(paymentId));
      await syncTransactionFromPayment(payment);
      transaction = await findAuthorizedStatusTransaction({
        paymentId: String(paymentId),
        externalReference: String(externalReference),
        statusSecret: String(statusSecret)
      });
    }

    const status = transaction?.status || 'pending';
    const response: Record<string, unknown> = {
      status,
      id: paymentId,
      externalReference,
      date_created: transaction?.created_at
    };

    if (status === 'succeeded') {
      if (!transaction?.resume_hash || !transaction?.resume_snapshot) {
        return res.status(409).json({ message: 'Pagamento aprovado sem snapshot de curriculo. Gere um novo Pix para esta versao.' });
      }
      await provisionProfileFromTransaction(transaction);
      response.renderToken = await createRenderToken(
        String(paymentId),
        transaction?.customer_email,
        transaction?.resume_hash
      );
      if (transaction.product === 'pdf_plus_site') {
        response.profileSetupToken = await createProfileSetupToken(transaction.customer_email, String(paymentId));
        response.product = 'pdf_plus_site';
      }
    }

    return res.status(200).json(response);
  } catch (error: any) {
    console.error('[get-payment-status]', error);
    return res.status(error?.status === 404 ? 404 : 500).json({ message: 'Erro ao verificar status.' });
  }
}
