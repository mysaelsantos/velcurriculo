import UnpaidPrintGuard from '../../components/UnpaidPrintGuard';
import ResumeFitStatus from '../../components/ResumeFitStatus';
import { isLegacyResumeFitEnabled } from '../../shared/resumeLayoutSettings';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import type { ResumeData } from '../../types';
import type { CanvasDocument } from '../../services/canvaDocument';
import { A4_HEIGHT_PX, A4_WIDTH_PX } from '../../services/resumeLayout';
import { buildCanvaResumeDocument } from '../../services/canvaPdfDownload';
import { getHeaderContrastColors } from '../../services/themeContrast';
import useSwipeNavigation from '../../hooks/useSwipeNavigation';
import ErrorBoundary from '../../components/ErrorBoundary';
import type { PageHit } from '../../services/canvaHitTest';
import PreviewTargetLayer from './VelPreviewTargets';
import type {SwipeDirection} from '../../shared/horizontalSwipe';

const CanvaEnginePreview = React.lazy(() => import('../../components/CanvaEnginePreview'));

/**
 * Prévia do currículo da interface Vel.
 *
 * É o mesmo bloco de produção do `App.tsx` (motor Canva, paginação, arraste entre páginas e
 * escudo contra captura antes do pagamento), reproduzido aqui sem tocar no motor nem nos
 * componentes de desenho. O enquadramento usa a área disponível desta tela.
 *
 * Tocar numa parte do currículo (`onEditTarget`) também não mexe neles: a camada
 * `PreviewTargetLayer` fica na moldura desta tela e lê o documento que já temos aqui.
 */
export default function VelResumePreview({ resume, isPaid, showFillHints, onEditTarget, editEnabled = false, keyboardOpen = false,onEdgeSwipe, showFitStatus = true }: {
  resume: ResumeData;
  isPaid: boolean;
  showFillHints: boolean;
  /** Toque (ou clique) numa parte do currículo. */
  onEditTarget?: (hit: PageHit) => void;
  editEnabled?: boolean;
  /** Preserva o enquadramento anterior enquanto a área do preview rola acima do teclado. */
  keyboardOpen?: boolean;
  onEdgeSwipe?: (direction:SwipeDirection)=>void;
  showFitStatus?: boolean;
}) {
  const layoutRef = useRef<HTMLDivElement>(null);
  const fullHeight = useRef(0);
  const keyboardRef = useRef(keyboardOpen);
  keyboardRef.current = keyboardOpen;
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const [fitHeight, setFitHeight] = useState(1);
  const [canvaDocument, setCanvaDocument] = useState<CanvasDocument | null>(null);
  const [renderedResume, setRenderedResume] = useState<ResumeData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [shield, setShield] = useState(false);
  const shieldTimer = useRef<number | null>(null);
  const longPress = useRef<{ timer: number | null; x: number; y: number }>({ timer: null, x: 0, y: 0 });

  useLayoutEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return;
    const measure = () => {
      const editing = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
      // A animação do teclado começa antes de atingir o limiar de keyboardOpen.
      const shrinkingForKeyboard = editing && window.visualViewport && window.visualViewport.height < window.innerHeight - 1;
      if (!keyboardRef.current && !shrinkingForKeyboard) fullHeight.current = layout.clientHeight;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layout);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return;
    const measure = () => {
      const height = Math.max(1, slot.clientHeight);
      setFitHeight(height);
      const width = Math.min(A4_WIDTH_PX, slot.clientWidth, height * A4_WIDTH_PX / A4_HEIGHT_PX);
      slot.parentElement?.style.setProperty('--vel-sheet-width', `${width}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    return () => observer.disconnect();
  }, []);

  useEffect(() => () => {
    if (shieldTimer.current) clearTimeout(shieldTimer.current);
    if (longPress.current.timer) clearTimeout(longPress.current.timer);
  }, []);

  // Mesmo ciclo do App: reconstrói o documento 80 ms depois da última edição.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const result = await buildCanvaResumeDocument(resume);
        if (cancelled) return;
        setCanvaDocument(result.documentModel);
        setRenderedResume(resume);
        setPreviewError(null);
        setCurrentPage(previous => Math.min(Math.max(1, previous), Math.max(1, result.documentModel.pages.length)));
      } catch (error) {
        console.error('[Vel] Falha ao montar documento:', error);
        if (!cancelled) setPreviewError('Não foi possível atualizar o preview agora. Continue preenchendo; vamos tentar novamente automaticamente.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [resume]);

  const pageCount = canvaDocument?.pages.length || 1;
  const { handlers: swipeHandlers, swipeStyle } = useSwipeNavigation(pageCount, currentPage, setCurrentPage, keyboardOpen,{onEdgeSwipe,context:resume});
  const color = resume.style?.color || '#002e9e';
  const paginationTextColor = useMemo(() => getHeaderContrastColors(color).primary, [color]);
  const isTemplateTransitioning = isLoading && Boolean(canvaDocument) && canvaDocument?.theme.template !== (resume.style?.template || 'template-modern');

  const pulseShield = () => {
    if (isPaid) return;
    setShield(true);
    if (shieldTimer.current) clearTimeout(shieldTimer.current);
    shieldTimer.current = window.setTimeout(() => setShield(false), 1400);
  };

  const clearLongPress = () => {
    if (longPress.current.timer) clearTimeout(longPress.current.timer);
    longPress.current.timer = null;
  };

  return (
    <div ref={layoutRef} className="vel-preview-layout" style={keyboardOpen && fullHeight.current ? { height: fullHeight.current } : undefined}>
      <UnpaidPrintGuard active={!isPaid} />
      <div ref={slotRef} className="vel-preview-sheet-slot">
        <div id="resume-preview" className="w-full">
          <div
            ref={frameRef}
            className="vel-page-frame w-full"
            data-page={currentPage} data-page-count={pageCount}
            style={{ position: 'relative', touchAction: keyboardOpen ? 'pan-y pinch-zoom' : 'pinch-zoom', userSelect: 'none', ...swipeStyle }}
            onTouchStart={event => {
              swipeHandlers.onTouchStart(event);
              const touch = event.touches[0];
              clearLongPress();
              if (event.touches.length!==1 || !touch || isPaid) return;
              longPress.current = { x: touch.clientX, y: touch.clientY, timer: window.setTimeout(pulseShield, 550) };
            }}
            onTouchMove={event => {
              swipeHandlers.onTouchMove(event);
              if(event.touches.length!==1){clearLongPress();return;}
              const touch = event.touches[0];
              if (touch && Math.hypot(touch.clientX - longPress.current.x, touch.clientY - longPress.current.y) > 10) clearLongPress();
            }}
            onTouchEnd={event => {
              swipeHandlers.onTouchEnd(event);
              clearLongPress();
            }}
            onTouchCancel={() => {
              swipeHandlers.onTouchCancel();
              clearLongPress();
            }}
            onMouseDown={swipeHandlers.onMouseDown}
            onMouseMove={swipeHandlers.onMouseMove}
            onMouseUp={swipeHandlers.onMouseUp}
            onMouseLeave={swipeHandlers.onMouseLeave}
            onContextMenu={event => {
              if (isPaid) return;
              event.preventDefault();
              pulseShield();
            }}
          >
            {shield && (
              <div className="absolute inset-0 z-[120] flex flex-col items-center justify-center bg-white/95 p-6 text-center text-slate-700 backdrop-blur-sm">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-700">
                  <FileText className="h-6 w-6" />
                </div>
                <p className="text-sm font-bold">Versão limpa disponível</p>
                <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-slate-500">Baixe o PDF e o Word em alta qualidade para guardar sem cortes.</p>
              </div>
            )}
            <ErrorBoundary>
              <React.Suspense fallback={<div className="flex items-center justify-center text-sm text-gray-500">Carregando preview Canva...</div>}>
                <div ref={hostRef} className={`transition-all duration-300 ease-out ${isTemplateTransitioning ? 'opacity-0 scale-[0.985]' : 'opacity-100 scale-100'}`}>
                  <CanvaEnginePreview documentModel={canvaDocument} currentPage={currentPage} showFillHints={showFillHints} fitHeight={fitHeight} />
                </div>
              </React.Suspense>
            </ErrorBoundary>
            {onEditTarget && (
              <PreviewTargetLayer
                frameRef={frameRef}
                hostRef={hostRef}
                page={canvaDocument?.pages[currentPage - 1] ?? null}
                enabled={editEnabled && !shield && !isTemplateTransitioning && Boolean(canvaDocument)}
                bandIsDark={!getHeaderContrastColors(color).isLight}
                onSelect={onEditTarget}
              />
            )}
          </div>
        </div>
      </div>
      {previewError && (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700 shadow-sm" role="status" aria-live="polite">
          {canvaDocument ? 'O preview anterior foi mantido enquanto tentamos atualizar de novo.' : previewError}
        </div>
      )}
      {showFitStatus && (isLegacyResumeFitEnabled(resume.style) || (renderedResume === resume && canvaDocument?.metadata.adjustment?.status === 'rejected')) && <ResumeFitStatus result={canvaDocument?.metadata.fitToOnePage} adjustment={canvaDocument?.metadata.adjustment} pending={renderedResume !== resume} error={Boolean(previewError)} />}
      <div className="vel-preview-pagination" data-visible={pageCount > 1} aria-hidden={pageCount <= 1}>
        <nav className="vel-preview-pagination-inner" aria-label="Páginas do currículo">
          <div className="vel-preview-pagination-buttons">
            {Array.from({ length: pageCount }).map((_, index) => (
              <button
                key={index}
                type="button"
                aria-label={`Página ${index + 1}`}
                aria-current={currentPage === index + 1 ? 'page' : undefined}
                tabIndex={pageCount > 1 ? 0 : -1}
                disabled={pageCount <= 1}
                onClick={() => setCurrentPage(index + 1)}
                className={`pagination-btn ${currentPage === index + 1 ? 'active' : ''}`}
                style={currentPage === index + 1 ? { backgroundColor: color, color: paginationTextColor } : undefined}
              >
                {index + 1}
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  );
}
