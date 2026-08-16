import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronUp, Sparkles, User, X } from 'lucide-react';
import { StableModalOverlay } from './StableModalOverlay';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { restorePortugueseAccents, type AiProfile, type AiSuggestion } from '../services/aiTextService';

interface AiSuggestionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  suggestions: AiSuggestion[];
  profile: AiProfile | null;
  isLoading: boolean;
  reviewError?: string | null;
  onApply: (suggestion: AiSuggestion) => void | Promise<void>;
  onDismiss: (suggestionId: string) => void;
  stableOverlay?: boolean;
}

const PROFILE_LABELS: Record<string, string> = {
  primeiro_emprego: 'Primeiro emprego',
  estagiario: 'Estagiário',
  operacional: 'Operacional',
  administrativo: 'Administrativo',
  tecnico: 'Técnico',
  gerencial: 'Gerencial',
  executivo: 'Executivo',
  autonomo: 'Autônomo',
  transicao_carreira: 'Transição de carreira',
};

const SuggestionCard: React.FC<{
  suggestion: AiSuggestion;
  onApply: (suggestion: AiSuggestion) => void | Promise<void>;
  onDismiss: (id: string) => void;
}> = ({ suggestion, onApply, onDismiss }) => {
  const [expanded, setExpanded] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState('');
  const isMountedRef = useRef(true);

  useEffect(() => () => {
    isMountedRef.current = false;
  }, []);

  // For import suggestions that need lazy loading
  const needsLazyLoad = suggestion.source === 'import' && !suggestion.suggested;
  const displaySuggestion: AiSuggestion = {
    ...suggestion,
    label: restorePortugueseAccents(suggestion.label),
    suggested: restorePortugueseAccents(suggestion.suggested),
    reason: restorePortugueseAccents(suggestion.reason),
  };

  const handleApply = async () => {
    setApplyError('');
    setIsApplying(true);
    try {
      await onApply(displaySuggestion);
    } catch {
      if (isMountedRef.current) {
        setApplyError('Não foi possível aplicar agora. Tente novamente.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsApplying(false);
      }
    }
  };

  return (
    <div className="rounded-xl border border-gray-100 bg-white shadow-sm transition-all duration-200 hover:shadow-md">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-gray-800">{displaySuggestion.label}</span>
            {suggestion.source === 'step7' && (
              <span className="rounded-full bg-vel-50 px-2 py-0.5 text-[10px] font-bold text-vel-600">
                Nova
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-gray-500">{displaySuggestion.reason}</p>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onDismiss(suggestion.id)}
            disabled={isApplying}
            className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 disabled:cursor-wait disabled:opacity-40"
            aria-label="Ignorar sugestão"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            aria-label={expanded ? 'Recolher sugestão' : 'Expandir sugestão'}
            aria-expanded={expanded}
          >
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-gray-50 px-4 pb-4 pt-3">
          {/* Current value */}
          {suggestion.current && (
            <div className="mb-3">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Atual
              </p>
              <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm leading-relaxed text-gray-600">
                {suggestion.current}
              </p>
            </div>
          )}

          {/* Suggested value */}
          <div className="mb-3">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-vel-600">
              Sugerido pela IA
            </p>
            {needsLazyLoad ? (
              <p className="rounded-lg bg-vel-50 px-3 py-2 text-sm italic leading-relaxed text-gray-500">
                Clique em "Aplicar" para gerar a sugestão
              </p>
            ) : (
              <p className="rounded-lg bg-vel-50 px-3 py-2 text-sm leading-relaxed text-gray-800">
                {displaySuggestion.suggested}
              </p>
            )}
          </div>

          {applyError && (
            <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-600">
              {applyError}
            </p>
          )}

          {/* Apply button */}
          <button
            type="button"
            onClick={handleApply}
            disabled={isApplying}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-vel-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-vel-700 disabled:bg-slate-200 disabled:text-slate-400"
          >
            {isApplying ? (
              <>
                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Gerando...</span>
              </>
            ) : (
              <>
                <Check className="h-3.5 w-3.5" />
                <span>{needsLazyLoad ? 'Gerar e aplicar' : 'Aplicar esta melhoria'}</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

const AiSuggestionsModal: React.FC<AiSuggestionsModalProps> = ({
  isOpen,
  onClose,
  suggestions,
  profile,
  isLoading,
  reviewError,
  onApply,
  onDismiss,
  stableOverlay = false,
}) => {
  useModalScrollLock(isOpen, stableOverlay);

  if (!isOpen) return null;

  const activeSuggestions = suggestions.filter((suggestion) => suggestion.status === 'pending');
  const showReviewErrorAsPrimary = Boolean(reviewError && !isLoading && activeSuggestions.length === 0);

  return (
    <StableModalOverlay enabled={stableOverlay} className="z-[201]">
      <div
        className={`app-modal-backdrop backdrop-blur-sm ${stableOverlay ? 'nav-experiment-modal-backdrop' : 'transition-opacity'}`}
      />

      <div
        className={`relative flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl app-modal-scroll-panel ${stableOverlay ? 'nav-experiment-modal-panel' : 'animate-fade-in-scale'}`}
        style={{ maxHeight: 'min(85vh, 680px)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-suggestions-title"
        data-modal-scroll-allowed
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4 md:px-7 md:py-5">
          <div>
            <h2 id="ai-suggestions-title" className="gradient-text text-xl font-extrabold leading-tight md:text-2xl">
              Sugestões da IA
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {showReviewErrorAsPrimary
                ? 'Revisão indisponível no momento'
                : `${activeSuggestions.length} melhoria${activeSuggestions.length !== 1 ? 's' : ''} identificada${activeSuggestions.length !== 1 ? 's' : ''}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 md:px-7 md:py-5">
          {/* Profile card */}
          {profile && (
            <div className="mb-5 flex items-center gap-3 rounded-xl border border-vel-100 bg-vel-50 px-4 py-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-vel-600 shadow-sm">
                <User className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold uppercase tracking-wider text-vel-600">
                  {PROFILE_LABELS[profile.type] || profile.type}
                </p>
                <p className="mt-0.5 text-sm leading-snug text-gray-700">
                  {restorePortugueseAccents(profile.summary)}
                </p>
              </div>
            </div>
          )}

          {reviewError && !isLoading && (
            <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-amber-800">
                  Não foi possível concluir a revisão
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-amber-700">
                  {reviewError}
                </p>
              </div>
            </div>
          )}

          {/* Suggestions list */}
          <div className="space-y-3">
            {activeSuggestions.map((suggestion) => (
              <SuggestionCard
                key={suggestion.id}
                suggestion={suggestion}
                onApply={onApply}
                onDismiss={onDismiss}
              />
            ))}
          </div>

          {/* Loading state */}
          {isLoading && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-4">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-vel-200 border-t-vel-600" />
              <div>
                <p className="text-sm font-semibold text-gray-700">Analisando seu currículo...</p>
                <p className="mt-0.5 text-xs text-gray-500">
                  Nossa IA está identificando oportunidades de melhoria
                </p>
              </div>
            </div>
          )}

          {/* Empty state */}
          {!isLoading && !reviewError && activeSuggestions.length === 0 && (
            <div className="flex flex-col items-center py-12 text-center">
              <Sparkles className="mb-3 h-10 w-10 text-gray-300" />
              <p className="text-sm font-semibold text-gray-500">Nenhuma sugestão pendente</p>
              <p className="mt-1 text-xs text-gray-400">
                Todas as sugestões foram aplicadas ou ignoradas
              </p>
            </div>
          )}
        </div>
      </div>
    </StableModalOverlay>
  );
};

export default AiSuggestionsModal;
