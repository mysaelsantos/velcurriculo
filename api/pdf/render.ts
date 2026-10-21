import { logServerError } from '../../server/http/safeLogging.js';
import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import type { CanvaFileFormat, ResumeData } from '../../types.js';
import { validateRequestBodySize } from '../../server/http/guards.js';
import { cachedPaidFiles, cachedPaidLegacyPdf } from '../../server/supabase/paidFileCache.js';
import { safeRequestError } from '../../server/http/requestSecurity.js';
import { releaseRenderTokenClaim } from '../../server/supabase/renderTokens.js';
import { claimRenderToken, completeRenderTokenClaim } from '../../server/supabase/renderTokens.js';
import { findTransactionSnapshotForRender } from '../../server/supabase/transactions.js';
import { hashResumeSnapshot } from '../../server/security/resumeAuthorization.js';
import { assessResumeOwnership } from '../../shared/resumeOwnership.js';

const CANVA_FORMATS: CanvaFileFormat[] = ['pdf', 'png', 'docx'];

/**
 * `formats` pede o motor Canva (o visual do site, usado pelo bot do WhatsApp): os arquivos
 * pedidos saem de UM resgate do renderToken e vao para o bucket. Sem `formats`, o
 * comportamento de sempre (PDF do pdfmake).
 */
function requestedCanvaFormats(body: { formats?: unknown }): CanvaFileFormat[] | null | 'invalid' {
  if (body.formats === undefined) return null;
  if (!Array.isArray(body.formats) || body.formats.length === 0) return 'invalid';
  if (!body.formats.every(format => CANVA_FORMATS.includes(format as CanvaFileFormat))) return 'invalid';
  return [...new Set(body.formats as CanvaFileFormat[])];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed.' });
  }

  if (!validateRequestBodySize(req.body)) {
    return res.status(413).json({ message: 'Payload muito grande para renderizacao.' });
  }

  let activeClaim: string | undefined;
  try {
    const body = req.body || {};
    // Validado ANTES de resgatar o token: o token e de uso unico, pedido malformado nao pode gasta-lo.
    const formats = requestedCanvaFormats(body);
    if (formats === 'invalid') {
      return res.status(400).json({ message: 'formats deve listar pdf, png e/ou docx.' });
    }

    const tokenCheck = await claimRenderToken(body.options?.renderToken || body.renderToken);
    if (!tokenCheck.valid || !tokenCheck.paymentId || !tokenCheck.resumeHash) {
      return res.status(403).json({ message: tokenCheck.message || 'Pagamento nao confirmado.' });
    }

    activeClaim = tokenCheck.claimId;
    const sourceHash=tokenCheck.sourceResumeHash||tokenCheck.resumeHash;
    const transaction = await findTransactionSnapshotForRender(tokenCheck.paymentId,sourceHash);
    const revision=tokenCheck.authorizedSnapshot;
    const resumeSnapshot = (revision||transaction?.resume_snapshot) as ResumeData | null | undefined;

    if (!resumeSnapshot) {
      return res.status(403).json({ message: 'Snapshot pago nao encontrado para este token.' });
    }
    if(!transaction || (revision && (hashResumeSnapshot(revision)!==tokenCheck.resumeHash || assessResumeOwnership(transaction.resume_snapshot,revision).decision!=='same_person'))){
      return res.status(403).json({message:'A versão solicitada não está autorizada por esta compra.'});
    }

    if (formats) {
      const result = await cachedPaidFiles(resumeSnapshot, tokenCheck.resumeHash!, formats);
      if (!await findTransactionSnapshotForRender(tokenCheck.paymentId, sourceHash)) return res.status(403).json({message:'Pagamento revogado durante a preparação.'});
      await completeRenderTokenClaim(tokenCheck.claimId);
      activeClaim = undefined;
      return res.status(200).json(result);
    }

    const result = await cachedPaidLegacyPdf(resumeSnapshot, tokenCheck.resumeHash!);
    if (!await findTransactionSnapshotForRender(tokenCheck.paymentId, sourceHash)) return res.status(403).json({message:'Pagamento revogado durante a preparação.'});
    await completeRenderTokenClaim(tokenCheck.claimId);
    activeClaim = undefined;

    res.status(200).json(result);
  } catch (error) {
    logServerError('[pdf/render]', error);
    const safe = safeRequestError(error);
    res.status(safe.status).json({ message: safe.message });
  } finally {
    if (activeClaim) await releaseRenderTokenClaim(activeClaim).catch(() => undefined);
  }
}
