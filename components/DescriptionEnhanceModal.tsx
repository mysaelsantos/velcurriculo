import React, { useState, useEffect, useRef } from 'react';
import { CheckCircle2, FileText, Sparkles, Wand2 } from 'lucide-react';
import { StableModalOverlay } from './StableModalOverlay';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import type { Experience } from '../types';
import { enhanceExperiencesBatch, type ExperienceBatchItem } from '../services/aiTextService';

export interface DescriptionEnhanceModalProps {
  isOpen: boolean;
  mode: 'enhance' | 'generate';
  experiences: Experience[];
  onApply: (results: Array<{ id: string; description: string }>) => void;
  onSkip: () => void;
  stableOverlay?: boolean;
}

const DescriptionEnhanceModal: React.FC<DescriptionEnhanceModalProps> = ({
  isOpen,
  mode,
  experiences,
  onApply,
  onSkip,
  stableOverlay = false,
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  useModalScrollLock(isOpen, stableOverlay);

  const targetExperiences: ExperienceBatchItem[] = mode === 'enhance'
    ? experiences.filter((e) => e.description.trim().length > 0)
    : experiences.filter((e) => !e.description.trim() && (e.jobTitle.trim() || e.company.trim()));

  const shouldSkip = !isOpen || experiences.length === 0 || targetExperiences.length === 0;
  const onSkipRef = useRef(onSkip);
  onSkipRef.current = onSkip;

  useEffect(() => {
    if (isOpen && targetExperiences.length === 0 && experiences.length > 0) onSkipRef.current();
  }, [isOpen, targetExperiences.length, experiences.length]);

  if (shouldSkip) return null;

  const handleProcess = async () => {
    setIsProcessing(true);
    setProgress({ current: 0, total: targetExperiences.length });
    setCompletedIds(new Set());

    try {
      const results = await enhanceExperiencesBatch(
        targetExperiences,
        mode,
        (completedIndex, total) => {
          setProgress({ current: completedIndex, total });
          const completedExp = targetExperiences[completedIndex - 1];
          if (completedExp) {
            setCompletedIds((prev) => new Set([...prev, completedExp.id]));
          }
        },
      );
      onApply(results);
    } catch {
      // On total failure, skip gracefully
      onSkip();
    } finally {
      setIsProcessing(false);
    }
  };

  const title = mode === 'enhance'
    ? 'Suas descrições podem ficar ainda melhores'
    : 'Descrições ajudam seu currículo a se destacar';

  const subtitle = mode === 'enhance'
    ? 'Nossa IA pode reescrever suas descrições de forma mais profissional e impactante.'
    : `Identificamos ${targetExperiences.length} experiência${targetExperiences.length > 1 ? 's' : ''} sem descrição. Nossa IA pode gerar descrições com base nos cargos.`;

  const buttonLabel = mode === 'enhance'
    ? 'Melhorar descrições'
    : 'Gerar descrições com IA';

  const skipLabel = mode === 'enhance'
    ? 'Manter como está'
    : 'Preencher manualmente';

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
                <Sparkles className="h-8 w-8" />
              )}
            </div>
            <h2 className="gradient-text text-2xl font-extrabold leading-tight md:text-3xl">
              {title}
            </h2>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-500">
              {subtitle}
            </p>
          </div>

          {/* Experience list preview */}
          <div className="mb-5 max-h-48 space-y-2 overflow-y-auto rounded-xl border border-gray-100 bg-gray-50/50 p-3">
            {targetExperiences.map((exp) => {
              const isDone = completedIds.has(exp.id);
              return (
                <div
                  key={exp.id}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 transition-all duration-300 ${
                    isDone
                      ? 'bg-emerald-50 ring-1 ring-emerald-200'
                      : isProcessing
                        ? 'bg-white ring-1 ring-gray-100'
                        : 'bg-white'
                  }`}
                >
                  <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    isDone
                      ? 'bg-emerald-100 text-emerald-600'
                      : 'bg-blue-50 text-blue-500'
                  }`}>
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <FileText className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-800">
                      {exp.jobTitle || 'Sem cargo'}
                    </p>
                    <p className="truncate text-xs text-gray-500">
                      {exp.company || 'Sem empresa'}
                      {exp.startDate ? ` - ${exp.startDate}` : ''}
                      {exp.endDate ? ` a ${exp.endDate}` : ''}
                    </p>
                  </div>
                  {mode === 'enhance' && !isProcessing && (
                    <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-600">
                      Melhorar
                    </span>
                  )}
                  {mode === 'generate' && !isProcessing && (
                    <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-600">
                      Gerar
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Processing state */}
          {isProcessing && (
            <div className="mb-4 flex flex-col items-center gap-2">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-vel-600 to-vel-500 transition-all duration-500"
                  style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 0}%` }}
                />
              </div>
              <p className="text-xs font-medium text-gray-500">
                Processando experiência {progress.current} de {progress.total}...
              </p>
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

export default DescriptionEnhanceModal;
