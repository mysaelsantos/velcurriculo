import React from 'react';
import { AlertCircle, Sparkles } from 'lucide-react';

interface AiSuggestionsButtonProps {
  count: number;
  isLoading: boolean;
  hasError?: boolean;
  onClick: () => void;
}

const AiSuggestionsButton: React.FC<AiSuggestionsButtonProps> = ({
  count,
  isLoading,
  hasError = false,
  onClick,
}) => {
  if (count === 0 && !isLoading && !hasError) return null;
  const showErrorState = hasError && count === 0 && !isLoading;
  const ariaLabel = isLoading
    ? 'Analisando sugestões da IA'
    : showErrorState
      ? 'Abrir erro da revisão da IA'
    : `${count} sugestão${count !== 1 ? 'ões' : ''} da IA`;
  const toneClass = showErrorState
    ? 'bg-amber-600 text-white shadow-amber-600/30 hover:bg-amber-700 hover:shadow-amber-700/40'
    : 'bg-vel-600 text-white shadow-vel-600/30 hover:bg-vel-700 hover:shadow-vel-700/40';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`fixed z-[100] inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold shadow-2xl transition-all duration-300 hover:scale-105 app-safe-floating-suggestions ${toneClass}`}
      aria-label={ariaLabel}
    >
      {isLoading ? (
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
      ) : showErrorState ? (
        <AlertCircle className="h-4 w-4" />
      ) : (
        <Sparkles className="h-4 w-4" />
      )}
      <span>{isLoading ? 'Analisando...' : showErrorState ? 'Revisão IA' : 'Sugestões IA'}</span>
      {count > 0 && (
        <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-extrabold text-white animate-pulse">
          {count}
        </span>
      )}
    </button>
  );
};

export default AiSuggestionsButton;
