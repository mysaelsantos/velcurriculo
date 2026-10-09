import { logServerError } from '../../server/http/safeLogging.js';
import { validateRequestBodySize as safeBodySize } from '../../server/http/guards.js';
import { protectRequest, limitSetting, safeRequestError } from '../../server/http/requestSecurity.js';
import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import type { PdfRenderRequest } from '../../types.js';
import { validatePdfResponseSize, validateRequestBodySize, isValidPdfRenderRequest } from '../../server/http/guards.js';
import { renderResumePdf } from '../../server/pdf/resumePdf.js';
import { tokenDeServicoValido } from '../../server/http/protection.js';

/** Largura da previa em imagem: nitida no celular e leve (a final, paga, sai em 1588 px). */
const CANVA_PREVIEW_WIDTH_PX = 1100;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed.' });
  }

  if (!validateRequestBodySize(req.body)) {
    return res.status(413).json({ message: 'Payload muito grande para preview.' });
  }

  if (!isValidPdfRenderRequest(req.body)) {
    return res.status(400).json({ message: 'Invalid resume payload.' });
  }

  try {
    await protectRequest(req, 'pdf-preview', limitSetting('PDF_PREVIEW_RATE_LIMIT_PER_HOUR', 20));
    const body = req.body as PdfRenderRequest;

    // Motor Canva (o visual do site): previa como IMAGEM com marca d'agua - e o que o
    // WhatsApp mostra direto na conversa. Nunca sai sem marca por esta rota (nao pede token).
    if (body.options?.engine === 'canva') {
      // So o bot (token de servico) usa este motor no servidor; o site desenha no navegador.
      // Sem isto, a rota publica viraria um gerador de imagem gratuito (~1 s de CPU por chamada).
      if (!tokenDeServicoValido(req)) {
        return res.status(401).json({ message: 'Motor Canva no servidor exige token de servico.' });
      }
      // Carregado SOB DEMANDA: o motor Canva puxa o grafo do site (services/); se algo nele
      // falhar ao carregar, so este caminho cai - a previa padrao do site segue no ar.
      const { renderCanvaFiles } = await import('../../server/canva/canvaFiles.js');
      const canva = await renderCanvaFiles(body.resume, { formats: ['png'], watermark: 'PRÉVIA', widthPx: CANVA_PREVIEW_WIDTH_PX });
      const total = canva.files.reduce((sum, file) => sum + file.bytes.byteLength, 0);
      if (!validatePdfResponseSize(total)) {
        return res.status(413).json({ message: 'Previa muito grande para resposta direta.' });
      }
      return res.status(200).json({
        engine: 'canva',
        watermarked: true,
        template: canva.template,
        pageCount: canva.pageCount,
        renderMs: canva.renderMs,
        pages: canva.files.map(file => ({ page: file.page, fileName: file.fileName, pngBase64: file.bytes.toString('base64') })),
      });
    }

    const rendered = await renderResumePdf({
      resume: body.resume,
      options: {
        ...body.options,
        persist: false,
        source: 'preview',
        watermark: true
      }
    });

    if (!validatePdfResponseSize(rendered.byteLength)) {
      return res.status(413).json({ message: 'PDF muito grande para preview.' });
    }

    return res.status(200).json(rendered);
  } catch (error) {
    logServerError('[pdf/preview]', error);
    const safe = safeRequestError(error);
    return res.status(safe.status).json({ message: safe.message });
  }
}
