import React, { useState, useEffect, useRef } from 'react';
import { AlignLeft, Sparkles, Wand2 } from 'lucide-react';
import { StableModalOverlay } from './StableModalOverlay';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import type { Experience } from '../types';
import { enhanceText } from '../services/aiTextService';

export interface SummaryEnhanceModalProps {
  isOpen: boolean;
  mode: 'enhance' | 'generate';
  currentSummary: string;
  jobTitle: string;
  experiences: Experience[];
  onApply: (newSummary: string) => void;
  onSkip: () => void;
  stableOverlay?: boolean;
}

const SummaryEnhanceModal: React.FC<SummaryEnhanceModalProps> = ({
  isOpen,
  mode,
  currentSummary,
  jobTitle,
  experiences,
  onApply,
  onSkip,
  stableOverlay = false,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  useModalScrollLock(isOpen, stableOverlay);

  // Check if we have enough context to generate/enhance
  const hasContext = Boolean(jobTitle.trim())
    || experiences.some((e) => e.jobTitle.trim() || e.company.trim() || e.description.trim());

  const shouldSkip = !isOpen || !hasContext;
  const onSkipRef = useRef(onSkip);
  onSkipRef.current = onSkip;

  useEffect(() => {
    if (isOpen && !hasContext) onSkipRef.current();
  }, [isOpen, hasContext]);

  if (shouldSkip) return null;

  const handleProcess = async () => {
    setIsProcessing(true);
    try {
      const enhanced = await enhanceText({
        task: 'summary',
        text: currentSummary,
        context: {
          jobTitle,
          experiences: experiences.map((exp) => ({
            jobTitle: exp.jobTitle,
            company: exp.company,
            startDate: exp.startDate,
            endDate: exp.endDate,
            description: exp.description,
          })),
        },
      });
      onApply(enhanced);
    } catch {
      onSkip();
    } finally {
      setIsProcessing(false);
    }
  };

  const title = mode === 'enhance'
    ? 'Seu resumo profissional pode ficar melhor'
    : 'Um resumo profissional faz diferença';

  const subtitle = mode === 'enhance'
    ? 'Nossa IA pode reescrever seu resumo de forma mais objetiva e impactante.'
    : 'Com base nas suas experiências e no cargo, podemos gerar um resumo profissional automaticamente.';

  const buttonLabel = mode === 'enhance'
    ? 'Melhorar resumo'
    : 'Gerar resumo com IA';

  const skipLabel = mode === 'enhance'
    ? 'Manter como está'
    : 'Escrever depois';

  return (
    <StableModalOverlay enabled={stableOverlay} className="z-[201]">
      <div
        className={`app-modal-backdrop backdrop-blur-sm ${stableOverlay ? 'nav-experiment-modal-backdrop' : 'transition-opacity'}`}
      />

      <div
        className={`relative flex w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl app-modal-scroll-panel ${stableOverlay ? 'nav-experiment-modal-panel' : 'animate-fade-in-scale'}`}
        data-modal-scroll-allowed
      >
        <div className="flex flex-col p-5 md:p-7">
          {/* Header */}
          <div className="mb-5 flex flex-col items-center text-center">
            <div className="mb-3 text-vel-600">
              {mode === 'enhance' ? (
                <Wand2 className="h-8 w-8" />
              ) : (
                <AlignLeft className="h-8 w-8" />
              )}
            </div>
            <h2 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">
              {title}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-500">
              {subtitle}
            </p>
          </div>

          {/* Current summary preview (enhance mode only) */}
          {mode === 'enhance' && currentSummary.trim() && (
            <div className="mb-5 rounded-xl border border-gray-100 bg-gray-50/50 p-4">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Resumo atual
              </p>
              <p className="line-clamp-4 text-sm leading-relaxed text-gray-600">
                {currentSummary}
              </p>
            </div>
          )}

          {/* Context preview (generate mode only) */}
          {mode === 'generate' && (
            <div className="mb-5 rounded-xl border border-gray-100 bg-gray-50/50 p-4">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Base para geração
              </p>
              <div className="space-y-1.5">
                {jobTitle.trim() && (
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 rounded bg-vel-50 px-1.5 py-0.5 text-[10px] font-bold text-vel-600">
                      Cargo
                    </span>
                    <span className="truncate text-sm text-gray-700">{jobTitle}</span>
                  </div>
                )}
                {experiences.filter((e) => e.jobTitle.trim() || e.company.trim()).slice(0, 3).map((exp) => (
                  <div key={exp.id} className="flex items-center gap-2">
                    <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600">
                      Exp
                    </span>
                    <span className="truncate text-sm text-gray-700">
                      {exp.jobTitle}{exp.company ? ` - ${exp.company}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleProcess}
              disabled={isProcessing}
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-vel-600 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-blue-500/20 transition hover:bg-vel-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
            >
              {isProcessing ? (
                <>
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  <span>Processando...</span>
                </>
              ) : (
                <>
                  {mode === 'enhance' ? <Wand2 className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                  <span>{buttonLabel}</span>
                </>
              )}
            </button>

            {!isProcessing && (
              <button
                type="button"
                onClick={onSkip}
                className="flex min-h-[40px] w-full items-center justify-center text-sm font-semibold text-gray-500 transition-colors hover:text-gray-700"
              >
                {skipLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </StableModalOverlay>
  );
};

export default SummaryEnhanceModal;
