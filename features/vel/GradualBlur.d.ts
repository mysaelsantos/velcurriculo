import type React from 'react';

/**
 * Tipos do <GradualBlur /> (React Bits, variante JavaScript + CSS), copiado sem alteração em
 * `GradualBlur.jsx`. Este arquivo só existe para o TypeScript do projeto aceitar o import.
 */
export interface GradualBlurProps {
  position?: 'top' | 'bottom' | 'left' | 'right';
  strength?: number;
  height?: string;
  width?: string;
  divCount?: number;
  exponential?: boolean;
  curve?: 'linear' | 'bezier' | 'ease-in' | 'ease-out' | 'ease-in-out';
  opacity?: number;
  animated?: boolean | 'scroll';
  duration?: string;
  easing?: string;
  hoverIntensity?: number;
  target?: 'parent' | 'page';
  preset?: string;
  responsive?: boolean;
  zIndex?: number;
  onAnimationComplete?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

declare const GradualBlur: React.NamedExoticComponent<GradualBlurProps>;
export default GradualBlur;
