import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import type { CanvaFileFormat, ResumeData } from '../../types.js';
import { validatePdfResponseSize, validateRequestBodySize } from '../../server/http/guards.js';
import { renderResumePdf } from '../../server/pdf/resumePdf.js';
import { persistCanvaFiles, persistPdfRender } from '../../server/supabase/pdfStorage.js';
import { claimRenderToken, completeRenderTokenClaim } from '../../server/supabase/renderTokens.js';
import { findTransactionSnapshotForRender } from '../../server/supabase/transactions.js';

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

    const transaction = await findTransactionSnapshotForRender(tokenCheck.paymentId, tokenCheck.resumeHash);
    const resumeSnapshot = transaction?.resume_snapshot as ResumeData | null | undefined;

    if (!resumeSnapshot) {
      return res.status(403).json({ message: 'Snapshot pago nao encontrado para este token.' });
    }

    if (formats) {
      // Sob demanda: uma falha no grafo do motor Canva nao derruba o render padrao do site.
      const { renderCanvaFiles } = await import('../../server/canva/canvaFiles.js');
      const canva = await renderCanvaFiles(resumeSnapshot, { formats });
      const files = await persistCanvaFiles(canva.files, resumeSnapshot, { template: canva.template, pageCount: canva.pageCount });
      await completeRenderTokenClaim(tokenCheck.claimId);
      return res.status(200).json({ engine: 'canva', pageCount: canva.pageCount, renderMs: canva.renderMs, files });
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
