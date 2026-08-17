/**
 * Normalizacao de cor hexadecimal, num lugar so.
 *
 * Existiam tres copias quase iguais — `normalizeHexColor` em services/themeContrast.ts e
 * `normalizeHex` em components/ResumeForm.tsx e components/FeedbackHeader.tsx — mais tres
 * copias de `hexToRgb`. Iguais no comportamento, diferentes no contrato de erro: duas
 * devolviam `null` para entrada invalida e uma devolvia a cor padrao do tema. Manter as
 * duas formas e legitimo (quem valida input do usuario precisa do `null`; quem so vai
 * pintar precisa de um valor), mas elas tem de sair da mesma implementacao.
 */

/** Cor do tema usada quando nao ha nada valido e o chamador precisa de um valor. */
export const DEFAULT_THEME_COLOR = '#002E9E';

const HEX6 = /^[0-9a-fA-F]{6}$/;

/** `#RRGGBB` em maiusculas, ou `null` se a entrada nao for um hex de 6 digitos. */
export const normalizeHexColor = (value?: string): string | null => {
  const limpo = (value || '').trim().replace(/^#/, '');
  if (!HEX6.test(limpo)) return null;
  return `#${limpo.toUpperCase()}`;
};

/** Idem, mas cai no `fallback` em vez de devolver `null`. */
export const normalizeHexColorOr = (value: string | undefined, fallback = DEFAULT_THEME_COLOR): string => (
  normalizeHexColor(value) ?? fallback
);

/** Sem o `#`, em maiusculas — o formato que o OOXML espera em `w:color w:val`. */
export const hexWithoutHash = (value: string): string => value.replace(/^#/, '').toUpperCase();

export const hexToRgb = (hex: string, fallback = DEFAULT_THEME_COLOR) => {
  const valor = normalizeHexColorOr(hex, fallback).slice(1);
  return {
    r: parseInt(valor.slice(0, 2), 16),
    g: parseInt(valor.slice(2, 4), 16),
    b: parseInt(valor.slice(4, 6), 16),
  };
};
