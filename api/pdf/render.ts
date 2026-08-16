import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import type { ResumeData } from '../../types.js';
import { validatePdfResponseSize, validateRequestBodySize } from '../../server/http/guards.js';
import { renderResumePdf } from '../../server/pdf/resumePdf.js';
import { persistPdfRender } from '../../server/supabase/pdfStorage.js';
import { claimRenderToken, completeRenderTokenClaim } from '../../server/supabase/renderTokens.js';
import { findTransactionSnapshotForRender } from '../../server/supabase/transactions.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed.' });
  }

  if (!validateRequestBodySize(req.body)) {
    return res.status(413).json({ message: 'Payload muito grande para renderizacao.' });
  }

  try {
    const body = req.body || {};
    const tokenCheck = await claimRenderToken(body.options?.renderToken || body.renderToken);
    if (!tokenCheck.valid || !tokenCheck.paymentId || !tokenCheck.resumeHash) {
      return res.status(403).json({ message: tokenCheck.message || 'Pagamento nao confirmado.' });
    }

    const transaction = await findTransactionSnapshotForRender(tokenCheck.paymentId, tokenCheck.resumeHash);
    const resumeSnapshot = transaction?.resume_snapshot as ResumeData | null | undefined;

    if (!resumeSnapshot) {
      return res.status(403).json({ message: 'Snapshot pago nao encontrado para este token.' });
    }

    const rendered = await renderResumePdf({
      resume: resumeSnapshot,
      options: {
        ...body.options,
        persist: false,
        source: 'download',
        watermark: false
      }
    });

    if (!validatePdfResponseSize(rendered.byteLength)) {
      return res.status(413).json({ message: 'PDF muito grande para resposta direta.' });
    }

    const result = await persistPdfRender(rendered, resumeSnapshot, { requireStorage: true });

    await completeRenderTokenClaim(tokenCheck.claimId);

    res.status(200).json(result);
  } catch (error) {
    console.error('[pdf/render]', error);
    res.status(500).json({ message: 'Erro ao gerar PDF.' });
  }
}
