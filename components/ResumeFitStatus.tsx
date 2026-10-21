import type { CanvasFitResult, CanvasManualAdjustment } from '../services/canvaFitToPage';

export default function ResumeFitStatus({ result, adjustment, pending, error }: { result?: CanvasFitResult; adjustment?: CanvasManualAdjustment; pending: boolean; error: boolean }) {
  const message = error ? 'Não foi possível verificar o ajuste agora.'
    : !pending && adjustment?.status === 'rejected' ? 'O ajuste não pôde ser aplicado com segurança. O tamanho original foi mantido.'
    : pending || !result ? 'Verificando o ajuste para uma página…'
    : result.status === 'adjusted' ? 'Ajustado para uma página. Foto e QR Codes mantêm o tamanho original.'
    : result.status === 'already-fits' ? 'Seu currículo já cabe em uma página.'
    : 'O conteúdo não coube em uma página com boa leitura. O formato original foi mantido.';
  return <p role="status" data-testid="fit-to-one-page-status" className="px-3 py-2 text-center text-xs text-gray-600" style={{ flexShrink: 0, margin: 0 }}>{message}</p>;
}
