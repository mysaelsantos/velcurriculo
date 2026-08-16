import React, { useEffect } from 'react';
import { Download, ShieldCheck, X } from 'lucide-react';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { StableModalOverlay } from './StableModalOverlay';

interface PreviewConversionSheetProps {
  isOpen: boolean;
  priceLabel: string;
  isProcessing?: boolean;
  onClose: () => void;
  onPayment: () => void;
}

const PreviewConversionSheet: React.FC<PreviewConversionSheetProps> = ({
  isOpen,
  priceLabel,
  isProcessing = false,
  onClose,
  onPayment,
}) => {
  useModalScrollLock(isOpen, true);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <StableModalOverlay enabled={isOpen} className="z-[9500] preview-conversion-modal-root">
      <button
        type="button"
        className="nav-experiment-modal-backdrop preview-conversion-modal-backdrop"
        aria-label="Continuar editando"
        onClick={onClose}
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="preview-conversion-title"
        className="preview-conversion-modal-panel relative w-full rounded-t-3xl border border-white/70 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] shadow-[0_-24px_70px_rgba(15,23,42,0.22)] sm:mb-5 sm:max-w-md sm:rounded-3xl sm:p-6"
        data-modal-scroll-allowed
      >
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-slate-200 sm:hidden" />

        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          aria-label="Fechar"
        >
          <X size={18} />
        </button>

        <div className="mb-4 flex items-center gap-3 pr-10">
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center text-blue-700">
            <ShieldCheck size={27} />
          </span>
          <div className="min-w-0">
            <h2 id="preview-conversion-title" className="text-lg font-bold leading-tight text-slate-900">
              Quer guardar a versão limpa?
            </h2>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-600">
              PDF + Word profissional
            </p>
          </div>
        </div>

        <p className="mb-5 text-sm leading-relaxed text-slate-600">
          O print pode cortar ou perder qualidade. Baixe o PDF e o documento Word em alta qualidade por {priceLabel}.
        </p>

        <div className="grid gap-2">
          <button
            type="button"
            onClick={onPayment}
            disabled={isProcessing}
            className="btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition-transform active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
          >
            {isProcessing ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Processando...
              </>
            ) : (
              <>
                <Download size={18} />
                Baixar PDF + Word por {priceLabel}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full text-sm font-semibold text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
          >
            Continuar editando
          </button>
        </div>
      </section>
    </StableModalOverlay>
  );
};

export default PreviewConversionSheet;
