import type { VercelRequest, VercelResponse } from '../../server/http/vercelTypes.js';
import type { PdfRenderRequest } from '../../types.js';
import { validatePdfResponseSize, validateRequestBodySize, isValidPdfRenderRequest } from '../../server/http/guards.js';
import { renderResumePdf } from '../../server/pdf/resumePdf.js';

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
    const body = req.body as PdfRenderRequest;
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
    console.error('[pdf/preview]', error);
    return res.status(500).json({ message: 'Erro ao gerar preview do PDF.' });
  }
}
